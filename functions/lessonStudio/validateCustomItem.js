// functions/lessonStudio/validateCustomItem.js
// Validates teacher-typed custom Themes or learning_points via Gemini Flash-Lite
// (thinkingBudget: 0), classifies learning_points renderer profile, and saves privately.

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";
import { GEMINI_MODELS, generateStructuredJson } from "../helpers/gemini.js";
import {
  getPricing,
  estimateOperationCost,
  reserveCredit,
  reconcileUsage,
  refundHold
} from "../helpers/billingService.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

const ALLOWED_PROFILES = new Set([
  "grammar_tense",
  "grammar_syntax",
  "pronunciation_phonology",
  "functional",
  "vocabulary"
]);

export const validateCustomCurriculumItem = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Please sign in to validate custom curriculum items.");
  }

  const uid = context.auth.uid;
  const itemType = data?.itemType === "theme" ? "theme" : data?.itemType === "learning_point" ? "learning_point" : null;
  const rawValue = String(data?.value || "").trim();
  const cefrLevel = String(data?.cefrLevel || "B1").trim().toUpperCase();

  if (!itemType) {
    throw new functions.https.HttpsError("invalid-argument", "itemType must be 'theme' or 'learning_point'.");
  }
  if (rawValue.length < 2 || rawValue.length > 140) {
    return {
      valid: false,
      reason: "Please enter a clear phrase between 2 and 140 characters.",
      suggestion: itemType === "theme" ? "Travel & Cultural Festivals" : "Present Continuous for future plans"
    };
  }

  // Fast client-friendly gibberish guard before spending any API call ($0.00)
  if (!/[a-zA-Z]{2,}/.test(rawValue) || /(.)\1{4,}/.test(rawValue)) {
    return {
      valid: false,
      reason: "That doesn't look like a meaningful English curriculum topic.",
      suggestion: itemType === "theme" ? "Sustainable City Living" : "Pronunciation rules for '-ed' endings"
    };
  }

  const pricing = await getPricing();
  const est = estimateOperationCost({ liteInputTokens: 320, liteOutputTokens: 160 }, pricing);
  const hold = await reserveCredit(uid, est.maxHoldUsd, {
    operation: `validate_custom_${itemType}`,
    value: rawValue.slice(0, 60)
  });

  try {
    const prompt =
      itemType === "theme"
        ? `You are an ESL curriculum validator. Evaluate if this proposed lesson THEME is meaningful, coherent, classroom-appropriate, and suitable for CEFR ${cefrLevel}: "${rawValue}".
Return STRICT JSON:
{
  "valid": boolean,
  "normalizedName": string (clean title-cased version if valid, else ""),
  "reason": string (short friendly explanation),
  "suggestion": string (a polished alternative if invalid, else "")
}`
        : `You are an ESL curriculum validator. Evaluate if this proposed English LEARNING POINT is a genuine, teachable ESL language/grammar/pronunciation/functional/vocabulary objective for CEFR ${cefrLevel}: "${rawValue}".
Also classify it into exactly ONE renderer profile:
- "grammar_tense" (verb tenses, aspect, conditionals, modals of time)
- "grammar_syntax" (word order, passive voice, clauses, articles, prepositions, comparatives)
- "pronunciation_phonology" (phonemes, -ed/-s endings, stress, intonation, minimal pairs, connected speech)
- "functional" (politeness, making requests, agreeing/disagreeing, idioms, register, pragmatics)
- "vocabulary" (collocations, phrasal verbs, word formation, lexical sets)
Return STRICT JSON:
{
  "valid": boolean,
  "normalizedName": string (clean polished title if valid, else ""),
  "profile": "grammar_tense" | "grammar_syntax" | "pronunciation_phonology" | "functional" | "vocabulary",
  "reason": string (short friendly explanation),
  "suggestion": string (a polished alternative if invalid, else "")
}`;

    const aiRes = await generateStructuredJson({
      model: GEMINI_MODELS.FLASH_LITE,
      prompt,
      thinkingBudget: 0,
      maxOutputTokens: 220,
      temperature: 0.1
    });

    const billing = await reconcileUsage(
      uid,
      hold.holdId,
      { aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata }] },
      { itemType, valid: Boolean(aiRes.data?.valid) }
    );

    const parsed = aiRes.data || {};
    if (!parsed.valid) {
      return {
        valid: false,
        reason: parsed.reason || "Please enter a clearer ESL topic or language point.",
        suggestion: parsed.suggestion || "",
        billing
      };
    }

    const normalizedName = String(parsed.normalizedName || rawValue).trim().slice(0, 140);
    const colName = itemType === "theme" ? "Themes" : "learning_points";
    const profile = ALLOWED_PROFILES.has(parsed.profile) ? parsed.profile : "grammar_syntax";

    // Avoid duplicating an identical custom item by this same teacher
    const existingSnap = await db
      .collection(colName)
      .where("created_by_ID", "==", uid)
      .where("name", "==", normalizedName)
      .limit(1)
      .get();

    if (!existingSnap.empty) {
      const existingDoc = existingSnap.docs[0];
      return {
        valid: true,
        id: existingDoc.id,
        name: normalizedName,
        profile: existingDoc.data()?.profile || profile,
        custom: true,
        reusedExisting: true,
        billing
      };
    }

    const docData =
      itemType === "theme"
        ? {
            name: normalizedName,
            custom: true,
            created_by_ID: uid,
            createdAt: FieldValue.serverTimestamp()
          }
        : {
            name: normalizedName,
            CEFR_LEVEL: cefrLevel,
            profile,
            custom: true,
            created_by_ID: uid,
            createdAt: FieldValue.serverTimestamp()
          };

    const ref = await db.collection(colName).add(docData);

    return {
      valid: true,
      id: ref.id,
      name: normalizedName,
      profile,
      custom: true,
      billing
    };
  } catch (err) {
    await refundHold(uid, hold.holdId, err.message);
    throw new functions.https.HttpsError("internal", `Validation failed: ${err.message}`);
  }
});
