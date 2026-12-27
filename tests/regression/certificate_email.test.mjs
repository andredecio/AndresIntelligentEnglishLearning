import test from "node:test";
import assert from "node:assert/strict";
import { buildCefrWelcomeEmailHtml, signUnsubToken } from "../../functions/billing/certificateEmail.js";

test("CERT-EMAIL-1: Welcome email contains smiling authors banner, CEFR details, all promo hooks & inviter attribution", () => {
  const html = buildCefrWelcomeEmailHtml({
    recipientName: "Sarah Thompson",
    cefrProfile: { overall: "B1", vocab: "B1", grammar: "B2", readingListening: "B1" },
    certId: "AIL-B1-2026-DEMO",
    baseUrl: "https://ai-learning-staging-edu.web.app",
    referredBy: "teacher_andre_01",
    referredByName: "Andre Decio",
    unsubUrl: "https://ai-learning-staging-edu.web.app/api/certificate-unsubscribe?id=abc&sig=123"
  });

  assert.match(html, /welcome-authors-eye\.jpg/, "Must include smiling English authors hero banner");
  assert.match(html, /Welcome to the Team, Sarah!/, "Must greet recipient warmly by first name");
  assert.match(html, /CEFR B1/, "Must include overall CEFR level");
  assert.match(html, /AIL-B1-2026-DEMO/, "Must include verification ID");
  assert.match(html, /Andre Decio/, "Must show inviter name when referred");
  assert.match(html, /ref=teacher_andre_01/, "Must carry inviter referral code across CTAs");
  assert.match(html, /Free Global Lesson Library/i, "Must highlight Free Lesson Library");
  assert.match(html, /\$1 Clone Pass/, "Must highlight $1 Clone Pass");
  assert.match(html, /\$3 Try-It Pass/, "Must highlight $3 Try-It Pass");
  assert.match(html, /First \$10 Top-Up = \+\$3 FREE Welcome Bonus Credit/, "Must highlight first $10 +$3 bonus");
  assert.match(html, /Master Content Creator \(MC\)/, "Must highlight Master Content Creator status");
  assert.match(html, /50% Tier-1/, "Must highlight 50% Tier-1 profit sharing");
  assert.match(html, /10% Tier-1 \+ 1% Tier-2/, "Must highlight 10% Tier-1 + 1% Tier-2 profit sharing");
  assert.match(html, /api\/certificate-unsubscribe/, "Must include 1-click UK GDPR unsubscribe link");
});

test("CERT-EMAIL-2: Unsubscribe HMAC signature is deterministic 32-hex", () => {
  const s1 = signUnsubToken("a".repeat(64));
  const s2 = signUnsubToken("a".repeat(64));
  const s3 = signUnsubToken("b".repeat(64));
  assert.equal(s1, s2);
  assert.notEqual(s1, s3);
  assert.match(s1, /^[a-f0-9]{32}$/);
});
