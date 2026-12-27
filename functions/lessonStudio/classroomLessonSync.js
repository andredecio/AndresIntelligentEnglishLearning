// functions/lessonStudio/classroomLessonSync.js
// Course-Driven Google Classroom Publishing, Removal Guard, Roster Sync & Locked 1st-Attempt Grade Sync

import crypto from "crypto";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { google } from "googleapis";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();
const HOSTING_ORIGIN =
  process.env.GCLOUD_PROJECT === "ai-learning-staging-edu"
    ? "https://ai-learning-staging-edu.web.app"
    : "https://ailearningeducation.com";
const ALLOWED_ORIGIN_RE =
  /^https:\/\/((www\.)?ailearningeducation\.com|(enduring-victor-460703-a2|ai-learning-staging-edu)(--[a-z0-9-]+)?\.web\.app)$/i;

function getClassroomTokenKey() {
  const secret = String(process.env.CLASSROOM_TOKEN_SECRET || "").trim();
  if (!secret) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "Server configuration missing CLASSROOM_TOKEN_SECRET."
    );
  }
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptClassroomToken(payloadObj) {
  const key = getClassroomTokenKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payloadObj), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString("base64url");
}

export function decryptClassroomToken(tokenStr) {
  if (typeof tokenStr !== "string" || !tokenStr.trim()) return null;
  const key = getClassroomTokenKey();
  try {
    const raw = Buffer.from(tokenStr.trim(), "base64url");
    if (raw.length < 29) return null; // 12-byte IV + 16-byte authTag + >=1 byte ciphertext
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(decrypted);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function isClassroomNotFoundError(err) {
  const code = err?.code ?? err?.status ?? err?.response?.status;
  return Number(code) === 404;
}

function isClassroomAuthError(err) {
  const code = Number(err?.code ?? err?.status ?? err?.response?.status ?? 0);
  const msg = String(err?.message || "");
  return code === 401 || /invalid credentials|unauthenticated|invalid_grant|token.*expired/i.test(msg);
}

async function fetchActiveCourseWorkIds(classroom, classroomCourseId) {
  const activeIds = new Set();
  let pageToken = undefined;
  let pages = 0;

  do {
    const res = await classroom.courses.courseWork.list({
      courseId: classroomCourseId,
      courseWorkStates: ["PUBLISHED", "DRAFT"],
      pageSize: 100,
      ...(pageToken ? { pageToken } : {})
    });
    for (const cw of res.data?.courseWork || []) {
      if (cw?.id && cw.state !== "DELETED") {
        activeIds.add(String(cw.id).trim());
      }
    }
    pageToken = res.data?.nextPageToken || undefined;
    pages++;
  } while (pageToken && pages < 5);

  return activeIds;
}

const VALID_CEFR_GROUPS = new Set(["A0", "A1", "A2", "B1", "B2", "C1", "C2"]);
const CEFR_GROUP_ORDER = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"];

export function normalizeCefrBand(val) {
  const s = String(val || "").trim().toUpperCase();
  return VALID_CEFR_GROUPS.has(s) ? s : null;
}

export function summarizeRosterCefrGroups(studentRoster) {
  const groups = Object.fromEntries(CEFR_GROUP_ORDER.map((b) => [b, []]));
  const unplaced = [];
  const list = Array.isArray(studentRoster) ? studentRoster : [];
  for (const s of list) {
    const band = normalizeCefrBand(s?.cefrGroup);
    if (band) groups[band].push(s);
    else unplaced.push(s);
  }
  const counts = Object.fromEntries(CEFR_GROUP_ORDER.map((b) => [b, groups[b].length]));
  const placedTotal = list.length - unplaced.length;
  return { groups, counts, unplaced, placedTotal, total: list.length };
}

export function applyPlacementToRoster(existingRoster, entry = {}) {
  const band = normalizeCefrBand(entry.cefrGroup);
  const nowIso = entry.cefrAssessedAt || new Date().toISOString();
  const baseMerged = mergeStudentRoster(existingRoster, [
    {
      googleUserId: entry.googleUserId || null,
      email: entry.email || "",
      name: entry.name || "",
      studentUid: entry.studentUid || null,
      status: entry.status || "active",
      cefrGroup: band,
      lastSeenAt: nowIso
    }
  ]);
  const emailNorm = String(entry.email || "").trim().toLowerCase();
  const uidNorm = entry.studentUid ? String(entry.studentUid).trim() : null;
  const gNorm = entry.googleUserId ? String(entry.googleUserId).trim() : null;
  return baseMerged.map((item) => {
    const isMatch =
      (emailNorm && item.email && item.email === emailNorm) ||
      (uidNorm && item.studentUid && item.studentUid === uidNorm) ||
      (gNorm && item.googleUserId && item.googleUserId === gNorm);
    if (!isMatch) return item;
    return {
      ...item,
      cefrGroup: band,
      ...(entry.cefrProfile ? { cefrProfile: entry.cefrProfile } : {}),
      cefrAssessedAt: band ? nowIso : null
    };
  });
}

export function resolveTargetedClassroomAssignees(studentRoster, targetCefrGroup) {
  const band = normalizeCefrBand(targetCefrGroup);
  if (!band) {
    return { targeted: false, targetCefrGroup: null, matchedStudents: [], googleUserIds: [], missingGoogleIdCount: 0 };
  }
  const list = Array.isArray(studentRoster) ? studentRoster : [];
  const matchedStudents = list.filter(
    (s) => s?.status !== "removed" && normalizeCefrBand(s?.cefrGroup) === band
  );
  const seen = new Set();
  const googleUserIds = [];
  let missingGoogleIdCount = 0;
  for (const s of matchedStudents) {
    const gid = s?.googleUserId ? String(s.googleUserId).trim() : "";
    if (gid) {
      if (!seen.has(gid)) {
        seen.add(gid);
        googleUserIds.push(gid);
      }
    } else {
      missingGoogleIdCount++;
    }
  }
  return {
    targeted: true,
    targetCefrGroup: band,
    matchedStudents,
    googleUserIds,
    missingGoogleIdCount
  };
}

function mergeStudentRoster(existingRoster, incomingEntries) {
  const existing = Array.isArray(existingRoster) ? existingRoster : [];
  const merged = existing.map((item) => ({
    googleUserId: item?.googleUserId ? String(item.googleUserId).trim() : null,
    email: String(item?.email || "").trim().toLowerCase(),
    name: String(item?.name || "").trim(),
    studentUid: item?.studentUid ? String(item.studentUid).trim() : null,
    status: item?.status ? String(item.status).trim() : "active",
    cefrGroup: item?.cefrGroup ? String(item.cefrGroup).trim() : null,
    ...(item?.cefrProfile ? { cefrProfile: item.cefrProfile } : {}),
    ...(item?.cefrAssessedAt ? { cefrAssessedAt: item.cefrAssessedAt } : {}),
    lastSeenAt: item?.lastSeenAt || null
  }));

  for (const raw of Array.isArray(incomingEntries) ? incomingEntries : []) {
    const email = String(raw?.email || "").trim().toLowerCase();
    const googleUserId = raw?.googleUserId ? String(raw.googleUserId).trim() : null;
    const studentUid = raw?.studentUid ? String(raw.studentUid).trim() : null;
    const name = String(raw?.name || "").trim();
    const status = raw?.status ? String(raw.status).trim() : null;
    const cefrGroup = raw?.cefrGroup ? String(raw.cefrGroup).trim() : null;
    const lastSeenAt = raw?.lastSeenAt || null;

    if (!email && !googleUserId && !studentUid) continue;

    const idx = merged.findIndex(
      (m) =>
        (email && m.email && m.email === email) ||
        (googleUserId && m.googleUserId && m.googleUserId === googleUserId) ||
        (studentUid && m.studentUid && m.studentUid === studentUid)
    );

    if (idx >= 0) {
      const cur = merged[idx];
      merged[idx] = {
        googleUserId: googleUserId || cur.googleUserId || null,
        email: email || cur.email || "",
        name: name || cur.name || email || "Student",
        studentUid: studentUid || cur.studentUid || null,
        status: status || cur.status || "active",
        cefrGroup: cefrGroup || cur.cefrGroup || null,
        lastSeenAt: lastSeenAt || cur.lastSeenAt || null
      };
    } else {
      merged.push({
        googleUserId,
        email,
        name: name || email || "Student",
        studentUid,
        status: status || "active",
        cefrGroup,
        lastSeenAt
      });
    }
  }

  merged.sort((a, b) => (a.name || a.email || "").localeCompare(b.name || b.email || ""));
  return merged;
}

/**
 * Diffs our Firestore studentRoster against Google Classroom's authoritative active list:
 * - Active Classroom students stay in active studentRoster (preserving studentUid, cefrGroup, lastSeenAt).
 * - Pre-enrolled students not yet in Classroom (status === "pre_enrolled" && !googleUserId) stay in studentRoster.
 * - Previously active Classroom students dropped from Google Classroom move to removedStudents (with removedAt),
 *   strictly preserving their users/{uid} web-app account and historical COURSE/{id}/submissions/*.
 */
export function reconcileAuthoritativeRoster(existingRoster, classroomStudents, existingRemoved = []) {
  const activeExisting = Array.isArray(existingRoster) ? existingRoster : [];
  const removedPool = Array.isArray(existingRemoved) ? [...existingRemoved] : [];
  const remoteList = Array.isArray(classroomStudents) ? classroomStudents : [];
  const nowIso = new Date().toISOString();

  const remoteByEmail = new Map();
  const remoteByGid = new Map();
  for (const s of remoteList) {
    const email = String(s?.email || "").trim().toLowerCase();
    const gid = s?.googleUserId ? String(s.googleUserId).trim() : null;
    if (email) remoteByEmail.set(email, s);
    if (gid) remoteByGid.set(gid, s);
  }

  const nextActive = [];
  const seenEmails = new Set();
  const seenGids = new Set();
  const newlyRemoved = [];

  // 1. Keep pre-enrolled students; archive active Classroom students no longer in remoteList
  for (const item of activeExisting) {
    const email = String(item?.email || "").trim().toLowerCase();
    const gid = item?.googleUserId ? String(item.googleUserId).trim() : null;
    const remoteMatch = (gid && remoteByGid.get(gid)) || (email && remoteByEmail.get(email)) || null;

    if (remoteMatch) {
      const mergedItem = {
        googleUserId: remoteMatch.googleUserId || gid || null,
        email: String(remoteMatch.email || email).trim().toLowerCase(),
        name: String(remoteMatch.name || item.name || email || "Student").trim(),
        studentUid: item.studentUid || null,
        status: "active",
        cefrGroup: item.cefrGroup || null,
        lastSeenAt: item.lastSeenAt || null
      };
      nextActive.push(mergedItem);
      if (mergedItem.email) seenEmails.add(mergedItem.email);
      if (mergedItem.googleUserId) seenGids.add(mergedItem.googleUserId);
    } else if (item.status === "pre_enrolled" && !gid) {
      nextActive.push({
        googleUserId: null,
        email,
        name: String(item.name || email || "Student").trim(),
        studentUid: item.studentUid || null,
        status: "pre_enrolled",
        cefrGroup: item.cefrGroup || null,
        lastSeenAt: item.lastSeenAt || null
      });
      if (email) seenEmails.add(email);
    } else {
      const archived = {
        googleUserId: gid,
        email,
        name: String(item.name || email || "Student").trim(),
        studentUid: item.studentUid || null,
        cefrGroup: item.cefrGroup || null,
        lastSeenAt: item.lastSeenAt || null,
        removedAt: nowIso
      };
      newlyRemoved.push(archived);
    }
  }

  // 2. Add brand-new (or re-joined) remote Classroom students, restoring metadata if they were previously archived
  const remainingRemoved = removedPool.filter((rem) => {
    const remEmail = String(rem?.email || "").trim().toLowerCase();
    const remGid = rem?.googleUserId ? String(rem.googleUserId).trim() : null;
    const rejoined = (remGid && remoteByGid.has(remGid)) || (remEmail && remoteByEmail.has(remEmail));
    return !rejoined;
  });

  for (const s of remoteList) {
    const email = String(s?.email || "").trim().toLowerCase();
    const gid = s?.googleUserId ? String(s.googleUserId).trim() : null;
    if ((gid && seenGids.has(gid)) || (email && seenEmails.has(email))) continue;
    const prevRemoved = removedPool.find(
      (r) =>
        (gid && r?.googleUserId && String(r.googleUserId).trim() === gid) ||
        (email && r?.email && String(r.email).trim().toLowerCase() === email)
    );
    nextActive.push({
      googleUserId: gid,
      email,
      name: String(s?.name || prevRemoved?.name || email || "Student").trim(),
      studentUid: prevRemoved?.studentUid || null,
      status: "active",
      cefrGroup: prevRemoved?.cefrGroup || null,
      lastSeenAt: prevRemoved?.lastSeenAt || null
    });
    if (email) seenEmails.add(email);
    if (gid) seenGids.add(gid);
  }

  // Merge newlyRemoved into remainingRemoved without duplicates
  const nextRemoved = [...remainingRemoved];
  for (const nr of newlyRemoved) {
    const dupIdx = nextRemoved.findIndex(
      (r) =>
        (nr.googleUserId && r.googleUserId === nr.googleUserId) ||
        (nr.email && r.email === nr.email)
    );
    if (dupIdx >= 0) nextRemoved[dupIdx] = nr;
    else nextRemoved.push(nr);
  }

  nextActive.sort((a, b) => (a.name || a.email || "").localeCompare(b.name || b.email || ""));
  return { studentRoster: nextActive, removedStudents: nextRemoved, newlyRemovedCount: newlyRemoved.length };
}

/**
 * Ensures every student email on a teacher's roster becomes a full AI Learning web-app member
 * (Firebase Auth user + Firestore users/{uid} document) without duplicating existing accounts
 * or overwriting existing teacher/admin roles.
 */
export async function provisionRosterStudentsAsMembers(
  rosterEntries,
  { firestoreCourseId = null, teacherUid = null, authOverride = null, dbOverride = null } = {}
) {
  const list = Array.isArray(rosterEntries) ? rosterEntries.map((r) => ({ ...r })) : [];
  if (!list.length) return { roster: list, provisionedCount: 0, linkedExistingCount: 0 };

  const authApi = authOverride || getAuth();
  const firestoreDb = dbOverride || db;
  let provisionedCount = 0;
  let linkedExistingCount = 0;

  for (const entry of list) {
    const email = String(entry?.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) continue;

    try {
      let uid = entry.studentUid ? String(entry.studentUid).trim() : null;
      let isNewUser = false;

      if (!uid) {
        try {
          const existingAuth = await authApi.getUserByEmail(email);
          uid = existingAuth.uid;
          linkedExistingCount++;
        } catch (lookupErr) {
          const code = String(lookupErr?.code || "");
          if (code === "auth/user-not-found" || /user-not-found|no user record/i.test(String(lookupErr?.message || ""))) {
            const created = await authApi.createUser({
              email,
              displayName: String(entry.name || email.split("@")[0]).trim(),
              emailVerified: false
            });
            uid = created.uid;
            isNewUser = true;
            provisionedCount++;
          } else {
            throw lookupErr;
          }
        }
      }

      if (!uid) continue;
      entry.studentUid = uid;

      const userRef = firestoreDb.collection("users").doc(uid);
      if (isNewUser) {
        const emailHash = crypto.createHash("sha256").update(email).digest("hex");
        await userRef.set(
          {
            email,
            emailHash,
            isDisposableEmail: false,
            displayName: String(entry.name || email.split("@")[0]).trim(),
            authProvider: "pre_provisioned",
            role: "student",
            accountStatus: "pre_provisioned",
            enrolledCourseIds: firestoreCourseId ? [firestoreCourseId] : [],
            invitedByTeacherUid: teacherUid || null,
            currency: "USD",
            displayCurrency: "USD",
            currentBalance: 0,
            lessonsCreatedCount: 0,
            uiLanguage: "en",
            nativeLanguage: null,
            preferredTheme: "dark",
            soundEnabled: true,
            marketingConsent: false,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        );
      } else if (firestoreCourseId) {
        await userRef.set(
          {
            enrolledCourseIds: FieldValue.arrayUnion(firestoreCourseId),
            updatedAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        );
      }
    } catch (err) {
      functions.logger.warn(`provisionRosterStudentsAsMembers skipped for ${email}:`, err.message);
    }
  }

  return { roster: list, provisionedCount, linkedExistingCount };
}

async function fetchClassroomStudents(classroom, classroomCourseId) {
  const out = [];
  let pageToken = undefined;
  let pages = 0;

  do {
    const res = await classroom.courses.students.list({
      courseId: classroomCourseId,
      pageSize: 100,
      ...(pageToken ? { pageToken } : {})
    });
    for (const s of res.data?.students || []) {
      const email = String(s.profile?.emailAddress || "").trim().toLowerCase();
      const fullName = String(s.profile?.name?.fullName || email || "Student").trim();
      out.push({
        googleUserId: s.userId ? String(s.userId).trim() : null,
        email,
        name: fullName
      });
    }
    pageToken = res.data?.nextPageToken || undefined;
    pages++;
  } while (pageToken && pages < 5);

  return out;
}

function buildClassroomClient(accessToken) {
  const authClient = new google.auth.OAuth2();
  authClient.setCredentials({ access_token: accessToken });
  return google.classroom({ version: "v1", auth: authClient });
}

function getAttemptBeaconSecret() {
  return String(
    process.env.CLASSROOM_TOKEN_SECRET ||
    process.env.FIREBASE_CONFIG ||
    "ai-learning-attempt-fallback"
  );
}

export function signAttemptBeaconToken(attemptId, studentUid, { lessonId = null, classroomCourseId = null, ttlMs = 6 * 60 * 60 * 1000 } = {}) {
  const payloadObj = {
    a: String(attemptId || ""),
    u: String(studentUid || ""),
    l: lessonId ? String(lessonId) : null,
    c: classroomCourseId ? String(classroomCourseId) : null,
    exp: Date.now() + Math.max(60000, Number(ttlMs) || 6 * 60 * 60 * 1000)
  };
  const encoded = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getAttemptBeaconSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyAttemptBeaconToken(tokenStr, { expectedLessonId = null } = {}) {
  if (typeof tokenStr !== "string") return null;
  const parts = tokenStr.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac("sha256", getAttemptBeaconSecret())
    .update(encoded)
    .digest("base64url");
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed || !parsed.a || !parsed.u || !parsed.exp || Date.now() > Number(parsed.exp)) {
      return null;
    }
    if (expectedLessonId && parsed.l && String(parsed.l) !== String(expectedLessonId)) {
      return null;
    }
    return {
      attemptId: String(parsed.a),
      studentUid: String(parsed.u),
      lessonId: parsed.l ? String(parsed.l) : null,
      classroomCourseId: parsed.c ? String(parsed.c) : null,
      exp: Number(parsed.exp)
    };
  } catch (_) {
    return null;
  }
}

export function computeServer8020Score({ firstAttemptMasteryPct = 0, sequentialConformityPct = 100 } = {}) {
  const m = Math.max(0, Math.min(100, Number(firstAttemptMasteryPct) || 0));
  const c = Math.max(0, Math.min(100, Number(sequentialConformityPct) || 0));
  return Math.round(m * 0.9 + c * 0.1);
}

function getOAuthCredentials() {
  const clientId = String(
    process.env.CLASSROOM_CLIENT_ID ||
    process.env.GOOGLE_CLIENT_ID ||
    "190391960875-g53jhbjrkbp0u42bg7bb9trufjjbmk1d.apps.googleusercontent.com"
  ).trim();
  const clientSecret = String(
    process.env.CLASSROOM_CLIENT_SECRET ||
    process.env.GOOGLE_CLIENT_SECRET ||
    ""
  ).trim();
  return { clientId, clientSecret };
}

/**
 * Returns an authorized Google Classroom client for a teacher, automatically
 * exchanging a stored OAuth refresh_token whenever the short-lived accessToken is missing or stale.
 */
export async function getAuthorizedClassroomClient(teacherUid, explicitAccessToken = null) {
  if (explicitAccessToken && String(explicitAccessToken).trim()) {
    return { classroom: buildClassroomClient(String(explicitAccessToken).trim()), accessToken: String(explicitAccessToken).trim() };
  }
  if (!teacherUid) return null;

  const privRef = db.collection("users").doc(teacherUid).collection("private").doc("classroom");
  const snap = await privRef.get();
  if (!snap.exists) return null;
  const d = snap.data() || {};
  const now = Date.now();
  const cachedToken = String(d.accessToken || "").trim();
  const expiresAtMs = Number(d.expiresAtMs || 0);

  if (cachedToken && (!expiresAtMs || now < expiresAtMs - 60000)) {
    return { classroom: buildClassroomClient(cachedToken), accessToken: cachedToken };
  }

  const rawStoredRefresh = String(d.refreshToken || "").trim();
  const decryptedRefresh = rawStoredRefresh
    ? (decryptClassroomToken(rawStoredRefresh)?.refreshToken || rawStoredRefresh)
    : "";
  const refreshToken = String(decryptedRefresh || "").trim();
  const { clientId, clientSecret } = getOAuthCredentials();
  if (!refreshToken || !clientId || !clientSecret) {
    return cachedToken ? { classroom: buildClassroomClient(cachedToken), accessToken: cachedToken } : null;
  }

  const oauth2 = new google.auth.OAuth2(clientId, clientSecret, "postmessage");
  oauth2.setCredentials({ refresh_token: refreshToken });
  const refreshed = await oauth2.refreshAccessToken();
  const creds = refreshed?.credentials || {};
  if (!creds.access_token) return null;

  await privRef.set(
    {
      accessToken: creds.access_token,
      expiresAtMs: Number(creds.expiry_date || now + 55 * 60 * 1000),
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  return { classroom: google.classroom({ version: "v1", auth: oauth2 }), accessToken: creds.access_token };
}

/**
 * Exchanges a Google Identity Services authorization code (initCodeClient)
 * for an offline refresh_token stored exclusively in Admin-only private subcollection.
 */
export const exchangeClassroomAuthCode = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Teacher sign-in required.");
  }
  const code = String(data?.code || "").trim();
  if (!code) {
    throw new functions.https.HttpsError("invalid-argument", "Authorization code is required.");
  }

  const { clientId, clientSecret } = getOAuthCredentials();
  if (!clientSecret) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "Server configuration missing CLASSROOM_CLIENT_SECRET for offline code exchange."
    );
  }

  const oauth2 = new google.auth.OAuth2(clientId, clientSecret, "postmessage");
  const { tokens } = await oauth2.getToken(code);
  const patch = {
    updatedAt: FieldValue.serverTimestamp()
  };
  if (tokens.access_token) patch.accessToken = tokens.access_token;
  if (tokens.refresh_token) {
    patch.refreshToken = encryptClassroomToken({ refreshToken: tokens.refresh_token });
  }
  if (tokens.expiry_date) patch.expiresAtMs = Number(tokens.expiry_date);
  if (tokens.scope) patch.scope = String(tokens.scope);

  await db
    .collection("users")
    .doc(context.auth.uid)
    .collection("private")
    .doc("classroom")
    .set(patch, { merge: true });

  return {
    success: true,
    hasRefreshToken: Boolean(tokens.refresh_token),
    expiresAtMs: Number(tokens.expiry_date || Date.now() + 55 * 60 * 1000)
  };
});

export const publishLessonToClassroom = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Teacher sign-in required.");
  }

  const uid = context.auth.uid;
  const isAdmin = context.auth.token.admin === true;
  const lessonId = String(data?.lessonId || "").trim();
  const firestoreCourseId = String(data?.firestoreCourseId || "").trim();
  const accessToken = String(data?.accessToken || "").trim();

  if (!firestoreCourseId) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "A saved Course is required to publish to Google Classroom."
    );
  }
  if (!lessonId || !accessToken) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "lessonId and Google Classroom accessToken are required."
    );
  }

  const lessonRef = db.collection("LESSON").doc(lessonId);
  const courseRef = db.collection("COURSE").doc(firestoreCourseId);
  const [lessonSnap, courseSnap] = await Promise.all([lessonRef.get(), courseRef.get()]);

  if (!lessonSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Lesson not found.");
  }
  if (!courseSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Course not found.");
  }

  const lesson = lessonSnap.data() || {};
  const courseData = courseSnap.data() || {};

  if (lesson.ownerUid !== uid && !isAdmin) {
    throw new functions.https.HttpsError("permission-denied", "You can only publish your own lessons.");
  }
  if (courseData.ownerUid !== uid && !isAdmin) {
    throw new functions.https.HttpsError("permission-denied", "You can only publish to your own Courses.");
  }

  if (!Array.isArray(courseData.lessonIds) || !courseData.lessonIds.includes(lessonId)) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "Attach this lesson to the Course before publishing to Google Classroom."
    );
  }

  // Duplicate Guard (Option A): return existing Course assignment without creating duplicates
  const existingAssign = courseData.classroomAssignments?.[lessonId];
  if (existingAssign?.courseWorkId) {
    return {
      success: true,
      alreadyPublished: true,
      firestoreCourseId,
      classroomCourseId: courseData.classroomCourseId || existingAssign.classroomCourseId || null,
      classroomCourseName: courseData.classroomCourseName || courseData.TITLE || "",
      classroomAlternateLink: courseData.classroomAlternateLink || null,
      ...existingAssign
    };
  }

  // Fail fast before any Classroom API calls if server token secret is missing
  getClassroomTokenKey();

  const classroom = buildClassroomClient(accessToken);

  try {
    let classroomCourseId = courseData.classroomCourseId ? String(courseData.classroomCourseId).trim() : null;
    let classroomCourseName = String(courseData.classroomCourseName || courseData.TITLE || "AI Learning Course").trim();
    let classroomAlternateLink = courseData.classroomAlternateLink || null;

    // Auto-create Google Classroom Class from COURSE.TITLE (no manual classroomCourseId override)
    if (!classroomCourseId) {
      const courseTitle = String(courseData.TITLE || "AI Learning Course").trim();
      const created = await classroom.courses.create({
        requestBody: {
          name: courseTitle,
          section: courseData.CEFR_LEVEL ? `CEFR ${courseData.CEFR_LEVEL} · AI Learning` : "AI Learning",
          descriptionHeading: courseTitle,
          description: courseData.DESCRIPTION || "Interactive ESL course powered by AI Learning.",
          ownerId: "me",
          // Google Classroom API requires PROVISIONED for non-admin personal/teacher accounts
          courseState: "PROVISIONED"
        }
      });
      classroomCourseId = created.data.id;
      classroomCourseName = created.data.name || courseTitle;
      classroomAlternateLink = created.data.alternateLink || null;

      // Attempt to immediately activate PROVISIONED class so students can join & assignments post cleanly
      if (created.data?.courseState === "PROVISIONED") {
        try {
          const activated = await classroom.courses.patch({
            id: classroomCourseId,
            updateMask: "courseState",
            requestBody: { courseState: "ACTIVE" }
          });
          if (activated.data?.alternateLink) {
            classroomAlternateLink = activated.data.alternateLink;
          }
        } catch (actErr) {
          functions.logger.warn(
            "Auto-activating PROVISIONED Classroom class skipped:",
            actErr.message
          );
        }
      }

      await courseRef.update({
        classroomCourseId,
        classroomCourseName,
        classroomAlternateLink,
        updatedAt: FieldValue.serverTimestamp()
      });
    }

    const assignKey = `a_${crypto.randomBytes(6).toString("hex")}`;
    const ct = encryptClassroomToken({
      c: firestoreCourseId,
      g: classroomCourseId,
      l: lessonId,
      k: assignKey
    });

    const reqOrigin = typeof data?.hostingOrigin === "string" ? data.hostingOrigin.trim().replace(/\/$/, "") : "";
    const safeOrigin = ALLOWED_ORIGIN_RE.test(reqOrigin)
      ? reqOrigin
      : HOSTING_ORIGIN;
    const sessionLink = `${safeOrigin}/session/${lessonId}?v=${lesson.payloadVersion || 1}&ct=${encodeURIComponent(ct)}`;

    // Pull & reconcile roster BEFORE creating courseWork so newly placed students have fresh googleUserIds
    let mergedRoster = Array.isArray(courseData.studentRoster) ? courseData.studentRoster : [];
    let removedStudents = Array.isArray(courseData.removedStudents) ? courseData.removedStudents : [];
    try {
      const classroomStudents = await fetchClassroomStudents(classroom, classroomCourseId);
      const reconciled = reconcileAuthoritativeRoster(mergedRoster, classroomStudents, removedStudents);
      const prov = await provisionRosterStudentsAsMembers(reconciled.studentRoster, {
        firestoreCourseId,
        teacherUid: uid
      });
      mergedRoster = prov.roster;
      removedStudents = reconciled.removedStudents;
    } catch (rosterErr) {
      functions.logger.warn("publishLessonToClassroom pre-publish roster sync skipped:", rosterErr.message);
    }

    // Determine whether to privately target a specific CEFR group inside a Mixed / Intake Course
    const rawTargetParam = String(data?.targetCefrGroup || "").trim().toUpperCase();
    const lessonBand = normalizeCefrBand(lesson.CEFR_LEVEL);
    const isMixedIntakeCourse = !String(courseData.CEFR_LEVEL || "").trim();
    const rosterSummary = summarizeRosterCefrGroups(mergedRoster);

    let effectiveTargetCefr = null;
    if (rawTargetParam && rawTargetParam !== "ALL") {
      effectiveTargetCefr = normalizeCefrBand(rawTargetParam);
    } else if (!rawTargetParam && isMixedIntakeCourse && lessonBand && rosterSummary.counts[lessonBand] > 0) {
      effectiveTargetCefr = lessonBand;
    }

    const targeting = resolveTargetedClassroomAssignees(mergedRoster, effectiveTargetCefr);
    if (targeting.targeted && targeting.googleUserIds.length === 0) {
      if (rawTargetParam && rawTargetParam !== "ALL") {
        throw new functions.https.HttpsError(
          "failed-precondition",
          targeting.matchedStudents.length > 0
            ? `Students in the ${targeting.targetCefrGroup} group haven't joined your Google Classroom class yet. Have them join the class first, then publish again.`
            : `No enrolled Google Classroom students are in the ${targeting.targetCefrGroup} group yet.`
        );
      }
      // Auto-targeting had no Google Classroom userIds yet; gracefully publish to ALL_STUDENTS
      effectiveTargetCefr = null;
    }

    const useIndividualStudents = Boolean(effectiveTargetCefr && targeting.googleUserIds.length > 0);
    const cwBody = {
      title: lesson.TITLE || "Interactive ESL Lesson",
      description: `Complete the interactive AI Learning activities for "${lesson.THEME || ""}"${lesson.learningPointName ? ` (${lesson.learningPointName})` : ""}. Your score will be automatically registered with Google Classroom as you progress.`,
      workType: "ASSIGNMENT",
      state: "PUBLISHED",
      maxPoints: 100,
      materials: [{ link: { url: sessionLink, title: lesson.TITLE || "Open Interactive Lesson" } }],
      ...(useIndividualStudents
        ? {
            assigneeMode: "INDIVIDUAL_STUDENTS",
            individualStudentsOptions: { studentIds: targeting.googleUserIds }
          }
        : { assigneeMode: "ALL_STUDENTS" })
    };

    let cw;
    try {
      cw = await classroom.courses.courseWork.create({
        courseId: classroomCourseId,
        requestBody: cwBody
      });
    } catch (cwErr) {
      if (isClassroomNotFoundError(cwErr)) {
        await courseRef.update({
          classroomCourseId: FieldValue.delete(),
          classroomCourseName: FieldValue.delete(),
          classroomAlternateLink: FieldValue.delete(),
          classroomAssignments: {},
          updatedAt: FieldValue.serverTimestamp()
        });
        throw new functions.https.HttpsError(
          "failed-precondition",
          "That Google Classroom class was deleted. This Course has been returned to unsynced (Amber) — click the Classroom icon again to create a new class."
        );
      }
      const msg = String(cwErr?.message || "");
      if (/CourseNotActive|PROVISIONED|not active/i.test(msg)) {
        throw new functions.https.HttpsError(
          "failed-precondition",
          `Google Classroom created "${classroomCourseName}" in Provisioned state. Open the class in Google Classroom, click "Accept", then click Publish again.`
        );
      }
      throw cwErr;
    }

    const assignmentEntry = {
      assignKey,
      classroomCourseId,
      courseWorkId: cw.data.id,
      alternateLink: cw.data.alternateLink || null,
      assigneeMode: useIndividualStudents ? "INDIVIDUAL_STUDENTS" : "ALL_STUDENTS",
      targetCefrGroup: useIndividualStudents ? effectiveTargetCefr : null,
      targetedStudentCount: useIndividualStudents ? targeting.googleUserIds.length : mergedRoster.length,
      publishedAt: new Date().toISOString()
    };
    const rosterCount = mergedRoster.length;

    // Save assignment strictly onto COURSE/{firestoreCourseId} (never onto LESSON!)
    await courseRef.update({
      classroomCourseId,
      classroomCourseName,
      classroomAlternateLink,
      [`classroomAssignments.${lessonId}`]: assignmentEntry,
      studentRoster: mergedRoster,
      removedStudents,
      updatedAt: FieldValue.serverTimestamp()
    });

    // Store teacher's Classroom token in server-only private subcollection
    await db
      .collection("users")
      .doc(uid)
      .collection("private")
      .doc("classroom")
      .set(
        {
          accessToken,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );

    return {
      success: true,
      alreadyPublished: false,
      firestoreCourseId,
      classroomCourseId,
      classroomCourseName,
      classroomAlternateLink,
      courseWorkId: cw.data.id,
      alternateLink: cw.data.alternateLink || null,
      assigneeMode: assignmentEntry.assigneeMode,
      targetCefrGroup: assignmentEntry.targetCefrGroup,
      targetedStudentCount: assignmentEntry.targetedStudentCount,
      assignKey,
      rosterCount
    };
  } catch (err) {
    if (err instanceof functions.https.HttpsError) throw err;
    functions.logger.error("publishLessonToClassroom failed:", err);
    throw new functions.https.HttpsError("internal", `Google Classroom publish failed: ${err.message}`);
  }
});

export const verifyClassroomBeforeRemoval = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Teacher sign-in required.");
  }

  const uid = context.auth.uid;
  const isAdmin = context.auth.token.admin === true;
  const firestoreCourseId = String(data?.firestoreCourseId || "").trim();
  const lessonId = data?.lessonId ? String(data.lessonId).trim() : null;
  const accessToken = String(data?.accessToken || "").trim();

  if (!firestoreCourseId) {
    throw new functions.https.HttpsError("invalid-argument", "firestoreCourseId is required.");
  }

  const courseRef = db.collection("COURSE").doc(firestoreCourseId);
  const courseSnap = await courseRef.get();
  if (!courseSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Course not found.");
  }

  const courseData = courseSnap.data() || {};
  if (courseData.ownerUid !== uid && !isAdmin) {
    throw new functions.https.HttpsError("permission-denied", "You can only manage your own Courses.");
  }

  // Case A: Detaching a single lesson from a Course
  if (lessonId) {
    const assign = courseData.classroomAssignments?.[lessonId];
    if (!assign?.courseWorkId) {
      return { canRemove: true, reason: "not_published" };
    }
    if (!accessToken) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Google Classroom accessToken is required to verify assignment status."
      );
    }

    const classroom = buildClassroomClient(accessToken);
    const targetCourseId = assign.classroomCourseId || courseData.classroomCourseId;

    try {
      const res = await classroom.courses.courseWork.get({
        courseId: targetCourseId,
        id: assign.courseWorkId
      });
      if (res.data?.state === "DELETED") {
        await courseRef.update({
          [`classroomAssignments.${lessonId}`]: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp()
        });
        return { canRemove: true, cleanedStale: true };
      }
      return {
        canRemove: false,
        reason: "assignment_exists",
        alternateLink: assign.alternateLink || res.data?.alternateLink || null,
        message:
          "This lesson still has an active assignment in Google Classroom. Please delete the assignment in Google Classroom first before detaching."
      };
    } catch (err) {
      if (isClassroomNotFoundError(err)) {
        await courseRef.update({
          [`classroomAssignments.${lessonId}`]: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp()
        });
        return { canRemove: true, cleanedStale: true };
      }
      functions.logger.error("verifyClassroomBeforeRemoval (lesson) failed:", err);
      throw new functions.https.HttpsError("internal", `Could not verify Classroom assignment: ${err.message}`);
    }
  }

  // Case B: Deleting an entire Course
  if (!courseData.classroomCourseId) {
    return { canRemove: true, reason: "not_linked" };
  }
  if (!accessToken) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "Google Classroom accessToken is required to verify Class status."
    );
  }

  const classroom = buildClassroomClient(accessToken);
  const unlinkDeletedClass = async () => {
    await courseRef.update({
      classroomCourseId: FieldValue.delete(),
      classroomCourseName: FieldValue.delete(),
      classroomAlternateLink: FieldValue.delete(),
      classroomAssignments: {},
      updatedAt: FieldValue.serverTimestamp()
    });
  };
  try {
    const res = await classroom.courses.get({ id: courseData.classroomCourseId });
    if (res.data?.courseState === "DELETED") {
      await unlinkDeletedClass();
      return { canRemove: true, cleanedStale: true };
    }
    return {
      canRemove: false,
      reason: "course_exists",
      courseState: res.data?.courseState || "ACTIVE",
      alternateLink: courseData.classroomAlternateLink || res.data?.alternateLink || null,
      message: `This Course's Google Classroom Class still exists (${res.data?.courseState || "ACTIVE"}). Please archive and delete the Class in Google Classroom first before deleting this Course.`
    };
  } catch (err) {
    if (isClassroomNotFoundError(err)) {
      await unlinkDeletedClass();
      return { canRemove: true, cleanedStale: true };
    }
    functions.logger.error("verifyClassroomBeforeRemoval (course) failed:", err);
    throw new functions.https.HttpsError("internal", `Could not verify Classroom Class: ${err.message}`);
  }
});

export const syncCourseClassroomRoster = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Teacher sign-in required.");
  }

  const uid = context.auth.uid;
  const isAdmin = context.auth.token.admin === true;
  const firestoreCourseId = String(data?.firestoreCourseId || "").trim();
  let accessToken = String(data?.accessToken || "").trim();

  if (!firestoreCourseId) {
    throw new functions.https.HttpsError("invalid-argument", "firestoreCourseId is required.");
  }

  const courseRef = db.collection("COURSE").doc(firestoreCourseId);
  const privateClassroomRef = db.collection("users").doc(uid).collection("private").doc("classroom");
  const [courseSnap, privateSnap] = await Promise.all([
    courseRef.get(),
    accessToken ? Promise.resolve(null) : privateClassroomRef.get()
  ]);

  if (!courseSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Course not found.");
  }

  const courseData = courseSnap.data() || {};
  if (courseData.ownerUid !== uid && !isAdmin) {
    throw new functions.https.HttpsError("permission-denied", "You can only sync your own Courses.");
  }

  const classroomCourseId = courseData.classroomCourseId ? String(courseData.classroomCourseId).trim() : null;
  if (!classroomCourseId) {
    return { success: true, status: "not_linked" };
  }

  const classroomClientRes = await getAuthorizedClassroomClient(uid, accessToken).catch(() => null);
  if (!classroomClientRes) {
    return { success: false, status: "token_expired" };
  }
  accessToken = classroomClientRes.accessToken;
  const classroom = classroomClientRes.classroom;

  const unlinkDeletedCourse = async () => {
    await courseRef.update({
      classroomCourseId: FieldValue.delete(),
      classroomCourseName: FieldValue.delete(),
      classroomAlternateLink: FieldValue.delete(),
      classroomAssignments: {},
      updatedAt: FieldValue.serverTimestamp()
    });
    return { success: true, status: "course_deleted" };
  };

  try {
    let courseRes;
    try {
      courseRes = await classroom.courses.get({ id: classroomCourseId });
    } catch (getErr) {
      if (isClassroomNotFoundError(getErr)) {
        return await unlinkDeletedCourse();
      }
      if (isClassroomAuthError(getErr)) {
        return { success: false, status: "token_expired" };
      }
      throw getErr;
    }

    if (courseRes.data?.courseState === "DELETED") {
      return await unlinkDeletedCourse();
    }

    const [classroomStudents, activeCourseWorkIds] = await Promise.all([
      fetchClassroomStudents(classroom, classroomCourseId).catch((stErr) => {
        if (isClassroomAuthError(stErr)) throw stErr;
        functions.logger.warn("fetchClassroomStudents skipped during reconcile:", stErr.message);
        return null;
      }),
      fetchActiveCourseWorkIds(classroom, classroomCourseId).catch((cwErr) => {
        if (isClassroomAuthError(cwErr)) throw cwErr;
        functions.logger.warn("fetchActiveCourseWorkIds skipped during reconcile:", cwErr.message);
        return null;
      })
    ]);

    const remoteClassName = String(courseRes.data?.name || "").trim();
    const localTitle = String(courseData.TITLE || "").trim();
    const nameMismatch = Boolean(remoteClassName && localTitle && remoteClassName !== localTitle);

    // Reconcile deleted Google Classroom assignments -> remove from classroomAssignments & detach from Course lessonIds
    const existingAssignments =
      courseData.classroomAssignments && typeof courseData.classroomAssignments === "object"
        ? { ...courseData.classroomAssignments }
        : {};
    let nextLessonIds = Array.isArray(courseData.lessonIds) ? [...courseData.lessonIds] : [];
    const removedLessonIds = [];

    if (activeCourseWorkIds instanceof Set) {
      for (const [lid, assign] of Object.entries(existingAssignments)) {
        const cwId = assign?.courseWorkId ? String(assign.courseWorkId).trim() : null;
        if (cwId && !activeCourseWorkIds.has(cwId)) {
          delete existingAssignments[lid];
          removedLessonIds.push(lid);
        }
      }
      if (removedLessonIds.length) {
        const removedSet = new Set(removedLessonIds);
        nextLessonIds = nextLessonIds.filter((lid) => !removedSet.has(lid));
      }
    }

    let studentRoster = Array.isArray(courseData.studentRoster) ? courseData.studentRoster : [];
    let removedStudents = Array.isArray(courseData.removedStudents) ? courseData.removedStudents : [];
    if (Array.isArray(classroomStudents)) {
      const reconciled = reconcileAuthoritativeRoster(studentRoster, classroomStudents, removedStudents);
      const prov = await provisionRosterStudentsAsMembers(reconciled.studentRoster, {
        firestoreCourseId,
        teacherUid: courseData.ownerUid || uid
      });
      studentRoster = prov.roster;
      removedStudents = reconciled.removedStudents;
    }
    const rosterCount = studentRoster.length;

    const patch = {
      classroomCourseName: remoteClassName || courseData.classroomCourseName || localTitle,
      classroomAlternateLink: courseRes.data?.alternateLink || courseData.classroomAlternateLink || null,
      studentRoster,
      removedStudents,
      rosterSyncedAt: new Date().toISOString(),
      updatedAt: FieldValue.serverTimestamp()
    };
    if (removedLessonIds.length) {
      patch.classroomAssignments = existingAssignments;
      patch.lessonIds = nextLessonIds;
    }

    await courseRef.update(patch);

    if (data?.accessToken) {
      await privateClassroomRef.set(
        {
          accessToken,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
    }

    // Automatically push any locally saved submissions whose Google Classroom sync was previously pending
    let pushedPendingGradesCount = 0;
    try {
      const pendingSnap = await courseRef
        .collection("submissions")
        .where("classroomSynced", "==", false)
        .get();
      if (!pendingSnap.empty) {
        const mergedCourseData = {
          ...courseData,
          ownerUid: courseData.ownerUid || uid,
          studentRoster,
          classroomAssignments: existingAssignments
        };
        for (const subDoc of pendingSnap.docs) {
          const s = subDoc.data() || {};
          const lid = String(s.lessonId || "").trim();
          const cwId = String(s.courseWorkId || existingAssignments?.[lid]?.courseWorkId || "").trim();
          const email = String(s.studentEmail || "").trim().toLowerCase();
          if (!cwId || !email) continue;
          const scoreVal = Math.round(
            Number(
              typeof s.officialFirstScore === "number"
                ? s.officialFirstScore
                : (s.combinedScore ?? s.overallScore ?? 0)
            )
          );
          const pushRes = await syncScoreToGoogleClassroom({
            courseData: mergedCourseData,
            classroomCourseId,
            courseWorkId: cwId,
            studentUid: s.studentUid || null,
            studentEmail: email,
            combinedScore: scoreVal,
            classroomClientOverride: classroom
          });
          if (pushRes.classroomSynced) {
            pushedPendingGradesCount += 1;
            const syncPatch = {
              classroomSynced: true,
              classroomNote: pushRes.classroomNote,
              classroomSyncedAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp()
            };
            await subDoc.ref.set(syncPatch, { merge: true });
            if (lid && s.studentUid) {
              await db
                .collection("LESSON")
                .doc(lid)
                .collection("submissions")
                .doc(s.studentUid)
                .set(syncPatch, { merge: true })
                .catch(() => {});
            }
          }
        }
      }
    } catch (pushErr) {
      functions.logger.warn("Pending Classroom grade push skipped:", pushErr.message);
    }

    return {
      success: true,
      status: "synced",
      courseState: courseRes.data?.courseState || "ACTIVE",
      removedLessonIds,
      lessonIds: nextLessonIds,
      classroomAssignments: existingAssignments,
      rosterCount,
      studentRoster,
      remoteClassName,
      nameMismatch,
      pushedPendingGradesCount
    };
  } catch (err) {
    if (isClassroomNotFoundError(err)) {
      return await unlinkDeletedCourse();
    }
    if (isClassroomAuthError(err)) {
      return { success: false, status: "token_expired" };
    }
    if (err instanceof functions.https.HttpsError) throw err;
    functions.logger.error("syncCourseClassroomRoster failed:", err);
    throw new functions.https.HttpsError("internal", `Failed to sync Classroom roster: ${err.message}`);
  }
});

export async function syncScoreToGoogleClassroom({
  courseData,
  classroomCourseId,
  courseWorkId,
  studentUid = null,
  studentEmail = "",
  combinedScore = 0,
  classroomClientOverride = null
} = {}) {
  let classroomSynced = false;
  let classroomNote = "Saved to teacher lesson report.";
  const normEmail = String(studentEmail || "").trim().toLowerCase();

  if (!classroomCourseId || !courseWorkId || !normEmail || (!courseData?.ownerUid && !classroomClientOverride)) {
    return { classroomSynced, classroomNote };
  }

  try {
    const classroom = classroomClientOverride || (await getAuthorizedClassroomClient(courseData.ownerUid).catch(() => null))?.classroom || null;
    if (!classroom) {
      return { classroomSynced: false, classroomNote: "Saved locally; teacher Classroom authorization not found." };
    }

    let googleUserId =
      (Array.isArray(courseData?.studentRoster) ? courseData.studentRoster : []).find(
        (r) =>
          (normEmail && String(r?.email || "").toLowerCase() === normEmail) ||
          (studentUid && r?.studentUid === studentUid)
      )?.googleUserId || null;

    if (!googleUserId) {
      const studentsRes = await classroom.courses.students.list({
        courseId: classroomCourseId,
        pageSize: 100
      });
      const match = (studentsRes.data?.students || []).find(
        (s) => String(s.profile?.emailAddress || "").trim().toLowerCase() === normEmail
      );
      if (match?.userId) {
        googleUserId = String(match.userId).trim();
      }
    }

    if (!googleUserId) {
      return { classroomSynced: false, classroomNote: "Saved locally; student Google email not found on Classroom roster." };
    }

    const subsRes = await classroom.courses.courseWork.studentSubmissions.list({
      courseId: classroomCourseId,
      courseWorkId,
      userId: googleUserId
    });
    const submission = subsRes.data?.studentSubmissions?.[0];
    if (!submission?.id) {
      return { classroomSynced: false, classroomNote: "Saved locally; Classroom submission entry not yet initialized for this student." };
    }

    await classroom.courses.courseWork.studentSubmissions.patch({
      courseId: classroomCourseId,
      courseWorkId,
      id: submission.id,
      updateMask: "draftGrade,assignedGrade",
      requestBody: {
        draftGrade: combinedScore,
        assignedGrade: combinedScore
      }
    });
    classroomSynced = true;
    classroomNote = "Synced to Google Classroom gradebook.";
  } catch (clsErr) {
    functions.logger.warn(
      "Google Classroom grade patch skipped (token may need teacher refresh):",
      clsErr.message
    );
    classroomNote = "Saved locally; teacher may need to refresh Classroom authorization to push grades.";
  }

  return { classroomSynced, classroomNote };
}

export const submitLessonGradeToClassroom = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "Please sign in with your Google account to submit your score."
    );
  }

  const studentUid = context.auth.uid;
  const studentEmail = String(context.auth.token.email || "").trim().toLowerCase();
  const studentName = String(context.auth.token.name || studentEmail || "Student").trim();
  const lessonId = String(data?.lessonId || "").trim();
  const classroomToken = data?.classroomToken ? String(data.classroomToken).trim() : null;
  const autoGradedScorePct = Math.min(100, Math.max(0, Number(data?.autoGradedScorePct ?? 0)));
  const tabScores = data?.tabScores && typeof data.tabScores === "object" ? data.tabScores : {};
  const skillBreakdown = data?.skillBreakdown && typeof data.skillBreakdown === "object" ? data.skillBreakdown : null;
  const completedPct = Math.min(100, Math.max(0, Number(data?.completedPct ?? 0)));
  const autoSubmitted = Boolean(data?.autoSubmitted);

  if (!lessonId) {
    throw new functions.https.HttpsError("invalid-argument", "lessonId is required.");
  }

  const lessonSnap = await db.collection("LESSON").doc(lessonId).get();
  if (!lessonSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Lesson not found.");
  }

  let token = null;
  let courseRef = null;
  let courseData = null;
  let assignment = null;

  if (classroomToken) {
    token = decryptClassroomToken(classroomToken);
    if (!token || !token.c || !token.k || token.l !== lessonId) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Invalid or tampered Google Classroom assignment token."
      );
    }

    courseRef = db.collection("COURSE").doc(String(token.c));
    const courseSnap = await courseRef.get();
    if (!courseSnap.exists) {
      throw new functions.https.HttpsError("not-found", "Linked Course not found.");
    }
    courseData = courseSnap.data() || {};
    assignment = courseData.classroomAssignments?.[lessonId] || null;
    if (!assignment || assignment.assignKey !== token.k) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Classroom assignment token does not match an active Course assignment."
      );
    }

    // Zero-overhead student roster upsert (transactional merge preserves googleUserId and peer entries)
    try {
      await db.runTransaction(async (tx) => {
        const freshSnap = await tx.get(courseRef);
        if (!freshSnap.exists) return;
        const freshData = freshSnap.data() || {};
        const mergedRoster = mergeStudentRoster(freshData.studentRoster, [
          {
            studentUid,
            email: studentEmail,
            name: studentName,
            lastSeenAt: new Date().toISOString()
          }
        ]);
        tx.update(courseRef, {
          studentRoster: mergedRoster,
          updatedAt: FieldValue.serverTimestamp()
        });
        courseData = { ...freshData, studentRoster: mergedRoster };
      });
    } catch (rosterErr) {
      functions.logger.warn("Student roster upsert skipped:", rosterErr.message);
    }
  }

  const subRef = token
    ? db.collection("COURSE").doc(String(token.c)).collection("submissions").doc(`${lessonId}_${studentUid}`)
    : db.collection("LESSON").doc(lessonId).collection("submissions").doc(studentUid);

  const existingSubSnap = await subRef.get();
  const existingSub = existingSubSnap.exists ? existingSubSnap.data() || {} : {};

  // Check acoustic voice quiz score (saved on LESSON/{lessonId}/submissions/{studentUid})
  let acousticScore = typeof existingSub.overallScore === "number" ? existingSub.overallScore : null;
  if (acousticScore === null && token) {
    const lessonSubSnap = await db.collection("LESSON").doc(lessonId).collection("submissions").doc(studentUid).get();
    if (lessonSubSnap.exists && typeof lessonSubSnap.data()?.overallScore === "number") {
      acousticScore = lessonSubSnap.data().overallScore;
    }
  }

  const combinedScore =
    acousticScore !== null
      ? Math.round(autoGradedScorePct * 0.6 + acousticScore * 0.4)
      : Math.round(autoGradedScorePct);

  // Immutable 1st-Attempt Official Grade Lock
  if (existingSub.locked === true && typeof existingSub.officialFirstScore === "number") {
    await subRef.set(
      {
        latestScore: combinedScore,
        practiceReplayCount: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    return {
      success: true,
      alreadyLocked: true,
      officialFirstScore: existingSub.officialFirstScore,
      combinedScore: existingSub.officialFirstScore,
      classroomSynced: Boolean(existingSub.classroomSynced),
      classroomNote: `Practice Replay — your official 1st-attempt grade (${existingSub.officialFirstScore}%) is locked.`
    };
  }

  // First official submission
  const classroomCourseId = assignment?.classroomCourseId || courseData?.classroomCourseId || token?.g || null;
  const courseWorkId = assignment?.courseWorkId || null;

  const { classroomSynced, classroomNote } = await syncScoreToGoogleClassroom({
    courseData,
    classroomCourseId,
    courseWorkId,
    studentUid,
    studentEmail,
    combinedScore
  });

  await subRef.set(
    {
      firestoreCourseId: token?.c || null,
      lessonId,
      classroomCourseId,
      courseWorkId,
      studentUid,
      studentEmail,
      studentName,
      officialFirstScore: combinedScore,
      latestScore: combinedScore,
      autoGradedScorePct,
      combinedScore,
      tabScores,
      skillBreakdown,
      completedPct,
      autoSubmitted,
      locked: true,
      classroomSynced,
      classroomNote,
      firstSubmittedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  return {
    success: true,
    alreadyLocked: false,
    officialFirstScore: combinedScore,
    combinedScore,
    classroomSynced,
    classroomNote
  };
});

async function writeAttemptProgress({
  attemptId,
  studentUid,
  studentEmail,
  studentName,
  lessonId,
  classroomToken,
  autoGradedScorePct,
  firstAttemptMasteryPct,
  sequentialConformityPct,
  tabScores,
  skillBreakdown,
  completedPct
}) {
  let token = null;
  if (classroomToken) {
    token = decryptClassroomToken(classroomToken);
  }
  const attemptRef = db.collection("lessonAttempts").doc(attemptId);
  const subRef = token?.c
    ? db.collection("COURSE").doc(String(token.c)).collection("submissions").doc(`${lessonId}_${studentUid}`)
    : db.collection("LESSON").doc(lessonId).collection("submissions").doc(studentUid);

  const subSnap = await subRef.get();
  if (subSnap.exists && subSnap.data()?.locked === true) {
    return { locked: true };
  }

  const attemptSnap = await attemptRef.get();
  if (attemptSnap.exists && attemptSnap.data()?.locked === true) {
    return { locked: true };
  }

  const mPct = Number.isFinite(Number(firstAttemptMasteryPct)) ? Number(firstAttemptMasteryPct) : Number(autoGradedScorePct || 0);
  const cPct = Number.isFinite(Number(sequentialConformityPct)) ? Number(sequentialConformityPct) : 100;
  const computed8020 = computeServer8020Score({
    firstAttemptMasteryPct: mPct,
    sequentialConformityPct: cPct
  });

  await attemptRef.set(
    {
      attemptId,
      lessonId,
      studentUid,
      studentEmail: studentEmail || null,
      studentName: studentName || null,
      firestoreCourseId: token?.c || null,
      classroomCourseId: token?.g || null,
      classroomToken: classroomToken || null,
      status: "open",
      locked: false,
      firstAttemptMasteryPct: mPct,
      sequentialConformityPct: cPct,
      autoGradedScorePct: computed8020,
      tabScores: tabScores && typeof tabScores === "object" ? tabScores : {},
      skillBreakdown: skillBreakdown && typeof skillBreakdown === "object" ? skillBreakdown : null,
      completedPct: Math.min(100, Math.max(0, Number(completedPct || 0))),
      lastActivityAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  return { locked: false, autoGradedScorePct: computed8020 };
}

export const saveLessonProgressCheckpoint = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Sign-in is required.");
  }
  const studentUid = context.auth.uid;
  const lessonId = String(data?.lessonId || "").trim();
  if (!lessonId) {
    throw new functions.https.HttpsError("invalid-argument", "lessonId is required.");
  }
  const attemptId = String(data?.attemptId || `${lessonId}_${studentUid}`).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 128);
  const result = await writeAttemptProgress({
    attemptId,
    studentUid,
    studentEmail: String(context.auth.token.email || "").trim().toLowerCase(),
    studentName: String(context.auth.token.name || "").trim(),
    lessonId,
    classroomToken: data?.classroomToken || null,
    autoGradedScorePct: data?.autoGradedScorePct,
    firstAttemptMasteryPct: data?.firstAttemptMasteryPct,
    sequentialConformityPct: data?.sequentialConformityPct,
    tabScores: data?.tabScores,
    skillBreakdown: data?.skillBreakdown,
    completedPct: data?.completedPct
  });
  const tokParsed = data?.classroomToken ? decryptClassroomToken(data.classroomToken) : null;
  return {
    ok: true,
    attemptId,
    attemptToken: signAttemptBeaconToken(attemptId, studentUid, {
      lessonId,
      classroomCourseId: tokParsed?.g || null
    }),
    ...result
  };
});

export const beaconLessonProgress = regionalFunctions.https.onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    res.status(204).send("");
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const lessonId = String(body.lessonId || "").trim();
    if (!lessonId) {
      res.status(400).json({ error: "Missing lessonId" });
      return;
    }

    let studentUid = null;
    let studentEmail = "";
    let studentName = "";
    let verifiedAttemptId = null;

    if (body.idToken && typeof body.idToken === "string") {
      try {
        const decoded = await getAuth().verifyIdToken(body.idToken);
        studentUid = decoded.uid;
        studentEmail = String(decoded.email || "").toLowerCase();
        studentName = String(decoded.name || "").trim();
      } catch (_) {}
    }
    if (!studentUid && body.attemptToken) {
      const parsedToken = verifyAttemptBeaconToken(body.attemptToken, { expectedLessonId: lessonId });
      if (parsedToken) {
        studentUid = parsedToken.studentUid;
        verifiedAttemptId = parsedToken.attemptId;
      }
    }
    if (!studentUid) {
      res.status(401).json({ error: "Unverified beacon payload" });
      return;
    }

    const attemptId = verifiedAttemptId || String(body.attemptId || `${lessonId}_${studentUid}`).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 128);
    const outcome = await writeAttemptProgress({
      attemptId,
      studentUid,
      studentEmail,
      studentName,
      lessonId,
      classroomToken: body.classroomToken || null,
      autoGradedScorePct: body.autoGradedScorePct,
      firstAttemptMasteryPct: body.firstAttemptMasteryPct,
      sequentialConformityPct: body.sequentialConformityPct,
      tabScores: body.tabScores,
      skillBreakdown: body.skillBreakdown,
      completedPct: body.completedPct
    });

    if (outcome.locked) {
      res.status(409).json({ ok: false, locked: true });
      return;
    }
    res.status(200).json({ ok: true, ...outcome });
  } catch (err) {
    functions.logger.warn("beaconLessonProgress error:", err.message);
    res.status(400).json({ error: "Invalid beacon payload" });
  }
});

export const sweepTimedOutLessonAttempts = regionalFunctions.pubsub
  .schedule("every 5 minutes")
  .onRun(async () => {
    const cutoff = Timestamp.fromMillis(Date.now() - 15 * 60 * 1000);
    const staleSnap = await db
      .collection("lessonAttempts")
      .where("status", "==", "open")
      .where("lastActivityAt", "<=", cutoff)
      .limit(100)
      .get();

    if (staleSnap.empty) return null;

    for (const docSnap of staleSnap.docs) {
      const d = docSnap.data() || {};
      const final8020 = computeServer8020Score({
        firstAttemptMasteryPct: d.firstAttemptMasteryPct ?? d.autoGradedScorePct ?? 0,
        sequentialConformityPct: d.sequentialConformityPct ?? 100
      });

      const subRef = d.firestoreCourseId
        ? db.collection("COURSE").doc(String(d.firestoreCourseId)).collection("submissions").doc(`${d.lessonId}_${d.studentUid}`)
        : db.collection("LESSON").doc(String(d.lessonId)).collection("submissions").doc(String(d.studentUid));

      const subSnap = await subRef.get();
      if (!subSnap.exists || subSnap.data()?.locked !== true) {
        let classroomSynced = false;
        let classroomNote = "Auto-submitted after 15-minute inactivity timeout.";
        let courseWorkId = null;

        if (d.firestoreCourseId) {
          try {
            const cSnap = await db.collection("COURSE").doc(String(d.firestoreCourseId)).get();
            const cData = cSnap.exists ? (cSnap.data() || {}) : null;
            const assign = cData?.classroomAssignments?.[d.lessonId] || null;
            courseWorkId = assign?.courseWorkId || null;
            const synced = await syncScoreToGoogleClassroom({
              courseData: cData,
              classroomCourseId: assign?.classroomCourseId || cData?.classroomCourseId || d.classroomCourseId || null,
              courseWorkId,
              studentUid: d.studentUid,
              studentEmail: d.studentEmail || "",
              combinedScore: final8020
            });
            classroomSynced = synced.classroomSynced;
            classroomNote = synced.classroomNote;
          } catch (_) {}
        }

        await subRef.set(
          {
            firestoreCourseId: d.firestoreCourseId || null,
            lessonId: d.lessonId,
            classroomCourseId: d.classroomCourseId || null,
            courseWorkId,
            studentUid: d.studentUid,
            studentEmail: d.studentEmail || "",
            studentName: d.studentName || "Student",
            officialFirstScore: final8020,
            latestScore: final8020,
            autoGradedScorePct: final8020,
            combinedScore: final8020,
            tabScores: d.tabScores || {},
            skillBreakdown: d.skillBreakdown || null,
            completedPct: d.completedPct || 0,
            autoSubmitted: true,
            timedOutSweep: true,
            locked: true,
            classroomSynced,
            classroomNote,
            firstSubmittedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        );
      }

      await docSnap.ref.set(
        {
          status: "timed_out",
          locked: true,
          autoGradedScorePct: final8020,
          closedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
    }
    return null;
  });

/**
 * Publishes (or returns existing) Year-Intake CEFR Level Check ($0.00 AI cost) for a Course.
 * When classroomSync !== false and accessToken is provided, auto-creates/uses the Course's Google Classroom
 * class and posts one ALL_STUDENTS placement assignment pointing to /level-test?ct=...
 */
export const publishIntakeLevelCheckToClassroom = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Teacher sign-in required.");
  }

  const uid = context.auth.uid;
  const isAdmin = context.auth.token.admin === true;
  const firestoreCourseId = String(data?.firestoreCourseId || "").trim();
  const classroomSync = data?.classroomSync !== false;
  const accessToken = String(data?.accessToken || "").trim();

  if (!firestoreCourseId) {
    throw new functions.https.HttpsError("invalid-argument", "firestoreCourseId is required.");
  }
  if (classroomSync && !accessToken) {
    throw new functions.https.HttpsError("invalid-argument", "Google Classroom accessToken is required to publish.");
  }

  const courseRef = db.collection("COURSE").doc(firestoreCourseId);
  const courseSnap = await courseRef.get();
  if (!courseSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Course not found.");
  }
  const courseData = courseSnap.data() || {};
  if (courseData.ownerUid !== uid && !isAdmin) {
    throw new functions.https.HttpsError("permission-denied", "You can only configure your own Courses.");
  }

  // Fail fast if token encryption secret is missing
  getClassroomTokenKey();

  const existing = courseData.intakePlacement || null;
  if (existing?.sessionLink && (!classroomSync || existing?.courseWorkId)) {
    return {
      success: true,
      alreadyPublished: true,
      firestoreCourseId,
      classroomCourseId: courseData.classroomCourseId || existing.classroomCourseId || null,
      classroomAlternateLink: courseData.classroomAlternateLink || null,
      ...existing
    };
  }

  const reqOrigin = typeof data?.hostingOrigin === "string" ? data.hostingOrigin.trim().replace(/\/$/, "") : "";
  const safeOrigin = ALLOWED_ORIGIN_RE.test(reqOrigin)
    ? reqOrigin
    : HOSTING_ORIGIN;

  let classroomCourseId = courseData.classroomCourseId ? String(courseData.classroomCourseId).trim() : null;
  let classroomCourseName = String(courseData.classroomCourseName || courseData.TITLE || "AI Learning Intake").trim();
  let classroomAlternateLink = courseData.classroomAlternateLink || null;
  let courseWorkId = existing?.courseWorkId || null;
  let cwAlternateLink = existing?.alternateLink || null;
  let mergedRoster = Array.isArray(courseData.studentRoster) ? courseData.studentRoster : [];
  let removedStudents = Array.isArray(courseData.removedStudents) ? courseData.removedStudents : [];

  const assignKey = existing?.assignKey || `p_${crypto.randomBytes(6).toString("hex")}`;

  try {
    if (classroomSync) {
      const classroom = buildClassroomClient(accessToken);

      if (!classroomCourseId) {
        const courseTitle = String(courseData.TITLE || "AI Learning Intake").trim();
        const created = await classroom.courses.create({
          requestBody: {
            name: courseTitle,
            section: courseData.CEFR_LEVEL ? `CEFR ${courseData.CEFR_LEVEL} · AI Learning` : "Year Intake · AI Learning",
            descriptionHeading: courseTitle,
            description: courseData.DESCRIPTION || "Year-intake ESL class powered by AI Learning.",
            ownerId: "me",
            courseState: "PROVISIONED"
          }
        });
        classroomCourseId = created.data.id;
        classroomCourseName = created.data.name || courseTitle;
        classroomAlternateLink = created.data.alternateLink || null;

        if (created.data?.courseState === "PROVISIONED") {
          try {
            const activated = await classroom.courses.patch({
              id: classroomCourseId,
              updateMask: "courseState",
              requestBody: { courseState: "ACTIVE" }
            });
            if (activated.data?.alternateLink) classroomAlternateLink = activated.data.alternateLink;
          } catch (actErr) {
            functions.logger.warn("Auto-activating PROVISIONED Intake class skipped:", actErr.message);
          }
        }
      }

      const ct = encryptClassroomToken({
        c: firestoreCourseId,
        g: classroomCourseId,
        p: "intake_cefr",
        k: assignKey
      });
      const sessionLink = `${safeOrigin}/level-test?ct=${encodeURIComponent(ct)}`;

      const cw = await classroom.courses.courseWork.create({
        courseId: classroomCourseId,
        requestBody: {
          title: "CEFR English Level Check (A0–C2)",
          description:
            "Complete this 4-minute adaptive English Level Check so your teacher can match your lessons to your exact CEFR level. Sign in with your Google school account when prompted.",
          workType: "ASSIGNMENT",
          state: "PUBLISHED",
          assigneeMode: "ALL_STUDENTS",
          maxPoints: 100,
          materials: [{ link: { url: sessionLink, title: "Start CEFR Level Check (A0–C2)" } }]
        }
      });
      courseWorkId = cw.data.id;
      cwAlternateLink = cw.data.alternateLink || null;

      try {
        const classroomStudents = await fetchClassroomStudents(classroom, classroomCourseId);
        const reconciled = reconcileAuthoritativeRoster(mergedRoster, classroomStudents, removedStudents);
        const prov = await provisionRosterStudentsAsMembers(reconciled.studentRoster, {
          firestoreCourseId,
          teacherUid: uid
        });
        mergedRoster = prov.roster;
        removedStudents = reconciled.removedStudents;
      } catch (rosterErr) {
        functions.logger.warn("publishIntakeLevelCheckToClassroom roster sync skipped:", rosterErr.message);
      }

      const intakePlacement = {
        assignKey,
        classroomCourseId,
        courseWorkId,
        alternateLink: cwAlternateLink,
        sessionLink,
        publishedAt: new Date().toISOString()
      };

      await courseRef.update({
        classroomCourseId,
        classroomCourseName,
        classroomAlternateLink,
        intakePlacement,
        studentRoster: mergedRoster,
        removedStudents,
        updatedAt: FieldValue.serverTimestamp()
      });

      await db
        .collection("users")
        .doc(uid)
        .collection("private")
        .doc("classroom")
        .set({ accessToken, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

      return {
        success: true,
        alreadyPublished: false,
        firestoreCourseId,
        classroomCourseId,
        classroomCourseName,
        classroomAlternateLink,
        rosterCount: mergedRoster.length,
        ...intakePlacement
      };
    }

    // Standalone shareable Intake Level Check link (no Google Classroom required)
    const ct = encryptClassroomToken({
      c: firestoreCourseId,
      g: classroomCourseId || "",
      p: "intake_cefr",
      k: assignKey
    });
    const sessionLink = `${safeOrigin}/level-test?ct=${encodeURIComponent(ct)}`;
    const intakePlacement = {
      assignKey,
      classroomCourseId: classroomCourseId || null,
      courseWorkId: courseWorkId || null,
      alternateLink: cwAlternateLink || null,
      sessionLink,
      publishedAt: new Date().toISOString()
    };
    await courseRef.update({
      intakePlacement,
      updatedAt: FieldValue.serverTimestamp()
    });
    return {
      success: true,
      alreadyPublished: false,
      firestoreCourseId,
      ...intakePlacement
    };
  } catch (err) {
    if (err instanceof functions.https.HttpsError) throw err;
    functions.logger.error("publishIntakeLevelCheckToClassroom failed:", err);
    throw new functions.https.HttpsError("internal", `Failed to publish Intake Level Check: ${err.message}`);
  }
});

/**
 * Best-effort helper: adds a newly placed (or reassigned) student to any existing
 * INDIVIDUAL_STUDENTS Google Classroom assignments in the same Course matching their new CEFR band.
 */
async function enrolStudentIntoMatchingCefrAssignments({
  courseData,
  classroomCourseId,
  googleUserId,
  cefrBand,
  explicitAccessToken = null
}) {
  if (!classroomCourseId || !googleUserId || !cefrBand) return 0;
  const assignments = courseData?.classroomAssignments || {};
  const matching = Object.values(assignments).filter(
    (a) =>
      a?.courseWorkId &&
      a?.assigneeMode === "INDIVIDUAL_STUDENTS" &&
      normalizeCefrBand(a?.targetCefrGroup) === cefrBand
  );
  if (!matching.length) return 0;

  const clientWrap = await getAuthorizedClassroomClient(courseData.ownerUid, explicitAccessToken).catch(() => null);
  const classroom = clientWrap?.classroom;
  if (!classroom) return 0;

  let added = 0;
  for (const assign of matching) {
    try {
      await classroom.courses.courseWork.modifyAssignees({
        courseId: classroomCourseId,
        id: assign.courseWorkId,
        requestBody: {
          assigneeMode: "INDIVIDUAL_STUDENTS",
          modifyIndividualStudentsOptions: {
            addStudentIds: [String(googleUserId)]
          }
        }
      });
      added++;
    } catch (err) {
      functions.logger.warn(`modifyAssignees skipped for ${assign.courseWorkId}:`, err.message);
    }
  }
  return added;
}

/**
 * Records a student's completed Intake Level Check (?ct=...) onto their Course roster CEFR group,
 * updates their users/{uid} profile, posts diagnostic completion to Google Classroom (best-effort),
 * and auto-enrols latecomers into already-published lessons matching their placed CEFR band.
 */
export const submitIntakePlacementResult = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "Please sign in with your Google account so your teacher receives your CEFR level."
    );
  }

  const studentUid = context.auth.uid;
  const studentEmail = String(context.auth.token.email || "").trim().toLowerCase();
  const studentName = String(context.auth.token.name || studentEmail || "Student").trim();
  const ctStr = String(data?.ct || "").trim();
  const rawProfile = data?.cefrProfile && typeof data.cefrProfile === "object" ? data.cefrProfile : {};
  const overall = normalizeCefrBand(rawProfile.overall || data?.overall);
  const pctScore = Math.min(100, Math.max(0, Math.round(Number(data?.pctScore ?? 100))));

  if (!ctStr || !overall) {
    throw new functions.https.HttpsError("invalid-argument", "Valid class placement token and CEFR band are required.");
  }

  const token = decryptClassroomToken(ctStr);
  if (!token || token.p !== "intake_cefr" || !token.c || !token.k) {
    throw new functions.https.HttpsError("invalid-argument", "Invalid or expired Intake Level Check token.");
  }

  const firestoreCourseId = String(token.c);
  const courseRef = db.collection("COURSE").doc(firestoreCourseId);
  const cleanProfile = {
    overall,
    vocab: normalizeCefrBand(rawProfile.vocab) || overall,
    grammar: normalizeCefrBand(rawProfile.grammar) || overall,
    readingListening: normalizeCefrBand(rawProfile.readingListening) || overall
  };

  let courseData = null;
  let matchedGoogleUserId = null;

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(courseRef);
    if (!snap.exists) {
      throw new functions.https.HttpsError("not-found", "Linked Course not found.");
    }
    const d = snap.data() || {};
    if (!d.intakePlacement || d.intakePlacement.assignKey !== token.k) {
      throw new functions.https.HttpsError("invalid-argument", "Placement token does not match an active Intake Level Check.");
    }
    const nextRoster = applyPlacementToRoster(d.studentRoster, {
      studentUid,
      email: studentEmail,
      name: studentName,
      cefrGroup: overall,
      cefrProfile: cleanProfile
    });
    const matchedEntry = nextRoster.find(
      (r) => (studentEmail && r.email === studentEmail) || r.studentUid === studentUid
    );
    matchedGoogleUserId = matchedEntry?.googleUserId || null;

    tx.update(courseRef, {
      studentRoster: nextRoster,
      updatedAt: FieldValue.serverTimestamp()
    });
    courseData = { ...d, studentRoster: nextRoster };
  });

  // Persist permanent placement record & update user profile in parallel
  await Promise.all([
    courseRef.collection("placementResults").doc(studentUid).set(
      {
        studentUid,
        studentEmail,
        studentName,
        cefrGroup: overall,
        cefrProfile: cleanProfile,
        pctScore,
        completedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    ),
    db.collection("users").doc(studentUid).set(
      {
        assessedCefr: overall,
        cefrProfile: cleanProfile,
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    )
  ]);

  // Best-effort Classroom grade sync + latecomer auto-enrol into existing CEFR-targeted assignments
  let classroomSynced = false;
  let latecomerAssignmentsAdded = 0;
  const classroomCourseId = courseData?.intakePlacement?.classroomCourseId || courseData?.classroomCourseId || token.g || null;
  const placementCourseWorkId = courseData?.intakePlacement?.courseWorkId || null;

  if (classroomCourseId && placementCourseWorkId) {
    const gradeSync = await syncScoreToGoogleClassroom({
      courseData,
      classroomCourseId,
      courseWorkId: placementCourseWorkId,
      studentUid,
      studentEmail,
      combinedScore: pctScore
    });
    classroomSynced = gradeSync.classroomSynced;
  }

  if (classroomCourseId && matchedGoogleUserId) {
    latecomerAssignmentsAdded = await enrolStudentIntoMatchingCefrAssignments({
      courseData,
      classroomCourseId,
      googleUserId: matchedGoogleUserId,
      cefrBand: overall
    });
  }

  return {
    success: true,
    firestoreCourseId,
    courseTitle: courseData?.TITLE || "Your Class",
    cefrGroup: overall,
    cefrProfile: cleanProfile,
    classroomSynced,
    latecomerAssignmentsAdded
  };
});

/**
 * Allows a teacher to manually assign or adjust any student's CEFR group on their Course roster
 * (e.g., nudging a borderline A2/B1 learner) and best-effort enrols them in matching Classroom assignments.
 */
export const updateStudentCefrGroup = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Teacher sign-in required.");
  }

  const uid = context.auth.uid;
  const isAdmin = context.auth.token.admin === true;
  const firestoreCourseId = String(data?.firestoreCourseId || "").trim();
  const targetEmail = String(data?.email || "").trim().toLowerCase();
  const targetUid = data?.studentUid ? String(data.studentUid).trim() : null;
  const targetGoogleId = data?.googleUserId ? String(data.googleUserId).trim() : null;
  const nextBand = data?.cefrGroup ? normalizeCefrBand(data.cefrGroup) : null;
  const accessToken = data?.accessToken ? String(data.accessToken).trim() : null;

  if (!firestoreCourseId || (!targetEmail && !targetUid && !targetGoogleId)) {
    throw new functions.https.HttpsError("invalid-argument", "Course ID and student identifier are required.");
  }

  const courseRef = db.collection("COURSE").doc(firestoreCourseId);
  let updatedRoster = [];
  let updatedCourseData = null;
  let matchedStudent = null;

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(courseRef);
    if (!snap.exists) throw new functions.https.HttpsError("not-found", "Course not found.");
    const d = snap.data() || {};
    if (d.ownerUid !== uid && !isAdmin) {
      throw new functions.https.HttpsError("permission-denied", "You can only edit your own Course rosters.");
    }
    const existing = Array.isArray(d.studentRoster) ? d.studentRoster : [];
    let found = false;
    updatedRoster = existing.map((item) => {
      const isMatch =
        (targetEmail && item.email && String(item.email).toLowerCase() === targetEmail) ||
        (targetUid && item.studentUid && item.studentUid === targetUid) ||
        (targetGoogleId && item.googleUserId && item.googleUserId === targetGoogleId);
      if (!isMatch) return item;
      found = true;
      matchedStudent = { ...item, cefrGroup: nextBand, cefrOverrideAt: new Date().toISOString() };
      return matchedStudent;
    });
    if (!found) {
      throw new functions.https.HttpsError("not-found", "Student not found on this Course roster.");
    }
    tx.update(courseRef, {
      studentRoster: updatedRoster,
      updatedAt: FieldValue.serverTimestamp()
    });
    updatedCourseData = { ...d, studentRoster: updatedRoster };
  });

  let addedAssignments = 0;
  if (nextBand && updatedCourseData?.classroomCourseId && matchedStudent?.googleUserId) {
    addedAssignments = await enrolStudentIntoMatchingCefrAssignments({
      courseData: updatedCourseData,
      classroomCourseId: updatedCourseData.classroomCourseId,
      googleUserId: matchedStudent.googleUserId,
      cefrBand: nextBand,
      explicitAccessToken: accessToken
    });
  }

  return {
    success: true,
    firestoreCourseId,
    cefrGroup: nextBand,
    studentRoster: updatedRoster,
    addedAssignments
  };
});
