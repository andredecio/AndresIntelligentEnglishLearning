// tests/regression/intake_cefr_grouping.test.mjs
// Verifies Year-Intake CEFR Auto-Grouping, private INDIVIDUAL_STUDENTS Classroom targeting,
// roster placement merging, and clone_cefr title/tab calibration.

import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCefrBand,
  summarizeRosterCefrGroups,
  applyPlacementToRoster,
  resolveTargetedClassroomAssignees
} from "../../functions/lessonStudio/classroomLessonSync.js";
import {
  buildCefrCloneTitle,
  sanitizeEnabledTabsForCefr,
  DEFAULT_ENABLED_TABS
} from "../../functions/lessonStudio/compileLessonPayload.js";

test("IG-1: normalizeCefrBand accepts A0-C2 case-insensitively and rejects invalid strings", () => {
  assert.equal(normalizeCefrBand("a0"), "A0");
  assert.equal(normalizeCefrBand(" b2 "), "B2");
  assert.equal(normalizeCefrBand("C2"), "C2");
  assert.equal(normalizeCefrBand("ALL"), null);
  assert.equal(normalizeCefrBand(""), null);
  assert.equal(normalizeCefrBand("B3"), null);
});

test("IG-2: summarizeRosterCefrGroups cleanly buckets placed bands and unplaced students", () => {
  const roster = [
    { email: "a@school.edu", name: "Alice", cefrGroup: "A1", googleUserId: "g1" },
    { email: "b@school.edu", name: "Ben", cefrGroup: "B1", googleUserId: "g2" },
    { email: "c@school.edu", name: "Cara", cefrGroup: "B1", googleUserId: "g3" },
    { email: "d@school.edu", name: "Dan", cefrGroup: null, googleUserId: "g4" }
  ];
  const summary = summarizeRosterCefrGroups(roster);
  assert.equal(summary.total, 4);
  assert.equal(summary.placedTotal, 3);
  assert.equal(summary.counts.A1, 1);
  assert.equal(summary.counts.B1, 2);
  assert.equal(summary.counts.A2, 0);
  assert.equal(summary.unplaced.length, 1);
  assert.equal(summary.unplaced[0].email, "d@school.edu");
});

test("IG-3: applyPlacementToRoster updates existing Classroom student without duplicates and preserves googleUserId", () => {
  const existing = [
    { email: "lunateq101@gmail.com", name: "Luna", googleUserId: "gc_101", studentUid: null, status: "active", cefrGroup: null },
    { email: "peer@gmail.com", name: "Peer", googleUserId: "gc_202", studentUid: "uid_202", status: "active", cefrGroup: "A2" }
  ];
  const next = applyPlacementToRoster(existing, {
    studentUid: "uid_101",
    email: "LUNATEQ101@gmail.com",
    name: "Luna",
    cefrGroup: "b1",
    cefrProfile: { overall: "B1", vocab: "B1", grammar: "B1", readingListening: "B2" }
  });
  assert.equal(next.length, 2);
  const luna = next.find((r) => r.email === "lunateq101@gmail.com");
  assert.equal(luna.googleUserId, "gc_101");
  assert.equal(luna.studentUid, "uid_101");
  assert.equal(luna.cefrGroup, "B1");
  assert.equal(luna.cefrProfile.readingListening, "B2");
  const peer = next.find((r) => r.email === "peer@gmail.com");
  assert.equal(peer.cefrGroup, "A2");
});

test("IG-4: resolveTargetedClassroomAssignees selects ONLY active Google Classroom studentIds matching targetCefrGroup", () => {
  const roster = [
    { email: "s1@s.edu", googleUserId: "g1", cefrGroup: "A2", status: "active" },
    { email: "s2@s.edu", googleUserId: "g2", cefrGroup: "B1", status: "active" },
    { email: "s3@s.edu", googleUserId: "g3", cefrGroup: "B1", status: "active" },
    { email: "s4@s.edu", googleUserId: null, cefrGroup: "B1", status: "active" },
    { email: "s5@s.edu", googleUserId: "g5", cefrGroup: "B1", status: "removed" }
  ];
  const resB1 = resolveTargetedClassroomAssignees(roster, "B1");
  assert.equal(resB1.targeted, true);
  assert.equal(resB1.targetCefrGroup, "B1");
  assert.deepEqual(resB1.googleUserIds, ["g2", "g3"]);
  assert.equal(resB1.missingGoogleIdCount, 1);

  const resC1 = resolveTargetedClassroomAssignees(roster, "C1");
  assert.equal(resC1.targeted, true);
  assert.deepEqual(resC1.googleUserIds, []);

  const resAll = resolveTargetedClassroomAssignees(roster, null);
  assert.equal(resAll.targeted, false);
});

test("IG-5: buildCefrCloneTitle cleanly replaces existing CEFR suffixes without stacking", () => {
  assert.equal(buildCefrCloneTitle("Gibbons: The Fastest Tree-Swinging Apes", "A2"), "Gibbons: The Fastest Tree-Swinging Apes (A2)");
  assert.equal(buildCefrCloneTitle("Gibbons: The Fastest Tree-Swinging Apes (B1)", "A1"), "Gibbons: The Fastest Tree-Swinging Apes (A1)");
  assert.equal(buildCefrCloneTitle("Daily Routines (a0)", "B2"), "Daily Routines (B2)");
});

test("IG-6: sanitizeEnabledTabsForCefr auto-simplifies A0 differentiated lessons while keeping full tabs for A1-C2", () => {
  const a0Tabs = sanitizeEnabledTabsForCefr(DEFAULT_ENABLED_TABS, "A0");
  assert.ok(!a0Tabs.includes("a_form"));
  assert.ok(!a0Tabs.includes("d_prac_meaning"));
  const b1Tabs = sanitizeEnabledTabsForCefr(DEFAULT_ENABLED_TABS, "B1");
  assert.ok(b1Tabs.includes("a_form"));
  assert.ok(b1Tabs.includes("d_prac_meaning"));
});
