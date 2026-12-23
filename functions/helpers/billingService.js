// functions/helpers/billingService.js
// Pure Pay-As-You-Go USD Wallet & Usage Reconciliation Engine
// Guarantees:
// 1. Zero-credit requests abort BEFORE any Gemini/TTS/Search call ($0.00 API spend).
// 2. Atomic Firestore transactions prevent parallel double-spend.
// 3. Exact post-call reconciliation from actual usageMetadata refunds unused hold.
// 4. Raw Google cost * TopUpCostFactor * MarkUpFactor guarantees customer charge > raw bill.

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

export const DEFAULT_USD_PRICING = {
  currency: "USD",
  TopUpCostFactor: 1.20, // Covers Stripe domestic/international + FX + GCP compute/storage overhead
  MarkUpFactor: 1.00,    // Option B: 1.00x usage multiplier (at-cost + overhead; profit via platform fee)
  lessonPlatformFeeUsd: 0.25, // Base value fee per compiled AI lesson ($0 for clones & micro-actions)
  applicationGoogleTokenPrice: 0.0000001,
  inputGoogleTokenPrice: 0.0000003,            // Gemini 2.5 Flash input ($0.30 / 1M)
  cachedInputGoogleTokenPrice: 0.000000075,    // Gemini 2.5 Flash cached input ($0.075 / 1M)
  outputGoogleTokenPrice: 0.0000025,           // Gemini 2.5 Flash output ($2.50 / 1M)
  thinkingOutputGoogleTokenPrice: 0.0000025,   // Gemini 2.5 Flash thinking ($2.50 / 1M)
  flashLiteInputGoogleTokenPrice: 0.0000001,   // Gemini 2.5 Flash-Lite input ($0.10 / 1M)
  flashLiteOutputGoogleTokenPrice: 0.0000004,  // Gemini 2.5 Flash-Lite output ($0.40 / 1M)
  imageOutputGoogleTokenPrice: 0.00003,        // Gemini 3.1 Flash Image output ($30 / 1M)
  imageFixedGooglePrice: 0.039,                // Safe fallback per image when token count omitted
  audioInputGoogleTokenPrice: 0.000001,        // Gemini 2.5 Flash audio input ($1.00 / 1M, 32 tok/sec)
  ttsCharGooglePrice: 0.000030,                // Google Cloud TTS Chirp 3: HD ($30 / 1M chars)
  searchGroundingGooglePrice: 0.035,           // Google Search grounding ($35 / 1,000 queries)
  transcriptLookupGooglePrice: 0.003           // Dedicated YouTube transcript API (Supadata, cached forever after 1st lookup)
};

let pricingCache = { data: null, expiresAt: 0 };
const CACHE_TTL_MS = 60 * 1000;

export function roundUsd(num, decimals = 6) {
  const n = Number(num);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(decimals));
}

/**
 * Fetches Pricing/CostAndProfit with 60s in-memory caching to minimize Firestore reads.
 * Fills in any unconfigured USD defaults and guarantees customer prices are populated.
 */
export async function getPricing(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && pricingCache.data && now < pricingCache.expiresAt) {
    return pricingCache.data;
  }

  let raw = {};
  try {
    const snap = await db.collection("Pricing").doc("CostAndProfit").get();
    if (snap.exists) {
      raw = snap.data() || {};
    }
  } catch (err) {
    functions.logger.warn("billingService.getPricing fallback to defaults:", err.message);
  }

  const merged = { ...DEFAULT_USD_PRICING, ...raw, currency: raw.currency || "USD" };
  const topUp = Number(merged.TopUpCostFactor ?? DEFAULT_USD_PRICING.TopUpCostFactor);
  const markup = Number(merged.MarkUpFactor ?? DEFAULT_USD_PRICING.MarkUpFactor);
  const mult = topUp * markup;

  const ensureCustomer = (baseKey, custKey) => {
    if (typeof merged[custKey] !== "number" || !Number.isFinite(merged[custKey])) {
      merged[custKey] = roundUsd(Number(merged[baseKey] || 0) * mult, 10);
    }
  };

  ensureCustomer("applicationGoogleTokenPrice", "applicationTokenPriceToCustomer");
  ensureCustomer("inputGoogleTokenPrice", "inputTokenPriceToCustomer");
  ensureCustomer("cachedInputGoogleTokenPrice", "cachedInputTokenPriceToCustomer");
  ensureCustomer("outputGoogleTokenPrice", "outputTokenPriceToCustomer");
  ensureCustomer("thinkingOutputGoogleTokenPrice", "thinkingOutputTokenPriceToCustomer");
  ensureCustomer("flashLiteInputGoogleTokenPrice", "flashLiteInputTokenPriceToCustomer");
  ensureCustomer("flashLiteOutputGoogleTokenPrice", "flashLiteOutputTokenPriceToCustomer");
  ensureCustomer("imageOutputGoogleTokenPrice", "imageOutputTokenPriceToCustomer");
  ensureCustomer("imageFixedGooglePrice", "imageFixedPriceToCustomer");
  ensureCustomer("audioInputGoogleTokenPrice", "audioInputTokenPriceToCustomer");
  ensureCustomer("ttsCharGooglePrice", "ttsCharPriceToCustomer");
  ensureCustomer("searchGroundingGooglePrice", "searchGroundingPriceToCustomer");
  ensureCustomer("transcriptLookupGooglePrice", "transcriptLookupPriceToCustomer");

  pricingCache = { data: merged, expiresAt: now + CACHE_TTL_MS };
  return merged;
}

/**
 * Computes exact raw Google cost & customer charge in USD from actual API metrics.
 * @param {object} metrics
 * @param {Array<{model:string, usageMetadata?:object, imageCount?:number, audioSeconds?:number}>} [metrics.aiCalls]
 * @param {number} [metrics.ttsChars]
 * @param {number} [metrics.searchQueries]
 */
export function computeUsageCost(metrics, pricing) {
  const topUp = Number(pricing.TopUpCostFactor ?? 1.15);
  const markup = Number(pricing.MarkUpFactor ?? 1.5);
  const multiplier = topUp * markup;

  let rawGoogleCostUsd = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalThinkingTokens = 0;
  let totalImages = 0;

  const aiCalls = Array.isArray(metrics?.aiCalls) ? metrics.aiCalls : [];
  for (const call of aiCalls) {
    const modelName = String(call.model || "").toLowerCase();
    const u = call.usageMetadata || {};
    const promptTokens = Number(u.promptTokenCount || 0);
    const cachedTokens = Number(u.cachedContentTokenCount || 0);
    const uncachedInput = Math.max(0, promptTokens - cachedTokens);
    const outputTokens = Number(u.candidatesTokenCount || 0);
    const thoughtsTokens = Number(u.thoughtsTokenCount || 0);

    totalInputTokens += promptTokens;
    totalOutputTokens += outputTokens;
    totalThinkingTokens += thoughtsTokens;

    if (modelName.includes("image")) {
      const imgCount = Number(call.imageCount ?? 1);
      totalImages += imgCount;
      // Image models bill input text tokens + image output tokens (or safe fixed floor per image)
      const tokenBased =
        uncachedInput * Number(pricing.inputGoogleTokenPrice) +
        outputTokens * Number(pricing.imageOutputGoogleTokenPrice);
      const fixedFloor = imgCount * Number(pricing.imageFixedGooglePrice);
      rawGoogleCostUsd += Math.max(tokenBased, fixedFloor);
    } else if (modelName.includes("lite")) {
      rawGoogleCostUsd +=
        promptTokens * Number(pricing.flashLiteInputGoogleTokenPrice) +
        (outputTokens + thoughtsTokens) * Number(pricing.flashLiteOutputGoogleTokenPrice);
    } else {
      // Check modality token details (bill AUDIO input tokens at exact $1.00/1M rate!)
      const details = Array.isArray(u.promptTokensDetails) ? u.promptTokensDetails : [];
      const audioModalityTokens = details
        .filter((d) => String(d?.modality || "").toUpperCase() === "AUDIO")
        .reduce((acc, d) => acc + Number(d?.tokenCount || 0), 0);
      const nonAudioUncached = Math.max(0, uncachedInput - audioModalityTokens);
      rawGoogleCostUsd +=
        nonAudioUncached * Number(pricing.inputGoogleTokenPrice) +
        audioModalityTokens * Number(pricing.audioInputGoogleTokenPrice) +
        cachedTokens * Number(pricing.cachedInputGoogleTokenPrice) +
        outputTokens * Number(pricing.outputGoogleTokenPrice) +
        thoughtsTokens * Number(pricing.thinkingOutputGoogleTokenPrice);
    }

    if (call.audioSeconds && Number(call.audioSeconds) > 0) {
      // Only add estimated audio tokens if promptTokensDetails didn't already bill AUDIO modality
      const details = Array.isArray(u.promptTokensDetails) ? u.promptTokensDetails : [];
      const alreadyBilledAudio = details.some((d) => String(d?.modality || "").toUpperCase() === "AUDIO");
      if (!alreadyBilledAudio) {
        const audioTokens = Math.ceil(Number(call.audioSeconds) * 32);
        rawGoogleCostUsd += audioTokens * Number(pricing.audioInputGoogleTokenPrice);
      }
    }
  }

  const ttsChars = Number(metrics?.ttsChars || 0);
  if (ttsChars > 0) {
    rawGoogleCostUsd += ttsChars * Number(pricing.ttsCharGooglePrice);
  }

  const searchQueries = Number(metrics?.searchQueries || 0);
  if (searchQueries > 0) {
    rawGoogleCostUsd += searchQueries * Number(pricing.searchGroundingGooglePrice);
  }

  const transcriptLookups = Number(metrics?.transcriptLookups || 0);
  if (transcriptLookups > 0) {
    rawGoogleCostUsd += transcriptLookups * Number(pricing.transcriptLookupGooglePrice ?? DEFAULT_USD_PRICING.transcriptLookupGooglePrice);
  }

  const platformFeeUsd = metrics?.applyLessonPlatformFee
    ? Number(pricing.lessonPlatformFeeUsd ?? DEFAULT_USD_PRICING.lessonPlatformFeeUsd)
    : Number(metrics?.platformFeeUsd || 0);

  const promoCreditUsedUsd = Math.max(0, Number(metrics?.promoCreditUsedUsd || 0));
  const customerChargeUsd = roundUsd(rawGoogleCostUsd * multiplier + platformFeeUsd, 6);
  const roundedRaw = roundUsd(rawGoogleCostUsd, 6);
  const profitMarginUsd = roundUsd(customerChargeUsd - roundedRaw, 6);
  const commissionableNetProfitUsd = calculateCommissionableNetProfitUsd({
    customerChargeUsd,
    rawGoogleCostUsd: roundedRaw,
    topUpCostFactor: topUp,
    promoCreditUsedUsd
  });

  return {
    currency: "USD",
    rawGoogleCostUsd: roundedRaw,
    platformFeeUsd: roundUsd(platformFeeUsd, 6),
    customerChargeUsd,
    profitMarginUsd,
    promoCreditUsedUsd: roundUsd(promoCreditUsedUsd, 6),
    commissionableNetProfitUsd,
    breakdown: {
      totalInputTokens,
      totalOutputTokens,
      totalThinkingTokens,
      totalImages,
      ttsChars,
      searchQueries,
      transcriptLookups
    }
  };
}

/**
 * Pure net-profit formula separating TopUpCostFactor overhead and promo credits from commissionable profit:
 * max(0, customerChargeUsd - rawGoogleCostUsd * TopUpCostFactor - promoCreditUsedUsd)
 */
export function calculateCommissionableNetProfitUsd({
  customerChargeUsd = 0,
  rawGoogleCostUsd = 0,
  topUpCostFactor = DEFAULT_USD_PRICING.TopUpCostFactor,
  promoCreditUsedUsd = 0
} = {}) {
  const charge = Math.max(0, Number(customerChargeUsd) || 0);
  const raw = Math.max(0, Number(rawGoogleCostUsd) || 0);
  const overheadFactor = Number(topUpCostFactor) > 0 ? Number(topUpCostFactor) : DEFAULT_USD_PRICING.TopUpCostFactor;
  const promo = Math.max(0, Number(promoCreditUsedUsd) || 0);
  return Math.max(0, roundUsd(charge - raw * overheadFactor - promo, 6));
}

/**
 * Estimates a conservative worst-case hold ceiling in USD before invoking APIs.
 */
export function estimateOperationCost(spec, pricing) {
  const aiCalls = [];
  if (spec.flashInputTokens || spec.flashOutputTokens) {
    aiCalls.push({
      model: "gemini-2.5-flash",
      usageMetadata: {
        promptTokenCount: spec.flashInputTokens || 0,
        candidatesTokenCount: spec.flashOutputTokens || 0,
        thoughtsTokenCount: spec.flashThinkingTokens || 0
      },
      audioSeconds: spec.audioSeconds || 0
    });
  }
  if (spec.liteInputTokens || spec.liteOutputTokens) {
    aiCalls.push({
      model: "gemini-2.5-flash-lite",
      usageMetadata: {
        promptTokenCount: spec.liteInputTokens || 0,
        candidatesTokenCount: spec.liteOutputTokens || 0
      }
    });
  }
  if (spec.imageCount && spec.imageCount > 0) {
    aiCalls.push({
      model: "gemini-3.1-flash-image",
      imageCount: spec.imageCount,
      usageMetadata: { promptTokenCount: 250 * spec.imageCount, candidatesTokenCount: 1350 * spec.imageCount }
    });
  }

  const base = computeUsageCost(
    {
      aiCalls,
      ttsChars: spec.ttsChars || 0,
      searchQueries: spec.searchQueries || 0,
      transcriptLookups: spec.transcriptLookups || 0,
      applyLessonPlatformFee: Boolean(spec.applyLessonPlatformFee),
      platformFeeUsd: Number(spec.platformFeeUsd || 0)
    },
    pricing
  );
  // Add a 15% safety buffer on variable usage only (platform fee is exact)
  const variableUsd = Math.max(0, base.customerChargeUsd - (base.platformFeeUsd || 0));
  const maxHoldUsd = roundUsd(Math.max(0.0005, (base.platformFeeUsd || 0) + variableUsd * 1.15), 6);
  return {
    ...base,
    estimatedCustomerUsd: base.customerChargeUsd,
    maxHoldUsd
  };
}

/**
 * Atomically checks balance >= maxHoldUsd and places a pending hold.
 * Aborts with 'resource-exhausted' BEFORE any billable API call if credit is insufficient.
 */
export async function reserveCredit(uid, maxHoldUsd, meta = {}) {
  const holdAmount = roundUsd(maxHoldUsd, 6);
  if (holdAmount <= 0) {
    return { holdId: null, holdAmountUsd: 0, balanceAfterHold: null };
  }

  const userRef = db.collection("users").doc(uid);
  const ledgerRef = userRef.collection("billingLedger").doc();

  const result = await db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "User billing profile not found. Please sign in again."
      );
    }
    const userData = userSnap.data() || {};
    const currentBalance = Number(userData.currentBalance ?? 0);

    if (currentBalance < holdAmount) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        `Insufficient USD credit. Estimated max cost is $${holdAmount.toFixed(4)}, current balance is $${currentBalance.toFixed(4)}. Please top up your wallet.`
      );
    }

    const newBalance = roundUsd(currentBalance - holdAmount, 6);
    tx.update(userRef, {
      currentBalance: newBalance,
      currency: "USD",
      updatedAt: FieldValue.serverTimestamp()
    });

    tx.set(ledgerRef, {
      type: "usage_hold",
      status: "pending",
      currency: "USD",
      operation: meta.operation || "ai_operation",
      lessonId: meta.lessonId || null,
      holdAmountUsd: holdAmount,
      balanceBeforeUsd: currentBalance,
      balanceAfterHoldUsd: newBalance,
      meta,
      createdAt: FieldValue.serverTimestamp()
    });

    return { holdId: ledgerRef.id, holdAmountUsd: holdAmount, balanceAfterHold: newBalance };
  });

  return result;
}

/**
 * Reconciles a pending hold against actual usageMetadata, refunding any unused hold
 * atomically back to users/{uid}.currentBalance.
 */
export async function reconcileUsage(uid, holdId, actualMetrics, extraMeta = {}) {
  const pricing = await getPricing();
  const cost = computeUsageCost(actualMetrics, pricing);

  if (!holdId) {
    return { ...cost, refundedHoldUsd: 0, finalBalanceUsd: null };
  }

  const userRef = db.collection("users").doc(uid);
  const ledgerRef = userRef.collection("billingLedger").doc(holdId);

  const settled = await db.runTransaction(async (tx) => {
    const [userSnap, ledgerSnap] = await Promise.all([tx.get(userRef), tx.get(ledgerRef)]);
    if (!ledgerSnap.exists) {
      throw new Error(`Billing hold ${holdId} not found for user ${uid}`);
    }
    const ledger = ledgerSnap.data();
    if (ledger.status !== "pending") {
      return { ...cost, alreadySettled: true, finalBalanceUsd: Number(userSnap.data()?.currentBalance ?? 0) };
    }

    const holdAmount = Number(ledger.holdAmountUsd || 0);
    const userData = userSnap.data() || {};
    const currentBalance = Number(userData.currentBalance ?? 0);
    const promoRemaining = Math.max(0, Number(userData.promoCreditBalanceUsd ?? 0));
    const promoUsedThisCall = roundUsd(Math.min(promoRemaining, cost.customerChargeUsd), 6);
    const commissionableNetProfitUsd = calculateCommissionableNetProfitUsd({
      customerChargeUsd: cost.customerChargeUsd,
      rawGoogleCostUsd: cost.rawGoogleCostUsd,
      topUpCostFactor: Number(pricing.TopUpCostFactor ?? DEFAULT_USD_PRICING.TopUpCostFactor),
      promoCreditUsedUsd: promoUsedThisCall
    });
    const delta = roundUsd(holdAmount - cost.customerChargeUsd, 6);
    // Positive delta -> refund unused hold; negative delta -> deduct tiny overage (clamped >= 0)
    const finalBalance = roundUsd(Math.max(0, currentBalance + delta), 6);

    const userUpdate = {
      currentBalance: finalBalance,
      currency: "USD",
      updatedAt: FieldValue.serverTimestamp()
    };
    if (promoUsedThisCall > 0) {
      userUpdate.promoCreditBalanceUsd = roundUsd(Math.max(0, promoRemaining - promoUsedThisCall), 6);
    }
    tx.update(userRef, userUpdate);

    tx.update(ledgerRef, {
      type: "usage_charge",
      status: "settled",
      rawGoogleCostUsd: cost.rawGoogleCostUsd,
      customerChargeUsd: cost.customerChargeUsd,
      profitMarginUsd: cost.profitMarginUsd,
      promoCreditUsedUsd: promoUsedThisCall,
      commissionableNetProfitUsd,
      refundedHoldUsd: delta > 0 ? delta : 0,
      overageDeductedUsd: delta < 0 ? Math.abs(delta) : 0,
      finalBalanceUsd: finalBalance,
      breakdown: cost.breakdown,
      extraMeta,
      settledAt: FieldValue.serverTimestamp()
    });

    return {
      ...cost,
      promoCreditUsedUsd: promoUsedThisCall,
      commissionableNetProfitUsd,
      holdAmountUsd: holdAmount,
      refundedHoldUsd: delta > 0 ? delta : 0,
      finalBalanceUsd: finalBalance
    };
  });

  // Non-blocking Mode 2 (Threshold Auto-Top-Up) & Referral Profit-Share Ledger check
  if (typeof settled?.finalBalanceUsd === "number" && !settled.alreadySettled) {
    import("../billing/stripePayments.js")
      .then((m) => m.maybeTriggerThresholdAutoTopUp?.(uid, settled.finalBalanceUsd))
      .catch(() => {});
    if (settled.commissionableNetProfitUsd > 0) {
      import("../billing/referralFunctions.js")
        .then((m) => m.recordCommissionOnSettlement?.(uid, holdId, settled.commissionableNetProfitUsd))
        .catch(() => {});
    }
  }

  return settled;
}

/**
 * Refunds 100% of a pending hold when an upstream API error aborts an operation.
 */
export async function refundHold(uid, holdId, reason = "operation_failed") {
  if (!holdId) return { refunded: 0 };
  const userRef = db.collection("users").doc(uid);
  const ledgerRef = userRef.collection("billingLedger").doc(holdId);

  return db.runTransaction(async (tx) => {
    const [userSnap, ledgerSnap] = await Promise.all([tx.get(userRef), tx.get(ledgerRef)]);
    if (!ledgerSnap.exists) return { refunded: 0 };
    const ledger = ledgerSnap.data();
    if (ledger.status !== "pending") return { refunded: 0 };

    const holdAmount = Number(ledger.holdAmountUsd || 0);
    const currentBalance = Number(userSnap.data()?.currentBalance ?? 0);
    const restoredBalance = roundUsd(currentBalance + holdAmount, 6);

    tx.update(userRef, {
      currentBalance: restoredBalance,
      updatedAt: FieldValue.serverTimestamp()
    });

    tx.update(ledgerRef, {
      status: "refunded",
      refundReason: String(reason).slice(0, 300),
      refundedHoldUsd: holdAmount,
      finalBalanceUsd: restoredBalance,
      settledAt: FieldValue.serverTimestamp()
    });

    return { refunded: holdAmount, restoredBalance };
  });
}

/**
 * Atomically enforces BOTH a lesson's hard Advanced AI spend cap (advancedAi.maxBudgetUsd)
 * AND the owning teacher's USD wallet balance before running Acoustic Voice Quiz or AI Chatbot.
 */
export async function reserveLessonAiSpend(lessonId, maxHoldUsd, meta = {}) {
  const holdAmount = roundUsd(maxHoldUsd, 6);
  const lessonRef = db.collection("LESSON").doc(lessonId);

  return db.runTransaction(async (tx) => {
    const lessonSnap = await tx.get(lessonRef);
    if (!lessonSnap.exists) {
      throw new functions.https.HttpsError("not-found", "Lesson not found.");
    }
    const lesson = lessonSnap.data() || {};
    const adv = lesson.advancedAi || {};
    if (!adv.enabled) {
      throw new functions.https.HttpsError(
        "permission-denied",
        "Advanced Interactive AI is not enabled for this lesson."
      );
    }

    const maxBudget = Number(adv.maxBudgetUsd ?? 0.5);
    const currentSpend = Number(adv.spendUsd ?? 0);
    if (currentSpend + holdAmount > maxBudget) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "This lesson's interactive AI budget cap has been reached."
      );
    }

    const teacherUid = lesson.ownerUid;
    if (!teacherUid) {
      throw new functions.https.HttpsError("failed-precondition", "Lesson has no owning teacher.");
    }

    const teacherRef = db.collection("users").doc(teacherUid);
    const teacherSnap = await tx.get(teacherRef);
    const teacherBalance = Number(teacherSnap.data()?.currentBalance ?? 0);
    if (teacherBalance < holdAmount) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Teacher wallet credit is currently depleted for interactive AI features."
      );
    }

    const ledgerRef = teacherRef.collection("billingLedger").doc();
    const newTeacherBalance = roundUsd(teacherBalance - holdAmount, 6);
    const newLessonSpend = roundUsd(currentSpend + holdAmount, 6);

    tx.update(teacherRef, {
      currentBalance: newTeacherBalance,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.update(lessonRef, {
      "advancedAi.spendUsd": newLessonSpend,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.set(ledgerRef, {
      type: "student_ai_hold",
      status: "pending",
      currency: "USD",
      lessonId,
      studentUid: meta.studentUid || null,
      operation: meta.operation || "advanced_ai",
      holdAmountUsd: holdAmount,
      balanceBeforeUsd: teacherBalance,
      balanceAfterHoldUsd: newTeacherBalance,
      createdAt: FieldValue.serverTimestamp()
    });

    return { teacherUid, holdId: ledgerRef.id, holdAmountUsd: holdAmount };
  });
}

/**
 * Reconciles a student Advanced AI hold against actual usage and returns unused budget
 * to BOTH the teacher's USD wallet and the lesson's advancedAi.spendUsd counter.
 */
export async function reconcileLessonAiSpend(lessonId, teacherUid, holdId, actualMetrics, extraMeta = {}) {
  const pricing = await getPricing();
  const cost = computeUsageCost(actualMetrics, pricing);

  const lessonRef = db.collection("LESSON").doc(lessonId);
  const teacherRef = db.collection("users").doc(teacherUid);
  const ledgerRef = teacherRef.collection("billingLedger").doc(holdId);

  const settled = await db.runTransaction(async (tx) => {
    const [lessonSnap, teacherSnap, ledgerSnap] = await Promise.all([
      tx.get(lessonRef),
      tx.get(teacherRef),
      tx.get(ledgerRef)
    ]);
    if (!ledgerSnap.exists || ledgerSnap.data().status !== "pending") {
      return { ...cost, alreadySettled: true };
    }

    const holdAmount = Number(ledgerSnap.data().holdAmountUsd || 0);
    const teacherData = teacherSnap.data() || {};
    const curBal = Number(teacherData.currentBalance ?? 0);
    const promoRemaining = Math.max(0, Number(teacherData.promoCreditBalanceUsd ?? 0));
    const promoUsedThisCall = roundUsd(Math.min(promoRemaining, cost.customerChargeUsd), 6);
    const commissionableNetProfitUsd = calculateCommissionableNetProfitUsd({
      customerChargeUsd: cost.customerChargeUsd,
      rawGoogleCostUsd: cost.rawGoogleCostUsd,
      topUpCostFactor: Number(pricing.TopUpCostFactor ?? DEFAULT_USD_PRICING.TopUpCostFactor),
      promoCreditUsedUsd: promoUsedThisCall
    });
    const delta = roundUsd(holdAmount - cost.customerChargeUsd, 6);
    const curSpend = Number(lessonSnap.data()?.advancedAi?.spendUsd ?? 0);

    const finalBal = roundUsd(Math.max(0, curBal + delta), 6);
    const finalSpend = roundUsd(Math.max(0, curSpend - delta), 6);

    const teacherUpdate = { currentBalance: finalBal, updatedAt: FieldValue.serverTimestamp() };
    if (promoUsedThisCall > 0) {
      teacherUpdate.promoCreditBalanceUsd = roundUsd(Math.max(0, promoRemaining - promoUsedThisCall), 6);
    }
    tx.update(teacherRef, teacherUpdate);
    tx.update(lessonRef, { "advancedAi.spendUsd": finalSpend, updatedAt: FieldValue.serverTimestamp() });
    tx.update(ledgerRef, {
      type: "student_ai_charge",
      status: "settled",
      rawGoogleCostUsd: cost.rawGoogleCostUsd,
      customerChargeUsd: cost.customerChargeUsd,
      profitMarginUsd: cost.profitMarginUsd,
      promoCreditUsedUsd: promoUsedThisCall,
      commissionableNetProfitUsd,
      refundedHoldUsd: delta > 0 ? delta : 0,
      finalBalanceUsd: finalBal,
      breakdown: cost.breakdown,
      extraMeta,
      settledAt: FieldValue.serverTimestamp()
    });

    return {
      ...cost,
      promoCreditUsedUsd: promoUsedThisCall,
      commissionableNetProfitUsd,
      finalBalanceUsd: finalBal,
      finalLessonSpendUsd: finalSpend
    };
  });

  if (settled && !settled.alreadySettled && settled.commissionableNetProfitUsd > 0) {
    import("../billing/referralFunctions.js")
      .then((m) => m.recordCommissionOnSettlement?.(teacherUid, holdId, settled.commissionableNetProfitUsd))
      .catch(() => {});
  }

  return settled;
}

export async function refundLessonAiSpend(lessonId, teacherUid, holdId, reason = "ai_call_failed") {
  if (!holdId) return;
  const lessonRef = db.collection("LESSON").doc(lessonId);
  const teacherRef = db.collection("users").doc(teacherUid);
  const ledgerRef = teacherRef.collection("billingLedger").doc(holdId);

  await db.runTransaction(async (tx) => {
    const [lessonSnap, teacherSnap, ledgerSnap] = await Promise.all([
      tx.get(lessonRef),
      tx.get(teacherRef),
      tx.get(ledgerRef)
    ]);
    if (!ledgerSnap.exists || ledgerSnap.data().status !== "pending") return;

    const holdAmount = Number(ledgerSnap.data().holdAmountUsd || 0);
    const curBal = Number(teacherSnap.data()?.currentBalance ?? 0);
    const curSpend = Number(lessonSnap.data()?.advancedAi?.spendUsd ?? 0);

    tx.update(teacherRef, {
      currentBalance: roundUsd(curBal + holdAmount, 6),
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.update(lessonRef, {
      "advancedAi.spendUsd": roundUsd(Math.max(0, curSpend - holdAmount), 6),
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.update(ledgerRef, {
      status: "refunded",
      refundReason: String(reason).slice(0, 300),
      refundedHoldUsd: holdAmount,
      settledAt: FieldValue.serverTimestamp()
    });
  });
}

/**
 * Shared atomic credit top-up helper.
 * Used by adminCreditWallet today and directly pluggable into a US LLC Stripe Checkout webhook later.
 */
export async function creditUserWallet(uid, amountUsd, sourceMeta = {}) {
  const credit = roundUsd(amountUsd, 6);
  if (!Number.isFinite(credit) || credit <= 0) {
    throw new functions.https.HttpsError("invalid-argument", "Credit amount must be greater than $0.00.");
  }

  const userRef = db.collection("users").doc(uid);
  const ledgerRef = userRef.collection("billingLedger").doc();

  return db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    const prev = userSnap.exists ? Number(userSnap.data()?.currentBalance ?? 0) : 0;
    const next = roundUsd(prev + credit, 6);

    tx.set(
      userRef,
      {
        currentBalance: next,
        currency: "USD",
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    tx.set(ledgerRef, {
      type: "credit_topup",
      status: "settled",
      currency: "USD",
      amountUsd: credit,
      balanceBeforeUsd: prev,
      finalBalanceUsd: next,
      source: sourceMeta.source || "manual_admin",
      referenceId: sourceMeta.referenceId || null,
      note: sourceMeta.note || "",
      actorUid: sourceMeta.actorUid || null,
      createdAt: FieldValue.serverTimestamp()
    });

    return { uid, amountUsd: credit, balanceBeforeUsd: prev, finalBalanceUsd: next, ledgerId: ledgerRef.id };
  });
}
