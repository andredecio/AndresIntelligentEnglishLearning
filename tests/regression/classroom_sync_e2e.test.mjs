import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.CLASSROOM_TOKEN_SECRET = process.env.CLASSROOM_TOKEN_SECRET || "local-test-classroom-aes256-secret-key-2026";

import {
  encryptClassroomToken,
  decryptClassroomToken,
  signAttemptBeaconToken,
  verifyAttemptBeaconToken,
  computeServer8020Score,
  syncScoreToGoogleClassroom,
  beaconLessonProgress,
  reconcileAuthoritativeRoster,
  provisionRosterStudentsAsMembers
} from "../../functions/lessonStudio/classroomLessonSync.js";
import {
  computeSequentialConformityPct,
  computeWeightedMasteryPct,
  computeAutoGradedScore8020,
  combineWithAcousticScore
} from "../../public/js/session/gradingMath.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

function makeMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    set(k, v) { this.headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(d) { this.body = d; return this; },
    send(d) { this.body = d; return this; }
  };
}

test("GC-1: AES-256-GCM Classroom token encrypt/decrypt round-trip & tamper rejection", () => {
  const payload = { c: "course_b1_101", g: "gc_987654321", l: "lesson_outdoor_b1" };
  const enc = encryptClassroomToken(payload);
  assert.ok(typeof enc === "string" && enc.length > 32);

  const dec = decryptClassroomToken(enc);
  assert.deepEqual(dec, payload);

  // Tamper 1 char in ciphertext -> GCM authTag MUST reject cleanly (null)
  const tampered = enc.slice(0, -2) + (enc.endsWith("A") ? "B" : "A") + enc.slice(-1);
  assert.equal(decryptClassroomToken(tampered), null);
  assert.equal(decryptClassroomToken(""), null);
  assert.equal(decryptClassroomToken("short"), null);
});

test("GC-2: HMAC-SHA256 bound sendBeacon token binds attemptId + studentUid + lessonId and blocks replay/tampering", () => {
  const tok = signAttemptBeaconToken("att_b1_stu1", "stu_uid_42", {
    lessonId: "lesson_b1",
    classroomCourseId: "gc_555",
    ttlMs: 300000
  });
  const ok = verifyAttemptBeaconToken(tok, { expectedLessonId: "lesson_b1" });
  assert.equal(ok.attemptId, "att_b1_stu1");
  assert.equal(ok.studentUid, "stu_uid_42");
  assert.equal(ok.lessonId, "lesson_b1");
  assert.equal(ok.classroomCourseId, "gc_555");

  // Cross-lesson replay blocked
  assert.equal(verifyAttemptBeaconToken(tok, { expectedLessonId: "lesson_other" }), null);

  // Signature tamper blocked
  const [p, s] = tok.split(".");
  assert.equal(verifyAttemptBeaconToken(`${p}.${s.slice(0, -1)}${s.endsWith("a") ? "b" : "a"}`, { expectedLessonId: "lesson_b1" }), null);
});

test("GC-3: Client <-> Server 90/10 Weighted Auto-Grading Math Parity across full progression, skipped tabs, 75/25 core/game weighting & 60/40 acoustic blend", () => {
  // Perfect sequential completion (5 in-order moves, 0 jumps) with 100% 1st-attempt mastery -> 100%
  const seq100 = computeSequentialConformityPct({ sequentialMoves: 5, outOfOrderMoves: 0 });
  assert.equal(seq100, 100);
  const client100 = computeAutoGradedScore8020({ scoresIterable: [100, 100, 100], sequentialConformityPct: seq100 });
  const server100 = computeServer8020Score({ firstAttemptMasteryPct: client100.firstAttemptMasteryPct, sequentialConformityPct: seq100 });
  assert.equal(client100.autoGradedScorePct, 100);
  assert.equal(server100, 100);

  // Jumped past tabs (1 sequential move, 4 jumps -> 20% conformity) with 75% mastery -> 0.9*75 + 0.1*20 = 69.5 -> 70%
  const seqSkip = computeSequentialConformityPct({ sequentialMoves: 1, outOfOrderMoves: 4 });
  assert.equal(seqSkip, 20);
  const clientSkip = computeAutoGradedScore8020({ scoresIterable: [100, 50], sequentialConformityPct: seqSkip });
  const serverSkip = computeServer8020Score({ firstAttemptMasteryPct: clientSkip.firstAttemptMasteryPct, sequentialConformityPct: seqSkip });
  assert.equal(clientSkip.autoGradedScorePct, 70);
  assert.equal(serverSkip, 70);

  // Weighted 75% Core / 25% Games mastery prevents perfect games from masking weak quiz/grammar performance
  const weightedMap = new Map([
    ["h_quiz:0", 40],
    ["g_comp:0", 60],
    ["p_wordsearch:0", 100],
    ["r_cipher:0", 100]
  ]);
  // Core avg = 50, Games avg = 100 -> 0.75*50 + 0.25*100 = 62.5 -> 90/10 with 100% conformity = round(62.5*0.9 + 10) = 66%
  const wm = computeWeightedMasteryPct(weightedMap);
  assert.equal(wm.pct, 62.5);
  const clientWeighted = computeAutoGradedScore8020({ scoresMap: weightedMap, sequentialConformityPct: 100 });
  assert.equal(clientWeighted.autoGradedScorePct, 66);

  // Unopened lesson returns 0% (never free 10%)
  const unopened = computeAutoGradedScore8020({ scoresIterable: [], sequentialConformityPct: 100 });
  assert.equal(unopened.autoGradedScorePct, 0);

  // 60/40 Acoustic Voice Quiz blend (80 * 0.6 + 90 * 0.4 = 84)
  assert.equal(combineWithAcousticScore(80, 90), 84);
  assert.equal(combineWithAcousticScore(80, null), 80);
});

test("GC-4: Full Google Classroom Gradebook Sync simulation (cached roster, live lookup fallback, missing entry, OAuth failure)", async () => {
  const patchedCalls = [];

  // Case A: Cached googleUserId in courseData.studentRoster -> patches draftGrade & assignedGrade directly
  const mockClassroomA = {
    courses: {
      students: { list: async () => { throw new Error("Should not query students.list when cached"); } },
      courseWork: {
        studentSubmissions: {
          list: async ({ courseId, courseWorkId, userId }) => ({
            data: { studentSubmissions: [{ id: `sub_${courseId}_${courseWorkId}_${userId}` }] }
          }),
          patch: async (args) => { patchedCalls.push(args); return { data: { ok: true } }; }
        }
      }
    }
  };
  const resA = await syncScoreToGoogleClassroom({
    courseData: {
      ownerUid: "teacher_1",
      studentRoster: [{ email: "maya@school.edu", googleUserId: "g_user_99", studentUid: "stu_99" }]
    },
    classroomCourseId: "gc_course_1",
    courseWorkId: "gc_cw_10",
    studentUid: "stu_99",
    studentEmail: "maya@school.edu",
    combinedScore: 92,
    classroomClientOverride: mockClassroomA
  });
  assert.equal(resA.classroomSynced, true);
  assert.equal(patchedCalls.length, 1);
  assert.equal(patchedCalls[0].requestBody.draftGrade, 92);
  assert.equal(patchedCalls[0].requestBody.assignedGrade, 92);
  assert.equal(patchedCalls[0].updateMask, "draftGrade,assignedGrade");

  // Case B: Uncached student -> falls back to live classroom.courses.students.list lookup
  const mockClassroomB = {
    courses: {
      students: {
        list: async () => ({
          data: { students: [{ userId: "g_live_77", profile: { emailAddress: "leo@school.edu" } }] }
        })
      },
      courseWork: {
        studentSubmissions: {
          list: async () => ({ data: { studentSubmissions: [{ id: "sub_live_77" }] } }),
          patch: async (args) => { patchedCalls.push(args); return { data: { ok: true } }; }
        }
      }
    }
  };
  const resB = await syncScoreToGoogleClassroom({
    courseData: { ownerUid: "teacher_1", studentRoster: [] },
    classroomCourseId: "gc_course_1",
    courseWorkId: "gc_cw_10",
    studentEmail: "LEO@school.edu",
    combinedScore: 84,
    classroomClientOverride: mockClassroomB
  });
  assert.equal(resB.classroomSynced, true);
  assert.equal(patchedCalls.length, 2);
  assert.equal(patchedCalls[1].id, "sub_live_77");
  assert.equal(patchedCalls[1].requestBody.assignedGrade, 84);

  // Case C: Missing Classroom submission -> fails open cleanly (never throws, score still saved locally)
  const mockClassroomC = {
    courses: {
      students: { list: async () => ({ data: { students: [{ userId: "g_88", profile: { emailAddress: "new@school.edu" } }] } }) },
      courseWork: { studentSubmissions: { list: async () => ({ data: { studentSubmissions: [] } }) } }
    }
  };
  const resC = await syncScoreToGoogleClassroom({
    courseData: { ownerUid: "teacher_1", studentRoster: [] },
    classroomCourseId: "gc_course_1",
    courseWorkId: "gc_cw_10",
    studentEmail: "new@school.edu",
    combinedScore: 78,
    classroomClientOverride: mockClassroomC
  });
  assert.equal(resC.classroomSynced, false);
  assert.match(resC.classroomNote, /Saved locally/i);

  // Case D: Revoked/expired OAuth error -> fails open cleanly with teacher refresh guidance
  const mockClassroomD = {
    courses: {
      students: { list: async () => { throw new Error("invalid_grant: token expired"); } }
    }
  };
  const resD = await syncScoreToGoogleClassroom({
    courseData: { ownerUid: "teacher_1", studentRoster: [] },
    classroomCourseId: "gc_course_1",
    courseWorkId: "gc_cw_10",
    studentEmail: "offline@school.edu",
    combinedScore: 88,
    classroomClientOverride: mockClassroomD
  });
  assert.equal(resD.classroomSynced, false);
  assert.match(resD.classroomNote, /refresh Classroom authorization/i);
});

test("GC-5: beaconLessonProgress HTTP endpoint enforces CORS, POST method, lessonId, and signed beacon verification", async () => {
  // OPTIONS 204
  const resOpt = makeMockRes();
  await beaconLessonProgress({ method: "OPTIONS", headers: {} }, resOpt);
  assert.equal(resOpt.statusCode, 204);

  // GET 405
  const resGet = makeMockRes();
  await beaconLessonProgress({ method: "GET", headers: {} }, resGet);
  assert.equal(resGet.statusCode, 405);

  // Missing lessonId -> 400
  const res400 = makeMockRes();
  await beaconLessonProgress({ method: "POST", headers: {}, body: {} }, res400);
  assert.equal(res400.statusCode, 400);

  // Unverified/forged attemptToken -> 401
  const res401 = makeMockRes();
  await beaconLessonProgress({
    method: "POST",
    headers: {},
    body: { lessonId: "lesson_b1", attemptToken: "forged.token" }
  }, res401);
  assert.equal(res401.statusCode, 401);
});

test("GC-6: Full-stack Classroom synchronicity contract (traffic-light reconciliation, offline OAuth, 15-min timeout sweeper & Wi-Fi queue)", () => {
  const backend = fs.readFileSync(path.join(ROOT, "functions/lessonStudio/classroomLessonSync.js"), "utf8");
  const studio = fs.readFileSync(path.join(ROOT, "public/js/ModuleContent_Studio.js"), "utf8");
  const session = fs.readFileSync(path.join(ROOT, "public/js/session/sessionApp.js"), "utf8");

  // Backend Classroom lifecycle contracts
  assert.match(backend, /courseState:\s*"PROVISIONED"/, "Must create PROVISIONED Classroom course for personal/teacher accounts");
  assert.match(backend, /courseState:\s*"ACTIVE"/, "Must auto-activate PROVISIONED course");
  assert.match(backend, /alreadyPublished:\s*true/, "Must enforce duplicate assignment guard");
  assert.match(backend, /exchangeClassroomAuthCode/, "Must export server-side offline OAuth refresh_token exchange");
  assert.match(backend, /sweepTimedOutLessonAttempts/, "Must export 15-min timeout sweeper");
  assert.match(backend, /15 \* 60 \* 1000/, "Timeout sweeper must enforce 15-min inactivity window");
  assert.match(backend, /syncScoreToGoogleClassroom[\s\S]*timedOutSweep:\s*true/, "Timeout sweeper must push timed-out grade to Google Classroom");

  // Studio traffic-light & deletion reconciliation
  assert.match(studio, /syncCourseClassroomRoster/, "Studio must invoke roster/reconciliation sync");
  assert.match(studio, /verifyClassroomBeforeRemoval/, "Studio must guard lesson removal against live Classroom");
  assert.match(studio, /publishLessonToClassroom/, "Studio must publish lessons to Google Classroom");

  // Layer 3 student checkpoint, sendBeacon, and offline queue
  assert.match(session, /saveLessonProgressCheckpoint/, "Session must send automatic progress checkpoints");
  assert.match(session, /sendBeacon/, "Session must flush progress via navigator.sendBeacon on unload");
  assert.match(session, /submitLessonGradeToClassroom/, "Session must lock & submit final 80/20 score");
});

test("GC-7: reconcileAuthoritativeRoster archives dropped Classroom students cleanly, preserves pre-enrolled & restores re-joined students", () => {
  const existing = [
    { googleUserId: "g1", email: "alice@school.edu", name: "Alice", studentUid: "uid_alice", status: "active", cefrGroup: "A2" },
    { googleUserId: "g2", email: "bob@school.edu", name: "Bob", studentUid: "uid_bob", status: "active", cefrGroup: "B1" },
    { googleUserId: null, email: "pending@school.edu", name: "Pending", studentUid: "uid_pending", status: "pre_enrolled" }
  ];
  // Bob was deleted from Google Classroom; Alice remains; Cara joined
  const remote = [
    { googleUserId: "g1", email: "alice@school.edu", name: "Alice Smith" },
    { googleUserId: "g3", email: "cara@school.edu", name: "Cara" }
  ];
  const r1 = reconcileAuthoritativeRoster(existing, remote, []);
  assert.equal(r1.newlyRemovedCount, 1);
  assert.deepEqual(r1.studentRoster.map((x) => x.email), ["alice@school.edu", "cara@school.edu", "pending@school.edu"]);
  assert.equal(r1.studentRoster.find((x) => x.email === "alice@school.edu").studentUid, "uid_alice");
  assert.equal(r1.studentRoster.find((x) => x.email === "alice@school.edu").cefrGroup, "A2");
  assert.equal(r1.removedStudents.length, 1);
  assert.equal(r1.removedStudents[0].email, "bob@school.edu");
  assert.equal(r1.removedStudents[0].studentUid, "uid_bob");
  assert.ok(r1.removedStudents[0].removedAt);

  // If Bob is later re-added in Google Classroom, his studentUid & cefrGroup are restored and he leaves removedStudents
  const r2 = reconcileAuthoritativeRoster(r1.studentRoster, [...remote, { googleUserId: "g2", email: "bob@school.edu", name: "Bob" }], r1.removedStudents);
  assert.equal(r2.removedStudents.length, 0);
  const bobBack = r2.studentRoster.find((x) => x.email === "bob@school.edu");
  assert.equal(bobBack.studentUid, "uid_bob");
  assert.equal(bobBack.cefrGroup, "B1");
});

test("GC-8: provisionRosterStudentsAsMembers pre-provisions new student members and links existing accounts without overwriting roles", async () => {
  const createdUsers = [];
  const writtenDocs = new Map();
  const mockAuth = {
    async getUserByEmail(email) {
      if (email === "existing@school.edu") return { uid: "uid_existing_1" };
      const e = new Error("user-not-found");
      e.code = "auth/user-not-found";
      throw e;
    },
    async createUser(opts) {
      const uid = `uid_new_${createdUsers.length + 1}`;
      createdUsers.push({ uid, ...opts });
      return { uid };
    }
  };
  const mockDb = {
    collection(col) {
      return {
        doc(id) {
          return {
            async set(data, opts) {
              writtenDocs.set(`${col}/${id}`, { data, opts });
            }
          };
        }
      };
    }
  };

  const out = await provisionRosterStudentsAsMembers(
    [
      { email: "existing@school.edu", name: "Existing Student" },
      { email: "brandnew@school.edu", name: "Brand New" }
    ],
    { firestoreCourseId: "course_123", teacherUid: "teacher_99", authOverride: mockAuth, dbOverride: mockDb }
  );

  assert.equal(out.linkedExistingCount, 1);
  assert.equal(out.provisionedCount, 1);
  assert.equal(out.roster[0].studentUid, "uid_existing_1");
  assert.equal(out.roster[1].studentUid, "uid_new_1");
  assert.equal(createdUsers[0].emailVerified, false);

  const newDoc = writtenDocs.get("users/uid_new_1").data;
  assert.equal(newDoc.role, "student");
  assert.equal(newDoc.accountStatus, "pre_provisioned");
  assert.equal(newDoc.marketingConsent, false);
  assert.deepEqual(newDoc.enrolledCourseIds, ["course_123"]);

  // Existing user update must NEVER overwrite role/balance!
  const existingDoc = writtenDocs.get("users/uid_existing_1").data;
  assert.equal(existingDoc.role, undefined);
  assert.equal(existingDoc.currentBalance, undefined);
});
