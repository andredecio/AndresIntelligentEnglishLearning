// helpers/gemini.js
import { GoogleGenAI } from '@google/genai';
import { logger } from 'firebase-functions/v1';

// Using Google's stable, high-efficiency Gemini models verified on Vertex AI global
export const GEMINI_MODELS = {
  IMAGE: "gemini-3.1-flash-image",
  FLASH: "gemini-2.5-flash",
  FLASH_LITE: "gemini-2.5-flash" // Proven active on enduring-victor-460703-a2 (gemini-2.5-flash-lite 404s on global)
};

const getImageGenModel = () => wrapModel(GEMINI_MODELS.IMAGE);
const getTextGenModel = () => wrapModel(GEMINI_MODELS.FLASH);
const getReadingWritingTextGenModel = () => wrapModel(GEMINI_MODELS.FLASH);
const getFlashLiteModel = () => wrapModel(GEMINI_MODELS.FLASH_LITE);

let _ai = null;
function getAiClient() {
  if (!_ai) {
    _ai = new GoogleGenAI({
      vertexai: true,
      project: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT,
      location: 'global'
    });
  }
  return _ai;
}

const wrapModel = (modelName) => ({
  generateContent: async (req) => {
    const prompt = typeof req === 'string' ? req : (req.contents || req.prompt || req);
    try {
      // For Gemini Image models, intercept and route through generateContent with responseModalities
      if (modelName.includes('image')) {
        const res = await getAiClient().models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            responseModalities: ["IMAGE"] // 👈 Forces the model to generate an image
          }
        });

        // Extract the base64 image data from the multimodal response candidate
        const imagePart = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
        const bytes = imagePart?.inlineData?.data || "";
        const mimeType = imagePart?.inlineData?.mimeType || "image/jpeg";

        return {
          text: () => "",
          get text() { return ""; },
          usageMetadata: res.usageMetadata || null,
          response: {
            candidates: [{ content: { parts: [{ inlineData: { mimeType, data: bytes } }] } }],
            usageMetadata: res.usageMetadata || null
          }
        };
      }

      // Default text generation
      const res = await getAiClient().models.generateContent({ model: modelName, contents: prompt });
      return {
        text: () => res.text || "",
        get text() { return res.text || ""; },
        usageMetadata: res.usageMetadata || null,
        response: res
      };
    } catch (e) {
      logger.error(`Error with ${modelName}:`, e);
      throw e;
    }
  }
});

/**
 * Extracts and parses JSON cleanly even if wrapped in markdown code fences.
 */
function parseJsonResponse(rawText) {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("Empty response text from Gemini.");
  }
  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch (firstErr) {
    // Strip accidental trailing commas before } or ] and try extracting JSON object/array
    const match = cleaned.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (match) {
      const repaired = match[1].replace(/,\s*([}\]])/g, "$1");
      return JSON.parse(repaired);
    }
    throw firstErr;
  }
}

function mergeUsageMetadata(a, b) {
  if (!a) return b || null;
  if (!b) return a || null;
  return {
    promptTokenCount: (a.promptTokenCount || 0) + (b.promptTokenCount || 0),
    candidatesTokenCount: (a.candidatesTokenCount || 0) + (b.candidatesTokenCount || 0),
    thoughtsTokenCount: (a.thoughtsTokenCount || 0) + (b.thoughtsTokenCount || 0),
    totalTokenCount: (a.totalTokenCount || 0) + (b.totalTokenCount || 0)
  };
}

/**
 * Modern structured JSON helper with thinkingBudget control, optional Google Search grounding,
 * and automatic 1x retry on MAX_TOKENS truncation or malformed JSON.
 * Always returns exact usageMetadata for Pay-As-You-Go USD billing reconciliation.
 */
export async function generateStructuredJson({
  model = GEMINI_MODELS.FLASH,
  prompt,
  contents = null,
  systemInstruction = null,
  responseSchema = null,
  thinkingBudget = 0,
  useSearchGrounding = false,
  maxOutputTokens = 4096,
  temperature = 0.4
}) {
  const buildConfig = (tokens, temp) => {
    const cfg = { temperature: temp, maxOutputTokens: tokens };
    if (systemInstruction) cfg.systemInstruction = systemInstruction;
    if (!useSearchGrounding) {
      cfg.responseMimeType = "application/json";
      if (responseSchema) cfg.responseSchema = responseSchema;
    } else {
      cfg.tools = [{ googleSearch: {} }];
    }
    if (typeof thinkingBudget === "number") {
      cfg.thinkingConfig = { thinkingBudget };
    }
    return cfg;
  };

  let activeModel = model;
  const invokeModel = async (cfg) => {
    try {
      return await getAiClient().models.generateContent({
        model: activeModel,
        contents: contents || prompt,
        config: cfg
      });
    } catch (err) {
      const isNotFound = err?.status === 404 || String(err?.message || "").includes("NOT_FOUND") || String(err?.message || "").includes("404");
      if (isNotFound && activeModel !== "gemini-2.5-flash") {
        logger.warn(`Model ${activeModel} returned 404; falling back to gemini-2.5-flash.`);
        activeModel = "gemini-2.5-flash";
        return await getAiClient().models.generateContent({
          model: activeModel,
          contents: contents || prompt,
          config: cfg
        });
      }
      throw err;
    }
  };

  let res = await invokeModel(buildConfig(maxOutputTokens, temperature));
  let totalUsage = res.usageMetadata || null;
  let text = res.text || "";
  let data = null;

  try {
    data = parseJsonResponse(text);
  } catch (parseErr) {
    const finishReason = res.candidates?.[0]?.finishReason || "UNKNOWN";
    logger.warn(`Structured JSON parse failed on ${activeModel} (finishReason=${finishReason}, len=${text.length}); retrying with higher token ceiling:`, parseErr.message);

    const retryTokens = Math.min(16384, Math.max(8192, maxOutputTokens * 2));
    const retryTemp = Math.max(0.1, Number((temperature - 0.15).toFixed(2)));
    res = await invokeModel(buildConfig(retryTokens, retryTemp));
    totalUsage = mergeUsageMetadata(totalUsage, res.usageMetadata);
    text = res.text || "";
    try {
      data = parseJsonResponse(text);
    } catch (retryErr) {
      logger.error(`Failed to parse structured JSON from ${activeModel} after retry:`, {
        finishReason: res.candidates?.[0]?.finishReason,
        len: text.length,
        tail: text.slice(-240),
        err: retryErr.message
      });
      throw retryErr;
    }
  }

  return {
    data,
    text,
    model: activeModel,
    usageMetadata: totalUsage,
    groundingMetadata: res.candidates?.[0]?.groundingMetadata || null
  };
}

/**
 * Multimodal helper (e.g., batched student audio grading for Acoustic Voice Quiz).
 */
export async function generateMultimodalJson({
  model = GEMINI_MODELS.FLASH,
  parts,
  systemInstruction = null,
  thinkingBudget = 0,
  maxOutputTokens = 1024,
  temperature = 0.2
}) {
  return generateStructuredJson({
    model,
    contents: [{ role: "user", parts }],
    systemInstruction,
    thinkingBudget,
    maxOutputTokens,
    temperature
  });
}

/**
 * Generates a high-res illustration via gemini-3.1-flash-image and returns exact usageMetadata.
 */
export async function generateHighResImage({ prompt, aspectRatio = "1:1" }) {
  const config = {
    responseModalities: ["IMAGE"]
  };
  if (aspectRatio) {
    config.imageConfig = { aspectRatio };
  }

  const res = await getAiClient().models.generateContent({
    model: GEMINI_MODELS.IMAGE,
    contents: prompt,
    config
  });

  const imagePart = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!imagePart?.inlineData?.data) {
    throw new Error("Gemini image generation returned no inline image data.");
  }

  return {
    base64: imagePart.inlineData.data,
    mimeType: imagePart.inlineData.mimeType || "image/jpeg",
    model: GEMINI_MODELS.IMAGE,
    usageMetadata: res.usageMetadata || null
  };
}

export {
  getImageGenModel,
  getTextGenModel,
  getReadingWritingTextGenModel,
  getFlashLiteModel
};
