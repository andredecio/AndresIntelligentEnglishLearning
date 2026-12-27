// tests/wave1_unit.test.mjs
// Wave 1 (v1.0.0) Unit & Smoke Tests for AI Learning Modules A1-A9

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  computeSequentialConformityPct,
  computeAutoGradedScore8020,
  combineWithAcousticScore
} from "../public/js/session/gradingMath.js";
import { validateCefrChangeForLp } from "../public/js/cefrLpValidation.js";
import {
  shouldBypassEmailGate,
  extractReferrerFromSearch,
  scorePlacementAnswers
} from "../public/js/placementScoring.js";
import {
  getRuntimeFlags,
  emitTelemetryEvent,
  buildClientEventsV1Envelope,
  buildClientOpsV1Incident,
  DEFAULT_RUNTIME_FLAGS
} from "../public/js/telemetryBridge.js";

import {
  DEFAULT_ENABLED_TABS,
  VALID_CEFR_LEVELS,
  sanitizeEnabledTabsForCefr,
  sanitizeUnscrambleItems
} from "../functions/lessonStudio/compileLessonPayload.js";
import {
  MAX_WORD_CLEARING_DEPTH,
  normalizeWordClearingToken,
  clampClearingDepth,
  deriveHeuristicComponents
} from "../functions/lessonStudio/wordClearing.js";
import {
  computeServer8020Score,
  signAttemptBeaconToken,
  verifyAttemptBeaconToken
} from "../functions/lessonStudio/classroomLessonSync.js";
import {
  buildExportWordsearchGrid,
  buildExportCrosswordData,
  buildSessionActivityUrl,
  buildMagazinePdfBytes,
  buildMagazinePptxBuffer
} from "../functions/lessonStudio/exportLessonFunctions.js";
import { calculateCommissionableNetProfitUsd } from "../functions/helpers/billingService.js";
import {
  computeReferralShares,
  isSelfReferral,
  canConvertEarningsToWallet,
  canRequestPayout
} from "../functions/billing/referralFunctions.js";
import { canonicalizeEmail } from "../functions/billing/walletFunctions.js";
import { evaluateTopUpTier } from "../functions/billing/topUpTiers.js";
import {
  classifyLessonForAccountErasure,
  isGracePeriodElapsed,
  COMMUNITY_EDUCATOR_LABEL
} from "../functions/billing/accountClosure.js";
import {
  fetchServerRuntimeFlags,
  emitEcosystemEvent,
  buildEventsV1Envelope,
  buildOpsV1IncidentPayload,
  DEFAULT_SERVER_FLAGS
} from "../functions/helpers/ecosystemBridge.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("A1.8 & A1.3/A1.4: Tab order g_comp -> k_gap_text -> l_true_false and A0 tab sanitization", () => {
  const gIdx = DEFAULT_ENABLED_TABS.indexOf("g_comp");
  const kIdx = DEFAULT_ENABLED_TABS.indexOf("k_gap_text");
  const lIdx = DEFAULT_ENABLED_TABS.indexOf("l_true_false");
  assert.ok(gIdx >= 0 && kIdx > gIdx && lIdx > kIdx, "Tab order must be g_comp -> k_gap_text -> l_true_false");

  assert.ok(VALID_CEFR_LEVELS.has("A0"));
  const a0Tabs = sanitizeEnabledTabsForCefr(DEFAULT_ENABLED_TABS, "A0");
  assert.equal(a0Tabs.includes("a_form"), false);
  assert.equal(a0Tabs.includes("d_prac_meaning"), false);
  assert.equal(a0Tabs.includes("b_meaning"), true);

  const b1Tabs = sanitizeEnabledTabsForCefr(DEFAULT_ENABLED_TABS, "B1");
  assert.equal(b1Tabs.includes("a_form"), true);
  assert.equal(b1Tabs.includes("d_prac_meaning"), true);
});

test("A1.6: Unscramble sanitization strips standalone and trailing periods", () => {
  const cleaned = sanitizeUnscrambleItems([
    { target: ["Maya", "is", "at", "home.", "."], hint: "Where" },
    { target: [".", "Tea", "is", "warm."], hint: "Drink" }
  ]);
  assert.deepEqual(cleaned[0].target, ["Maya", "is", "at", "home"]);
  assert.deepEqual(cleaned[1].target, ["Tea", "is", "warm"]);
});

test("A4.8: Smart CEFR-change LP validation blocks lowering below LP, allows raising", () => {
  const blocked = validateCefrChangeForLp("A2", "B2", "Inversion");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.mustReselectLp, true);

  const allowedUp = validateCefrChangeForLp("C1", "B1", "Conditionals");
  assert.equal(allowedUp.allowed, true);
  assert.equal(allowedUp.mustReselectLp, false);

  const allowedNoLp = validateCefrChangeForLp("A0", null, "");
  assert.equal(allowedNoLp.allowed, true);
});

test("A2: Word-Clearing depth capped <= 4 and heuristic morphology extraction", () => {
  assert.equal(MAX_WORD_CLEARING_DEPTH, 4);
  assert.equal(clampClearingDepth(0), 1);
  assert.equal(clampClearingDepth(3), 3);
  assert.equal(clampClearingDepth(99), 4);
  assert.equal(normalizeWordClearingToken("  Re-Playable! "), "re-playable");

  const comp = deriveHeuristicComponents("unhappily");
  assert.equal(comp.prefix, "un");
  assert.equal(comp.suffix, "ly");
  assert.ok(comp.root.length >= 2);
});

test("A5: Placement test $0.00 scoring, email gate bypass, and Starter Library JSON schema", () => {
  assert.equal(shouldBypassEmailGate("?em=abc@x.com"), true);
  assert.equal(shouldBypassEmailGate("?src=email"), true);
  assert.equal(shouldBypassEmailGate("?token=tok_1"), true);
  assert.equal(shouldBypassEmailGate("?ref=creator99"), false);
  assert.equal(extractReferrerFromSearch("?ref=creator_99"), "creator_99");

  const placementPack = JSON.parse(
    readFileSync(path.join(ROOT, "public/assets/cdn/placement_a0_c2.json"), "utf8")
  );
  assert.ok(placementPack.questions.length >= 21);

  const allRight = Object.fromEntries(placementPack.questions.map((q) => [q.id, q.answerIndex]));
  const c2Res = scorePlacementAnswers(placementPack.questions, allRight);
  assert.equal(c2Res.overall, "C2");
  assert.equal(c2Res.accuracyPct, 100);

  const noneRight = Object.fromEntries(placementPack.questions.map((q) => [q.id, (q.answerIndex + 1) % 4]));
  const a0Res = scorePlacementAnswers(placementPack.questions, noneRight);
  assert.equal(a0Res.overall, "A0");

  const starterPack = JSON.parse(
    readFileSync(path.join(ROOT, "public/assets/cdn/starter_library.json"), "utf8")
  );
  const validTabSet = new Set(DEFAULT_ENABLED_TABS);
  for (const lvl of ["a0", "a1", "a2", "b1", "b2", "c1", "c2"]) {
    const lesson = starterPack.lessons?.[`starter_${lvl}`];
    assert.ok(lesson, `Missing starter_${lvl}`);
    assert.equal(lesson.CEFR_LEVEL, lvl.toUpperCase());
    for (const tabId of lesson.enabledTabs) {
      assert.ok(validTabSet.has(tabId), `starter_${lvl} contains invalid tabId "${tabId}"`);
    }
    assert.equal(lesson.enabledTabs.includes("f_listening"), true);
    assert.equal(lesson.enabledTabs.includes("i_gap_sent"), true);
    assert.equal(lesson.enabledTabs.includes("o_img_match"), true);
    if (lvl === "a0") {
      assert.equal(lesson.enabledTabs.includes("a_form"), false);
      assert.equal(lesson.enabledTabs.includes("d_prac_meaning"), false);
      assert.equal(lesson.transforms.length, 2);
    }
    const g = lesson.enabledTabs.indexOf("g_comp");
    const k = lesson.enabledTabs.indexOf("k_gap_text");
    const l = lesson.enabledTabs.indexOf("l_true_false");
    assert.ok(g >= 0 && k > g && l > k, `starter_${lvl} tab order check`);
    assert.equal(JSON.stringify(lesson.Main_Text).includes("<span"), false);
  }
});

test("A6: 90/10 Weighted Auto-Grading, Sequential Conformity, 60/40 Acoustic blend & Bound Beacon Token", () => {
  assert.equal(computeSequentialConformityPct({ sequentialMoves: 10, outOfOrderMoves: 0 }), 100);
  assert.equal(computeSequentialConformityPct({ sequentialMoves: 3, outOfOrderMoves: 1 }), 75);

  const full = computeAutoGradedScore8020({ scoresIterable: [100, 100], sequentialConformityPct: 100 });
  assert.equal(full.autoGradedScorePct, 100);

  const mixed = computeAutoGradedScore8020({ scoresIterable: [80], sequentialConformityPct: 50 });
  assert.equal(mixed.autoGradedScorePct, 77); // 80*0.9 + 50*0.1 = 72 + 5 = 77

  const unopened = computeAutoGradedScore8020({ scoresIterable: [], sequentialConformityPct: 100 });
  assert.equal(unopened.autoGradedScorePct, 0);

  assert.equal(computeServer8020Score({ firstAttemptMasteryPct: 80, sequentialConformityPct: 50 }), 77);
  assert.equal(combineWithAcousticScore(80, 90), 84); // 80*0.6 + 90*0.4
  assert.equal(combineWithAcousticScore(77, null), 77);

  const bTok = signAttemptBeaconToken("att_1", "stu_1", { lessonId: "les_1", classroomCourseId: "cls_1" });
  assert.equal(verifyAttemptBeaconToken(bTok, { expectedLessonId: "les_1" })?.studentUid, "stu_1");
  assert.equal(verifyAttemptBeaconToken(bTok, { expectedLessonId: "other_les" }), null);
});

test("A7: Magazine-Grade PDF (%PDF-) & PPTX (PK) exports + deterministic grids & session URLs", async () => {
  const starterPack = JSON.parse(
    readFileSync(path.join(ROOT, "public/assets/cdn/starter_library.json"), "utf8")
  );
  const sample = starterPack.lessons.starter_a1;

  const ws = buildExportWordsearchGrid(sample.vocabulary);
  assert.ok(ws.size >= 10 && ws.grid.length === ws.size && ws.wordBank.length > 0);
  const cw = buildExportCrosswordData(sample.vocabulary);
  assert.ok(cw.rows > 0 && cw.cols > 0 && (cw.across.length + cw.down.length) > 0);

  const url = buildSessionActivityUrl("starter_a1");
  assert.match(url, /\/session\/starter_a1$/);

  const pdfBytes = await buildMagazinePdfBytes("starter_a1", sample, { fetchImages: false });
  assert.equal(pdfBytes.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(pdfBytes.toString("latin1").includes("/session/starter_a1"));

  const pptxBuf = await buildMagazinePptxBuffer("starter_a1", sample, { fetchImages: false });
  assert.equal(pptxBuf.subarray(0, 2).toString("ascii"), "PK");
  assert.ok(pptxBuf.length > 5000);
});

test("A8: Net-Profit separation, Referral 10%/1% & 50% HMC shares, anti-exploitation & account closure", () => {
  const net = calculateCommissionableNetProfitUsd({
    customerChargeUsd: 1.45,
    rawGoogleCostUsd: 0.50,
    topUpCostFactor: 1.20,
    promoCreditUsedUsd: 0.10
  });
  assert.equal(net, 0.75);
  assert.equal(
    calculateCommissionableNetProfitUsd({ customerChargeUsd: 1.0, rawGoogleCostUsd: -5, promoCreditUsedUsd: 0 }),
    1.0
  );
  assert.equal(
    calculateCommissionableNetProfitUsd({ customerChargeUsd: 0.5, rawGoogleCostUsd: 0.5, promoCreditUsedUsd: 2 }),
    0
  );

  const std = computeReferralShares({ commissionableNetProfitUsd: 10, tier1AdvocateTier: "standard_10_1", hasTier2: true });
  assert.equal(std.tier1Usd, 1.0);
  assert.equal(std.tier2Usd, 0.1);

  const hmc = computeReferralShares({ commissionableNetProfitUsd: 10, tier1AdvocateTier: "high_master_50", hasTier2: true, invitedQualifiedCount: 10 });
  assert.equal(hmc.tier1Usd, 5.0);
  assert.equal(hmc.tier2Usd, 0.1);

  const hmcBelowMin = computeReferralShares({ commissionableNetProfitUsd: 10, tier1AdvocateTier: "high_master_50", hasTier2: false, invitedQualifiedCount: 3 });
  assert.equal(hmcBelowMin.tier1Usd, 1.0);

  assert.equal(isSelfReferral({ inviterUid: "u1", inviteeUid: "u1" }), true);
  assert.equal(isSelfReferral({ inviterUid: "u1", inviteeUid: "u2", inviterEmailHash: "abc", inviteeEmailHash: "abc" }), true);
  assert.equal(isSelfReferral({ inviterUid: "u1", inviteeUid: "u2", inviterCardFingerprint: "fp1", inviteeCardFingerprint: "fp1" }), true);
  assert.equal(isSelfReferral({ inviterUid: "u1", inviteeUid: "u2", inviterEmailHash: "a", inviteeEmailHash: "b" }), false);

  const e1 = canonicalizeEmail("J.Doe+promo@gmail.com");
  const e2 = canonicalizeEmail("jdoe@gmail.com");
  assert.equal(e1.emailHash, e2.emailHash);
  assert.equal(canonicalizeEmail("x@mailinator.com").isDisposable, true);

  assert.equal(canConvertEarningsToWallet(0.99), false);
  assert.equal(canConvertEarningsToWallet(1.0), true);
  assert.equal(canRequestPayout({ availableUsd: 24.99, method: "stripe_connect" }), false);
  assert.equal(canRequestPayout({ availableUsd: 25.0, method: "stripe_connect" }), true);
  assert.equal(canRequestPayout({ availableUsd: 49.99, method: "wise" }), false);
  assert.equal(canRequestPayout({ availableUsd: 50.0, method: "wise" }), true);

  const keep = classifyLessonForAccountErasure({ eternalised: true });
  assert.equal(keep.action, "anonymize_preserve");
  assert.equal(keep.authorDisplayName, COMMUNITY_EDUCATOR_LABEL);
  assert.equal(classifyLessonForAccountErasure({ eternalised: false }).action, "delete");

  const now = 1_700_000_000_000;
  assert.equal(isGracePeriodElapsed(now + 1000, now), false);
  assert.equal(isGracePeriodElapsed(now - 1, now), true);
});

test("A9: Telemetry & Ecosystem Bridge fail-open defaults & strict events/v1 + ops/v1 conformance", async () => {
  const failingFetch = async () => {
    throw new Error("Network offline");
  };
  const clientFlags = await getRuntimeFlags({ fetchImpl: failingFetch });
  assert.deepEqual(clientFlags, DEFAULT_RUNTIME_FLAGS);
  const clientEv = await emitTelemetryEvent("placement_completed", {}, { endpoint: "https://example.invalid/events", fetchImpl: failingFetch });
  assert.equal(clientEv.sent, false);

  const serverFlags = await fetchServerRuntimeFlags({ fetchImpl: failingFetch });
  assert.deepEqual(serverFlags, DEFAULT_SERVER_FLAGS);
  const serverEv = await emitEcosystemEvent("lesson_created", {}, { fetchImpl: failingFetch });
  assert.equal(serverEv.ok, false);

  const ALLOWED_EVENT_ROOT = new Set(["eventId", "schemaVersion", "tenantId", "eventName", "occurredAt", "actor", "consent", "attribution", "payload"]);
  const evServer = buildEventsV1Envelope({
    eventName: "placement_completed",
    actor: { email: "test@example.com", role: "material_creator", learnerGroup: "teacher" },
    consent: { emailMarketing: true, messaging: false, adRetargeting: false }
  });
  assert.equal(evServer.schemaVersion, "events/v1");
  assert.equal(evServer.tenantId, "ai-learning");
  assert.ok(/^[a-f0-9]{64}$/.test(evServer.actor.emailHash));
  for (const k of Object.keys(evServer)) assert.ok(ALLOWED_EVENT_ROOT.has(k), `Unexpected event key ${k}`);

  const evClient = buildClientEventsV1Envelope("showcase_or_clone_opened", { lessonId: "starter_a1" });
  assert.equal(evClient.schemaVersion, "events/v1");
  assert.equal(evClient.tenantId, "ai-learning");
  assert.equal("email" in evClient.actor, false);

  const ALLOWED_OPS_ROOT = new Set(["schemaVersion", "tenantId", "appVersion", "category", "route", "deviceProfile", "locale", "stackFingerprint", "message", "scrubbedConsoleTail", "reporterEmail", "severityHint", "surface", "sessionHash"]);
  const opsServer = buildOpsV1IncidentPayload({ category: "cost_anomaly", message: "Cap near 90%" });
  assert.equal(opsServer.schemaVersion, "ops/v1");
  assert.equal(opsServer.tenantId, "ai-learning");
  for (const k of Object.keys(opsServer)) assert.ok(ALLOWED_OPS_ROOT.has(k), `Unexpected ops key ${k}`);

  const opsClient = buildClientOpsV1Incident({ category: "runtime_error", message: "Test" });
  assert.equal(opsClient.schemaVersion, "ops/v1");
  assert.equal(opsClient.tenantId, "ai-learning");
  for (const k of Object.keys(opsClient)) assert.ok(ALLOWED_OPS_ROOT.has(k), `Unexpected client ops key ${k}`);
});

test("A10: Multi-Tiered Top-Up Ladder ($1 Clone Pass, $3, $5, $10, $25) & Eco Print PDF", async () => {
  // $1 Clone Pass: cloneOnly, 0% bonus, does not unlock full studio
  const t1 = evaluateTopUpTier(1, { isFirstWelcomeEligible: true });
  assert.equal(t1.valid, true);
  assert.equal(t1.tierId, "clone_pass_1");
  assert.equal(t1.cloneOnly, true);
  assert.equal(t1.unlocksFullStudio, false);
  assert.equal(t1.totalCreditUsd, 1);

  // Ambiguous $2 blocked cleanly
  assert.equal(evaluateTopUpTier(2).valid, false);
  assert.equal(evaluateTopUpTier(0.5).valid, false);

  // $3 Try-It unlocks Full Studio with 0% bonus
  const t3 = evaluateTopUpTier(3);
  assert.equal(t3.valid, true);
  assert.equal(t3.unlocksFullStudio, true);
  assert.equal(t3.totalCreditUsd, 3);

  // $5 Starter (+5% volume bonus = $5.25)
  const t5 = evaluateTopUpTier(5);
  assert.equal(t5.totalBonusUsd, 0.25);
  assert.equal(t5.totalCreditUsd, 5.25);

  // $10 Popular: first-time welcome = +$3 ($13.00); repeat = +15% ($11.50); referred = $0 extra here (Give-3/Get-3 never stacks!)
  const t10First = evaluateTopUpTier(10, { isFirstWelcomeEligible: true, hasPendingReferralPromo: false });
  assert.equal(t10First.totalCreditUsd, 13);
  const t10Repeat = evaluateTopUpTier(10, { isFirstWelcomeEligible: false, hasPendingReferralPromo: false });
  assert.equal(t10Repeat.totalCreditUsd, 11.5);
  const t10Ref = evaluateTopUpTier(10, { isFirstWelcomeEligible: true, hasPendingReferralPromo: true });
  assert.equal(t10Ref.totalBonusUsd, 0);

  // $25 Power Studio (+25% volume bonus = $31.25)
  const t25 = evaluateTopUpTier(25, { isFirstWelcomeEligible: false });
  assert.equal(t25.totalCreditUsd, 31.25);

  // Eco Print PDF generates cleanly with %PDF- header
  const starterPack = JSON.parse(readFileSync(path.join(ROOT, "public/assets/cdn/starter_library.json"), "utf8"));
  const ecoPdf = await buildMagazinePdfBytes("starter_a1", starterPack.lessons.starter_a1, { fetchImages: false, printerFriendly: true });
  assert.equal(ecoPdf.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(ecoPdf.length > 2000);
});
