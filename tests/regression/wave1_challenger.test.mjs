// tests/regression/wave1_challenger.test.mjs
// Gate 2 Challenger Shard 1: Empirical & Adversarial Regression Probes for AI Learning (v1.0.0)

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  calculateCommissionableNetProfitUsd,
  computeUsageCost,
  DEFAULT_USD_PRICING
} from "../../functions/helpers/billingService.js";
import {
  computeReferralShares,
  isSelfReferral,
  canConvertEarningsToWallet,
  canRequestPayout,
  MATURATION_DAYS,
  MIN_WALLET_CONVERT_USD,
  MIN_STRIPE_PAYOUT_USD,
  MIN_WISE_PAYOUT_USD
} from "../../functions/billing/referralFunctions.js";
import { canonicalizeEmail, DISPOSABLE_DOMAINS } from "../../functions/billing/walletFunctions.js";
import {
  DEFAULT_ENABLED_TABS,
  VALID_CEFR_LEVELS,
  sanitizeEnabledTabsForCefr,
  sanitizeUnscrambleItems
} from "../../functions/lessonStudio/compileLessonPayload.js";
import {
  MAX_WORD_CLEARING_DEPTH,
  normalizeWordClearingToken,
  clampClearingDepth,
  deriveHeuristicComponents
} from "../../functions/lessonStudio/wordClearing.js";
import { computeServer8020Score } from "../../functions/lessonStudio/classroomLessonSync.js";
import {
  computeSequentialConformityPct,
  computeAutoGradedScore8020,
  combineWithAcousticScore
} from "../../public/js/session/gradingMath.js";
import { validateCefrChangeForLp, CEFR_RANK } from "../../public/js/cefrLpValidation.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

// =============================================================================
// 1. BILLING, REFERRAL & ANTI-EXPLOITATION EDGE PROBES
// =============================================================================

test("1.1 Billing: calculateCommissionableNetProfitUsd floating-point, zero, negative & full promo credit", () => {
  // Zero & negative charge must yield 0
  assert.equal(calculateCommissionableNetProfitUsd({ customerChargeUsd: 0, rawGoogleCostUsd: 0, promoCreditUsedUsd: 0 }), 0);
  assert.equal(calculateCommissionableNetProfitUsd({ customerChargeUsd: -5.25, rawGoogleCostUsd: 0.1, topUpCostFactor: 1.2, promoCreditUsedUsd: 0 }), 0);

  // Full promo credit funding (promoCreditUsedUsd >= customerChargeUsd) must yield 0 commission
  assert.equal(
    calculateCommissionableNetProfitUsd({ customerChargeUsd: 1.50, rawGoogleCostUsd: 0.25, topUpCostFactor: 1.20, promoCreditUsedUsd: 1.50 }),
    0
  );
  assert.equal(
    calculateCommissionableNetProfitUsd({ customerChargeUsd: 1.50, rawGoogleCostUsd: 0.25, topUpCostFactor: 1.20, promoCreditUsedUsd: 3.00 }),
    0
  );

  // IEEE-754 floating-point precision boundary: 0.3 - 0.1*1.2 - 0.18 === -2.775e-17 -> 0
  assert.equal(
    calculateCommissionableNetProfitUsd({ customerChargeUsd: 0.3, rawGoogleCostUsd: 0.1, topUpCostFactor: 1.2, promoCreditUsedUsd: 0.18 }),
    0
  );

  // TopUpCostFactor > 1 overhead deduction
  assert.equal(
    calculateCommissionableNetProfitUsd({ customerChargeUsd: 2.00, rawGoogleCostUsd: 0.50, topUpCostFactor: 1.35, promoCreditUsedUsd: 0.20 }),
    1.125
  );

  // NaN / Infinity inputs must stay safe and finite >= 0
  assert.equal(
    calculateCommissionableNetProfitUsd({ customerChargeUsd: Infinity, rawGoogleCostUsd: 0, promoCreditUsedUsd: 0 }),
    0
  );
  assert.equal(
    calculateCommissionableNetProfitUsd({ customerChargeUsd: NaN, rawGoogleCostUsd: NaN, promoCreditUsedUsd: NaN }),
    0
  );

  // Negative rawGoogleCostUsd must NOT artificially inflate commissionable net profit above customerChargeUsd
  const negRawProfit = calculateCommissionableNetProfitUsd({
    customerChargeUsd: 1.00,
    rawGoogleCostUsd: -1.00,
    topUpCostFactor: 1.20,
    promoCreditUsedUsd: 0
  });
  assert.ok(
    negRawProfit <= 1.00,
    `Negative rawGoogleCostUsd inflated commissionableNetProfitUsd to ${negRawProfit} (> $1.00 customerChargeUsd)`
  );
});

test("1.2 Billing: computeUsageCost applies TopUpCostFactor > 1 and deducts promoCreditUsedUsd", () => {
  const res = computeUsageCost(
    {
      aiCalls: [{ model: "gemini-2.5-flash", usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 500 } }],
      applyLessonPlatformFee: true,
      promoCreditUsedUsd: 0.25
    },
    DEFAULT_USD_PRICING
  );
  assert.ok(res.customerChargeUsd > res.rawGoogleCostUsd);
  assert.equal(res.platformFeeUsd, DEFAULT_USD_PRICING.lessonPlatformFeeUsd);
  assert.ok(res.commissionableNetProfitUsd <= res.customerChargeUsd - 0.25);

  const fullPromo = computeUsageCost(
    {
      aiCalls: [{ model: "gemini-2.5-flash", usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 500 } }],
      applyLessonPlatformFee: true,
      promoCreditUsedUsd: 10.00
    },
    DEFAULT_USD_PRICING
  );
  assert.equal(fullPromo.commissionableNetProfitUsd, 0);
});

test("1.3 Anti-Exploitation: Self-referral UID, canonicalizeEmail (+tag/dots/googlemail) & disposable domains", () => {
  // Direct & whitespace-padded UID self-referral
  assert.equal(isSelfReferral({ inviterUid: "teacher_1", inviteeUid: "teacher_1" }), true);
  assert.equal(isSelfReferral({ inviterUid: " teacher_1 ", inviteeUid: "teacher_1" }), true);

  // Email canonicalization across Gmail dots, +tag, case, and googlemail.com alias
  const base = canonicalizeEmail("John.Doe@gmail.com");
  const aliasPlus = canonicalizeEmail("  j.o.h.n.d.o.e+promo99@googlemail.com ");
  assert.equal(base.canonical, "johndoe@gmail.com");
  assert.equal(aliasPlus.canonical, "johndoe@gmail.com");
  assert.equal(base.emailHash, aliasPlus.emailHash);
  assert.equal(
    isSelfReferral({
      inviterUid: "u_a",
      inviteeUid: "u_b",
      inviterEmailHash: base.emailHash,
      inviteeEmailHash: aliasPlus.emailHash
    }),
    true
  );

  // Non-Gmail +tag stripping preserves dots
  const nonGmail1 = canonicalizeEmail("a.b+test@outlook.com");
  const nonGmail2 = canonicalizeEmail("a.b@outlook.com");
  assert.equal(nonGmail1.emailHash, nonGmail2.emailHash);

  // Disposable domains blocked
  for (const dom of ["mailinator.com", "YOPMAIL.COM", "10minutemail.com", "guerrillamail.com", "tempmail.com"]) {
    assert.equal(canonicalizeEmail(`throwaway+1@${dom}`).isDisposable, true, `Expected ${dom} to be flagged disposable`);
  }
  assert.ok(DISPOSABLE_DOMAINS.size >= 15);
  assert.equal(canonicalizeEmail("real.teacher@school.edu").isDisposable, false);
});

test("1.4 Payout & Wallet Swap thresholds + High Master Creator 50% gating", () => {
  assert.equal(MATURATION_DAYS, 14);
  assert.equal(MIN_WALLET_CONVERT_USD, 1.0);
  assert.equal(MIN_STRIPE_PAYOUT_USD, 25.0);
  assert.equal(MIN_WISE_PAYOUT_USD, 50.0);

  // Wallet swap < $1 blocked
  assert.equal(canConvertEarningsToWallet(-1), false);
  assert.equal(canConvertEarningsToWallet(0), false);
  assert.equal(canConvertEarningsToWallet(0.9999), false);
  assert.equal(canConvertEarningsToWallet(NaN), false);
  assert.equal(canConvertEarningsToWallet(1.0), true);

  // Payout < $25 Stripe Connect / < $50 Wise blocked
  assert.equal(canRequestPayout({ availableUsd: 0, method: "stripe_connect" }), false);
  assert.equal(canRequestPayout({ availableUsd: 24.99, method: "stripe_connect" }), false);
  assert.equal(canRequestPayout({ availableUsd: 25.0, method: "stripe_connect" }), true);
  assert.equal(canRequestPayout({ availableUsd: 49.99, method: "wise" }), false);
  assert.equal(canRequestPayout({ availableUsd: 50.0, method: "wise" }), true);

  // Unapproved / unknown advocate tiers must NOT receive 50%
  for (const tier of ["standard", "standard_10_1", "pending", "unapproved", "", null, undefined]) {
    const share = computeReferralShares({ commissionableNetProfitUsd: 100, tier1AdvocateTier: tier, hasTier2: true });
    assert.equal(share.tier1Pct, 0.10, `Tier ${String(tier)} should yield 10%`);
    assert.equal(share.tier1Usd, 10);
    assert.equal(share.tier2Usd, 1);
  }

  // Approved High Master Creator tier (both spec "high_master_50" and "high_master" must work or be aligned)
  const hmc = computeReferralShares({ commissionableNetProfitUsd: 100, tier1AdvocateTier: "high_master", hasTier2: false });
  assert.equal(hmc.tier1Pct, 0.50);
  assert.equal(hmc.tier1Usd, 50);

  // Spec contract check: SPEC.md §4.1 A8 specifies "high_master_50" and invitedQualifiedCount >= minimumInvitedUsers
  const referralSrc = readFileSync(path.join(ROOT, "functions/billing/referralFunctions.js"), "utf8");
  assert.match(
    referralSrc,
    /invitedQualifiedCount/,
    "referralFunctions.js must verify invitedQualifiedCount (qualified/settled referrals) before granting High Master 50%"
  );
  const hmcSpecAlias = computeReferralShares({ commissionableNetProfitUsd: 100, tier1AdvocateTier: "high_master_50", hasTier2: false });
  assert.equal(
    hmcSpecAlias.tier1Pct,
    0.50,
    "computeReferralShares should recognize SPEC.md advocateTier 'high_master_50'"
  );
});

// =============================================================================
// 2. GRADING, A0 CALIBRATION, UNSCRAMBLE & WORD-CLEARING BOUNDARY PROBES
// =============================================================================

test("2.1 A0 active tab list excludes a_form & d_prac_meaning; g_comp -> k_gap_text -> l_true_false adjacency holds across A0..C2", () => {
  for (const lvl of ["A0", "A1", "A2", "B1", "B2", "C1", "C2"]) {
    assert.ok(VALID_CEFR_LEVELS.has(lvl), `Missing CEFR level ${lvl}`);
    const tabs = sanitizeEnabledTabsForCefr(DEFAULT_ENABLED_TABS, lvl);
    if (lvl === "A0") {
      assert.equal(tabs.includes("a_form"), false, "A0 must exclude a_form");
      assert.equal(tabs.includes("d_prac_meaning"), false, "A0 must exclude d_prac_meaning");
    } else {
      assert.equal(tabs.includes("a_form"), true, `${lvl} should include a_form`);
      assert.equal(tabs.includes("d_prac_meaning"), true, `${lvl} should include d_prac_meaning`);
    }
    const gIdx = tabs.indexOf("g_comp");
    const kIdx = tabs.indexOf("k_gap_text");
    const lIdx = tabs.indexOf("l_true_false");
    assert.ok(gIdx >= 0, `${lvl} missing g_comp`);
    assert.equal(kIdx, gIdx + 1, `${lvl}: k_gap_text must immediately follow g_comp`);
    assert.equal(lIdx, kIdx + 1, `${lvl}: l_true_false must immediately follow k_gap_text`);
  }

  // Also verify sessionApp.js ALL_TAB_DEFS enforces identical adjacency & A0 exclusion
  const sessionAppSrc = readFileSync(path.join(ROOT, "public/js/session/sessionApp.js"), "utf8");
  const tabIds = [...sessionAppSrc.matchAll(/\{\s*id:\s*"([^"]+)",\s*stage:/g)].map((m) => m[1]);
  const gS = tabIds.indexOf("g_comp");
  const kS = tabIds.indexOf("k_gap_text");
  const lS = tabIds.indexOf("l_true_false");
  assert.ok(gS >= 0 && kS === gS + 1 && lS === kS + 1, "sessionApp.js ALL_TAB_DEFS must have g_comp -> k_gap_text -> l_true_false adjacent");
  assert.match(sessionAppSrc, /enabledSet\.delete\("a_form"\)/);
  assert.match(sessionAppSrc, /enabledSet\.delete\("d_prac_meaning"\)/);
});

test("2.2 Unscramble period/punctuation stripping on edge sentences & trailing-whitespace tokens", () => {
  // Standard edge sentences
  const basic = sanitizeUnscrambleItems([
    { target: ["Hello", "world."], hint: "Greeting" },
    { target: ["Dr.", "Smith", "went", "home."], hint: "Person" },
    { target: ["Go..."], hint: "Action" }
  ]);
  assert.deepEqual(basic[0].target, ["Hello", "world"]);
  assert.deepEqual(basic[1].target, ["Dr", "Smith", "went", "home"]);
  assert.deepEqual(basic[2].target, ["Go"]);

  // Edge case: tokens with trailing/leading whitespace around periods or multi-dot tokens
  const padded = sanitizeUnscrambleItems([
    { target: ["Hello", "world. ", " .. ", " ... "], hint: "Padded period edge case" }
  ]);
  assert.deepEqual(
    padded[0].target,
    ["Hello", "world"],
    `Whitespace around periods was not stripped/filtered properly: got ${JSON.stringify(padded[0].target)}`
  );
});

test("2.3 Word-Clearing depth strictly capped <= 4, token normalization on empty/huge strings, and $0.00 tier safety", () => {
  assert.equal(MAX_WORD_CLEARING_DEPTH, 4);
  for (const d of [-10, -1, 0, NaN, Infinity, -Infinity, null, undefined, ""]) {
    assert.equal(clampClearingDepth(d), 1, `clampClearingDepth(${String(d)}) should clamp to 1`);
  }
  assert.equal(clampClearingDepth(1), 1);
  assert.equal(clampClearingDepth(2), 2);
  assert.equal(clampClearingDepth(3), 3);
  assert.equal(clampClearingDepth(4), 4);
  for (const d of [5, 6, 10, 999]) {
    assert.equal(clampClearingDepth(d), 4, `clampClearingDepth(${d}) must cap at 4`);
  }

  // Empty, punctuation-only, and huge strings
  assert.equal(normalizeWordClearingToken(""), "");
  assert.equal(normalizeWordClearingToken("   ...!!!   "), "");
  assert.equal(normalizeWordClearingToken("123456"), "");
  const huge = "a".repeat(10000);
  const normHuge = normalizeWordClearingToken(huge);
  assert.equal(normHuge.length, 48);
  assert.equal(normHuge, "a".repeat(48));

  const comp = deriveHeuristicComponents("unbelievable");
  assert.equal(comp.prefix, "un");
  assert.equal(comp.suffix, "able");
  assert.equal(comp.root, "believ");

  // Static check on wordClearing.js: $0.00 tier guards & refundLessonAiSpend argument signature
  const wcSrc = readFileSync(path.join(ROOT, "functions/lessonStudio/wordClearing.js"), "utf8");
  assert.match(wcSrc, /if \(!canUsePaidAi\)[\s\S]*aiUsed:\s*false/);
  assert.match(wcSrc, /lesson\.advancedAi\?\.enabled === true/);
  assert.match(wcSrc, /lesson\.advancedAi\?\.wordClearingAiEnabled !== false/);

  // Verify refundLessonAiSpend calls pass (lessonId, hold.teacherUid, hold.holdId, ...)
  const refundCalls = [...wcSrc.matchAll(/refundLessonAiSpend\(([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(refundCalls.length >= 2, "Expected refundLessonAiSpend error-recovery calls in wordClearing.js");
  for (const args of refundCalls) {
    assert.ok(
      args.includes("hold.teacherUid"),
      `wordClearing.js calls refundLessonAiSpend(${args}) missing hold.teacherUid (2nd arg per billingService.js)!`
    );
  }
});

test("2.4 90/10 weighted grading math boundaries, unopened 0%, tightened attempt-decay contract & 60/40 acoustic blend", () => {
  // Unopened lesson (no answered items) must be 0%, even with 100% conformity
  const unopened = computeAutoGradedScore8020({ scoresIterable: [], sequentialConformityPct: 100 });
  assert.equal(unopened.autoGradedScorePct, 0);

  // 0% mastery + 100% conformity = 10%
  const zeroMasteryFullConf = computeAutoGradedScore8020({ scoresIterable: [0, 0], sequentialConformityPct: 100 });
  assert.equal(zeroMasteryFullConf.autoGradedScorePct, 10);
  assert.equal(computeServer8020Score({ firstAttemptMasteryPct: 0, sequentialConformityPct: 100 }), 10);

  // 100% mastery + 100% conformity = 100%
  const perfect = computeAutoGradedScore8020({ scoresIterable: [100, 100, 100], sequentialConformityPct: 100 });
  assert.equal(perfect.autoGradedScorePct, 100);
  assert.equal(computeServer8020Score({ firstAttemptMasteryPct: 100, sequentialConformityPct: 100 }), 100);

  // 100% mastery + 0% conformity = 90%
  assert.equal(computeAutoGradedScore8020({ scoresIterable: [100], sequentialConformityPct: 0 }).autoGradedScorePct, 90);
  assert.equal(computeServer8020Score({ firstAttemptMasteryPct: 100, sequentialConformityPct: 0 }), 90);

  // Out-of-bounds clamping
  assert.equal(computeServer8020Score({ firstAttemptMasteryPct: 150, sequentialConformityPct: 150 }), 100);
  assert.equal(computeServer8020Score({ firstAttemptMasteryPct: -50, sequentialConformityPct: -20 }), 0);

  // Sequential conformity ratios
  assert.equal(computeSequentialConformityPct({ sequentialMoves: 0, outOfOrderMoves: 0 }), 100);
  assert.equal(computeSequentialConformityPct({ sequentialMoves: 0, outOfOrderMoves: 4 }), 0);
  assert.equal(computeSequentialConformityPct({ sequentialMoves: 3, outOfOrderMoves: 1 }), 75);

  // 60/40 acoustic blend boundaries
  assert.equal(combineWithAcousticScore(100, 100), 100);
  assert.equal(combineWithAcousticScore(0, 100), 40);
  assert.equal(combineWithAcousticScore(100, 0), 60);
  assert.equal(combineWithAcousticScore(85, null), 85);
  assert.equal(combineWithAcousticScore(85, NaN), 85);

  // Verify tightened attempt decay formula in sessionApp.js (binary T/F 100/0; 3+ choices 100/40/0; hint cap 50; reveal 0)
  const sessionAppSrc = readFileSync(path.join(ROOT, "public/js/session/sessionApp.js"), "utf8");
  assert.match(sessionAppSrc, /isBinary[\s\S]*entry\.wrongCount === 0 \? 100 : 0/);
  assert.match(sessionAppSrc, /entry\.wrongCount === 0 \? 100 : entry\.wrongCount === 1 \? 40 : 0/);
  assert.match(sessionAppSrc, /entry\.hintUsed \? Math\.min\(base, 50\) : base/);
});

test("2.5 Smart CEFR-change LP validation across all 7x7 (49) CEFR pairs A0..C2", () => {
  const levels = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"];
  assert.equal(levels.length, 7);

  let blockedCount = 0;
  let allowedCount = 0;
  for (const newCefr of levels) {
    for (const lpCefr of levels) {
      const res = validateCefrChangeForLp(newCefr, lpCefr, "Sample LP");
      if (CEFR_RANK[newCefr] < CEFR_RANK[lpCefr]) {
        assert.equal(res.allowed, false, `Expected lowering ${lpCefr} -> ${newCefr} to be BLOCKED`);
        assert.equal(res.mustReselectLp, true);
        blockedCount++;
      } else {
        assert.equal(res.allowed, true, `Expected ${lpCefr} -> ${newCefr} to be ALLOWED`);
        assert.equal(res.mustReselectLp, false);
        allowedCount++;
      }
    }
  }
  assert.equal(blockedCount, 21);
  assert.equal(allowedCount, 28);
});

// =============================================================================
// 3. STATIC SECURITY, FROSTING & ASSET PROBES
// =============================================================================

test("3.1 Zero backdrop-filter / backdrop-blur anywhere in Layer 3", () => {
  const layer3Files = [
    path.join(ROOT, "public/session.html"),
    path.join(ROOT, "public/starter-library.html"),
    path.join(ROOT, "public/level-test.html"),
    ...readdirSync(path.join(ROOT, "public/js/session"))
      .filter((f) => f.endsWith(".js"))
      .map((f) => path.join(ROOT, "public/js/session", f))
  ];

  for (const filePath of layer3Files) {
    const content = readFileSync(filePath, "utf8");
    assert.equal(
      /backdrop-filter|-webkit-backdrop-filter|backdrop-blur/i.test(content),
      false,
      `Forbidden backdrop-filter/backdrop-blur found in Layer 3 file: ${path.relative(ROOT, filePath)}`
    );
  }
});

test("3.2 Waiting-eye media budget (<= 1 MB) and starter_library.json A0..C2 integrity", () => {
  const mp4Path = path.join(ROOT, "public/assets/brand/eye-waiting-living.mp4");
  const mp4Stat = statSync(mp4Path);
  assert.ok(mp4Stat.size > 0 && mp4Stat.size <= 1024 * 1024, `eye-waiting-living.mp4 size ${mp4Stat.size} exceeds 1 MB`);

  const posterPath = path.join(ROOT, "public/assets/brand/eye-waiting-poster.webp");
  const posterStat = statSync(posterPath);
  assert.ok(posterStat.size > 0 && posterStat.size <= 150 * 1024, `eye-waiting-poster.webp size ${posterStat.size} exceeds 150 KB`);

  const starter = JSON.parse(readFileSync(path.join(ROOT, "public/assets/cdn/starter_library.json"), "utf8"));
  const levels = ["a0", "a1", "a2", "b1", "b2", "c1", "c2"];
  for (const lvl of levels) {
    const lesson = starter.lessons?.[`starter_${lvl}`];
    assert.ok(lesson, `Missing starter_${lvl} in starter_library.json`);
    assert.equal(lesson.CEFR_LEVEL, lvl.toUpperCase());

    const gIdx = lesson.enabledTabs.indexOf("g_comp");
    const kIdx = lesson.enabledTabs.indexOf("k_gap_text");
    const lIdx = lesson.enabledTabs.indexOf("l_true_false");
    assert.ok(gIdx >= 0 && kIdx === gIdx + 1 && lIdx === kIdx + 1, `starter_${lvl} tab order g_comp -> k_gap_text -> l_true_false broken`);

    if (lvl === "a0") {
      assert.equal(lesson.enabledTabs.includes("a_form"), false, "starter_a0 must omit a_form");
      assert.equal(lesson.enabledTabs.includes("d_prac_meaning"), false, "starter_a0 must omit d_prac_meaning");
      for (const q of lesson.quizItems || []) {
        assert.ok((q.options || []).length <= 3, "starter_a0 quizItems must have <= 3 options");
      }
      assert.ok((lesson.transforms || []).length <= 2, "starter_a0 transforms must be <= 2");
    }
  }
});
