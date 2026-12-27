// scripts/daily_founder_report.mjs
// Generates & emails the Founder's Daily Operations, Revenue, Net Profit, Auto-Lesson & Outage Log
// Archives a permanent HTML copy under .local-secrets/daily-logs/YYYY-MM-DD_founder_report.html
// and delivers straight to andredecio100@gmail.com via Resend (RESEND_API_KEY in functions/.env or .env).

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const DRY_RUN = process.argv.includes("--dry-run");
const FOUNDER_EMAIL = process.env.FOUNDER_REPORT_EMAIL || "andredecio100@gmail.com";
const LOG_DIR = path.join(ROOT, ".local-secrets", "daily-logs");
const CONFIG_PATH = path.join(ROOT, "scripts", "auto_lesson_config.json");
const CATALOG_PATH = path.join(ROOT, "public", "assets", "cdn", "library_catalog.json");

function readEnvVar(name) {
  if (process.env[name]) return process.env[name].trim();
  for (const rel of ["functions/.env", ".env"]) {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p)) continue;
    const m = fs.readFileSync(p, "utf8").match(new RegExp(`^${name}=(.+)$`, "m"));
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// 1. Live System Health & Outage Probes (Live Production + Staging)
const HEALTH_PROBES = [
  { label: "Live Home", url: "https://ailearningeducation.com/" },
  { label: "Live 63+ Free Library", url: "https://ailearningeducation.com/library" },
  { label: "Live Adaptive CEFR Test", url: "https://ailearningeducation.com/level-test" },
  { label: "Live Student Session", url: "https://ailearningeducation.com/session/lib_china_solar_b1" },
  { label: "Live Lesson Payload API", url: "https://ailearningeducation.com/api/lesson-payload/an7TcijCJPlCtxQppdZ1?v=3" },
  { label: "Staging Free Library", url: "https://ai-learning-staging-edu.web.app/library" }
];

async function runHealthProbes() {
  const results = [];
  for (const p of HEALTH_PROBES) {
    const t0 = Date.now();
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      const res = await fetch(p.url, { redirect: "follow", signal: ctrl.signal });
      clearTimeout(timer);
      const ms = Date.now() - t0;
      results.push({ ...p, ok: res.status >= 200 && res.status < 300, status: res.status, ms, error: null });
    } catch (err) {
      results.push({ ...p, ok: false, status: 0, ms: Date.now() - t0, error: err?.message || "Network error" });
    }
  }
  return results;
}

// 2. Last-24h Live Revenue, Top-Ups, AI Spend & Estimated Net Profit (Firestore Read-Only)
async function collectCommercialMetrics() {
  const metrics = {
    source: "unavailable",
    newUsers24h: 0,
    paidTopUpCount24h: 0,
    uniquePayingUsers24h: 0,
    grossTopUpUsd24h: 0,
    estStripeFeesUsd24h: 0,
    rawAiSpendUsd24h: 0,
    estNetProfitUsd24h: 0,
    masterCreatorsTotal: 0,
    recentTopUps: [],
    note: null
  };

  try {
    const require = createRequire(import.meta.url);
    const adminApp = require(path.join(ROOT, "functions/node_modules/firebase-admin/app"));
    const adminFs = require(path.join(ROOT, "functions/node_modules/firebase-admin/firestore"));

    const localSecretsDir = path.join(ROOT, ".local-secrets");
    const extraSaFiles = fs.existsSync(localSecretsDir)
      ? fs.readdirSync(localSecretsDir)
          .filter((f) => f.endsWith(".json") && /enduring-victor|firebase-adminsdk/i.test(f))
          .map((f) => path.join(localSecretsDir, f))
      : [];
    const saCandidates = [
      process.env.GOOGLE_APPLICATION_CREDENTIALS,
      path.join(ROOT, "enduring-victor-460703-a2-firebase-adminsdk-fbsvc-76c07262d3.json"),
      path.join(ROOT, ".local-secrets", "enduring-victor-460703-a2-firebase-adminsdk.json"),
      ...extraSaFiles
    ].filter((p) => p && fs.existsSync(p));

    if (!adminApp.getApps().length) {
      if (saCandidates.length) {
        const sa = JSON.parse(fs.readFileSync(saCandidates[0], "utf8"));
        adminApp.initializeApp({ credential: adminApp.cert(sa), projectId: "enduring-victor-460703-a2" });
      } else {
        adminApp.initializeApp({ projectId: "enduring-victor-460703-a2" });
      }
    }

    const db = adminFs.getFirestore();
    const sinceMs = Date.now() - 24 * 60 * 60 * 1000;
    const sinceTs = adminFs.Timestamp.fromMillis(sinceMs);

    // Query settled Stripe top-ups in last 24h via collectionGroup("billingLedger") or stripeEvents
    const payers = new Set();
    try {
      const ledgerSnap = await db.collectionGroup("billingLedger").where("createdAt", ">=", sinceTs).limit(200).get();
      for (const d of ledgerSnap.docs) {
        const x = d.data() || {};
        const type = String(x.type || "").toLowerCase();
        if (type.includes("topup") || type.includes("top_up") || type === "stripe_topup") {
          const amt = Number(x.amountUsd ?? x.grossUsd ?? x.creditedUsd ?? 0);
          if (amt > 0) {
            metrics.paidTopUpCount24h += 1;
            metrics.grossTopUpUsd24h += amt;
            // Conservative blended international Stripe card fee: 3.9% + $0.30
            metrics.estStripeFeesUsd24h += amt * 0.039 + 0.30;
            const uid = x.uid || d.ref.parent?.parent?.id || "unknown";
            payers.add(uid);
            metrics.recentTopUps.push({ uid, amt, tier: x.tierLabel || x.tierId || `$${amt.toFixed(2)}` });
          }
        } else if (Number(x.rawGoogleCostUsd || 0) > 0) {
          metrics.rawAiSpendUsd24h += Number(x.rawGoogleCostUsd || 0);
        }
      }
      metrics.source = "firestore_live";
    } catch (cgErr) {
      // Fallback if collectionGroup index on billingLedger.createdAt is not created yet: inspect stripeEvents
      const evSnap = await db.collection("stripeEvents").orderBy("createdAt", "desc").limit(80).get().catch(() => null);
      if (evSnap) {
        for (const d of evSnap.docs) {
          const x = d.data() || {};
          const createdMs = x.createdAt?.toMillis?.() || 0;
          if (createdMs < sinceMs) continue;
          const amt = Number(x.amountUsd || x.creditedUsd || 0);
          if (amt > 0 && (x.status === "credited" || x.type === "checkout.session.completed")) {
            metrics.paidTopUpCount24h += 1;
            metrics.grossTopUpUsd24h += amt;
            metrics.estStripeFeesUsd24h += amt * 0.039 + 0.30;
            if (x.uid) payers.add(x.uid);
          }
        }
        metrics.source = "firestore_stripeEvents";
      } else {
        metrics.note = `Billing ledger query fallback: ${cgErr.message}`;
      }
    }

    const usersSnap = await db.collection("users").get().catch(() => null);
    if (usersSnap) {
      for (const u of usersSnap.docs) {
        const d = u.data() || {};
        const cMs = d.createdAt?.toMillis?.() || 0;
        if (cMs >= sinceMs) metrics.newUsers24h += 1;
        if (d.advocateTier === "high_master_50") metrics.masterCreatorsTotal += 1;
      }
    }

    metrics.uniquePayingUsers24h = payers.size;
    metrics.estNetProfitUsd24h = Math.max(
      0,
      metrics.grossTopUpUsd24h - metrics.estStripeFeesUsd24h - metrics.rawAiSpendUsd24h
    );
  } catch (err) {
    metrics.note = `Live Firestore telemetry skipped locally (${err?.message || err})`;
  }

  return metrics;
}

// 3. Live Market & Ecosystem Intelligence Radar ($0.00 Google News RSS — zero AI/API spend)
const NEWS_RADARS = [
  {
    topic: "Google Classroom & Google for Education API",
    query: '"Google Classroom" OR "Google for Education" API OR update OR partner'
  },
  {
    topic: "Libya & MENA English Education & Entrepreneurship",
    query: 'Libya OR MENA ("English" OR scholarship OR entrepreneur OR education) when:7d'
  },
  {
    topic: "LATAM & Southeast Asia ELT / EdTech Expansion",
    query: '(Mexico OR Thailand OR Malaysia) ("English learning" OR EdTech OR CEFR OR IELTS) when:7d'
  },
  {
    topic: "AI Language Learning & Competitor Watch",
    query: '("AI language learning" OR "ESL" OR Duolingo) education when:7d'
  }
];

function decodeXmlEntities(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

async function fetchMarketRadar() {
  const sections = [];
  for (const r of NEWS_RADARS) {
    try {
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(r.query)}&hl=en-GB&gl=GB&ceid=GB:en`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      const res = await fetch(rssUrl, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) {
        sections.push({ topic: r.topic, items: [] });
        continue;
      }
      const xml = await res.text();
      const items = [];
      const itemRe = /<item>([\s\S]*?)<\/item>/gi;
      let m;
      while ((m = itemRe.exec(xml)) !== null && items.length < 3) {
        const block = m[1];
        const title = decodeXmlEntities((block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || "");
        const link = decodeXmlEntities((block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || "");
        const pubDate = decodeXmlEntities((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || "");
        if (title && link) items.push({ title, link, pubDate: pubDate.slice(0, 16) });
      }
      sections.push({ topic: r.topic, items });
    } catch (_) {
      sections.push({ topic: r.topic, items: [] });
    }
  }
  return sections;
}

const now = new Date();
const dateStr = now.toISOString().slice(0, 10);
const prettyDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "Asia/Bangkok" }).format(now);

const [probes, commercial, newsRadar] = await Promise.all([
  runHealthProbes(),
  collectCommercialMetrics(),
  fetchMarketRadar()
]);
const config = fs.existsSync(CONFIG_PATH) ? JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) : {};
const catalog = fs.existsSync(CATALOG_PATH) ? JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8")) : { totalLessons: 0, stories: [] };

const failedProbes = probes.filter((p) => !p.ok);
const statusLabel = failedProbes.length === 0 ? "ALL SYSTEMS OPERATIONAL" : `${failedProbes.length} INCIDENT(S) DETECTED`;
const statusColor = failedProbes.length === 0 ? "#10b981" : "#f43f5e";

const newestStories = (catalog.stories || []).slice(-Math.max(2, Number(config.storiesPerDay || 2)));

const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>AI Learning Daily Founder Log — ${esc(dateStr)}</title></head>
<body style="margin:0;padding:24px;background:#060914;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:680px;margin:0 auto;background:#0b1224;border:1px solid rgba(148,163,184,0.24);border-radius:20px;overflow:hidden;">
    <div style="display:flex;height:5px;">
      <div style="flex:1;background:#38bdf8;"></div>
      <div style="flex:1;background:#2dd4bf;"></div>
      <div style="flex:1;background:#fb923c;"></div>
      <div style="flex:1;background:#facc15;"></div>
    </div>
    <div style="padding:26px 28px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#38bdf8;">AI Learning Education Ltd · Founder Daily Operations Log</div>
      <h1 style="margin:6px 0 4px;font-size:22px;font-weight:600;color:#ffffff;">Daily Executive Briefing — ${esc(prettyDate)}</h1>
      <div style="display:inline-block;margin-top:6px;padding:4px 12px;border-radius:999px;background:${failedProbes.length ? "rgba(244,63,94,0.2)" : "rgba(16,185,129,0.2)"};border:1px solid ${statusColor};color:${statusColor};font-size:11px;font-weight:800;letter-spacing:0.08em;">
        ${esc(statusLabel)}
      </div>

      <!-- 1. Commercial Revenue & Net Profit (Last 24h) -->
      <h2 style="margin:24px 0 10px;font-size:14px;text-transform:uppercase;letter-spacing:0.1em;color:#facc15;">1. Paid Top-Ups, Revenue &amp; Estimated Net Profit (Last 24h)</h2>
      <table style="width:100%;border-collapse:collapse;font-size:13px;background:#0f172a;border-radius:12px;overflow:hidden;">
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.14);color:#94a3b8;">New Settled Top-Ups</td>
          <td style="padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.14);text-align:right;font-weight:700;color:#ffffff;">${commercial.paidTopUpCount24h} (${commercial.uniquePayingUsers24h} unique customer${commercial.uniquePayingUsers24h === 1 ? "" : "s"})</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.14);color:#94a3b8;">Total Top-Up Value (Gross USD)</td>
          <td style="padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.14);text-align:right;font-weight:700;color:#38bdf8;">$${commercial.grossTopUpUsd24h.toFixed(2)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.14);color:#94a3b8;">Est. Stripe Fees + Reconciled Raw AI Spend</td>
          <td style="padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.14);text-align:right;color:#fb923c;">-$${(commercial.estStripeFeesUsd24h + commercial.rawAiSpendUsd24h).toFixed(2)} (Stripe $${commercial.estStripeFeesUsd24h.toFixed(2)} · AI $${commercial.rawAiSpendUsd24h.toFixed(4)})</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.14);color:#a7f3d0;font-weight:700;">Estimated Net Profit (24h)</td>
          <td style="padding:10px 14px;border-bottom:1px solid rgba(148,163,184,0.14);text-align:right;font-weight:800;font-size:15px;color:#34d399;">$${commercial.estNetProfitUsd24h.toFixed(2)} USD</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;color:#94a3b8;">New Sign-Ups (24h) · Master Content Creators (50%)</td>
          <td style="padding:10px 14px;text-align:right;color:#e2e8f0;">${commercial.newUsers24h} new users · ${commercial.masterCreatorsTotal} Master Creators</td>
        </tr>
      </table>
      ${commercial.note ? `<div style="margin-top:6px;font-size:11px;color:#fbbf24;">Note: ${esc(commercial.note)}</div>` : ""}

      <!-- 2. Automated Free Library Production -->
      <h2 style="margin:24px 0 10px;font-size:14px;text-transform:uppercase;letter-spacing:0.1em;color:#2dd4bf;">2. Daily Auto-Lesson Production Log</h2>
      <div style="padding:12px 14px;background:#0f172a;border-radius:12px;font-size:13px;line-height:1.6;">
        <div><strong>Active Cadence:</strong> ${Number(config.storiesPerDay || 2)} root stories/day × ${(config.cefrLevels || []).length || 7} CEFR levels = <strong>${Number(config.lessonsPerDay || 14)} lessons/day</strong> (cap: $${Number(config.maxDailyRawBudgetUsd || 0.30).toFixed(2)}/day)</div>
        <div><strong>Library Catalog Total:</strong> <strong>${Number(catalog.totalLessons || 0)}</strong> Wave lessons (+ 7 Core Starter = <strong>${Number(catalog.totalLessons || 0) + 7}</strong> total free lessons)</div>
        <div><strong>Last Auto-Run:</strong> ${esc(config.lastRunAt || "Pending first scheduled run")}</div>
        <div style="margin-top:8px;color:#94a3b8;font-size:12px;">Latest Global Root Stories:</div>
        <ul style="margin:4px 0 0 18px;padding:0;color:#e2e8f0;font-size:12.5px;">
          ${newestStories.map((s) => `<li><strong>[${esc(s.countryTag || s.region)}]</strong> ${esc(s.headline)}</li>`).join("")}
        </ul>
      </div>

      <!-- 3. System Health, Outages & Incidents -->
      <h2 style="margin:24px 0 10px;font-size:14px;text-transform:uppercase;letter-spacing:0.1em;color:#38bdf8;">3. Live System Health &amp; Outage Check</h2>
      <table style="width:100%;border-collapse:collapse;font-size:12.5px;background:#0f172a;border-radius:12px;overflow:hidden;">
        ${probes.map((p) => `
          <tr>
            <td style="padding:8px 14px;border-bottom:1px solid rgba(148,163,184,0.12);color:#e2e8f0;">${esc(p.label)}</td>
            <td style="padding:8px 14px;border-bottom:1px solid rgba(148,163,184,0.12);text-align:right;font-weight:700;color:${p.ok ? "#34d399" : "#fb7185"};">
              ${p.ok ? `✓ HTTP ${p.status} (${p.ms}ms)` : `✖ FAIL (${esc(p.error || `HTTP ${p.status}`)})`}
            </td>
          </tr>
        `).join("")}
      </table>

      <!-- 4. Daily Market & Ecosystem Intelligence Radar -->
      <h2 style="margin:24px 0 10px;font-size:14px;text-transform:uppercase;letter-spacing:0.1em;color:#fb923c;">4. Market &amp; Ecosystem Intelligence Radar (Google Classroom · Libya/MENA · LATAM/SE Asia · AI EdTech)</h2>
      <div style="padding:12px 14px;background:#0f172a;border-radius:12px;font-size:12.5px;line-height:1.55;">
        ${newsRadar.map((sec) => `
          <div style="margin-bottom:12px;">
            <div style="font-weight:700;color:#fde68a;margin-bottom:4px;">${esc(sec.topic)}</div>
            ${sec.items.length
              ? `<ul style="margin:0 0 0 16px;padding:0;">${sec.items.map((it) => `<li style="margin-bottom:3px;"><a href="${esc(it.link)}" style="color:#7dd3fc;text-decoration:none;">${esc(it.title)}</a> <span style="color:#64748b;font-size:11px;">(${esc(it.pubDate)})</span></li>`).join("")}</ul>`
              : `<div style="color:#64748b;font-size:11.5px;">No major new headlines detected in this cycle.</div>`
            }
          </div>
        `).join("")}
      </div>

      <hr style="border:none;border-top:1px solid rgba(148,163,184,0.16);margin:24px 0 14px;" />
      <div style="font-size:11.5px;color:#64748b;">
        Archived locally at <code>.local-secrets/daily-logs/${esc(dateStr)}_founder_report.html</code> · AI Learning Education Ltd · <a href="https://ailearningeducation.com/library" style="color:#38bdf8;text-decoration:none;">Live Library</a> · <a href="https://ai-learning-staging-edu.web.app/library" style="color:#fb923c;text-decoration:none;">Staging Library</a>
      </div>
    </div>
  </div>
</body>
</html>`;

fs.mkdirSync(LOG_DIR, { recursive: true });
const archivePath = path.join(LOG_DIR, `${dateStr}_founder_report.html`);
fs.writeFileSync(archivePath, html, "utf8");

const subject = `[AI Learning Daily Log · ${dateStr}] ${failedProbes.length === 0 ? "OK" : `ALERT (${failedProbes.length})`} | Top-Ups: ${commercial.paidTopUpCount24h} ($${commercial.grossTopUpUsd24h.toFixed(2)}) | Est. Net Profit: $${commercial.estNetProfitUsd24h.toFixed(2)}`;

console.log(`=== AI Learning Daily Founder Report ===`);
console.log(`Subject : ${subject}`);
console.log(`Probes  : ${probes.length - failedProbes.length}/${probes.length} OK`);
console.log(`Revenue : ${commercial.paidTopUpCount24h} top-ups, $${commercial.grossTopUpUsd24h.toFixed(2)} gross, ~$${commercial.estNetProfitUsd24h.toFixed(2)} est. net profit (source: ${commercial.source})`);
console.log(`Radar   : ${newsRadar.reduce((n, s) => n + s.items.length, 0)} market intelligence headlines collected across ${newsRadar.length} beats`);
console.log(`Archive : ${archivePath}`);

if (DRY_RUN) {
  console.log("DRY-RUN OK: Email delivery skipped.");
  process.exit(0);
}

const apiKey = readEnvVar("RESEND_API_KEY");
if (!apiKey) {
  console.warn("RESEND_API_KEY not configured — report archived locally only.");
  process.exit(0);
}

const fromAddr = readEnvVar("EMAIL_FROM") || "AI Learning Ops <billing@ailearningeducation.com>";
const resp = await fetch("https://api.resend.com/emails", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    from: fromAddr,
    to: [FOUNDER_EMAIL],
    subject,
    html
  })
});

if (!resp.ok) {
  const errText = await resp.text();
  console.error(`Resend email failed (HTTP ${resp.status}): ${errText}`);
  process.exit(1);
}
const sentJson = await resp.json();
console.log(`✅ Daily Founder Briefing emailed to ${FOUNDER_EMAIL} (Resend ID: ${sentJson.id})`);
