// functions/lessonStudio/advancedAiFunctions.js
// Opt-In Lite Advanced Interactive AI Functions:
// 1. gradeAcousticQuiz — Single batched Gemini 2.5 Flash multimodal audio call (3 Qs <=10s, thinkingBudget: 0)
// 2. lessonChatTurn — 4-turn Gemini 2.5 Flash-Lite chat (thinkingBudget: 0, maxOutputTokens: 90)
// Both enforce hard per-lesson USD budget caps AND teacher USD balance via billingService.js!

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";
import { GEMINI_MODELS, generateStructuredJson, generateMultimodalJson } from "../helpers/gemini.js";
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

export const gradeAcousticQuiz = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Please sign in with Google to submit your voice quiz.");
  }

  const studentUid = context.auth.uid;
  const studentEmail = context.auth.token.email || "";
  const studentName = context.auth.token.name || studentEmail || "Student";
  const lessonId = String(data?.lessonId || "").trim();
  const clips = Array.isArray(data?.clips) ? data.clips.slice(0, 3) : [];

  if (!lessonId || clips.length === 0) {
    throw new functions.https.HttpsError("invalid-argument", "lessonId and at least 1 recorded audio clip are required.");
  }

  // Enforce 1 graded attempt per student by default to prevent runaway cost
  const subRef = db.collection("LESSON").doc(lessonId).collection("submissions").doc(studentUid);
  const existingSub = await subRef.get();
  if (existingSub.exists && existingSub.data()?.acousticGraded === true) {
    const ex = existingSub.data();
    return {
      alreadyGraded: true,
      ...ex,
      feedback: ex.acousticFeedback || ex.feedback || "Well done speaking clearly!"
    };
  }

  const lessonSnap = await db.collection("LESSON").doc(lessonId).get();
  if (!lessonSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Lesson not found.");
  }
  const lesson = lessonSnap.data() || {};
  if (!lesson.advancedAi?.enabled || !lesson.advancedAi?.acousticQuizEnabled) {
    throw new functions.https.HttpsError("permission-denied", "Acoustic Voice Quiz is not enabled for this lesson.");
  }

  // Verify every clip path belongs strictly to this student & lesson
  const expectedPrefix = `lesson_submissions/${lessonId}/${studentUid}/`;
  let totalSeconds = 0;
  for (const c of clips) {
    const p = String(c.storagePath || "");
    if (!p.startsWith(expectedPrefix)) {
      throw new functions.https.HttpsError("permission-denied", "Invalid audio clip path.");
    }
    totalSeconds += Math.min(12, Math.max(1, Number(c.durationSec || 10)));
  }

  const pricing = await getPricing();
  const est = estimateOperationCost(
    { flashInputTokens: 500, flashOutputTokens: 350, audioSeconds: totalSeconds },
    pricing
  );
  const hold = await reserveLessonAiSpend(lessonId, est.maxHoldUsd, {
    operation: "grade_acoustic_quiz",
    studentUid
  });

  try {
    const bucket = getStorage().bucket();
    const parts = [
      {
        text: `You are a warm, accurate British ESL speaking examiner grading a CEFR ${lesson.CEFR_LEVEL || "B1"} student.
Lesson Theme: "${lesson.THEME || ""}"
Learning Point: "${lesson.learningPointName || ""}"
Target Vocabulary: ${(lesson.vocabularyWords || []).join(", ")}

Listen to the ${clips.length} short student audio response(s) below corresponding to these questions:
${clips.map((c, i) => `Q${i + 1}: "${c.question}"`).join("\n")}

Evaluate BOTH content/grammar correctness AND pronunciation clarity (stress, vowel/consonant accuracy, intelligibility).
Return STRICT JSON:
{
  "transcript": string (concise combined transcript of what the student said),
  "correctnessScore": number (0..100),
  "pronunciationScore": number (0..100),
  "overallScore": number (0..100),
  "feedback": string (2 encouraging sentences with one specific actionable tip),
  "mispronouncedWords": [string] (up to 4 lowercase words to practice, or empty array)
}`
      }
    ];

    for (const c of clips) {
      const [buf] = await bucket.file(c.storagePath).download();
      parts.push({
        inlineData: {
          mimeType: String(c.mimeType || "audio/webm").split(";")[0],
          data: buf.toString("base64")
        }
      });
    }

    const aiRes = await generateMultimodalJson({
      model: GEMINI_MODELS.FLASH,
      parts,
      thinkingBudget: 0,
      maxOutputTokens: 700,
      temperature: 0.2
    });

    const g = aiRes.data || {};
    const correctnessScore = Math.min(100, Math.max(0, Number(g.correctnessScore ?? 75)));
    const pronunciationScore = Math.min(100, Math.max(0, Number(g.pronunciationScore ?? 75)));
    const overallScore = Math.min(
      100,
      Math.max(0, Number(g.overallScore ?? Math.round((correctnessScore + pronunciationScore) / 2)))
    );

    const record = {
      studentUid,
      studentEmail,
      studentName,
      acousticGraded: true,
      transcript: String(g.transcript || "").slice(0, 1500),
      correctnessScore,
      pronunciationScore,
      overallScore,
      acousticFeedback: String(g.feedback || "Well done speaking clearly!").slice(0, 600),
      mispronouncedWords: Array.isArray(g.mispronouncedWords)
        ? g.mispronouncedWords.map((w) => String(w).toLowerCase().trim()).filter(Boolean).slice(0, 6)
        : [],
      audioClips: clips.map((c) => ({
        questionId: c.questionId,
        storagePath: c.storagePath,
        durationSec: c.durationSec
      })),
      gradedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    };

    await subRef.set(record, { merge: true });

    await reconcileLessonAiSpend(
      lessonId,
      hold.teacherUid,
      hold.holdId,
      { aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata, audioSeconds: totalSeconds }] },
      { studentUid, overallScore }
    );

    return {
      success: true,
      transcript: record.transcript,
      correctnessScore,
      pronunciationScore,
      overallScore,
      feedback: record.acousticFeedback,
      mispronouncedWords: record.mispronouncedWords
    };
  } catch (err) {
    await refundLessonAiSpend(lessonId, hold.teacherUid, hold.holdId, err.message);
    throw new functions.https.HttpsError("internal", `Voice quiz grading failed: ${err.message}`);
  }
});

export const lessonChatTurn = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Please sign in with Google to use the AI Discussion Chatbot.");
  }

  const studentUid = context.auth.uid;
  const lessonId = String(data?.lessonId || "").trim();
  const message = String(data?.message || "").trim().slice(0, 400);
  const history = Array.isArray(data?.history) ? data.history.slice(-8) : [];

  if (!lessonId || !message) {
    throw new functions.https.HttpsError("invalid-argument", "lessonId and message are required.");
  }
  if (history.filter((m) => m.role === "user").length >= 4) {
    throw new functions.https.HttpsError("resource-exhausted", "You have completed all 4 Lite discussion turns for this lesson.");
  }

  const lessonSnap = await db.collection("LESSON").doc(lessonId).get();
  if (!lessonSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Lesson not found.");
  }
  const lesson = lessonSnap.data() || {};
  if (!lesson.advancedAi?.enabled || !lesson.advancedAi?.chatbotEnabled) {
    throw new functions.https.HttpsError("permission-denied", "AI Discussion Chatbot is not enabled for this lesson.");
  }

  const pricing = await getPricing();
  const est = estimateOperationCost({ liteInputTokens: 450, liteOutputTokens: 100 }, pricing);
  const hold = await reserveLessonAiSpend(lessonId, est.maxHoldUsd, {
    operation: "lesson_chat_turn",
    studentUid
  });

  try {
    const prompt = `You are a friendly British ESL conversation partner for a CEFR ${lesson.CEFR_LEVEL || "B1"} learner.
Theme: "${lesson.THEME || ""}"
Learning Point: "${lesson.learningPointName || ""}"
Target Vocabulary: ${(lesson.vocabularyWords || []).join(", ")}

Conversation so far:
${history.map((h) => `${h.role === "user" ? "Student" : "Tutor"}: ${h.text}`).join("\n")}
Student: ${message}

Reply in 1–2 warm, natural sentences (max 45 words), gently encouraging the student to use the target vocabulary or learning point.
Return STRICT JSON: { "reply": string }`;

    const aiRes = await generateStructuredJson({
      model: GEMINI_MODELS.FLASH_LITE,
      prompt,
      thinkingBudget: 0,
      maxOutputTokens: 220,
      temperature: 0.5
    });

    await reconcileLessonAiSpend(
      lessonId,
      hold.teacherUid,
      hold.holdId,
      { aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata }] },
      { studentUid }
    );

    return {
      success: true,
      reply: String(aiRes.data?.reply || "That's a lovely point! Tell me a little more.").slice(0, 300)
    };
  } catch (err) {
    await refundLessonAiSpend(lessonId, hold.teacherUid, hold.holdId, err.message);
    throw new functions.https.HttpsError("internal", `Chat turn failed: ${err.message}`);
  }
});
