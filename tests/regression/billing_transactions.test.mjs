// tests/regression/billing_transactions.test.mjs
// Tier 0 Business & Commercial Profitability Regression Suite:
// - Commercial margin & profit math across all Gemini / Image / Audio / TTS / Search operations
// - Conservative hold buffer vs reconciled usage parity
// - Stripe multi-currency minor units (incl. zero-decimal JPY/KRW), origin/path allowlists, HMAC action tokens
// - Minimum $10 USD top-up floor & settled-funds-only / idempotency contracts
// - Static AST/grep gate: ZERO unbilled Gemini / Image / TTS calls anywhere in functions/

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_USD_PRICING,
  computeUsageCost,
  estimateOperationCost,
  calculateCommissionableNetProfitUsd,
  roundUsd
} from "../../functions/helpers/billingService.js";
import {
  signActionToken,
  verifyActionToken,
  sanitizeOrigin,
  sanitizeReturnPath,
  usdToStripeMinorUnits
} from "../../functions/billing/stripePayments.js";
import { FALLBACK_USD_RATES, SUPPORTED_CURRENCIES } from "../../functions/billing/exchangeRates.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

test("BIZ-1: Every paid AI/Media/TTS/Search operation yields strictly positive net margin over raw Google bill", () => {
  const pricing = { ...DEFAULT_USD_PRICING };

  const scenarios = [
    {
      name: "Full Lesson Compile (Flash + 6 Images + TTS + Platform Fee)",
      metrics: {
        aiCalls: [
          { model: "gemini-2.5-flash", usageMetadata: { promptTokenCount: 3500, candidatesTokenCount: 2800, thoughtsTokenCount: 0 } },
          { model: "gemini-3.1-flash-image", imageCount: 6, usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 7800 } }
        ],
        ttsChars: 1800,
        applyLessonPlatformFee: true
      }
    },
    {
      name: "Latest News Search Grounding (Flash + 1 Search Query)",
      metrics: {
        aiCalls: [{ model: "gemini-2.5-flash", usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 750 } }],
        searchQueries: 1
      }
    },
    {
      name: "Acoustic Voice Quiz (Audio Modality Tokens)",
      metrics: {
        aiCalls: [{
          model: "gemini-2.5-flash",
          usageMetadata: {
            promptTokenCount: 1600,
            candidatesTokenCount: 400,
            promptTokensDetails: [
              { modality: "AUDIO", tokenCount: 960 },
              { modality: "TEXT", tokenCount: 640 }
            ]
          }
        }]
      }
    },
    {
      name: "YouTube Tier-2 Multimodal Video + Thinking Tokens",
      metrics: {
        aiCalls: [{
          model: "gemini-2.5-flash",
          usageMetadata: { promptTokenCount: 33000, cachedContentTokenCount: 0, candidatesTokenCount: 3500, thoughtsTokenCount: 1024 }
        }]
      }
    },
    {
      name: "Live AI Guide Turn (Flash-Lite + Chirp 3 HD TTS)",
      metrics: {
        aiCalls: [{ model: "gemini-2.5-flash-lite", usageMetadata: { promptTokenCount: 2200, candidatesTokenCount: 220 } }],
        ttsChars: 240
      }
    }
  ];

  for (const s of scenarios) {
    const res = computeUsageCost(s.metrics, pricing);
    assert.ok(res.rawGoogleCostUsd > 0, `${s.name}: rawGoogleCostUsd must be > 0`);
    assert.ok(
      res.customerChargeUsd > res.rawGoogleCostUsd,
      `${s.name}: customerChargeUsd (${res.customerChargeUsd}) must exceed rawGoogleCostUsd (${res.rawGoogleCostUsd})`
    );
    assert.ok(res.profitMarginUsd > 0, `${s.name}: profitMarginUsd must be strictly positive`);
    assert.ok(
      res.commissionableNetProfitUsd >= 0 && res.commissionableNetProfitUsd <= res.profitMarginUsd + 0.000001,
      `${s.name}: commissionableNetProfitUsd must never exceed gross margin`
    );
  }
});

test("BIZ-2: estimateOperationCost maxHoldUsd includes 15% variable safety buffer and exact platform fee", () => {
  const pricing = { ...DEFAULT_USD_PRICING };
  const est = estimateOperationCost(
    { flashInputTokens: 3000, flashOutputTokens: 2000, imageCount: 2, ttsChars: 500, applyLessonPlatformFee: true },
    pricing
  );
  assert.ok(est.platformFeeUsd === pricing.lessonPlatformFeeUsd);
  assert.ok(est.maxHoldUsd > est.estimatedCustomerUsd, "maxHoldUsd must include safety buffer above expected charge");
  const expectedHold = roundUsd(est.platformFeeUsd + (est.estimatedCustomerUsd - est.platformFeeUsd) * 1.15, 6);
  assert.equal(est.maxHoldUsd, expectedHold);
});

test("BIZ-3: Stripe multi-currency minor units handle 2-decimal (USD/GBP/THB/EUR) and zero-decimal (JPY/KRW) accurately", () => {
  assert.ok(SUPPORTED_CURRENCIES.includes("USD") && SUPPORTED_CURRENCIES.includes("THB") && SUPPORTED_CURRENCIES.includes("JPY"));

  const usd = usdToStripeMinorUnits(10, "USD", FALLBACK_USD_RATES);
  assert.equal(usd.currencyLower, "usd");
  assert.equal(usd.unitAmount, 1000);
  assert.equal(usd.displayLocal, 10);

  const jpy = usdToStripeMinorUnits(10, "JPY", FALLBACK_USD_RATES);
  assert.equal(jpy.currencyLower, "jpy");
  assert.equal(jpy.unitAmount, jpy.displayLocal, "Zero-decimal JPY must not multiply by 100");
  assert.ok(jpy.unitAmount >= 1000, "10 USD in JPY should be >= 1000 yen");

  const krw = usdToStripeMinorUnits(10, "KRW", FALLBACK_USD_RATES);
  assert.equal(krw.currencyLower, "krw");
  assert.equal(krw.unitAmount, krw.displayLocal, "Zero-decimal KRW must not multiply by 100");
});

test("BIZ-4: Stripe 48h pre-charge email HMAC action tokens verify valid actions and reject tampered/expired tokens", () => {
  const futureExp = Date.now() + 3600_000;
  for (const action of ["approve", "skip", "pause"]) {
    const tok = signActionToken("notice_abc123", action, futureExp);
    const verified = verifyActionToken(tok);
    assert.deepEqual(verified, { noticeId: "notice_abc123", action });
  }

  // Tampered payload rejected
  const validTok = signActionToken("notice_abc123", "approve", futureExp);
  const tampered = validTok.slice(0, -3) + "XYZ";
  assert.equal(verifyActionToken(tampered), null, "Tampered HMAC token must be rejected");

  // Expired token rejected
  const expiredTok = signActionToken("notice_abc123", "approve", Date.now() - 1000);
  assert.equal(verifyActionToken(expiredTok), null, "Expired HMAC token must be rejected");

  // Disallowed action rejected
  const badActionTok = signActionToken("notice_abc123", "refund_all", futureExp);
  assert.equal(verifyActionToken(badActionTok), null, "Unknown action must be rejected");
});

test("BIZ-5: Stripe redirect origin & returnPath sanitizers block open-redirect attacks", () => {
  assert.equal(sanitizeOrigin("https://ailearningeducation.com/AdminSystem.html"), "https://ailearningeducation.com");
  assert.equal(sanitizeOrigin("https://www.ailearningeducation.com/AdminSystem.html"), "https://www.ailearningeducation.com");
  assert.equal(sanitizeOrigin("https://ai-learning-staging-edu.web.app/AdminSystem.html"), "https://ai-learning-staging-edu.web.app");
  assert.equal(sanitizeOrigin("https://enduring-victor-460703-a2.web.app/foo"), "https://enduring-victor-460703-a2.web.app");
  assert.equal(
    sanitizeOrigin("https://enduring-victor-460703-a2--v1-preview-u2wu2zph.web.app"),
    "https://enduring-victor-460703-a2--v1-preview-u2wu2zph.web.app"
  );
  assert.equal(sanitizeOrigin("https://evil-phishing.example.com"), "https://ailearningeducation.com");
  assert.equal(sanitizeOrigin("javascript:alert(1)"), "https://ailearningeducation.com");

  assert.equal(sanitizeReturnPath("/ModuleContent.html?lessonId=123"), "/ModuleContent.html");
  assert.equal(sanitizeReturnPath("//evil.com/steal"), "/AdminSystem.html");
  assert.equal(sanitizeReturnPath("https://evil.com/steal"), "/AdminSystem.html");
});

test("BIZ-6: Stripe top-up floor (>= $10 USD) & settled-funds-only idempotency contract present in stripePayments.js", () => {
  const src = fs.readFileSync(path.join(ROOT, "functions", "billing", "stripePayments.js"), "utf8");
  assert.match(src, /amountUsd\s*<\s*10|MIN_TOPUP_USD\s*=\s*10|Math\.max\(\s*10/, "Stripe top-up must enforce >= $10 USD minimum floor");
  assert.match(src, /stripe\.webhooks\.constructEvent/, "stripeWebhook must cryptographically verify Stripe signature");
  assert.match(src, /stripeEvents.*idempotencyKey|collection\("stripeEvents"\)/, "stripeWebhook must enforce strict idempotency");
  assert.match(src, /payment_intent\.succeeded/, "Must credit wallet only on settled payment events");
});

test("BIZ-7: Zero Unbilled AI/Image/TTS Calls Static Audit across entire functions/ tree", () => {
  const fnRoot = path.join(ROOT, "functions");
  const exemptFiles = new Set([
    path.normalize(path.join(fnRoot, "helpers", "gemini.js")),
    path.normalize(path.join(fnRoot, "lessonStudio", "mediaHelper.js")),
    path.normalize(path.join(fnRoot, "lessonStudio", "phonologyHelper.js")) // called strictly inside compileLessonPayload & wordClearing holds
  ]);

  const paidCallRe = /\b(?:generateStructuredJson|generateMultimodalJson|generateHighResImage|synthesizeAndUploadTts|synthesizeTtsBuffer)\s*\(/;
  const billingGuardRe = /\b(?:reserveCredit|reserveLessonAiSpend)\b/;
  const reconcileGuardRe = /\b(?:reconcileUsage|reconcileLessonAiSpend)\b/;

  const walk = (dir) => {
    const files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) files.push(...walk(full));
      else if (entry.name.endsWith(".js") || entry.name.endsWith(".mjs")) files.push(full);
    }
    return files;
  };

  const violations = [];
  for (const file of walk(fnRoot)) {
    const norm = path.normalize(file);
    if (exemptFiles.has(norm)) continue;
    const content = fs.readFileSync(norm, "utf8");
    if (!paidCallRe.test(content)) continue;
    if (!billingGuardRe.test(content) || !reconcileGuardRe.test(content)) {
      violations.push(path.relative(ROOT, norm));
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Unbilled AI/TTS/Image calls detected outside billingService.js holds: ${violations.join(", ")}`
  );
});

test("BIZ-8: Promo credits never generate referral commissionable net profit", () => {
  const net = calculateCommissionableNetProfitUsd({
    customerChargeUsd: 1.0,
    rawGoogleCostUsd: 0.2,
    topUpCostFactor: 1.2,
    promoCreditUsedUsd: 1.0
  });
  assert.equal(net, 0);
});
