// functions/lessonStudio/prepareMainText.js
// Handles Step 4 Main_Text preparation & Lesson Re-Invigoration Genie:
// (A) latest_news  - Google Search Grounding for live current stories
// (B) paste        - Direct copy/paste text ($0.00 AI cost)
// (C) url          - Smart auto-detect: YouTube (6 clips) | Google Slides Deck | Google Doc | Webpage
// (D) upload       - Direct-to-Storage PPTX, DOCX, PDF, TXT, Images (OCR / Scene), Video/Audio (6 clips)
// Supports Material-First auto-brick inference, Teacher Blueprint extraction, linked slide video pickup,
// and the "Genie Combo" (keep old deck's syllabus & grammar rules + refresh reading with Latest on the Web!).

import * as functions from "firebase-functions/v1";
import { getStorage } from "firebase-admin/storage";
import { regionalFunctions } from "../config.js";
import { GEMINI_MODELS, generateStructuredJson, generateMultimodalJson } from "../helpers/gemini.js";
import {
  getPricing,
  estimateOperationCost,
  reserveCredit,
  reconcileUsage,
  refundHold
} from "../helpers/billingService.js";
import {
  extractYouTubeVideoId,
  fetchYouTubeMeta,
  fetchYouTubeTranscript,
  fetchReadableWebpage,
  formatSecLabel,
  uploadCdnBuffer,
  slugify
} from "./mediaHelper.js";
import {
  extractGoogleSlidesId,
  extractGoogleDocId,
  parsePptxBuffer,
  parseDocxBuffer,
  fetchGoogleSlidesDeck,
  fetchGoogleDocText,
  downloadDriveMediaToTempStorage
} from "./documentParser.js";

const VALID_CEFR = new Set(["A0", "A1", "A2", "B1", "B2", "C1", "C2"]);
const VALID_PROFILES = new Set([
  "grammar_tense",
  "grammar_syntax",
  "pronunciation_phonology",
  "functional",
  "vocabulary"
]);

function buildCefrCalibrationRule(cefrLevel) {
  const lvl = String(cefrLevel || "B1").toUpperCase();
  if (lvl === "A0") {
    return "STRICT A0 ABSOLUTE BEGINNER CALIBRATION (ZERO GRAMMAR EXPLANATIONS): Explanations do NOT work with absolute beginners. NEVER write grammar rules, linguistic definitions, or meta-language (forbidden words: pronoun, object, subject, verb, noun, adjective, clause, syntax, tense, register, grammar, rule). Write ONLY concrete, real-life mini-stories or simple everyday dialogues using Top 300-500 everyday words, 3 to 7 words per sentence, naturally repeating the target structure through clear examples. NEVER include emojis, icons, or arrow symbols.";
  }
  if (lvl === "A1") {
    return "STRICT A1 BEGINNER CALIBRATION: Show the target structure through short, simple, everyday stories and concrete examples — NEVER write grammar lectures or technical terminology. Keep sentences short and clear using high-frequency everyday words only; avoid idioms and nested subordinate clauses.";
  }
  return `Calibrate vocabulary, sentence length, and tone naturally to CEFR ${lvl}.`;
}

const PLAIN_PROSE_RULE =
  "CRITICAL: Output clean, natural, readable English prose ONLY. NEVER include HTML tags, markdown links, inline highlighting spans, or phonetic/IPA brackets like [t], [d], or [ɪd] inside Main_Text paragraphs.";

function splitParagraphs(text) {
  return String(text || "")
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 0);
}

function normalizeCefr(val, fallback = "B1") {
  const s = String(val || "").toUpperCase().trim();
  if (VALID_CEFR.has(s)) return s;
  if (/ABSOLUTE\s*BEGINNER|\bA0\b/i.test(s)) return "A0";
  if (/PRE[- ]?INTERMEDIATE|ELEMENTARY/i.test(s)) return "A2";
  if (/BEGINNER|STARTER/i.test(s)) return "A1";
  if (/UPPER[- ]?INTERMEDIATE/i.test(s)) return "B2";
  if (/INTERMEDIATE/i.test(s)) return "B1";
  if (/ADVANCED/i.test(s)) return "C1";
  if (/PROFICIENT|MASTERY/i.test(s)) return "C2";
  return VALID_CEFR.has(fallback) ? fallback : "B1";
}

function normalizeVocabSuggestions(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const w = String(raw || "")
      .toLowerCase()
      .trim()
      .replace(/^[^a-z]+|[^a-z-]+$/g, "");
    if (w && w.length >= 2 && w.length <= 32 && !seen.has(w)) {
      seen.add(w);
      out.push(w);
      if (out.length >= 6) break;
    }
  }
  return out;
}

export function snapVideoClipsToTranscriptBoundaries(clips, segments) {
  if (!Array.isArray(clips) || !clips.length || !Array.isArray(segments) || !segments.length) {
    return clips;
  }
  const cleanSegs = segments
    .map((s) => ({
      s: Math.max(0, Number(s.startSec ?? s.s ?? 0)),
      e: Math.max(Number(s.startSec ?? s.s ?? 0) + 0.5, Number(s.endSec ?? s.e ?? Number(s.startSec ?? s.s ?? 0) + 2.5)),
      t: String(s.text ?? s.t ?? "").replace(/\s+/g, " ").trim()
    }))
    .filter((x) => x.t.length > 0)
    .sort((a, b) => a.s - b.s);

  if (!cleanSegs.length) return clips;

  const endsSentence = (txt) => /[.!?]["'”’)\]]*$/.test(String(txt || "").trim());
  const tokenize = (txt) =>
    String(txt || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3);

  // Pass 1: Sort chronologically and anchor each clip's start segment strictly monotonically
  const ordered = [...clips].sort((a, b) => Number(a.startSec || 0) - Number(b.startSec || 0));
  const anchored = [];

  for (let idx = 0; idx < ordered.length; idx++) {
    const clip = ordered[idx];
    const rawStart = Number(clip.startSec || 0);
    const rawEnd = Math.max(rawStart + 5, Number(clip.endSec || rawStart + 15));
    const clipDuration = Math.max(6, rawEnd - rawStart);

    // Find segment covering rawStart
    let sIdx = cleanSegs.findIndex((seg) => seg.e > rawStart);
    if (sIdx < 0) sIdx = cleanSegs.length - 1;

    // Content-aware anchor: if clip.transcript starts with recognizable words, verify within ±20s
    // so even a multi-second timestamp drift snaps to the exact spoken opening sentence.
    const openingWords = tokenize(clip.transcript).slice(0, 7);
    if (openingWords.length >= 3) {
      let bestIdx = sIdx;
      let bestHits = 0;
      for (let i = 0; i < cleanSegs.length; i++) {
        if (Math.abs(cleanSegs[i].s - rawStart) > 20) continue;
        const winText = `${cleanSegs[i].t} ${cleanSegs[i + 1]?.t || ""}`.toLowerCase();
        let hits = 0;
        for (const w of openingWords) {
          if (winText.includes(w)) hits++;
        }
        if (
          hits > bestHits ||
          (hits === bestHits && hits >= 3 && Math.abs(cleanSegs[i].s - rawStart) < Math.abs(cleanSegs[bestIdx].s - rawStart))
        ) {
          bestHits = hits;
          bestIdx = i;
        }
      }
      if (bestHits >= 3) {
        sIdx = bestIdx;
      }
    }

    // Walk backward up to 2 segments (max 4s) to a sentence start without crossing the previous clip's anchor
    const prevAnchorStart = anchored.length ? anchored[anchored.length - 1].sIdx : -1;
    let backSteps = 0;
    while (
      sIdx > prevAnchorStart + 1 &&
      backSteps < 2 &&
      !endsSentence(cleanSegs[sIdx - 1].t) &&
      cleanSegs[sIdx].s - cleanSegs[sIdx - 1].e < 0.55 &&
      cleanSegs[sIdx].s - cleanSegs[sIdx - 1].s <= 4.0
    ) {
      sIdx--;
      backSteps++;
    }

    // Guarantee strictly increasing start indices across clips so two clips never start on the same segment
    if (anchored.length && sIdx <= prevAnchorStart) {
      sIdx = Math.min(cleanSegs.length - 1, prevAnchorStart + 1);
    }

    anchored.push({ clip, sIdx, rawStart, rawEnd, clipDuration });
  }

  // Pass 2: Resolve non-overlapping [sIdx, eIdx] ranges strictly bounded by the next clip's start
  const resolved = [];
  let prevEndIdx = -1;

  for (let idx = 0; idx < anchored.length; idx++) {
    const item = anchored[idx];
    const nextItem = anchored[idx + 1] || null;
    const minSIdx = prevEndIdx + 1;
    if (minSIdx >= cleanSegs.length) break;

    let sIdx = Math.max(minSIdx, item.sIdx);
    // Keep strictly before the next clip's anchor when possible so every clip keeps exclusive lines
    const hardMaxEndIdx = nextItem ? Math.max(sIdx, nextItem.sIdx - 1) : cleanSegs.length - 1;

    const targetEndSec = Math.max(item.rawEnd, cleanSegs[sIdx].s + item.clipDuration);

    // Find segment covering targetEndSec, strictly capped by hardMaxEndIdx
    let eIdx = cleanSegs.findIndex((seg) => seg.e >= targetEndSec);
    if (eIdx < 0) eIdx = cleanSegs.length - 1;
    eIdx = Math.min(eIdx, hardMaxEndIdx);
    if (eIdx < sIdx) eIdx = sIdx;

    // Walk forward (up to +12s) until we reach a complete sentence ending OR a natural silence gap >= 0.55s,
    // NEVER crossing into the next clip's starting segment (hardMaxEndIdx).
    while (eIdx < hardMaxEndIdx) {
      const cur = cleanSegs[eIdx];
      const nxt = cleanSegs[eIdx + 1];
      const silenceGap = nxt.s - cur.e;
      if (endsSentence(cur.t) || silenceGap >= 0.55) break;
      if (nxt.e - targetEndSec > 12) break;
      eIdx++;
    }

    // If we hit hardMaxEndIdx mid-sentence and an earlier segment in this clip ended cleanly,
    // step back (keeping at least 55% of the clip's segments) so the clip still finishes on a clean break.
    if (nextItem && eIdx === hardMaxEndIdx && !endsSentence(cleanSegs[eIdx].t) && eIdx > sIdx + 1) {
      const minKeepIdx = Math.max(sIdx, Math.floor(sIdx + (eIdx - sIdx) * 0.55));
      for (let k = eIdx - 1; k >= minKeepIdx; k--) {
        if (endsSentence(cleanSegs[k].t) || cleanSegs[k + 1].s - cleanSegs[k].e >= 0.55) {
          eIdx = k;
          break;
        }
      }
    }

    prevEndIdx = eIdx;

    const snappedStart = Math.max(0, Number(cleanSegs[sIdx].s.toFixed(1)));
    const nextSegAfter = cleanSegs[eIdx + 1];
    const nextClipStart = nextItem ? cleanSegs[Math.max(eIdx + 1, nextItem.sIdx)]?.s : null;
    const rawCushionEnd = cleanSegs[eIdx].e + 0.65;
    let maxSafeEnd = nextSegAfter ? Math.min(rawCushionEnd, nextSegAfter.s - 0.08) : rawCushionEnd;
    if (typeof nextClipStart === "number") {
      maxSafeEnd = Math.min(maxSafeEnd, nextClipStart - 0.08);
    }
    const snappedEnd = Number(Math.max(cleanSegs[eIdx].e, Math.min(maxSafeEnd, nextClipStart ?? maxSafeEnd)).toFixed(1));

    const timedLines = cleanSegs.slice(sIdx, eIdx + 1).map((seg) => ({
      s: Number(seg.s.toFixed(1)),
      e: Number(seg.e.toFixed(1)),
      t: seg.t
    }));

    const outId = item.clip.id || resolved.length + 1;
    resolved.push({
      ...item.clip,
      id: outId,
      startSec: snappedStart,
      endSec: snappedEnd,
      startLabel: formatSecLabel(Math.floor(snappedStart)),
      stopLabel: formatSecLabel(Math.ceil(snappedEnd)),
      label: `Clip ${outId} · ${formatSecLabel(Math.floor(snappedStart))}–${formatSecLabel(Math.ceil(snappedEnd))}`,
      transcript: timedLines.map((l) => l.t).join(" ") || item.clip.transcript,
      timedLines,
      snappedToSentence: true,
      captionGrounded: true
    });
  }

  return resolved;
}

export function normalizeContiguousTimedLines(rawLines, maxDurationSec = 0) {
  const safeMax = Number(maxDurationSec || 0) > 10 ? Math.floor(Number(maxDurationSec)) : 0;
  const cleaned = (Array.isArray(rawLines) ? rawLines : [])
    .map((l) => {
      const s = Math.max(0, Number(Number(l?.s ?? l?.startSec ?? 0).toFixed(1)));
      const t = String(l?.t ?? l?.text ?? "").replace(/\s+/g, " ").trim();
      const words = t.split(/\s+/).filter(Boolean).length;
      // Prevent a single line from stretching across 40+ seconds of silence/omitted dialogue
      const maxNaturalDur = Math.max(3.5, Math.min(12, Number((words / 2.1 + 1.8).toFixed(1))));
      const rawE = Number(l?.e ?? l?.endSec ?? (s + 2.5));
      let e = Number(Math.max(s + 0.5, Math.min(rawE, s + maxNaturalDur)).toFixed(1));
      if (safeMax > 0) e = Math.min(safeMax - 0.5, e);
      return { s, e, t };
    })
    .filter((l) => l.t.length > 0 && (safeMax <= 0 || l.s < safeMax - 3) && l.e > l.s + 0.2)
    .sort((a, b) => a.s - b.s);

  if (cleaned.length <= 1) return cleaned;

  // Split into contiguous spoken clusters whenever a silent/omitted jump exceeds 4.5s
  const clusters = [[cleaned[0]]];
  for (let i = 1; i < cleaned.length; i++) {
    const prev = clusters[clusters.length - 1][clusters[clusters.length - 1].length - 1];
    const cur = cleaned[i];
    if (cur.s - prev.e > 4.5) {
      clusters.push([cur]);
    } else {
      clusters[clusters.length - 1].push(cur);
    }
  }
  // Keep the richest contiguous cluster (most spoken lines, tie-break by earlier start)
  clusters.sort((a, b) => b.length - a.length || a[0].s - b[0].s);
  return clusters[0];
}

export function sanitizeVideoClips(rawClips, paraCount, maxDurationSec = 0) {
  const safeMax = Number(maxDurationSec || 0) > 10 ? Math.floor(Number(maxDurationSec)) : 0;
  return (Array.isArray(rawClips) ? rawClips : [])
    .slice(0, 6)
    .map((c) => {
      const rawTimed = normalizeContiguousTimedLines(c.timedLines, safeMax);

      let startSec = rawTimed.length
        ? Math.max(0, Math.floor(rawTimed[0].s))
        : Math.max(0, Math.floor(Number(c.startSec || 0)));
      // Drop hallucinated clips whose real start lies at or past the end of the video
      if (safeMax > 0 && startSec >= safeMax - 4) return null;

      const transcript = rawTimed.length
        ? rawTimed.map((l) => l.t).join(" ")
        : String(c.transcript || "").trim();
      const wordCount = transcript.split(/\s+/).filter(Boolean).length;
      const minWordDur = wordCount >= 8 ? Math.ceil(wordCount / 2.3) + 1 : 5;
      let endSec = rawTimed.length
        ? Math.max(startSec + 4, Math.ceil(rawTimed[rawTimed.length - 1].e))
        : Math.max(startSec + minWordDur, Math.floor(Number(c.endSec || startSec + 15)));
      if (safeMax > 0) {
        endSec = Math.min(safeMax - 1, endSec);
        if (endSec - startSec < 4) return null;
      }
      return {
        startSec,
        endSec,
        title: String(c.title || "Key Moment").slice(0, 60),
        transcript,
        ...(rawTimed.length ? { timedLines: rawTimed, snappedToSentence: true } : {}),
        paraIdx: Math.min(Math.max(0, Number(c.paraIdx || 0)), Math.max(0, paraCount - 1))
      };
    })
    .filter(Boolean)
    .map((c, i) => ({
      ...c,
      id: i + 1,
      startLabel: formatSecLabel(c.startSec),
      stopLabel: formatSecLabel(c.endSec),
      label: `Clip ${i + 1} · ${formatSecLabel(c.startSec)}–${formatSecLabel(c.endSec)}`
    }));
}

function sanitizeBlueprint(raw, linkedVideoNote = "") {
  if (!raw || typeof raw !== "object") return null;
  const grammarRules = Array.isArray(raw.grammarRules)
    ? raw.grammarRules.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 8)
    : [];
  const exampleSentences = Array.isArray(raw.exampleSentences)
    ? raw.exampleSentences.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 8)
    : [];
  const quizQuestions = Array.isArray(raw.quizQuestions)
    ? raw.quizQuestions.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 8)
    : [];
  const discussionPrompts = Array.isArray(raw.discussionPrompts)
    ? raw.discussionPrompts.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 8)
    : [];
  const summary = String(raw.summary || "").trim().slice(0, 400);

  if (!summary && !grammarRules.length && !quizQuestions.length && !discussionPrompts.length) {
    return null;
  }
  return {
    summary,
    grammarRules,
    exampleSentences,
    quizQuestions,
    discussionPrompts,
    linkedVideoNote: linkedVideoNote || ""
  };
}

async function deleteTempStorageSafe(storagePath) {
  if (!storagePath || !storagePath.startsWith("studio_uploads/")) return;
  try {
    await getStorage().bucket().file(storagePath).delete({ ignoreNotFound: true });
  } catch (err) {
    functions.logger.debug(`Temp cleanup skipped for ${storagePath}: ${err.message}`);
  }
}

async function promoteTempMediaToPublicCdn(storagePath, uid, mimeType, fileName) {
  const bucket = getStorage().bucket();
  const srcFile = bucket.file(storagePath);
  const [buf] = await srcFile.download();
  const safeBase = slugify(String(fileName || "media").replace(/\.[^.]+$/, ""));
  const extFromMime =
    mimeType.includes("png") ? "png" :
    mimeType.includes("webp") ? "webp" :
    mimeType.includes("jpeg") || mimeType.includes("jpg") ? "jpg" :
    mimeType.includes("webm") ? "webm" :
    mimeType.includes("quicktime") ? "mov" :
    mimeType === "video/mpeg" ? "mpg" :
    mimeType.includes("mpeg") ? "mp3" :
    mimeType.includes("mp4") ? "mp4" : "bin";
  const destPath = `lesson_media/${uid}/${Date.now()}_${safeBase}.${extFromMime}`;
  return uploadCdnBuffer(destPath, buf, mimeType);
}

/**
 * Runs Google Search Grounding to fetch a fresh, real-world current reading passage for the given CEFR, Theme, and Learning Point.
 */
async function runLatestWebSearchPass({ cefrLevel, theme, learningPointName }) {
  const prompt = `Search for an interesting, positive, classroom-safe recent real-world story or development related to the THEME "${theme}".
Write a fresh, engaging CEFR ${cefrLevel} ESL reading passage (4 concise paragraphs, ~${cefrLevel === "A0" ? "70-120" : "170-250"} words total) based on what you find, naturally incorporating multiple clear examples of "${learningPointName}".
${buildCefrCalibrationRule(cefrLevel)}
${PLAIN_PROSE_RULE}
Output STRICT JSON ONLY (no markdown fences):
{
  "titleSuggestion": string,
  "paragraphs": [string, string, string, string]
}`;

  const aiRes = await generateStructuredJson({
    model: GEMINI_MODELS.FLASH,
    prompt,
    useSearchGrounding: true,
    thinkingBudget: 0,
    maxOutputTokens: 1800,
    temperature: 0.4
  });

  const groundingChunks = aiRes.groundingMetadata?.groundingChunks || [];
  const citations = groundingChunks
    .map((c) => c.web)
    .filter((w) => w && w.uri)
    .slice(0, 4)
    .map((w) => ({ title: w.title || w.uri, url: w.uri }));

  const paragraphs = (aiRes.data?.paragraphs || []).map((p) => String(p).trim()).filter(Boolean);
  return {
    aiRes,
    titleSuggestion: String(aiRes.data?.titleSuggestion || `Latest: ${theme}`).slice(0, 120),
    paragraphs,
    citations
  };
}

export const prepareMainText = regionalFunctions
  .runWith({ timeoutSeconds: 300, memory: "1GB" })
  .https.onCall(async (data, context) => {
    if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
      throw new functions.https.HttpsError("unauthenticated", "Please sign in to prepare lesson content.");
    }

    const uid = context.auth.uid;
    let sourceMode = String(data?.sourceMode || "paste").toLowerCase();
    const materialFirst =
      Boolean(data?.materialFirst) ||
      !String(data?.cefrLevel || "").trim() ||
      !String(data?.theme || "").trim() ||
      !String(data?.learningPointName || "").trim();

    const cefrLevel = normalizeCefr(data?.cefrLevel, "B1");
    const theme = String(data?.theme || "").trim();
    const learningPointName = String(data?.learningPointName || "").trim();
    const sourceUrl = String(data?.sourceUrl || "").trim();
    const rawText = String(data?.rawText || "").trim();
    const refreshWithLatestWeb = Boolean(data?.refreshWithLatestWeb);
    const adoptDeckPedagogy = materialFirst ? true : Boolean(data?.adoptDeckPedagogy);
    const imageIntent = String(data?.imageIntent || "scene").toLowerCase(); // "ocr" | "scene"
    const includeMediaInLesson = Boolean(data?.includeMediaInLesson);
    const googleAccessToken = data?.googleAccessToken ? String(data.googleAccessToken).trim() : null;

    // Smart URL auto-detection (handles unified "url" mode or pasted Slides/YouTube links in webpage mode)
    if (sourceMode === "url" || sourceMode === "webpage" || sourceMode === "youtube" || sourceMode === "google_slides" || sourceMode === "google_doc") {
      if (sourceUrl) {
        if (extractYouTubeVideoId(sourceUrl)) sourceMode = "youtube";
        else if (extractGoogleSlidesId(sourceUrl)) sourceMode = "google_slides";
        else if (extractGoogleDocId(sourceUrl)) sourceMode = "google_doc";
        else sourceMode = "webpage";
      }
    }

    // --- (B) DIRECT PASTE / TYPED TEXT ($0.00 AI COST UNLESS BEGINNER ADAPTATION IS CHECKED) ---
    if (sourceMode === "paste") {
      const paragraphs = splitParagraphs(rawText);
      if (!paragraphs.length || rawText.length < 40) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "Please enter or paste at least 40 characters of lesson text."
        );
      }
      const adaptToCefr = Boolean(data?.adaptToCefr) && (cefrLevel === "A0" || cefrLevel === "A1");
      if (!adaptToCefr) {
        return {
          sourceMode: "paste",
          titleSuggestion: `${theme || "Custom Lesson"}: ${learningPointName || "Reading Practice"}`.slice(0, 120),
          paragraphs: paragraphs.slice(0, 8),
          mainText: paragraphs.slice(0, 8).join("\n\n"),
          videoClips: [],
          youtubeVideoId: null,
          citations: [],
          billing: { customerChargeUsd: 0, rawGoogleCostUsd: 0 }
        };
      }

      // Optional beginner-friendly adaptation: turn pasted grammar notes/webpage into pure concrete A0/A1 story & examples
      const pricing = await getPricing();
      const est = estimateOperationCost({ flashInputTokens: 900, flashOutputTokens: 550 }, pricing);
      const hold = await reserveCredit(uid, est.maxHoldUsd, {
        operation: "prepare_main_text_paste_adapt",
        cefrLevel,
        theme: theme || "Custom Lesson"
      });
      try {
        const adaptPrompt = `You are an expert English teacher writing for CEFR ${cefrLevel} beginners.
A teacher pasted the reference notes below (which may contain grammar rules, webpage tables, or icons).
Transform the core topic and examples into 3 to 4 ultra-clear, engaging CEFR ${cefrLevel} plain-English reading/dialogue paragraphs (~${cefrLevel === "A0" ? "70-115" : "110-165"} words total) for Theme "${theme || "Everyday Life"}" practicing "${learningPointName || "everyday English"}".
${buildCefrCalibrationRule(cefrLevel)}
${PLAIN_PROSE_RULE}

TEACHER'S PASTED REFERENCE:
${rawText.slice(0, 4000)}

Return STRICT JSON:
{
  "titleSuggestion": string (short friendly title, max 80 chars, no grammar jargon if A0),
  "paragraphs": [string, string, string, string] (3-4 clean plain-text paragraphs, zero emojis/icons/arrows, zero grammar explanations)
}`;
        const aiRes = await generateStructuredJson({
          model: GEMINI_MODELS.FLASH_LITE,
          prompt: adaptPrompt,
          thinkingBudget: 0,
          maxOutputTokens: 700,
          temperature: 0.35
        });
        const adaptedParas = Array.isArray(aiRes.data?.paragraphs) && aiRes.data.paragraphs.length
          ? aiRes.data.paragraphs.map((p) => String(p || "").trim()).filter(Boolean).slice(0, 6)
          : paragraphs.slice(0, 8);
        const billing = await reconcileUsage(uid, hold.holdId, {
          aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata }]
        });
        return {
          sourceMode: "paste",
          titleSuggestion: String(aiRes.data?.titleSuggestion || `${theme || "Everyday English"} Practice`).trim().slice(0, 120),
          paragraphs: adaptedParas,
          mainText: adaptedParas.join("\n\n"),
          videoClips: [],
          youtubeVideoId: null,
          citations: [],
          billing
        };
      } catch (err) {
        await refundHold(uid, hold.holdId, err.message);
        throw new functions.https.HttpsError("internal", `Failed to adapt pasted text for ${cefrLevel}: ${err.message}`);
      }
    }

    // --- (A) LATEST ON THE INTERNET (GOOGLE SEARCH GROUNDING) ---
    if (sourceMode === "latest_news") {
      const effectiveTheme = theme || "Everyday Life & Modern World";
      const effectiveLp = learningPointName || "Natural Expressive English";
      const pricing = await getPricing();
      const est = estimateOperationCost(
        { flashInputTokens: 1200, flashOutputTokens: 750, searchQueries: 1 },
        pricing
      );
      const hold = await reserveCredit(uid, est.maxHoldUsd, {
        operation: "prepare_main_text_latest_news",
        theme: effectiveTheme
      });

      try {
        const webRes = await runLatestWebSearchPass({
          cefrLevel,
          theme: effectiveTheme,
          learningPointName: effectiveLp
        });

        const billing = await reconcileUsage(uid, hold.holdId, {
          aiCalls: [{ model: webRes.aiRes.model, usageMetadata: webRes.aiRes.usageMetadata }],
          searchQueries: 1
        });

        return {
          sourceMode: "latest_news",
          sourceUrl: webRes.citations[0]?.url || "",
          titleSuggestion: webRes.titleSuggestion,
          paragraphs: webRes.paragraphs,
          mainText: webRes.paragraphs.join("\n\n"),
          videoClips: [],
          youtubeVideoId: null,
          citations: webRes.citations,
          billing
        };
      } catch (err) {
        await refundHold(uid, hold.holdId, err.message);
        throw new functions.https.HttpsError("internal", `Failed to fetch latest topic text: ${err.message}`);
      }
    }

    // --- (C1) WEBPAGE URL (CHECK GATED SOCIAL BEFORE CHARGING) ---
    if (sourceMode === "webpage") {
      if (!sourceUrl) {
        throw new functions.https.HttpsError("invalid-argument", "Please provide a URL.");
      }
      let page;
      try {
        page = await fetchReadableWebpage(sourceUrl);
      } catch (err) {
        throw new functions.https.HttpsError("invalid-argument", err.message);
      }
      if (page.gatedSocial) {
        return {
          gatedSocial: true,
          message: page.message,
          billing: { customerChargeUsd: 0, rawGoogleCostUsd: 0 }
        };
      }

      const pricing = await getPricing();
      const est = estimateOperationCost({ flashInputTokens: 1600, flashOutputTokens: 800 }, pricing);
      const hold = await reserveCredit(uid, est.maxHoldUsd, { operation: "prepare_main_text_webpage", sourceUrl });

      try {
        const brickPrompt = materialFirst
          ? `Also infer the ideal CEFR level (A0..C2), concise ESL Theme, concise ESL Learning Point, learningPointProfile ("grammar_tense"|"grammar_syntax"|"pronunciation_phonology"|"functional"|"vocabulary"), and 6 lowercase single-word target ESL vocabulary words from the passage.`
          : `Strictly target CEFR ${cefrLevel}, THEME "${theme}", and naturally weave in examples of "${learningPointName}". ${buildCefrCalibrationRule(cefrLevel)}`;

        const prompt = `Adapt the following real webpage article into a clean, engaging ESL reading passage (3 to 4 crisp paragraphs, ~${cefrLevel === "A0" ? "70-120" : "150-240"} words total).
${brickPrompt}
${PLAIN_PROSE_RULE}

SOURCE TITLE: ${page.title}
SOURCE EXCERPT:
${page.text.slice(0, 3800)}

Return STRICT JSON:
{
  "titleSuggestion": string,
  "paragraphs": [string, string, string]${materialFirst ? `,
  "inferredCefr": "A0"|"A1"|"A2"|"B1"|"B2"|"C1"|"C2",
  "inferredTheme": string,
  "inferredLearningPoint": string,
  "inferredLearningPointProfile": "grammar_tense"|"grammar_syntax"|"pronunciation_phonology"|"functional"|"vocabulary",
  "suggestedVocab": [string, string, string, string, string, string]` : ""}
}`;
        const aiRes = await generateStructuredJson({
          model: GEMINI_MODELS.FLASH,
          prompt,
          thinkingBudget: 0,
          maxOutputTokens: 1800,
          temperature: 0.35
        });

        const billing = await reconcileUsage(uid, hold.holdId, {
          aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata }],
          transcriptLookups
        });

        const paragraphs = Array.isArray(aiRes.data?.paragraphs) && aiRes.data.paragraphs.length
          ? aiRes.data.paragraphs.map((p) => String(p).trim()).filter(Boolean)
          : splitParagraphs(page.text).slice(0, 4);

        const inferredBricks = materialFirst
          ? {
              cefrLevel: normalizeCefr(aiRes.data?.inferredCefr, "B1"),
              theme: String(aiRes.data?.inferredTheme || page.title || "Modern World").trim().slice(0, 80),
              learningPointName: String(aiRes.data?.inferredLearningPoint || "Present Simple & Key Structures").trim().slice(0, 100),
              learningPointProfile: VALID_PROFILES.has(aiRes.data?.inferredLearningPointProfile)
                ? aiRes.data.inferredLearningPointProfile
                : "grammar_syntax",
              suggestedVocab: normalizeVocabSuggestions(aiRes.data?.suggestedVocab)
            }
          : null;

        return {
          sourceMode: "webpage",
          sourceUrl,
          titleSuggestion: String(aiRes.data?.titleSuggestion || page.title).slice(0, 120),
          paragraphs,
          mainText: paragraphs.join("\n\n"),
          videoClips: [],
          youtubeVideoId: null,
          inferredBricks,
          citations: [{ title: page.title, url: sourceUrl }],
          billing
        };
      } catch (err) {
        await refundHold(uid, hold.holdId, err.message);
        throw new functions.https.HttpsError("internal", `Failed to process webpage: ${err.message}`);
      }
    }

    // --- (C2) YOUTUBE VIDEO -> TRANSCRIPT OR DIRECT GEMINI MULTIMODAL VIDEO + 6 START/STOP CLIPS ---
    if (sourceMode === "youtube") {
      const videoId = extractYouTubeVideoId(sourceUrl);
      if (!videoId) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "Please enter a valid YouTube URL (e.g., https://www.youtube.com/watch?v=...)."
        );
      }

      const canonicalWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;
      // 1. Free reachability & title check via oEmbed ($0.00) BEFORE placing any credit hold or calling Supadata
      const meta = await fetchYouTubeMeta(videoId);
      if (meta && meta.reachable === false) {
        return {
          captionsUnavailable: true,
          youtubeVideoId: videoId,
          message: "This YouTube video appears to be private, unlisted, or unavailable. Please use a public YouTube link or paste a short transcript instead.",
          billing: { customerChargeUsd: 0, rawGoogleCostUsd: 0 }
        };
      }

      // 2. Fail-closed pre-authorization hold BEFORE invoking Supadata or Gemini (unused hold refunds atomically!)
      const pricing = await getPricing();
      const est = estimateOperationCost(
        { flashInputTokens: 55000, flashOutputTokens: 2600, transcriptLookups: 1 },
        pricing
      );
      const hold = await reserveCredit(uid, est.maxHoldUsd, {
        operation: "prepare_main_text_youtube",
        videoId
      });

      try {
        const yt = await fetchYouTubeTranscript(videoId);
        const videoTitle = (meta?.title && !meta.title.startsWith("YouTube Video ("))
          ? meta.title
          : (yt?.title || `YouTube Video (${videoId})`);
        const hasTranscript = Boolean(yt && yt.segments && yt.segments.length > 0);
        const transcriptLookups = yt?.fromExternalApi ? 1 : 0;

        const brickInstruction = materialFirst
          ? `Infer the ideal CEFR level (A0..C2), concise ESL Theme, concise ESL Learning Point, learningPointProfile, and 6 lowercase single-word target vocabulary words from this video. VOCABULARY RULE (CRITICAL): Every single word in suggestedVocab MUST appear verbatim inside at least one of the 6 selected videoClips transcripts AND in the 4 reading paragraphs.`
          : `Target CEFR Level: ${cefrLevel}\nTheme: "${theme}"\nLearning Point: "${learningPointName}"\n${buildCefrCalibrationRule(cefrLevel)}`;

        const videoDurationSec = Number(yt?.durationSec || 0);
        const durationGuardRule = videoDurationSec > 10
          ? `STRICT VIDEO DURATION LIMIT: This video is EXACTLY ${videoDurationSec} seconds (${formatSecLabel(videoDurationSec)}) long. EVERY startSec and endSec MUST be strictly less than ${videoDurationSec - 2} seconds — NEVER invent timestamps past the end of the video.`
          : "";

        const commonOutputSpec = `Return STRICT JSON:
{
  "titleSuggestion": string,
  "paragraphs": [string, string, string, string],
  "videoClips": [
    {
      "id": 1,
      "startSec": number,
      "endSec": number,
      "title": string (3-6 words),
      "transcript": string (exact spoken excerpt for this clip),
      "paraIdx": number (0..3)
    }
  ]${materialFirst ? `,
  "inferredCefr": "A0"|"A1"|"A2"|"B1"|"B2"|"C1"|"C2",
  "inferredTheme": string,
  "inferredLearningPoint": string,
  "inferredLearningPointProfile": "grammar_tense"|"grammar_syntax"|"pronunciation_phonology"|"functional"|"vocabulary",
  "suggestedVocab": [string, string, string, string, string, string]` : ""}
}`;

        let aiRes;
        if (hasTranscript) {
          const condensedTranscript = yt.segments
            .slice(0, 450)
            .map((s) => `[${Number(s.startSec).toFixed(1)}s-${Number(s.endSec).toFixed(1)}s] ${s.text}`)
            .join("\n")
            .slice(0, 12000);

          const prompt = `You are an expert ESL video-lesson designer.
Video Title: "${videoTitle}"
${brickInstruction}
${PLAIN_PROSE_RULE}

From the timestamped transcript below, select up to 6 distinct, pedagogically rich short video clips (each 10–25 seconds long, STRICTLY non-overlapping, ordered chronologically) that best illustrate the theme and learning point.
CLIP BOUNDARY & NON-OVERLAP RULE (CRITICAL): Every clip MUST begin cleanly at the start of a spoken sentence, end 1–2 seconds AFTER a complete sentence at a natural pause, and satisfy clip[i].startSec >= clip[i-1].endSec with ZERO overlapping seconds or repeated sentences between clips. On short videos (< 90 seconds), partition the video sequentially into 4–6 clean disjoint chapters instead of overlapping timestamps. Copy startSec/endSec directly from the bracketed timestamps in the transcript below so every word matches the video clock.
Also compile 4 clean plain-text reading paragraphs summarizing/capturing the key transcript moments, mapping each clip to its corresponding paragraph index (paraIdx 0..3).

TIMED TRANSCRIPT:
${condensedTranscript}

${commonOutputSpec}`;

          aiRes = await generateStructuredJson({
            model: GEMINI_MODELS.FLASH,
            prompt,
            thinkingBudget: 0,
            maxOutputTokens: 2800,
            temperature: 0.2
          });
        } else {
          // Tier 2: Uncaptioned YouTube video ([CC] off). Gemini multimodal video sampling drifts by ±20-45s on
          // uncaptioned videos, so we NEVER fabricate timed clips or Live Synced Transcripts — instead we build
          // clean full-video reading paragraphs + curriculum bricks and inform the teacher honestly.
          const uncaptionedBrickInstruction = materialFirst
            ? `Infer the ideal CEFR level (A0..C2), concise ESL Theme, concise ESL Learning Point, learningPointProfile, and 6 lowercase single-word target vocabulary words that appear verbatim in the 4 reading paragraphs.`
            : brickInstruction;

          const uncaptionedOutputSpec = `Return STRICT JSON:
{
  "titleSuggestion": string,
  "paragraphs": [string, string, string, string]${materialFirst ? `,
  "inferredCefr": "A0"|"A1"|"A2"|"B1"|"B2"|"C1"|"C2",
  "inferredTheme": string,
  "inferredLearningPoint": string,
  "inferredLearningPointProfile": "grammar_tense"|"grammar_syntax"|"pronunciation_phonology"|"functional"|"vocabulary",
  "suggestedVocab": [string, string, string, string, string, string]` : ""}
}`;

          const videoPrompt = `You are an expert ESL video-lesson designer. Watch and listen carefully to this public YouTube video.
Video Title: "${videoTitle}"
${uncaptionedBrickInstruction}
${PLAIN_PROSE_RULE}

Compile 4 clean plain-text ESL reading paragraphs (~180-250 words total) capturing the key dialogue, ideas, and story of this video so students can watch the full video alongside the reading text and complete comprehension & practice activities.

${uncaptionedOutputSpec}`;

          aiRes = await generateMultimodalJson({
            model: GEMINI_MODELS.FLASH,
            parts: [
              { fileData: { fileUri: canonicalWatchUrl, mimeType: "video/mp4" } },
              { text: videoPrompt }
            ],
            thinkingBudget: 0,
            maxOutputTokens: 2400,
            temperature: 0.25
          });
        }

        const billing = await reconcileUsage(uid, hold.holdId, {
          aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata }],
          transcriptLookups
        });

        const paragraphs = (aiRes.data?.paragraphs || []).map((p) => String(p).trim()).filter(Boolean);
        const baseClips = hasTranscript
          ? sanitizeVideoClips(aiRes.data?.videoClips, paragraphs.length, videoDurationSec)
          : [];
        const videoClips = hasTranscript
          ? snapVideoClipsToTranscriptBoundaries(baseClips, yt.segments)
          : [];
        const transcriptSegments = hasTranscript
          ? yt.segments.slice(0, 600).map((seg) => ({
              s: Number(Number(seg.startSec || 0).toFixed(1)),
              e: Number(Number(seg.endSec || Number(seg.startSec || 0) + 2.5).toFixed(1)),
              t: String(seg.text || "").replace(/\s+/g, " ").trim()
            })).filter((x) => x.t.length > 0)
          : [];
        const captionNotice = hasTranscript
          ? ""
          : "This YouTube upload has no closed captions ([CC] is off), so timed Start/Stop clips and Live Synced Transcript aren't available. You can continue with full-video playback + reading & comprehension, or go back and choose a [CC]-enabled YouTube video for Live Synced Clips.";

        const inferredBricks = materialFirst
          ? {
              cefrLevel: normalizeCefr(aiRes.data?.inferredCefr, "B1"),
              theme: String(aiRes.data?.inferredTheme || videoTitle || "Video Discovery").trim().slice(0, 80),
              learningPointName: String(aiRes.data?.inferredLearningPoint || "Listening & Expressive Grammar").trim().slice(0, 100),
              learningPointProfile: VALID_PROFILES.has(aiRes.data?.inferredLearningPointProfile)
                ? aiRes.data.inferredLearningPointProfile
                : "grammar_syntax",
              suggestedVocab: normalizeVocabSuggestions(aiRes.data?.suggestedVocab)
            }
          : null;

        return {
          sourceMode: "youtube",
          sourceUrl: canonicalWatchUrl,
          youtubeVideoId: videoId,
          titleSuggestion: String(aiRes.data?.titleSuggestion || videoTitle).slice(0, 120),
          paragraphs,
          mainText: paragraphs.join("\n\n"),
          videoClips,
          transcriptSegments,
          captionGrounded: hasTranscript,
          captionsMissing: !hasTranscript,
          captionNotice,
          inferredBricks,
          citations: [{ title: videoTitle, url: canonicalWatchUrl }],
          billing
        };
      } catch (err) {
        await refundHold(uid, hold.holdId, err.message);
        functions.logger.warn(`YouTube processing failed for ${videoId}: ${err.message}`);
        return {
          captionsUnavailable: true,
          youtubeVideoId: videoId,
          message: `This YouTube video could not be processed automatically (${err.message || "restricted or too long"}). Try another public YouTube link (under 15 min) or paste a short transcript directly instead.`,
          billing: { customerChargeUsd: 0, rawGoogleCostUsd: 0 }
        };
      }
    }

    // --- (C3 & D) LESSON RE-INVIGORATION GENIE: GOOGLE SLIDES / GOOGLE DOCS / UPLOADED PPTX, DOCX, PDF, TXT, IMAGE, VIDEO, AUDIO ---
    if (sourceMode === "google_slides" || sourceMode === "google_doc" || sourceMode === "upload") {
      const storagePath = String(data?.storagePath || "").trim();
      const mimeType = String(data?.mimeType || "").toLowerCase();
      const fileName = String(data?.fileName || "").trim();
      const mediaDurationSec = Math.max(0, Math.min(900, Number(data?.mediaDurationSec || 0)));

      if (sourceMode === "upload") {
        if (!storagePath || !storagePath.startsWith(`studio_uploads/${uid}/`)) {
          throw new functions.https.HttpsError("permission-denied", "Invalid or unauthorized upload path.");
        }
      }

      const tempPathsToClean = [];
      if (storagePath) tempPathsToClean.push(storagePath);

      try {
        let extractedText = "";
        let sourceTitle = fileName || "Uploaded Lesson Material";
        let slideCount = 0;
        let isDeckOrDoc = false;
        let detectedYoutubeId = null;
        let linkedDriveVideo = null;
        let linkedVideoNote = "";
        let multimodalFilePart = null;
        let isVideoOrAudio = false;
        let isImage = false;
        let mediaSourceStoragePath = null;
        let mediaSourceMime = mimeType;
        let youtubeTranscriptBlock = "";

        const bucket = getStorage().bucket();

        // 1. Acquire source content before billing hold so private-link / bad-file errors cost $0.00!
        if (sourceMode === "google_slides") {
          const presId = extractGoogleSlidesId(sourceUrl);
          if (!presId) {
            throw new functions.https.HttpsError("invalid-argument", "Invalid Google Slides URL.");
          }
          const deck = await fetchGoogleSlidesDeck(presId, googleAccessToken);
          if (deck.privateAccess) {
            return {
              privateGoogleFile: true,
              fileKind: "slides",
              message:
                "This Google Slides presentation is private. Either set sharing to 'Anyone with the link → Viewer', download it as PowerPoint (.pptx) and drop it here, or click 'Connect Google Slides' below.",
              billing: { customerChargeUsd: 0, rawGoogleCostUsd: 0 }
            };
          }
          extractedText = deck.fullText;
          slideCount = deck.slideCount;
          sourceTitle = deck.title || "Google Slides Lesson";
          isDeckOrDoc = true;

          // Check for linked YouTube or Google Drive video inside the deck!
          if (deck.youtubeVideoIds?.length) {
            detectedYoutubeId = deck.youtubeVideoIds[0];
            const yt = await fetchYouTubeTranscript(detectedYoutubeId).catch(() => null);
            if (yt && yt.segments?.length) {
              youtubeTranscriptBlock = yt.segments
                .slice(0, 120)
                .map((s) => `[${Math.floor(s.startSec)}s-${Math.ceil(s.endSec)}s] ${s.text}`)
                .join("\n")
                .slice(0, 5500);
            }
          } else if (deck.driveFileIds?.length && !refreshWithLatestWeb) {
            const driveRes = await downloadDriveMediaToTempStorage(
              deck.driveFileIds[0],
              uid,
              `slide_${Date.now()}`,
              googleAccessToken
            );
            if (!driveRes.skipped) {
              linkedDriveVideo = driveRes;
              tempPathsToClean.push(driveRes.storagePath);
              multimodalFilePart = { fileData: { mimeType: driveRes.mimeType, fileUri: driveRes.gsUri } };
              isVideoOrAudio = true;
              mediaSourceStoragePath = driveRes.storagePath;
              mediaSourceMime = driveRes.mimeType;
            } else {
              linkedVideoNote = driveRes.reason;
            }
          }
        } else if (sourceMode === "google_doc") {
          const docId = extractGoogleDocId(sourceUrl);
          if (!docId) {
            throw new functions.https.HttpsError("invalid-argument", "Invalid Google Docs URL.");
          }
          const docRes = await fetchGoogleDocText(docId, googleAccessToken);
          if (docRes.privateAccess) {
            return {
              privateGoogleFile: true,
              fileKind: "doc",
              message:
                "This Google Doc is private. Set sharing to 'Anyone with the link → Viewer' or download as .docx / .pdf and drop it here.",
              billing: { customerChargeUsd: 0, rawGoogleCostUsd: 0 }
            };
          }
          extractedText = docRes.text;
          sourceTitle = "Google Doc Lesson";
          isDeckOrDoc = true;
        } else {
          // sourceMode === "upload" — inspect file type from storagePath & mimeType
          const lowerName = fileName.toLowerCase();
          const fileObj = bucket.file(storagePath);
          const [exists] = await fileObj.exists();
          if (!exists) {
            throw new functions.https.HttpsError("not-found", "Uploaded file could not be found. Please upload again.");
          }

          if (lowerName.endsWith(".pptx") || mimeType.includes("presentationml")) {
            const [buf] = await fileObj.download();
            const deck = await parsePptxBuffer(buf);
            extractedText = deck.fullText;
            slideCount = deck.slideCount;
            isDeckOrDoc = true;

            if (deck.youtubeVideoIds?.length) {
              detectedYoutubeId = deck.youtubeVideoIds[0];
              const yt = await fetchYouTubeTranscript(detectedYoutubeId).catch(() => null);
              if (yt && yt.segments?.length) {
                youtubeTranscriptBlock = yt.segments
                  .slice(0, 120)
                  .map((s) => `[${Math.floor(s.startSec)}s-${Math.ceil(s.endSec)}s] ${s.text}`)
                  .join("\n")
                  .slice(0, 5500);
              }
            } else if (deck.driveFileIds?.length && !refreshWithLatestWeb) {
              const driveRes = await downloadDriveMediaToTempStorage(
                deck.driveFileIds[0],
                uid,
                `pptx_${Date.now()}`,
                googleAccessToken
              );
              if (!driveRes.skipped) {
                linkedDriveVideo = driveRes;
                tempPathsToClean.push(driveRes.storagePath);
                multimodalFilePart = { fileData: { mimeType: driveRes.mimeType, fileUri: driveRes.gsUri } };
                isVideoOrAudio = true;
                mediaSourceStoragePath = driveRes.storagePath;
                mediaSourceMime = driveRes.mimeType;
              } else {
                linkedVideoNote = driveRes.reason;
              }
            }
          } else if (lowerName.endsWith(".docx") || mimeType.includes("wordprocessingml")) {
            const [buf] = await fileObj.download();
            const parsed = await parseDocxBuffer(buf);
            extractedText = parsed.fullText;
            isDeckOrDoc = true;
          } else if (lowerName.endsWith(".txt") || lowerName.endsWith(".md") || mimeType.startsWith("text/")) {
            const [buf] = await fileObj.download();
            extractedText = buf.toString("utf8").trim();
            isDeckOrDoc = true;
          } else if (lowerName.endsWith(".pdf") || mimeType === "application/pdf") {
            multimodalFilePart = {
              fileData: { mimeType: "application/pdf", fileUri: `gs://${bucket.name}/${storagePath}` }
            };
            isDeckOrDoc = true;
          } else if (mimeType.startsWith("image/") || /\.(jpg|jpeg|png|webp)$/i.test(lowerName)) {
            const safeImgMime = mimeType.startsWith("image/") ? mimeType : "image/jpeg";
            multimodalFilePart = {
              fileData: { mimeType: safeImgMime, fileUri: `gs://${bucket.name}/${storagePath}` }
            };
            isImage = true;
            mediaSourceStoragePath = storagePath;
            mediaSourceMime = safeImgMime;
          } else if (
            mimeType.startsWith("video/") ||
            mimeType.startsWith("audio/") ||
            /\.(mp4|mov|webm|mp3|m4a|wav)$/i.test(lowerName)
          ) {
            const safeMediaMime =
              mimeType.startsWith("video/") || mimeType.startsWith("audio/")
                ? mimeType
                : lowerName.endsWith(".mp3")
                ? "audio/mpeg"
                : lowerName.endsWith(".webm")
                ? "video/webm"
                : "video/mp4";
            multimodalFilePart = {
              fileData: { mimeType: safeMediaMime, fileUri: `gs://${bucket.name}/${storagePath}` }
            };
            isVideoOrAudio = true;
            mediaSourceStoragePath = storagePath;
            mediaSourceMime = safeMediaMime;
          } else {
            throw new functions.https.HttpsError(
              "invalid-argument",
              "Unsupported file format. Please upload PPTX, DOCX, PDF, TXT, Image (JPG/PNG/WebP), Video (MP4/MOV/WebM), or Audio (MP3/M4A)."
            );
          }
        }

        if (!extractedText && !multimodalFilePart) {
          throw new functions.https.HttpsError(
            "invalid-argument",
            "Could not extract any readable text or media from that file."
          );
        }

        // 2. Estimate USD credit hold accurately (scaling for video duration or multimodal docs)
        const pricing = await getPricing();
        const estimatedInputTokens = isVideoOrAudio
          ? Math.max(4000, Math.round((mediaDurationSec || 120) * 300))
          : multimodalFilePart
          ? 4500
          : Math.min(9000, Math.max(1800, Math.ceil(extractedText.length / 3)));

        const est = estimateOperationCost(
          {
            flashInputTokens: estimatedInputTokens + (refreshWithLatestWeb ? 1200 : 0),
            flashOutputTokens: 1800 + (refreshWithLatestWeb ? 800 : 0),
            searchQueries: refreshWithLatestWeb ? 1 : 0
          },
          pricing
        );
        const hold = await reserveCredit(uid, est.maxHoldUsd, {
          operation: `prepare_main_text_${sourceMode}`,
          fileName: sourceTitle.slice(0, 80),
          materialFirst,
          refreshWithLatestWeb
        });

        try {
          const aiCalls = [];
          const hasTimedVideo = Boolean(youtubeTranscriptBlock) || (isVideoOrAudio && mediaSourceMime.startsWith("video/"));

          const precedenceBlock = materialFirst
            ? `PRECEDENCE: MATERIAL-FIRST MODE.
Analyze this uploaded material and determine the ideal ESL curriculum bricks:
- "inferredCefr": exact CEFR level ("A0"|"A1"|"A2"|"B1"|"B2"|"C1"|"C2") — e.g. Pre-Intermediate = A2/B1.
- "inferredTheme": concise, engaging lesson Theme (2–6 words).
- "inferredLearningPoint": exact grammar, functional, or pronunciation Learning Point taught or best showcased by this material.
- "inferredLearningPointProfile": one of "grammar_tense"|"grammar_syntax"|"pronunciation_phonology"|"functional"|"vocabulary".
- "suggestedVocab": 6 lowercase single-word target ESL vocabulary words from the lesson.`
            : `PRECEDENCE: TEACHER-FIRST MODE (STRICT).
The teacher has explicitly locked:
- CEFR Level: ${cefrLevel}
- Theme: "${theme}"
- Learning Point: "${learningPointName}"
${buildCefrCalibrationRule(cefrLevel)}
These teacher choices ALWAYS WIN over any conflicting grammar point or level in the source material. Rewrite/adapt the reading passage so it aligns strictly to CEFR ${cefrLevel}, Theme "${theme}", and naturally showcases "${learningPointName}".`;

          const blueprintInstruction = adoptDeckPedagogy
            ? `TEACHER BLUEPRINT EXTRACTION:
If this material is an existing teaching deck, worksheet, or lesson plan, extract its pedagogical DNA into "teacherBlueprint" (preserving the teacher's exact grammar rules/explanations, example sentences, quiz questions with answer explanations, and group discussion/speaking scenarios). If it is NOT a teaching deck (e.g. a plain article or photo), return "teacherBlueprint": null.`
            : `Return "teacherBlueprint": null (do NOT import conflicting grammar rules from the source).`;

          const modeSpecificTask = isImage
            ? imageIntent === "ocr"
              ? `TASK (IMAGE OCR): Read and transcribe the text visible in this image, then shape it into 3–4 clean, engaging ESL reading paragraphs calibrated to the target CEFR level and learning point.`
              : `TASK (SCENE IMAGE): Study this scene/photo carefully and write an engaging, vivid 3–4 paragraph ESL reading passage or short story inspired by what is happening in the image, naturally weaving in the Theme and Learning Point.`
            : hasTimedVideo
            ? `TASK (VIDEO / SLIDES + VIDEO): Watch/analyze the video${extractedText ? " together with the teaching slides below" : ""}. Write 4 clean plain-text reading paragraphs (~180-260 words total) capturing the core story/talk, AND select up to 6 distinct, chronologically ordered short video clips (10–25 seconds each, non-overlapping) mapped to paraIdx 0..3. CRITICAL CLIP BOUNDARY RULE: Each clip MUST begin at the start of a spoken sentence and set endSec 1–2 seconds AFTER the speaker completes a full sentence at a natural pause — NEVER end mid-sentence or mid-clause (verify duration matches ~2.5 spoken words/sec).`
            : `TASK (DOCUMENT / LESSON DECK): Transform this source material into a rich, cohesive, classroom-ready 3–4 paragraph ESL reading passage (~170-260 words total) that anchors the lesson. ${refreshWithLatestWeb ? "Note: this passage is a fallback; a fresh web story will also be synthesized right after." : ""}`;

          const promptText = `You are an expert British ESL curriculum designer and Lesson Re-Invigoration Genie.
${precedenceBlock}

${modeSpecificTask}

${blueprintInstruction}

${PLAIN_PROSE_RULE}

${extractedText ? `SOURCE MATERIAL TEXT (${slideCount ? `${slideCount} slides` : sourceTitle}):\n${extractedText.slice(0, 14000)}\n` : ""}
${youtubeTranscriptBlock ? `LINKED YOUTUBE TIMED TRANSCRIPT:\n${youtubeTranscriptBlock}\n` : ""}

Return STRICT JSON:
{
  "titleSuggestion": string,
  "paragraphs": [string, string, string, string],
  ${hasTimedVideo ? `"videoClips": [{ "id": 1, "startSec": number, "endSec": number, "title": string, "transcript": string, "paraIdx": number }],` : ""}
  ${materialFirst ? `"inferredCefr": "A0"|"A1"|"A2"|"B1"|"B2"|"C1"|"C2",
  "inferredTheme": string,
  "inferredLearningPoint": string,
  "inferredLearningPointProfile": "grammar_tense"|"grammar_syntax"|"pronunciation_phonology"|"functional"|"vocabulary",
  "suggestedVocab": [string, string, string, string, string, string],` : ""}
  "teacherBlueprint": null | {
    "summary": string,
    "grammarRules": [string],
    "exampleSentences": [string],
    "quizQuestions": [string],
    "discussionPrompts": [string]
  }
}`;

          const contents = multimodalFilePart
            ? [{ role: "user", parts: [multimodalFilePart, { text: promptText }] }]
            : promptText;

          // Strict Vertex AI constrained-decoding schema prevents malformed quotes/commas in long slide+video JSON
          const schemaProps = {
            titleSuggestion: { type: "STRING" },
            paragraphs: { type: "ARRAY", items: { type: "STRING" } }
          };
          const requiredProps = ["titleSuggestion", "paragraphs"];

          if (adoptDeckPedagogy) {
            schemaProps.teacherBlueprint = {
              type: "OBJECT",
              nullable: !isDeckOrDoc,
              properties: {
                summary: { type: "STRING" },
                grammarRules: { type: "ARRAY", items: { type: "STRING" } },
                exampleSentences: { type: "ARRAY", items: { type: "STRING" } },
                quizQuestions: { type: "ARRAY", items: { type: "STRING" } },
                discussionPrompts: { type: "ARRAY", items: { type: "STRING" } }
              },
              required: ["summary", "grammarRules", "exampleSentences", "quizQuestions", "discussionPrompts"]
            };
            if (isDeckOrDoc) {
              requiredProps.push("teacherBlueprint");
            }
          }

          if (hasTimedVideo) {
            schemaProps.videoClips = {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  id: { type: "INTEGER" },
                  startSec: { type: "NUMBER" },
                  endSec: { type: "NUMBER" },
                  title: { type: "STRING" },
                  transcript: { type: "STRING" },
                  paraIdx: { type: "INTEGER" }
                },
                required: ["id", "startSec", "endSec", "title", "transcript", "paraIdx"]
              }
            };
          }
          if (materialFirst) {
            schemaProps.inferredCefr = { type: "STRING", enum: ["A0", "A1", "A2", "B1", "B2", "C1", "C2"] };
            schemaProps.inferredTheme = { type: "STRING" };
            schemaProps.inferredLearningPoint = { type: "STRING" };
            schemaProps.inferredLearningPointProfile = {
              type: "STRING",
              enum: ["grammar_tense", "grammar_syntax", "pronunciation_phonology", "functional", "vocabulary"]
            };
            schemaProps.suggestedVocab = { type: "ARRAY", items: { type: "STRING" } };
            requiredProps.push("inferredCefr", "inferredTheme", "inferredLearningPoint", "inferredLearningPointProfile", "suggestedVocab");
          }

          const responseSchema = {
            type: "OBJECT",
            properties: schemaProps,
            required: requiredProps
          };

          const aiRes = await generateStructuredJson({
            model: GEMINI_MODELS.FLASH,
            contents,
            responseSchema,
            thinkingBudget: 0,
            maxOutputTokens: 4096,
            temperature: 0.3
          });
          aiCalls.push({ model: aiRes.model, usageMetadata: aiRes.usageMetadata });

          const d = aiRes.data || {};
          let paragraphs = (Array.isArray(d.paragraphs) ? d.paragraphs : [])
            .map((p) => String(p).trim())
            .filter(Boolean);
          let titleSuggestion = String(d.titleSuggestion || sourceTitle).slice(0, 120);
          let citations = sourceUrl ? [{ title: sourceTitle, url: sourceUrl }] : [];
          let videoClips = hasTimedVideo ? sanitizeVideoClips(d.videoClips, Math.max(1, paragraphs.length)) : [];

          const inferredBricks = materialFirst
            ? {
                cefrLevel: normalizeCefr(d.inferredCefr, "B1"),
                theme: String(d.inferredTheme || titleSuggestion || "Everyday English").trim().slice(0, 80),
                learningPointName: String(d.inferredLearningPoint || "Core Grammar & Expression").trim().slice(0, 110),
                learningPointProfile: VALID_PROFILES.has(d.inferredLearningPointProfile)
                  ? d.inferredLearningPointProfile
                  : "grammar_syntax",
                suggestedVocab: normalizeVocabSuggestions(d.suggestedVocab)
              }
            : null;

          const teacherBlueprint = adoptDeckPedagogy ? sanitizeBlueprint(d.teacherBlueprint, linkedVideoNote) : null;

          // 3. Optional "Genie Combo": Keep deck's CEFR, Theme, Learning Point & Blueprint,
          //    but refresh Main_Text with a brand-new, up-to-date Google Search grounded story!
          let searchQueriesUsed = 0;
          if (refreshWithLatestWeb) {
            const targetCefr = inferredBricks?.cefrLevel || cefrLevel;
            const targetTheme = inferredBricks?.theme || theme || titleSuggestion;
            const targetLp = inferredBricks?.learningPointName || learningPointName || "Core English";
            const webRes = await runLatestWebSearchPass({
              cefrLevel: targetCefr,
              theme: targetTheme,
              learningPointName: targetLp
            });
            aiCalls.push({ model: webRes.aiRes.model, usageMetadata: webRes.aiRes.usageMetadata });
            searchQueriesUsed = 1;
            if (webRes.paragraphs.length) {
              paragraphs = webRes.paragraphs;
              titleSuggestion = webRes.titleSuggestion;
              citations = [...webRes.citations, ...citations].slice(0, 5);
              videoClips = [];
              detectedYoutubeId = null;
            }
          }

          // 4. Optional Media Promotion: If teacher wants their scene photo or video clips displayed inside Layer 3
          let lessonImageUrl = null;
          let lessonVideoUrl = null;
          if (includeMediaInLesson && !refreshWithLatestWeb && mediaSourceStoragePath) {
            if (isImage) {
              lessonImageUrl = await promoteTempMediaToPublicCdn(
                mediaSourceStoragePath,
                uid,
                mediaSourceMime,
                fileName || "scene.jpg"
              );
            } else if (isVideoOrAudio && mediaSourceMime.startsWith("video/")) {
              lessonVideoUrl = await promoteTempMediaToPublicCdn(
                mediaSourceStoragePath,
                uid,
                mediaSourceMime,
                fileName || "lesson_video.mp4"
              );
            }
          }

          const billing = await reconcileUsage(uid, hold.holdId, {
            aiCalls,
            searchQueries: searchQueriesUsed
          });

          return {
            sourceMode: refreshWithLatestWeb
              ? "genie_web_refresh"
              : detectedYoutubeId
              ? "youtube"
              : isDeckOrDoc
              ? sourceMode
              : isImage
              ? `image_${imageIntent}`
              : isVideoOrAudio
              ? "local_video"
              : "upload",
            sourceUrl,
            titleSuggestion,
            paragraphs,
            mainText: paragraphs.join("\n\n"),
            youtubeVideoId: detectedYoutubeId,
            videoClips,
            lessonImageUrl,
            lessonVideoUrl,
            inferredBricks,
            teacherBlueprint,
            linkedVideoNote,
            slideCount,
            citations,
            billing
          };
        } catch (err) {
          await refundHold(uid, hold.holdId, err.message);
          throw new functions.https.HttpsError("internal", `Failed to analyze uploaded material: ${err.message}`);
        }
      } finally {
        await Promise.all(tempPathsToClean.map(deleteTempStorageSafe));
      }
    }

    throw new functions.https.HttpsError("invalid-argument", `Unsupported sourceMode: ${sourceMode}`);
  });
