// functions/billing/emailNotifier.js
// Lightweight transactional email helper using Resend HTTP API (zero extra npm dependencies).
// Gracefully logs & skips if RESEND_API_KEY is not yet configured (e.g., during initial Stripe Test Mode).

const DEFAULT_FROM = process.env.EMAIL_FROM || "AI Learning <billing@ailearningeducation.com>";
const DEFAULT_REPLY_TO = process.env.EMAIL_REPLY_TO || "support@ailearningeducation.com";

function escHtml(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function wrapEmailShell(title, bodyHtml) {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>${escHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#060914;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#0f172a;border:1px solid rgba(148,163,184,0.22);border-radius:20px;padding:28px;">
    <div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#38bdf8;font-weight:700;margin-bottom:6px;">AI Learning · Pay-As-You-Go Wallet</div>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:500;color:#ffffff;">${escHtml(title)}</h1>
    <div style="font-size:14px;line-height:1.6;color:#cbd5e1;">${bodyHtml}</div>
    <hr style="border:none;border-top:1px solid rgba(148,163,184,0.16);margin:24px 0 14px;" />
    <div style="font-size:12px;color:#64748b;">
      AI Learning Education Ltd · <a href="https://ailearningeducation.com" style="color:#38bdf8;text-decoration:none;">ailearningeducation.com</a> · Prepaid Lesson Credits are closed-loop usage credits for lesson generation and AI tools. Questions? Reply to this email or write to <a href="mailto:support@ailearningeducation.com" style="color:#38bdf8;text-decoration:none;">support@ailearningeducation.com</a>.
    </div>
  </div>
</body>
</html>`;
}

export async function sendEmail({ to, subject, html, from = DEFAULT_FROM, replyTo = DEFAULT_REPLY_TO }) {
  if (!to || !String(to).includes("@")) return { sent: false, reason: "missing_recipient" };
  const apiKey = process.env.RESEND_API_KEY || "";
  if (!apiKey) {
    console.log(`[emailNotifier] RESEND_API_KEY not configured — skipped email "${subject}" to ${to}`);
    return { sent: false, reason: "resend_not_configured" };
  }

  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: from || DEFAULT_FROM,
        reply_to: replyTo || DEFAULT_REPLY_TO,
        to: [to],
        subject,
        html
      })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      console.warn(`[emailNotifier] Resend error ${resp.status}:`, data);
      return { sent: false, reason: `http_${resp.status}` };
    }
    return { sent: true, id: data.id || null };
  } catch (err) {
    console.warn("[emailNotifier] Network error:", err.message);
    return { sent: false, reason: err.message };
  }
}

export async function sendTopUpReceiptEmail({
  to,
  displayName,
  amountUsd,
  bonusUsd = 0,
  localLabel = "",
  newBalanceUsd,
  isAutoTopUp = false
}) {
  const greeting = displayName ? `Hi ${escHtml(displayName)},` : "Hello,";
  const bonusLine = bonusUsd > 0
    ? `<p style="padding:10px 14px;border-radius:12px;background:rgba(16,185,129,0.14);border:1px solid rgba(52,211,153,0.4);color:#a7f3d0;"><strong>Welcome Bonus Applied:</strong> +$${Number(bonusUsd).toFixed(2)} USD extra credit added to your wallet!</p>`
    : "";

  const html = wrapEmailShell(
    isAutoTopUp ? "Auto-Top-Up Receipt" : "Wallet Top-Up Receipt",
    `<p>${greeting}</p>
     <p>Your payment has settled and your AI Learning wallet has been credited:</p>
     <div style="padding:14px 16px;border-radius:14px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);margin:14px 0;">
       <div><strong>Settled Credit Added:</strong> $${Number(amountUsd).toFixed(2)} USD${localLabel ? ` (${escHtml(localLabel)})` : ""}</div>
       ${bonusUsd > 0 ? `<div><strong>Welcome Bonus Credit:</strong> +$${Number(bonusUsd).toFixed(2)} USD</div>` : ""}
       <div style="margin-top:6px;color:#6ee7b7;"><strong>New Wallet Balance:</strong> $${Number(newBalanceUsd).toFixed(2)} USD</div>
     </div>
     ${bonusLine}
     <p>You can view your complete transaction ledger anytime from the <strong>+ Top Up</strong> Wallet button inside AI Learning.</p>`
  );

  return sendEmail({
    to,
    subject: `AI Learning Receipt — $${Number(amountUsd).toFixed(2)} USD Credit Added`,
    html
  });
}

export async function sendPreChargeNoticeEmail({
  to,
  displayName,
  currentBalanceUsd,
  thresholdUsd,
  topUpAmountUsd,
  cardSummary,
  scheduledDateStr,
  requiresApproval,
  approveUrl,
  skipUrl,
  pauseUrl
}) {
  const greeting = displayName ? `Hi ${escHtml(displayName)},` : "Hello,";
  const cardText = cardSummary?.brand && cardSummary?.last4
    ? `${String(cardSummary.brand).toUpperCase()} •••• ${cardSummary.last4}`
    : "your saved payment card";

  const actionNote = requiresApproval
    ? `<p>Because you enabled <strong>email confirmation before charging</strong>, nothing will be charged unless you click <strong>Approve Top-Up</strong> below.</p>`
    : `<p>Unless you click <strong>Skip</strong> or <strong>Pause</strong> below, we will automatically add <strong>$${Number(topUpAmountUsd).toFixed(2)} USD</strong> on <strong>${escHtml(scheduledDateStr)}</strong> using ${escHtml(cardText)}.</p>`;

  const btnStyle = (bg) => `display:inline-block;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:700;font-size:13px;color:#ffffff;background:${bg};margin:4px 6px 4px 0;`;

  const html = wrapEmailShell(
    requiresApproval ? "Confirm Your AI Learning Top-Up" : "Advance Notice: Upcoming Wallet Top-Up",
    `<p>${greeting}</p>
     <p>Your AI Learning wallet balance is currently <strong>$${Number(currentBalanceUsd).toFixed(2)} USD</strong>, which is below your <strong>$${Number(thresholdUsd).toFixed(2)} USD</strong> threshold.</p>
     ${actionNote}
     <div style="margin:18px 0;">
       ${approveUrl ? `<a href="${escHtml(approveUrl)}" style="${btnStyle("#059669")}">Approve $${Number(topUpAmountUsd).toFixed(2)} Top-Up Now</a>` : ""}
       ${skipUrl ? `<a href="${escHtml(skipUrl)}" style="${btnStyle("#334155")}">Skip This Time</a>` : ""}
       ${pauseUrl ? `<a href="${escHtml(pauseUrl)}" style="${btnStyle("#9f1239")}">Pause Auto-Top-Up</a>` : ""}
     </div>
     <p style="font-size:12px;color:#94a3b8;">Credits are added only after Stripe confirms settled payment.</p>`
  );

  return sendEmail({
    to,
    subject: requiresApproval
      ? `Action needed: Approve $${Number(topUpAmountUsd).toFixed(2)} AI Learning Top-Up`
      : `Advance notice: $${Number(topUpAmountUsd).toFixed(2)} AI Learning Top-Up on ${scheduledDateStr}`,
    html
  });
}

export async function sendPaymentFailedEmail({ to, displayName, topUpAmountUsd, reason }) {
  const greeting = displayName ? `Hi ${escHtml(displayName)},` : "Hello,";
  const html = wrapEmailShell(
    "Wallet Top-Up Payment Unsuccessful",
    `<p>${greeting}</p>
     <p>Your scheduled <strong>$${Number(topUpAmountUsd).toFixed(2)} USD</strong> top-up could not be completed${reason ? ` (${escHtml(reason)})` : ""}.</p>
     <p>No credit has been added yet. Please open <strong>+ Top Up</strong> in AI Learning to update your card or complete a manual top-up — your credit will become active immediately once payment settles.</p>`
  );

  return sendEmail({
    to,
    subject: "AI Learning — Payment Could Not Be Completed",
    html
  });
}
