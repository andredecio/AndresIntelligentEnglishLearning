// scripts/setup_uat_20_users.mjs
// Provisions a clean 20-user Live/Staging UAT dataset using Gmail `+` aliases on `andredecio100@gmail.com`
// so every receipt, verification, and notification lands cleanly in Andre's real inbox with zero fake inboxes.
// - 10 Pre-Registered Email/Password accounts (Teachers, Referrers, Students A0-C2, Zero-Balance, GDPR Probe)
// - 10 Fresh Unregistered `+` Alias emails (for live New-User Sign-Up, Invitee Referral & First Top-Up UAT)
// - Plus 4 real Google Classroom accounts listed for Classroom OAuth verification
//
// Credentials are saved ONLY to gitignored `.local-secrets/uat-20-roster.json` (never committed).
// Usage:
//   node scripts/setup_uat_20_users.mjs               # Provision/sync 10 pre-registered + save full 20+4 roster
//   node scripts/setup_uat_20_users.mjs --cleanup     # Safely delete all 20 UAT accounts from Live Auth & Firestore

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ROSTER_PATH = path.join(ROOT, ".local-secrets", "uat-20-roster.json");
const PROJECT_ID = process.env.UAT_PROJECT_ID || "enduring-victor-460703-a2";
const CLEANUP = process.argv.includes("--cleanup");

const PRE_REGISTERED_SPECS = [
  { key: "uat_01", email: "andredecio100+uat-teacher1@gmail.com", name: "UAT Teacher 01 (Primary Studio)", role: "teacher", group: "Pre-Registered", purpose: "Standard teacher authoring, courses, exports, multi-tenant isolation (UAT-14..21)" },
  { key: "uat_02", email: "andredecio100+uat-teacher2@gmail.com", name: "UAT Teacher 02 (Zero-Balance Guard)", role: "teacher", group: "Pre-Registered", purpose: "Fail-closed $0.00 wallet check before paid AI calls (UAT-11)" },
  { key: "uat_03", email: "andredecio100+uat-partner-t2@gmail.com", name: "UAT Upline Partner (Tier 2)", role: "teacher", group: "Pre-Registered", purpose: "Tier-2 1% upline commission verification (UAT-36)" },
  { key: "uat_04", email: "andredecio100+uat-partner-t1@gmail.com", name: "UAT Direct Partner (Tier 1 / HMC)", role: "teacher", group: "Pre-Registered", purpose: "Tier-1 10% -> 50% HMC referral progression (UAT-35..38)", referredByKey: "uat_03" },
  { key: "uat_05", email: "andredecio100+uat-student-a0@gmail.com", name: "UAT Student A0 (Pre-A1 Beginner)", role: "student", cefr: "A0", group: "Pre-Registered", purpose: "A0 zero-explanation Listen & Repeat mode + word clearing (UAT-22..25)" },
  { key: "uat_06", email: "andredecio100+uat-student-a2@gmail.com", name: "UAT Student A2 (Elementary)", role: "student", cefr: "A2", group: "Pre-Registered", purpose: "Elementary games, 90/10 scoring & mobile layout (UAT-26..30)" },
  { key: "uat_07", email: "andredecio100+uat-student-b1@gmail.com", name: "UAT Student B1 (Intermediate)", role: "student", cefr: "B1", group: "Pre-Registered", purpose: "Clear-Any-Word ('wetlands'), 3-sentence validator & Room Code (UAT-23..24, 34)" },
  { key: "uat_08", email: "andredecio100+uat-student-b2@gmail.com", name: "UAT Student B2 (Upper-Int)", role: "student", cefr: "B2", group: "Pre-Registered", purpose: "Full 4-stage flow + optional Paid Lite AI cap check (UAT-27)" },
  { key: "uat_09", email: "andredecio100+uat-student-c1@gmail.com", name: "UAT Student C1 (Advanced)", role: "student", cefr: "C1", group: "Pre-Registered", purpose: "C1 Free Library & certificate verification (UAT-03..05)" },
  { key: "uat_10", email: "andredecio100+uat-gdpr-close@gmail.com", name: "UAT GDPR Closure Probe", role: "teacher", group: "Pre-Registered", purpose: "GDPR Section 6D account closure & 30-day grace verification (UAT-47)" }
];

const FRESH_SIGNUP_SPECS = [
  { key: "uat_11", email: "andredecio100+uat-new01@gmail.com", name: "UAT Fresh Sign-Up 01 (Level Test -> Sign Up)", role: "new_signup", group: "Fresh Sign-Up", purpose: "Level Check -> Save Profile & Sign Up Free (UAT-06)" },
  { key: "uat_12", email: "andredecio100+uat-new02@gmail.com", name: "UAT Fresh Sign-Up 02 ($1 Clone Pass)", role: "new_signup", group: "Fresh Sign-Up", purpose: "Fresh account for $1 Clone Pass FIFO test (UAT-08)" },
  { key: "uat_13", email: "andredecio100+uat-new03@gmail.com", name: "UAT Fresh Sign-Up 03 ($10 Welcome Bonus)", role: "new_signup", group: "Fresh Sign-Up", purpose: "Fresh account for $10 + $3 Welcome Bonus test (UAT-09)" },
  { key: "uat_14", email: "andredecio100+uat-new04@gmail.com", name: "UAT Fresh Sign-Up 04 ($25 Power Studio)", role: "new_signup", group: "Fresh Sign-Up", purpose: "Fresh account for $25 +25% & custom floor test (UAT-10)" },
  { key: "uat_15", email: "andredecio100+uat-invitee1@gmail.com", name: "UAT Referral Invitee 01", role: "invitee", group: "Fresh Sign-Up", purpose: "Join via Partner ?ref= link #1 (UAT-35..37)" },
  { key: "uat_16", email: "andredecio100+uat-invitee2@gmail.com", name: "UAT Referral Invitee 02", role: "invitee", group: "Fresh Sign-Up", purpose: "Join via Partner ?ref= link #2 (UAT-37)" },
  { key: "uat_17", email: "andredecio100+uat-invitee3@gmail.com", name: "UAT Referral Invitee 03", role: "invitee", group: "Fresh Sign-Up", purpose: "Join via Partner ?ref= link #3 (UAT-37)" },
  { key: "uat_18", email: "andredecio100+uat-invitee4@gmail.com", name: "UAT Referral Invitee 04", role: "invitee", group: "Fresh Sign-Up", purpose: "Join via Partner ?ref= link #4 (UAT-37)" },
  { key: "uat_19", email: "andredecio100+uat-invitee5@gmail.com", name: "UAT Referral Invitee 05 (5th -> HMC 50%)", role: "invitee", group: "Fresh Sign-Up", purpose: "5th unique paid referral triggering HMC 50% upgrade (UAT-37)" },
  { key: "uat_20", email: "andredecio100+uat-school@gmail.com", name: "UAT School Director (B2B Pilot)", role: "new_signup", group: "Fresh Sign-Up", purpose: "School pilot sign-up & multi-level differentiation walk-through (UAT-16..18)" }
];

const CLASSROOM_REAL_ACCOUNTS = [
  { key: "gc_teacher_1", email: "andredecio100@gmail.com", name: "Andre (Founder / Primary Classroom Teacher)", role: "Google Classroom Teacher", purpose: "Publish courses & assignments, sync roster, push pending grades (UAT-31, UAT-33)" },
  { key: "gc_teacher_2", email: "lunatech001 (Google Account)", name: "Standard Non-Admin Teacher", role: "Google Classroom Teacher (Non-Admin)", purpose: "Verify strict multi-tenant lesson isolation (UAT-19)" },
  { key: "gc_student_1", email: "williamliam2561@gmail.com", name: "William (Classroom Student 1)", role: "Google Classroom Student", purpose: "Complete Classroom assignment & verify auto-gradebook sync (UAT-32)" },
  { key: "gc_student_2", email: "lunateq101@gmail.com", name: "Luna (Classroom Student 2)", role: "Google Classroom Student", purpose: "Second student auto-gradebook & room code sync (UAT-32, UAT-34)" }
];

function findServiceAccountKey() {
  const candidates = [
    process.env.GOOGLE_APPLICATION_CREDENTIALS,
    path.join(ROOT, ".local-secrets", "key.json")
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function makePass() {
  return `Uat!${crypto.randomBytes(8).toString("base64url")}9`;
}

async function main() {
  const existingRoster = fs.existsSync(ROSTER_PATH)
    ? JSON.parse(fs.readFileSync(ROSTER_PATH, "utf8"))
    : { accounts: [] };
  const prevByKey = new Map((existingRoster.accounts || []).map((a) => [a.key, a]));

  const keyPath = findServiceAccountKey();
  let auth = null;
  let db = null;
  if (keyPath) {
    try {
      const req = createRequire(path.join(ROOT, "functions", "package.json"));
      const adminApp = req("firebase-admin/app");
      const adminAuth = req("firebase-admin/auth");
      const adminFs = req("firebase-admin/firestore");
      const sa = JSON.parse(fs.readFileSync(keyPath, "utf8"));
      if (sa.project_id === PROJECT_ID) {
        if (!adminApp.getApps().length) {
          adminApp.initializeApp({ credential: adminApp.cert(sa), projectId: PROJECT_ID });
        }
        auth = adminAuth.getAuth();
        db = adminFs.getFirestore();
      }
    } catch (err) {
      console.warn("[uat-20] Firebase Admin init skipped:", err.message);
    }
  }

  if (CLEANUP) {
    if (!auth || !db) {
      console.error("[uat-20] Cannot run --cleanup without matching service account key for", PROJECT_ID);
      process.exit(1);
    }
    const allSpecs = [...PRE_REGISTERED_SPECS, ...FRESH_SIGNUP_SPECS];
    let removed = 0;
    for (const spec of allSpecs) {
      try {
        const u = await auth.getUserByEmail(spec.email);
        await auth.deleteUser(u.uid);
        await db.collection("users").doc(u.uid).delete().catch(() => {});
        removed++;
        console.log(`Deleted UAT user: ${spec.email} (${u.uid})`);
      } catch (_) {}
    }
    console.log(`Cleanup complete. Removed ${removed} UAT account(s) from ${PROJECT_ID}.`);
    return;
  }

  const resolvedAccounts = [];
  const uidByKey = {};

  for (const spec of PRE_REGISTERED_SPECS) {
    const prev = prevByKey.get(spec.key);
    const password = prev?.password || makePass();
    let uid = prev?.uid || "";
    let provisioned = false;

    if (auth && db) {
      try {
        let userRec = null;
        try {
          userRec = await auth.getUserByEmail(spec.email);
          await auth.updateUser(userRec.uid, { password, displayName: spec.name, emailVerified: true });
        } catch (err) {
          if (err.code === "auth/user-not-found") {
            userRec = await auth.createUser({
              email: spec.email,
              password,
              displayName: spec.name,
              emailVerified: true
            });
          } else {
            throw err;
          }
        }
        uid = userRec.uid;
        uidByKey[spec.key] = uid;
        const referredBy = spec.referredByKey ? (uidByKey[spec.referredByKey] || null) : null;
        await db.collection("users").doc(uid).set(
          {
            uid,
            email: spec.email,
            displayName: spec.name,
            role: spec.role,
            isUatTestAccount: true,
            uiLanguage: "en",
            ...(spec.cefr ? { assessedCefr: spec.cefr } : {}),
            ...(referredBy ? { referredBy } : {}),
            walletBalanceUsd: 0,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        );
        provisioned = true;
      } catch (err) {
        console.warn(`[uat-20] Could not provision ${spec.email}:`, err.message);
      }
    }

    resolvedAccounts.push({
      ...spec,
      uid,
      password,
      provisioned,
      refLink: spec.role === "teacher" && uid ? `https://ailearningeducation.com/level-test?ref=${uid}` : ""
    });
  }

  for (const spec of FRESH_SIGNUP_SPECS) {
    const prev = prevByKey.get(spec.key);
    const password = prev?.password || makePass();
    resolvedAccounts.push({
      ...spec,
      uid: "",
      password,
      provisioned: false,
      refLink: ""
    });
  }

  const out = {
    updatedAt: new Date().toISOString(),
    projectId: PROJECT_ID,
    inboxDestination: "andredecio100@gmail.com",
    totalUatAliases: resolvedAccounts.length,
    totalClassroomRealAccounts: CLASSROOM_REAL_ACCOUNTS.length,
    classroomRealAccounts: CLASSROOM_REAL_ACCOUNTS,
    accounts: resolvedAccounts
  };

  fs.mkdirSync(path.dirname(ROSTER_PATH), { recursive: true });
  fs.writeFileSync(ROSTER_PATH, JSON.stringify(out, null, 2), "utf8");
  const provCount = resolvedAccounts.filter((a) => a.provisioned).length;
  console.log(`Saved 20 UAT alias profiles (+ 4 real Google Classroom accounts) to ${ROSTER_PATH}`);
  console.log(`Live Firebase Auth/Firestore provisioned: ${provCount}/${PRE_REGISTERED_SPECS.length} pre-registered accounts; ${FRESH_SIGNUP_SPECS.length} reserved clean for live Sign-Up testing.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
