// public/js/cefrLpValidation.js
// Shared CEFR ranking and Smart CEFR-change Learning Point (LP) validation helpers.

export const CEFR_RANK = {
  A0: 0,
  A1: 1,
  A2: 2,
  B1: 3,
  B2: 4,
  C1: 5,
  C2: 6
};

export function normalizeCefrRank(level) {
  const key = String(level || "").trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(CEFR_RANK, key) ? CEFR_RANK[key] : null;
}

/**
 * Smart CEFR-Change LP Validation (A4 #8):
 * - If user already chose a Learning Point (LP) calibrated at `lpCefr`,
 *   lowering CEFR below `lpCefr` is BLOCKED and prompts re-selection.
 * - Raising CEFR >= `lpCefr` is ALLOWED while preserving the chosen LP.
 */
export function validateCefrChangeForLp(newCefr, lpCefr, lpName) {
  const cleanLpName = String(lpName || "").trim();
  const nextUpper = String(newCefr || "").trim().toUpperCase();
  const lpUpper = String(lpCefr || "").trim().toUpperCase();
  if (!cleanLpName || !lpUpper) {
    return { allowed: true, mustReselectLp: false, message: "" };
  }
  const nextRank = normalizeCefrRank(nextUpper);
  const lpRank = normalizeCefrRank(lpUpper);
  if (nextRank === null || lpRank === null) {
    return { allowed: true, mustReselectLp: false, message: "" };
  }
  if (nextRank < lpRank) {
    return {
      allowed: false,
      mustReselectLp: true,
      message: `Your selected Learning Point (${cleanLpName}) is calibrated for CEFR ${lpUpper}. Lowering to ${nextUpper} requires choosing a ${nextUpper}-appropriate Learning Point (LP).`
    };
  }
  return { allowed: true, mustReselectLp: false, message: "" };
}
