// public/js/cefrCertificate.js
// $0.00 AI-Cost Official Printable CEFR Diagnostic Certificate Generator
// Renders an executive A4-Landscape diploma with unique embossed AI Learning Education seal,
// scannable self-hosted QR verification code, crisp @media print PDF support, and 300-DPI PNG download.

import { renderQrSvg, encodeQrMatrix } from "./qrSvg.js?v=cert1";

export const CEFR_ORDER = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"];

export const CEFR_CERTIFICATE_META = {
  A0: {
    bandTitle: "Pre-Beginner · Breakthrough Foundation",
    userGroup: "Pre-Basic User",
    accent: "#38bdf8",
    statement: "Recognises foundational everyday words, high-frequency greetings, and guided visual English expressions."
  },
  A1: {
    bandTitle: "Beginner · Breakthrough",
    userGroup: "Basic User",
    accent: "#38bdf8",
    statement: "Understands and uses familiar everyday expressions and basic phrases aimed at immediate practical needs."
  },
  A2: {
    bandTitle: "Elementary · Waystage",
    userGroup: "Basic User",
    accent: "#2dd4bf",
    statement: "Communicates clearly in routine tasks requiring a simple, direct exchange of information on familiar matters."
  },
  B1: {
    bandTitle: "Intermediate · Threshold",
    userGroup: "Independent User",
    accent: "#2dd4bf",
    statement: "Handles everyday work, study, and travel situations independently and produces clear connected text on familiar topics."
  },
  B2: {
    bandTitle: "Upper-Intermediate · Vantage",
    userGroup: "Independent User",
    accent: "#fb923c",
    statement: "Understands the main ideas of complex text and interacts with fluency, nuance, and persuasive clarity."
  },
  C1: {
    bandTitle: "Advanced · Effective Operational Proficiency",
    userGroup: "Proficient User",
    accent: "#facc15",
    statement: "Expresses ideas fluently and spontaneously for academic, social, and professional purposes with high lexical precision."
  },
  C2: {
    bandTitle: "Mastery · Proficiency",
    userGroup: "Proficient User",
    accent: "#facc15",
    statement: "Demonstrates near-native command, synthesising nuanced arguments and subtle shades of meaning effortlessly."
  }
};

function esc(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Deterministic FNV-1a checksum so each certificate gets a consistent, unique verification ID
export function computeCertificateId({ recipientName, overall, vocab, grammar, readingListening, issuedIsoDate }) {
  const seed = `${(recipientName || "LEARNER").trim().toUpperCase()}|${overall}|${vocab}|${grammar}|${readingListening}|${issuedIsoDate}|AI-LEARNING-EDUCATION-LTD`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (ch + i);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const code = ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6).padEnd(6, "X");
  const yr = String(issuedIsoDate || "2026").slice(0, 4);
  return `ALE-CEFR-${yr}-${overall}-${code}`;
}

export function buildCertificateData({
  recipientName = "",
  profile = {},
  questionsAnswered = 12,
  accuracyPct = null,
  referrerId = null,
  issuedAt = new Date(),
  isPreview = false
} = {}) {
  const overall = CEFR_CERTIFICATE_META[profile.overall] ? profile.overall : "B1";
  const vocab = CEFR_CERTIFICATE_META[profile.vocab] ? profile.vocab : overall;
  const grammar = CEFR_CERTIFICATE_META[profile.grammar] ? profile.grammar : overall;
  const readingListening = CEFR_CERTIFICATE_META[profile.readingListening] ? profile.readingListening : overall;
  const d = issuedAt instanceof Date && !Number.isNaN(issuedAt.getTime()) ? issuedAt : new Date();
  const issuedIsoDate = d.toISOString().slice(0, 10);
  const issuedPrettyDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(d);
  const cleanName = String(recipientName || "").trim() || "Candidate Name";
  const certId = computeCertificateId({ recipientName: cleanName, overall, vocab, grammar, readingListening, issuedIsoDate });
  const sealChecksum = certId.split("-").pop() || "ALE001";
  const refParam = referrerId ? `?ref=${encodeURIComponent(referrerId)}` : "";
  const qrUrl = `https://ailearningeducation.com/level-test${refParam}`;
  const meta = CEFR_CERTIFICATE_META[overall];

  return {
    recipientName: cleanName,
    hasCustomName: Boolean(String(recipientName || "").trim()),
    overall,
    vocab,
    grammar,
    readingListening,
    questionsAnswered: Number(questionsAnswered || 12),
    accuracyPct: typeof accuracyPct === "number" ? Math.round(accuracyPct) : null,
    issuedIsoDate,
    issuedPrettyDate,
    issuedYear: String(d.getUTCFullYear()),
    certId,
    sealChecksum,
    qrUrl,
    meta,
    isPreview: Boolean(isPreview)
  };
}

// Unique Embossed Official Verification Stamp (24K Gold-Trimmed Guilloché Rosette + Specular Metallic Sheen + Sapphire Eye Crest)
export function buildOfficialSealSvg(certData, { sizePx = 128 } = {}) {
  const uid = `aleSeal_${esc(certData.sealChecksum)}`;
  const teeth = 28;
  const cx = 110;
  const cy = 110;
  const outerR = 105;
  const innerR = 95;
  let rosettePath = "";
  for (let i = 0; i < teeth * 2; i++) {
    const angle = (i * Math.PI) / teeth - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = (cx + r * Math.cos(angle)).toFixed(2);
    const y = (cy + r * Math.sin(angle)).toFixed(2);
    rosettePath += (i === 0 ? `M${x},${y}` : `L${x},${y}`);
  }
  rosettePath += "Z";

  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" width="${sizePx}" height="${sizePx}" role="img" aria-label="Official AI Learning Education Gold-Trimmed Verification Stamp">
  <defs>
    <linearGradient id="${uid}_gold" x1="12%" y1="6%" x2="88%" y2="94%">
      <stop offset="0%" stop-color="#fffbeb"/>
      <stop offset="18%" stop-color="#fcd34d"/>
      <stop offset="38%" stop-color="#b45309"/>
      <stop offset="56%" stop-color="#fef08a"/>
      <stop offset="76%" stop-color="#d97706"/>
      <stop offset="100%" stop-color="#78350f"/>
    </linearGradient>
    <linearGradient id="${uid}_rim" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fffef0"/>
      <stop offset="30%" stop-color="#f59e0b"/>
      <stop offset="55%" stop-color="#fef08a"/>
      <stop offset="82%" stop-color="#b45309"/>
      <stop offset="100%" stop-color="#fde68a"/>
    </linearGradient>
    <radialGradient id="${uid}_core" cx="38%" cy="30%" r="72%">
      <stop offset="0%" stop-color="#1e40af"/>
      <stop offset="56%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#060914"/>
    </radialGradient>
    <linearGradient id="${uid}_iris" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="32%" stop-color="#38bdf8"/>
      <stop offset="68%" stop-color="#2dd4bf"/>
      <stop offset="100%" stop-color="#facc15"/>
    </linearGradient>
    <path id="${uid}_topArc" d="M 32,110 A 78,78 0 1,1 188,110"/>
    <path id="${uid}_botArc" d="M 192,112 A 82,82 0 1,1 28,112"/>
  </defs>

  <!-- Scalloped 24K Shiny Gold-Leaf Rosette with Bright Specular Trim -->
  <path d="${rosettePath}" fill="url(#${uid}_gold)" stroke="#fff3c4" stroke-width="1.6"/>
  <circle cx="110" cy="110" r="91.5" fill="none" stroke="#92400e" stroke-width="1.2" opacity="0.85"/>
  <circle cx="110" cy="110" r="89" fill="none" stroke="#fffbeb" stroke-width="1.5" stroke-dasharray="2.5 2.0" opacity="0.95"/>
  <circle cx="110" cy="110" r="85" fill="#172554" stroke="url(#${uid}_rim)" stroke-width="3.0"/>
  <circle cx="110" cy="110" r="65" fill="url(#${uid}_core)" stroke="url(#${uid}_rim)" stroke-width="2.6"/>
  <circle cx="110" cy="110" r="60" fill="none" stroke="#fef08a" stroke-width="1.0" stroke-dasharray="2.0 2.0" opacity="0.82"/>

  <!-- Micro-Engraved Official Ring Typography -->
  <text font-family="Georgia, 'Times New Roman', serif" font-size="10.2" font-weight="700" fill="#fef9c3" letter-spacing="1.7">
    <textPath href="#${uid}_topArc" startOffset="50%" text-anchor="middle">★ AI LEARNING EDUCATION ★</textPath>
  </text>
  <text font-family="Georgia, 'Times New Roman', serif" font-size="8.6" font-weight="700" fill="#fde68a" letter-spacing="1.3">
    <textPath href="#${uid}_botArc" startOffset="50%" text-anchor="middle">VERIFIED CEFR · LONDON UK</textPath>
  </text>

  <!-- Central Gold-Trimmed Luminous Eye Emblem -->
  <path d="M 67,104 Q 110,72 153,104 Q 110,136 67,104 Z" fill="none" stroke="url(#${uid}_rim)" stroke-width="3.4"/>
  <path d="M 70,104 Q 110,75 150,104 Q 110,133 70,104 Z" fill="none" stroke="url(#${uid}_iris)" stroke-width="1.7"/>
  <circle cx="110" cy="104" r="14.5" fill="#0ea5e9" opacity="0.28"/>
  <circle cx="110" cy="104" r="11" fill="none" stroke="#fde68a" stroke-width="2.2"/>
  <circle cx="110" cy="104" r="5" fill="#fef08a"/>

  <!-- Awarded CEFR Band + Verification Checksum -->
  <rect x="74" y="122" width="72" height="19.5" rx="9.75" fill="url(#${uid}_gold)" stroke="#fffbeb" stroke-width="1.2"/>
  <text x="110" y="135.4" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="800" fill="#0f172a" letter-spacing="0.8">CEFR ${esc(certData.overall)}</text>
  <text x="110" y="154" text-anchor="middle" font-family="ui-monospace, Consolas, monospace" font-size="8.2" font-weight="700" fill="#fde68a" letter-spacing="1">${esc(certData.issuedYear)} · ${esc(certData.sealChecksum)}</text>
</svg>`.trim();
}

function buildSignatureSvg() {
  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 52" width="160" height="40" aria-hidden="true">
  <path d="M12,38 C22,12 34,8 37,36 C39,24 51,22 54,34 C58,25 69,24 72,33 C76,18 88,14 91,34 C96,26 108,24 114,33 C124,18 142,10 144,31 C146,24 156,22 162,32 C170,24 184,22 196,29"
    fill="none" stroke="#1e3a8a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M18,44 C64,39 138,38 198,42" fill="none" stroke="#b45309" stroke-width="1.1" stroke-linecap="round" opacity="0.65"/>
</svg>`.trim();
}

export function buildCertificateHtml(certData) {
  const qrSvg = renderQrSvg(certData.qrUrl, { sizePx: 86, darkColor: "#0f172a", lightColor: "#ffffff", quietZone: 2 });
  const sealSvg = buildOfficialSealSvg(certData, { sizePx: 128 });

  const scaleHtml = CEFR_ORDER.map((lvl) => {
    const active = lvl === certData.overall;
    return `<span style="display:inline-flex;align-items:center;justify-content:center;min-width:34px;padding:3px 7px;border-radius:999px;font-size:10px;font-weight:800;letter-spacing:0.06em;${
      active
        ? "background:linear-gradient(135deg,#0f172a,#1e3a8a);color:#fef08a;border:1.5px solid #d97706;box-shadow:0 2px 8px rgba(15,23,42,0.28);"
        : "background:#f1ede2;color:#64748b;border:1px solid #dfd7c4;"
    }">${esc(lvl)}</span>`;
  }).join("");

  return `
<div id="cefrCertPrintSheet" class="cefr-cert-sheet" style="position:relative;width:100%;max-width:980px;margin:0 auto;aspect-ratio:297/210;padding:18px;background-image:linear-gradient(135deg,rgba(255,251,235,0.28) 0%,rgba(217,119,6,0.12) 32%,rgba(254,240,138,0.34) 52%,rgba(146,64,14,0.18) 78%,rgba(255,251,235,0.26) 100%),url('/assets/brand/gold-leaf-foil.webp?v=gold1');background-size:cover;background-position:center;color:#0f172a;border-radius:14px;overflow:hidden;box-shadow:0 26px 64px rgba(0,0,0,0.52),inset 0 0 0 1.5px rgba(255,251,235,0.75),inset 0 0 16px rgba(120,53,15,0.45);font-family:Georgia,'Times New Roman',serif;text-align:left;">
  <!-- Inner Ivory Executive Parchment Sheet Framed by Photorealistic 24K Shiny Gold Leaf Margin -->
  <div style="position:relative;width:100%;height:100%;background:radial-gradient(circle at 50% 44%,#fffef9 0%,#fbf7ec 66%,#f3ebd8 100%);border-radius:6px;overflow:hidden;border:2.2px solid #1e3a8a;box-shadow:0 0 0 1.5px rgba(255,248,214,0.85),inset 0 0 0 4px #fbf7ec,inset 0 0 0 5.4px #c9962b;">
  <!-- Top 4-Colour AI Learning Sequence Prestige Bar -->
  <div style="display:flex;height:6px;width:100%;">
    <div style="flex:1;background:#38bdf8;"></div>
    <div style="flex:1;background:#2dd4bf;"></div>
    <div style="flex:1;background:#fb923c;"></div>
    <div style="flex:1;background:#facc15;"></div>
  </div>

  <!-- Subtle Security Watermark -->
  <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;opacity:0.045;font-size:66px;font-weight:700;letter-spacing:0.22em;color:#1e3a8a;transform:rotate(-18deg);white-space:nowrap;">
    AI LEARNING EDUCATION
  </div>

  ${certData.isPreview ? `
    <div style="position:absolute;top:16px;right:20px;z-index:4;padding:3px 10px;border-radius:999px;background:#fef3c7;border:1px solid #d97706;color:#92400e;font-family:system-ui,sans-serif;font-size:9px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;">Sample Preview</div>
  ` : ""}

  <!-- Main Certificate Canvas -->
  <div style="position:relative;z-index:2;height:calc(100% - 6px);padding:18px 30px 14px;display:flex;flex-direction:column;justify-content:space-between;">
    <!-- Header Row -->
    <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:1px solid rgba(180,83,9,0.28);padding-bottom:10px;">
      <div style="display:flex;align-items:center;gap:12px;">
        <img src="/assets/brand/eye-open.webp?v=eye5" alt="AI Learning Education" style="width:46px;height:46px;border-radius:12px;object-fit:cover;border:2.5px solid #d97706;box-shadow:0 0 0 1.5px #fef08a,0 4px 12px rgba(15,23,42,0.24);" />
        <div>
          <div style="font-size:15px;font-weight:700;letter-spacing:0.14em;color:#0f172a;text-transform:uppercase;">AI Learning Education Ltd</div>
          <div style="font-family:system-ui,-apple-system,sans-serif;font-size:10px;color:#475569;letter-spacing:0.06em;">LONDON, UNITED KINGDOM · AILEARNINGEDUCATION.COM</div>
        </div>
      </div>
      <div style="text-align:right;font-family:system-ui,-apple-system,sans-serif;">
        <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.12em;color:#92400e;">Certificate Verification ID</div>
        <div style="font-family:ui-monospace,Consolas,monospace;font-size:11.5px;font-weight:800;color:#0f172a;margin-top:2px;">${esc(certData.certId)}</div>
        <div style="font-size:10px;color:#475569;margin-top:1px;">Issued ${esc(certData.issuedPrettyDate)}</div>
      </div>
    </div>

    <!-- Title + Candidate + Awarded Band -->
    <div style="text-align:center;padding:6px 10px 4px;">
      <div style="font-family:system-ui,-apple-system,sans-serif;font-size:10px;font-weight:800;letter-spacing:0.24em;text-transform:uppercase;color:#b45309;">
        Official Diagnostic Assessment Statement
      </div>
      <h2 style="margin:4px 0 6px;font-size:24px;line-height:1.15;font-weight:700;letter-spacing:0.04em;color:#0f172a;">
        Certificate of English Proficiency Level
      </h2>
      <div style="font-size:12px;font-style:italic;color:#475569;">This certifies that</div>
      <div id="cefrCertRecipientDisplay" style="margin:4px auto 6px;font-size:28px;font-weight:700;color:#1e3a8a;border-bottom:1.5px solid rgba(180,83,9,0.45);display:inline-block;padding:0 26px 3px;min-width:260px;">
        ${esc(certData.recipientName)}
      </div>
      <div style="font-family:system-ui,-apple-system,sans-serif;font-size:11.5px;color:#334155;margin-top:4px;">
        has completed the <strong>AI Learning Adaptive English Diagnostic</strong> (${certData.questionsAnswered} calibrated steps) and achieved:
      </div>

      <!-- Awarded CEFR Medallion -->
      <div style="margin:10px auto 6px;display:inline-flex;align-items:center;gap:14px;padding:8px 22px;border-radius:999px;background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);border:2px solid #d97706;box-shadow:0 8px 22px rgba(15,23,42,0.22);">
        <span style="font-family:system-ui,-apple-system,sans-serif;font-size:22px;font-weight:900;letter-spacing:0.06em;color:#fef08a;">CEFR ${esc(certData.overall)}</span>
        <span style="width:1px;height:22px;background:rgba(254,240,138,0.4);"></span>
        <span style="text-align:left;font-family:system-ui,-apple-system,sans-serif;">
          <span style="display:block;font-size:12px;font-weight:700;color:#ffffff;line-height:1.15;">${esc(certData.meta.bandTitle)}</span>
          <span style="display:block;font-size:9.5px;font-weight:600;color:#7dd3fc;letter-spacing:0.06em;text-transform:uppercase;">${esc(certData.meta.userGroup)}</span>
        </span>
      </div>

      <p style="margin:5px auto 8px;max-width:660px;font-family:system-ui,-apple-system,sans-serif;font-size:11px;line-height:1.45;color:#334155;">
        ${esc(certData.meta.statement)}
      </p>

      <!-- 3-Pillar Diagnostic Rubric + Progression Ladder -->
      <div style="display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:6px;font-family:system-ui,-apple-system,sans-serif;">
        <div style="padding:5px 14px;border-radius:10px;background:#ffffff;border:1px solid #d6ccb6;">
          <span style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#0284c7;">Vocabulary</span>
          <span style="margin-left:6px;font-size:12.5px;font-weight:800;color:#0f172a;">${esc(certData.vocab)}</span>
        </div>
        <div style="padding:5px 14px;border-radius:10px;background:#ffffff;border:1px solid #d6ccb6;">
          <span style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#0d9488;">Grammar</span>
          <span style="margin-left:6px;font-size:12.5px;font-weight:800;color:#0f172a;">${esc(certData.grammar)}</span>
        </div>
        <div style="padding:5px 14px;border-radius:10px;background:#ffffff;border:1px solid #d6ccb6;">
          <span style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#ea580c;">Reading &amp; Context</span>
          <span style="margin-left:6px;font-size:12.5px;font-weight:800;color:#0f172a;">${esc(certData.readingListening)}</span>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:center;gap:6px;margin-top:8px;font-family:system-ui,-apple-system,sans-serif;">
        ${scaleHtml}
      </div>
    </div>

    <!-- Bottom Authority Row: Signature · Official Embossed Stamp · Scannable QR -->
    <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:end;gap:16px;border-top:1px solid rgba(180,83,9,0.24);padding-top:10px;">
      <div>
        <div style="margin-bottom:-2px;height:48px;display:flex;align-items:flex-end;">
          <img src="/assets/brand/founder-signature.png?v=sig1" alt="Andre Decio signature" style="max-height:48px;max-width:168px;width:auto;height:auto;object-fit:contain;" />
        </div>
        <div style="width:218px;border-top:1px solid #64748b;padding-top:4px;font-family:system-ui,-apple-system,sans-serif;">
          <div style="font-size:11px;font-weight:700;color:#0f172a;">Andre Decio, <abbr title="Bachelor of Science with Honours" style="text-decoration:none;cursor:help;">B.Sc. (Hons)</abbr></div>
          <div style="font-size:9.5px;color:#475569;">Founder &amp; Academic Director · AI Learning Education Ltd</div>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;align-items:center;margin-top:-18px;">
        ${sealSvg}
      </div>

      <div style="display:flex;align-items:center;justify-content:flex-end;gap:10px;font-family:system-ui,-apple-system,sans-serif;">
        <div style="text-align:right;max-width:165px;">
          <div style="font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#0f172a;">Free CEFR Check</div>
          <div style="font-size:8.8px;line-height:1.35;color:#475569;margin-top:2px;">Scan to take the official AI Learning Adaptive Level Check at ailearningeducation.com</div>
        </div>
        <div style="padding:4px;background:#ffffff;border:1.2px solid #cbd5e1;border-radius:8px;line-height:0;box-shadow:0 3px 10px rgba(15,23,42,0.08);">
          ${qrSvg}
        </div>
      </div>
    </div>

    <!-- Honest Institutional Alignment Notice -->
    <div style="text-align:center;font-family:system-ui,-apple-system,sans-serif;font-size:8.5px;color:#64748b;margin-top:4px;letter-spacing:0.02em;">
      Issued by AI Learning Education Ltd (ailearningeducation.com) based on the AI Learning Adaptive Diagnostic Assessment aligned to Council of Europe CEFR descriptors.
    </div>
  </div>
  </div>
</div>`.trim();
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapCanvasText(ctx, text, cx, y, maxWidth, lineHeight) {
  const words = String(text || "").split(/\s+/);
  let line = "";
  let curY = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, cx, curY);
      line = w;
      curY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, cx, curY);
  return curY;
}

// High-resolution 2480x1754 (300 DPI A4 Landscape) pure Canvas2D renderer — zero CORS taint, instant PNG download!
export async function downloadCertificatePng(
  certData,
  {
    eyeImageUrl = "/assets/brand/eye-open.webp?v=eye5",
    goldFoilUrl = "/assets/brand/gold-leaf-foil.webp?v=gold1",
    signatureUrl = "/assets/brand/founder-signature.png?v=sig1"
  } = {}
) {
  const W = 2480;
  const H = 1754;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // 1. Photorealistic 24K Shiny Gold-Leaf Outer Margin Border
  const foilGrad = ctx.createLinearGradient(0, 0, W, H);
  foilGrad.addColorStop(0, "#fffbeb");
  foilGrad.addColorStop(0.22, "#f59e0b");
  foilGrad.addColorStop(0.45, "#fef08a");
  foilGrad.addColorStop(0.72, "#b45309");
  foilGrad.addColorStop(1, "#fde68a");
  ctx.fillStyle = foilGrad;
  ctx.fillRect(0, 0, W, H);
  try {
    const foilImg = await loadImage(goldFoilUrl);
    ctx.save();
    ctx.globalAlpha = 0.88;
    ctx.drawImage(foilImg, 0, 0, W, H);
    ctx.restore();
    // Subtle diagonal metallic specular highlight sweep across gold-leaf frame
    const sheen = ctx.createLinearGradient(0, 0, W, H);
    sheen.addColorStop(0, "rgba(255,251,235,0.30)");
    sheen.addColorStop(0.32, "rgba(180,83,9,0.12)");
    sheen.addColorStop(0.52, "rgba(254,240,138,0.34)");
    sheen.addColorStop(0.80, "rgba(120,53,15,0.18)");
    sheen.addColorStop(1, "rgba(255,251,235,0.28)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, W, H);
  } catch (_) {}

  // 2. Inner Ivory Executive Parchment Sheet inset inside the 24K Gold-Leaf Margin
  const M = 46;
  const bg = ctx.createRadialGradient(W * 0.5, H * 0.44, 120, W * 0.5, H * 0.5, W * 0.72);
  bg.addColorStop(0, "#fffef9");
  bg.addColorStop(0.65, "#fbf7ec");
  bg.addColorStop(1, "#f2e9d3");
  ctx.save();
  drawRoundedRect(ctx, M, M, W - M * 2, H - M * 2, 16);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.clip();

  // Top 4-colour AI Learning Sequence prestige ribbon inside parchment top edge
  const colors = ["#38bdf8", "#2dd4bf", "#fb923c", "#facc15"];
  const segW = (W - M * 2) / 4;
  colors.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(M + i * segW, M, segW + 1, 16);
  });
  ctx.restore();

  // 3. Double Ornamental Sapphire & Gold Inner Bevel Border
  ctx.strokeStyle = "#1e3a8a";
  ctx.lineWidth = 6;
  drawRoundedRect(ctx, M, M, W - M * 2, H - M * 2, 16);
  ctx.stroke();

  ctx.strokeStyle = "#c9962b";
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, M + 14, M + 14, W - (M + 14) * 2, H - (M + 14) * 2, 10);
  ctx.stroke();

  // 4. Subtle security watermark
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate((-18 * Math.PI) / 180);
  ctx.fillStyle = "rgba(30, 58, 138, 0.045)";
  ctx.font = "700 160px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText("AI LEARNING EDUCATION", 0, 48);
  ctx.restore();

  // 5. Header brand & Verification ID
  try {
    const eyeImg = await loadImage(eyeImageUrl);
    ctx.save();
    drawRoundedRect(ctx, 108, 104, 118, 118, 28);
    ctx.clip();
    ctx.drawImage(eyeImg, 108, 104, 118, 118);
    ctx.restore();
    ctx.strokeStyle = "#c9962b";
    ctx.lineWidth = 4;
    drawRoundedRect(ctx, 108, 104, 118, 118, 28);
    ctx.stroke();
  } catch (_) {}

  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 40px Georgia, serif";
  ctx.fillText("AI LEARNING EDUCATION LTD", 252, 156);
  ctx.fillStyle = "#475569";
  ctx.font = "600 24px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("LONDON, UNITED KINGDOM · AILEARNINGEDUCATION.COM", 252, 198);

  ctx.textAlign = "right";
  ctx.fillStyle = "#92400e";
  ctx.font = "700 22px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("CERTIFICATE VERIFICATION ID", W - 108, 134);
  ctx.fillStyle = "#0f172a";
  ctx.font = "800 30px Consolas, monospace";
  ctx.fillText(certData.certId, W - 108, 174);
  ctx.fillStyle = "#475569";
  ctx.font = "500 24px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(`Issued ${certData.issuedPrettyDate}`, W - 108, 210);

  // Header divider
  ctx.strokeStyle = "rgba(180, 83, 9, 0.28)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(108, 254);
  ctx.lineTo(W - 108, 254);
  ctx.stroke();

  // 6. Main Certificate Title & Candidate
  ctx.textAlign = "center";
  ctx.fillStyle = "#b45309";
  ctx.font = "800 26px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("OFFICIAL DIAGNOSTIC ASSESSMENT STATEMENT", W / 2, 332);

  ctx.fillStyle = "#0f172a";
  ctx.font = "700 66px Georgia, serif";
  ctx.fillText("Certificate of English Proficiency Level", W / 2, 416);

  ctx.fillStyle = "#475569";
  ctx.font = "italic 34px Georgia, serif";
  ctx.fillText("This certifies that", W / 2, 492);

  ctx.fillStyle = "#1e3a8a";
  ctx.font = "700 78px Georgia, serif";
  ctx.fillText(certData.recipientName, W / 2, 588);

  const nameW = Math.max(660, Math.min(1500, ctx.measureText(certData.recipientName).width + 120));
  ctx.strokeStyle = "rgba(180, 83, 9, 0.5)";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - nameW / 2, 612);
  ctx.lineTo(W / 2 + nameW / 2, 612);
  ctx.stroke();

  ctx.fillStyle = "#334155";
  ctx.font = "500 30px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(`has completed the AI Learning Adaptive English Diagnostic (${certData.questionsAnswered} calibrated steps) and achieved:`, W / 2, 672);

  // 7. Awarded CEFR Medallion Pill
  const medW = 1040;
  const medH = 144;
  const medX = (W - medW) / 2;
  const medY = 716;
  const medGrad = ctx.createLinearGradient(medX, medY, medX + medW, medY + medH);
  medGrad.addColorStop(0, "#0f172a");
  medGrad.addColorStop(1, "#1e3a8a");
  ctx.fillStyle = medGrad;
  drawRoundedRect(ctx, medX, medY, medW, medH, 72);
  ctx.fill();
  ctx.strokeStyle = "#d97706";
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#fef08a";
  ctx.font = "900 58px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(`CEFR ${certData.overall}`, medX + 64, medY + 92);

  ctx.strokeStyle = "rgba(254, 240, 138, 0.4)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(medX + 365, medY + 34);
  ctx.lineTo(medX + 365, medY + medH - 34);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.font = "700 32px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(certData.meta.bandTitle, medX + 402, medY + 66);
  ctx.fillStyle = "#7dd3fc";
  ctx.font = "700 24px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(certData.meta.userGroup.toUpperCase(), medX + 402, medY + 106);

  // Descriptor statement
  ctx.textAlign = "center";
  ctx.fillStyle = "#334155";
  ctx.font = "500 29px 'Segoe UI', system-ui, sans-serif";
  wrapCanvasText(ctx, certData.meta.statement, W / 2, 922, 1760, 40);

  // 8. 3-Pillar Diagnostic Breakdown Boxes
  const pillars = [
    { label: "VOCABULARY", val: certData.vocab, col: "#0284c7" },
    { label: "GRAMMAR", val: certData.grammar, col: "#0d9488" },
    { label: "READING & CONTEXT", val: certData.readingListening, col: "#ea580c" }
  ];
  const boxW = 390;
  const boxH = 88;
  const gap = 36;
  const startX = (W - (boxW * 3 + gap * 2)) / 2;
  const boxY = 1004;
  pillars.forEach((p, idx) => {
    const bx = startX + idx * (boxW + gap);
    ctx.fillStyle = "#ffffff";
    drawRoundedRect(ctx, bx, boxY, boxW, boxH, 22);
    ctx.fill();
    ctx.strokeStyle = "#d6ccb6";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = p.col;
    ctx.font = "800 20px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(p.label, bx + boxW / 2, boxY + 34);
    ctx.fillStyle = "#0f172a";
    ctx.font = "800 34px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(p.val, bx + boxW / 2, boxY + 72);
  });

  // 9. CEFR Progression Ladder (A0 -> C2)
  const pillW = 92;
  const pillH = 48;
  const pillGap = 18;
  const ladderStartX = (W - (CEFR_ORDER.length * pillW + (CEFR_ORDER.length - 1) * pillGap)) / 2;
  const ladderY = 1126;
  CEFR_ORDER.forEach((lvl, i) => {
    const px = ladderStartX + i * (pillW + pillGap);
    const active = lvl === certData.overall;
    ctx.fillStyle = active ? "#0f172a" : "#f1ede2";
    drawRoundedRect(ctx, px, ladderY, pillW, pillH, 24);
    ctx.fill();
    ctx.strokeStyle = active ? "#d97706" : "#dfd7c4";
    ctx.lineWidth = active ? 3.5 : 2;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = active ? "#fef08a" : "#64748b";
    ctx.font = "800 24px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(lvl, px + pillW / 2, ladderY + 33);
  });

  // Footer divider
  ctx.strokeStyle = "rgba(180, 83, 9, 0.24)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(108, 1244);
  ctx.lineTo(W - 108, 1244);
  ctx.stroke();

  // 10. Authentic Founder Handwritten Signature (left)
  try {
    const sigImg = await loadImage(signatureUrl);
    const maxW = 390;
    const maxH = 126;
    const scale = Math.min(maxW / Math.max(1, sigImg.naturalWidth || maxW), maxH / Math.max(1, sigImg.naturalHeight || maxH));
    const drawW = Math.round((sigImg.naturalWidth || maxW) * scale);
    const drawH = Math.round((sigImg.naturalHeight || maxH) * scale);
    ctx.drawImage(sigImg, 118, 1446 - drawH, drawW, drawH);
  } catch (_) {
    try {
      const sigBlobUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildSignatureSvg())}`;
      const sigImg = await loadImage(sigBlobUrl);
      ctx.drawImage(sigImg, 118, 1344, 380, 95);
    } catch (_) {}
  }
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(118, 1456);
  ctx.lineTo(580, 1456);
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 30px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("Andre Decio, B.Sc. (Hons)", 118, 1498);
  ctx.fillStyle = "#475569";
  ctx.font = "500 23px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("Founder & Academic Director · AI Learning Education Ltd", 118, 1534);

  // 11. Embossed Official Verification Stamp (center)
  try {
    const sealSvgStr = buildOfficialSealSvg(certData, { sizePx: 340 });
    const sealUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sealSvgStr)}`;
    const sealImg = await loadImage(sealUrl);
    ctx.drawImage(sealImg, W / 2 - 170, 1236, 340, 340);
  } catch (_) {}

  // 12. Crisp Native Scannable QR Code (right)
  const qr = encodeQrMatrix(certData.qrUrl);
  const qrBoxSize = 236;
  const qrX = W - 108 - qrBoxSize;
  const qrY = 1314;
  ctx.fillStyle = "#ffffff";
  drawRoundedRect(ctx, qrX - 14, qrY - 14, qrBoxSize + 28, qrBoxSize + 28, 18);
  ctx.fill();
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 3;
  ctx.stroke();
  const quiet = 2;
  const cell = qrBoxSize / (qr.size + quiet * 2);
  ctx.fillStyle = "#0f172a";
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c]) {
        ctx.fillRect(
          Math.floor(qrX + (c + quiet) * cell),
          Math.floor(qrY + (r + quiet) * cell),
          Math.ceil(cell),
          Math.ceil(cell)
        );
      }
    }
  }

  ctx.textAlign = "right";
  ctx.fillStyle = "#0f172a";
  ctx.font = "800 24px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("FREE CEFR CHECK", qrX - 38, qrY + 84);
  ctx.fillStyle = "#475569";
  ctx.font = "500 21px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("Scan to take the official", qrX - 38, qrY + 120);
  ctx.fillText("AI Learning Adaptive Level Check", qrX - 38, qrY + 150);
  ctx.fillText("at ailearningeducation.com", qrX - 38, qrY + 180);

  // 13. Institutional Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#64748b";
  ctx.font = "500 21px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(
    "Issued by AI Learning Education Ltd (ailearningeducation.com) based on the AI Learning Adaptive Diagnostic Assessment aligned to Council of Europe CEFR descriptors.",
    W / 2,
    H - 86
  );

  // Trigger clean file download
  const link = document.createElement("a");
  link.download = `AI_Learning_CEFR_${certData.overall}_Certificate_${certData.sealChecksum}.png`;
  link.href = canvas.toDataURL("image/png");
  document.body.appendChild(link);
  link.click();
  link.remove();
}

// Opens a spotless print-to-PDF sheet (works across Chrome, Safari, Edge, iOS & Android without hiding main UI permanently)
export function printOfficialCertificate(certData) {
  const certMarkup = buildCertificateHtml(certData);
  const printWin = window.open("", "_blank", "width=1120,height=820");
  if (!printWin) {
    // Popup-blocked fallback: print current page cleanly using @media print CSS
    window.print();
    return;
  }
  const absOrigin = window.location.origin;
  const fixedMarkup = certMarkup
    .replace(/src="\/assets\//g, `src="${absOrigin}/assets/`)
    .replace(/url\('\/assets\//g, `url('${absOrigin}/assets/`);
  printWin.document.open();
  printWin.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>AI Learning Official CEFR ${esc(certData.overall)} Certificate — ${esc(certData.recipientName)}</title>
  <style>
    @page { size: A4 landscape; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body { margin: 0; padding: 0; background: #0f172a; min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; font-family: system-ui, sans-serif; }
    .print-bar { width: 100%; max-width: 980px; display: flex; justify-content: space-between; align-items: center; padding: 14px 4px; color: #e2e8f0; font-size: 13px; }
    .print-bar button { background: linear-gradient(135deg, #0284c7, #0d9488); color: #fff; border: 0; border-radius: 999px; padding: 9px 22px; font-weight: 700; cursor: pointer; }
    @media print {
      html, body { background: #ffffff !important; width: 297mm; height: 210mm; display: block; }
      .print-bar { display: none !important; }
      #cefrCertPrintSheet { width: 297mm !important; max-width: none !important; height: 210mm !important; border-radius: 0 !important; box-shadow: none !important; margin: 0 !important; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <span><strong>AI Learning Education</strong> · Official CEFR ${esc(certData.overall)} Certificate (A4 Landscape)</span>
    <button type="button" onclick="window.print()">🖨️ Print / Save as PDF</button>
  </div>
  ${fixedMarkup}
  <script>
    window.addEventListener("load", function () {
      setTimeout(function () { window.print(); }, 420);
    });
  </script>
</body>
</html>`);
  printWin.document.close();
}
