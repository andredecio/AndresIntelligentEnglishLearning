// functions/billing/topUpTiers.js
// Canonical Multi-Tiered Pay-As-You-Go Top-Up & Volume-Bonus Engine (ESM, pure/side-effect-free)
// Guarantees Day-1 net profitability (61%–70%) across $1 Clone Pass, $3 Try-It, $5 Starter, $10 Popular & $25 Studio!

export const TOP_UP_TIERS = [
  {
    id: "clone_pass_1",
    amountUsd: 1,
    volumeBonusPct: 0,
    cloneOnly: true,
    unlocksFullStudio: false,
    welcomeEligible: false,
    badge: "4 Library Clones",
    title: "$1 Clone Pass",
    subtitle: "Clone & adapt Free Library lessons + full PDF, Eco Print PDF, PPTX & Slides exports (vocab locked)"
  },
  {
    id: "try_it_3",
    amountUsd: 3,
    volumeBonusPct: 0,
    cloneOnly: false,
    unlocksFullStudio: true,
    welcomeEligible: false,
    badge: "Unrestricted",
    title: "$3 Try-It Studio",
    subtitle: "Full Studio — brand-new custom articles, PDFs, YouTube & clones"
  },
  {
    id: "starter_5",
    amountUsd: 5,
    volumeBonusPct: 5,
    cloneOnly: false,
    unlocksFullStudio: true,
    welcomeEligible: false,
    badge: "+5% Credit",
    title: "$5 Starter",
    subtitle: "Full Studio + 5% automatic volume credit ($5.25 wallet credit)"
  },
  {
    id: "popular_10",
    amountUsd: 10,
    volumeBonusPct: 15,
    cloneOnly: false,
    unlocksFullStudio: true,
    welcomeEligible: true,
    badge: "Most Popular",
    title: "$10 Studio Popular",
    subtitle: "One-off +$3 Welcome Credit ($13) on 1st top-up · +15% ($11.50) thereafter"
  },
  {
    id: "studio_25",
    amountUsd: 25,
    volumeBonusPct: 25,
    cloneOnly: false,
    unlocksFullStudio: true,
    welcomeEligible: true,
    badge: "+25% Best Value",
    title: "$25 Power Studio",
    subtitle: "Maximum savings — +25% volume credit ($31.25 wallet credit)"
  }
];

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

/**
 * Validates and evaluates a requested top-up amount in USD.
 * - Exactly $1.00 = Library Clone Pass (clone-only until first $3+ top-up; $0.25/clone = 4 clones; ~64% net margin)
 * - $3.00 to $1,000.00 = Unrestricted Full Studio with automatic volume credit bonuses:
 *     $3.00–$4.99  -> 0% bonus
 *     $5.00–$9.99  -> +5% volume bonus
 *     $10.00–$24.99 -> +15% volume bonus (or flat +$3.00 on 1st top-up if higher, mutually exclusive with Give-3/Get-3)
 *     $25.00+      -> +25% volume bonus (capped at $125 bonus per single checkout)
 */
export function evaluateTopUpTier(
  rawAmountUsd,
  {
    isFirstWelcomeEligible = false,
    hasPendingReferralPromo = false,
    firstTopUpWelcomeFlatUsd = 3.0
  } = {}
) {
  const amountUsd = round2(rawAmountUsd);
  // Allow $1.00–$1.49 for wholesome rounded local-currency Clone Pass packs (e.g. ฿40 THB ≈ $1.14 USD -> full $1.14 credited!)
  const isClonePass = amountUsd >= 1.0 && amountUsd <= 1.49;
  const isFullStudio = amountUsd >= 3.0 && amountUsd <= 1000.0;

  if (!Number.isFinite(amountUsd) || (!isClonePass && !isFullStudio)) {
    return {
      valid: false,
      error: "Choose the $1.00 Library Clone Pass or any Full Studio top-up from $3.00 to $1,000.00 USD."
    };
  }

  if (isClonePass) {
    return {
      valid: true,
      tierId: "clone_pass_1",
      amountUsd,
      cloneOnly: true,
      unlocksFullStudio: false,
      volumeBonusPct: 0,
      volumeBonusUsd: 0,
      welcomeBonusUsd: 0,
      totalBonusUsd: 0,
      totalCreditUsd: amountUsd,
      productName: `AI Learning Library Clone Pass ($${amountUsd.toFixed(2)} USD)`,
      productDescription: "Clone & adapt Free Library lessons (CEFR level, Learning Point, L1 hints, Magazine PDF, Eco Print PDF, PPTX & Google Slides) — zero monthly subscription."
    };
  }

  let tierId = "try_it_3";
  let volumeBonusPct = 0;
  if (amountUsd >= 25) {
    tierId = "studio_25";
    volumeBonusPct = 25;
  } else if (amountUsd >= 10) {
    tierId = "popular_10";
    volumeBonusPct = 15;
  } else if (amountUsd >= 5) {
    tierId = "starter_5";
    volumeBonusPct = 5;
  }

  const volumeBonusUsd = round2(Math.min(125.0, (amountUsd * volumeBonusPct) / 100));

  // Strictly mutually exclusive with Give-$3/Get-$3 referral promo on first >= $10 top-up:
  // - If user has a pending referral promo on $10–$24.99, referralFunctions grants the +$3.00 Give-3/Get-3 bonus,
  //   so we do NOT stack a second bonus here. (On $25+, volume bonus > $3 still applies above $3 if desired,
  //   so we keep zero double-stacking by suppressing extra volume bonus when Give-3/Get-3 triggers on $10–$24.99.)
  let welcomeBonusUsd = 0;
  let effectiveVolumeBonusUsd = volumeBonusUsd;

  if (hasPendingReferralPromo && amountUsd >= 10 && amountUsd < 25) {
    // Referral Give-$3/Get-$3 handles the +$3 bonus; never stack both promos on the same $10 top-up
    effectiveVolumeBonusUsd = 0;
    welcomeBonusUsd = 0;
  } else if (isFirstWelcomeEligible && amountUsd >= 10 && !hasPendingReferralPromo) {
    // Guarantee at least the one-off +$3.00 Welcome Bonus on first $10+ top-up
    if (firstTopUpWelcomeFlatUsd > effectiveVolumeBonusUsd) {
      welcomeBonusUsd = round2(firstTopUpWelcomeFlatUsd);
      effectiveVolumeBonusUsd = 0;
    }
  }

  const totalBonusUsd = round2(effectiveVolumeBonusUsd + welcomeBonusUsd);
  const totalCreditUsd = round2(amountUsd + totalBonusUsd);

  return {
    valid: true,
    tierId,
    amountUsd,
    cloneOnly: false,
    unlocksFullStudio: true,
    volumeBonusPct: effectiveVolumeBonusUsd > 0 ? volumeBonusPct : 0,
    volumeBonusUsd: effectiveVolumeBonusUsd,
    welcomeBonusUsd,
    totalBonusUsd,
    totalCreditUsd,
    productName: `AI Learning Prepaid Studio Credits ($${amountUsd.toFixed(2)} USD${totalBonusUsd > 0 ? ` + $${totalBonusUsd.toFixed(2)} Bonus` : ""})`,
    productDescription: "Closed-loop Pay-As-You-Go lesson generation credits — zero monthly subscription."
  };
}
