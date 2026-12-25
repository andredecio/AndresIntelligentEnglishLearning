// functions/lessonStudio/wordClearing.js
// Avatar-Guided Recursive Word-Clearing (Depth <= 4)
// - $0.00 Default Tier: Global shared `vocabulary/{lowercaseWord}` cache + deterministic morphological fallback
// - Opt-In Paid AI Tier: Live uncached lookup & 3-sentence meaning evaluation ONLY when
//   lesson.advancedAi.enabled === true && lesson.advancedAi.wordClearingAiEnabled !== false,
//   strictly billed against the lesson's Hard Spend Cap via billingService.js.

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";
import { GEMINI_MODELS, generateStructuredJson } from "../helpers/gemini.js";
import { sanitizeIpaNoSlashes, splitCleanIpaToSyllableIds } from "./phonologyHelper.js";
import { getPhonemeIDsFromSyllableIPA } from "../helpers/ipaUtils.js";
import {
  getPricing,
  estimateOperationCost,
  reserveLessonAiSpend,
  reconcileLessonAiSpend,
  refundLessonAiSpend
} from "../helpers/billingService.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

export const MAX_WORD_CLEARING_DEPTH = 4;

const COMMON_PREFIXES = ["un", "re", "pre", "dis", "mis", "non", "over", "under", "sub", "inter", "trans", "anti", "auto", "bi", "co", "de", "en", "ex", "in", "im", "mid", "out", "post", "semi", "super"];
const COMMON_SUFFIXES = ["tion", "sion", "ment", "ness", "able", "ible", "ful", "less", "ous", "ive", "ing", "ed", "er", "est", "ly", "al", "ic", "ity", "ize", "ise", "en", "s", "es"];

export function normalizeWordClearingToken(raw) {
  return String(raw || "")
    .toLowerCase()
    .trim()
    .replace(/^[^a-z]+|[^a-z-]+$/g, "")
    .slice(0, 48);
}

export function clampClearingDepth(depth) {
  const n = Math.floor(Number(depth || 1));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(MAX_WORD_CLEARING_DEPTH, n);
}

export function deriveHeuristicComponents(word) {
  const clean = normalizeWordClearingToken(word);
  if (!clean) return { prefix: null, root: "", infix: null, suffix: null };
  let rem = clean;
  let prefix = null;
  let suffix = null;
  for (const p of COMMON_PREFIXES) {
    if (rem.length > p.length + 2 && rem.startsWith(p)) {
      prefix = p;
      rem = rem.slice(p.length);
      break;
    }
  }
  for (const s of COMMON_SUFFIXES) {
    if (rem.length > s.length + 2 && rem.endsWith(s)) {
      suffix = s;
      rem = rem.slice(0, rem.length - s.length);
      break;
    }
  }
  return { prefix, root: rem || clean, infix: null, suffix };
}

async function resolveCachedSyllableTree(d = {}, word = "") {
  try {
    const rawIpa = sanitizeIpaNoSlashes(d.ipa || d.IPA || d.phonetic || "");
    let sylIds = Array.isArray(d.MODULEID_ARRAY) && d.MODULEID_ARRAY.length
      ? d.MODULEID_ARRAY.map((x) => sanitizeIpaNoSlashes(x)).filter(Boolean)
      : rawIpa
        ? splitCleanIpaToSyllableIds(rawIpa)
        : [];
    if (!sylIds.length && d.syllables) {
      sylIds = String(d.syllables).split(/[·.\-\s]+/).map((x) => x.trim()).filter(Boolean);
    }
    if (!sylIds.length && word) sylIds = [word];
    const uniqueSylIds = [...new Set(sylIds)];

    const sylMap = new Map();
    if (uniqueSylIds.length) {
      const sylSnaps = await db.getAll(...uniqueSylIds.map((id) => db.collection("syllables").doc(id)));
      sylSnaps.forEach((snap, idx) => {
        const sid = uniqueSylIds[idx];
        const sd = snap.exists ? snap.data() || {} : {};
        const phIds = Array.isArray(sd.MODULEID_ARRAY) && sd.MODULEID_ARRAY.length
          ? sd.MODULEID_ARRAY
          : getPhonemeIDsFromSyllableIPA(sid);
        sylMap.set(sid, {
          id: sid,
          ipa: sid,
          audioUrl: sd.audioUrl || sd.AUDIOURL || null,
          phonemeIds: phIds
        });
      });
    }

    const allPhIds = [...new Set(uniqueSylIds.flatMap((id) => sylMap.get(id)?.phonemeIds || []))];
    const phMap = new Map();
    if (allPhIds.length) {
      const phSnaps = await db.getAll(...allPhIds.map((id) => db.collection("phonemes").doc(id)));
      phSnaps.forEach((snap, idx) => {
        const pid = allPhIds[idx];
        const pd = snap.exists ? snap.data() || {} : {};
        phMap.set(pid, {
          id: pid,
          symbol: pd.IPA_SYMBOL || pid,
          title: pd.TITLE || pid,
          category: pd.THEME || "",
          description: pd.DESCRIPTION || "",
          audioUrl: pd.audioUrl || null
        });
      });
    }

    return sylIds.map((sid) => {
      const s = sylMap.get(sid) || { id: sid, ipa: sid, audioUrl: null, phonemeIds: [] };
      const phIds = s.phonemeIds || [];
      return {
        id: sid,
        ipa: sid,
        audioUrl: s.audioUrl || null,
        phonemeIds: phIds,
        phonemes: phIds.map((pid) => phMap.get(pid) || { id: pid, symbol: pid, title: pid, category: "", description: "", audioUrl: null })
      };
    });
  } catch (_) {
    return [];
  }
}

function formatStoredWordClearing(word, d = {}, source = "vocabulary_cache", syllableTree = []) {
  const def = d.definition || d.DEFINITION || `Meaning of "${word}"`;
  const sentence = d.exampleSentence || d.sentence || `Look closely at how "${word}" is used here.`;
  const allMeanings = Array.isArray(d.allMeanings) && d.allMeanings.length
    ? d.allMeanings
    : [{ pos: d.pos || d.WORD_TYPE || "word", definition: def, example: sentence.replace("_____", word), isPrimary: true }];

  return {
    word,
    ipa: sanitizeIpaNoSlashes(d.ipa || d.IPA || d.phonetic || word),
    pos: d.pos || d.WORD_TYPE || allMeanings[0]?.pos || "word",
    syllables: d.syllables || word,
    syllableTree: Array.isArray(syllableTree) ? syllableTree : [],
    definition: def,
    sentence,
    tip: d.tip || "",
    originLanguage: d.originLanguage || "English",
    etymologyNote: d.etymologyNote || "",
    components: d.components && typeof d.components === "object"
      ? d.components
      : deriveHeuristicComponents(word),
    allMeanings,
    imageUrl: d.IMAGEURL || d.imageUrl || null,
    audioUrl: d.audioUrl || d.AUDIOURL || d.ukAudioUrl || null,
    source
  };
}

const BUILTIN_TINY_WORDS = {
  a: {
    ipa: "ə",
    pos: "article",
    syllables: "a",
    definition: "Used before a singular noun to mean 'one' (for example: a book, a student).",
    exampleSentence: "I am _____ student.",
    originLanguage: "Old English",
    etymologyNote: "Shortened form of Old English 'ān' (meaning 'one').",
    allMeanings: [
      { pos: "article", definition: "One single thing or person (used before consonant sounds).", example: "She is a teacher.", isPrimary: true },
      { pos: "article", definition: "Each or every (in rates like 'twice a day').", example: "We meet once a week.", isPrimary: false }
    ]
  },
  i: {
    ipa: "aɪ",
    pos: "pronoun",
    syllables: "I",
    definition: "The word you use to talk about yourself as the subject of a sentence.",
    exampleSentence: "_____ am happy to meet you.",
    originLanguage: "Old English",
    etymologyNote: "From Old English 'ic', always written with a capital letter 'I'.",
    allMeanings: [
      { pos: "pronoun", definition: "Used by a speaker or writer to refer to themselves.", example: "I live in London.", isPrimary: true }
    ]
  }
};

function candidateStemLookups(word) {
  const cands = [word];
  if (word.length > 3 && word.endsWith("ies")) cands.push(`${word.slice(0, -3)}y`);
  if (word.length > 3 && word.endsWith("es")) cands.push(word.slice(0, -2));
  if (word.length > 2 && word.endsWith("s") && !word.endsWith("ss")) cands.push(word.slice(0, -1));
  if (word.length > 4 && word.endsWith("ing")) {
    cands.push(word.slice(0, -3));
    cands.push(`${word.slice(0, -3)}e`);
  }
  if (word.length > 3 && word.endsWith("ed")) {
    cands.push(word.slice(0, -2));
    cands.push(word.slice(0, -1));
  }
  return [...new Set(cands)];
}

export const lookupWordClearing = regionalFunctions.https.onCall(async (data, context) => {
  const rawToken = String(data?.word || "").trim();
  const word = normalizeWordClearingToken(rawToken);
  const depth = clampClearingDepth(data?.depth);
  const lessonId = String(data?.lessonId || "").trim();
  const cefrLevel = String(data?.cefrLevel || "B1").toUpperCase();
  const contextSentence = String(data?.contextSentence || "").trim().slice(0, 260);
  const looksProperName = Boolean(data?.isProperName);

  if (!word || word.length < 1) {
    throw new functions.https.HttpsError("invalid-argument", "A valid English word is required.");
  }

  // 1. Always check global `vocabulary` collection first ($0.00 AI cost!), including plural/inflection stems
  let vocabRef = db.collection("vocabulary").doc(word);
  let vocabSnap = await vocabRef.get();
  if (!vocabSnap.exists) {
    for (const stem of candidateStemLookups(word).slice(1)) {
      const stemSnap = await db.collection("vocabulary").doc(stem).get();
      if (stemSnap.exists) {
        vocabSnap = stemSnap;
        break;
      }
    }
  }
  if (vocabSnap.exists) {
    const existing = vocabSnap.data() || {};
    const hasRich = Boolean(
      (existing.definition || existing.DEFINITION) &&
      Array.isArray(existing.allMeanings) &&
      existing.allMeanings.length > 0 &&
      existing.originLanguage &&
      existing.components
    );
    if (hasRich) {
      const sylTree = await resolveCachedSyllableTree(existing, word);
      return {
        ...formatStoredWordClearing(word, existing, "global_vocabulary_cache", sylTree),
        depth,
        aiUsed: false
      };
    }
  }

  // 1b. Built-in $0.00 definitions for essential 1-letter words ('a', 'I') and proper names (e.g. 'Anna')
  if (!vocabSnap.exists && BUILTIN_TINY_WORDS[word]) {
    const bw = BUILTIN_TINY_WORDS[word];
    const sylTree = await resolveCachedSyllableTree(bw, word);
    return {
      ...formatStoredWordClearing(word === "i" ? "I" : word, bw, "builtin_foundation", sylTree),
      depth,
      aiUsed: false
    };
  }
  if (!vocabSnap.exists && looksProperName) {
    const titled = rawToken.replace(/[^a-zA-Z-]/g, "") || word;
    return {
      ...formatStoredWordClearing(
        titled,
        {
          pos: "proper noun",
          definition: `"${titled}" is a proper name (a specific person, place, or brand) rather than a general dictionary word.`,
          exampleSentence: `Hello, my name is ${titled}.`,
          originLanguage: "Proper Name",
          etymologyNote: "Proper nouns always begin with a capital letter in English."
        },
        "proper_noun_fastpath",
        []
      ),
      depth,
      aiUsed: false
    };
  }

  // 2. Check whether Opt-In Paid AI Word-Clearing is active for this lesson & signed-in user
  let canUsePaidAi = false;
  if (
    lessonId &&
    context.auth &&
    context.auth.token.firebase?.sign_in_provider !== "anonymous"
  ) {
    const lessonSnap = await db.collection("LESSON").doc(lessonId).get();
    if (lessonSnap.exists) {
      const lesson = lessonSnap.data() || {};
      if (
        lesson.advancedAi?.enabled === true &&
        lesson.advancedAi?.wordClearingAiEnabled !== false &&
        lesson.ownerUid
      ) {
        canUsePaidAi = true;
      }
    }
  }

  if (!canUsePaidAi) {
    const existing = vocabSnap.exists ? vocabSnap.data() || {} : {};
    const sylTree = vocabSnap.exists ? await resolveCachedSyllableTree(existing, word) : [];
    return {
      ...formatStoredWordClearing(word, existing, vocabSnap.exists ? "global_vocabulary_partial" : "free_cdn_fallback", sylTree),
      depth,
      aiUsed: false
    };
  }

  // 3. Opt-In Paid AI lookup billed strictly via reserveLessonAiSpend / reconcileLessonAiSpend
  const pricing = await getPricing();
  const est = estimateOperationCost({ liteInputTokens: 420, liteOutputTokens: 320 }, pricing);
  const hold = await reserveLessonAiSpend(lessonId, Math.max(0.001, est.maxHoldUsd), {
    operation: "word_clearing_lookup",
    studentUid: context.auth.uid,
    word
  });

  try {
    const prompt = `Clear the English word "${word}" for a CEFR ${cefrLevel} learner${contextSentence ? ` in this sentence: "${contextSentence}"` : ""}.
${cefrLevel === "A0" || cefrLevel === "A1" ? "Use warm, simple 5-8 word beginner explanations." : ""}
Return STRICT JSON:
{
  "ipa": string (British RP IPA without slashes, dot-delimited syllables),
  "pos": "noun" | "verb" | "adjective" | "adverb" | "preposition" | "pronoun" | "conjunction" | "phrase",
  "syllables": string,
  "definition": string (clear learner-level definition matching context),
  "exampleSentence": string (one clear example sentence with _____ replacing "${word}"),
  "originLanguage": string,
  "etymologyNote": string (concise root origin explanation, max 20 words),
  "components": { "prefix": string | null, "root": string, "infix": string | null, "suffix": string | null },
  "allMeanings": [{ "pos": string, "definition": string, "example": string, "isPrimary": boolean }]
}`;

    const aiRes = await generateStructuredJson({
      model: GEMINI_MODELS.FLASH_LITE,
      prompt,
      thinkingBudget: 0,
      maxOutputTokens: 520,
      temperature: 0.2
    });

    const m = aiRes.data || {};
    const existing = vocabSnap.exists ? vocabSnap.data() || {} : {};
    const def = String(m.definition || existing.definition || `Meaning of ${word}`).trim();
    const sentence = String(m.exampleSentence || existing.exampleSentence || `We use _____ in this sentence.`).trim();
    const comps = m.components && typeof m.components === "object"
      ? {
          prefix: m.components.prefix ? String(m.components.prefix).trim() : null,
          root: String(m.components.root || word).trim(),
          infix: m.components.infix ? String(m.components.infix).trim() : null,
          suffix: m.components.suffix ? String(m.components.suffix).trim() : null
        }
      : deriveHeuristicComponents(word);
    const allMeanings = Array.isArray(m.allMeanings) && m.allMeanings.length
      ? m.allMeanings.slice(0, 4).map((x, idx) => ({
          pos: String(x?.pos || m.pos || "word").trim(),
          definition: String(x?.definition || def).trim(),
          example: String(x?.example || "").trim(),
          isPrimary: typeof x?.isPrimary === "boolean" ? x.isPrimary : idx === 0
        }))
      : [{ pos: m.pos || "word", definition: def, example: sentence.replace("_____", word), isPrimary: true }];

    const patch = {
      word,
      ipa: sanitizeIpaNoSlashes(m.ipa || existing.ipa || word),
      IPA: sanitizeIpaNoSlashes(m.ipa || existing.ipa || word),
      pos: existing.pos || m.pos || "word",
      WORD_TYPE: existing.WORD_TYPE || m.pos || "word",
      syllables: existing.syllables || m.syllables || word,
      definition: existing.definition || def,
      exampleSentence: existing.exampleSentence || sentence,
      originLanguage: String(m.originLanguage || existing.originLanguage || "English").trim(),
      etymologyNote: String(m.etymologyNote || existing.etymologyNote || "").trim(),
      components: comps,
      allMeanings,
      updatedAt: FieldValue.serverTimestamp()
    };
    if (!vocabSnap.exists) {
      patch.createdAt = FieldValue.serverTimestamp();
      patch.translations = {};
    }
    await vocabRef.set(patch, { merge: true });

    await reconcileLessonAiSpend(
      lessonId,
      hold.teacherUid,
      hold.holdId,
      { aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata }] },
      { operation: "word_clearing_lookup", studentUid: context.auth.uid, word }
    );

    return {
      ...formatStoredWordClearing(word, { ...existing, ...patch }, "ai_enriched_cached"),
      depth,
      aiUsed: true
    };
  } catch (err) {
    await refundLessonAiSpend(lessonId, hold.teacherUid, hold.holdId, err.message);
    functions.logger.warn(`lookupWordClearing fallback for "${word}":`, err.message);
    const existing = vocabSnap.exists ? vocabSnap.data() || {} : {};
    return {
      ...formatStoredWordClearing(word, existing, "fallback_after_error"),
      depth,
      aiUsed: false
    };
  }
});

export const evaluateWordClearingSentence = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Please sign in with Google to check sentences with AI.");
  }

  const lessonId = String(data?.lessonId || "").trim();
  const word = normalizeWordClearingToken(data?.word);
  const meaning = String(data?.meaning || "").trim().slice(0, 220);
  const sentences = Array.isArray(data?.sentences)
    ? data.sentences.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 3)
    : [];

  if (!lessonId || !word || sentences.length === 0) {
    throw new functions.https.HttpsError("invalid-argument", "lessonId, word, and at least 1 sentence are required.");
  }

  const lessonSnap = await db.collection("LESSON").doc(lessonId).get();
  if (!lessonSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Lesson not found.");
  }
  const lesson = lessonSnap.data() || {};
  if (lesson.advancedAi?.enabled !== true || lesson.advancedAi?.wordClearingAiEnabled === false) {
    throw new functions.https.HttpsError("failed-precondition", "AI Word-Clearing is not enabled for this lesson.");
  }

  const cefrLevel = String(lesson.CEFR_LEVEL || "B1").toUpperCase();
  const pricing = await getPricing();
  const est = estimateOperationCost({ liteInputTokens: 480, liteOutputTokens: 220 }, pricing);
  const hold = await reserveLessonAiSpend(lessonId, Math.max(0.001, est.maxHoldUsd), {
    operation: "word_clearing_sentence_eval",
    studentUid: context.auth.uid,
    word
  });

  try {
    const prompt = `You are a warm British ESL teacher checking a CEFR ${cefrLevel} student's sentences using the target word "${word}" (meaning: "${meaning || word}").
${cefrLevel === "A0" || cefrLevel === "A1" ? "Keep feedback in very short, warm 5-8 word beginner sentences." : "Keep feedback warm, constructive, and concise (1-2 sentences per item)."}
STUDENT SENTENCES:
${sentences.map((s, i) => `${i + 1}. "${s}"`).join("\n")}

Return STRICT JSON:
{
  "allCorrect": boolean,
  "items": [{ "index": number, "correct": boolean, "feedback": string }],
  "overallPraise": string
}`;

    const aiRes = await generateStructuredJson({
      model: GEMINI_MODELS.FLASH_LITE,
      prompt,
      thinkingBudget: 0,
      maxOutputTokens: 400,
      temperature: 0.25
    });

    await reconcileLessonAiSpend(
      lessonId,
      hold.teacherUid,
      hold.holdId,
      { aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata }] },
      { operation: "word_clearing_sentence_eval", studentUid: context.auth.uid, word }
    );

    return {
      ok: true,
      word,
      ...(aiRes.data || {})
    };
  } catch (err) {
    await refundLessonAiSpend(lessonId, hold.teacherUid, hold.holdId, err.message);
    throw new functions.https.HttpsError("internal", `Could not evaluate sentences: ${err.message}`);
  }
});
