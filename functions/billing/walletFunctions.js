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
const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "tempmail.com", "temp-mail.org",
  "10minutemail.com", "yopmail.com", "sharklasers.com", "throwawaymail.com", "getnada.com",
  "trashmail.com", "dispostable.com", "maildrop.cc", "fakeinbox.com", "mintemail.com",
  "mohmal.com", "emailondeck.com", "burnermail.io", "inboxbear.com"
]);

function canonicalizeEmail(rawEmail) {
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

  const userRef = db.collection("users").doc(uid);
  const snap = await userRef.get();

  if (!snap.exists) {
    const initialDoc = {
      email,
      emailHash,
      isDisposableEmail: isDisposable,
      displayName,
      authProvider,
      currency: "USD", // Canonical internal ledger currency
      displayCurrency,
      currentBalance: 0,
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
    return {
      created: true,
      currentBalance: 0,
      currency: "USD",
      displayCurrency,
      autoTopUp: { ...DEFAULT_AUTO_TOPUP },
      lessonsCreatedCount: 0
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

  const [userSnap, fxSnap, pricing, ledgerSnap] = await Promise.all([
    userRef.get(),
    db.collection("Pricing").doc("ExchangeRates").get(),
    getPricing(),
    userRef.collection("billingLedger").orderBy("createdAt", "desc").limit(15).get()
  ]);

  const u = userSnap.exists ? userSnap.data() || {} : {};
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
    currentBalanceUsd: roundUsd(Number(u.currentBalance ?? 0), 6),
    displayCurrency: u.displayCurrency || "USD",
    autoTopUp: { ...DEFAULT_AUTO_TOPUP, ...(u.autoTopUp || {}) },
    savedCardSummary: u.savedCardSummary || null,
    minTopUpUsd: Number(pricing.minTopUpUsd ?? 10),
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
