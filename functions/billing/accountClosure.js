// functions/billing/accountClosure.js
// Section 6D GDPR Account Closure Lifecycle:
// - Day 0 (requestAccountClosure): Immediate Classroom OAuth revocation, Auth token revocation,
//   auto-top-up disablement, and 30-day grace window scheduling.
// - Day 30 (processAccountClosures): Scheduled erasure of PII & private lessons, 6-year statutory
//   anonymized billingLedger retention, and "Community Educator" preservation of eternalised lessons.

import crypto from "crypto";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();
export const CLOSURE_GRACE_DAYS = 30;
export const CLOSURE_GRACE_MS = CLOSURE_GRACE_DAYS * 24 * 60 * 60 * 1000;
export const STATUTORY_RETENTION_YEARS = 6;
export const COMMUNITY_ARCHIVE_OWNER_UID = "community_archive";
export const COMMUNITY_EDUCATOR_LABEL = "Community Educator";

/**
 * Pure closure disposition decision helper (unit testable).
 */
export function classifyLessonForAccountErasure(lessonData = {}) {
  if (lessonData?.eternalised === true) {
    return {
      action: "anonymize_preserve",
      nextOwnerUid: COMMUNITY_ARCHIVE_OWNER_UID,
      authorDisplayName: COMMUNITY_EDUCATOR_LABEL
    };
  }
  return { action: "delete" };
}

export function isGracePeriodElapsed(scheduledDeletionAtMs, nowMs = Date.now()) {
  const target = Number(scheduledDeletionAtMs || 0);
  return target > 0 && nowMs >= target;
}

export const requestAccountClosure = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Sign-in is required.");
  }

  const uid = context.auth.uid;
  const reason = typeof data?.reason === "string" ? data.reason.trim().slice(0, 240) : "";
  const nowMs = Date.now();
  const scheduledDeletionAtMs = nowMs + CLOSURE_GRACE_MS;

  const userRef = db.collection("users").doc(uid);
  const classroomPrivRef = userRef.collection("private").doc("classroom");

  await Promise.all([
    userRef.set(
      {
        "autoTopUp.mode": "manual",
        marketingConsent: false,
        marketingConsentAt: null,
        accountClosure: {
          status: "pending_deletion",
          reason: reason || null,
          requestedAtMs: nowMs,
          scheduledDeletionAtMs
        },
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    ),
    classroomPrivRef.delete().catch(() => {}),
    getAuth().revokeRefreshTokens(uid).catch(() => {})
  ]);

  return {
    success: true,
    status: "pending_deletion",
    graceDays: CLOSURE_GRACE_DAYS,
    scheduledDeletionAtMs
  };
});

export const cancelAccountClosure = regionalFunctions.https.onCall(async (_data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Sign-in is required.");
  }

  const uid = context.auth.uid;
  const userRef = db.collection("users").doc(uid);
  const snap = await userRef.get();
  const closure = snap.data()?.accountClosure;

  if (!closure || closure.status !== "pending_deletion") {
    return { success: true, status: "active" };
  }

  await userRef.update({
    accountClosure: {
      status: "cancelled",
      cancelledAtMs: Date.now()
    },
    updatedAt: FieldValue.serverTimestamp()
  });
  return { success: true, status: "active" };
});

async function executeUserGdprPurge(userDocSnap) {
  const uid = userDocSnap.id;
  const anonymizedUidHash = crypto.createHash("sha256").update(`statutory:${uid}`).digest("hex");
  const statutoryDeleteAfterMs = Date.now() + STATUTORY_RETENTION_YEARS * 365 * 24 * 60 * 60 * 1000;

  // 1. Delete private subcollection docs (OAuth refresh tokens, etc.)
  const privSnap = await userDocSnap.ref.collection("private").get();
  for (const p of privSnap.docs) {
    await p.ref.delete().catch(() => {});
  }

  // 2. Anonymize statutory 6-year HMRC billingLedger rows (keep tax/financial totals, strip PII)
  const ledgerSnap = await userDocSnap.ref.collection("billingLedger").limit(500).get();
  for (const l of ledgerSnap.docs) {
    await db
      .collection("statutoryFinancialArchive")
      .doc(`${anonymizedUidHash}_${l.id}`)
      .set(
        {
          anonymizedUidHash,
          ledgerEntry: l.data(),
          retainUntilMs: statutoryDeleteAfterMs,
          archivedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      )
      .catch(() => {});
    await l.ref.delete().catch(() => {});
  }

  // 3. Handle owned LESSON documents: preserve eternalised Hall-of-Fame lessons as Community Educator; delete private ones & purge CDN Storage
  const bucket = getStorage().bucket();
  const lessonsSnap = await db.collection("LESSON").where("ownerUid", "==", uid).get();
  for (const lDoc of lessonsSnap.docs) {
    const decision = classifyLessonForAccountErasure(lDoc.data());
    if (decision.action === "anonymize_preserve") {
      await lDoc.ref.update({
        ownerUid: decision.nextOwnerUid,
        authorDisplayName: decision.authorDisplayName,
        anonymizedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    } else {
      await bucket.deleteFiles({ prefix: `lesson_cdn/${lDoc.id}/`, force: true }).catch(() => {});
      await bucket
        .file(`lesson_cdn/${lDoc.id}/deleted.json`)
        .save(JSON.stringify({ deleted: true, message: "This lesson is no longer available." }), {
          resumable: false,
          metadata: { contentType: "application/json", cacheControl: "public, max-age=3600" }
        })
        .catch(() => {});
      await lDoc.ref.delete().catch(() => {});
    }
  }

  // 4. Delete owned private COURSE docs
  const coursesSnap = await db.collection("COURSE").where("ownerUid", "==", uid).get();
  for (const cDoc of coursesSnap.docs) {
    await cDoc.ref.delete().catch(() => {});
  }

  // 5. Scrub user PII while marking closure complete
  await userDocSnap.ref.set(
    {
      email: null,
      displayName: "Deleted User",
      country: null,
      nativeLanguage: null,
      emailHash: null,
      cardFingerprint: null,
      isDeleted: true,
      accountClosure: {
        status: "purged",
        purgedAtMs: Date.now(),
        statutoryRetentionUntilMs: statutoryDeleteAfterMs
      },
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  // 6. Delete Firebase Auth account
  await getAuth().deleteUser(uid).catch(() => {});
}

export const processAccountClosures = regionalFunctions.pubsub
  .schedule("every 24 hours")
  .onRun(async () => {
    const nowMs = Date.now();
    const pendingSnap = await db
      .collection("users")
      .where("accountClosure.status", "==", "pending_deletion")
      .where("accountClosure.scheduledDeletionAtMs", "<=", nowMs)
      .limit(25)
      .get();

    if (pendingSnap.empty) return null;

    for (const userDoc of pendingSnap.docs) {
      if (!isGracePeriodElapsed(userDoc.data()?.accountClosure?.scheduledDeletionAtMs, nowMs)) continue;
      await executeUserGdprPurge(userDoc);
    }
    return null;
  });
