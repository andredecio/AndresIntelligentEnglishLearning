// tests/setup_qa_accounts.mjs
// Idempotently provisions dedicated Email+Password multi-user QA accounts for Tier 1/2 business,
// referral (2-tier 10%+1%), Room Mode, and GDPR Section 6D closure testing without creating new Gmails.
//
// Usage:
//   node tests/setup_qa_accounts.mjs --dry-run
//   node tests/setup_qa_accounts.mjs --apply
//
// Stores credentials ONLY in gitignored `.local-secrets/qa-accounts.json` — never prints passwords!

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const KEY_PATH = path.join(ROOT, ".local-secrets", "key.json");
const OUT_CRED_PATH = path.join(ROOT, ".local-secrets", "qa-accounts.json");
const IS_APPLY = process.argv.includes("--apply");

const QA_ROSTER = [
  {
    key: "referrer_t2",
    email: "qa-referrer-t2@test.ailearning.local",
    displayName: "QA Upline Referrer (Tier 2)",
    role: "teacher",
    learnerGroup: "teacher",
    advocateTier: "standard_10_1",
    referredByKey: null
  },
  {
    key: "referrer_t1",
    email: "qa-referrer-t1@test.ailearning.local",
    displayName: "QA Direct Referrer (Tier 1)",
    role: "teacher",
    learnerGroup: "teacher",
    advocateTier: "standard_10_1",
    referredByKey: "referrer_t2"
  },
  {
    key: "teacher",
    email: "qa-teacher@test.ailearning.local",
    displayName: "QA Release Teacher",
    role: "teacher",
    learnerGroup: "teacher",
    advocateTier: "standard_10_1",
    referredByKey: "referrer_t1"
  },
  {
    key: "student_1",
    email: "qa-student-1@test.ailearning.local",
    displayName: "QA Student Alpha",
    role: "student",
    learnerGroup: "adult",
    advocateTier: "standard_10_1",
    referredByKey: "teacher"
  },
  {
    key: "student_2",
    email: "qa-student-2@test.ailearning.local",
    displayName: "QA Student Beta",
    role: "student",
    learnerGroup: "adult",
    advocateTier: "standard_10_1",
    referredByKey: "teacher"
  },
  {
    key: "gdpr_disposable",
    email: "qa-gdpr-delete@test.ailearning.local",
    displayName: "QA GDPR Closure Probe",
    role: "teacher",
    learnerGroup: "teacher",
    advocateTier: "standard_10_1",
    referredByKey: null
  }
];

function canonicalHash(email) {
  return crypto.createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex");
}

function generateStrongPassword() {
  return `Qa!${crypto.randomBytes(14).toString("base64url")}9z`;
}

async function main() {
  if (!fs.existsSync(KEY_PATH)) {
    console.error("Missing .local-secrets/key.json — cannot connect to Firebase Admin.");
    process.exit(1);
  }

  console.log(`AI Learning QA Account Provisioner — Mode: ${IS_APPLY ? "APPLY" : "DRY-RUN"}`);
  console.log(`Target Roster (${QA_ROSTER.length} Email+Password accounts; existing Google Classroom test accounts untouched):\n`);

  if (!IS_APPLY) {
    for (const acc of QA_ROSTER) {
      console.log(`  [DRY-RUN] ${acc.key.padEnd(16)} | ${acc.email} | role=${acc.role} | referredBy=${acc.referredByKey || "none"}`);
    }
    console.log("\nRun with --apply to provision/verify these QA accounts in Firebase Auth + Firestore.");
    return;
  }

  const req = createRequire(path.join(ROOT, "functions", "package.json"));
  const { initializeApp, cert, getApps } = req("firebase-admin/app");
  const { getAuth } = req("firebase-admin/auth");
  const { getFirestore, FieldValue } = req("firebase-admin/firestore");

  const sa = JSON.parse(fs.readFileSync(KEY_PATH, "utf8"));
  if (!getApps().length) {
    initializeApp({ credential: cert(sa), projectId: "enduring-victor-460703-a2" });
  }

  const auth = getAuth();
  const db = getFirestore();

  let existingCreds = {};
  if (fs.existsSync(OUT_CRED_PATH)) {
    try {
      existingCreds = JSON.parse(fs.readFileSync(OUT_CRED_PATH, "utf8"))?.accounts || {};
    } catch (_) {}
  }

  const resolvedUids = {};
  const savedAccounts = {};

  // Pass 1: Ensure Auth users exist
  for (const acc of QA_ROSTER) {
    let userRecord = null;
    let password = existingCreds[acc.key]?.password || generateStrongPassword();
    let status = "existing";

    try {
      userRecord = await auth.getUserByEmail(acc.email);
    } catch (err) {
      if (err?.code === "auth/user-not-found") {
        userRecord = await auth.createUser({
          email: acc.email,
          password,
          displayName: acc.displayName,
          emailVerified: true
        });
        status = "created";
      } else {
        throw err;
      }
    }

    resolvedUids[acc.key] = userRecord.uid;
    savedAccounts[acc.key] = {
      uid: userRecord.uid,
      email: acc.email,
      displayName: acc.displayName,
      role: acc.role,
      password
    };
    console.log(`  [${status.toUpperCase().padEnd(8)}] ${acc.key.padEnd(16)} | uid=${userRecord.uid} | ${acc.email}`);
  }

  // Pass 2: Seed/sync Firestore users/{uid} docs with linked 2-tier referral chain & qaAccount tag
  for (const acc of QA_ROSTER) {
    const uid = resolvedUids[acc.key];
    const refUid = acc.referredByKey ? resolvedUids[acc.referredByKey] : null;
    const ref = db.collection("users").doc(uid);
    const snap = await ref.get();

    const baseDoc = {
      email: acc.email,
      emailHash: canonicalHash(acc.email),
      isDisposableEmail: false,
      displayName: acc.displayName,
      authProvider: "password",
      currency: "USD",
      displayCurrency: "USD",
      role: acc.role,
      learnerGroup: acc.learnerGroup,
      advocateTier: acc.advocateTier,
      referredBy: refUid,
      qaAccount: true,
      qaPool: "release_harness_v1",
      uiLanguage: "en",
      updatedAt: FieldValue.serverTimestamp()
    };

    if (!snap.exists) {
      await ref.set({
        ...baseDoc,
        currentBalance: 0,
        earningsBalanceUsd: 0,
        pendingPayoutUsd: 0,
        give3Get3Credits: 0,
        lessonsCreatedCount: 0,
        marketingConsent: false,
        autoTopUp: {
          mode: "manual",
          thresholdUsd: 5,
          topUpAmountUsd: 15,
          monthlyCapCount: 2,
          requireApprovalBeforeCharge: true,
          dayOfMonth: 1
        },
        createdAt: FieldValue.serverTimestamp()
      });
    } else {
      await ref.set(baseDoc, { merge: true });
    }
  }

  fs.mkdirSync(path.dirname(OUT_CRED_PATH), { recursive: true });
  fs.writeFileSync(
    OUT_CRED_PATH,
    JSON.stringify(
      {
        updatedAt: new Date().toISOString(),
        projectId: "enduring-victor-460703-a2",
        classroomGoogleAccounts: {
          teacher: "andredecio100@gmail.com",
          student1: "lunateq101@gmail.com",
          student2: "williamliam2561@gmail.com"
        },
        accounts: savedAccounts
      },
      null,
      2
    ),
    "utf8"
  );

  console.log(`\nSaved QA manifest (gitignored) -> ${path.relative(ROOT, OUT_CRED_PATH)}`);
  console.log("Multi-user referral chain ready: referrer_t2 -> referrer_t1 -> teacher -> student_1/2");
}

main().catch((err) => {
  console.error("QA provisioning failed:", err.message);
  process.exit(1);
});
