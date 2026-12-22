// functions/lessonStudio/inspectVocabulary.js
// Selects up to 6 lowercase target vocabulary words (or inspects teacher-supplied words),
// batch-checks the global `vocabulary` collection via db.getAll(), checks cached Theme studio backdrop,
// and returns an exact USD pre-flight cost breakdown BEFORE JIT image/TTS enrichment runs.

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";
import { GEMINI_MODELS, generateStructuredJson } from "../helpers/gemini.js";
import {
  getPricing,
  estimateOperationCost,
  reserveCredit,
  reconcileUsage,
  refundHold,
  roundUsd
} from "../helpers/billingService.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

const MIN_VOCAB_WORDS = 3;
const DEFAULT_VOCAB_WORDS = 6;
const MAX_VOCAB_WORDS = 15;

function clampVocabCount(val) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_VOCAB_WORDS;
  return Math.min(MAX_VOCAB_WORDS, Math.max(MIN_VOCAB_WORDS, n));
}

function normalizeVocabList(words, maxCount = MAX_VOCAB_WORDS) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(words) ? words : []) {
    // STRICT RULE: Vocabulary document IDs are ALWAYS lowercase single/hyphenated words
    const w = String(raw || "")
      .toLowerCase()
      .trim()
      .replace(/^[^a-z]+|[^a-z-]+$/g, "");
    if (w && w.length >= 2 && w.length <= 40 && !seen.has(w)) {
      seen.add(w);
      out.push(w);
      if (out.length >= maxCount) break;
    }
  }
  return out;
}

export const inspectVocabulary = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Please sign in to inspect lesson vocabulary.");
  }

  const uid = context.auth.uid;
  const cefrLevel = String(data?.cefrLevel || "B1").toUpperCase();
  const theme = String(data?.theme || "").trim();
  const themeId = data?.themeId ? String(data.themeId).trim() : null;
  const learningPointName = String(data?.learningPointName || "").trim();
  const mainText = String(data?.mainText || "").trim();
  const targetCount = clampVocabCount(data?.targetCount);
  const customWords = normalizeVocabList(data?.words, MAX_VOCAB_WORDS);
  const mode = String(data?.compileMode || "new"); // new | clone_tabs_only | clone_partial

  const pricing = await getPricing();
  let words = customWords;
  let selectionBilling = { customerChargeUsd: 0, rawGoogleCostUsd: 0 };

  // If teacher did not type custom words, select targetCount (3..15) ideal lowercase words from Main_Text via Flash-Lite
  if (words.length === 0) {
    if (!mainText || mainText.length < 30) {
      throw new functions.https.HttpsError("invalid-argument", `Provide Main_Text or up to ${MAX_VOCAB_WORDS} vocabulary words.`);
    }

    const est = estimateOperationCost({ liteInputTokens: 650, liteOutputTokens: 240 }, pricing);
    const hold = await reserveCredit(uid, est.maxHoldUsd, { operation: "select_lesson_vocab" });

    try {
      const a0Rule = cefrLevel === "A0"
        ? "STRICT A0 ABSOLUTE BEGINNER RULE: Select ONLY Top 300-500 concrete, tangible, everyday high-frequency words (NO abstract/out-of-reach vocabulary)."
        : "";
      const prompt = `Select exactly ${targetCount} high-value, distinct, concrete, visually illustratable target English vocabulary words from this CEFR ${cefrLevel} passage (Theme: "${theme}", Learning Point: "${learningPointName}").
${a0Rule}
CRITICAL RULE: Return EVERY word in strictly LOWERCASE base/lemma form (no uppercase letters, no punctuation, no duplicates). If the passage is short, you may include closely related CEFR ${cefrLevel} words for this exact theme to reach ${targetCount} total words.
PASSAGE:
${mainText.slice(0, 2600)}

Return STRICT JSON:
{ "words": ["word1", "word2", "... (${targetCount} lowercase words total)"] }`;

      const aiRes = await generateStructuredJson({
        model: GEMINI_MODELS.FLASH_LITE,
        prompt,
        thinkingBudget: 0,
        maxOutputTokens: 280,
        temperature: 0.2
      });

      selectionBilling = await reconcileUsage(uid, hold.holdId, {
        aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata }]
      });

      words = normalizeVocabList(aiRes.data?.words || [], targetCount);
    } catch (err) {
      await refundHold(uid, hold.holdId, err.message);
      throw new functions.https.HttpsError("internal", `Failed to suggest vocabulary: ${err.message}`);
    }
  }

  // Batch-read all candidate vocabulary documents in ONE Firestore RPC (minimal reads!)
  const vocabRefs = words.map((w) => db.collection("vocabulary").doc(w));
  const [vocabSnaps, userSnap, themeSnap] = await Promise.all([
    vocabRefs.length ? db.getAll(...vocabRefs) : Promise.resolve([]),
    db.collection("users").doc(uid).get(),
    themeId ? db.collection("Themes").doc(themeId).get() : Promise.resolve(null)
  ]);

  const singleWordImageCost = estimateOperationCost(
    { imageCount: 1, liteInputTokens: 250, liteOutputTokens: 180, ttsChars: 24 },
    pricing
  ).estimatedCustomerUsd;

  let wordsToEnrich = 0;
  const inspected = words.map((word, idx) => {
    const snap = vocabSnaps[idx];
    const d = snap && snap.exists ? snap.data() || {} : null;
    const imageUrl = d?.IMAGEURL || d?.imageUrl || null;
    const audioUrl = d?.audioUrl || d?.AUDIOURL || d?.ukAudioUrl || null;
    const hasCore = Boolean(d && imageUrl && audioUrl);
    if (!hasCore) wordsToEnrich++;

    return {
      word,
      inLibrary: Boolean(d),
      hasImage: Boolean(imageUrl),
      hasAudio: Boolean(audioUrl),
      readyFree: hasCore,
      imageUrl,
      audioUrl,
      ipa: d?.ipa || d?.IPA || d?.phonetic || "",
      definition: d?.definition || d?.DEFINITION || "",
      originLanguage: d?.originLanguage || null,
      etymologyNote: d?.etymologyNote || null,
      components: d?.components || null,
      allMeanings: Array.isArray(d?.allMeanings) ? d.allMeanings : null,
      estimatedEnrichUsd: hasCore ? 0 : roundUsd(singleWordImageCost, 4)
    };
  });

  const hasThemeBackdrop = Boolean(themeSnap && themeSnap.exists && themeSnap.data()?.studioBackdropUrl);
  const themeBackdropNeeded = mode === "new" && !hasThemeBackdrop;

  let compileEstimate;
  if (mode === "clone_tabs_only") {
    compileEstimate = { estimatedCustomerUsd: 0, maxHoldUsd: 0 };
  } else if (mode === "clone_partial") {
    compileEstimate = estimateOperationCost(
      {
        flashInputTokens: 1800,
        flashOutputTokens: 1500,
        imageCount: wordsToEnrich,
        ttsChars: 220 + wordsToEnrich * 24,
        applyLessonPlatformFee: true
      },
      pricing
    );
  } else {
    compileEstimate = estimateOperationCost(
      {
        flashInputTokens: 2400,
        flashOutputTokens: 3200,
        imageCount: wordsToEnrich + (themeBackdropNeeded ? 1 : 0),
        ttsChars: Math.max(400, mainText.length + 180) + wordsToEnrich * 24,
        applyLessonPlatformFee: true
      },
      pricing
    );
  }

  const currentBalance = Number(userSnap.data()?.currentBalance ?? 0);

  return {
    words: inspected,
    targetCount,
    maxWords: MAX_VOCAB_WORDS,
    wordsToEnrichCount: wordsToEnrich,
    themeBackdropNeeded,
    estimatedCompileUsd: roundUsd(compileEstimate.estimatedCustomerUsd, 4),
    maxHoldUsd: roundUsd(compileEstimate.maxHoldUsd, 4),
    currentBalanceUsd: roundUsd(currentBalance, 4),
    sufficientCredit: currentBalance >= compileEstimate.maxHoldUsd,
    selectionBilling
  };
});
