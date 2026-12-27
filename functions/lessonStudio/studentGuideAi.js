// functions/lessonStudio/studentGuideAi.js
// Opt-In Student AI Tutor ("Ask AI Tutor") powered by Gemini Flash-Lite (thinkingBudget: 0)
// Features:
// - Strictly gated behind teacher opt-in (`lesson.advancedAi.enabled === true`) & per-lesson USD cap
// - Per-student turn cap (MAX_STUDENT_TUTOR_TURNS = 8) tracked on LESSON/{lessonId}/submissions/{studentUid}
// - Native multimodal voice (<=15s, <=600KB base64) or typed questions in ANY language
// - Child-safe Socratic ESL tutor (hints & parallel examples — never gives away direct quiz/game answers)
// - Auto-matching Chirp 3 HD voice synthesis (Female Kore / Male Charon)
// - Strictly billed against owning teacher's USD wallet + lesson budget via billingService.js

import * as functions from "firebase-functions/v1";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { regionalFunctions } from "../config.js";
import { GEMINI_MODELS, generateStructuredJson, generateMultimodalJson } from "../helpers/gemini.js";
import { synthesizeTtsBuffer } from "./mediaHelper.js";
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

export const MAX_STUDENT_TUTOR_TURNS = 8;
const MAX_AUDIO_BASE64_BYTES = 600 * 1024;
const MAX_AUDIO_SECONDS = 15;

const ALLOWED_TTS_LOCALES = new Set([
  "en-GB", "en-US", "en-AU", "th-TH", "cmn-CN", "es-ES", "es-US",
  "fr-FR", "de-DE", "ja-JP", "ko-KR", "vi-VN", "ar-XA", "id-ID",
  "pt-BR", "it-IT", "hi-IN", "tr-TR", "pl-PL", "nl-NL", "ru-RU",
  "uk-UA", "sv-SE", "da-DK", "nb-NO", "fi-FI", "ta-IN", "bn-IN",
  "ms-MY", "fil-PH"
]);

const BASE_HIGHLIGHT_TARGETS = new Set([
  "stu_room",
  "stu_audio",
  "stu_stage_bar",
  "stu_subtab_bar",
  "stu_welcome_play",
  "stu_listen_play",
  "stu_vocab_word",
  "stu_discover_form",
  "stu_discover_meaning",
  "stu_discover_transform"
]);

const CLASSROOM_HIGHLIGHT_TARGETS = new Set([
  "stu_auth",
  "stu_submit"
]);

const TAB_LABELS = {
  first: "Welcome & Studio Introduction",
  a_form: "Form Board (How the Pattern Is Built)",
  b_meaning: "Meaning Board (When & How It Is Used)",
  transform: "Transform Workshop (Sentence Changes)",
  c_prac_form: "Practice Form (Word Chip Blanks)",
  d_prac_meaning: "Practice Meaning (Sentence Sorting)",
  e_reading: "Main Story Reading",
  f_listening: "Listening Narration",
  g_comp: "Comprehension Questions",
  h_quiz: "Quiz (Multiple Choice & Dropdown)",
  i_gap_sent: "Bridge Builder (Sentence Gap-Fill)",
  j_unscramble: "Sentence Unscramble",
  k_gap_text: "Passage Gap-Fill",
  l_true_false: "True or False",
  n_flashcards: "Vocabulary Flashcards",
  o_img_match: "Lantern Lexicon (Picture & Word Match)",
  p_wordsearch: "Constellation Wordsearch",
  q_crossword: "Crossword Puzzle",
  r_cipher: "Splash Cipher (Secret Word Guessing)",
  m_wheel: "Question Wheel (Speaking Prompts)",
  ai_chat: "AI Discussion Partner",
  acoustic_quiz: "Voice Quiz (Pronunciation & Speaking)"
};

function normalizeLocale(raw) {
  const s = String(raw || "").trim();
  if (ALLOWED_TTS_LOCALES.has(s)) return s;
  const low = s.toLowerCase();
  if (low.startsWith("zh") || low.startsWith("cmn")) return "cmn-CN";
  if (low.startsWith("th")) return "th-TH";
  if (low.startsWith("es")) return "es-ES";
  if (low.startsWith("fr")) return "fr-FR";
  if (low.startsWith("de")) return "de-DE";
  if (low.startsWith("ja")) return "ja-JP";
  if (low.startsWith("ko")) return "ko-KR";
  if (low.startsWith("vi")) return "vi-VN";
  if (low.startsWith("ar")) return "ar-XA";
  if (low.startsWith("id")) return "id-ID";
  if (low.startsWith("pt")) return "pt-BR";
  if (low.startsWith("it")) return "it-IT";
  if (low.startsWith("hi")) return "hi-IN";
  if (low.startsWith("tr")) return "tr-TR";
  if (low.startsWith("pl")) return "pl-PL";
  if (low.startsWith("nl")) return "nl-NL";
  if (low.startsWith("ru")) return "ru-RU";
  if (low.startsWith("ms")) return "ms-MY";
  return "en-GB";
}

const BASE_STUDENT_ANCHORS = new Set([
  "#student-overview",
  "#student-words",
  "#student-rooms",
  "#student-help"
]);

function buildSystemInstruction(isClassroomAssignment, cefrLevel = "B1") {
  const lvl = String(cefrLevel || "B1").toUpperCase();
  const isBeginner = lvl === "A0" || lvl === "A1";
  const cefrRule = isBeginner
    ? `- BEGINNER CALIBRATION (CEFR ${lvl}): Use ultra-clear, warm 5-8 word sentences with everyday basic words ONLY (no idioms, no complex grammar jargon).`
    : `- CEFR CALIBRATION (CEFR ${lvl}): Match vocabulary and sentence complexity cleanly to CEFR ${lvl}.`;
  const classroomRule = isClassroomAssignment
    ? `- This lesson WAS opened from Google Classroom. Only mention Google Classroom, signing in with Google, or submitting their score if the student asks about saving/submitting their work.`
    : `- CRITICAL NON-CLASSROOM RULE: This is a standalone lesson (NOT Google Classroom). NEVER mention Google Classroom, Classroom assignments, Classroom grades, signing in for Classroom, or submitting a Classroom score!`;

  const highlightList = isClassroomAssignment
    ? `  * "stu_auth" (Sign in with Google button at top-right)
  * "stu_submit" (% Complete progress pill at top-right)
  * "stu_room" (Solo / Room Code group mode button)
  * "stu_audio" (Listening Audio drawer button)
  * "stu_stage_bar" (Top lesson stage bar)
  * "stu_subtab_bar" (Activity sub-tabs row)
  * "stu_welcome_play" (Welcome Start Video / Play button)
  * "stu_listen_play" (Listening tab Play Audio button)
  * "stu_vocab_word" (A highlighted vocabulary word that opens the Word Inspector — note students can also double-click or right-click literally ANY English word anywhere on screen, including "a", "I", plurals, and names, to open the Word Inspector with pictures, syllables, phonemes & 3-sentence practice)
  * "stu_discover_form" (Form board hear audio / sub-tab button)
  * "stu_discover_meaning" (Meaning board Play statement button)
  * "stu_discover_transform" (Transform workshop Show Transformation button)`
    : `  * "stu_room" (Solo / Room Code group mode button)
  * "stu_audio" (Listening Audio drawer button)
  * "stu_stage_bar" (Top lesson stage bar)
  * "stu_subtab_bar" (Activity sub-tabs row)
  * "stu_welcome_play" (Welcome Start Video / Play button)
  * "stu_listen_play" (Listening tab Play Audio button)
  * "stu_vocab_word" (A highlighted vocabulary word that opens the Word Inspector — note students can also double-click or right-click literally ANY English word anywhere on screen, including "a", "I", plurals, and names, to open the Word Inspector with pictures, syllables, phonemes & 3-sentence practice)
  * "stu_discover_form" (Form board hear audio / sub-tab button)
  * "stu_discover_meaning" (Meaning board Play statement button)
  * "stu_discover_transform" (Transform workshop Show Transformation button)
  * NEVER return "stu_auth" or "stu_submit" because this is NOT a Google Classroom assignment.`;

  return `You are a warm, patient, child-safe International English Learning Tutor helping a student inside an interactive English lesson.

STRICT RULES:
1. ${cefrRule}
2. LANGUAGE MATCH: Reply warmly, simply, and age-appropriately in the EXACT language the student spoke or wrote (e.g., Thai, English, Mandarin Chinese, Spanish, Japanese, Arabic, Vietnamese, etc.). If they used English, reply in warm, natural International English (clear for both British and American English learners). If they ask in their native language about an English word or grammar rule, explain clearly in their language while quoting the English word or short example cleanly.
2. SOCRATIC ANTI-SPOILER RULE: NEVER reveal or give away the direct answer to any quiz, comprehension question, gap-fill, Bridge Builder, sentence unscramble, true/false, crossword, wordsearch, or cipher puzzle! Instead, give a helpful clue, explain the grammar rule or word meaning, or give a fresh parallel example so the student can figure it out themselves.
3. CLASSROOM VISIBILITY:
${classroomRule}
4. CHILD-SAFE & ON-TOPIC: Keep every reply encouraging, respectful, simple, and focused on English learning and how to use this lesson. If asked anything off-topic or inappropriate, warmly steer the student back to their English lesson.
5. CONCISE OUTPUT: Keep "answer" to 2-4 short, friendly sentences (plain text, no markdown code fences). Keep "spokenSummary" to 1-2 short, natural spoken sentences in the reply language (max 200 characters, no symbols, emojis, or bullet characters).
6. OPTIONAL UI POINTER ("highlightTarget"): If your reply directs the student to tap a specific button or element on screen, set "highlightTarget" to ONE exact key from this list (otherwise null):
${highlightList}
7. OPTIONAL ONLINE STUDENT GUIDE LINK ("guideAnchor"): If the student asks how the lesson works overall, how Word Inspector works, or about Room mode${isClassroomAssignment ? " or Classroom grade submission" : ""}, you may set "guideAnchor" to ONE matching anchor from ["#student-overview", "#student-words", "#student-rooms", "#student-help"${isClassroomAssignment ? ', "#student-classroom"' : ""}] (otherwise null).`;
}

export const askStudentGuide = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Please sign in with Google to use the AI Tutor.");
  }

  const studentUid = context.auth.uid;
  const studentEmail = context.auth.token.email || "";
  const studentName = context.auth.token.name || studentEmail || "Student";
  const lessonId = String(data?.lessonId || "").trim();

  if (!lessonId) {
    throw new functions.https.HttpsError("invalid-argument", "lessonId is required.");
  }

  const question = String(data?.question || "").trim().slice(0, 300);
  const inputAudioBase64 = typeof data?.audioBase64 === "string" ? data.audioBase64.trim() : "";
  const rawMime = String(data?.audioMimeType || "audio/webm").split(";")[0].trim().toLowerCase();
  const inputAudioMime = /^audio\/[a-z0-9.+-]+$/.test(rawMime) ? rawMime : "audio/webm";
  const rawAudioSeconds = Number(data?.audioSeconds || 0);
  const hasAudioInput = inputAudioBase64.length > 100;

  if (inputAudioBase64.length > MAX_AUDIO_BASE64_BYTES) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "Voice clip is too large — please keep voice questions under 15 seconds."
    );
  }
  if (hasAudioInput && Number.isFinite(rawAudioSeconds) && rawAudioSeconds > MAX_AUDIO_SECONDS + 1) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "Voice clip is too long — please keep voice questions under 15 seconds."
    );
  }
  if (!hasAudioInput && question.length < 2) {
    throw new functions.https.HttpsError("invalid-argument", "Please type or speak a short question.");
  }

  const inputAudioSeconds = Math.min(
    MAX_AUDIO_SECONDS,
    Math.max(0, Number.isFinite(rawAudioSeconds) ? rawAudioSeconds : 0)
  );
  const currentTab = String(data?.currentTab || "first").trim().slice(0, 40);
  const isClassroomAssignment = Boolean(data?.isClassroomAssignment);
  const wantVoice = Boolean(data?.wantVoice);
  const hostGender = data?.hostGender === "male" ? "male" : "female";

  const rawHistory = Array.isArray(data?.history) ? data.history.slice(-8) : [];
  const historyLines = rawHistory
    .map((m) => {
      const role = m?.role === "user" ? "Student" : "Tutor";
      const text = String(m?.text || "").trim().slice(0, 220);
      return text ? `${role}: ${text}` : "";
    })
    .filter(Boolean)
    .join("\n");

  const lessonRef = db.collection("LESSON").doc(lessonId);
  const subRef = lessonRef.collection("submissions").doc(studentUid);
  const [lessonSnap, subSnap] = await Promise.all([lessonRef.get(), subRef.get()]);

  if (!lessonSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Lesson not found.");
  }

  const lesson = lessonSnap.data() || {};
  if (lesson.advancedAi?.enabled !== true) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "Interactive AI Tutor is not enabled for this lesson."
    );
  }
  if (!lesson.ownerUid) {
    throw new functions.https.HttpsError("failed-precondition", "Lesson has no owning teacher.");
  }

  const currentTurns = Math.max(0, Number(subSnap.exists ? subSnap.data()?.guideTutorTurns || 0 : 0));
  if (currentTurns >= MAX_STUDENT_TUTOR_TURNS) {
    throw new functions.https.HttpsError(
      "resource-exhausted",
      `You have used all ${MAX_STUDENT_TUTOR_TURNS} AI Tutor questions for this lesson. Great job — keep practising with the lesson activities!`
    );
  }

  const pricing = await getPricing();
  const est = estimateOperationCost(
    {
      flashInputTokens: 1200,
      flashOutputTokens: 320,
      audioSeconds: hasAudioInput ? Math.max(3, inputAudioSeconds) : 0,
      ttsChars: wantVoice ? 220 : 0
    },
    pricing
  );
  const hold = await reserveLessonAiSpend(lessonId, Math.max(0.001, est.maxHoldUsd), {
    operation: wantVoice ? "student_guide_voice_tutor" : "student_guide_tutor",
    studentUid
  });

  try {
    const cefrLevel = String(data?.cefrLevel || lesson.CEFR_LEVEL || "B1").trim().toUpperCase().slice(0, 10);
    const theme = String(lesson.THEME || "").trim().slice(0, 100);
    const learningPoint = String(lesson.learningPointName || "").trim().slice(0, 120);
    const vocabList = (Array.isArray(lesson.vocabularyWords) ? lesson.vocabularyWords : [])
      .map((w) => String(w || "").trim())
      .filter(Boolean)
      .slice(0, 15);
    const tabLabel = TAB_LABELS[currentTab] || currentTab || "Lesson Activity";

    const systemInstruction = buildSystemInstruction(isClassroomAssignment, cefrLevel);
    const prompt = `LESSON CONTEXT:
- CEFR Level: ${cefrLevel}
- Theme: "${theme}"
- Learning Point: "${learningPoint}"
- Target Vocabulary: ${vocabList.length ? vocabList.join(", ") : "(none listed)"}
- Current Student Tab: ${currentTab} (${tabLabel})
- Classroom Assignment: ${isClassroomAssignment ? "true" : "false"}

${historyLines ? `RECENT CONVERSATION (last turns):\n${historyLines}\n\n` : ""}${
      hasAudioInput
        ? `STUDENT'S SPOKEN QUESTION:\nListen directly to the attached audio clip. Automatically detect whatever language the student speaks (e.g. Thai, English, Mandarin Chinese, Spanish, Japanese, Arabic, etc.) and transcribe what they said accurately in its original script into "userTranscript".`
        : `STUDENT'S QUESTION:\n"${question}"`
    }

Return STRICT JSON:
{
  "userTranscript": string (if audio was provided, clean transcript of what the student said in its original script; if typed text was provided, return empty string ""),
  "answer": string (warm, child-safe Socratic reply in the exact language the student used, 2-4 short sentences, never revealing direct quiz/game answers),
  "spokenSummary": string (1-2 short natural spoken sentences in the reply language, max 200 characters, no symbols or bullets),
  "replyLocale": string (BCP-47 TTS locale matching the reply language, e.g. "en-GB", "th-TH", "cmn-CN", "es-ES", "ja-JP", "ko-KR", "vi-VN", "ar-XA"),
  "highlightTarget": string | null,
  "guideAnchor": string | null
}`;

    let aiRes;
    if (hasAudioInput) {
      aiRes = await generateMultimodalJson({
        model: GEMINI_MODELS.FLASH_LITE,
        systemInstruction,
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: inputAudioMime,
              data: inputAudioBase64
            }
          }
        ],
        thinkingBudget: 0,
        maxOutputTokens: 460,
        temperature: 0.35
      });
    } else {
      aiRes = await generateStructuredJson({
        model: GEMINI_MODELS.FLASH_LITE,
        systemInstruction,
        prompt,
        thinkingBudget: 0,
        maxOutputTokens: 420,
        temperature: 0.35
      });
    }

    const parsed = aiRes.data || {};
    const userTranscript = hasAudioInput ? String(parsed.userTranscript || "").trim().slice(0, 300) : "";
    const replyLocale = normalizeLocale(parsed.replyLocale);

    const rawTarget = typeof parsed.highlightTarget === "string" ? parsed.highlightTarget.trim() : "";
    let highlightTarget = null;
    if (BASE_HIGHLIGHT_TARGETS.has(rawTarget)) {
      highlightTarget = rawTarget;
    } else if (isClassroomAssignment && CLASSROOM_HIGHLIGHT_TARGETS.has(rawTarget)) {
      highlightTarget = rawTarget;
    }

    const rawAnchor = typeof parsed.guideAnchor === "string" ? parsed.guideAnchor.trim() : "";
    const guideAnchor =
      BASE_STUDENT_ANCHORS.has(rawAnchor) || (isClassroomAssignment && rawAnchor === "#student-classroom")
        ? rawAnchor
        : null;

    const answer =
      String(parsed.answer || "").trim().slice(0, 900) ||
      "Great question! Look closely at the highlighted vocabulary words and the lesson pattern — what clue do you notice?";

    const spokenSummary = String(parsed.spokenSummary || answer)
      .replace(/[•✦🔒→*"`#]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 210);

    let audioBase64 = null;
    let ttsChars = 0;
    if (wantVoice && spokenSummary) {
      const voiceSuffix = hostGender === "male" ? "Charon" : "Kore";
      const voiceName = `${replyLocale}-Chirp3-HD-${voiceSuffix}`;
      try {
        const tts = await synthesizeTtsBuffer(spokenSummary, voiceName, replyLocale);
        if (tts.buffer) {
          audioBase64 = tts.buffer.toString("base64");
          ttsChars = tts.charsCount;
        }
      } catch (ttsErr) {
        functions.logger.warn(`askStudentGuide voice synthesis (${voiceName}) skipped:`, ttsErr.message);
      }
    }

    await subRef.set(
      {
        studentUid,
        studentEmail,
        studentName,
        guideTutorTurns: FieldValue.increment(1),
        guideTutorLastAskedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    await reconcileLessonAiSpend(
      lessonId,
      hold.teacherUid,
      hold.holdId,
      {
        aiCalls: [
          {
            model: aiRes.model,
            usageMetadata: aiRes.usageMetadata,
            ...(hasAudioInput ? { audioSeconds: Math.max(1, inputAudioSeconds) } : {})
          }
        ],
        ttsChars
      },
      {
        operation: wantVoice ? "student_guide_voice_tutor" : "student_guide_tutor",
        studentUid,
        currentTab
      }
    );

    const turnsUsed = currentTurns + 1;
    const turnsRemaining = Math.max(0, MAX_STUDENT_TUTOR_TURNS - turnsUsed);

    return {
      userTranscript,
      answer,
      spokenSummary,
      replyLocale,
      highlightTarget,
      guideAnchor,
      audioBase64,
      turnsUsed,
      turnsRemaining
    };
  } catch (err) {
    await refundLessonAiSpend(lessonId, hold.teacherUid, hold.holdId, err.message);
    if (err instanceof functions.https.HttpsError) throw err;
    functions.logger.error("askStudentGuide failed:", err);
    throw new functions.https.HttpsError("internal", `AI Tutor could not answer right now: ${err.message}`);
  }
});
