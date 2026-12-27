// functions/lessonStudio/compileLessonPayload.js
// Master Layer 2 Lesson Compiler:
// - Supports: 'new', 'clone_tabs_only' ($0.00 AI), 'clone_partial' (smart learning_point adaptation), 'clone_full'
// - Runs JIT global lowercase `vocabulary` enrichment (high-res gemini-3.1-flash-image + British Cloud TTS MP3)
// - Runs JIT global `Themes.studioBackdropUrl` enrichment (Virtual Broadcast Studio Evocation backdrop, cached once forever)
// - Generates structured `compiled_json_payload` with adaptive learningPointProfile renderers (never raw inline HTML spans!)
// - Publishes sanitized student-safe JSON to Firebase Storage CDN (`lesson_cdn/{lessonId}/v{version}.json` & `latest.json`)
// - Reconciles exact USD usage atomically via billingService.js (or 100% refund on error)

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";
import {
  GEMINI_MODELS,
  generateStructuredJson,
  generateHighResImage
} from "../helpers/gemini.js";
import {
  getPricing,
  estimateOperationCost,
  reserveCredit,
  reconcileUsage,
  refundHold
} from "../helpers/billingService.js";
import {
  uploadCdnBuffer,
  synthesizeAndUploadTts,
  slugify
} from "./mediaHelper.js";
import {
  resolveWordSyllablePhonemeTree,
  sanitizeIpaNoSlashes,
  splitCleanIpaToSyllableIds
} from "./phonologyHelper.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

export const DEFAULT_ENABLED_TABS = [
  "first",
  "a_form",
  "b_meaning",
  "transform",
  "c_prac_form",
  "d_prac_meaning",
  "e_reading",
  "f_listening",
  "g_comp",
  "k_gap_text",
  "l_true_false",
  "h_quiz",
  "i_gap_sent",
  "j_unscramble",
  "n_flashcards",
  "o_img_match",
  "p_wordsearch",
  "q_crossword",
  "r_cipher",
  "m_wheel"
];

export const VALID_CEFR_LEVELS = new Set(["A0", "A1", "A2", "B1", "B2", "C1", "C2"]);

export function sanitizeEnabledTabsForCefr(tabs, cefrLevel) {
  const lvl = String(cefrLevel || "B1").toUpperCase();
  const base = Array.isArray(tabs) && tabs.length ? tabs.map((t) => String(t)) : [...DEFAULT_ENABLED_TABS];
  if (lvl === "A0") {
    return base.filter((t) => t !== "a_form" && t !== "d_prac_meaning");
  }
  return base;
}

export function buildCefrCloneTitle(sourceTitle, targetCefr) {
  const band = String(targetCefr || "B1").trim().toUpperCase();
  const base = String(sourceTitle || "Untitled Lesson")
    .trim()
    .replace(/\s*\((?:A0|A1|A2|B1|B2|C1|C2)\)\s*$/i, "")
    .trim();
  return `${base || "Untitled Lesson"} (${band})`.slice(0, 180);
}

export function sanitizeUnscrambleItems(items) {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    const cleanTarget = (Array.isArray(item?.target) ? item.target : [])
      .map((tok) => String(tok || "").trim().replace(/^\.+|\.+$/g, "").trim())
      .filter((tok) => tok.length > 0 && tok !== ".");
    return {
      ...item,
      target: cleanTarget
    };
  }).filter((item) => item.target.length > 0);
}

/**
 * Ensures { before, after } blank-fill items never embed literal "___" or "[blank]"
 * markers inside before/after — moving any inline blank cleanly into the split point.
 */
export function normalizeBlankSplit(rawBefore, rawAfter) {
  let before = String(rawBefore ?? "");
  let after = String(rawAfter ?? "");
  const BLANK_RE = /_{2,}|\[blank\]/i;

  if (BLANK_RE.test(before)) {
    const idx = before.search(BLANK_RE);
    const matchLen = before.match(BLANK_RE)[0].length;
    const left = before.slice(0, idx);
    const right = before.slice(idx + matchLen);
    const cleanAfter = after.replace(BLANK_RE, "").trim();
    before = left;
    if (right.trim() && cleanAfter) {
      after = `${right.replace(/\s+$/, "")} ${cleanAfter}`;
    } else if (right.trim()) {
      after = right;
    } else {
      after = after.replace(BLANK_RE, "");
    }
  } else if (BLANK_RE.test(after)) {
    const idx = after.search(BLANK_RE);
    const matchLen = after.match(BLANK_RE)[0].length;
    const left = after.slice(0, idx);
    const right = after.slice(idx + matchLen);
    if (before.trim() && left.trim()) {
      before = `${before.replace(/\s+$/, "")} ${left.replace(/^\s+/, "")}`;
    } else if (left.trim()) {
      before = left;
    }
    after = right;
  }

  before = before.replace(/_{2,}/g, "").replace(/^\s+/, "");
  if (before.length && !/\s$/.test(before) && !/["'([{-]$/.test(before)) {
    before = `${before} `;
  }
  after = after.replace(/_{2,}/g, "").replace(/\s+$/, "");
  if (after.length && !/^\s/.test(after) && !/^[.,!?;:'")\]}-]/.test(after)) {
    after = ` ${after}`;
  }
  return { before, after };
}

export function sanitizeBlankItems(items, onlyWhen = null) {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    if (!item || typeof item !== "object") return item;
    if (onlyWhen && !onlyWhen(item)) return item;
    const { before, after } = normalizeBlankSplit(item.before, item.after);
    return { ...item, before, after };
  });
}

const VALID_PROFILES = new Set([
  "grammar_tense",
  "grammar_syntax",
  "pronunciation_phonology",
  "functional",
  "vocabulary"
]);

function inferLearningPointProfile(lpName, providedProfile) {
  if (VALID_PROFILES.has(providedProfile)) return providedProfile;
  const s = String(lpName || "").toLowerCase();
  if (/(pronunci|phonem|syllab|stress|intonation|ending|minimal pair|-ed|-s sound|vowel|consonant)/i.test(s)) {
    return "pronunciation_phonology";
  }
  if (/(present|past|future|perfect|continuous|tense|conditional|used to|going to|will |modal)/i.test(s)) {
    return "grammar_tense";
  }
  if (/(polite|request|apolog|agree|disagree|register|formal|informal|idiom|suggest|advice|greet)/i.test(s)) {
    return "functional";
  }
  if (/(collocation|phrasal verb|prefix|suffix|synonym|antonym|vocab|lexis)/i.test(s)) {
    return "vocabulary";
  }
  return "grammar_syntax";
}

const MAX_VOCAB_WORDS = 15;

function normalizeWords(words) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(words) ? words : []) {
    const w = String(raw || "")
      .toLowerCase()
      .trim()
      .replace(/^[^a-z]+|[^a-z-]+$/g, "");
    if (w && w.length >= 2 && w.length <= 40 && !seen.has(w)) {
      seen.add(w);
      out.push(w);
      if (out.length >= MAX_VOCAB_WORDS) break;
    }
  }
  return out;
}

/**
 * Enriches any missing/incomplete word in the global `vocabulary` collection ONCE,
 * then caches its high-res image, British TTS MP3, IPA, and definition for all future teachers ($0.00 reuse).
 */
async function ensureGlobalVocabularyEnriched(words, cefrLevel, metricsTracker) {
  if (!words.length) return [];

  const refs = words.map((w) => db.collection("vocabulary").doc(w));
  const snaps = await db.getAll(...refs);

  // Enrich missing words in concurrency batches of 5 so up to 15 brand-new words finish cleanly without rate-limit spikes
  const enrichSingleWord = async (word, i) => {
      const snap = snaps[i];
      const existing = snap.exists ? snap.data() || {} : {};
      let definition = existing.definition || existing.DEFINITION || "";
      let ipa = sanitizeIpaNoSlashes(existing.IPA || existing.ipa || existing.phonetic || "");
      let ttsRespelling = existing.ttsRespelling || "";
      let existingModuleIdArray = Array.isArray(existing.MODULEID_ARRAY) ? existing.MODULEID_ARRAY.filter(Boolean) : [];
      let pos = existing.pos || existing.partOfSpeech || existing.WORD_TYPE || "word";
      let sentence = existing.exampleSentence || existing.sentence || "";
      let tip = existing.tip || "";
      let syllables = existing.syllables || "";
      let originLanguage = existing.originLanguage || "";
      let etymologyNote = existing.etymologyNote || "";
      let components = existing.components && typeof existing.components === "object"
        ? existing.components
        : null;
      let allMeanings = Array.isArray(existing.allMeanings) && existing.allMeanings.length
        ? existing.allMeanings
        : null;
      let imageUrl = existing.IMAGEURL || existing.imageUrl || null;
      let audioUrl = existing.audioUrl || existing.AUDIOURL || existing.ukAudioUrl || null;

      const patch = { word, updatedAt: FieldValue.serverTimestamp() };
      let needsSave = !snap.exists;

      // 1. Metadata enrichment if missing definition, IPA, syllable IPA, or origins/components/allMeanings
      const needsSyllableIpaRefresh =
        !ipa ||
        (!existingModuleIdArray.length && !/[.ˈˌ]/.test(ipa) && word.length >= 6);
      const needsDeepMorphology = !originLanguage || !etymologyNote || !components || !allMeanings;

      if (!definition || !sentence || needsSyllableIpaRefresh || needsDeepMorphology) {
        const metaPrompt = `Provide concise ESL learner metadata for the English word "${word}" (lowercase, CEFR ${cefrLevel}).
Return STRICT JSON:
{
  "ipa": string (British RP IPA WITHOUT slashes, MUST include primary/secondary stress marks ˈ/ˌ and dot "." syllable boundaries between every syllable, e.g. "enˈdɔː.fɪnz", "ˈɒp.tɪ.mɪ.zəm", "ˈset.bæk", "ˈhæp.i"),
  "ttsRespelling": string (hyphen-separated phonetic respelling matching the exact syllable count, e.g. "en-dor-finz", "op-ti-mi-zum"),
  "pos": "noun" | "verb" | "adjective" | "adverb" | "phrase",
  "syllables": "dot-separated spelling syllables e.g. en·dor·phins",
  "definition": string (${cefrLevel === "A0" || cefrLevel === "A1" ? `ultra-simple everyday meaning for CEFR ${cefrLevel} beginners, max 8 basic words, ZERO grammar jargon like "pronoun", "objective case", "transitive", or "third-person" — e.g. for "her": "a girl or woman"; for "us": "you and me together"` : `clear learner-friendly definition calibrated to CEFR ${cefrLevel}, max 16 words`}),
  "exampleSentence": string (one natural sentence with _____ replacing the target word),
  "tip": string (short collocation or pronunciation hint, max 18 words),
  "originLanguage": string (primary etymological source language, e.g. "Old English", "Latin", "Greek", "French"),
  "etymologyNote": string (short learner-friendly root origin note, max 20 words, e.g. "From Latin prae- ('before') + videre ('to see')"),
  "components": {
    "prefix": string | null,
    "root": string,
    "infix": string | null,
    "suffix": string | null
  },
  "allMeanings": [
    { "pos": string, "definition": string (max 16 words), "example": string, "isPrimary": boolean }
  ] (1 to 3 common everyday meanings of "${word}"),
  "imagePrompt": string (vivid concrete visual scene description with NO text or letters for illustrating "${word}")
}`;
        const metaRes = await generateStructuredJson({
          model: GEMINI_MODELS.FLASH_LITE,
          prompt: metaPrompt,
          thinkingBudget: 0,
          maxOutputTokens: 540,
          temperature: 0.2
        });
        metricsTracker.aiCalls.push({ model: metaRes.model, usageMetadata: metaRes.usageMetadata });

        const m = metaRes.data || {};
        definition = definition || m.definition || `Meaning of ${word}`;
        ipa = sanitizeIpaNoSlashes(m.ipa || ipa || word);
        ttsRespelling = m.ttsRespelling || ttsRespelling || "";
        pos = existing.pos || existing.WORD_TYPE || m.pos || pos;
        syllables = m.syllables || syllables;
        sentence = sentence || m.exampleSentence || `We learned the word _____ today.`;
        tip = tip || m.tip || "";
        originLanguage = originLanguage || String(m.originLanguage || "English").trim();
        etymologyNote = etymologyNote || String(m.etymologyNote || "").trim();
        if (!components) {
          const mc = m.components && typeof m.components === "object" ? m.components : {};
          components = {
            prefix: mc.prefix ? String(mc.prefix).trim() : null,
            root: String(mc.root || word).trim(),
            infix: mc.infix ? String(mc.infix).trim() : null,
            suffix: mc.suffix ? String(mc.suffix).trim() : null
          };
        }
        if (!allMeanings) {
          const rawMeanings = Array.isArray(m.allMeanings) && m.allMeanings.length
            ? m.allMeanings
            : [{ pos, definition, example: sentence.replace("_____", word), isPrimary: true }];
          allMeanings = rawMeanings.slice(0, 4).map((item, idx) => ({
            pos: String(item?.pos || pos).trim(),
            definition: String(item?.definition || definition).trim(),
            example: String(item?.example || "").trim(),
            isPrimary: typeof item?.isPrimary === "boolean" ? item.isPrimary : idx === 0
          }));
        }

        Object.assign(patch, {
          definition,
          IPA: ipa,
          ipa,
          ttsRespelling,
          pos,
          WORD_TYPE: pos,
          syllables,
          exampleSentence: sentence,
          tip,
          originLanguage,
          etymologyNote,
          components,
          allMeanings,
          imagePrompt: m.imagePrompt || existing.imagePrompt || ""
        });
        needsSave = true;
      }

      // 2, 3 & 4. Generate missing Illustration, British Word TTS MP3, and resolve Syllable -> Phoneme Tree in parallel
      const mediaJobs = [];
      let phonologyResult = { cleanIpa: ipa, syllableIds: existingModuleIdArray, syllableTree: [] };

      mediaJobs.push(
        resolveWordSyllablePhonemeTree({
          rawIpa: ipa,
          ttsRespelling,
          existingModuleIdArray: existingModuleIdArray.length ? existingModuleIdArray : null,
          metricsTracker
        }).then((res) => {
          phonologyResult = res;
          if (res.cleanIpa && (res.cleanIpa !== existing.IPA || res.cleanIpa !== existing.ipa)) {
            patch.IPA = res.cleanIpa;
            patch.ipa = res.cleanIpa;
            needsSave = true;
          }
          if (res.syllableIds.length && JSON.stringify(res.syllableIds) !== JSON.stringify(existingModuleIdArray)) {
            patch.MODULEID_ARRAY = res.syllableIds;
            needsSave = true;
          }
        })
      );

      if (!imageUrl) {
        const visualPrompt =
          patch.imagePrompt ||
          `Warm editorial educational illustration depicting the English word "${word}" (${definition}). Clean modern twilight-studio lighting, rich detail, friendly and clear visual focus, strictly NO text, NO letters, NO words, NO watermarks.`;
        mediaJobs.push(
          generateHighResImage({ prompt: visualPrompt, aspectRatio: "1:1" }).then(async (imgRes) => {
            metricsTracker.aiCalls.push({
              model: imgRes.model,
              imageCount: 1,
              usageMetadata: imgRes.usageMetadata
            });
            const ext = imgRes.mimeType.includes("png") ? "png" : "jpg";
            const buf = Buffer.from(imgRes.base64, "base64");
            imageUrl = await uploadCdnBuffer(`vocabulary_images/${word}.${ext}`, buf, imgRes.mimeType);
            patch.IMAGEURL = imageUrl;
            patch.imageUrl = imageUrl;
            needsSave = true;
          })
        );
      }

      if (!audioUrl) {
        mediaJobs.push(
          synthesizeAndUploadTts(word, `vocabulary_audio/${word}_uk.mp3`).then((tts) => {
            metricsTracker.ttsChars += tts.charsCount;
            audioUrl = tts.url;
            patch.audioUrl = audioUrl;
            patch.ukAudioUrl = audioUrl;
            needsSave = true;
          })
        );
      }

      if (mediaJobs.length) {
        await Promise.all(mediaJobs);
      }

      if (needsSave) {
        if (!snap.exists) {
          patch.createdAt = FieldValue.serverTimestamp();
          patch.translations = {};
        }
        await db.collection("vocabulary").doc(word).set(patch, { merge: true });
      }

      return {
        word,
        ipa: phonologyResult.cleanIpa || ipa,
        pos,
        syllables,
        MODULEID_ARRAY: phonologyResult.syllableIds,
        syllableTree: phonologyResult.syllableTree,
        definition,
        sentence,
        tip,
        originLanguage: originLanguage || "English",
        etymologyNote: etymologyNote || "",
        components: components || { prefix: null, root: word, infix: null, suffix: null },
        allMeanings: allMeanings || [{ pos, definition, example: sentence.replace("_____", word), isPrimary: true }],
        imageUrl,
        audioUrl
      };
    };

  const results = [];
  const BATCH_SIZE = 5;
  for (let start = 0; start < words.length; start += BATCH_SIZE) {
    const batch = words.slice(start, start + BATCH_SIZE);
    const batchOut = await Promise.all(batch.map((w, idx) => enrichSingleWord(w, start + idx)));
    results.push(...batchOut);
  }

  return results;
}

/**
 * Ensures the selected Theme has a cached Virtual Broadcast Studio backdrop (`Themes.studioBackdropUrl`).
 * Generated ONCE per Theme via gemini-3.1-flash-image and reused globally at $0.00 forever.
 */
async function ensureThemeStudioBackdrop(themeId, themeName, metricsTracker) {
  let themeRef = null;
  let existingUrl = null;

  if (themeId) {
    themeRef = db.collection("Themes").doc(themeId);
    const snap = await themeRef.get();
    if (snap.exists && snap.data()?.studioBackdropUrl) {
      return snap.data().studioBackdropUrl;
    }
  } else if (themeName) {
    const q = await db.collection("Themes").where("name", "==", themeName).limit(1).get();
    if (!q.empty) {
      themeRef = q.docs[0].ref;
      existingUrl = q.docs[0].data()?.studioBackdropUrl || null;
      if (existingUrl) return existingUrl;
    }
  }

  try {
    const prompt = `Photorealistic 16:9 widescreen modern educational broadcast studio interior with warm wood accents, soft golden bokeh lights, and tall floor-to-ceiling twilight windows looking out onto a subtle scenic view inspired by "${themeName}". Soft cinematic depth of field, calm welcoming atmosphere, no people, no text, no logos.`;
    const imgRes = await generateHighResImage({ prompt, aspectRatio: "16:9" });
    metricsTracker.aiCalls.push({
      model: imgRes.model,
      imageCount: 1,
      usageMetadata: imgRes.usageMetadata
    });

    const slug = slugify(themeName || themeId || "studio");
    const ext = imgRes.mimeType.includes("png") ? "png" : "jpg";
    const buf = Buffer.from(imgRes.base64, "base64");
    const backdropUrl = await uploadCdnBuffer(`theme_backdrops/${slug}.${ext}`, buf, imgRes.mimeType);

    if (themeRef) {
      await themeRef.set(
        { studioBackdropUrl: backdropUrl, updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );
    }
    return backdropUrl;
  } catch (err) {
    functions.logger.warn("Theme backdrop JIT generation fallback to default studio:", err.message);
    return "/assets/evocation-teachers-default.webp";
  }
}

/**
 * Publishes sanitized student-safe JSON to Firebase Storage CDN (zero teacher PII or billing data!).
 */
async function publishStudentCdnPayload(lessonId, version, payloadObj) {
  const sanitized = {
    ...payloadObj,
    lessonId,
    payloadVersion: version,
    publishedAt: new Date().toISOString()
  };
  // Strip any accidental private fields
  delete sanitized.ownerUid;
  delete sanitized.billing;
  delete sanitized.googleClassroomTokens;

  const jsonBuffer = Buffer.from(JSON.stringify(sanitized), "utf8");
  const versionedPath = `lesson_cdn/${lessonId}/v${version}.json`;
  const latestPath = `lesson_cdn/${lessonId}/latest.json`;

  const [versionedUrl] = await Promise.all([
    uploadCdnBuffer(versionedPath, jsonBuffer, "application/json; charset=utf-8", "public, max-age=31536000, immutable"),
    uploadCdnBuffer(latestPath, jsonBuffer, "application/json; charset=utf-8", "public, max-age=60, s-maxage=300")
  ]);

  return {
    versionedUrl,
    cdnApiUrl: `/api/lesson-payload/${lessonId}?v=${version}`,
    sessionUrl: `/session/${lessonId}?v=${version}`,
    sanitized
  };
}

export const compileLessonPayload = regionalFunctions
  .runWith({ timeoutSeconds: 540, memory: "1GB" })
  .https.onCall(async (data, context) => {
    if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
      throw new functions.https.HttpsError("unauthenticated", "Please sign in to compile lessons.");
    }

    const uid = context.auth.uid;
    const mode = String(data?.mode || "new"); // new | clone_tabs_only | clone_partial | clone_full
    const sourceLessonId = data?.sourceLessonId ? String(data.sourceLessonId).trim() : null;
    const rawCefrForTabs = String(data?.cefrLevel || "B1").toUpperCase();
    const enabledTabs = sanitizeEnabledTabsForCefr(data?.enabledTabs, rawCefrForTabs);

    const advancedAiInput = data?.advancedAi || {};
    const advancedAi = {
      enabled: Boolean(advancedAiInput.enabled),
      acousticQuizEnabled: Boolean(advancedAiInput.enabled && advancedAiInput.acousticQuizEnabled),
      chatbotEnabled: Boolean(advancedAiInput.enabled && advancedAiInput.chatbotEnabled),
      wordClearingAiEnabled: Boolean(advancedAiInput.enabled && advancedAiInput.wordClearingAiEnabled !== false),
      mode: "lite",
      maxBudgetUsd: Math.min(50, Math.max(0.1, Number(advancedAiInput.maxBudgetUsd ?? 0.5))),
      spendUsd: 0
    };

    // --- PATH 1: TAB-ONLY CLONE ($0.00 AI COST, ZERO WALLET DEDUCTION!) ---
    if (mode === "clone_tabs_only") {
      if (!sourceLessonId) {
        throw new functions.https.HttpsError("invalid-argument", "sourceLessonId is required for cloning.");
      }
      const parentSnap = await db.collection("LESSON").doc(sourceLessonId).get();
      if (!parentSnap.exists) {
        throw new functions.https.HttpsError("not-found", "Source lesson not found.");
      }
      const parent = parentSnap.data();
      if (parent.ownerUid !== uid && context.auth.token.admin !== true) {
        throw new functions.https.HttpsError("permission-denied", "You can only clone your own lessons.");
      }

      const newRef = db.collection("LESSON").doc();
      const newTitle = String(data?.title || `${parent.TITLE} (Copy)`).trim().slice(0, 180);
      const basePayload = typeof parent.compiled_json_payload === "string"
        ? JSON.parse(parent.compiled_json_payload)
        : (parent.compiled_json_payload || {});

      const clonedCefr = String(parent.CEFR_LEVEL || "B1").toUpperCase();
      const effectiveCloneTabs = sanitizeEnabledTabsForCefr(enabledTabs, clonedCefr);
      const clonedPayload = {
        ...basePayload,
        lessonId: newRef.id,
        TITLE: newTitle,
        enabledTabs: effectiveCloneTabs,
        advancedAi: {
          enabled: advancedAi.enabled,
          acousticQuizEnabled: advancedAi.acousticQuizEnabled,
          chatbotEnabled: advancedAi.chatbotEnabled,
          wordClearingAiEnabled: advancedAi.wordClearingAiEnabled,
          mode: "lite"
        }
      };

      const cdn = await publishStudentCdnPayload(newRef.id, 1, clonedPayload);

      const newDoc = {
        MODULETYPE: "LESSON",
        ownerUid: uid,
        TITLE: newTitle,
        CEFR_LEVEL: parent.CEFR_LEVEL || "B1",
        THEME: parent.THEME || "",
        themeId: parent.themeId || null,
        learningPointId: parent.learningPointId || null,
        learningPointName: parent.learningPointName || "",
        learningPointProfile: parent.learningPointProfile || "grammar_syntax",
        sourceMode: parent.sourceMode || "paste",
        sourceUrl: parent.sourceUrl || "",
        youtubeVideoId: parent.youtubeVideoId || null,
        lessonVideoUrl: parent.lessonVideoUrl || null,
        lessonImageUrl: parent.lessonImageUrl || null,
        videoClips: parent.videoClips || [],
        transcriptSegments: parent.transcriptSegments || [],
        Main_Text: parent.Main_Text || "",
        vocabularyWords: parent.vocabularyWords || [],
        enabledTabs: effectiveCloneTabs,
        advancedAi,
        compiled_json_payload: cdn.sanitized,
        payloadVersion: 1,
        cdnPayloadUrl: cdn.cdnApiUrl,
        cdnStorageUrl: cdn.versionedUrl,
        sessionUrl: cdn.sessionUrl,
        clonedFromLessonId: sourceLessonId,
        COURSE_ID: data?.courseId || null,
        supportLanguage: data?.supportLanguage || null,
        contentSafety: data?.contentSafety || "standard",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      };

      await newRef.set(newDoc);
      await db.collection("users").doc(uid).set(
        { lessonsCreatedCount: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );

      return {
        success: true,
        lessonId: newRef.id,
        sessionUrl: cdn.sessionUrl,
        cdnPayloadUrl: cdn.cdnApiUrl,
        mode: "clone_tabs_only",
        billing: { customerChargeUsd: 0, rawGoogleCostUsd: 0, refundedHoldUsd: 0 }
      };
    }

    // --- PATHS 2 & 3: NEW LESSON / SMART PARTIAL CLONE / CEFR DIFFERENTIATION CLONE / FULL CLONE ---
    let parentData = null;
    if (sourceLessonId) {
      const pSnap = await db.collection("LESSON").doc(sourceLessonId).get();
      if (
        pSnap.exists &&
        (pSnap.data().ownerUid === uid ||
          pSnap.data().isPublicLibrary === true ||
          context.auth.token.admin === true)
      ) {
        parentData = pSnap.data();
      }
    }

    const isCloneCefr = mode === "clone_cefr";
    const isStaticPublicLibrarySlug =
      typeof sourceLessonId === "string" &&
      (/^(?:starter|lib)_[a-z0-9_]+_(?:a0|a1|a2|b1|b2|c1|c2)$/i.test(sourceLessonId));
    if (isCloneCefr && !parentData && !isStaticPublicLibrarySlug) {
      throw new functions.https.HttpsError("not-found", "Source lesson not found for CEFR differentiation.");
    }

    const rawCefr = String(data?.cefrLevel || parentData?.CEFR_LEVEL || "B1").toUpperCase();
    const cefrLevel = VALID_CEFR_LEVELS.has(rawCefr) ? rawCefr : "B1";
    const effectiveEnabledTabs = sanitizeEnabledTabsForCefr(
      isCloneCefr ? (data?.enabledTabs || parentData?.enabledTabs) : enabledTabs,
      cefrLevel
    );
    const theme = String(data?.theme || parentData?.THEME || "Everyday English").trim();
    const themeId = data?.themeId || parentData?.themeId || null;
    const learningPointName = String(data?.learningPointName || parentData?.learningPointName || "Present Simple").trim();
    const learningPointId = data?.learningPointId || parentData?.learningPointId || null;
    const learningPointProfile = inferLearningPointProfile(
      learningPointName,
      data?.learningPointProfile || parentData?.learningPointProfile
    );
    const title = isCloneCefr
      ? String(data?.title || buildCefrCloneTitle(parentData?.TITLE || `${theme} — ${learningPointName}`, cefrLevel)).trim().slice(0, 180)
      : String(data?.title || `${theme} — ${learningPointName}`).trim().slice(0, 180);
    const sourceMode = String(data?.sourceMode || parentData?.sourceMode || "paste");
    const sourceUrl = String(data?.sourceUrl || parentData?.sourceUrl || "");
    const sourceTitle = String(data?.sourceTitle || parentData?.sourceTitle || "").trim().slice(0, 180);
    const citations = Array.isArray(data?.citations)
      ? data.citations
          .filter((c) => c && (c.url || c.uri || c.title))
          .slice(0, 5)
          .map((c) => ({ title: String(c.title || c.url || c.uri || "").slice(0, 140), uri: String(c.url || c.uri || "").slice(0, 400) }))
      : (Array.isArray(parentData?.citations) ? parentData.citations : []);
    const youtubeVideoId = data?.youtubeVideoId || parentData?.youtubeVideoId || null;
    const lessonVideoUrl = data?.lessonVideoUrl || parentData?.lessonVideoUrl || null;
    const lessonImageUrl = data?.lessonImageUrl || parentData?.lessonImageUrl || null;
    const teacherBlueprint =
      data?.teacherBlueprint && typeof data.teacherBlueprint === "object"
        ? data.teacherBlueprint
        : null;
    const videoClips = Array.isArray(data?.videoClips) ? data.videoClips : (parentData?.videoClips || []);
    const transcriptSegments = Array.isArray(data?.transcriptSegments)
      ? data.transcriptSegments
      : (Array.isArray(parentData?.transcriptSegments) ? parentData.transcriptSegments : []);
    const captionGrounded = typeof data?.captionGrounded === "boolean"
      ? data.captionGrounded
      : (typeof parentData?.captionGrounded === "boolean"
          ? parentData.captionGrounded
          : videoClips.some((c) => Boolean(c?.captionGrounded)));
    const paragraphs = Array.isArray(data?.paragraphs) && data.paragraphs.length
      ? data.paragraphs.map((p) => String(p).trim()).filter(Boolean)
      : String(data?.mainText || parentData?.Main_Text || "")
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean);
    const mainText = paragraphs.join("\n\n");
    const words = normalizeWords(data?.vocabularyWords || parentData?.vocabularyWords || []);

    if (!mainText || mainText.length < 30) {
      throw new functions.https.HttpsError("invalid-argument", "Main_Text is required to compile a lesson.");
    }

    // Enforce $1 Library Clone Pass scope & separate-bucket FIFO terms:
    // - If user ONLY bought $1 (fullStudioUnlocked !== true), restrict strictly to library cloning (vocab locked).
    // - If user bought $1 and later bought $5+ (fullStudioUnlocked === true), any remaining $1 Clone Pass balance
    //   (clonePassRemainingUsd) still burns off first on library clones under its original $1 terms ($0.25/clone,
    //   vocab locked), while brand-new Full Studio lessons draw strictly from the $5+ Full Studio balance!
    const userTierSnap = await db.collection("users").doc(uid).get();
    const userTierData = userTierSnap.exists ? userTierSnap.data() || {} : {};
    const clonePassRemainingUsd = Math.max(0, Number(userTierData.clonePassRemainingUsd || 0));
    const isClonePassOnly = Boolean(
      userTierData.clonePassActive === true &&
      userTierData.fullStudioUnlocked !== true &&
      context.auth.token.admin !== true
    );
    const isLibraryCloneMode = mode === "clone_partial" || mode === "clone_cefr";
    const usesClonePassBucket =
      isClonePassOnly ||
      (isLibraryCloneMode && clonePassRemainingUsd >= 0.24 && context.auth.token.admin !== true);
    if (isClonePassOnly && !isLibraryCloneMode) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "Your $1 Library Clone Pass unlocks cloning & adapting existing library lessons (up to 4 lessons). Top up $3+ anytime to create brand-new lessons from articles, PDFs, or YouTube — your remaining credit carries straight over!"
      );
    }
    if (!isLibraryCloneMode && clonePassRemainingUsd > 0.01 && context.auth.token.admin !== true) {
      const fullStudioAvailableUsd = Math.max(0, Number(userTierData.currentBalance || 0) - clonePassRemainingUsd);
      if (fullStudioAvailableUsd < 0.25) {
        throw new functions.https.HttpsError(
          "failed-precondition",
          `Your remaining $${clonePassRemainingUsd.toFixed(2)} is reserved under your original $1 Clone Pass terms (valid for library clones). Top up $3+ to add Full Studio credit for brand-new lessons.`
        );
      }
    }
    if (usesClonePassBucket) {
      // Strictly lock out paid AI add-ons when drawing from the $1 Clone Pass bucket
      advancedAi.enabled = false;
      advancedAi.acousticQuizEnabled = false;
      advancedAi.chatbotEnabled = false;
    }

    // Pre-check how many words & theme backdrop actually need JIT images so hold is tight and accurate
    const pricing = await getPricing();
    const lockedParentWords = normalizeWords(parentData?.vocabularyWords || []);
    const effectiveWords = usesClonePassBucket && lockedParentWords.length ? lockedParentWords : words;
    const vocabRefs = effectiveWords.map((w) => db.collection("vocabulary").doc(w));
    const [vocabSnaps, themeSnap] = await Promise.all([
      vocabRefs.length ? db.getAll(...vocabRefs) : Promise.resolve([]),
      themeId ? db.collection("Themes").doc(themeId).get() : Promise.resolve(null)
    ]);
    const missingVocabImages = usesClonePassBucket
      ? 0
      : vocabSnaps.filter((s) => !s.exists || !(s.data()?.IMAGEURL || s.data()?.imageUrl)).length;
    const needsBackdrop = !usesClonePassBucket && !(themeSnap && themeSnap.exists && themeSnap.data()?.studioBackdropUrl) && !parentData?.compiled_json_payload?.evocation?.studioBackdropUrl;

    const estSpec = usesClonePassBucket
      ? {
          flashInputTokens: 2000,
          flashOutputTokens: 2400,
          imageCount: 0,
          ttsChars: 240,
          applyLessonPlatformFee: false,
          platformFeeUsd: 0.24
        }
      : mode === "clone_partial"
        ? {
            flashInputTokens: 1800,
            flashOutputTokens: 1600,
            imageCount: missingVocabImages,
            ttsChars: 240 + missingVocabImages * 24 + (advancedAi.acousticQuizEnabled ? 300 : 0),
            applyLessonPlatformFee: true
          }
        : isCloneCefr
          ? {
              flashInputTokens: 2800,
              flashOutputTokens: 3800,
              imageCount: Math.max(missingVocabImages, 4),
              ttsChars: Math.max(400, mainText.length + 220) + 120 + (advancedAi.acousticQuizEnabled ? 300 : 0),
              applyLessonPlatformFee: true
            }
          : {
              flashInputTokens: 2600,
              flashOutputTokens: 3400,
              imageCount: missingVocabImages + (needsBackdrop ? 1 : 0),
              ttsChars: Math.max(400, mainText.length + 220) + missingVocabImages * 24 + (advancedAi.acousticQuizEnabled ? 300 : 0),
              applyLessonPlatformFee: true
            };

    const est = estimateOperationCost(estSpec, pricing);
    const newLessonRef = db.collection("LESSON").doc();
    const hold = await reserveCredit(uid, est.maxHoldUsd, {
      operation: isClonePassOnly ? "compile_lesson_clone_pass" : `compile_lesson_${mode}`,
      lessonId: newLessonRef.id,
      cefrLevel,
      theme
    });

    const metrics = isClonePassOnly
      ? { aiCalls: [], ttsChars: 0, searchQueries: 0, applyLessonPlatformFee: false, platformFeeUsd: 0.24 }
      : { aiCalls: [], ttsChars: 0, searchQueries: 0, applyLessonPlatformFee: true };

    try {
      // A & B. For clone_cefr we adapt paragraphs & pick CEFR-calibrated vocab first, then enrich only missing words;
      // for standard/partial modes we enrich vocab + backdrop immediately in parallel.
      const studioBackdropUrl = parentData?.compiled_json_payload?.evocation?.studioBackdropUrl
        ? parentData.compiled_json_payload.evocation.studioBackdropUrl
        : await ensureThemeStudioBackdrop(themeId, theme, metrics);

      let enrichedVocab = isCloneCefr ? [] : await ensureGlobalVocabularyEnriched(words, cefrLevel, metrics);

      // C. Compile lesson exercises in a SINGLE structured Gemini 2.5 Flash pass (thinkingBudget: 0)
      const isPartial = mode === "clone_partial" && parentData?.compiled_json_payload;
      const parentPayload = isPartial
        ? (typeof parentData.compiled_json_payload === "string"
            ? JSON.parse(parentData.compiled_json_payload)
            : parentData.compiled_json_payload)
        : null;

      const isA0 = cefrLevel === "A0";
      const profileGuidance = isA0
        ? `STRICT A0 BEGINNER MODE (ZERO EXPLANATIONS): Explanations do NOT work with absolute beginners. For (b) Meaning, provide 3 ultra-short, concrete 3-6 word everyday example sentences (label: "Example 1".."Example 3", tense: "", note: "" — leave tense and note EMPTY so zero grammar explanations appear!). Provide 3 short everyday registerVariants only as fallback (3-6 words each). For Transform, use ultra-simple 2-word visual cues (e.g. "Anna -> her" or "Use: him") with 2 concrete 3-5 word sentences.`
        : {
            grammar_tense: `For (a) Form, provide affirmative, negative, and question syntaxChips arrays ({text, role}) showing word-order changes. For (b) Meaning, provide 3 timelineStops ({label, tense, sentence, note}) spanning past/now/habit plus 3 registerVariants (casual/neutral/formal).`,
            grammar_syntax: `For (a) Form, provide 3 structural blueprint views (e.g. Base / Inverted / Complex) with syntaxChips ({text, role}). For (b) Meaning, provide 3 contrastStops showing how syntax shifts emphasis plus 3 registerVariants.`,
            pronunciation_phonology: `For (a) Form, provide 3 phonologyGroups ({label, rule, ipaSymbol, examples: [{word, ipa, cue}]}) — e.g. /t/, /d/, /ɪd/ sound groups! For (b) Meaning, provide 3 listeningContrastPairs ({label, tense: pattern, sentence, note}) explaining voicing/stress rules plus 3 registerVariants.`,
            functional: `For (a) Form, provide 3 functional phrase patterns (Polite Request / Softening / Direct) with syntaxChips ({text, role}). For (b) Meaning, provide 3 socialContextStops plus 3 registerVariants (Casual / Neutral / Formal).`,
            vocabulary: `For (a) Form, provide 3 lexical/collocation patterns (Verb+Noun / Adj+Noun / Word Family) with syntaxChips ({text, role}). For (b) Meaning, provide 3 nuanceStops plus 3 registerVariants.`
          }[learningPointProfile];

      const blueprintPromptBlock = teacherBlueprint
        ? `\nAUTHORITATIVE TEACHER LESSON BLUEPRINT (from teacher's uploaded slides/deck — preserve and weave this pedagogy directly into the lesson!):
${teacherBlueprint.summary ? `- Lesson Intent: ${teacherBlueprint.summary}` : ""}
${teacherBlueprint.grammarRules?.length ? `- Teacher's Grammar Rules (reflect these in (a) Form and (b) Meaning): ${teacherBlueprint.grammarRules.join(" | ")}` : ""}
${teacherBlueprint.exampleSentences?.length ? `- Teacher's Examples: ${teacherBlueprint.exampleSentences.join(" | ")}` : ""}
${teacherBlueprint.quizQuestions?.length ? `- Teacher's Quiz Items & Notes (incorporate into (h) Quiz and (c) Practice Form): ${teacherBlueprint.quizQuestions.join(" | ")}` : ""}
${teacherBlueprint.discussionPrompts?.length ? `- Teacher's Speaking Scenarios & Prompts (incorporate into discussionQuestions & acousticQuizQuestions): ${teacherBlueprint.discussionPrompts.join(" | ")}` : ""}\n`
        : "";

      const a0CalibrationBlock = isA0
        ? `\nSTRICT A0 ABSOLUTE BEGINNER CALIBRATION (VOCABULARY + BASIC STRUCTURES + LOTS OF PRACTICE — ZERO EXPLANATIONS!):
- NEVER write grammar explanations, rules, or linguistic jargon anywhere (FORBIDDEN words: pronoun, object, subject, verb, noun, adjective, adverb, clause, syntax, tense, emphasis, register, formal, casual, auxiliary, transitive, grammar, rule).
- Use ONLY Top 300-500 concrete, high-frequency everyday words (zero abstract words or idioms).
- Every sentence, question, and option MUST be 3 to 7 words long.
- meaningSection.stops: set "tense": "" and "note": "" (ONLY pure concrete example sentences!).
- practiceFormItems[].why and trueFalseItems[].explain: write ONLY a tiny 3-6 word positive model sentence (e.g. "Yes! I see her."), NEVER a grammar rule!
- Quiz/comprehension items: 3 simple choices max (no complex distractors).
- Transforms: 2 ultra-simple 2-5 word concrete transforms max with 2-word visual cues (e.g. "Use: her").
- Discussion questions & starterPhrases: ultra-simple 4-6 word everyday questions (e.g. "Who helps you at home?").\n`
        : cefrLevel === "A1"
          ? `\nSTRICT A1 ELEMENTARY CALIBRATION:
- Teach through concrete everyday examples and practice — keep any feedback notes to 1 tiny plain sentence with ZERO heavy grammar terminology.
- Use short, clear high-frequency everyday sentences; avoid idioms and nested subordinate clauses.\n`
          : "";
      const cefrDiffPrompt = isCloneCefr
        ? `You are an expert British ESL curriculum differentiator.
Take the source lesson below (originally CEFR ${parentData?.CEFR_LEVEL || "B1"}) and RECALIBRATE it cleanly to target **CEFR ${cefrLevel}** while keeping the EXACT same Theme ("${theme}"), Learning Point ("${learningPointName}", Profile: "${learningPointProfile}"), and core story/facts so an entire mixed-level class can study the same topic together at each student's exact gradient!
CRITICAL RULES:
1. Rewrite "adaptedParagraphs" (3 to 4 crisp plain-text paragraphs, ~${isA0 ? "70-115" : cefrLevel === "A1" ? "110-165" : "170-250"} words total) calibrated naturally to CEFR ${cefrLevel}. NEVER include HTML tags, markdown links, highlight spans, or IPA brackets inside adaptedParagraphs.
2. Select 5 to 6 lowercase single-word "adaptedVocabulary" words appropriate for CEFR ${cefrLevel} that appear verbatim inside adaptedParagraphs${videoClips.length ? " (and where possible inside the video clip transcripts)" : ""}. Reuse fitting words from the source vocabulary list (${words.join(", ")}) whenever they match CEFR ${cefrLevel}.
3. Align (a) Form, (b) Meaning, (c) Practice Form, (d) Practice Meaning, Transform, Quiz, Gap-Fill, True/False, Unscramble, Discussion, and Acoustic questions strictly to CEFR ${cefrLevel} and "${learningPointName}".
4. For unscrambleItems, NEVER put standalone "." periods in the "target" token array.
5. For practiceFormItems, bridgeSteps, and dropdown quizItems, NEVER put literal "___" underscores inside "before" or "after" — split the sentence strictly around the missing word (e.g., if the missing word is at the start, set "before": "" and "after": " are students.").
6. STRICT SINGLE-ANSWER RULE: For every multiple-choice, Practice Form, Quiz, and Gap Sentence (bridgeSteps) item, EXACTLY ONE option may be grammatically and semantically valid in the blank. NEVER place two valid answers in the same choices array (e.g., never offer both "We" and "They" for "___ are good students." — use distractors that clearly disagree in grammar or meaning, such as ["I", "We", "She"]).
${videoClips.length ? `5. Because this is a ${videoClips.length}-clip video lesson, generate EXACTLY ${videoClips.length} comprehensionItems — strictly 1 CEFR ${cefrLevel}-calibrated question for EACH clip id (1..${videoClips.length}).` : ""}
${a0CalibrationBlock}${profileGuidance}

SOURCE LESSON (${parentData?.CEFR_LEVEL || "B1"}) PARAGRAPHS:
${paragraphs.map((p, i) => `[P${i}] ${p}`).join("\n")}
${videoClips.length ? `VIDEO CLIPS:\n${videoClips.map((c) => `Clip ${c.id} (${c.startLabel}-${c.stopLabel}): ${c.transcript}`).join("\n")}` : ""}

Return STRICT JSON with these exact keys:
{
  "adaptedParagraphs": [string, string, string, string],
  "adaptedVocabulary": [string, string, string, string, string, string],
  "formSection": {
    "profile": "${learningPointProfile}",
    "headline": string,
    "views": [
      { "key": string, "label": string, "formula": string, "chips": [{ "text": string, "role": string }], "examples": [{ "word": string, "ipa": string, "cue": string }] }
    ]
  },
  "meaningSection": {
    "profile": "${learningPointProfile}",
    "stops": [{ "label": string, "tense": string, "sentence": string, "note": string }],
    "registerVariants": [string, string, string]
  },
  "practiceFormItems": [4 items: { "before": string, "answer": string, "after": string, "choices": [string, string, string], "why": string }],
  "practiceMeaningCards": [4 items: { "sentence": string, "zoneA": string, "zoneB": string, "answer": "A" | "B", "why": string }],
  "transforms": [${isA0 ? 2 : 3} items: { "cue": string, "before": [string], "after": [string], "changed": [number] }],
  "comprehensionItems": [${videoClips.length ? videoClips.length : 4} items: { "clip": number, "question": string, "options": [${isA0 ? "string, string, string" : "string, string, string, string"}], "correct": 0 | 1 | 2${isA0 ? "" : " | 3"} }],
  "quizItems": [4 items alternating "mcq" ({ "kind":"mcq", "prompt":string, "options":[string,string,string], "correct":0|1|2 }) and "dropdown" ({ "kind":"dropdown", "before":string, "options":[string,string,string], "answer":string, "after":string })],
  "bridgeSteps": [4 items: { "before": string, "answer": string, "after": string, "choices": [string, string, string] }],
  "unscrambleItems": [3 items: { "target": [string], "hint": string }],
  "trueFalseItems": [4 items: { "statement": string, "answer": boolean, "explain": string }],
  "discussionQuestions": [6 engaging CEFR ${cefrLevel} speaking questions],
  "starterPhrases": [3 CEFR ${cefrLevel} speaking starter phrases ending with "…"],
  "acousticQuizQuestions": [3 concise spoken questions answerable in <=10 seconds practicing "${learningPointName}" & "${theme}"]
}`
        : null;

      const compilePrompt = isCloneCefr
        ? cefrDiffPrompt
        : isPartial
        ? `You are adapting an existing CEFR ${cefrLevel} ESL lesson to a NEW Learning Point: "${learningPointName}" (Profile: "${learningPointProfile}").
Reuse the passage and vocabulary below, and regenerate ONLY the learning-point-specific tabs so they adapt intelligently to "${learningPointName}".
${a0CalibrationBlock}${profileGuidance}
${blueprintPromptBlock}
PASSAGE:
${mainText}
VOCABULARY: ${enrichedVocab.map((v) => v.word).join(", ")}

Return STRICT JSON:
{
  "formSection": {
    "profile": "${learningPointProfile}",
    "headline": string,
    "views": [
      { "key": string, "label": string, "formula": string, "chips": [{ "text": string, "role": string }], "examples": [{ "word": string, "ipa": string, "cue": string }] }
    ]
  },
  "meaningSection": {
    "profile": "${learningPointProfile}",
    "stops": [{ "label": string, "tense": string, "sentence": string, "note": string }],
    "registerVariants": [string, string, string]
  },
  "practiceFormItems": [{ "before": string, "answer": string, "after": string, "choices": [string, string, string], "why": string }],
  "practiceMeaningCards": [{ "sentence": string, "zoneA": string, "zoneB": string, "answer": "A" | "B", "why": string }],
  "transforms": [{ "cue": string, "before": [string], "after": [string], "changed": [number] }],
  "acousticQuizQuestions": [string, string, string]
}`
        : `You are an expert British ESL curriculum designer. Compile a complete, engaging CEFR ${cefrLevel} lesson payload in ONE pass.
CRITICAL RULES:
1. NEVER put HTML tags, highlight spans, or inline IPA/phonetic brackets like [t], [d], [ɪd] inside Main_Text or reading sentences (the frontend highlights target vocabulary automatically).
2. Keep every vocabulary reference lowercase.
3. Align (a) Form, (b) Meaning, (c) Practice Form, (d) Practice Meaning, and Transform specifically to "${learningPointName}" (Profile: "${learningPointProfile}").
4. For unscrambleItems, NEVER put standalone "." periods in the "target" token array (strip trailing "." from the final word too).
5. For practiceFormItems, bridgeSteps, and dropdown quizItems, NEVER put literal "___" underscores inside "before" or "after" — split the sentence strictly around the missing word (e.g., if the missing word is at the start, set "before": "" and "after": " are students.").
6. STRICT SINGLE-ANSWER RULE: For every multiple-choice, Practice Form, Quiz, and Gap Sentence (bridgeSteps) item, EXACTLY ONE option may be grammatically and semantically valid in the blank. NEVER place two valid answers in the same choices array (e.g., never offer both "We" and "They" for "___ are good students." — use distractors that clearly disagree in grammar or meaning, such as ["I", "We", "She"]).
${a0CalibrationBlock}${profileGuidance}
${videoClips.length ? `4. Because this is a video ${videoClips.length}-clip lesson, generate EXACTLY ${videoClips.length} comprehensionItems — strictly 1 question for EACH clip id (1..${videoClips.length}) so no clip is left without a question.` : ""}
${blueprintPromptBlock}
THEME: "${theme}"
LEARNING POINT: "${learningPointName}"
VOCABULARY (${enrichedVocab.length} words): ${enrichedVocab.map((v) => `${v.word} (${v.pos}: ${v.definition})`).join("; ")}
MAIN TEXT PARAGRAPHS:
${paragraphs.map((p, i) => `[P${i}] ${p}`).join("\n")}
${videoClips.length ? `VIDEO CLIPS:\n${videoClips.map((c) => `Clip ${c.id} (${c.startLabel}-${c.stopLabel}): ${c.transcript}`).join("\n")}` : ""}

Return STRICT JSON with these exact keys:
{
  "formSection": {
    "profile": "${learningPointProfile}",
    "headline": string,
    "views": [
      { "key": string, "label": string, "formula": string, "chips": [{ "text": string, "role": string }], "examples": [{ "word": string, "ipa": string, "cue": string }] }
    ]
  },
  "meaningSection": {
    "profile": "${learningPointProfile}",
    "stops": [{ "label": string, "tense": string, "sentence": string, "note": string }],
    "registerVariants": [string, string, string]
  },
  "practiceFormItems": [4 items: { "before": string, "answer": string, "after": string, "choices": [string, string, string], "why": string }],
  "practiceMeaningCards": [4 items: { "sentence": string, "zoneA": string, "zoneB": string, "answer": "A" | "B", "why": string }],
  "transforms": [3 items: { "cue": string, "before": [string], "after": [string], "changed": [number] }],
  "comprehensionItems": [${videoClips.length ? videoClips.length : 4} items: { "clip": number, "question": string, "options": [string, string, string, string], "correct": 0 | 1 | 2 | 3 }],
  "quizItems": [4 items alternating "mcq" ({ "kind":"mcq", "prompt":string, "options":[string,string,string], "correct":0|1|2 }) and "dropdown" ({ "kind":"dropdown", "before":string, "options":[string,string,string], "answer":string, "after":string })],
  "bridgeSteps": [4 items: { "before": string, "answer": string, "after": string, "choices": [string, string, string] }],
  "unscrambleItems": [3 items: { "target": [string], "hint": string }],
  "trueFalseItems": [4 items: { "statement": string, "answer": boolean, "explain": string }],
  "discussionQuestions": [6 engaging CEFR ${cefrLevel} speaking questions],
  "starterPhrases": [3 CEFR ${cefrLevel} speaking starter phrases ending with "…"],
  "acousticQuizQuestions": [3 concise spoken questions answerable in <=10 seconds practicing "${learningPointName}" & "${theme}"]
}`;

      const aiRes = await generateStructuredJson({
        model: GEMINI_MODELS.FLASH,
        prompt: compilePrompt,
        thinkingBudget: 0,
        maxOutputTokens: isPartial ? 4096 : 8192,
        temperature: 0.3
      });
      metrics.aiCalls.push({ model: aiRes.model, usageMetadata: aiRes.usageMetadata });

      const gen = aiRes.data || {};

      // For clone_cefr, adopt the recalibrated paragraphs & enrich any newly selected vocabulary words (reusing cached art/audio at $0.00!)
      const finalParagraphs =
        isCloneCefr && Array.isArray(gen.adaptedParagraphs) && gen.adaptedParagraphs.length
          ? gen.adaptedParagraphs.map((p) => String(p || "").trim()).filter(Boolean)
          : paragraphs;
      const finalMainText = finalParagraphs.join("\n\n");
      const finalWords = usesClonePassBucket
        ? effectiveWords
        : isCloneCefr
          ? normalizeWords(Array.isArray(gen.adaptedVocabulary) && gen.adaptedVocabulary.length ? gen.adaptedVocabulary : words)
          : words;
      if (isCloneCefr && !usesClonePassBucket) {
        enrichedVocab = await ensureGlobalVocabularyEnriched(finalWords, cefrLevel, metrics);
      } else if (usesClonePassBucket && Array.isArray(parentPayload?.vocabulary) && parentPayload.vocabulary.length) {
        enrichedVocab = parentPayload.vocabulary;
      }

      // D. Synthesize cached British English MP3s in parallel (Evocation + Listening + optional Acoustic Qs)
      const evocationScript = isA0
        ? `Hello! Welcome to your English lesson. Let's learn new words and practice together!`
        : `Welcome! Today's theme is ${theme}, and our learning point is ${learningPointName}. Let's begin.`;
      const acousticQs = Array.isArray(gen.acousticQuizQuestions)
        ? gen.acousticQuizQuestions.slice(0, 3)
        : [
            `What stands out most to you about ${theme}?`,
            `Give one example sentence using ${learningPointName}.`,
            `Describe a personal experience connected to ${theme}.`
          ];

      const [evocationTts, listenTts, acousticQuizItems] = await Promise.all([
        synthesizeAndUploadTts(evocationScript, `lesson_audio/${newLessonRef.id}/evocation_uk.mp3`),
        !isCloneCefr && parentPayload?.listeningAudioUrl
          ? Promise.resolve({ url: parentPayload.listeningAudioUrl, charsCount: 0 })
          : synthesizeAndUploadTts(finalMainText.slice(0, 2400), `lesson_audio/${newLessonRef.id}/listening_uk.mp3`),
        Promise.all(
          acousticQs.map(async (q, qi) => {
            if (!advancedAi.acousticQuizEnabled) {
              return { id: qi + 1, question: q, audioUrl: null };
            }
            const qt = await synthesizeAndUploadTts(q, `lesson_audio/${newLessonRef.id}/acoustic_q${qi + 1}_uk.mp3`);
            metrics.ttsChars += qt.charsCount;
            return { id: qi + 1, question: q, audioUrl: qt.url };
          })
        )
      ]);
      metrics.ttsChars += evocationTts.charsCount + listenTts.charsCount;
      const listeningAudioUrl = listenTts.url;

      // E. Assemble clean final Layer 2 -> Layer 3 JSON contract
      const cleanUnscramble = sanitizeUnscrambleItems(gen.unscrambleItems || []);
      const cleanPracticeForm = sanitizeBlankItems(gen.practiceFormItems || []);
      const cleanBridgeSteps = sanitizeBlankItems(gen.bridgeSteps || []);
      const cleanQuizItems = sanitizeBlankItems(gen.quizItems || [], (q) => q.kind === "dropdown");
      const compiledPayload = isPartial
        ? {
            ...parentPayload,
            lessonId: newLessonRef.id,
            TITLE: title,
            CEFR_LEVEL: cefrLevel,
            THEME: theme,
            learningPointName,
            learningPointProfile,
            sourceTitle: sourceTitle || parentPayload.sourceTitle || "",
            citations: citations.length ? citations : (parentPayload.citations || []),
            vocabulary: enrichedVocab,
            enabledTabs: effectiveEnabledTabs,
            evocation: {
              studioBackdropUrl,
              presenterClipIndex: Math.floor(Math.random() * 6),
              welcomeAudioUrl: evocationTts.url,
              welcomeScript: evocationScript
            },
            formSection: gen.formSection || parentPayload.formSection,
            meaningSection: gen.meaningSection || parentPayload.meaningSection,
            practiceFormItems: cleanPracticeForm.length ? cleanPracticeForm : parentPayload.practiceFormItems,
            practiceMeaningCards: gen.practiceMeaningCards || parentPayload.practiceMeaningCards,
            transforms: gen.transforms || parentPayload.transforms,
            acousticQuizItems,
            advancedAi: {
              enabled: advancedAi.enabled,
              acousticQuizEnabled: advancedAi.acousticQuizEnabled,
              chatbotEnabled: advancedAi.chatbotEnabled,
              wordClearingAiEnabled: advancedAi.wordClearingAiEnabled,
              mode: "lite"
            }
          }
        : {
            lessonId: newLessonRef.id,
            TITLE: title,
            CEFR_LEVEL: cefrLevel,
            THEME: theme,
            learningPointName,
            learningPointProfile,
            sourceMode,
            sourceUrl,
            sourceTitle,
            citations,
            youtubeVideoId,
            lessonVideoUrl,
            lessonImageUrl,
            videoClips,
            transcriptSegments,
            captionGrounded,
            Main_Text: finalParagraphs,
            vocabulary: enrichedVocab,
            enabledTabs: effectiveEnabledTabs,
            listeningAudioUrl,
            evocation: {
              studioBackdropUrl,
              presenterClipIndex: Math.floor(Math.random() * 6),
              welcomeAudioUrl: evocationTts.url,
              welcomeScript: evocationScript
            },
            formSection: gen.formSection || { profile: learningPointProfile, headline: learningPointName, views: [] },
            meaningSection: gen.meaningSection || { profile: learningPointProfile, stops: [], registerVariants: [] },
            practiceFormItems: cleanPracticeForm,
            practiceMeaningCards: gen.practiceMeaningCards || [],
            transforms: gen.transforms || [],
            comprehensionItems: gen.comprehensionItems || [],
            quizItems: cleanQuizItems,
            bridgeSteps: cleanBridgeSteps,
            unscrambleItems: cleanUnscramble,
            trueFalseItems: gen.trueFalseItems || [],
            discussionQuestions: gen.discussionQuestions || [],
            starterPhrases: gen.starterPhrases || ["From my perspective, …", "One example is …", "What matters most is …"],
            acousticQuizItems,
            advancedAi: {
              enabled: advancedAi.enabled,
              acousticQuizEnabled: advancedAi.acousticQuizEnabled,
              chatbotEnabled: advancedAi.chatbotEnabled,
              wordClearingAiEnabled: advancedAi.wordClearingAiEnabled,
              mode: "lite"
            }
          };

      // F. Publish student-safe versioned JSON to Firebase Storage CDN
      const cdn = await publishStudentCdnPayload(newLessonRef.id, 1, compiledPayload);

      // G. Persist Source-of-Truth LESSON document in Firestore
      await newLessonRef.set({
        MODULETYPE: "LESSON",
        ownerUid: uid,
        TITLE: title,
        CEFR_LEVEL: cefrLevel,
        THEME: theme,
        themeId,
        learningPointId,
        learningPointName,
        learningPointProfile,
        sourceMode,
        sourceUrl,
        sourceTitle,
        citations,
        youtubeVideoId,
        lessonVideoUrl,
        lessonImageUrl,
        videoClips,
        transcriptSegments,
        captionGrounded,
        Main_Text: finalMainText,
        vocabularyWords: finalWords,
        enabledTabs: effectiveEnabledTabs,
        advancedAi,
        compiled_json_payload: cdn.sanitized,
        payloadVersion: 1,
        cdnPayloadUrl: cdn.cdnApiUrl,
        cdnStorageUrl: cdn.versionedUrl,
        sessionUrl: cdn.sessionUrl,
        clonedFromLessonId: sourceLessonId,
        ...(isCloneCefr && sourceLessonId ? { differentiatedFromLessonId: sourceLessonId } : {}),
        COURSE_ID: data?.courseId || null,
        supportLanguage: data?.supportLanguage || null,
        contentSafety: data?.contentSafety || "standard",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });

      // Optionally attach newly differentiated CEFR lesson straight onto the teacher's Intake Course
      const attachToCourseId = data?.attachToCourseId ? String(data.attachToCourseId).trim() : null;
      if (attachToCourseId) {
        try {
          const cRef = db.collection("COURSE").doc(attachToCourseId);
          const cSnap = await cRef.get();
          if (cSnap.exists && (cSnap.data()?.ownerUid === uid || context.auth.token.admin === true)) {
            await cRef.update({
              lessonIds: FieldValue.arrayUnion(newLessonRef.id),
              updatedAt: FieldValue.serverTimestamp()
            });
          }
        } catch (attachErr) {
          functions.logger.warn("Auto-attach differentiated lesson to Course skipped:", attachErr.message);
        }
      }

      await db.collection("users").doc(uid).set(
        { lessonsCreatedCount: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );

      // H. Reconcile exact USD usage & refund any unused hold atomically
      const billing = await reconcileUsage(uid, hold.holdId, metrics, {
        lessonId: newLessonRef.id,
        mode,
        enrichedVocabCount: missingVocabImages,
        usesClonePassBucket
      });

      if (usesClonePassBucket && clonePassRemainingUsd > 0) {
        const deductedFromBucket = Math.min(clonePassRemainingUsd, Number(billing?.customerChargeUsd || 0.25));
        const nextBucket = Math.max(0, Number((clonePassRemainingUsd - deductedFromBucket).toFixed(4)));
        await db.collection("users").doc(uid).set(
          {
            clonePassRemainingUsd: nextBucket,
            clonePassActive: nextBucket > 0.01,
            updatedAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        );
      }

      return {
        success: true,
        lessonId: newLessonRef.id,
        sessionUrl: cdn.sessionUrl,
        cdnPayloadUrl: cdn.cdnApiUrl,
        mode,
        billing
      };
    } catch (err) {
      await refundHold(uid, hold.holdId, err.message);
      functions.logger.error("compileLessonPayload failed; hold refunded 100%:", err);
      throw new functions.https.HttpsError("internal", `Lesson compilation failed: ${err.message}`);
    }
  });
