// functions/billing/certificateEmail.js
// Official CEFR Certificate Lead Capture, Warm Literary-Masters Welcome Email & Referral Attribution
// Zero AI cost ($0.00): sends via Resend domain ailearningeducation.com, logs delivery + inviter in Firestore `certificateLeads`.

import crypto from "crypto";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";
import { canonicalizeEmail } from "./walletFunctions.js";
import { sendEmail } from "./emailNotifier.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

const VALID_CEFR = new Set(["A0", "A1", "A2", "B1", "B2", "C1", "C2"]);
const ALLOWED_ORIGINS = new Set([
  "https://ailearningeducation.com",
  "https://www.ailearningeducation.com",
  "https://ai-learning-staging-edu.web.app",
  "https://ai-learning-staging-edu.firebaseapp.com"
]);

const CEFR_BAND_TITLES = {
  A0: "Pre-Beginner Foundation",
  A1: "Elementary",
  A2: "Pre-Intermediate",
  B1: "Intermediate",
  B2: "Upper-Intermediate",
  C1: "Advanced",
  C2: "Mastery"
};

function escHtml(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function getUnsubSecret() {
  return process.env.CERT_UNSUB_SECRET || process.env.RESEND_API_KEY || "ai-learning-cert-unsub-v1";
}

export function signUnsubToken(emailHash) {
  return crypto
    .createHmac("sha256", getUnsubSecret())
    .update(String(emailHash || ""))
    .digest("hex")
    .slice(0, 32);
}

function sanitizeBaseUrl(originInput) {
  const raw = String(originInput || "").trim().replace(/\/+$/, "");
  if (ALLOWED_ORIGINS.has(raw)) return raw;
  return "https://ailearningeducation.com";
}

function sanitizeBand(val, fallback = "A2") {
  const up = String(val || "").trim().toUpperCase();
  return VALID_CEFR.has(up) ? up : fallback;
}

export function buildCefrWelcomeEmailHtml({
  recipientName,
  cefrProfile,
  certId,
  baseUrl,
  referredBy,
  referredByName,
  unsubUrl
}) {
  const safeBase = sanitizeBaseUrl(baseUrl);
  const overall = sanitizeBand(cefrProfile?.overall, "A2");
  const vocab = sanitizeBand(cefrProfile?.vocab, overall);
  const grammar = sanitizeBand(cefrProfile?.grammar, overall);
  const reading = sanitizeBand(cefrProfile?.readingListening, overall);
  const bandTitle = CEFR_BAND_TITLES[overall] || "English Learner";
  const starterSlug = `starter_${overall.toLowerCase()}`;
  const refQuery = referredBy ? `&ref=${encodeURIComponent(referredBy)}` : "";
  const refOnlyQuery = referredBy ? `?ref=${encodeURIComponent(referredBy)}` : "";

  const heroImgUrl = `${safeBase}/assets/email/welcome-authors-eye.jpg`;
  const viewCertUrl = `${safeBase}/level-test?previewCert=${encodeURIComponent(overall)}&name=${encodeURIComponent(recipientName || "")}${refQuery}`;
  const playLessonUrl = `${safeBase}/session/${encodeURIComponent(starterSlug)}${refOnlyQuery}`;
  const freeLibraryUrl = `${safeBase}/starter-library?level=${encodeURIComponent(overall)}${refQuery}`;
  const joinFreeUrl = `${safeBase}/AdminSystem.html${refOnlyQuery}`;

  const firstName = String(recipientName || "").trim().split(/\s+/)[0] || "Friend";
  const inviterBanner = referredByName
    ? `<div style="margin:0 0 18px;padding:12px 16px;border-radius:14px;background:#0d2d29;border:1px solid #2dd4bf;color:#ccfbf1;font-size:13px;line-height:1.55;">
         <strong>Personal Invitation Connected:</strong> You were invited by <strong>${escHtml(referredByName)}</strong>. Your referral link is already linked — so when you join and make your first <strong>$10 top-up</strong>, your <strong>+$3 Welcome Bonus Credit</strong> unlocks automatically!
       </div>`
    : referredBy
      ? `<div style="margin:0 0 18px;padding:12px 16px;border-radius:14px;background:#0d2d29;border:1px solid #2dd4bf;color:#ccfbf1;font-size:13px;line-height:1.55;">
           <strong>Personal Invitation Connected:</strong> Your partner referral code is already attached — ready to unlock your <strong>+$3 Welcome Bonus Credit</strong> on your first $10 top-up!
         </div>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>Your Official AI Learning CEFR ${escHtml(overall)} Certificate</title>
</head>
<body style="margin:0;padding:0;background:#060a16;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#060a16;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#0f172a;border:1px solid #293852;border-radius:22px;overflow:hidden;">
          <!-- Smiling Literary Masters + Luminous AI Learning Eye Hero Banner -->
          <tr>
            <td style="padding:0;background:#0b1120;">
              <a href="${escHtml(joinFreeUrl)}" style="text-decoration:none;display:block;">
                <img src="${escHtml(heroImgUrl)}" alt="Welcome to AI Learning — Classic English Authors smiling around the luminous AI Learning Eye" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;" />
              </a>
            </td>
          </tr>

          <!-- Warm Welcome Heading -->
          <tr>
            <td style="padding:26px 28px 10px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#38bdf8;margin-bottom:8px;">
                AI Learning Education · Official CEFR Placement
              </div>
              <h1 style="margin:0 0 12px;font-size:25px;line-height:1.25;font-weight:700;color:#ffffff;">
                Welcome to the Team, ${escHtml(firstName)}! 🎉
              </h1>
              <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#cbd5e1;">
                Congratulations on completing your adaptive English placement diagnostic! Our literary hosts are thrilled to welcome you — your official <strong>CEFR ${escHtml(overall)} (${escHtml(bandTitle)})</strong> certificate is ready below, along with free interactive lessons matched directly to your level.
              </p>

              ${inviterBanner}

              <!-- Official 24K Gold-Trimmed Certificate Summary Card -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#131c31;border:2px solid #d4a64a;border-radius:18px;margin:0 0 22px;">
                <tr>
                  <td style="padding:20px 22px;text-align:center;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#facc15;margin-bottom:6px;">
                      ✦ Official CEFR Certificate of Placement ✦
                    </div>
                    <div style="font-size:20px;font-weight:700;color:#ffffff;margin-bottom:6px;">
                      ${escHtml(recipientName || "Valued Learner")}
                    </div>
                    <div style="display:inline-block;padding:8px 22px;border-radius:999px;background:#f5c542;color:#0f172a;font-size:22px;font-weight:800;letter-spacing:0.04em;margin:6px 0 14px;">
                      CEFR ${escHtml(overall)} · ${escHtml(bandTitle)}
                    </div>

                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 14px;">
                      <tr>
                        <td width="33%" style="padding:8px;background:#0b1222;border:1px solid #1e3a5f;border-radius:10px;text-align:center;">
                          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.1em;color:#38bdf8;font-weight:700;">Vocabulary</div>
                          <div style="font-size:17px;font-weight:800;color:#ffffff;margin-top:2px;">${escHtml(vocab)}</div>
                        </td>
                        <td width="4"></td>
                        <td width="33%" style="padding:8px;background:#0b1222;border:1px solid #115e59;border-radius:10px;text-align:center;">
                          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.1em;color:#2dd4bf;font-weight:700;">Grammar</div>
                          <div style="font-size:17px;font-weight:800;color:#ffffff;margin-top:2px;">${escHtml(grammar)}</div>
                        </td>
                        <td width="4"></td>
                        <td width="33%" style="padding:8px;background:#0b1222;border:1px solid #7c2d12;border-radius:10px;text-align:center;">
                          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.1em;color:#fb923c;font-weight:700;">Reading</div>
                          <div style="font-size:17px;font-weight:800;color:#ffffff;margin-top:2px;">${escHtml(reading)}</div>
                        </td>
                      </tr>
                    </table>

                    <div style="font-size:11px;color:#94a3b8;margin-bottom:14px;">
                      Certificate Verification ID: <strong style="color:#fde68a;">${escHtml(certId)}</strong>
                    </div>

                    <a href="${escHtml(viewCertUrl)}" style="display:inline-block;padding:11px 24px;border-radius:999px;background:#f59e0b;color:#0f172a;font-size:13px;font-weight:800;text-decoration:none;">
                      🖨️ Open &amp; Print Official 24K Certificate →
                    </a>
                  </td>
                </tr>
              </table>

              <!-- 3 Warm Hooks to Bring Them Back & Join for Real -->
              <div style="font-size:13px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#2dd4bf;margin:6px 0 12px;">
                Three Reasons Learners &amp; Teachers Love AI Learning
              </div>

              <!-- Hook 1: Free Global Lesson Library -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0c192c;border:1px solid #1e3a5f;border-radius:14px;margin-bottom:12px;">
                <tr>
                  <td style="padding:15px 18px;">
                    <div style="font-size:15px;font-weight:700;color:#38bdf8;margin-bottom:4px;">
                      1. 100% Free Global Lesson Library (63+ Interactive Lessons)
                    </div>
                    <p style="margin:0 0 10px;font-size:13px;line-height:1.55;color:#cbd5e1;">
                      Jump straight into rich, studio-hosted English lessons from <strong>A0 to C2</strong> — complete with double-click <strong>Word Mastery</strong> (syllables, phonemes, pronunciation audio &amp; clear meanings) at zero cost.
                    </p>
                    <a href="${escHtml(playLessonUrl)}" style="display:inline-block;padding:8px 16px;border-radius:999px;background:#0284c7;color:#ffffff;font-size:12px;font-weight:700;text-decoration:none;margin-right:8px;">
                      ▶ Play Your Free ${escHtml(overall)} Lesson
                    </a>
                    <a href="${escHtml(freeLibraryUrl)}" style="display:inline-block;padding:8px 16px;border-radius:999px;background:#1e293b;border:1px solid #38bdf8;color:#bae6fd;font-size:12px;font-weight:700;text-decoration:none;">
                      Browse Free Library →
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Hook 2: Ultra-Low Pay-As-You-Go Top-Ups ($1 / $3 / $10 + $3 Bonus) -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0c2224;border:1px solid #115e59;border-radius:14px;margin-bottom:12px;">
                <tr>
                  <td style="padding:15px 18px;">
                    <div style="font-size:15px;font-weight:700;color:#2dd4bf;margin-bottom:4px;">
                      2. Tiny Pay-As-You-Go Top-Ups — No Monthly Subscriptions Ever!
                    </div>
                    <p style="margin:0 0 8px;font-size:13px;line-height:1.55;color:#cbd5e1;">
                      Want to clone lessons, generate custom topics in seconds, or expand a lesson across multiple CEFR levels for your class? Pay only for what you use — your credits never expire:
                    </p>
                    <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.65;color:#e2e8f0;">
                      <li><strong>$1 Clone Pass</strong> &amp; <strong>$3 Try-It Pass</strong> — ultra-low-cost micro top-ups to try building &amp; cloning real lessons for less than a coffee.</li>
                      <li><strong>First $10 Top-Up = +$3 FREE Welcome Bonus Credit!</strong> Get <strong>$13</strong> of full studio power on your very first $10 payment.</li>
                    </ul>
                  </td>
                </tr>
              </table>

              <!-- Hook 3: Master Content Creator (MC) & Profit-Sharing -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#21190c;border:1px solid #b45309;border-radius:14px;margin-bottom:22px;">
                <tr>
                  <td style="padding:15px 18px;">
                    <div style="font-size:15px;font-weight:700;color:#facc15;margin-bottom:4px;">
                      3. Master Content Creator (MC) Status &amp; Profit-Sharing 🌟
                    </div>
                    <p style="margin:0;font-size:13px;line-height:1.55;color:#fde68a;">
                      Share your personal invite link or QR code with friends, students, or fellow teachers and earn real cash payouts from day one: <strong>10% Tier-1 + 1% Tier-2</strong> of net profit on every top-up — and unlock elite <strong>Master Content Creator (MC)</strong> status for <strong>50% Tier-1 net-profit sharing</strong> after just 5 unique paid referrals!
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Primary Join CTA -->
              <div style="text-align:center;margin:8px 0 18px;">
                <a href="${escHtml(joinFreeUrl)}" style="display:inline-block;padding:14px 32px;border-radius:999px;background:linear-gradient(90deg,#38bdf8,#2dd4bf);background-color:#2dd4bf;color:#06131f;font-size:15px;font-weight:800;text-decoration:none;letter-spacing:0.02em;">
                  ✨ Join AI Learning Free &amp; Save Your Profile →
                </a>
                <div style="font-size:12px;color:#94a3b8;margin-top:8px;">
                  Takes 10 seconds with Google or Email · Zero subscription required
                </div>
              </div>
            </td>
          </tr>

          <!-- Footer & UK GDPR Unsubscribe -->
          <tr>
            <td style="padding:16px 28px 24px;border-top:1px solid #1e293b;font-size:11px;line-height:1.6;color:#64748b;text-align:center;">
              You received this email because you requested your official CEFR certificate on
              <a href="${escHtml(safeBase)}" style="color:#38bdf8;text-decoration:none;">AI Learning Education</a>.<br />
              AI Learning Education Ltd · Questions? Write to
              <a href="mailto:support@ailearningeducation.com" style="color:#38bdf8;text-decoration:none;">support@ailearningeducation.com</a>.<br />
              ${unsubUrl ? `<a href="${escHtml(unsubUrl)}" style="color:#94a3b8;text-decoration:underline;">Unsubscribe from future learning tips &amp; promotional emails</a>` : ""}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Captures the learner's email & inviter on the CEFR certificate screen, sends the warm
 * Official CEFR Certificate + Value-Hooks email via Resend ($0.00 AI cost), and registers
 * full delivery + referral attribution in Firestore `certificateLeads/{emailHash}`.
 */
export const sendCefrCertificateEmail = regionalFunctions.https.onCall(async (data, context) => {
  const rawEmail = String(data?.email || context.auth?.token?.email || "").trim().toLowerCase();
  if (!rawEmail || rawEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawEmail)) {
    throw new functions.https.HttpsError("invalid-argument", "Please enter a valid email address.");
  }

  const { canonical, domain, isDisposable, emailHash } = canonicalizeEmail(rawEmail);
  if (!emailHash) {
    throw new functions.https.HttpsError("invalid-argument", "Invalid email address.");
  }

  const recipientName = String(data?.recipientName || context.auth?.token?.name || "")
    .trim()
    .slice(0, 64) || rawEmail.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());

  const overall = sanitizeBand(data?.cefrProfile?.overall, "A2");
  const cefrProfile = {
    overall,
    vocab: sanitizeBand(data?.cefrProfile?.vocab, overall),
    grammar: sanitizeBand(data?.cefrProfile?.grammar, overall),
    readingListening: sanitizeBand(data?.cefrProfile?.readingListening, overall)
  };
  const certId = String(data?.certId || `AIL-${overall}-${new Date().getUTCFullYear()}`).trim().slice(0, 48);
  const marketingConsent = Boolean(data?.marketingConsent);
  const baseUrl = sanitizeBaseUrl(data?.origin);

  // Validate & resolve inviter (referrer) for 10% Tier-1 / 1% Tier-2 / 50% MC net-profit attribution
  const rawReferrer = typeof data?.referredBy === "string" && /^[A-Za-z0-9_-]{3,80}$/.test(data.referredBy.trim())
    ? data.referredBy.trim()
    : null;

  let resolvedReferrerUid = null;
  let resolvedReferrerName = null;
  let resolvedReferrerEmail = null;

  if (rawReferrer && rawReferrer !== context.auth?.uid) {
    try {
      const refSnap = await db.collection("users").doc(rawReferrer).get();
      if (refSnap.exists) {
        const refData = refSnap.data() || {};
        resolvedReferrerUid = rawReferrer;
        resolvedReferrerName = String(refData.displayName || "").trim().slice(0, 80) || null;
        resolvedReferrerEmail = String(refData.email || "").trim().slice(0, 120) || null;
      }
    } catch (err) {
      console.warn("[certificateEmail] Referrer lookup warning:", err?.message || err);
    }
  }

  const leadRef = db.collection("certificateLeads").doc(emailHash);
  const existingSnap = await leadRef.get();
  const existing = existingSnap.exists ? (existingSnap.data() || {}) : null;

  // Preserve first-touch inviter so an earlier inviter is never overwritten on retry
  const effectiveReferredByUid = existing?.referredByUid || resolvedReferrerUid || null;
  const effectiveReferredBy = existing?.referredBy || effectiveReferredByUid || rawReferrer || null;
  const effectiveReferredByName = existing?.referredByName || resolvedReferrerName || null;
  const effectiveReferredByEmail = existing?.referredByEmail || resolvedReferrerEmail || null;

  // Rate limit: max 4 certificate emails per emailHash per 24 hours; deduplicate identical certId within 10 mins
  const nowMs = Date.now();
  const prevTimestamps = Array.isArray(existing?.recentSendTimestampsMs)
    ? existing.recentSendTimestampsMs.filter((ts) => typeof ts === "number" && nowMs - ts < 24 * 60 * 60 * 1000)
    : [];

  const duplicateRecent =
    existing?.emailSent === true &&
    existing?.certId === certId &&
    prevTimestamps.length > 0 &&
    (nowMs - prevTimestamps[prevTimestamps.length - 1]) < 10 * 60 * 1000;

  if (duplicateRecent) {
    return {
      success: true,
      alreadySent: true,
      emailSent: true,
      emailStatus: "already_sent_recently",
      leadId: emailHash,
      certId,
      referredByName: effectiveReferredByName
    };
  }

  if (prevTimestamps.length >= 4) {
    throw new functions.https.HttpsError(
      "resource-exhausted",
      "You have already emailed several certificates to this address today. Please check your inbox or spam folder."
    );
  }

  const unsubSig = signUnsubToken(emailHash);
  const unsubUrl = `${baseUrl}/api/certificate-unsubscribe?id=${encodeURIComponent(emailHash)}&sig=${encodeURIComponent(unsubSig)}`;

  const html = buildCefrWelcomeEmailHtml({
    recipientName,
    cefrProfile,
    certId,
    baseUrl,
    referredBy: effectiveReferredBy,
    referredByName: effectiveReferredByName,
    unsubUrl
  });

  const welcomeFrom = process.env.WELCOME_EMAIL_FROM || process.env.EMAIL_FROM || "AI Learning <hello@ailearningeducation.com>";
  const mailRes = await sendEmail({
    to: rawEmail,
    from: welcomeFrom,
    subject: `🎓 Your Official AI Learning CEFR ${overall} Certificate (+ Free Lessons & Welcome Bonus!)`,
    html
  });

  const sentAtIso = new Date(nowMs).toISOString();
  const prevHistory = Array.isArray(existing?.emailHistory) ? existing.emailHistory.slice(-9) : [];
  prevHistory.push({
    type: "cefr_certificate_welcome",
    certId,
    cefrBand: overall,
    sentAtIso,
    sent: Boolean(mailRes.sent),
    messageId: mailRes.id || null,
    reason: mailRes.reason || null
  });

  const nextTimestamps = mailRes.sent ? [...prevTimestamps, nowMs] : prevTimestamps;

  const leadPayload = {
    email: rawEmail,
    canonicalEmail: canonical,
    emailDomain: domain,
    emailHash,
    isDisposableEmail: isDisposable,
    displayName: recipientName,
    cefrProfile,
    certId,
    referredBy: effectiveReferredBy,
    referredByUid: effectiveReferredByUid,
    referredByName: effectiveReferredByName,
    referredByEmail: effectiveReferredByEmail,
    rawReferrerCode: existing?.rawReferrerCode || rawReferrer || null,
    marketingConsent: existing?.unsubscribedAt ? false : marketingConsent,
    marketingConsentAt: marketingConsent && !existing?.unsubscribedAt ? FieldValue.serverTimestamp() : (existing?.marketingConsentAt || null),
    emailSent: Boolean(mailRes.sent) || Boolean(existing?.emailSent),
    emailStatus: mailRes.sent ? "sent" : (mailRes.reason || "logged_pending_smtp"),
    lastEmailSentAt: FieldValue.serverTimestamp(),
    lastEmailSentAtIso: sentAtIso,
    lastEmailProvider: "resend",
    lastEmailMessageId: mailRes.id || existing?.lastEmailMessageId || null,
    emailCount: FieldValue.increment(mailRes.sent ? 1 : 0),
    recentSendTimestampsMs: nextTimestamps,
    emailHistory: prevHistory,
    source: "cefr_level_test",
    originHost: baseUrl,
    authUid: context.auth?.uid || existing?.authUid || null,
    updatedAt: FieldValue.serverTimestamp()
  };

  if (!existingSnap.exists) {
    leadPayload.createdAt = FieldValue.serverTimestamp();
  }

  await leadRef.set(leadPayload, { merge: true });

  // Mirror onto signed-in user document if authenticated
  if (context.auth?.uid) {
    await db.collection("users").doc(context.auth.uid).set({
      cefrCertificateId: certId,
      cefrCertificateEmailSent: Boolean(mailRes.sent),
      cefrCertificateEmailedAt: FieldValue.serverTimestamp(),
      cefrProfile,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true }).catch(() => {});
  }

  return {
    success: true,
    emailSent: Boolean(mailRes.sent),
    emailStatus: mailRes.sent ? "sent" : (mailRes.reason || "recorded"),
    leadId: emailHash,
    certId,
    referredBy: effectiveReferredBy,
    referredByName: effectiveReferredByName
  };
});

/**
 * Signed 1-click UK GDPR Unsubscribe handler for certificate welcome leads.
 */
export const handleCertificateUnsubscribe = regionalFunctions.https.onRequest(async (req, res) => {
  const emailHash = String(req.query?.id || "").trim();
  const sig = String(req.query?.sig || "").trim();
  if (!emailHash || !/^[a-f0-9]{64}$/i.test(emailHash) || sig !== signUnsubToken(emailHash)) {
    res.status(400).send("<html><body style='font-family:sans-serif;background:#060a16;color:#e2e8f0;padding:40px;text-align:center;'><h2>Invalid Unsubscribe Link</h2><p>Please contact support@ailearningeducation.com if you need assistance.</p></body></html>");
    return;
  }

  try {
    await db.collection("certificateLeads").doc(emailHash).set({
      marketingConsent: false,
      unsubscribedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    res.status(200).send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Unsubscribed — AI Learning</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#060a16;color:#e2e8f0;padding:48px 20px;text-align:center;">
  <div style="max-width:460px;margin:0 auto;background:#0f172a;border:1px solid #334155;border-radius:20px;padding:32px;">
    <h1 style="margin:0 0 12px;color:#ffffff;font-size:22px;">You're Unsubscribed</h1>
    <p style="font-size:14px;line-height:1.6;color:#cbd5e1;">We have updated your preferences so you will not receive further promotional emails from AI Learning Education.</p>
    <a href="https://ailearningeducation.com/starter-library" style="display:inline-block;margin-top:16px;padding:10px 22px;border-radius:999px;background:#2dd4bf;color:#06131f;font-weight:700;text-decoration:none;font-size:13px;">Return to Free Lesson Library</a>
  </div>
</body>
</html>`);
  } catch (err) {
    console.error("[certificateEmail] Unsubscribe error:", err);
    res.status(500).send("Unable to process unsubscribe request right now.");
  }
});
