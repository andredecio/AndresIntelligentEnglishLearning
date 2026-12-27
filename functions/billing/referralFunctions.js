// functions/billing/referralFunctions.js
// Creator Profit-Share (10% Tier 1 + 1% Tier 2 + Give-3/Get-3 + 50% High Master Creators),
// Canonical Advocate Tiers: "standard_10_1" | "high_master_50",
// 14-Day Maturation Ledger, $1 Instant Wallet Swap ($0 Fee), Atomic $25/$50 Stripe Connect / Wise Payouts,
// & Self-Referral / Anti-Exploitation Enforcement.

import Stripe from "stripe";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";
import { roundUsd } from "../helpers/billingService.js";
import { reportEcosystemOps } from "../helpers/ecosystemBridge.js";
import { canonicalizeEmail } from "./walletFunctions.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

export const MATURATION_DAYS = 14;
export const MATURATION_MS = MATURATION_DAYS * 24 * 60 * 60 * 1000;
export const MIN_WALLET_CONVERT_USD = 1.0;
export const MIN_STRIPE_PAYOUT_USD = 25.0;
export const MIN_WISE_PAYOUT_USD = 50.0;
export const GIVE_GET_CREDIT_USD = 3.0;
export const DEFAULT_MIN_HMC_INVITED_USERS = 5;

export const ADVOCATE_TIERS = new Set(["standard_10_1", "high_master_50"]);

export function normalizeAdvocateTier(raw) {
  const s = String(raw || "standard_10_1").trim().toLowerCase();
  if (s === "high_master_50" || s === "high_master") return "high_master_50";
  return "standard_10_1";
}

export function computeReferralShares({
  commissionableNetProfitUsd = 0,
  tier1AdvocateTier = "standard_10_1",
  hasTier2 = false,
  invitedQualifiedCount = null,
  minimumInvitedUsers = DEFAULT_MIN_HMC_INVITED_USERS
} = {}) {
  const net = Math.max(0, Number(commissionableNetProfitUsd) || 0);
  const canonicalTier = normalizeAdvocateTier(tier1AdvocateTier);
  const meetsHmcCount =
    invitedQualifiedCount === null || invitedQualifiedCount === undefined
      ? true
      : Number(invitedQualifiedCount) >= Number(minimumInvitedUsers);
  const tier1Pct = canonicalTier === "high_master_50" && meetsHmcCount ? 0.50 : 0.10;
  const tier2Pct = hasTier2 ? 0.01 : 0;
  return {
    tier1Pct,
    tier2Pct,
    tier1Usd: roundUsd(net * tier1Pct, 6),
    tier2Usd: roundUsd(net * tier2Pct, 6)
  };
}

export function isSelfReferral({
  inviterUid,
  inviteeUid,
  inviterEmailHash,
  inviteeEmailHash,
  inviterCardFingerprint,
  inviteeCardFingerprint
} = {}) {
  if (inviterUid && inviteeUid && String(inviterUid).trim() === String(inviteeUid).trim()) {
    return true;
  }
  if (inviterEmailHash && inviteeEmailHash && String(inviterEmailHash) === String(inviteeEmailHash)) {
    return true;
  }
  if (
    inviterCardFingerprint &&
    inviteeCardFingerprint &&
    String(inviterCardFingerprint) === String(inviteeCardFingerprint)
  ) {
    return true;
  }
  return false;
}

export function canConvertEarningsToWallet(availableUsd) {
  return Number(availableUsd) >= MIN_WALLET_CONVERT_USD;
}

export function canRequestPayout({ availableUsd = 0, method = "stripe_connect" } = {}) {
  const min = method === "wise" ? MIN_WISE_PAYOUT_USD : MIN_STRIPE_PAYOUT_USD;
  return Number(availableUsd) >= min;
}

function getStripeClientOrNull() {
  const key = process.env.STRIPE_SECRET_KEY || "";
  if (!key) return null;
  return new Stripe(key, { apiVersion: "2024-12-18.acacia" });
}

async function matureDueLedgerEntries(uid, nowMs = Date.now()) {
  const userRef = db.collection("users").doc(uid);
  const ledgerCol = userRef.collection("earningsLedger");
  const snap = await ledgerCol
    .where("status", "==", "maturing")
    .where("maturesAtMs", "<=", nowMs)
    .limit(100)
    .get();

  if (snap.empty) return 0;

  let maturedSum = 0;
  await db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    const curBal = Number(userSnap.data()?.earningsBalanceUsd ?? 0);
    for (const d of snap.docs) {
      const fresh = await tx.get(d.ref);
      const data = fresh.data() || {};
      if (data.status === "maturing" && Number(data.maturesAtMs || 0) <= nowMs) {
        const amt = roundUsd(Number(data.amountUsd || 0), 6);
        maturedSum = roundUsd(maturedSum + amt, 6);
        tx.update(d.ref, { status: "matured", maturedAt: FieldValue.serverTimestamp() });
      }
    }
    if (maturedSum > 0) {
      tx.set(
        userRef,
        {
          earningsBalanceUsd: roundUsd(curBal + maturedSum, 6),
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
    }
  });
  return maturedSum;
}

/**
 * Counts unique qualified referred users who joined and completed a settled top-up
 * of ANY amount (even $1.00) for Master Content Creator (50% Tier-1) eligibility.
 * Deduplicates Stripe card fingerprints & blocks self-referrals so 1 card cannot fake 5 signups.
 */
export async function countQualifiedReferrals(referrerUid, limitCheck = 100) {
  const [referrerSnap, snap] = await Promise.all([
    db.collection("users").doc(referrerUid).get(),
    db.collection("users").where("referredBy", "==", referrerUid).limit(limitCheck).get()
  ]);
  const referrer = referrerSnap.exists ? referrerSnap.data() || {} : {};
  const seenCardFps = new Set();
  const seenEmailHashes = new Set();
  if (referrer.cardFingerprint) seenCardFps.add(String(referrer.cardFingerprint));
  if (referrer.emailHash) seenEmailHashes.add(String(referrer.emailHash));

  let count = 0;
  for (const docSnap of snap.docs) {
    if (docSnap.id === referrerUid) continue;
    const u = docSnap.data() || {};
    if (u.isDisposableEmail) continue;
    const hasSettledPurchase = Boolean(u.lastTopUpAt || u.qualifiedReferral || Number(u.totalTopUpCount || 0) > 0);
    if (!hasSettledPurchase) continue;
    if (u.emailHash && seenEmailHashes.has(String(u.emailHash))) continue;
    if (u.cardFingerprint && seenCardFps.has(String(u.cardFingerprint))) continue;
    if (u.emailHash) seenEmailHashes.add(String(u.emailHash));
    if (u.cardFingerprint) seenCardFps.add(String(u.cardFingerprint));
    count++;
  }
  return count;
}

/**
 * Automatically tracks paid referrals on ANY settled Stripe top-up (even $1.00).
 * Updates inviter's paidReferralCount and automatically promotes to Master Content Creator
 * ("high_master_50": 50% Tier-1 + 1% Tier-2 net profit share) upon reaching 5 unique paid referrals.
 */
export async function syncInviterMasterCreatorProgress(inviteeUid, settledTopUpUsd) {
  if (!inviteeUid || Number(settledTopUpUsd) < 1) return { updated: false };
  const inviteeRef = db.collection("users").doc(inviteeUid);
  const inviteeSnap = await inviteeRef.get();
  if (!inviteeSnap.exists) return { updated: false };
  const invitee = inviteeSnap.data() || {};
  if (!invitee.qualifiedReferral && !invitee.isDisposableEmail) {
    await inviteeRef.set({ qualifiedReferral: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  const inviterUid = invitee.referredBy ? String(invitee.referredBy).trim() : null;
  if (!inviterUid || inviterUid === inviteeUid) return { updated: false };

  const inviterRef = db.collection("users").doc(inviterUid);
  const inviterSnap = await inviterRef.get();
  if (!inviterSnap.exists) return { updated: false };
  const inviter = inviterSnap.data() || {};

  const paidCount = await countQualifiedReferrals(inviterUid);
  const promotedNow =
    paidCount >= DEFAULT_MIN_HMC_INVITED_USERS &&
    normalizeAdvocateTier(inviter.advocateTier) !== "high_master_50";

  const patch = {
    paidReferralCount: paidCount,
    masterCreatorQualified: paidCount >= DEFAULT_MIN_HMC_INVITED_USERS,
    updatedAt: FieldValue.serverTimestamp()
  };
  if (promotedNow) {
    patch.advocateTier = "high_master_50";
    patch.advocateTierUpdatedAt = FieldValue.serverTimestamp();
  }
  await inviterRef.set(patch, { merge: true });
  return { updated: true, inviterUid, paidReferralCount: paidCount, promotedNow };
}

/**
 * Records Tier 1 (10% standard_10_1 / 50% high_master_50) + Tier 2 (1%) profit-share
 * entries into 14-day maturing earningsLedger whenever an invitee settles net profit.
 */
export async function recordCommissionOnSettlement(inviteeUid, sourceLedgerId, commissionableNetProfitUsd) {
  const net = roundUsd(Number(commissionableNetProfitUsd || 0), 6);
  if (!inviteeUid || !sourceLedgerId || net <= 0) return { recorded: false };

  const inviteeSnap = await db.collection("users").doc(inviteeUid).get();
  if (!inviteeSnap.exists) return { recorded: false };
  const invitee = inviteeSnap.data() || {};
  const tier1Uid = invitee.referredBy ? String(invitee.referredBy).trim() : null;
  if (!tier1Uid) return { recorded: false, reason: "no_referrer" };

  const tier1Ref = db.collection("users").doc(tier1Uid);
  const tier1Snap = await tier1Ref.get();
  if (!tier1Snap.exists) return { recorded: false, reason: "referrer_not_found" };
  const tier1 = tier1Snap.data() || {};

  if (
    isSelfReferral({
      inviterUid: tier1Uid,
      inviteeUid,
      inviterEmailHash: tier1.emailHash,
      inviteeEmailHash: invitee.emailHash,
      inviterCardFingerprint: tier1.cardFingerprint,
      inviteeCardFingerprint: invitee.cardFingerprint
    })
  ) {
    return { recorded: false, reason: "self_referral_blocked" };
  }

  const tier2Uid = tier1.referredBy ? String(tier1.referredBy).trim() : null;
  let tier2Valid = false;
  if (tier2Uid && tier2Uid !== inviteeUid && tier2Uid !== tier1Uid) {
    const t2Snap = await db.collection("users").doc(tier2Uid).get();
    if (t2Snap.exists) {
      const t2 = t2Snap.data() || {};
      tier2Valid = !isSelfReferral({
        inviterUid: tier2Uid,
        inviteeUid,
        inviterEmailHash: t2.emailHash,
        inviteeEmailHash: invitee.emailHash,
        inviterCardFingerprint: t2.cardFingerprint,
        inviteeCardFingerprint: invitee.cardFingerprint
      });
    }
  }

  const shares = computeReferralShares({
    commissionableNetProfitUsd: net,
    tier1AdvocateTier: tier1.advocateTier || "standard_10_1",
    hasTier2: tier2Valid
  });

  const nowMs = Date.now();
  const maturesAtMs = nowMs + MATURATION_MS;
  const batch = db.batch();

  if (shares.tier1Usd > 0) {
    const e1Ref = tier1Ref.collection("earningsLedger").doc(`t1_${sourceLedgerId}`);
    batch.set(
      e1Ref,
      {
        tier: 1,
        ratePct: shares.tier1Pct,
        amountUsd: shares.tier1Usd,
        commissionableNetProfitUsd: net,
        sourceUid: inviteeUid,
        sourceLedgerId,
        status: "maturing",
        maturesAtMs,
        createdAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );
  }

  if (tier2Valid && shares.tier2Usd > 0) {
    const e2Ref = db.collection("users").doc(tier2Uid).collection("earningsLedger").doc(`t2_${sourceLedgerId}`);
    batch.set(
      e2Ref,
      {
        tier: 2,
        ratePct: shares.tier2Pct,
        amountUsd: shares.tier2Usd,
        commissionableNetProfitUsd: net,
        sourceUid: inviteeUid,
        sourceLedgerId,
        status: "maturing",
        maturesAtMs,
        createdAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );
  }

  await batch.commit();
  return { recorded: true, ...shares };
}

/**
 * Grants Give-3/Get-3 ($3.00 invitee + $3.00 inviter promo wallet credit) on first settled >= $10 top-up,
 * guarded by dailyTrialBudgetUsd, disposable-domain check, and self-referral protection.
 */
export async function grantGive3Get3OnFirstTopUp(inviteeUid, settledTopUpUsd) {
  if (!inviteeUid || Number(settledTopUpUsd) < 10) return { granted: false };

  const inviteeRef = db.collection("users").doc(inviteeUid);
  const trialCtrlRef = db.collection("Pricing").doc("TrialControls");
  const todayKey = new Date().toISOString().slice(0, 10);
  const dailyBudgetRef = db.collection("trialClaims").doc(`daily_${todayKey}`);

  const outcome = await db.runTransaction(async (tx) => {
    const [invSnap, trialSnap, dailySnap] = await Promise.all([
      tx.get(inviteeRef),
      tx.get(trialCtrlRef),
      tx.get(dailyBudgetRef)
    ]);
    if (!invSnap.exists) return { granted: false };
    const inv = invSnap.data() || {};
    const inviterUid = inv.referredBy ? String(inv.referredBy).trim() : null;
    if (!inviterUid || inv.give3Get3Granted) return { granted: false };

    const { isDisposable } = canonicalizeEmail(inv.email || "");
    if (inv.isDisposableEmail || isDisposable) return { granted: false, reason: "disposable_email" };

    const inviterRef = db.collection("users").doc(inviterUid);
    const inviterSnap = await tx.get(inviterRef);
    if (!inviterSnap.exists) return { granted: false };
    const inviter = inviterSnap.data() || {};

    if (
      isSelfReferral({
        inviterUid,
        inviteeUid,
        inviterEmailHash: inviter.emailHash,
        inviteeEmailHash: inv.emailHash,
        inviterCardFingerprint: inviter.cardFingerprint,
        inviteeCardFingerprint: inv.cardFingerprint
      })
    ) {
      return { granted: false, reason: "self_referral_blocked" };
    }

    const trialCtrl = trialSnap.exists ? trialSnap.data() || {} : {};
    if (trialCtrl.freeTrialEnabled === false) return { granted: false, reason: "trial_disabled" };
    const dailyCap = Number(trialCtrl.dailyTrialBudgetUsd ?? 25);
    const dailyUsed = Number(dailySnap.exists ? dailySnap.data()?.usedUsd ?? 0 : 0);
    const totalPromo = GIVE_GET_CREDIT_USD * 2;
    if (dailyUsed + totalPromo > dailyCap) {
      return { granted: false, reason: "daily_trial_cap_reached", dailyUsed, dailyCap };
    }

    const invNewBal = roundUsd(Number(inv.currentBalance ?? 0) + GIVE_GET_CREDIT_USD, 6);
    const invPromo = roundUsd(Number(inv.promoCreditBalanceUsd ?? 0) + GIVE_GET_CREDIT_USD, 6);
    const inviterNewBal = roundUsd(Number(inviter.currentBalance ?? 0) + GIVE_GET_CREDIT_USD, 6);
    const inviterPromo = roundUsd(Number(inviter.promoCreditBalanceUsd ?? 0) + GIVE_GET_CREDIT_USD, 6);
    const nextUsed = roundUsd(dailyUsed + totalPromo, 2);

    tx.update(inviteeRef, {
      currentBalance: invNewBal,
      promoCreditBalanceUsd: invPromo,
      give3Get3Granted: true,
      welcomeBonusGranted: true,
      qualifiedReferral: true,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.update(inviterRef, {
      currentBalance: inviterNewBal,
      promoCreditBalanceUsd: inviterPromo,
      give3Get3Credits: FieldValue.increment(GIVE_GET_CREDIT_USD),
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.set(
      dailyBudgetRef,
      {
        date: todayKey,
        usedUsd: nextUsed,
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    return { granted: true, creditEachUsd: GIVE_GET_CREDIT_USD, dailyUsed: nextUsed, dailyCap };
  });

  if (outcome.reason === "daily_trial_cap_reached" || (outcome.dailyCap > 0 && outcome.dailyUsed >= outcome.dailyCap * 0.85)) {
    reportEcosystemOps("cost_anomaly", {
      message: `Daily trial promo budget alert: used $${outcome.dailyUsed} of $${outcome.dailyCap} (${outcome.reason || "near_cap"})`,
      severityHint: outcome.reason === "daily_trial_cap_reached" ? "P1" : "P2",
      route: "/functions/give3Get3"
    }).catch(() => {});
  }
  return outcome;
}

export const creditReferralEarnings = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.admin !== true) {
    throw new functions.https.HttpsError("permission-denied", "Admin privileges required.");
  }
  const inviteeUid = String(data?.inviteeUid || "").trim();
  const sourceLedgerId = String(data?.sourceLedgerId || "").trim();
  const commissionableNetProfitUsd = Number(data?.commissionableNetProfitUsd || 0);
  if (!inviteeUid || !sourceLedgerId || !(commissionableNetProfitUsd > 0)) {
    throw new functions.https.HttpsError("invalid-argument", "Valid inviteeUid, sourceLedgerId, and net profit required.");
  }
  return recordCommissionOnSettlement(inviteeUid, sourceLedgerId, commissionableNetProfitUsd);
});

/**
 * Admin-only callable to promote or demote High Master Creators ("high_master_50": 50% Tier-1 net-profit share).
 * Validates qualified referred users count against minimumInvitedUsers unless forceOverride is explicitly passed by admin.
 */
export const setAdvocateTier = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.admin !== true) {
    throw new functions.https.HttpsError("permission-denied", "Admin privileges required.");
  }
  const targetUid = String(data?.targetUid || "").trim();
  const rawTier = String(data?.tier || "").trim().toLowerCase();
  const minInvited = Number(data?.minimumInvitedUsers ?? DEFAULT_MIN_HMC_INVITED_USERS);
  const forceOverride = Boolean(data?.forceOverride);

  if (!targetUid || !["standard_10_1", "high_master_50", "standard", "high_master"].includes(rawTier)) {
    throw new functions.https.HttpsError("invalid-argument", "targetUid and tier ('standard_10_1' | 'high_master_50') required.");
  }
  const tier = normalizeAdvocateTier(rawTier);

  const userRef = db.collection("users").doc(targetUid);
  const userSnap = await userRef.get();
  if (!userSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Target user not found.");
  }

  let invitedQualifiedCount = 0;
  if (tier === "high_master_50" && !forceOverride) {
    invitedQualifiedCount = await countQualifiedReferrals(targetUid, Math.max(minInvited, 25));
    if (invitedQualifiedCount < minInvited) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        `High Master Creator requires at least ${minInvited} qualified referred creators (currently ${invitedQualifiedCount}).`
      );
    }
  }

  await userRef.set(
    {
      advocateTier: tier,
      advocateTierUpdatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  return { success: true, targetUid, advocateTier: tier, invitedQualifiedCount };
});

/**
 * Matures due ledger entries and atomically swaps >= $1.00 earnings into spendable wallet credit ($0 fee).
 */
export const convertEarningsToWallet = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Sign-in required.");
  }
  const uid = context.auth.uid;
  await matureDueLedgerEntries(uid);

  const reqAmount = data?.amountUsd != null ? roundUsd(Number(data.amountUsd), 6) : null;
  const userRef = db.collection("users").doc(uid);
  const billingRef = userRef.collection("billingLedger").doc();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    const u = snap.data() || {};
    const avail = roundUsd(Number(u.earningsBalanceUsd ?? 0), 6);
    const convertAmt = reqAmount != null ? reqAmount : avail;

    if (!canConvertEarningsToWallet(convertAmt) || convertAmt > avail) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        `Minimum swap is $${MIN_WALLET_CONVERT_USD.toFixed(2)}. Available matured earnings: $${avail.toFixed(2)}.`
      );
    }

    const nextEarnings = roundUsd(avail - convertAmt, 6);
    const prevBal = roundUsd(Number(u.currentBalance ?? 0), 6);
    const nextBal = roundUsd(prevBal + convertAmt, 6);

    tx.update(userRef, {
      earningsBalanceUsd: nextEarnings,
      currentBalance: nextBal,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.set(billingRef, {
      type: "earnings_conversion",
      status: "settled",
      currency: "USD",
      amountUsd: convertAmt,
      feeUsd: 0,
      balanceBeforeUsd: prevBal,
      finalBalanceUsd: nextBal,
      note: "Converted matured creator earnings to lesson credit ($0 fee)",
      createdAt: FieldValue.serverTimestamp()
    });

    return {
      success: true,
      convertedUsd: convertAmt,
      feeUsd: 0,
      earningsBalanceUsd: nextEarnings,
      currentBalanceUsd: nextBal
    };
  });
});

/**
 * Requests payout of matured earnings (>= $25 Stripe Connect Express or >= $50 queued Wise fallback).
 * Atomically transitions matured ledger items (`matured -> payout_pending -> paid_out`),
 * decrements `pendingPayoutUsd` upon paid Stripe Connect transfer, and rolls back cleanly if Stripe fails.
 */
export const requestReferralPayout = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Sign-in required.");
  }
  const uid = context.auth.uid;
  await matureDueLedgerEntries(uid);

  const method = data?.method === "wise" ? "wise" : "stripe_connect";
  const wiseEmail = typeof data?.wiseEmail === "string" ? data.wiseEmail.trim().slice(0, 120) : "";
  const reqAmount = data?.amountUsd != null ? roundUsd(Number(data.amountUsd), 2) : null;

  const userRef = db.collection("users").doc(uid);
  const payoutRef = db.collection("referralPayouts").doc();
  const maturedSnap = await userRef.collection("earningsLedger").where("status", "==", "matured").limit(100).get();

  const locked = await db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    const u = snap.data() || {};
    const avail = roundUsd(Number(u.earningsBalanceUsd ?? 0), 6);
    const amt = reqAmount != null ? reqAmount : roundUsd(avail, 2);

    if (!canRequestPayout({ availableUsd: amt, method }) || amt > avail) {
      const min = method === "wise" ? MIN_WISE_PAYOUT_USD : MIN_STRIPE_PAYOUT_USD;
      throw new functions.https.HttpsError(
        "failed-precondition",
        `Minimum ${method === "wise" ? "Wise" : "Stripe Connect"} payout is $${min.toFixed(2)}. Available: $${avail.toFixed(2)}.`
      );
    }

    const touchedLedgerIds = [];
    for (const d of maturedSnap.docs) {
      const fresh = await tx.get(d.ref);
      if (fresh.exists && fresh.data()?.status === "matured") {
        tx.update(d.ref, { status: "payout_pending", payoutId: payoutRef.id });
        touchedLedgerIds.push(d.id);
      }
    }

    const nextEarnings = roundUsd(avail - amt, 6);
    const nextPending = roundUsd(Number(u.pendingPayoutUsd ?? 0) + amt, 6);
    tx.update(userRef, {
      earningsBalanceUsd: nextEarnings,
      pendingPayoutUsd: nextPending,
      updatedAt: FieldValue.serverTimestamp()
    });

    return {
      payoutAmountUsd: amt,
      nextEarnings,
      touchedLedgerIds,
      stripeConnectAccountId: u.stripeConnectAccountId || null,
      stripeConnectChargesEnabled: Boolean(u.stripeConnectChargesEnabled)
    };
  });

  const stripe = method === "stripe_connect" ? getStripeClientOrNull() : null;
  let status = "queued_wise_payout";
  let transferId = null;

  if (stripe && locked.stripeConnectAccountId && locked.stripeConnectChargesEnabled) {
    try {
      const transfer = await stripe.transfers.create({
        amount: Math.round(locked.payoutAmountUsd * 100),
        currency: "usd",
        destination: locked.stripeConnectAccountId,
        metadata: { uid, payoutId: payoutRef.id }
      });
      transferId = transfer.id;
      status = "paid";
    } catch (stripeErr) {
      // Atomic rollback on Stripe transfer failure
      await db.runTransaction(async (tx) => {
        const uSnap = await tx.get(userRef);
        const uData = uSnap.data() || {};
        tx.update(userRef, {
          earningsBalanceUsd: roundUsd(Number(uData.earningsBalanceUsd ?? 0) + locked.payoutAmountUsd, 6),
          pendingPayoutUsd: roundUsd(Math.max(0, Number(uData.pendingPayoutUsd ?? 0) - locked.payoutAmountUsd), 6),
          updatedAt: FieldValue.serverTimestamp()
        });
        for (const lid of locked.touchedLedgerIds) {
          tx.update(userRef.collection("earningsLedger").doc(lid), {
            status: "matured",
            payoutId: FieldValue.delete()
          });
        }
      });
      throw new functions.https.HttpsError("aborted", `Stripe payout failed and funds were restored: ${stripeErr.message}`);
    }
  }

  await db.runTransaction(async (tx) => {
    if (status === "paid") {
      const uSnap = await tx.get(userRef);
      const uData = uSnap.data() || {};
      tx.update(userRef, {
        pendingPayoutUsd: roundUsd(Math.max(0, Number(uData.pendingPayoutUsd ?? 0) - locked.payoutAmountUsd), 6),
        updatedAt: FieldValue.serverTimestamp()
      });
      for (const lid of locked.touchedLedgerIds) {
        tx.update(userRef.collection("earningsLedger").doc(lid), {
          status: "paid_out",
          paidAt: FieldValue.serverTimestamp()
        });
      }
    }
    tx.set(payoutRef, {
      uid,
      method: transferId ? "stripe_connect" : "wise_queue",
      amountUsd: locked.payoutAmountUsd,
      status,
      stripeTransferId: transferId,
      wiseEmail: wiseEmail || null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
  });

  return {
    success: true,
    payoutId: payoutRef.id,
    status,
    amountUsd: locked.payoutAmountUsd,
    earningsBalanceUsd: locked.nextEarnings
  };
});

export const createConnectOnboardingLink = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Sign-in required.");
  }
  const stripe = getStripeClientOrNull();
  if (!stripe) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "Stripe Connect is not yet configured on this server; Wise manual payout fallback remains available at $50+."
    );
  }

  const uid = context.auth.uid;
  const userRef = db.collection("users").doc(uid);
  const snap = await userRef.get();
  const u = snap.data() || {};
  let accountId = u.stripeConnectAccountId || null;

  if (!accountId) {
    const acct = await stripe.accounts.create({
      type: "express",
      email: u.email || context.auth.token.email || undefined,
      capabilities: { transfers: { requested: true } },
      metadata: { uid }
    });
    accountId = acct.id;
    await userRef.set({ stripeConnectAccountId: accountId, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }

  const defaultOrigin =
    process.env.GCLOUD_PROJECT === "ai-learning-staging-edu"
      ? "https://ai-learning-staging-edu.web.app"
      : "https://ailearningeducation.com";
  const origin = typeof data?.origin === "string" && data.origin.startsWith("https://")
    ? data.origin
    : defaultOrigin;

  const link = await stripe.accounts.createLink({
    account: accountId,
    refresh_url: `${origin}/AdminSystem.html?connect=refresh`,
    return_url: `${origin}/AdminSystem.html?connect=done`,
    type: "account_onboarding"
  });

  return { success: true, onboardingUrl: link.url, accountId };
});
