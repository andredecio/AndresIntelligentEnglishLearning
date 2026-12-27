// public/js/placementScoring.js
// Pure $0.00 CEFR A0-C2 Computer-Adaptive (CAT) branching & placement scoring (browser + Node safe)

export const CEFR_ORDER = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"];
export const SKILL_ORDER = ["vocab", "grammar", "readingListening"];
export const ADAPTIVE_START_BAND_IDX = 2; // Start calmly at A2 (never shocks beginners, jumps fast for advanced)
export const ADAPTIVE_MIN_QUESTIONS = 7;
export const ADAPTIVE_MAX_QUESTIONS = 12;

export function shouldBypassEmailGate(searchString = "") {
  try {
    const params = new URLSearchParams(searchString.startsWith("?") ? searchString : `?${searchString}`);
    if (params.get("em") || params.get("token")) return true;
    if ((params.get("src") || "").toLowerCase() === "email") return true;
    return false;
  } catch (_) {
    return false;
  }
}

export function extractReferrerFromSearch(searchString = "") {
  try {
    const params = new URLSearchParams(searchString.startsWith("?") ? searchString : `?${searchString}`);
    const ref = (params.get("ref") || "").trim();
    return /^[A-Za-z0-9_-]{3,80}$/.test(ref) ? ref : null;
  } catch (_) {
    return null;
  }
}

function bandFromScoreRatio(ratio) {
  if (ratio < 0.16) return "A0";
  if (ratio < 0.34) return "A1";
  if (ratio < 0.50) return "A2";
  if (ratio < 0.66) return "B1";
  if (ratio < 0.80) return "B2";
  if (ratio < 0.92) return "C1";
  return "C2";
}

/**
 * Computes the current Computer-Adaptive (staircase) state from answered history.
 * @param {Array<{ id: string, level: string, skill: string, correct: boolean }>} history
 */
export function computeAdaptiveState(history = []) {
  let bandIdx = ADAPTIVE_START_BAND_IDX;
  let rightStreak = 0;
  let wrongStreak = 0;
  let hasMissed = false;
  let lastDir = 0;
  let reversals = 0;

  const bandStats = CEFR_ORDER.map(() => ({ correct: 0, total: 0 }));

  for (const h of history) {
    const idx = CEFR_ORDER.indexOf(String(h?.level || "A2").toUpperCase());
    const qBandIdx = idx >= 0 ? idx : bandIdx;
    bandStats[qBandIdx].total += 1;

    if (h?.correct) {
      bandStats[qBandIdx].correct += 1;
      rightStreak += 1;
      wrongStreak = 0;
      if (lastDir === -1) reversals += 1;
      lastDir = 1;

      // Fast upward leap (+2 bands) on early clean streak so strong speakers reach C1/C2 rapidly
      const stepUp = !hasMissed && rightStreak >= 2 ? 2 : 1;
      bandIdx = Math.min(CEFR_ORDER.length - 1, qBandIdx + stepUp);
    } else {
      hasMissed = true;
      wrongStreak += 1;
      rightStreak = 0;
      if (lastDir === 1) reversals += 1;
      lastDir = -1;

      // Immediate downward protection so beginners drop straight into A1/A0 without hitting a wall
      const stepDown = wrongStreak >= 2 && qBandIdx >= 2 ? 2 : 1;
      bandIdx = Math.max(0, qBandIdx - stepDown);
    }
  }

  const count = history.length;
  let shouldStop = count >= ADAPTIVE_MAX_QUESTIONS;

  if (!shouldStop && count >= ADAPTIVE_MIN_QUESTIONS) {
    // 1. Early Floor Confirmation (A0): 3+ A0 items attempted and 0 passes above A0
    const a0 = bandStats[0];
    const aboveA0Correct = bandStats.slice(1).reduce((sum, s) => sum + s.correct, 0);
    if (a0.total >= 3 && aboveA0Correct === 0) {
      shouldStop = true;
    }

    // 2. Early Ceiling Confirmation (C2): 3+ C2 passes with strong C1/C2 accuracy
    const c2 = bandStats[6];
    const c1 = bandStats[5];
    const highTotal = c1.total + c2.total;
    const highCorrect = c1.correct + c2.correct;
    if (c2.correct >= 3 && highTotal > 0 && highCorrect / highTotal >= 0.75) {
      shouldStop = true;
    }

    // 3. Mid-band Boundary Convergence: >= 9 items AND at least 2 staircase reversals (oscillating at true boundary)
    if (count >= 9 && reversals >= 2) {
      shouldStop = true;
    }
  }

  const nextSkill = SKILL_ORDER[count % SKILL_ORDER.length];
  return {
    nextBandIdx: bandIdx,
    nextBand: CEFR_ORDER[bandIdx],
    nextSkill,
    reversals,
    count,
    shouldStop,
    bandStats
  };
}

/**
 * Selects the next unseen question matching the adaptive staircase target band & skill.
 */
export function pickNextAdaptiveQuestion(allQuestions = [], history = []) {
  const st = computeAdaptiveState(history);
  if (st.shouldStop) return null;

  const usedIds = new Set(history.map((h) => h.id));
  const unseen = allQuestions.filter((q) => q && q.id && !usedIds.has(q.id));
  if (!unseen.length) return null;

  const targetBand = CEFR_ORDER[st.nextBandIdx];
  const targetSkill = st.nextSkill;

  // Priority 1: exact target band + rotating skill
  const exact = unseen.find((q) => q.level === targetBand && q.skill === targetSkill);
  if (exact) return exact;

  // Priority 2: exact target band, any unseen skill
  const sameBand = unseen.find((q) => q.level === targetBand);
  if (sameBand) return sameBand;

  // Priority 3: closest adjacent band (preferring downward step on beginners, upward on top band)
  const offsets = st.nextBandIdx === 0
    ? [1, 2, 3]
    : st.nextBandIdx === CEFR_ORDER.length - 1
      ? [-1, -2, -3]
      : [-1, 1, -2, 2, -3, 3];

  for (const d of offsets) {
    const b = CEFR_ORDER[st.nextBandIdx + d];
    if (!b) continue;
    const nearExact = unseen.find((q) => q.level === b && q.skill === targetSkill);
    if (nearExact) return nearExact;
    const nearAny = unseen.find((q) => q.level === b);
    if (nearAny) return nearAny;
  }

  return unseen[0];
}

/**
 * Estimates calibrated A0-C2 overall & per-skill profile from an adaptive session.
 * Works cleanly for BOTH adaptive (7-12 questions) and full linear (21-42 questions) sets.
 */
export function scoreAdaptivePlacement(answeredQuestions = [], answersById = {}) {
  const byLevel = Object.fromEntries(CEFR_ORDER.map((lvl) => [lvl, { correct: 0, total: 0 }]));
  const bySkill = {
    vocab: { correct: 0, total: 0, maxPassedIdx: -1, sumBandCorrect: 0, items: [] },
    grammar: { correct: 0, total: 0, maxPassedIdx: -1, sumBandCorrect: 0, items: [] },
    readingListening: { correct: 0, total: 0, maxPassedIdx: -1, sumBandCorrect: 0, items: [] }
  };

  let totalAnswered = 0;
  let totalCorrect = 0;

  for (const q of answeredQuestions) {
    if (!q || !q.id) continue;
    if (answersById[q.id] === undefined) continue;
    const lvl = CEFR_ORDER.includes(q.level) ? q.level : "A1";
    const lvlIdx = CEFR_ORDER.indexOf(lvl);
    const skill = bySkill[q.skill] ? q.skill : "vocab";
    const isCorrect = Number(answersById[q.id]) === Number(q.answerIndex);

    totalAnswered += 1;
    byLevel[lvl].total += 1;
    bySkill[skill].total += 1;
    bySkill[skill].items.push({ lvlIdx, isCorrect });

    if (isCorrect) {
      totalCorrect += 1;
      byLevel[lvl].correct += 1;
      bySkill[skill].correct += 1;
      if (lvlIdx > bySkill[skill].maxPassedIdx) bySkill[skill].maxPassedIdx = lvlIdx;
    }
  }

  // Rasch-style 1-parameter logistic maximum-likelihood ability estimate over theta in [0..6]
  // P(correct | theta, b) = 1 / (1 + exp(-1.55 * (theta - b)))
  // Light Gaussian prior centered at A2 (2.0) prevents degenerate -inf/+inf while staying faithful to evidence.
  let bestTheta = 0;
  let bestLogLik = -Infinity;

  if (totalAnswered > 0 && totalCorrect === 0) {
    bestTheta = 0; // Pure A0 floor when zero answers are correct
  } else if (totalAnswered > 0) {
    const slope = 1.55;
    for (let step = 0; step <= 60; step++) {
      const theta = step / 10; // 0.0 to 6.0 in 0.1 increments
      let ll = -0.025 * Math.pow(theta - 2.0, 2); // very gentle prior
      for (const q of answeredQuestions) {
        if (!q || !q.id || answersById[q.id] === undefined) continue;
        const b = Math.max(0, CEFR_ORDER.indexOf(q.level));
        const isCorrect = Number(answersById[q.id]) === Number(q.answerIndex);
        // Shift difficulty threshold slightly (-0.35) so mastering band b items places solidly at band b
        const p = 1 / (1 + Math.exp(-slope * (theta - (b - 0.35))));
        ll += Math.log(isCorrect ? Math.max(1e-6, p) : Math.max(1e-6, 1 - p));
      }
      if (ll > bestLogLik) {
        bestLogLik = ll;
        bestTheta = theta;
      }
    }
  }

  // Respect explicit A0 floor if all attempted A1+ items were missed
  const aboveA0Correct = CEFR_ORDER.slice(1).reduce((acc, lvl) => acc + byLevel[lvl].correct, 0);
  if (totalAnswered > 0 && aboveA0Correct === 0 && byLevel.A0.total > 0) {
    bestTheta = Math.min(bestTheta, 0.45);
  }
  // Respect explicit C2 ceiling if >= 2 C2 items passed and >= 75% accuracy at C1+C2
  const hiTotal = byLevel.C1.total + byLevel.C2.total;
  const hiCorrect = byLevel.C1.correct + byLevel.C2.correct;
  if (byLevel.C2.correct >= 2 && hiTotal > 0 && hiCorrect / hiTotal >= 0.75) {
    bestTheta = Math.max(bestTheta, 5.75);
  }

  const finalIdx = Math.max(0, Math.min(CEFR_ORDER.length - 1, Math.round(bestTheta)));
  const overall = CEFR_ORDER[finalIdx];

  const skillBand = (sk) => {
    const s = bySkill[sk];
    if (!s || !s.total) return overall;
    if (s.correct === 0) return CEFR_ORDER[Math.max(0, Math.min(finalIdx, 0))];
    // Mini-MLE anchored gently around overall theta
    let bestSk = finalIdx;
    let bestSkLl = -Infinity;
    for (let idx = 0; idx < CEFR_ORDER.length; idx++) {
      let ll = -0.35 * Math.pow(idx - bestTheta, 2);
      for (const it of s.items) {
        const p = 1 / (1 + Math.exp(-1.45 * (idx - (it.lvlIdx - 0.35))));
        ll += Math.log(it.isCorrect ? Math.max(1e-6, p) : Math.max(1e-6, 1 - p));
      }
      if (ll > bestSkLl) {
        bestSkLl = ll;
        bestSk = idx;
      }
    }
    return CEFR_ORDER[bestSk];
  };

  return {
    overall,
    vocab: skillBand("vocab"),
    grammar: skillBand("grammar"),
    readingListening: skillBand("readingListening"),
    accuracyPct: totalAnswered ? Math.round((totalCorrect / totalAnswered) * 100) : 0,
    questionsAnswered: totalAnswered,
    byLevel
  };
}

// Backward-compatible export (used by full-ladder callers and adaptive callers alike)
export function scorePlacementAnswers(questions = [], answersById = {}) {
  const answered = questions.filter((q) => q && q.id && answersById[q.id] !== undefined);
  // If called with an adaptive subset (< 18 items), delegate directly to the adaptive estimator
  if (answered.length > 0 && answered.length < 18) {
    return scoreAdaptivePlacement(answered, answersById);
  }

  const byLevel = Object.fromEntries(CEFR_ORDER.map((lvl) => [lvl, { correct: 0, total: 0 }]));
  const bySkill = {
    vocab: { correct: 0, total: 0 },
    grammar: { correct: 0, total: 0 },
    readingListening: { correct: 0, total: 0 }
  };

  let weightedEarned = 0;
  let weightedMax = 0;

  for (const q of questions) {
    if (!q || !q.id) continue;
    const lvl = CEFR_ORDER.includes(q.level) ? q.level : "A1";
    const lvlWeight = CEFR_ORDER.indexOf(lvl) + 1;
    const skill = bySkill[q.skill] ? q.skill : "vocab";
    const picked = answersById[q.id];
    const isCorrect = Number(picked) === Number(q.answerIndex);

    byLevel[lvl].total += 1;
    bySkill[skill].total += 1;
    weightedMax += lvlWeight;

    if (isCorrect) {
      byLevel[lvl].correct += 1;
      bySkill[skill].correct += 1;
      weightedEarned += lvlWeight;
    }
  }

  let attainedIdx = 0;
  for (let i = 0; i < CEFR_ORDER.length; i++) {
    const stat = byLevel[CEFR_ORDER[i]];
    if (stat.total > 0 && stat.correct / stat.total >= 0.66) {
      attainedIdx = i;
    } else if (i >= 1 && stat.total > 0 && stat.correct === 0) {
      break;
    }
  }

  const ratio = weightedMax > 0 ? weightedEarned / weightedMax : 0;
  const ratioBand = CEFR_ORDER.indexOf(bandFromScoreRatio(ratio));
  const finalIdx = Math.max(0, Math.min(CEFR_ORDER.length - 1, Math.round(attainedIdx * 0.6 + ratioBand * 0.4)));
  const overall = CEFR_ORDER[finalIdx];

  const skillBand = (sk) => {
    const s = bySkill[sk];
    if (!s || !s.total) return overall;
    return bandFromScoreRatio(s.correct / s.total);
  };

  return {
    overall,
    vocab: skillBand("vocab"),
    grammar: skillBand("grammar"),
    readingListening: skillBand("readingListening"),
    accuracyPct: questions.length
      ? Math.round((Object.values(bySkill).reduce((acc, s) => acc + s.correct, 0) / questions.length) * 100)
      : 0,
    byLevel
  };
}
