// public/js/session/gradingMath.js
// Pure 90/10 Weighted Auto-Grading (75% Core Assessments / 25% Games + 10% Sequential Conformity)
// Browser + Node test safe.

export const CORE_ASSESSMENT_TABS = new Set([
  "c_prac_form",
  "d_prac_meaning",
  "e_reading",
  "g_comp",
  "h_quiz",
  "i_gap_sent",
  "j_unscramble",
  "k_gap_text",
  "l_true_false"
]);

export const GAME_TABS = new Set([
  "o_img_match",
  "p_wordsearch",
  "q_crossword",
  "r_cipher"
]);

/**
 * Computes sequential conformity % (0..100).
 * Moving sequentially step-by-step (in-order visits / transitions) yields 100%;
 * jumping past unvisited intermediate tabs lowers conformity proportionally.
 */
export function computeSequentialConformityPct({ sequentialMoves = 0, outOfOrderMoves = 0 } = {}) {
  const seq = Math.max(0, Number(sequentialMoves) || 0);
  const jump = Math.max(0, Number(outOfOrderMoves) || 0);
  const total = seq + jump;
  if (total === 0) return 100;
  return Math.max(0, Math.min(100, Math.round((seq / total) * 100)));
}

/**
 * Computes weighted 1st-attempt mastery (75% Core Assessments / 25% Vocabulary & Games)
 * from a Map or plain object keyed by `"tabId:itemIdx"`.
 * Falls back cleanly to 100% of whichever bucket has items (or flat mean for custom tabs).
 */
export function computeWeightedMasteryPct(scoresMap) {
  const entries = scoresMap instanceof Map
    ? Array.from(scoresMap.entries())
    : scoresMap && typeof scoresMap === "object"
      ? Object.entries(scoresMap)
      : [];

  const coreVals = [];
  const gameVals = [];
  const otherVals = [];

  for (const [key, rawVal] of entries) {
    const val = Number(rawVal);
    if (!Number.isFinite(val)) continue;
    const tabId = String(key || "").split(":")[0];
    if (CORE_ASSESSMENT_TABS.has(tabId)) coreVals.push(val);
    else if (GAME_TABS.has(tabId)) gameVals.push(val);
    else otherVals.push(val);
  }

  const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  if (coreVals.length && gameVals.length) {
    return {
      count: coreVals.length + gameVals.length + otherVals.length,
      pct: Math.max(0, Math.min(100, avg(coreVals) * 0.75 + avg(gameVals) * 0.25))
    };
  }
  const all = [...coreVals, ...gameVals, ...otherVals];
  if (!all.length) return { count: 0, pct: 0 };
  return { count: all.length, pct: Math.max(0, Math.min(100, avg(all))) };
}

/**
 * Computes 90% weighted 1st-attempt mastery + 10% sequential conformity.
 * (Kept exported under `computeAutoGradedScore8020` for backward compatibility across callers.)
 */
export function computeAutoGradedScore8020({ scoresIterable = [], scoresMap = null, sequentialConformityPct = 100 } = {}) {
  let count = 0;
  let firstAttemptMasteryPct = 0;

  if (scoresMap) {
    const w = computeWeightedMasteryPct(scoresMap);
    count = w.count;
    firstAttemptMasteryPct = w.pct;
  } else {
    const vals = Array.isArray(scoresIterable) ? scoresIterable : Array.from(scoresIterable || []);
    const cleanVals = vals.map((v) => Number(v)).filter((v) => Number.isFinite(v));
    count = cleanVals.length;
    firstAttemptMasteryPct = count
      ? Math.max(0, Math.min(100, cleanVals.reduce((a, b) => a + b, 0) / count))
      : 0;
  }

  // If no scorable questions have been answered yet, return 0 so unopened lessons don't show 10%
  if (!count) {
    return {
      firstAttemptMasteryPct: 0,
      sequentialConformityPct: Math.max(0, Math.min(100, Math.round(Number(sequentialConformityPct) || 0))),
      autoGradedScorePct: 0
    };
  }

  const conf = Math.max(0, Math.min(100, Number(sequentialConformityPct) || 0));
  const autoGradedScorePct = Math.round(firstAttemptMasteryPct * 0.9 + conf * 0.1);
  return {
    firstAttemptMasteryPct: Math.round(firstAttemptMasteryPct),
    sequentialConformityPct: Math.round(conf),
    autoGradedScorePct: Math.max(0, Math.min(100, autoGradedScorePct))
  };
}

/**
 * Combines 90/10 auto-graded score with optional Acoustic Voice Quiz score (60/40).
 */
export function combineWithAcousticScore(autoGradedScorePct, acousticScore = null) {
  const auto = Math.max(0, Math.min(100, Number(autoGradedScorePct) || 0));
  if (typeof acousticScore !== "number" || !Number.isFinite(acousticScore)) {
    return Math.round(auto);
  }
  const ac = Math.max(0, Math.min(100, acousticScore));
  return Math.round(auto * 0.6 + ac * 0.4);
}
