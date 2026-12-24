import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  CEFR_ORDER,
  pickNextAdaptiveQuestion,
  scoreAdaptivePlacement
} from "../../public/js/placementScoring.js";

const pack = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "public", "assets", "cdn", "placement_a0_c2.json"), "utf8")
);
const ALL_QS = pack.questions || [];

function simulateStudent(maxMasteredIdx) {
  const history = [];
  const asked = [];
  const answers = {};
  while (true) {
    const q = pickNextAdaptiveQuestion(ALL_QS, history);
    if (!q) break;
    const qIdx = CEFR_ORDER.indexOf(q.level);
    const isCorrect = qIdx <= maxMasteredIdx;
    const picked = isCorrect ? q.answerIndex : (q.answerIndex + 1) % q.options.length;
    asked.push(q);
    answers[q.id] = picked;
    history.push({ id: q.id, level: q.level, skill: q.skill, correct: isCorrect });
  }
  const profile = scoreAdaptivePlacement(asked, answers);
  return { asked, profile };
}

test("CAT-1: question bank has 42 balanced items (6 per CEFR band across 3 skills)", () => {
  assert.equal(ALL_QS.length, 42);
  for (const band of CEFR_ORDER) {
    const inBand = ALL_QS.filter((q) => q.level === band);
    assert.equal(inBand.length, 6, `Band ${band} should have 6 items`);
    assert.equal(inBand.filter((q) => q.skill === "vocab").length, 2);
    assert.equal(inBand.filter((q) => q.skill === "grammar").length, 2);
    assert.equal(inBand.filter((q) => q.skill === "readingListening").length, 2);
  }
});

test("CAT-2: pure beginner (misses everything) drops straight to A0, never sees B1+, stops early at 7 questions", () => {
  const { asked, profile } = simulateStudent(-1);
  assert.equal(profile.overall, "A0");
  assert.equal(asked.length, 7);
  const highestSeen = Math.max(...asked.map((q) => CEFR_ORDER.indexOf(q.level)));
  assert.ok(highestSeen <= 2, `Beginner should never see above A2, saw ${CEFR_ORDER[highestSeen]}`);
});

test("CAT-3: true A0 student (only gets A0 right) places at A0 and never sees B1+", () => {
  const { asked, profile } = simulateStudent(0);
  assert.equal(profile.overall, "A0");
  const highestSeen = Math.max(...asked.map((q) => CEFR_ORDER.indexOf(q.level)));
  assert.ok(highestSeen <= 2, `A0 student should never see B1+, saw ${CEFR_ORDER[highestSeen]}`);
});

test("CAT-4: fluent C2 student leaps rapidly to C2 and confirms C2 cleanly in <= 9 questions", () => {
  const { asked, profile } = simulateStudent(6);
  assert.equal(profile.overall, "C2");
  assert.ok(asked.length <= 9, `C2 should finish rapidly, took ${asked.length}`);
  assert.ok(asked.some((q) => q.level === "C2"), "Must sample C2 items");
});

test("CAT-5: mid-level students (A1, A2, B1, B2, C1) calibrate accurately to their band", () => {
  for (const targetIdx of [1, 2, 3, 4, 5]) {
    const { asked, profile } = simulateStudent(targetIdx);
    const gotIdx = CEFR_ORDER.indexOf(profile.overall);
    assert.ok(
      Math.abs(gotIdx - targetIdx) <= 1,
      `Expected ~${CEFR_ORDER[targetIdx]}, got ${profile.overall} in ${asked.length} questions`
    );
    assert.ok(asked.length >= 7 && asked.length <= 12);
  }
});
