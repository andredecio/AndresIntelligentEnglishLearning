// public/js/placementScoring.js
// Pure $0.00 CEFR A0-C2 placement scoring & email-gate helper (browser + Node safe)

export const CEFR_ORDER = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"];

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
  // Smoothly maps mastery across 7-tier A0..C2 spectrum
  if (ratio < 0.16) return "A0";
  if (ratio < 0.34) return "A1";
  if (ratio < 0.50) return "A2";
  if (ratio < 0.66) return "B1";
  if (ratio < 0.80) return "B2";
  if (ratio < 0.92) return "C1";
  return "C2";
}

export function scorePlacementAnswers(questions = [], answersById = {}) {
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
    const lvlWeight = CEFR_ORDER.indexOf(lvl) + 1; // A0=1 .. C2=7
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

  // Highest level mastered (>= 2/3 correct) while respecting lower foundation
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
  const finalIdx = Math.max(0, Math.min(CEFR_ORDER.length - 1, Math.round((attainedIdx * 0.6) + (ratioBand * 0.4))));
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
