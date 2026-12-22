// public/js/session/gradingMath.js
// Pure 80/20 Auto-Grading & Sequential Conformity helpers (browser + Node test safe)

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
 * Computes 80% 1st-attempt mastery + 20% sequential conformity.
 */
export function computeAutoGradedScore8020({ scoresIterable = [], sequentialConformityPct = 100 } = {}) {
  const vals = Array.isArray(scoresIterable) ? scoresIterable : Array.from(scoresIterable || []);
  const cleanVals = vals.map((v) => Number(v)).filter((v) => Number.isFinite(v));
  const firstAttemptMasteryPct = cleanVals.length
    ? Math.max(0, Math.min(100, cleanVals.reduce((a, b) => a + b, 0) / cleanVals.length))
    : 0;

  // If no scorable questions have been answered yet, return 0 so unopened lessons don't show 20%
  if (!cleanVals.length) {
    return {
      firstAttemptMasteryPct: 0,
      sequentialConformityPct: Math.max(0, Math.min(100, Math.round(Number(sequentialConformityPct) || 0))),
      autoGradedScorePct: 0
    };
  }

  const conf = Math.max(0, Math.min(100, Number(sequentialConformityPct) || 0));
  const autoGradedScorePct = Math.round(firstAttemptMasteryPct * 0.8 + conf * 0.2);
  return {
    firstAttemptMasteryPct: Math.round(firstAttemptMasteryPct),
    sequentialConformityPct: Math.round(conf),
    autoGradedScorePct: Math.max(0, Math.min(100, autoGradedScorePct))
  };
}

/**
 * Combines 80/20 auto-graded score with optional Acoustic Voice Quiz score (60/40).
 */
export function combineWithAcousticScore(autoGradedScorePct, acousticScore = null) {
  const auto = Math.max(0, Math.min(100, Number(autoGradedScorePct) || 0));
  if (typeof acousticScore !== "number" || !Number.isFinite(acousticScore)) {
    return Math.round(auto);
  }
  const ac = Math.max(0, Math.min(100, acousticScore));
  return Math.round(auto * 0.6 + ac * 0.4);
}
