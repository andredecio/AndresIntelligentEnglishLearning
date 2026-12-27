// functions/billing/stripePayments.js
// Phase 3 Stripe Payment Infrastructure:
// - createTopUpCheckoutSession (v1 onCall): Multi-currency Stripe Checkout (min $10 USD equiv, optional save card)
// - createCardSetupSession (v1 onCall): SCA/3DS SetupIntent Checkout to save/update card for Auto-Top-Up
// - stripeWebhook (v1 onRequest): Strict signature check, IDEMPOTENT & SETTLED-FUNDS-ONLY crediting + Option A Welcome Bonus
// - handleTopUpAction (v1 onRequest): Signed 1-click Approve / Skip / Pause links from pre-charge emails
// - processScheduledTopUps (v2 onSchedule): Daily 48h advance notice + monthly threshold auto-top-up executor
// - maybeTriggerThresholdAutoTopUp: Post-reconcileUsage Mode 2 threshold checker

import crypto from "crypto";
import Stripe from "stripe";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { regionalFunctions, REGION } from "../config.js";
import { getPricing, roundUsd } from "../helpers/billingService.js";
import { evaluateTopUpTier } from "./topUpTiers.js";
import { SUPPORTED_CURRENCIES, FALLBACK_USD_RATES } from "./exchangeRates.js";
import {
  sendTopUpReceiptEmail,
  sendPreChargeNoticeEmail,
  sendPaymentFailedEmail
} from "./emailNotifier.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();
const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW"]);
const DEFAULT_PUBLIC_ORIGIN =
  process.env.GCLOUD_PROJECT === "ai-learning-staging-edu"
    ? "https://ai-learning-staging-edu.web.app"
    : "https://ailearningeducation.com";

let stripeClient = null;
let stripeClientKey = "";

function getStripeClient() {
  const key = process.env.STRIPE_SECRET_KEY || "";
  if (!key) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "Stripe is not configured yet. Add STRIPE_SECRET_KEY in Firebase Functions environment/secrets to activate checkout."
    );
  }
  if (!stripeClient || stripeClientKey !== key) {
    stripeClient = new Stripe(key, { apiVersion: "2024-12-18.acacia" });
    stripeClientKey = key;
  }
  return stripeClient;
}

function getActionSigningSecret() {
  return process.env.STRIPE_WEBHOOK_SECRET || process.env.STRIPE_SECRET_KEY || "ai-learning-action-fallback";
}

export function signActionToken(noticeId, action, expMs) {
  const payload = `${noticeId}.${action}.${expMs}`;
  const sig = crypto.createHmac("sha256", getActionSigningSecret()).update(payload).digest("base64url");
  return Buffer.from(`${payload}.${sig}`).toString("base64url");
}

export function verifyActionToken(tokenStr) {
  try {
    const decoded = Buffer.from(String(tokenStr || ""), "base64url").toString("utf8");
    const parts = decoded.split(".");
    if (parts.length !== 4) return null;
    const [noticeId, action, expStr, sig] = parts;
    const expMs = Number(expStr);
    if (!noticeId || !["approve", "skip", "pause"].includes(action) || !Number.isFinite(expMs) || Date.now() > expMs) {
      return null;
    }
    const expected = crypto
      .createHmac("sha256", getActionSigningSecret())
      .update(`${noticeId}.${action}.${expMs}`)
      .digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return { noticeId, action };
  } catch (_) {
    return null;
  }
}

export function sanitizeOrigin(rawOrigin) {
  try {
    const u = new URL(String(rawOrigin || ""));
    const host = u.hostname.toLowerCase();
    const allowed =
      host === "ailearningeducation.com" ||
      host === "www.ailearningeducation.com" ||
      host === "ai-learning-staging-edu.web.app" ||
      host === "ai-learning-staging-edu.firebaseapp.com" ||
      (host.endsWith(".web.app") && host.startsWith("ai-learning-staging-edu--")) ||
      host === "enduring-victor-460703-a2.web.app" ||
      host === "enduring-victor-460703-a2.firebaseapp.com" ||
      (host.endsWith(".web.app") && host.startsWith("enduring-victor-460703-a2--")) ||
      host === "localhost" ||
      host === "127.0.0.1";
    if (allowed && (u.protocol === "https:" || u.protocol === "http:")) {
      return u.origin;
    }
  } catch (_) {}
  return DEFAULT_PUBLIC_ORIGIN;
}

export function sanitizeReturnPath(rawPath) {
  const s = String(rawPath || "/AdminSystem.html").trim();
  if (s.startsWith("/") && !s.startsWith("//") && !s.includes("://")) {
    return s.split("?")[0];
  }
  return "/AdminSystem.html";
}

async function getLiveFxRates() {
  try {
    const snap = await db.collection("Pricing").doc("ExchangeRates").get();
    if (snap.exists && snap.data()?.rates) {
      return { ...FALLBACK_USD_RATES, ...snap.data().rates };
    }
  } catch (_) {}
  return { ...FALLBACK_USD_RATES };
}

export function usdToStripeMinorUnits(amountUsd, currencyCode, rates) {
  const code = String(currencyCode || "USD").toUpperCase();
  const rate = Number(rates[code] ?? 1);
  const localAmount = Number(amountUsd) * rate;
  if (ZERO_DECIMAL_CURRENCIES.has(code)) {
    const units = Math.max(100, Math.round(localAmount));
    return { unitAmount: units, displayLocal: units, currencyLower: code.toLowerCase() };
  }
  const units = Math.max(50, Math.round(localAmount * 100));
  return { unitAmount: units, displayLocal: Number((units / 100).toFixed(2)), currencyLower: code.toLowerCase() };
}

async function getOrCreateStripeCustomer(stripe, uid, email, displayName) {
  const userRef = db.collection("users").doc(uid);
  const snap = await userRef.get();
  const existingId = snap.exists ? snap.data()?.stripeCustomerId : null;
  if (existingId) {
    return { customerId: existingId, userData: snap.data() || {} };
  }
  const customer = await stripe.customers.create({
    email: email || undefined,
    name: displayName || undefined,
    metadata: { firebaseUid: uid }
  });
  await userRef.set(
    {
      stripeCustomerId: customer.id,
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );
  return { customerId: customer.id, userData: snap.exists ? snap.data() || {} : {} };
}

async function savePaymentMethodSummary(stripe, uid, paymentMethodId) {
  if (!uid || !paymentMethodId) return null;
  try {
    const pm = await stripe.paymentMethods.retrieve(paymentMethodId);
    if (!pm || !pm.card) return null;
    const summary = {
      paymentMethodId: pm.id,
      brand: pm.card.brand || "card",
      last4: pm.card.last4 || "••••",
      expMonth: pm.card.exp_month || null,
      expYear: pm.card.exp_year || null,
      fingerprint: pm.card.fingerprint || null,
      updatedAtMs: Date.now()
    };
    await db.collection("users").doc(uid).set(
      {
        defaultPaymentMethodId: pm.id,
        savedCardSummary: {
          brand: summary.brand,
          last4: summary.last4,
          expMonth: summary.expMonth,
          expYear: summary.expYear
        },
        cardFingerprint: summary.fingerprint,
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );
    return summary;
  } catch (err) {
    console.warn("[stripePayments] Could not retrieve payment method:", err.message);
    return null;
  }
}

/**
 * Atomically & idempotently credits a user's canonical USD wallet ONLY after Stripe confirms
 * settled payment. Evaluates Option A 1-time Welcome Bonus (+25% on 1st top-up >= $10 USD)
 * guarded by card fingerprint, canonical email hash, disposable-email block, and daily cap.
 */
async function creditSettledStripeTopUp({
  idempotencyKey,
  uid,
  creditUsd,
  stripeEventId,
  stripePaymentIntentId = null,
  stripeSessionId = null,
  chargeCurrency = "USD",
  chargeAmountLocal = null,
  cardFingerprint = null,
  isAutoTopUp = false
}) {
  const safeCreditUsd = roundUsd(Number(creditUsd || 0), 4);
  if (!uid || !idempotencyKey || safeCreditUsd <= 0) {
    return { credited: false, reason: "invalid_args" };
  }

  const eventRef = db.collection("stripeEvents").doc(idempotencyKey);
  const userRef = db.collection("users").doc(uid);
  const trialCtrlRef = db.collection("Pricing").doc("TrialControls");
  const todayKey = new Date().toISOString().slice(0, 10);
  const dailyBudgetRef = db.collection("trialClaims").doc(`daily_${todayKey}`);

  const result = await db.runTransaction(async (tx) => {
    const evSnap = await tx.get(eventRef);
    if (evSnap.exists) {
      return { alreadyProcessed: true };
    }

    const [userSnap, trialSnap, dailySnap] = await Promise.all([
      tx.get(userRef),
      tx.get(trialCtrlRef),
      tx.get(dailyBudgetRef)
    ]);

    const u = userSnap.exists ? userSnap.data() || {} : {};
    const prevBal = roundUsd(Number(u.currentBalance ?? 0), 6);
    const trialCtrl = trialSnap.exists ? trialSnap.data() || {} : {};

    // Multi-tiered top-up & bonus evaluation:
    // - $1.00 = Library Clone Pass (cloneOnly, 0% bonus, unlocksFullStudio: false)
    // - $3.00–$4.99 = Try-It Full Studio (0% bonus, unlocksFullStudio: true)
    // - $5.00–$9.99 = Starter (+5% volume bonus)
    // - $10.00–$24.99 = Popular (+$3 one-off Welcome OR Give-$3/Get-$3 on 1st top-up; +15% volume bonus thereafter)
    // - $25.00+ = Power Studio (+25% volume bonus)
    // Strictly mutually exclusive with Give-3/Get-3 referral promo on $10–$24.99 (never double-stack!)
    const hasPendingReferralPromo = Boolean(u.referredBy && !u.give3Get3Granted);
    let bonusUsd = 0;
    let welcomeBonusGrantedNow = false;
    const fp = cardFingerprint || u.cardFingerprint || null;
    const emailHash = u.emailHash || null;
    const canCheckWelcome =
      !hasPendingReferralPromo &&
      trialCtrl.freeTrialEnabled !== false &&
      !u.welcomeBonusGranted &&
      !u.isDisposableEmail &&
      safeCreditUsd >= 10;

    let fpClaimRef = null;
    let emailClaimRef = null;
    let isFirstWelcomeEligible = false;
    const dailyUsed = Number(dailySnap.exists ? dailySnap.data()?.usedUsd ?? 0 : 0);
    const dailyBudgetCap = Number(trialCtrl.dailyTrialBudgetUsd ?? 25);

    if (canCheckWelcome) {
      const claimReads = [];
      if (fp) {
        fpClaimRef = db.collection("trialClaims").doc(`card_${fp}`);
        claimReads.push(tx.get(fpClaimRef));
      }
      if (emailHash) {
        emailClaimRef = db.collection("trialClaims").doc(`email_${emailHash}`);
        claimReads.push(tx.get(emailClaimRef));
      }
      const claimSnaps = await Promise.all(claimReads);
      const alreadyClaimedElsewhere = claimSnaps.some((s) => s.exists);
      const welcomeFlatUsd = Number(trialCtrl.welcomeBonusFlatUsd ?? 3.0);
      if (!alreadyClaimedElsewhere && dailyUsed + welcomeFlatUsd <= dailyBudgetCap) {
        isFirstWelcomeEligible = true;
      }
    }

    const tierEval = evaluateTopUpTier(safeCreditUsd, {
      isFirstWelcomeEligible,
      hasPendingReferralPromo,
      firstTopUpWelcomeFlatUsd: Number(trialCtrl.welcomeBonusFlatUsd ?? 3.0)
    });

    if (tierEval.valid) {
      bonusUsd = tierEval.totalBonusUsd;
      if (tierEval.welcomeBonusUsd > 0) {
        welcomeBonusGrantedNow = true;
        if (fpClaimRef) {
          tx.set(fpClaimRef, { uid, bonusUsd: tierEval.welcomeBonusUsd, createdAt: FieldValue.serverTimestamp() });
        }
        if (emailClaimRef) {
          tx.set(emailClaimRef, { uid, bonusUsd: tierEval.welcomeBonusUsd, createdAt: FieldValue.serverTimestamp() });
        }
        tx.set(
          dailyBudgetRef,
          {
            date: todayKey,
            usedUsd: roundUsd(dailyUsed + tierEval.welcomeBonusUsd, 2),
            updatedAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        );
      }
    }

    const totalAddedUsd = roundUsd(safeCreditUsd + bonusUsd, 4);
    const finalBalanceUsd = roundUsd(prevBal + totalAddedUsd, 6);
    const unlocksFullStudioNow = safeCreditUsd >= 3;
    const isClonePassTopUp = safeCreditUsd < 3;

    const userPatch = {
      currentBalance: finalBalanceUsd,
      currency: "USD",
      lastTopUpTierId: tierEval.valid ? tierEval.tierId : "custom",
      totalTopUpCount: FieldValue.increment(1),
      qualifiedReferral: !u.isDisposableEmail,
      lastTopUpAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    };
    if (unlocksFullStudioNow) {
      // Preserve any leftover $1 Clone Pass bucket separately under its original $1 terms;
      // the new $3+ top-up (and its tier bonus) goes strictly into Full Studio credit.
      userPatch.fullStudioUnlocked = true;
      userPatch.clonePassActive = Number(u.clonePassRemainingUsd || 0) > 0.01;
    } else if (isClonePassTopUp) {
      userPatch.clonePassRemainingUsd = roundUsd(Number(u.clonePassRemainingUsd || 0) + safeCreditUsd, 4);
      userPatch.clonePassActive = true;
      if (!u.fullStudioUnlocked) {
        userPatch.fullStudioUnlocked = false;
      }
    }
    if (welcomeBonusGrantedNow) {
      userPatch.welcomeBonusGranted = true;
    }
    if (bonusUsd > 0) {
      userPatch.promoCreditBalanceUsd = FieldValue.increment(bonusUsd);
    }
    if (isAutoTopUp) {
      const monthKey = new Date().toISOString().slice(0, 7);
      const prevMonth = u.autoTopUpMonthKey || "";
      const prevCount = prevMonth === monthKey ? Number(u.autoTopUpMonthCount || 0) : 0;
      userPatch.autoTopUpMonthKey = monthKey;
      userPatch.autoTopUpMonthCount = prevCount + 1;
    }
    tx.set(userRef, userPatch, { merge: true });

    // Primary settled Stripe top-up ledger row
    const ledgerRef = userRef.collection("billingLedger").doc();
    tx.set(ledgerRef, {
      type: "stripe_topup",
      status: "settled",
      operation: isAutoTopUp ? "Auto-Top-Up (Stripe Settled)" : "Wallet Top-Up (Stripe Settled)",
      amountUsd: safeCreditUsd,
      bonusUsd,
      chargeCurrency: String(chargeCurrency || "USD").toUpperCase(),
      chargeAmountLocal: chargeAmountLocal ?? safeCreditUsd,
      stripePaymentIntentId,
      stripeSessionId,
      previousBalanceUsd: prevBal,
      finalBalanceUsd,
      createdAt: FieldValue.serverTimestamp()
    });

    // Idempotency lock record
    tx.set(eventRef, {
      uid,
      stripeEventId,
      stripePaymentIntentId,
      stripeSessionId,
      creditUsd: safeCreditUsd,
      bonusUsd,
      finalBalanceUsd,
      createdAt: FieldValue.serverTimestamp()
    });

    return {
      alreadyProcessed: false,
      email: u.email || "",
      displayName: u.displayName || "",
      creditUsd: safeCreditUsd,
      bonusUsd,
      finalBalanceUsd
    };
  });

  if (result.alreadyProcessed) {
    console.log(`[stripeWebhook] Duplicate event ignored safely: ${idempotencyKey}`);
    return { credited: false, alreadyProcessed: true };
  }

  // Send settled receipt email (non-blocking)
  const localLabel =
    chargeAmountLocal != null && String(chargeCurrency).toUpperCase() !== "USD"
      ? `${chargeAmountLocal} ${String(chargeCurrency).toUpperCase()}`
      : "";
  await sendTopUpReceiptEmail({
    to: result.email,
    displayName: result.displayName,
    amountUsd: result.creditUsd,
    bonusUsd: result.bonusUsd,
    localLabel,
    newBalanceUsd: result.finalBalanceUsd,
    isAutoTopUp
  });

  // Non-blocking referral tracking:
  // 1) ANY settled top-up (even $1) counts toward inviter's 5-paid-referral Master Content Creator milestone
  // 2) First settled >= $10 top-up triggers Give-$3/Get-$3 promo credit
  import("./referralFunctions.js")
    .then(async (m) => {
      await m.syncInviterMasterCreatorProgress?.(uid, safeCreditUsd);
      await m.grantGive3Get3OnFirstTopUp?.(uid, safeCreditUsd);
    })
    .catch(() => {});

  return { credited: true, ...result };
}

/**
 * 1. Create a Stripe Checkout Session for a manual one-off wallet top-up (min $10 USD equiv).
 */
export const createTopUpCheckoutSession = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Please sign in before topping up.");
  }

  const stripe = getStripeClient();
  const uid = context.auth.uid;
  const email = context.auth.token.email || "";
  const displayName = context.auth.token.name || "";

  const reqCurrency = String(data?.displayCurrency || "USD").trim().toUpperCase();
  const displayCurrency = SUPPORTED_CURRENCIES.includes(reqCurrency) ? reqCurrency : "USD";
  const saveCard = Boolean(data?.saveCardForAutoTopUp);
  const origin = sanitizeOrigin(data?.origin);
  const returnPath = sanitizeReturnPath(data?.returnPath);

  const [rates, { customerId }] = await Promise.all([
    getLiveFxRates(),
    getOrCreateStripeCustomer(stripe, uid, email, displayName)
  ]);

  // Option B (Wholesome Rounded Local Currency -> Exact Honest USD Credit):
  // If client sends a clean local amount (e.g. 40 THB), charge exact 40 THB on Stripe
  // and credit the exact converted USD equivalent (~$1.14) into the user's wallet.
  const reqLocal = Number(data?.chargeAmountLocal ?? 0);
  const fxRate = Number(rates[displayCurrency] ?? 1);
  let amountUsd = roundUsd(Number(data?.amountUsd ?? 0), 2);
  let unitAmount;
  let displayLocal;
  let currencyLower;

  if (displayCurrency !== "USD" && Number.isFinite(reqLocal) && reqLocal > 0 && fxRate > 0) {
    amountUsd = roundUsd(reqLocal / fxRate, 2);
    if (ZERO_DECIMAL_CURRENCIES.has(displayCurrency)) {
      unitAmount = Math.max(100, Math.round(reqLocal));
      displayLocal = unitAmount;
    } else {
      unitAmount = Math.max(50, Math.round(reqLocal * 100));
      displayLocal = Number((unitAmount / 100).toFixed(2));
    }
    currencyLower = displayCurrency.toLowerCase();
  } else {
    const conv = usdToStripeMinorUnits(amountUsd, displayCurrency, rates);
    unitAmount = conv.unitAmount;
    displayLocal = conv.displayLocal;
    currencyLower = conv.currencyLower;
  }

  const tierCheck = evaluateTopUpTier(amountUsd);
  if (!tierCheck.valid) {
    throw new functions.https.HttpsError("invalid-argument", tierCheck.error);
  }

  const sessionParams = {
    mode: "payment",
    customer: customerId,
    locale: "auto",
    managed_payments: { enabled: false },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: currencyLower,
          unit_amount: unitAmount,
          tax_behavior: "inclusive",
          product_data: {
            name: tierCheck.productName,
            description: tierCheck.productDescription,
            tax_code: "txcd_10103001"
          }
        }
      }
    ],
    metadata: {
      kind: "wallet_topup",
      uid,
      tierId: tierCheck.tierId,
      unlocksFullStudio: tierCheck.unlocksFullStudio ? "true" : "false",
      creditUsd: amountUsd.toFixed(2),
      displayCurrency,
      chargeAmountLocal: String(displayLocal),
      saveCard: saveCard ? "true" : "false"
    },
    payment_intent_data: {
      ...(saveCard ? { setup_future_usage: "off_session" } : {}),
      metadata: {
        kind: "wallet_topup",
        uid,
        tierId: tierCheck.tierId,
        unlocksFullStudio: tierCheck.unlocksFullStudio ? "true" : "false",
        creditUsd: amountUsd.toFixed(2),
        displayCurrency,
        chargeAmountLocal: String(displayLocal)
      }
    },
    success_url: `${origin}${returnPath}?wallet=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}${returnPath}?wallet=cancelled`
  };

  try {
    const session = await stripe.checkout.sessions.create(sessionParams);
    return {
      checkoutUrl: session.url,
      sessionId: session.id,
      creditUsd: amountUsd,
      displayCurrency,
      chargeAmountLocal: displayLocal
    };
  } catch (err) {
    console.error("[createTopUpCheckoutSession] Stripe error:", err);
    throw new functions.https.HttpsError("failed-precondition", err?.message || "Could not create Stripe Checkout session.");
  }
});

/**
 * 1B. Instant cryptographically verified return-sync for Stripe Checkout (?wallet=success&session_id=...).
 * Calls Stripe's API directly to verify payment_status === "paid" and uid ownership, then runs the exact
 * same idempotent creditSettledStripeTopUp() as stripeWebhook (zero double-credit risk, zero webhook lag!).
 */
export const confirmTopUpCheckoutSession = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Sign-in required.");
  }
  const sessionId = String(data?.sessionId || "").trim();
  if (!sessionId || !sessionId.startsWith("cs_")) {
    throw new functions.https.HttpsError("invalid-argument", "Valid Stripe Checkout session ID required.");
  }
  const stripe = getStripeClient();
  const uid = context.auth.uid;

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["payment_intent.payment_method"]
    });
    if (!session || session.mode !== "payment") {
      return { credited: false, reason: "not_payment_session" };
    }
    const meta = session.metadata || {};
    if (String(meta.uid || "").trim() !== uid) {
      throw new functions.https.HttpsError("permission-denied", "Checkout session does not belong to this account.");
    }
    if (session.payment_status !== "paid") {
      return { credited: false, reason: "not_paid_yet", paymentStatus: session.payment_status };
    }

    const piObj = typeof session.payment_intent === "object" ? session.payment_intent : null;
    const piId = piObj?.id || (typeof session.payment_intent === "string" ? session.payment_intent : null);
    const creditUsd = Number(meta.creditUsd || 0);
    if (!(creditUsd > 0)) {
      return { credited: false, reason: "missing_credit_usd" };
    }

    let cardFingerprint = null;
    const pmId = typeof piObj?.payment_method === "object" ? piObj.payment_method?.id : piObj?.payment_method;
    if (piObj?.payment_method && typeof piObj.payment_method === "object" && piObj.payment_method.card?.fingerprint) {
      cardFingerprint = piObj.payment_method.card.fingerprint;
    }
    if (meta.saveCard === "true" && pmId) {
      const saved = await savePaymentMethodSummary(stripe, uid, pmId);
      if (saved?.fingerprint) cardFingerprint = saved.fingerprint;
    }

    const idempotencyKey = piId ? `pi_${piId}` : `cs_${session.id}`;
    const outcome = await creditSettledStripeTopUp({
      idempotencyKey,
      uid,
      creditUsd,
      stripeEventId: `return_sync_${session.id}`,
      stripePaymentIntentId: piId,
      stripeSessionId: session.id,
      chargeCurrency: meta.displayCurrency || "USD",
      chargeAmountLocal: meta.chargeAmountLocal ? Number(meta.chargeAmountLocal) : null,
      cardFingerprint,
      isAutoTopUp: false
    });
    return { confirmed: true, ...outcome };
  } catch (err) {
    if (err instanceof functions.https.HttpsError) throw err;
    console.error("[confirmTopUpCheckoutSession] Error:", err);
    throw new functions.https.HttpsError("failed-precondition", err?.message || "Could not verify checkout session.");
  }
});

/**
 * 2. Create a Stripe Setup Checkout Session (SCA/3DS mandate) to save or update a card
 * for Threshold / Monthly Auto-Top-Up without charging anything yet.
 */
export const createCardSetupSession = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Please sign in to save a payment card.");
  }

  const stripe = getStripeClient();
  const uid = context.auth.uid;
  const email = context.auth.token.email || "";
  const displayName = context.auth.token.name || "";
  const reqCurrency = String(data?.displayCurrency || "USD").trim().toUpperCase();
  const displayCurrency = SUPPORTED_CURRENCIES.includes(reqCurrency) ? reqCurrency : "USD";
  const origin = sanitizeOrigin(data?.origin);
  const returnPath = sanitizeReturnPath(data?.returnPath);

  const { customerId } = await getOrCreateStripeCustomer(stripe, uid, email, displayName);

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "setup",
      customer: customerId,
      currency: displayCurrency.toLowerCase(),
      locale: "auto",
      metadata: {
        kind: "card_setup",
        uid
      },
      setup_intent_data: {
        metadata: {
          kind: "card_setup",
          uid
        }
      },
      success_url: `${origin}${returnPath}?wallet=card_saved`,
      cancel_url: `${origin}${returnPath}?wallet=cancelled`
    });

    return {
      setupUrl: session.url,
      sessionId: session.id
    };
  } catch (err) {
    console.error("[createCardSetupSession] Stripe error:", err);
    throw new functions.https.HttpsError("failed-precondition", err?.message || "Could not create Stripe Card Setup session.");
  }
});

/**
 * 3. Stripe Webhook Endpoint — STRICT SIGNATURE CHECK + SETTLED-FUNDS-ONLY CREDITING.
 * Endpoint URL: https://asia-east2-enduring-victor-460703-a2.cloudfunctions.net/stripeWebhook
 */
export const stripeWebhook = regionalFunctions.https.onRequest(async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).send("Method Not Allowed");
    return;
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || "";
  const sig = req.headers["stripe-signature"];
  if (!webhookSecret || !sig) {
    res.status(400).send("Missing Stripe webhook configuration or signature.");
    return;
  }

  let stripe;
  let event;
  try {
    stripe = getStripeClient();
    event = stripe.webhooks.constructEvent(req.rawBody, sig, webhookSecret);
  } catch (err) {
    console.error("[stripeWebhook] Signature verification failed:", err.message);
    res.status(400).send(`Webhook Signature Error: ${err.message}`);
    return;
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;
        const meta = session.metadata || {};
        const uid = meta.uid;

        if (session.mode === "setup") {
          if (session.setup_intent && uid) {
            const si = await stripe.setupIntents.retrieve(session.setup_intent);
            if (si?.payment_method) {
              await savePaymentMethodSummary(stripe, uid, si.payment_method);
            }
          }
          break;
        }

        // SETTLED-FUNDS-ONLY: Never credit if payment_status !== "paid"!
        if (session.mode === "payment" && session.payment_status === "paid" && uid) {
          let cardFingerprint = null;
          if (session.payment_intent) {
            const pi = await stripe.paymentIntents.retrieve(session.payment_intent, { expand: ["payment_method"] });
            const pm = pi?.payment_method;
            if (pm && typeof pm === "object" && pm.card) {
              cardFingerprint = pm.card.fingerprint || null;
              if (meta.saveCard === "true") {
                await savePaymentMethodSummary(stripe, uid, pm.id);
              }
            }
          }

          const creditUsd = Number(meta.creditUsd || 0);
          const idempKey = session.payment_intent ? `pi_${session.payment_intent}` : `cs_${session.id}`;
          await creditSettledStripeTopUp({
            idempotencyKey: idempKey,
            uid,
            creditUsd,
            stripeEventId: event.id,
            stripePaymentIntentId: session.payment_intent || null,
            stripeSessionId: session.id,
            chargeCurrency: meta.displayCurrency || String(session.currency || "usd").toUpperCase(),
            chargeAmountLocal: meta.chargeAmountLocal ? Number(meta.chargeAmountLocal) : null,
            cardFingerprint,
            isAutoTopUp: false
          });
        }
        break;
      }

      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        const meta = session.metadata || {};
        const uid = meta.uid;
        if (uid) {
          const creditUsd = Number(meta.creditUsd || 0);
          const idempKey = session.payment_intent ? `pi_${session.payment_intent}` : `cs_${session.id}`;
          await creditSettledStripeTopUp({
            idempotencyKey: idempKey,
            uid,
            creditUsd,
            stripeEventId: event.id,
            stripePaymentIntentId: session.payment_intent || null,
            stripeSessionId: session.id,
            chargeCurrency: meta.displayCurrency || String(session.currency || "usd").toUpperCase(),
            chargeAmountLocal: meta.chargeAmountLocal ? Number(meta.chargeAmountLocal) : null,
            isAutoTopUp: false
          });
        }
        break;
      }

      case "payment_intent.succeeded": {
        const pi = event.data.object;
        const meta = pi.metadata || {};
        // Handles off-session Auto-Top-Up charges (and safely dedupes against checkout.session.completed via pi_<id>)
        if (meta.uid && (meta.kind === "auto_topup" || meta.kind === "wallet_topup")) {
          let cardFingerprint = null;
          if (typeof pi.payment_method === "string") {
            const pm = await stripe.paymentMethods.retrieve(pi.payment_method).catch(() => null);
            cardFingerprint = pm?.card?.fingerprint || null;
          }
          await creditSettledStripeTopUp({
            idempotencyKey: `pi_${pi.id}`,
            uid: meta.uid,
            creditUsd: Number(meta.creditUsd || 0),
            stripeEventId: event.id,
            stripePaymentIntentId: pi.id,
            chargeCurrency: meta.displayCurrency || String(pi.currency || "usd").toUpperCase(),
            chargeAmountLocal: meta.chargeAmountLocal ? Number(meta.chargeAmountLocal) : null,
            cardFingerprint,
            isAutoTopUp: meta.kind === "auto_topup"
          });
        }
        break;
      }

      case "payment_intent.payment_failed":
      case "checkout.session.async_payment_failed": {
        const obj = event.data.object;
        const meta = obj.metadata || {};
        if (meta.uid) {
          const userSnap = await db.collection("users").doc(meta.uid).get();
          const u = userSnap.exists ? userSnap.data() || {} : {};
          const reason = obj.last_payment_error?.message || "Your bank declined the payment.";
          await db.collection("users").doc(meta.uid).collection("billingLedger").add({
            type: "stripe_topup_failed",
            status: "failed",
            operation: "Top-Up Payment Failed (No Credit Added)",
            amountUsd: 0,
            attemptedUsd: Number(meta.creditUsd || 0),
            reason,
            createdAt: FieldValue.serverTimestamp()
          });
          await sendPaymentFailedEmail({
            to: u.email || "",
            displayName: u.displayName || "",
            topUpAmountUsd: Number(meta.creditUsd || 0),
            reason
          });
        }
        break;
      }

      case "setup_intent.succeeded": {
        const si = event.data.object;
        const uid = si.metadata?.uid;
        if (uid && si.payment_method) {
          await savePaymentMethodSummary(stripe, uid, si.payment_method);
        }
        break;
      }

      case "account.updated": {
        const acct = event.data.object;
        const acctId = acct?.id;
        if (acctId) {
          const enabled = Boolean(acct.charges_enabled && acct.payouts_enabled);
          const snap = await db.collection("users").where("stripeConnectAccountId", "==", acctId).limit(1).get();
          if (!snap.empty) {
            await snap.docs[0].ref.set(
              {
                stripeConnectChargesEnabled: enabled,
                updatedAt: FieldValue.serverTimestamp()
              },
              { merge: true }
            );
          }
        }
        break;
      }

      default:
        break;
    }

    res.status(200).json({ received: true });
  } catch (err) {
    console.error("[stripeWebhook] Processing error:", err);
    res.status(500).send("Webhook handler error");
  }
});

/**
 * Initiates an off-session Stripe PaymentIntent for an enrolled user's saved card.
 * IMPORTANT: Never credits wallet directly — wallet is credited ONLY when Stripe
 * sends a verified `payment_intent.succeeded` webhook!
 */
async function initiateOffSessionAutoTopUp(uid, userData, topUpAmountUsd, reasonLabel) {
  if (!process.env.STRIPE_SECRET_KEY) return { initiated: false, reason: "stripe_not_configured" };
  if (!userData?.stripeCustomerId || !userData?.defaultPaymentMethodId) {
    return { initiated: false, reason: "no_saved_card" };
  }

  const monthKey = new Date().toISOString().slice(0, 7);
  const usedCount = userData.autoTopUpMonthKey === monthKey ? Number(userData.autoTopUpMonthCount || 0) : 0;
  const maxCap = Number(userData.autoTopUp?.monthlyCapCount ?? 2);
  if (usedCount >= maxCap) {
    return { initiated: false, reason: "monthly_cap_reached" };
  }

  const stripe = getStripeClient();
  const displayCurrency = SUPPORTED_CURRENCIES.includes(userData.displayCurrency) ? userData.displayCurrency : "USD";
  const rates = await getLiveFxRates();
  const { unitAmount, displayLocal, currencyLower } = usdToStripeMinorUnits(topUpAmountUsd, displayCurrency, rates);

  try {
    const pi = await stripe.paymentIntents.create({
      amount: unitAmount,
      currency: currencyLower,
      customer: userData.stripeCustomerId,
      payment_method: userData.defaultPaymentMethodId,
      off_session: true,
      confirm: true,
      description: `AI Learning Auto-Top-Up (${reasonLabel}) — $${Number(topUpAmountUsd).toFixed(2)} USD`,
      metadata: {
        kind: "auto_topup",
        uid,
        creditUsd: Number(topUpAmountUsd).toFixed(2),
        displayCurrency,
        chargeAmountLocal: String(displayLocal)
      }
    });
    return { initiated: true, paymentIntentId: pi.id, status: pi.status };
  } catch (err) {
    console.warn(`[stripePayments] Off-session auto-top-up failed for ${uid}:`, err.message);
    await sendPaymentFailedEmail({
      to: userData.email || "",
      displayName: userData.displayName || "",
      topUpAmountUsd,
      reason: err.message
    });
    return { initiated: false, reason: err.message };
  }
}

function buildActionPage(title, bodyText, isGood = true) {
  const accent = isGood ? "#34d399" : "#fb7185";
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${title} — AI Learning</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#060914;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;padding:24px;">
  <div style="max-width:480px;width:100%;background:rgba(15,23,42,0.92);border:1px solid rgba(148,163,184,0.25);border-radius:24px;padding:32px;text-align:center;">
    <div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:${accent};font-weight:700;margin-bottom:8px;">AI Learning Wallet</div>
    <h1 style="margin:0 0 12px;font-size:24px;font-weight:500;">${title}</h1>
    <p style="font-size:14px;line-height:1.6;color:#cbd5e1;margin:0 0 24px;">${bodyText}</p>
    <a href="${DEFAULT_PUBLIC_ORIGIN}/AdminSystem.html" style="display:inline-block;padding:11px 24px;border-radius:999px;background:linear-gradient(135deg,#0ea5e9,#6366f1);color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;">Return to AI Learning</a>
  </div>
</body>
</html>`;
}

/**
 * 4. Handles 1-click Approve / Skip / Pause links sent in Advance Notice emails.
 */
export const handleTopUpAction = regionalFunctions.https.onRequest(async (req, res) => {
  const token = req.query?.token;
  const parsed = verifyActionToken(token);
  if (!parsed) {
    res.status(400).send(buildActionPage("Link Expired or Invalid", "This top-up action link has expired or is invalid. You can manage your wallet preferences directly inside AI Learning.", false));
    return;
  }

  const noticeRef = db.collection("stripeEvents").doc(`notice_${parsed.noticeId}`);
  const snap = await noticeRef.get();
  if (!snap.exists) {
    res.status(404).send(buildActionPage("Notice Not Found", "This top-up notice could not be found or has already been completed.", false));
    return;
  }

  const notice = snap.data() || {};
  if (["completed", "skipped", "paused"].includes(notice.status)) {
    res.status(200).send(buildActionPage("Already Handled", `This top-up notice was already marked as "${notice.status}".`, true));
    return;
  }

  if (parsed.action === "skip") {
    await noticeRef.set({ status: "skipped", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    res.status(200).send(buildActionPage("Top-Up Skipped", "No charge will be made for this cycle. Your normal Auto-Top-Up preference stays unchanged for next month.", true));
    return;
  }

  if (parsed.action === "pause") {
    await Promise.all([
      noticeRef.set({ status: "paused", updatedAt: FieldValue.serverTimestamp() }, { merge: true }),
      db.collection("users").doc(notice.uid).set(
        { "autoTopUp.mode": "manual", updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      )
    ]);
    res.status(200).send(buildActionPage("Auto-Top-Up Paused", "Your account has been switched back to Manual One-Off Top-Ups only. No automatic charges will occur.", true));
    return;
  }

  // action === "approve"
  const userSnap = await db.collection("users").doc(notice.uid).get();
  const userData = userSnap.exists ? userSnap.data() || {} : {};
  const chargeRes = await initiateOffSessionAutoTopUp(notice.uid, userData, Number(notice.topUpAmountUsd || 15), "Email Approval");
  await noticeRef.set(
    {
      status: chargeRes.initiated ? "completed" : "failed",
      chargeResult: chargeRes,
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  if (chargeRes.initiated) {
    res.status(200).send(
      buildActionPage(
        "Top-Up Payment Initiated",
        `Your $${Number(notice.topUpAmountUsd || 15).toFixed(2)} USD top-up is processing with Stripe. Credit will appear in your wallet as soon as payment settles (usually a few seconds).`,
        true
      )
    );
  } else {
    res.status(200).send(
      buildActionPage(
        "Action Needed in Wallet",
        "We could not charge your saved card automatically. Please open AI Learning and click + Top Up to complete it manually.",
        false
      )
    );
  }
});

/**
 * Helper called asynchronously after reconcileUsage for Mode 2 (Threshold Auto-Top-Up).
 */
export async function maybeTriggerThresholdAutoTopUp(uid, finalBalanceUsd) {
  if (!uid || !process.env.STRIPE_SECRET_KEY) return;
  try {
    const userRef = db.collection("users").doc(uid);
    const snap = await userRef.get();
    if (!snap.exists) return;
    const u = snap.data() || {};
    const cfg = u.autoTopUp || {};
    if (cfg.mode !== "threshold") return;

    const thresholdUsd = Number(cfg.thresholdUsd ?? 5);
    const topUpAmountUsd = Math.max(10, Number(cfg.topUpAmountUsd ?? 15));
    if (Number(finalBalanceUsd) >= thresholdUsd) return;

    // Cooldown: prevent firing more than once per 24h for the same user
    const lastFiredMs = u.lastAutoTopUpAttemptMs || 0;
    if (Date.now() - lastFiredMs < 24 * 60 * 60 * 1000) return;
    await userRef.set({ lastAutoTopUpAttemptMs: Date.now() }, { merge: true });

    if (cfg.requireApprovalBeforeCharge) {
      const noticeId = `${uid}_${Date.now()}`;
      const expMs = Date.now() + 72 * 60 * 60 * 1000;
      const baseActionUrl = `${DEFAULT_PUBLIC_ORIGIN}/api/wallet-action`;
      await db.collection("stripeEvents").doc(`notice_${noticeId}`).set({
        uid,
        mode: "threshold",
        topUpAmountUsd,
        status: "pending_approval",
        createdAt: FieldValue.serverTimestamp()
      });
      await sendPreChargeNoticeEmail({
        to: u.email || "",
        displayName: u.displayName || "",
        currentBalanceUsd: finalBalanceUsd,
        thresholdUsd,
        topUpAmountUsd,
        cardSummary: u.savedCardSummary,
        scheduledDateStr: "upon your approval",
        requiresApproval: true,
        approveUrl: `${baseActionUrl}?token=${signActionToken(noticeId, "approve", expMs)}`,
        skipUrl: `${baseActionUrl}?token=${signActionToken(noticeId, "skip", expMs)}`,
        pauseUrl: `${baseActionUrl}?token=${signActionToken(noticeId, "pause", expMs)}`
      });
    } else {
      await initiateOffSessionAutoTopUp(uid, u, topUpAmountUsd, "Threshold Auto-Top-Up");
    }
  } catch (err) {
    console.warn("[stripePayments] Threshold auto-top-up check note:", err.message);
  }
}

/**
 * 5. Daily Scheduler (06:00 UTC, asia-east2) for Mode 3 (Monthly Threshold Check Auto-Top-Up):
 * - Sends 48h advance notice emails with 1-click Skip / Pause / Approve links.
 * - Executes scheduled charges 48h later (unless skipped/paused or waiting for manual approval).
 */
export const processScheduledTopUps = onSchedule(
  {
    schedule: "0 6 * * *",
    timeZone: "Etc/UTC",
    region: REGION,
    memory: "512MiB",
    timeoutSeconds: 180
  },
  async () => {
    const now = new Date();
    const inTwoDays = new Date(now.getTime() + 48 * 60 * 60 * 1000);
    const targetDay = inTwoDays.getUTCDate();
    const monthKey = inTwoDays.toISOString().slice(0, 7);
    const scheduledDateStr = inTwoDays.toISOString().slice(0, 10);
    const baseActionUrl = `${DEFAULT_PUBLIC_ORIGIN}/api/wallet-action`;

    // Part A: Create 48h advance notices for users whose monthly check day is in 2 days
    const usersSnap = await db.collection("users").where("autoTopUp.mode", "==", "monthly_threshold").get();
    for (const docSnap of usersSnap.docs) {
      const uid = docSnap.id;
      const u = docSnap.data() || {};
      const cfg = u.autoTopUp || {};
      if (Number(cfg.dayOfMonth ?? 1) !== targetDay) continue;

      const bal = Number(u.currentBalance ?? 0);
      const thr = Number(cfg.thresholdUsd ?? 5);
      if (bal >= thr) continue; // Above threshold -> $0 charged!

      const noticeId = `monthly_${uid}_${monthKey}`;
      const noticeRef = db.collection("stripeEvents").doc(`notice_${noticeId}`);
      const existing = await noticeRef.get();
      if (existing.exists) continue;

      const topUpAmountUsd = Math.max(10, Number(cfg.topUpAmountUsd ?? 15));
      const requiresApproval = Boolean(cfg.requireApprovalBeforeCharge ?? true);
      const expMs = Date.now() + 72 * 60 * 60 * 1000;

      await noticeRef.set({
        uid,
        mode: "monthly_threshold",
        topUpAmountUsd,
        status: requiresApproval ? "pending_approval" : "scheduled",
        scheduledChargeAt: Timestamp.fromDate(inTwoDays),
        createdAt: FieldValue.serverTimestamp()
      });

      await sendPreChargeNoticeEmail({
        to: u.email || "",
        displayName: u.displayName || "",
        currentBalanceUsd: bal,
        thresholdUsd: thr,
        topUpAmountUsd,
        cardSummary: u.savedCardSummary,
        scheduledDateStr,
        requiresApproval,
        approveUrl: requiresApproval ? `${baseActionUrl}?token=${signActionToken(noticeId, "approve", expMs)}` : null,
        skipUrl: `${baseActionUrl}?token=${signActionToken(noticeId, "skip", expMs)}`,
        pauseUrl: `${baseActionUrl}?token=${signActionToken(noticeId, "pause", expMs)}`
      });
    }

    // Part B: Execute due scheduled charges that were NOT skipped/paused
    if (!process.env.STRIPE_SECRET_KEY) return;
    const dueSnap = await db
      .collection("stripeEvents")
      .where("status", "==", "scheduled")
      .where("scheduledChargeAt", "<=", Timestamp.now())
      .limit(50)
      .get();

    for (const nDoc of dueSnap.docs) {
      const n = nDoc.data() || {};
      const uSnap = await db.collection("users").doc(n.uid).get();
      if (!uSnap.exists) continue;
      const u = uSnap.data() || {};
      if (Number(u.currentBalance ?? 0) >= Number(u.autoTopUp?.thresholdUsd ?? 5)) {
        await nDoc.ref.set({ status: "skipped_above_threshold", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        continue;
      }
      const resCharge = await initiateOffSessionAutoTopUp(n.uid, u, Number(n.topUpAmountUsd || 15), "Monthly Auto-Top-Up");
      await nDoc.ref.set(
        {
          status: resCharge.initiated ? "completed" : "failed",
          chargeResult: resCharge,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
    }
  }
);
