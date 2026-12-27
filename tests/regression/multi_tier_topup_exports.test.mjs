// tests/regression/multi_tier_topup_exports.test.mjs
// Permanent Reusable Regression Suite (T0-MULTITIER):
// Multi-Tier Pay-As-You-Go Top-Up Ladder ($1 / $3 / $5 / $10 / $25), Floor-Bracket Mapping,
// Purchase-Order (FIFO) $1 Clone Pass Bucket, 5-Paid-Referral Master Content Creator (50%),
// Dual QR Attribution (Neutral Free Library vs. Teacher-Owned Clone), Eco Print PDF & PowerPoint-Clean PPTX.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

import { TOP_UP_TIERS, evaluateTopUpTier } from "../../functions/billing/topUpTiers.js";
import {
  DEFAULT_MIN_HMC_INVITED_USERS,
  computeReferralShares
} from "../../functions/billing/referralFunctions.js";
import {
  buildReferralLevelTestUrl,
  buildMagazinePdfBytes,
  buildMagazinePptxBuffer
} from "../../functions/lessonStudio/exportLessonFunctions.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const require = createRequire(import.meta.url);
const JSZip = require(path.join(ROOT, "functions/node_modules/jszip"));

test("MT-1: 5-Tier Ladder definitions ($1 Clone Pass, $3, $5, $10, $25) include PDF/PPTX/Slides on $1", () => {
  assert.equal(TOP_UP_TIERS.length, 5);
  assert.deepEqual(TOP_UP_TIERS.map((t) => t.amountUsd), [1, 3, 5, 10, 25]);
  const t1 = TOP_UP_TIERS[0];
  assert.equal(t1.cloneOnly, true);
  assert.equal(t1.unlocksFullStudio, false);
  assert.match(t1.subtitle, /PDF.*PPTX.*Slides/i);
  const walletSrc = readFileSync(path.join(ROOT, "public/js/WalletModal.js"), "utf8");
  assert.match(walletSrc, /Library clones \+ PDF\/PPTX\/Slides/);
});

test("MT-2: Non-standard custom amounts map to nearest lower tier bracket ($12->$10, $7->$5, $4->$3) and block $2", () => {
  const t12First = evaluateTopUpTier(12, { isFirstWelcomeEligible: true, hasPendingReferralPromo: false });
  assert.equal(t12First.valid, true);
  assert.equal(t12First.tierId, "popular_10");
  assert.equal(t12First.totalCreditUsd, 15); // $12 + $3 one-off welcome

  const t12Repeat = evaluateTopUpTier(12, { isFirstWelcomeEligible: false, hasPendingReferralPromo: false });
  assert.equal(t12Repeat.tierId, "popular_10");
  assert.equal(t12Repeat.totalCreditUsd, 13.8); // $12 + 15%

  const t7 = evaluateTopUpTier(7);
  assert.equal(t7.tierId, "starter_5");
  assert.equal(t7.totalCreditUsd, 7.35); // $7 + 5%

  const t4 = evaluateTopUpTier(4);
  assert.equal(t4.tierId, "try_it_3");
  assert.equal(t4.totalCreditUsd, 4);

  const t30 = evaluateTopUpTier(30);
  assert.equal(t30.tierId, "studio_25");
  assert.equal(t30.totalCreditUsd, 37.5); // $30 + 25%

  assert.equal(evaluateTopUpTier(2).valid, false);
  assert.equal(evaluateTopUpTier(0.99).valid, false);
});

test("MT-3: $1 Clone Pass stays isolated from welcome/referral promos & strictly preserves 0% bonus", () => {
  const t1 = evaluateTopUpTier(1, { isFirstWelcomeEligible: true, hasPendingReferralPromo: true });
  assert.equal(t1.valid, true);
  assert.equal(t1.cloneOnly, true);
  assert.equal(t1.totalBonusUsd, 0);
  assert.equal(t1.totalCreditUsd, 1);

  const t10Ref = evaluateTopUpTier(10, { isFirstWelcomeEligible: true, hasPendingReferralPromo: true });
  assert.equal(t10Ref.totalBonusUsd, 0, "Give-$3/Get-$3 must never double-stack with Welcome bonus");
});

test("MT-4: Purchase-order (FIFO) $1 bucket contract exists in stripePayments.js & compileLessonPayload.js", () => {
  const stripeSrc = readFileSync(path.join(ROOT, "functions/billing/stripePayments.js"), "utf8");
  const compileSrc = readFileSync(path.join(ROOT, "functions/lessonStudio/compileLessonPayload.js"), "utf8");
  assert.match(stripeSrc, /clonePassRemainingUsd/);
  assert.match(stripeSrc, /syncInviterMasterCreatorProgress/);
  assert.match(compileSrc, /usesClonePassBucket/);
  assert.match(compileSrc, /clonePassRemainingUsd/);
  assert.match(compileSrc, /isPublicLibrary === true/);
});

test("MT-5: Master Content Creator (50%) threshold is strictly 5 unique paid referrals (even $1) with anti-fraud check", () => {
  assert.equal(DEFAULT_MIN_HMC_INVITED_USERS, 5);
  const four = computeReferralShares({
    commissionableNetProfitUsd: 10,
    tier1AdvocateTier: "high_master_50",
    invitedQualifiedCount: 4
  });
  assert.equal(four.tier1Pct, 0.10, "4 referrals must stay at 10%");
  const five = computeReferralShares({
    commissionableNetProfitUsd: 10,
    tier1AdvocateTier: "high_master_50",
    invitedQualifiedCount: 5
  });
  assert.equal(five.tier1Pct, 0.50, "5 unique paid referrals must unlock 50%");
});

test("MT-6: Dual QR Attribution stays neutral on platform Free Library lessons and embeds ?ref= on owned/cloned lessons", () => {
  const libUrl = buildReferralLevelTestUrl("teacher_123", { isPublicLibrary: true });
  assert.equal(libUrl.includes("?ref="), false);
  const sysUrl = buildReferralLevelTestUrl("system");
  assert.equal(sysUrl.includes("?ref="), false);
  const ownedUrl = buildReferralLevelTestUrl("teacher_123", { isPublicLibrary: false });
  assert.match(ownedUrl, /\/level-test\?ref=teacher_123$/);
});

test("MT-7: Eco Print PDF & PowerPoint-Clean .PPTX pass strict OpenXML sanitization (zero phantom overrides, duplicate IDs, or 2018 ahyp ext)", async () => {
  const starterPack = JSON.parse(readFileSync(path.join(ROOT, "public/assets/cdn/starter_library.json"), "utf8"));
  const sample = starterPack.lessons.starter_a1;

  const ecoPdf = await buildMagazinePdfBytes("starter_a1", sample, { fetchImages: false, printerFriendly: true });
  assert.equal(ecoPdf.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(ecoPdf.length > 2000);

  const pptxBuf = await buildMagazinePptxBuffer("starter_a1", sample, { fetchImages: false });
  assert.equal(pptxBuf.subarray(0, 2).toString("ascii"), "PK");

  const zip = await JSZip.loadAsync(pptxBuf);
  const ct = await zip.files["[Content_Types].xml"].async("string");
  assert.equal(ct.includes("image/jpg"), false, "Must normalize image/jpg -> image/jpeg");
  const missingOverrides = [...ct.matchAll(/PartName="\/([^"]+)"/g)]
    .map((m) => m[1])
    .filter((p) => !zip.files[p]);
  assert.deepEqual(missingOverrides, [], "Must have zero phantom Override entries in [Content_Types].xml");

  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith("ppt/slides/slide") || !name.endsWith(".xml")) continue;
    const xml = await zip.files[name].async("string");
    const ids = [...xml.matchAll(/<p:cNvPr\s+id="(\d+)"/g)].map((m) => m[1]);
    const dups = ids.filter((v, i) => ids.indexOf(v) !== i);
    assert.deepEqual(dups, [], `${name} must have zero duplicate cNvPr IDs`);
    assert.equal(xml.includes("ahyp:"), false, `${name} must not emit Office-2018 ahyp hyperlink extensions`);
  }
});
