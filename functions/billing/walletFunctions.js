// functions/billing/walletFunctions.js
// Admin & Teacher Wallet Callables (Canonical USD Ledger + Multi-Currency Display + 3-Mode Top-Up Preferences
// + Option A Anti-Abuse Email Canonicalization & Disposable-Domain Detection)

import crypto from "crypto";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";
import {
  DEFAULT_USD_PRICING,
  creditUserWallet,
  getPricing,
  roundUsd
} from "../helpers/billingService.js";
import { SUPPORTED_CURRENCIES, FALLBACK_USD_RATES } from "./exchangeRates.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

// Common throwaway / burner email domains blocked from free trial abuse
export const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "tempmail.com", "temp-mail.org",
  "10minutemail.com", "yopmail.com", "sharklasers.com", "throwawaymail.com", "getnada.com",
  "trashmail.com", "dispostable.com", "maildrop.cc", "fakeinbox.com", "mintemail.com",
  "mohmal.com", "emailondeck.com", "burnermail.io", "inboxbear.com"
]);

export function canonicalizeEmail(rawEmail) {
  const clean = String(rawEmail || "").trim().toLowerCase();
  const atIdx = clean.lastIndexOf("@");
  if (atIdx < 1) return { canonical: "", domain: "", isDisposable: false, emailHash: null };
  let local = clean.slice(0, atIdx);
  let domain = clean.slice(atIdx + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  // Strip +aliases universally; strip dots on Gmail so j.o.h.n+1@gmail.com === john@gmail.com
  const plusIdx = local.indexOf("+");
  if (plusIdx >= 0) local = local.slice(0, plusIdx);
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  const canonical = `${local}@${domain}`;
  const isDisposable = DISPOSABLE_DOMAINS.has(domain);
  const emailHash = crypto.createHash("sha256").update(canonical).digest("hex");
  return { canonical, domain, isDisposable, emailHash };
}

const DEFAULT_AUTO_TOPUP = {
  mode: "manual", // "manual" | "threshold" | "monthly_threshold"
  thresholdUsd: 5,
  topUpAmountUsd: 15,
  monthlyCapCount: 2,
  requireApprovalBeforeCharge: true,
  dayOfMonth: 1
};

/**
 * Safely initializes or syncs a signed-in user's profile server-side.
 * Records canonical emailHash & disposable-domain flag for Option A anti-abuse protection.
 */
export const initializeUserProfile = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError("unauthenticated", "Sign-in is required.");
  }

  const uid = context.auth.uid;
  const email = context.auth.token.email || data?.email || "";
  const displayName = String(data?.displayName || context.auth.token.name || "").slice(0, 100);
  const authProvider = String(
    data?.authProvider || context.auth.token.firebase?.sign_in_provider || "password"
  ).slice(0, 50);
  const uiLanguage = typeof data?.uiLanguage === "string" && data.uiLanguage.length <= 10 ? data.uiLanguage : "en";
  const reqDisplayCurrency = String(data?.displayCurrency || "USD").toUpperCase();
  const displayCurrency = SUPPORTED_CURRENCIES.includes(reqDisplayCurrency) ? reqDisplayCurrency : "USD";
  const { isDisposable, emailHash } = canonicalizeEmail(email);
  const VALID_ROLES = new Set(["material_creator", "student", "both", "teacher", "admin"]);
  const VALID_GROUPS = new Set(["adult", "young_learner", "teacher", "tutor"]);
  const reqRole = VALID_ROLES.has(data?.role) ? data.role : "material_creator";
  const reqGroup = VALID_GROUPS.has(data?.learnerGroup) ? data.learnerGroup : "teacher";
  const reqCountry = typeof data?.country === "string" ? data.country.trim().slice(0, 80) : null;
  const reqReferredBy = typeof data?.referredBy === "string" && /^[A-Za-z0-9_-]{3,80}$/.test(data.referredBy.trim()) && data.referredBy.trim() !== uid
    ? data.referredBy.trim()
    : null;
  const marketingConsent = Boolean(data?.marketingConsent);

  const userRef = db.collection("users").doc(uid);
  const snap = await userRef.get();

  if (!snap.exists) {
    let validReferrer = null;
    let inheritedLeadCefr = null;
    let matchedLeadRef = null;

    if (reqReferredBy) {
      const refSnap = await db.collection("users").doc(reqReferredBy).get();
      if (refSnap.exists) validReferrer = reqReferredBy;
    }

    // Cross-device referral attribution safety net: if the user previously requested
    // a CEFR certificate via an inviter's link/QR code, inherit their inviter & CEFR profile
    // so 10% Tier-1 / 1% Tier-2 / 50% Master Content Creator net-profit sharing is NEVER lost.
    if (emailHash) {
      try {
        const leadRef = db.collection("certificateLeads").doc(emailHash);
        const leadSnap = await leadRef.get();
        if (leadSnap.exists) {
          matchedLeadRef = leadRef;
          const leadData = leadSnap.data() || {};
          if (leadData.cefrProfile?.overall) {
            inheritedLeadCefr = leadData.cefrProfile;
          }
          if (!validReferrer) {
            const leadRefUid = leadData.referredByUid || leadData.referredBy || null;
            if (leadRefUid && leadRefUid !== uid && /^[A-Za-z0-9_-]{3,80}$/.test(leadRefUid)) {
              const refSnap = await db.collection("users").doc(leadRefUid).get();
              if (refSnap.exists) validReferrer = leadRefUid;
            }
          }
        }
      } catch (err) {
        console.warn("[initializeUserProfile] certificateLeads lookup warning:", err?.message || err);
      }
    }

    const initialDoc = {
      email,
      emailHash,
      isDisposableEmail: isDisposable,
      displayName,
      authProvider,
      currency: "USD", // Canonical internal ledger currency
      displayCurrency,
      currentBalance: 0,
      earningsBalanceUsd: 0,
      pendingPayoutUsd: 0,
      give3Get3Credits: 0,
      advocateTier: "standard_10_1",
      referredBy: validReferrer,
      country: reqCountry,
      role: reqRole,
      learnerGroup: reqGroup,
      cefrProfile: inheritedLeadCefr,
      usesGoogleClassroom: Boolean(data?.usesGoogleClassroom),
      marketingConsent,
      marketingConsentAt: marketingConsent ? FieldValue.serverTimestamp() : null,
      autoTopUp: { ...DEFAULT_AUTO_TOPUP },
      lessonsCreatedCount: 0,
      uiLanguage,
      nativeLanguage: null,
      preferredTheme: "dark",
      soundEnabled: true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    };
    await userRef.set(initialDoc);
    if (matchedLeadRef) {
      await matchedLeadRef.set({
        convertedUid: uid,
        convertedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true }).catch(() => {});
    }
    return {
      created: true,
      currentBalance: 0,
      currency: "USD",
      displayCurrency,
      autoTopUp: { ...DEFAULT_AUTO_TOPUP },
      lessonsCreatedCount: 0,
      referredBy: validReferrer
    };
  }

  const existing = snap.data() || {};
  const patch = {};
  if (!existing.currency) patch.currency = "USD";
  if (!existing.displayCurrency) patch.displayCurrency = displayCurrency;
  if (typeof existing.currentBalance !== "number") patch.currentBalance = 0;
  if (typeof existing.lessonsCreatedCount !== "number") patch.lessonsCreatedCount = 0;
  if (!existing.autoTopUp) patch.autoTopUp = { ...DEFAULT_AUTO_TOPUP };
  if (!existing.uiLanguage) patch.uiLanguage = "en";
  if (!existing.displayName && displayName) patch.displayName = displayName;
  if (!existing.email && email) patch.email = email;
  if (emailHash && !existing.emailHash) {
    patch.emailHash = emailHash;
    patch.isDisposableEmail = isDisposable;
  }

  if (Object.keys(patch).length > 0) {
    patch.updatedAt = FieldValue.serverTimestamp();
    await userRef.set(patch, { merge: true });
  }

  return {
    created: false,
    currentBalance: roundUsd(existing.currentBalance ?? 0, 6),
    currency: existing.currency || "USD",
    displayCurrency: existing.displayCurrency || displayCurrency,
    autoTopUp: { ...DEFAULT_AUTO_TOPUP, ...(existing.autoTopUp || {}) },
    lessonsCreatedCount: Number(existing.lessonsCreatedCount ?? 0),
    uiLanguage: existing.uiLanguage || "en"
  };
});

/**
 * Returns the teacher's wallet overview: USD balance, preferred displayCurrency,
 * live FX rates, 3-mode autoTopUp settings, payment readiness, and last 15 ledger items.
 */
export const getWalletOverview = regionalFunctions.https.onCall(async (_data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Teacher sign-in is required.");
  }

  const uid = context.auth.uid;
  const userRef = db.collection("users").doc(uid);

  const [userSnap, fxSnap, pricing, ledgerSnap, maturingSnap] = await Promise.all([
    userRef.get(),
    db.collection("Pricing").doc("ExchangeRates").get(),
    getPricing(),
    userRef.collection("billingLedger").orderBy("createdAt", "desc").limit(15).get(),
    userRef.collection("earningsLedger").where("status", "==", "maturing").limit(50).get()
  ]);

  const u = userSnap.exists ? userSnap.data() || {} : {};
  const maturingEarningsUsd = roundUsd(
    maturingSnap.docs.reduce((sum, d) => sum + Number(d.data()?.amountUsd || 0), 0),
    4
  );
  const fx = fxSnap.exists ? fxSnap.data() || {} : {};
  const rates = fx.rates || FALLBACK_USD_RATES;

  const recentActivity = ledgerSnap.docs.map((d) => {
    const x = d.data() || {};
    const createdMs = x.createdAt?.toMillis ? x.createdAt.toMillis() : null;
    const isCredit = x.type === "wallet_credit" || x.type === "stripe_topup";
    const amountUsd = isCredit
      ? Number(x.amountUsd || 0)
      : -Number(x.customerChargeUsd ?? x.holdAmountUsd ?? 0);
    return {
      id: d.id,
      type: x.type || "usage_charge",
      status: x.status || "settled",
      operation: x.operation || x.note || (isCredit ? "Wallet Top-Up" : "AI Lesson Activity"),
      amountUsd: roundUsd(amountUsd, 4),
      finalBalanceUsd: typeof x.finalBalanceUsd === "number" ? roundUsd(x.finalBalanceUsd, 4) : null,
      createdMs
    };
  });

  return {
    uid,
    currentBalanceUsd: roundUsd(Number(u.currentBalance ?? 0), 6),
    earningsBalanceUsd: roundUsd(Number(u.earningsBalanceUsd ?? 0), 6),
    pendingPayoutUsd: roundUsd(Number(u.pendingPayoutUsd ?? 0), 6),
    maturingEarningsUsd,
    advocateTier: u.advocateTier === "high_master_50" || u.advocateTier === "high_master" ? "high_master_50" : "standard_10_1",
    stripeConnectChargesEnabled: Boolean(u.stripeConnectChargesEnabled),
    displayCurrency: u.displayCurrency || "USD",
    autoTopUp: { ...DEFAULT_AUTO_TOPUP, ...(u.autoTopUp || {}) },
    savedCardSummary: u.savedCardSummary || null,
    minTopUpUsd: 1,
    fullStudioMinUsd: 3,
    fullStudioUnlocked: Boolean(
      u.fullStudioUnlocked === true ||
      (!u.clonePassActive && (Number(u.currentBalance ?? 0) >= 3 || u.welcomeBonusGranted || Number(u.lessonsCreatedCount ?? 0) > 0))
    ),
    clonePassActive: Boolean(u.clonePassActive && !u.fullStudioUnlocked),
    welcomeBonusAvailable: Boolean(!u.welcomeBonusGranted && !u.give3Get3Granted && !u.isDisposableEmail),
    hasReferrer: Boolean(u.referredBy),
    stripeReady: Boolean(process.env.STRIPE_SECRET_KEY),
    exchangeRates: {
      baseCurrency: "USD",
      fxSpreadFactor: Number(fx.fxSpreadFactor ?? 1.015),
      supportedCurrencies: fx.supportedCurrencies || SUPPORTED_CURRENCIES,
      rates
    },
    recentActivity
  };
});

/**
 * Updates the teacher's displayCurrency and 3-mode Auto-Top-Up preferences server-side.
 * Never allows clients to modify currentBalance, stripeCustomerId, or billingLedger.
 */
export const updateWalletPreferences = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Teacher sign-in is required.");
  }

  const uid = context.auth.uid;
  const patch = {};

  if (data?.displayCurrency) {
    const code = String(data.displayCurrency).trim().toUpperCase();
    if (!SUPPORTED_CURRENCIES.includes(code)) {
      throw new functions.https.HttpsError("invalid-argument", `Unsupported currency: ${code}`);
    }
    patch.displayCurrency = code;
  }

  if (data?.autoTopUp && typeof data.autoTopUp === "object") {
    const raw = data.autoTopUp;
    const validModes = new Set(["manual", "threshold", "monthly_threshold"]);
    const mode = validModes.has(raw.mode) ? raw.mode : "manual";
    const thresholdUsd = Math.max(1, Math.min(500, roundUsd(Number(raw.thresholdUsd ?? 5), 2)));
    const topUpAmountUsd = Math.max(10, Math.min(1000, roundUsd(Number(raw.topUpAmountUsd ?? 15), 2)));
    const monthlyCapCount = Math.max(1, Math.min(10, Math.floor(Number(raw.monthlyCapCount ?? 2))));
    const dayOfMonth = Math.max(1, Math.min(28, Math.floor(Number(raw.dayOfMonth ?? 1))));
    const requireApprovalBeforeCharge = Boolean(raw.requireApprovalBeforeCharge ?? true);

    patch.autoTopUp = {
      mode,
      thresholdUsd,
      topUpAmountUsd,
      monthlyCapCount,
      dayOfMonth,
      requireApprovalBeforeCharge
    };
  }

  if (Object.keys(patch).length === 0) {
    throw new functions.https.HttpsError("invalid-argument", "No valid wallet preferences supplied.");
  }

  patch.updatedAt = FieldValue.serverTimestamp();
  await db.collection("users").doc(uid).set(patch, { merge: true });
  return { success: true, ...patch };
});

/**
 * Admin-only callable to credit a user's USD wallet.
 */
export const adminCreditWallet = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.admin !== true) {
    throw new functions.https.HttpsError("permission-denied", "Admin privileges required.");
  }

  const targetUid = String(data?.targetUid || context.auth.uid).trim();
  const amountUsd = Number(data?.amountUsd);
  const note = String(data?.note || "Admin USD wallet credit").slice(0, 200);

  if (!targetUid || !Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 10000) {
    throw new functions.https.HttpsError("invalid-argument", "Provide a valid targetUid and amountUsd (0 < amount <= 10000).");
  }

  return creditUserWallet(targetUid, amountUsd, {
    source: "admin_callable",
    actorUid: context.auth.uid,
    note
  });
});

/**
 * Admin-only callable to seed or upgrade Pricing/CostAndProfit with full USD rate fields.
 */
export const seedUsdPricing = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.admin !== true) {
    throw new functions.https.HttpsError("permission-denied", "Admin privileges required.");
  }

  const overrides = data?.overrides && typeof data.overrides === "object" ? data.overrides : {};
  const payload = { ...DEFAULT_USD_PRICING, ...overrides, currency: "USD" };
  const mult = Number(payload.TopUpCostFactor) * Number(payload.MarkUpFactor);

  const pairs = [
    ["applicationGoogleTokenPrice", "applicationTokenPriceToCustomer"],
    ["inputGoogleTokenPrice", "inputTokenPriceToCustomer"],
    ["cachedInputGoogleTokenPrice", "cachedInputTokenPriceToCustomer"],
    ["outputGoogleTokenPrice", "outputTokenPriceToCustomer"],
    ["thinkingOutputGoogleTokenPrice", "thinkingOutputTokenPriceToCustomer"],
    ["flashLiteInputGoogleTokenPrice", "flashLiteInputTokenPriceToCustomer"],
    ["flashLiteOutputGoogleTokenPrice", "flashLiteOutputTokenPriceToCustomer"],
    ["imageOutputGoogleTokenPrice", "imageOutputTokenPriceToCustomer"],
    ["imageFixedGooglePrice", "imageFixedPriceToCustomer"],
    ["audioInputGoogleTokenPrice", "audioInputTokenPriceToCustomer"],
    ["ttsCharGooglePrice", "ttsCharPriceToCustomer"],
    ["searchGroundingGooglePrice", "searchGroundingPriceToCustomer"]
  ];

  for (const [baseKey, custKey] of pairs) {
    payload[custKey] = Number((Number(payload[baseKey] || 0) * mult).toFixed(10));
  }

  await db.collection("Pricing").doc("CostAndProfit").set(payload, { merge: true });
  const fresh = await getPricing(true);
  return { success: true, pricing: fresh };
});

const VALID_CEFR_BANDS = new Set(["A0", "A1", "A2", "B1", "B2", "C1", "C2"]);

/**
 * Persists a user's optional learner/teacher profile and calibrated CEFR placement server-side.
 * Enforces allowlisted fields and validates any first-time non-self referrer attribution.
 */
export const savePlacementProfile = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError("unauthenticated", "Sign-in is required.");
  }

  const uid = context.auth.uid;
  const userRef = db.collection("users").doc(uid);
  const snap = await userRef.get();
  const existing = snap.exists ? snap.data() || {} : {};
  const patch = {};

  if (typeof data?.country === "string") {
    patch.country = data.country.trim().slice(0, 80) || null;
  }
  if (typeof data?.nativeLanguage === "string") {
    patch.nativeLanguage = data.nativeLanguage.trim().slice(0, 64) || null;
  }
  if (["material_creator", "student", "both", "teacher"].includes(data?.role)) {
    patch.role = data.role;
  }
  if (["adult", "young_learner", "teacher", "tutor"].includes(data?.learnerGroup)) {
    patch.learnerGroup = data.learnerGroup;
  }
  if (typeof data?.usesGoogleClassroom === "boolean") {
    patch.usesGoogleClassroom = data.usesGoogleClassroom;
  }
  if (typeof data?.marketingConsent === "boolean") {
    patch.marketingConsent = data.marketingConsent;
    patch.marketingConsentAt = data.marketingConsent ? FieldValue.serverTimestamp() : null;
  }

  if (data?.cefrProfile && typeof data.cefrProfile === "object") {
    const cleanBand = (v, fallback = "A1") => {
      const s = String(v || "").trim().toUpperCase();
      return VALID_CEFR_BANDS.has(s) ? s : fallback;
    };
    const overall = cleanBand(data.cefrProfile.overall, "A1");
    patch.cefrProfile = {
      overall,
      vocab: cleanBand(data.cefrProfile.vocab, overall),
      grammar: cleanBand(data.cefrProfile.grammar, overall),
      readingListening: cleanBand(data.cefrProfile.readingListening, overall),
      assessedAtMs: Date.now()
    };
  }

  const rawRef = typeof data?.referredBy === "string" ? data.referredBy.trim() : "";
  if (!existing.referredBy && /^[A-Za-z0-9_-]{3,80}$/.test(rawRef) && rawRef !== uid) {
    const refSnap = await db.collection("users").doc(rawRef).get();
    if (refSnap.exists) {
      const refData = refSnap.data() || {};
      const sameEmailHash = Boolean(existing.emailHash && refData.emailHash && existing.emailHash === refData.emailHash);
      if (!sameEmailHash) {
        patch.referredBy = rawRef;
      }
    }
  }

  if (Object.keys(patch).length === 0) {
    return { ok: true, updated: false };
  }

  patch.updatedAt = FieldValue.serverTimestamp();
  await userRef.set(patch, { merge: true });
  return { ok: true, updated: true, cefrProfile: patch.cefrProfile || existing.cefrProfile || null };
});
