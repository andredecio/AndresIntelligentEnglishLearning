// tests/lib/render_release_dashboard.mjs
// Generates a sleek, self-contained AI Learning twilight HTML Release Command Hub
// (zero frosted glass, works both as an offline static dashboard.html AND as the live interactive Hub UI).

import fs from "node:fs";
import path from "node:path";

function escHtml(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

export function loadReleaseHistory(reportDir, limit = 12) {
  if (!fs.existsSync(reportDir)) return [];
  const files = fs
    .readdirSync(reportDir)
    .filter((f) => /^release_scorecard_tier\d+_.*\.json$/i.test(f))
    .sort()
    .reverse()
    .slice(0, limit);

  const runs = [];
  for (const f of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(reportDir, f), "utf8"));
      runs.push({ file: f, ...data });
    } catch (_) {}
  }
  return runs;
}

export function loadQaRosterSafe(rootDir) {
  const p = path.join(rootDir, ".local-secrets", "qa-accounts.json");
  if (!fs.existsSync(p)) return { ready: false, accounts: [], classroomGoogleAccounts: {} };
  try {
    const raw = JSON.parse(fs.readFileSync(p, "utf8"));
    const accounts = Object.entries(raw.accounts || {}).map(([key, a]) => ({
      key,
      email: a.email,
      displayName: a.displayName,
      role: a.role,
      uid: a.uid
    })); // Strictly omits passwords!
    return {
      ready: accounts.length >= 6,
      updatedAt: raw.updatedAt || null,
      accounts,
      classroomGoogleAccounts: raw.classroomGoogleAccounts || {}
    };
  } catch (_) {
    return { ready: false, accounts: [], classroomGoogleAccounts: {} };
  }
}

export function renderReleaseDashboardHtml({
  runs = [],
  qaRoster = { ready: false, accounts: [], classroomGoogleAccounts: {} },
  interactive = false,
  unifiedHub = false,
  pmeAvailable = false,
  marketingAvailable = false,
  previewUrl = "https://ai-learning-staging-edu.web.app"
} = {}) {
  const latest = runs[0] || null;
  const isGo = latest ? latest.failedCount === 0 : null;
  const verdictLabel = !latest ? "NO RUNS YET" : isGo ? "GO — SHIP READY" : "NO-GO — BLOCKED";
  const verdictColor = !latest ? "#38bdf8" : isGo ? "#2dd4bf" : "#f87171";

  const initialStateJson = JSON.stringify({
    interactive,
    unifiedHub,
    pmeAvailable,
    marketingAvailable,
    previewUrl,
    latest,
    runs: runs.map((r) => ({
      file: r.file,
      generatedAt: r.generatedAt,
      tier: r.tier,
      verdict: r.verdict,
      passedCount: r.passedCount,
      failedCount: r.failedCount,
      totalCount: r.totalCount,
      previewUrl: r.previewUrl,
      pmeIncidentBundle: r.pmeIncidentBundle || null,
      results: r.results || []
    })),
    qaRoster
  }).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AI Learning — Central Command Hub</title>
  <style>
    :root {
      --bg: #060b19;
      --surface: #0c142a;
      --surface-2: #121d3b;
      --border: rgba(148, 163, 184, 0.22);
      --text: #f8fafc;
      --muted: #94a3b8;
      --blue: #38bdf8;
      --turq: #2dd4bf;
      --orange: #fb923c;
      --yellow: #facc15;
      --red: #f87171;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; min-height: 100dvh;
      background: radial-gradient(75% 55% at 15% 0%, #102047 0%, var(--bg) 60%);
      color: var(--text);
      font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, -apple-system, sans-serif;
      line-height: 1.45;
      overflow-x: hidden;
    }
    a { color: var(--blue); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .shell { max-width: 1400px; margin: 0 auto; padding: 18px; display: flex; flex-direction: column; gap: 16px; }
    .topbar {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
      padding: 16px 20px; border-radius: 18px; background: var(--surface); border: 1px solid var(--border);
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .orb {
      width: 40px; height: 40px; border-radius: 12px;
      background: linear-gradient(135deg, var(--blue), var(--turq));
      display: grid; place-items: center; color: #04101f; font-weight: 900; font-size: 15px; flex-shrink: 0;
    }
    h1 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: 0.01em; }
    .sub { margin: 0; font-size: 12px; color: var(--muted); }
    .verdict-pill {
      display: inline-flex; align-items: center; gap: 8px;
      padding: 8px 16px; border-radius: 999px; font-weight: 800; font-size: 13px; letter-spacing: 0.03em;
      background: rgba(15, 23, 42, 0.85); border: 1.5px solid ${verdictColor}; color: ${verdictColor};
    }
    .dot { width: 10px; height: 10px; border-radius: 999px; background: currentColor; }
    .action-bar {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
      padding: 14px 18px; border-radius: 16px; background: var(--surface); border: 1px solid var(--border);
    }
    .btn-group { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .btn {
      border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
      padding: 9px 15px; border-radius: 999px; font-size: 13px; font-weight: 600;
      cursor: pointer; transition: transform 0.16s ease, border-color 0.16s ease, background 0.16s ease;
      display: inline-flex; align-items: center; gap: 6px;
    }
    .btn:hover:not(:disabled) { transform: translateY(-1px); border-color: var(--blue); background: #192850; }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-blue { background: rgba(56, 189, 248, 0.16); border-color: rgba(56, 189, 248, 0.55); color: #e0f2fe; }
    .btn-turq { background: rgba(45, 212, 191, 0.18); border-color: rgba(45, 212, 191, 0.60); color: #ccfbf1; }
    .btn-orange { background: rgba(251, 146, 60, 0.18); border-color: rgba(251, 146, 60, 0.60); color: #ffedd5; }
    .btn-yellow { background: rgba(250, 204, 21, 0.16); border-color: rgba(250, 204, 21, 0.55); color: #fef9c3; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
    .kpi-card {
      padding: 14px 16px; border-radius: 16px; background: var(--surface); border: 1px solid var(--border);
      display: flex; flex-direction: column; gap: 4px;
    }
    .kpi-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); font-weight: 700; }
    .kpi-val { font-size: 24px; font-weight: 800; }
    .kpi-sub { font-size: 12px; color: var(--muted); }
    .main-grid { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(300px, 1fr); gap: 16px; align-items: start; }
    @media (max-width: 980px) { .main-grid { grid-template-columns: 1fr; } }
    .panel {
      padding: 16px 18px; border-radius: 18px; background: var(--surface); border: 1px solid var(--border);
      display: flex; flex-direction: column; gap: 12px;
    }
    .panel-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .panel-title { margin: 0; font-size: 15px; font-weight: 700; }
    .chip {
      padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700;
      border: 1px solid var(--border); background: var(--surface-2); color: #cbd5e1;
    }
    .chip-pass { border-color: rgba(45, 212, 191, 0.55); background: rgba(45, 212, 191, 0.14); color: #5eead4; }
    .chip-fail { border-color: rgba(248, 113, 113, 0.65); background: rgba(248, 113, 113, 0.16); color: #fca5a5; }
    .chip-run { border-color: rgba(250, 204, 21, 0.65); background: rgba(250, 204, 21, 0.14); color: #fde047; }
    .check-list { display: flex; flex-direction: column; gap: 9px; }
    .check-card {
      padding: 12px 14px; border-radius: 14px; background: var(--surface-2); border: 1px solid var(--border);
      display: flex; flex-direction: column; gap: 6px;
    }
    .check-card.pass { border-left: 3px solid var(--turq); }
    .check-card.fail { border-left: 3px solid var(--red); }
    .check-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .check-name { font-size: 13.5px; font-weight: 600; }
    .check-meta { font-size: 12px; color: var(--muted); display: flex; gap: 10px; flex-wrap: wrap; }
    .log-box {
      margin: 0; padding: 12px; border-radius: 12px; background: #040813; border: 1px solid rgba(148,163,184,0.18);
      color: #cbd5e1; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px; max-height: 280px; overflow: auto; white-space: pre-wrap; word-break: break-word;
    }
    .side-stack { display: flex; flex-direction: column; gap: 16px; }
    .row-item {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 9px 11px; border-radius: 12px; background: var(--surface-2); border: 1px solid var(--border);
      font-size: 12.5px;
    }
    .row-item.clickable { cursor: pointer; }
    .row-item.clickable:hover { border-color: var(--blue); }
    .links-row { display: flex; flex-wrap: wrap; gap: 8px; }
    .link-pill {
      padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600;
      background: var(--surface-2); border: 1px solid var(--border); color: #bae6fd;
    }
    .link-pill:hover { border-color: var(--blue); text-decoration: none; color: #fff; }
    details summary { cursor: pointer; font-size: 12px; color: var(--blue); font-weight: 600; }
    .hidden { display: none !important; }
    .abbr-tip, abbr[title] {
      text-decoration: none;
      border-bottom: 1px dotted rgba(125, 211, 252, 0.58);
      cursor: help;
    }

    /* Living Help Avatar (Clara / Oliver) — Single <video> decoder, zero frosted glass, 0% idle drain when closed */
    .hub-guide-panel {
      position: fixed; right: 20px; bottom: 20px; z-index: 900;
      width: min(370px, calc(100vw - 24px));
      border-radius: 22px; background: #0a1226;
      border: 1.5px solid rgba(56, 189, 248, 0.55);
      box-shadow: 0 22px 54px rgba(0, 0, 0, 0.72), 0 0 28px rgba(56, 189, 248, 0.16);
      overflow: hidden; display: flex; flex-direction: column;
    }
    .hub-guide-head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 10px 14px; background: #101b38; border-bottom: 1px solid var(--border);
      cursor: grab; user-select: none;
    }
    .hub-guide-head:active { cursor: grabbing; }
    .hub-guide-stage {
      position: relative; width: 100%; aspect-ratio: 16 / 9; background: #050914; overflow: hidden;
    }
    .hub-guide-stage img, .hub-guide-stage video {
      position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 20%;
    }
    .hub-guide-stage video { opacity: 0; transition: opacity 0.22s ease; }
    .hub-guide-badge {
      position: absolute; left: 10px; bottom: 10px; z-index: 4;
      padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700;
      background: rgba(6, 11, 25, 0.88); border: 1px solid rgba(45, 212, 191, 0.55); color: #ccfbf1;
    }
    .hub-guide-body { padding: 13px 15px 14px; display: flex; flex-direction: column; gap: 10px; }
    .hub-guide-step-tag { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--turq); }
    .hub-guide-title { margin: 0; font-size: 15px; font-weight: 700; color: #fff; }
    .hub-guide-text { margin: 0; font-size: 13px; color: #dbeafe; line-height: 1.5; }
    .hub-guide-faq { display: flex; flex-wrap: wrap; gap: 6px; }
    .hub-guide-faq button {
      padding: 5px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 600;
      background: var(--surface-2); border: 1px solid rgba(56, 189, 248, 0.35); color: #bae6fd; cursor: pointer;
    }
    .hub-guide-faq button:hover { border-color: var(--blue); color: #fff; }
    .hub-guide-ask {
      display: flex; align-items: center; gap: 6px; padding-top: 4px;
    }
    .hub-guide-ask input {
      flex: 1; min-width: 0; padding: 7px 11px; border-radius: 999px;
      background: #050a18; border: 1px solid rgba(148, 163, 184, 0.3); color: #f8fafc;
      font-size: 12px; outline: none;
    }
    .hub-guide-ask input:focus { border-color: var(--blue); }
    .hub-guide-mic-live {
      background: rgba(239, 68, 68, 0.28) !important;
      border-color: #f87171 !important;
      color: #fecaca !important;
    }
    .hub-guide-nav { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 4px; border-top: 1px solid var(--border); }
    .icon-btn {
      width: 30px; height: 30px; border-radius: 999px; border: 1px solid var(--border);
      background: var(--surface-2); color: var(--text); display: grid; place-items: center;
      cursor: pointer; font-size: 13px; transition: transform 0.28s ease, border-color 0.16s ease;
    }
    .icon-btn:hover { border-color: var(--blue); }
    .yinyang-rot { transition: transform 0.45s cubic-bezier(0.22, 1, 0.36, 1); }
    .hub-spotlight-active {
      outline: 2.5px solid #facc15 !important;
      outline-offset: 4px;
      box-shadow: 0 0 28px rgba(250, 204, 21, 0.38) !important;
      position: relative; z-index: 20;
    }
    .hub-pointer-arrow {
      position: fixed; z-index: 950; pointer-events: none;
      width: 34px; height: 34px; display: grid; place-items: center;
      border-radius: 999px; background: #ef4444; color: #fff; font-size: 18px; font-weight: 900;
      box-shadow: 0 0 22px rgba(239, 68, 68, 0.72);
      transition: left 0.3s ease, top 0.3s ease, opacity 0.2s ease;
    }

    /* Unified Single-Bookmark Top Switcher (AI Learning · Problem Management · Marketing) */
    .hub-switcher {
      display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
      padding: 8px 12px; border-radius: 16px; background: var(--surface); border: 1px solid var(--border);
    }
    .hub-tab-btn {
      padding: 9px 16px; border-radius: 999px; border: 1px solid var(--border);
      background: var(--surface-2); color: #cbd5e1; font-size: 13px; font-weight: 700;
      cursor: pointer; transition: all 0.18s ease; display: inline-flex; align-items: center; gap: 7px;
    }
    .hub-tab-btn:hover { border-color: var(--blue); color: #fff; transform: translateY(-1px); }
    .hub-tab-btn.active-testing { background: rgba(56, 189, 248, 0.22); border-color: var(--blue); color: #fff; box-shadow: 0 0 18px rgba(56, 189, 248, 0.25); }
    .hub-tab-btn.active-pme { background: rgba(45, 212, 191, 0.22); border-color: var(--turq); color: #fff; box-shadow: 0 0 18px rgba(45, 212, 191, 0.25); }
    .hub-tab-btn.active-marketing { background: rgba(251, 146, 60, 0.22); border-color: var(--orange); color: #fff; box-shadow: 0 0 18px rgba(251, 146, 60, 0.25); }
    .hub-tab-btn.active-vault { background: rgba(250, 204, 21, 0.22); border-color: var(--yellow); color: #fff; box-shadow: 0 0 18px rgba(250, 204, 21, 0.25); }
    .embedded-pane {
      width: 100%; height: calc(100dvh - 175px); min-height: 640px;
      border: 1px solid var(--border); border-radius: 18px; background: #060b19;
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <div class="orb">AI</div>
        <div>
          <h1>AI Learning — Central Command Hub</h1>
          <p class="sub" id="hubSubtitle">${unifiedHub ? "One bookmark for AI Learning · Release Testing · Problem Management · Marketing" : interactive ? "Live Interactive Hub (1-click test runner & real-time monitor)" : "Offline Snapshot Dashboard — double-click Open-Release-Hub.bat to run tests live"}</p>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        ${interactive ? `<a id="openHubManualLink" href="/command-guide" target="_blank" rel="noopener" class="btn" title="Open the full Executive User Guide & Mnemonics Glossary in a new tab" aria-label="Open Executive User Guide"><span>📖</span><span>User Guide</span></a>` : ""}
        <button id="openHubGuideBtn" type="button" class="btn btn-blue" title="Open Clara / Oliver Living Avatar for a narrated 4-stage interactive walkthrough" aria-label="Open Living Help Guide">
          <span>✦</span><span>Help Guide</span>
        </button>
        <div id="verdictPill" class="verdict-pill" title="Overall automated release status: GO means all checks passed with zero blocking regressions; NO-GO means a gate caught an issue before users saw it.">
          <span class="dot"></span>
          <span id="verdictText">${escHtml(verdictLabel)}</span>
        </div>
      </div>
    </header>

    ${unifiedHub ? `
      <nav id="hubSwitcherBar" class="hub-switcher" aria-label="Central Hub Systems">
        <button id="tabTestingBtn" type="button" class="hub-tab-btn active-testing" data-hub-view="testing" title="Pre-flight automated testing for AI Learning: billing profit margins, Classroom sync, CEFR Intake Grouping, YouTube sync, and 3-viewport mobile visuals">✦ AI Learning &amp; Release Testing</button>
        ${pmeAvailable ? `<button id="tabPmeBtn" type="button" class="hub-tab-btn" data-hub-view="pme" title="Problem Management Engine (PME) — Single Point of Reference (SPOR) for live incident DamageScores, Circuit Breakers, Cost Watchdog, Backup SLA, and 1-Click Rollbacks">🛡️ Problem Management (<abbr title="Problem Management Engine — your isolated uptime & incident-response hub">PME</abbr>)</button>` : ""}
        ${marketingAvailable ? `<button id="tabMktBtn" type="button" class="hub-tab-btn" data-hub-view="marketing" title="Marketing Engine — 100% human-gated multilingual Creative Queue, Twin Lead Funnels, UTM/Referral Attribution, and 30-Creator Affiliate CRM">📣 Marketing Engine</button>` : ""}
        <button id="tabVaultBtn" type="button" class="hub-tab-btn" data-hub-view="vault" style="border-color:rgba(250,204,21,0.45);" title="Founder Vault — your permanent private dashboard for all 6 Promo Videos, Creative Playbook, 3/6-Month Runway Model, Investor Report, CEFR Matrix, and your Human Pre-Prod MOT Checklist">🗂️ Founder Vault</button>
        <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;">
          <a id="hubSignInStagingLink" class="link-pill" style="border-color:rgba(251,146,60,0.65);color:#fed7aa;" href="https://ai-learning-staging-edu.web.app/index.html" target="_blank" rel="noopener" title="Open the completely isolated Staging website & Test Database (ai-learning-staging-edu) — zero risk to live paying users">AI Learning Staging (Test DB) ↗</a>
          <a id="hubSignInLiveLink" class="link-pill" style="border-color:rgba(45,212,191,0.55);color:#ccfbf1;" href="https://ailearningeducation.com/index.html" target="_blank" rel="noopener" title="Open the live production customer-facing website (ailearningeducation.com)">AI Learning Sign-In (Live) ↗</a>
        </div>
      </nav>
    ` : ""}

    <div id="hubTestingView" style="display:flex;flex-direction:column;gap:16px;">
    <section class="action-bar">
      <div class="btn-group">
        ${interactive ? `
          <button id="btnTier0" type="button" class="btn btn-blue" title="Tier 0 Quick Check (~60s, $0.00 AI cost): runs 10 fast local gates covering syntax, secrets, zero frosted glass, billing profit math, Classroom sync, CEFR Intake Grouping, YouTube clips, Living Docs parity, and PME Preview Gatekeeper">▶ Quick Check (<abbr title="Tier 0: Fast local automated safety gate (~60s, $0 cost)">Tier 0</abbr> · ~60s · $0)</button>
          <button id="btnTier1" type="button" class="btn btn-turq" title="Tier 1 Preview Test Drive (~4m, $0.00 AI cost): runs all Tier 0 gates plus headless Chrome (CDP) across Desktop, Portrait Phone & Landscape Phone, Arabic RTL check, and live preview smoke tests">▶ Preview Test Drive (<abbr title="Tier 1: Tier 0 + live preview browser smoke & 3-viewport CDP visual checks">Tier 1</abbr> · ~4m)</button>
          <button id="btnTier2" type="button" class="btn btn-orange" title="Tier 2 Full Pre-Prod MOT (Ministry of Transport roadworthiness check): runs strict Production PME Gatekeeper and verifies all 6 dedicated QA accounts before going live to paying customers">▶ Full Pre-Prod <abbr title="Ministry of Transport test (UK nickname) — full pre-launch roadworthiness certificate">MOT</abbr> (Tier 2)</button>
          <button id="btnQaSeed" type="button" class="btn btn-yellow" title="Quality Assurance (QA) Roster: creates or syncs 6 dedicated Email+Password test accounts (including a 2-tier referral chain and disposable GDPR account) so real customer accounts stay clean">👤 Sync 6 <abbr title="Quality Assurance — dedicated non-customer test accounts">QA</abbr> Accounts</button>
        ` : `
          <span class="chip">Snapshot Mode</span>
          <span class="sub">Start interactive hub: <code>Open-Release-Hub.bat</code> or <code>node tests/release_hub.mjs</code></span>
        `}
      </div>
      <div class="links-row">
        ${unifiedHub ? "" : `<a class="link-pill" href="${escHtml(previewUrl)}/index.html" target="_blank" rel="noopener">AI Learning Sign-In (Preview) ↗</a><a class="link-pill" href="https://ailearningeducation.com/index.html" target="_blank" rel="noopener">AI Learning Sign-In (Live) ↗</a>`}
        <a class="link-pill" href="${escHtml(previewUrl)}/AdminSystem.html" target="_blank" rel="noopener" title="Open the Teacher Launch Hub on Isolated Staging">Teacher Studio (Staging) ↗</a>
        <a class="link-pill" href="${escHtml(previewUrl)}/level-test" target="_blank" rel="noopener" title="Open the A0–C2 CEFR English Placement Diagnostic on Isolated Staging">Level Check (Staging) ↗</a>
        <a class="link-pill" href="${escHtml(previewUrl)}/session/fzmsp6PgyQSkomeBFsOX?v=3" target="_blank" rel="noopener" title="Open a sample interactive lesson on Isolated Staging">Sample Lesson (Staging) ↗</a>
      </div>
    </section>

    <section id="liveRunnerPanel" class="panel hidden">
      <div class="panel-head">
        <h2 class="panel-title" id="liveRunnerTitle">Running Release Checks…</h2>
        <span id="liveRunnerChip" class="chip chip-run">IN PROGRESS</span>
      </div>
      <pre id="liveLogBox" class="log-box"></pre>
    </section>

    <section id="kpiGrid" class="kpi-grid"></section>

    <section class="main-grid">
      <div id="checksPanel" class="panel">
        <div class="panel-head">
          <h2 class="panel-title" id="checksHeading">Latest Release Checks</h2>
          <span id="checksMeta" class="chip">—</span>
        </div>
        <div id="checkList" class="check-list"></div>
      </div>

      <aside class="side-stack">
        <div id="stagingSyncPanel" class="panel" style="border-color:rgba(251,146,60,0.38);">
          <div class="panel-head">
            <h2 class="panel-title" title="One-way sanitized snapshot from Live Production (read-only) into your isolated Staging Database (ai-learning-staging-edu). Pick only the exact data subsets you want.">Isolated Staging <abbr title="Database — completely separate Firestore instance in project ai-learning-staging-edu">DB</abbr> Sync</h2>
            <span class="chip" style="border-color:rgba(251,146,60,0.5);color:#fed7aa;">Live → Staging</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;font-size:12.5px;">
            <div class="sub">Choose which subsets to copy from Live (read-only) into <code>ai-learning-staging-edu</code>. Customer <abbr title="Personally Identifiable Information — private user emails, wallets, and payment records">PII</abbr> is never copied.</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 10px;">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" class="stg-col" value="pricing" checked /> Pricing &amp; Margins</label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" class="stg-col" value="themes" checked /> Themes &amp; Learning Points</label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" class="stg-col" value="courses" checked /> Courses</label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" class="stg-col" value="lessons" checked /> Lessons</label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" class="stg-col" value="vocabulary" checked /> Vocabulary Sample</label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" class="stg-col" value="phonology" checked /> Syllables &amp; Phonemes</label>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;grid-column:1 / -1;"><input type="checkbox" class="stg-col" value="ownerProfile" checked /> Founder Test Wallet ($100 staging credit)</label>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:2px;">
              <label class="sub" style="display:inline-flex;align-items:center;gap:5px;">Lessons:
                <select id="stgLessonsLimit" style="background:var(--surface-2);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:3px 7px;font-size:12px;">
                  <option value="20">20</option>
                  <option value="50" selected>50</option>
                  <option value="all">All</option>
                </select>
              </label>
              <label class="sub" style="display:inline-flex;align-items:center;gap:5px;">Vocab:
                <select id="stgVocabLimit" style="background:var(--surface-2);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:3px 7px;font-size:12px;">
                  <option value="100">100</option>
                  <option value="250" selected>250</option>
                  <option value="1000">1,000</option>
                  <option value="all">All (16k+)</option>
                </select>
              </label>
              <label class="sub" style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;" title="Wipe selected collections on Staging before copying fresh records from Live"><input id="stgResetFirst" type="checkbox" /> Reset first</label>
            </div>
            ${interactive ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
              <button id="btnSyncStaging" type="button" class="btn btn-orange" style="padding:7px 14px;font-size:12.5px;">⟳ Sync Selected to Staging DB</button>
              <a class="btn" style="padding:7px 12px;font-size:12.5px;" href="https://ai-learning-staging-edu.web.app/index.html" target="_blank" rel="noopener">Open Staging App ↗</a>
            </div>` : ""}
          </div>
        </div>

        <div id="pmePanel" class="panel">
          <div class="panel-head">
            <h2 class="panel-title" title="Problem Management Engine — monitors uptime, prioritizes incidents by DamageScore, and blocks unsafe releases">Problem Management Engine (<abbr title="Problem Management Engine — isolated reliability & incident hub">PME</abbr>)</h2>
            <span id="pmeStatusChip" class="chip chip-pass" title="Whether any blocking release incidents are currently open in PME">Connected</span>
          </div>
          <div id="pmeBox" class="check-list"></div>
        </div>

        <div id="qaRosterPanel" class="panel">
          <div class="panel-head">
            <h2 class="panel-title" title="Quality Assurance test accounts (6 Email+Password accounts + 3 real Google Classroom accounts) used to test referrals, billing, and GDPR safely">Dedicated Multi-User <abbr title="Quality Assurance — dedicated non-customer test accounts">QA</abbr> Roster</h2>
            <span id="qaCountChip" class="chip">—</span>
          </div>
          <div id="qaRosterBox" class="check-list"></div>
        </div>

        <div id="historyPanel" class="panel">
          <div class="panel-head">
            <h2 class="panel-title" title="Click any past Tier 0, Tier 1, or Tier 2 scorecard to compare release checks over time">Past Release Runs</h2>
            <span id="historyCountChip" class="chip">0 runs</span>
          </div>
          <div id="historyList" class="check-list"></div>
        </div>
      </aside>
    </section>
    </div>

    ${unifiedHub ? `
      <section id="hubPmeView" class="hidden">
        <iframe id="pmeFrame" class="embedded-pane" title="Problem Management Engine Console"></iframe>
      </section>
      <section id="hubMarketingView" class="hidden">
        <iframe id="marketingFrame" class="embedded-pane" title="Marketing Engine Console"></iframe>
      </section>
      <section id="hubVaultView" class="hidden">
        <iframe id="vaultFrame" class="embedded-pane" title="Founder Vault — Promo Videos, Playbook, Runway Model & Human Pre-Prod MOT"></iframe>
      </section>
    ` : ""}
  </div>

  <!-- Animated Spotlight Pointer Arrow -->
  <div id="hubPointerArrow" class="hub-pointer-arrow hidden" aria-hidden="true">↓</div>

  <!-- Living Help Avatar (Clara / Oliver) — Single Video Decoder, Zero Cost ($0.00) -->
  <aside id="hubGuidePanel" class="hub-guide-panel hidden" role="dialog" aria-label="Release Hub Help Guide">
    <div id="hubGuideDragHead" class="hub-guide-head">
      <div style="display:flex;align-items:center;gap:8px;">
        <span style="font-size:12px;font-weight:800;color:#7dd3fc;">✦ Living Guide</span>
        <span id="hubGuideHostName" class="chip">Clara</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <button id="hubGuideHostToggle" type="button" class="icon-btn" title="Switch host (Clara / Oliver)" aria-label="Switch host between Clara and Oliver">
          <svg id="hubYinYangSvg" class="yinyang-rot" width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="10" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.2"/>
            <path d="M12 2 A10 10 0 0 1 12 22 A5 5 0 0 1 12 12 A5 5 0 0 0 12 2 Z" fill="#0f172a"/>
            <circle cx="12" cy="7" r="1.6" fill="#0f172a"/>
            <circle cx="12" cy="17" r="1.6" fill="#f8fafc"/>
          </svg>
        </button>
        <button id="hubGuideVoiceToggle" type="button" class="icon-btn" title="Mute or unmute British voice" aria-label="Toggle voice narration">🔊</button>
        <button id="hubGuideCloseBtn" type="button" class="icon-btn" title="Close guide" aria-label="Close Help Guide">✕</button>
      </div>
    </div>
    <div class="hub-guide-stage">
      <img id="hubGuidePoster" src="${interactive ? "/assets/studio/guide/female_poster.webp" : "../../public/assets/studio/guide/female_poster.webp"}" alt="Clara Guide Avatar" />
      <video id="hubGuideVid" muted playsinline preload="none"></video>
      <div id="hubGuideStatusBadge" class="hub-guide-badge">Ready to guide you</div>
    </div>
    <div class="hub-guide-body">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <div id="hubGuideStepTag" class="hub-guide-step-tag">Stage 1 · Step 1 of 14</div>
        ${interactive ? `<a id="hubGuideManualAnchor" href="/command-guide#central-hub" target="_blank" rel="noopener" style="font-size:11.5px;font-weight:700;color:#7dd3fc;">📖 Open User Guide ↗</a>` : ""}
      </div>
      <div id="hubGuideChapters" class="hub-guide-faq" style="padding-bottom:2px;">
        <button type="button" data-chapter-idx="0">1. Hub</button>
        <button type="button" data-chapter-idx="2">2. Testing</button>
        <button type="button" data-chapter-idx="6">3. PME</button>
        <button type="button" data-chapter-idx="10">4. Marketing</button>
      </div>
      <h3 id="hubGuideTitle" class="hub-guide-title">Welcome to Your Central Command Hub</h3>
      <p id="hubGuideText" class="hub-guide-text"></p>
      <div class="hub-guide-faq">
        <button type="button" data-faq="spor">SPOR / PME / MTTR?</button>
        <button type="button" data-faq="sev">P0–P3 &amp; Breakers?</button>
        <button type="button" data-faq="mkt">UTM / HMC / PLG?</button>
        <button type="button" data-faq="routine">Weekly Routine</button>
      </div>
      ${interactive ? `
        <form id="hubGuideAskForm" class="hub-guide-ask">
          <input id="hubGuideAskInput" type="text" maxlength="320" placeholder="Ask Clara or Oliver about any screen or button…" aria-label="Ask the Living Guide" />
          <button id="hubGuideMicBtn" type="button" class="icon-btn" title="Speak your question into the microphone" aria-label="Speak question">🎤</button>
          <button id="hubGuideAskSendBtn" type="submit" class="btn btn-blue" style="padding:6px 11px;font-size:12px;">Ask</button>
        </form>
      ` : ""}
      <div class="hub-guide-nav">
        <button id="hubGuidePrevBtn" type="button" class="btn" style="padding:6px 12px;font-size:12px;">← Prev</button>
        <button id="hubGuideReplayBtn" type="button" class="btn btn-blue" style="padding:6px 12px;font-size:12px;">🔊 Speak Again</button>
        <button id="hubGuideNextBtn" type="button" class="btn btn-turq" style="padding:6px 12px;font-size:12px;">Next →</button>
      </div>
    </div>
  </aside>

  <script>
    const STATE = ${initialStateJson};
    let selectedRunIdx = 0;

    function esc(s) {
      return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
    function fmtTime(iso) {
      if (!iso) return "—";
      try { return new Date(iso).toLocaleString(); } catch { return iso; }
    }

    function renderAll() {
      const runs = STATE.runs || [];
      const cur = runs[selectedRunIdx] || runs[0] || null;
      const verdictPill = document.getElementById("verdictPill");
      const verdictText = document.getElementById("verdictText");

      if (!cur) {
        verdictText.textContent = "NO RUNS YET";
        verdictPill.style.borderColor = "#38bdf8";
        verdictPill.style.color = "#38bdf8";
      } else if (cur.failedCount === 0) {
        verdictText.textContent = "GO — SHIP READY";
        verdictPill.style.borderColor = "#2dd4bf";
        verdictPill.style.color = "#2dd4bf";
      } else {
        verdictText.textContent = "NO-GO — BLOCKED";
        verdictPill.style.borderColor = "#f87171";
        verdictPill.style.color = "#f87171";
      }

      const CHECK_TIPS = {
        "T0-STATIC": "Tier 0 Static Gates: checks 100% JS syntax, zero frosted glass, zero visible CDN jargon, secret guard, media diet, and 4-way Living Docs & Avatar Pointer parity (GATE-7).",
        "T0-BILLING": "Tier 0 Billing Audit: verifies guaranteed positive profit margins, Stripe settlement rules, and zero unbilled AI/media calls.",
        "T0-UNIT": "Tier 0 Wave 1 Core Unit Suite: tests A0–C2 placement, 2-tier referrals (10%+1% / 50% HMC), exports, and GDPR account closure.",
        "T0-CHALLENGER": "Tier 0 Adversarial Challenger Probes: attacks wallet math, duplicate credits, and anti-abuse boundaries.",
        "T0-PEDAGOGY": "Tier 0 Pedagogy Suite: checks $0.00 Word-Clearing 3-sentence grammar validation, puzzles, and GDPR closure.",
        "T0-CLASSROOM": "Tier 0 Google Classroom Sync: tests AES-256-GCM tokens, 80/20 grading math, authoritative roster diff, and student member pre-provisioning.",
        "T0-INTAKE-CEFR": "Tier 0 Year-Intake CEFR Auto-Grouping: tests A0–C2 roster bucketing, private INDIVIDUAL_STUDENTS Classroom targeting, and clone_cefr calibration.",
        "T0-YOUTUBE": "Tier 0 YouTube Sync: verifies Supadata/XML caption parsing, strictly non-overlapping clip snapping, billing, and PME 80%/429 quota alerts.",
        "T0-ECOSYSTEM": "Tier 0 Cross-Repo Contracts: verifies events-v1, ops/v1, and domain-email-v1 alignment across Master Program, Marketing Engine, and PME.",
        "T0-PME-GK": "Tier 0 PME Release Gatekeeper: confirms zero unverified P0/P1 blockers exist before shipping.",
        "T1-PREVIEW": "Tier 1 Live Preview Smoke: verifies live HTTP 200 responses, sanitized CDN payloads, Cloud Functions, and Arabic RTL rendering.",
        "T1-VISUAL-CDP": "Tier 1 Visual CDP (Chrome DevTools Protocol) Harness: headless Chrome renders all pages on Desktop, Portrait Phone, and Landscape Phone.",
        "T2-QA-ROSTER": "Tier 2 QA Roster Gate: verifies all 6 dedicated multi-user QA accounts are provisioned and ready for full pre-production testing."
      };

      const totalSec = cur ? ((cur.results || []).reduce((a, r) => a + (r.durationMs || 0), 0) / 1000).toFixed(1) : "0";
      const kpis = [
        { label: "Latest Tier Run", tip: "Escalation tier of the most recent automated release check (Tier 0 = 60s local, Tier 1 = Preview browser, Tier 2 = Full Pre-Prod MOT).", val: cur ? "Tier " + cur.tier : "—", sub: cur ? fmtTime(cur.generatedAt) : "Run a check above", col: "#38bdf8" },
        { label: "Checks Passed", tip: "Automated quality, billing, security, Classroom, and ecosystem gates passed out of total checks.", val: cur ? (cur.passedCount + " / " + cur.totalCount) : "0 / 0", sub: cur && cur.failedCount ? (cur.failedCount + " blocking failure(s)") : "Zero regressions", col: cur && cur.failedCount ? "#f87171" : "#2dd4bf" },
        { label: "Run Duration", tip: "Total wall-clock time taken to execute all automated gates in this release run.", val: totalSec + "s", sub: "End-to-end automated time", col: "#fb923c" },
        { label: "QA Test Accounts", tip: "Quality Assurance roster: 6 dedicated Email+Password accounts (referrals + GDPR) plus 3 real Google Classroom accounts.", val: (STATE.qaRoster?.accounts?.length || 0) + " + 3 Google", sub: STATE.qaRoster?.ready ? "Multi-user roster ready" : "Click Sync QA Accounts", col: "#facc15" }
      ];
      document.getElementById("kpiGrid").innerHTML = kpis.map((k) => \`
        <article class="kpi-card" title="\${esc(k.tip)}">
          <div class="kpi-label"><span class="abbr-tip">\${esc(k.label)}</span></div>
          <div class="kpi-val" style="color:\${k.col}">\${esc(k.val)}</div>
          <div class="kpi-sub">\${esc(k.sub)}</div>
        </article>
      \`).join("");

      const checkList = document.getElementById("checkList");
      document.getElementById("checksHeading").textContent = cur ? \`Tier \${cur.tier} Release Checks\` : "Latest Release Checks";
      document.getElementById("checksMeta").textContent = cur ? fmtTime(cur.generatedAt) : "No run selected";

      if (!cur || !cur.results?.length) {
        checkList.innerHTML = '<div class="sub">No release checks recorded yet. Click a Tier button above to run your first check.</div>';
      } else {
        checkList.innerHTML = cur.results.map((r) => \`
          <article class="check-card \${r.passed ? "pass" : "fail"}" title="\${esc(CHECK_TIPS[r.id] || r.name)}">
            <div class="check-top">
              <span class="check-name"><span class="abbr-tip">[\${esc(r.id)}]</span> \${esc(r.name)}</span>
              <span class="chip \${r.passed ? "chip-pass" : "chip-fail"}">\${r.passed ? "PASS" : "FAIL"} · \${((r.durationMs || 0) / 1000).toFixed(1)}s</span>
            </div>
            <div class="check-meta">
              <span>Domain: <strong>\${esc(r.domain)}</strong></span>
              <span>\${esc(r.summary || "")}</span>
            </div>
            \${!r.passed && r.tail ? \`<details><summary>Inspect Error Output</summary><pre class="log-box" style="margin-top:8px;">\${esc(r.tail)}</pre></details>\` : ""}
          </article>
        \`).join("");
      }

      // PME box
      const pmeBox = document.getElementById("pmeBox");
      const pmeChip = document.getElementById("pmeStatusChip");
      const hasInc = Boolean(cur && cur.pmeIncidentBundle);
      pmeChip.className = "chip " + (hasInc ? "chip-fail" : "chip-pass");
      pmeChip.textContent = hasInc ? "Incidents Filed" : "0 Open Blockers";
      pmeBox.innerHTML = \`
        <div class="row-item" title="ops/v1 is the standardized JSON bridge used by AI Learning to send incidents and test verdicts to Problem Management Engine (PME)."><span>Release Gatekeeper</span><span class="chip chip-pass abbr-tip">Wired (ops/v1)</span></div>
        <div class="row-item" title="Failures are automatically matched to step-by-step fix-it playbooks for Stripe billing, Google Classroom OAuth, or emergency rollback."><span>Auto-Runbook Routing</span><span class="chip">Stripe · Classroom · Outage</span></div>
        \${hasInc ? \`<div class="row-item"><span>Incident Bundle</span><span class="chip chip-fail">\${esc(cur.pmeIncidentBundle)}</span></div>\` : ""}
      \`;

      // QA Roster box
      const qaAccs = STATE.qaRoster?.accounts || [];
      document.getElementById("qaCountChip").textContent = qaAccs.length + " local + 3 Google";
      document.getElementById("qaRosterBox").innerHTML = qaAccs.length
        ? qaAccs.map((a) => \`<div class="row-item"><span><strong>\${esc(a.key)}</strong> · \${esc(a.email)}</span><span class="chip">\${esc(a.role)}</span></div>\`).join("")
        : '<div class="sub">No QA manifest yet. Click "Sync 6 QA Accounts".</div>';

      // History list
      document.getElementById("historyCountChip").textContent = runs.length + " run" + (runs.length === 1 ? "" : "s");
      document.getElementById("historyList").innerHTML = runs.length
        ? runs.map((r, idx) => \`
            <div class="row-item clickable" data-run-idx="\${idx}" style="\${idx === selectedRunIdx ? "border-color:#38bdf8;" : ""}">
              <span><strong>Tier \${r.tier}</strong> · \${esc(fmtTime(r.generatedAt))}</span>
              <span class="chip \${r.failedCount === 0 ? "chip-pass" : "chip-fail"}">\${r.passedCount}/\${r.totalCount}</span>
            </div>
          \`).join("")
        : '<div class="sub">Run history will appear here automatically.</div>';

      document.querySelectorAll("[data-run-idx]").forEach((el) => {
        el.onclick = () => { selectedRunIdx = Number(el.dataset.runIdx); renderAll(); };
      });
    }

    renderAll();

    if (STATE.interactive) {
      let pollTimer = null;
      const buttons = ["btnTier0", "btnTier1", "btnTier2", "btnQaSeed", "btnSyncStaging"].map((id) => document.getElementById(id)).filter(Boolean);
      const setBusy = (busy) => buttons.forEach((b) => { b.disabled = busy; });

      async function refreshState() {
        const res = await fetch("/api/hub/state");
        if (!res.ok) return;
        const fresh = await res.json();
        STATE.runs = fresh.runs || [];
        STATE.qaRoster = fresh.qaRoster || STATE.qaRoster;
        selectedRunIdx = 0;
        renderAll();
      }

      async function pollJob() {
        try {
          const res = await fetch("/api/hub/job");
          if (!res.ok) return;
          const job = await res.json();
          const panel = document.getElementById("liveRunnerPanel");
          const title = document.getElementById("liveRunnerTitle");
          const chip = document.getElementById("liveRunnerChip");
          const logBox = document.getElementById("liveLogBox");
          if (job.active || job.lastLog) {
            panel.classList.remove("hidden");
            title.textContent = job.label || "Release Check";
            logBox.textContent = job.log || job.lastLog || "";
            logBox.scrollTop = logBox.scrollHeight;
            if (job.active) {
              setBusy(true);
              chip.className = "chip chip-run";
              chip.textContent = "RUNNING…";
            } else {
              setBusy(false);
              chip.className = "chip " + (job.exitCode === 0 ? "chip-pass" : "chip-fail");
              chip.textContent = job.exitCode === 0 ? "COMPLETED" : "FAILED";
              if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
              await refreshState();
            }
          }
        } catch (_) {}
      }

      async function triggerAction(endpoint, label) {
        setBusy(true);
        const panel = document.getElementById("liveRunnerPanel");
        panel.classList.remove("hidden");
        document.getElementById("liveRunnerTitle").textContent = label;
        document.getElementById("liveRunnerChip").className = "chip chip-run";
        document.getElementById("liveRunnerChip").textContent = "STARTING…";
        document.getElementById("liveLogBox").textContent = "Launching " + label + "...\\n";
        await fetch(endpoint, { method: "POST" });
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(pollJob, 900);
        pollJob();
      }

      document.getElementById("btnTier0")?.addEventListener("click", () => triggerAction("/api/hub/run?tier=0", "Quick Check (Tier 0)"));
      document.getElementById("btnTier1")?.addEventListener("click", () => triggerAction("/api/hub/run?tier=1", "Preview Test Drive (Tier 1)"));
      document.getElementById("btnTier2")?.addEventListener("click", () => triggerAction("/api/hub/run?tier=2", "Full Pre-Prod MOT (Tier 2)"));
      document.getElementById("btnQaSeed")?.addEventListener("click", () => triggerAction("/api/hub/seed-qa", "Sync 6 Dedicated QA Accounts"));
      document.getElementById("btnSyncStaging")?.addEventListener("click", async () => {
        const collections = [...document.querySelectorAll(".stg-col:checked")].map((el) => el.value);
        if (!collections.length) {
          alert("Please tick at least one subset to sync into Staging.");
          return;
        }
        const reset = Boolean(document.getElementById("stgResetFirst")?.checked);
        const lessonsLimit = document.getElementById("stgLessonsLimit")?.value || "50";
        const vocabLimit = document.getElementById("stgVocabLimit")?.value || "250";
        if (reset && !window.confirm("Clear selected collections on STAGING (ai-learning-staging-edu) and re-copy from Live? Live production is never modified.")) return;
        setBusy(true);
        const panel = document.getElementById("liveRunnerPanel");
        panel.classList.remove("hidden");
        document.getElementById("liveRunnerTitle").textContent = "Sync Live → Staging DB";
        document.getElementById("liveRunnerChip").className = "chip chip-run";
        document.getElementById("liveRunnerChip").textContent = "STARTING…";
        document.getElementById("liveLogBox").textContent = "Starting selective Live -> Staging sync (" + collections.join(", ") + ")...\\n";
        await fetch("/api/hub/sync-staging", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ collections, lessonsLimit, vocabLimit, phonologyLimit: vocabLimit === "all" ? "all" : "250", reset })
        });
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(pollJob, 900);
        pollJob();
      });
      pollJob();

      // Unified 1-Bookmark Tab Switcher (Testing <-> PME <-> Marketing)
      if (STATE.unifiedHub) {
        const testingView = document.getElementById("hubTestingView");
        const pmeView = document.getElementById("hubPmeView");
        const mktView = document.getElementById("hubMarketingView");
        const vaultView = document.getElementById("hubVaultView");
        const pmeFrame = document.getElementById("pmeFrame");
        const mktFrame = document.getElementById("marketingFrame");
        const vaultFrame = document.getElementById("vaultFrame");
        const tabs = [...document.querySelectorAll("[data-hub-view]")];

        const switchHubView = (view) => {
          window.__activeHubView = view;
          testingView?.classList.toggle("hidden", view !== "testing");
          pmeView?.classList.toggle("hidden", view !== "pme");
          mktView?.classList.toggle("hidden", view !== "marketing");
          vaultView?.classList.toggle("hidden", view !== "vault");
          if (view === "pme" && pmeFrame && !pmeFrame.src) pmeFrame.src = "/pme";
          if (view === "marketing" && mktFrame && !mktFrame.src) mktFrame.src = "/marketing";
          if (view === "vault" && vaultFrame && !vaultFrame.src) vaultFrame.src = "/vault";
          tabs.forEach((b) => {
            b.classList.remove("active-testing", "active-pme", "active-marketing", "active-vault");
            if (b.dataset.hubView === view) b.classList.add("active-" + view);
          });
        };
        window.__activeHubView = "testing";
        window.__switchHubView = switchHubView;
        tabs.forEach((b) => b.addEventListener("click", () => switchHubView(b.dataset.hubView)));
      }
    }

    // -------------------------------------------------------------------------
    // LIVING HELP AVATAR (Clara / Oliver) — 4-Stage Executive Walkthrough Across All Hubs
    // -------------------------------------------------------------------------
    (() => {
      const MEDIA_BASE = STATE.interactive ? "/assets/studio/guide" : "../../public/assets/studio/guide";
      const AUDIO_BASE = STATE.interactive ? "/assets/audio/hub_guide" : "../../public/assets/audio/hub_guide";
      const STEPS = [
        // --- STAGE 1: CENTRAL COMMAND HUB ---
        {
          clipId: "step_01",
          stage: "Stage 1 · Central Command Hub",
          view: "testing",
          anchor: "#central-hub",
          title: "1. Your Single Executive Cockpit & GO / NO-GO Light",
          target: "#verdictPill",
          text: "Hello! Welcome to your Central Command Hub. You only need this one bookmark at 127.0.0.1 port 4177 to run quality tests, protect live uptime, and grow your user base. At the top right, this Verdict Pill gives you one instant answer: green GO when safe to ship, or red NO-GO if our safety net caught a problem first."
        },
        {
          clipId: "step_02",
          stage: "Stage 1 · Central Command Hub",
          view: "testing",
          anchor: "#central-hub",
          title: "2. One-Click Switcher & Preview vs Live Sites",
          target: "#hubSwitcherBar, .topbar",
          text: "Use this top bar to switch smoothly between your three engines: AI Learning Release Testing, Problem Management, and Marketing Engine. On the right, Preview opens your safe testing sandbox, while Live opens the real customer website. On localhost you are automatically signed in as Commander, with nothing to type to enter."
        },
        // --- STAGE 2: AI LEARNING & RELEASE TESTING ---
        {
          clipId: "step_03",
          stage: "Stage 2 · AI Learning & Release Testing",
          view: "testing",
          anchor: "#release-testing",
          title: "3. Quick Check (Tier 0) & Preview Test Drive (Tier 1)",
          target: "#btnTier0, .action-bar",
          text: "Click Quick Check Tier zero after any small change. It costs zero dollars and runs ten automated gates in about a minute, checking billing profit margins, Classroom sync, CEFR Intake Grouping, YouTube clips, Living Docs parity, and security. After deploying bigger updates to Preview, click Preview Test Drive Tier one so an automated browser checks desktop, portrait phone, landscape phone, and Arabic right-to-left layouts."
        },
        {
          clipId: "step_04",
          stage: "Stage 2 · AI Learning & Release Testing",
          view: "testing",
          anchor: "#release-testing",
          title: "4. Full Pre-Prod MOT (Tier 2) & 6 QA Accounts",
          target: "#btnTier2, #qaRosterPanel",
          text: "Before releasing to real paying customers, click Full Pre-Prod MOT — named after the UK roadworthiness check. It runs the strict production Gatekeeper and verifies your six dedicated QA test accounts, including a two-tier referral chain and a disposable GDPR deletion account, so you never pollute real customer data."
        },
        {
          clipId: "step_05",
          stage: "Stage 2 · AI Learning & Release Testing",
          view: "testing",
          anchor: "#release-testing",
          title: "5. Reading Release Checks, KPIs & Run History",
          target: "#checksPanel",
          text: "These cards show every automated gate in green for pass or red for fail with exact timing. If a card ever turns red, click Inspect Error Output to read the exact fault, and click any entry under Past Release Runs on the right to compare releases over time."
        },
        {
          clipId: "step_06",
          stage: "Stage 2 · AI Learning & Release Testing",
          view: "testing",
          anchor: "#release-testing",
          title: "6. Automatic Bridge to Problem Management (PME)",
          target: "#pmePanel",
          text: "Every test verdict here syncs straight to your Problem Management Engine using our ops v1 contract. If a gate fails, PME automatically files an incident and links the matching fix-it runbook for Stripe, Classroom, or rollback. Click Next and I will switch us directly into Problem Management."
        },
        // --- STAGE 3: PROBLEM MANAGEMENT HUB (PME / SPOR) ---
        {
          clipId: "step_07",
          stage: "Stage 3 · Problem Management Hub (PME)",
          view: "pme",
          anchor: "#pme-console",
          title: "7. SPOR Cockpit, DamageScore & P0–P3 Severities",
          target: "#tabPmeBtn, #hubPmeView",
          text: "Welcome to Problem Management — your Single Point of Reference, or SPOR. Instead of raw technical logs, PME groups identical faults into one Problem ranked by live DamageScore from zero to one hundred. Always tackle the highest score first: P0 means an emergency outage or billing fault, P1 is a major broken feature, P2 is an early warning like eighty percent quota, and P3 is minor."
        },
        {
          clipId: "step_08",
          stage: "Stage 3 · Problem Management Hub (PME)",
          view: "pme",
          anchor: "#pme-console",
          title: "8. Reliability KPIs: MTTR, MTBF, Cost Watchdog & Backup SLA",
          target: "#hubPmeView",
          text: "Across the top of PME, MTTR measures Mean Time to Resolution — how fast you fix issues; lower is better. MTBF is Mean Time Between Failures — how many hours you run cleanly; higher is better. On the right, Cost Watchdog guards against runaway trial or API costs, and Backup SLA confirms your database backups are fresher than twenty-six hours; click Verify Backup Now after checking backups."
        },
        {
          clipId: "step_09",
          stage: "Stage 3 · Problem Management Hub (PME)",
          view: "pme",
          anchor: "#pme-console",
          title: "9. Emergency Controls: Circuit Breakers, Probes & 1-Click Rollback",
          target: "#hubPmeView",
          text: "As Commander, you hold three instant safety levers. Remote Circuit Breakers let you switch off one misbehaving subsystem — like paid AI chat or free trials — without taking the whole app offline. Run Probes Now fires live health checks on demand. And the One-Click Rollback Registry lets you revert a faulty deploy instantly."
        },
        {
          clipId: "step_10",
          stage: "Stage 3 · Problem Management Hub (PME)",
          view: "pme",
          anchor: "#pme-console",
          title: "10. Maintaining PME: Regression Sign-Off & Entering Live",
          target: "#hubPmeView",
          text: "To close any P0, P1, or Shared-Core problem, click Regression Sign-Off and enter four things: the Fix Version in SemVer format like v1.0.1, the tested suites, tick Knock-on regression check passed, and a short verification note, then click Verify and Close. On localhost you are already Commander; on the deployed cloud console, paste your Firebase Operator ID Token once to sign in. Click Next to visit your Marketing Engine."
        },
        // --- STAGE 4: MARKETING ENGINE ---
        {
          clipId: "step_11",
          stage: "Stage 4 · Marketing Engine",
          view: "marketing",
          anchor: "#marketing-engine",
          title: "11. Human-Gated Creative Queue (Zero Auto-Spam)",
          target: "#tabMktBtn, #hubMarketingView",
          text: "Welcome to your Marketing Engine. Tab one is the Human-in-the-Loop Creative Queue. Click Generate Multilingual Batch to draft social posts, carousels, and sixty-second scripts ideal for Google Flow videos across English, Thai, Chinese, and Arabic. Every draft lands as Pending and never publishes automatically until you click Edit, Approve, or Publish."
        },
        {
          clipId: "step_12",
          stage: "Stage 4 · Marketing Engine",
          view: "marketing",
          anchor: "#marketing-engine",
          title: "12. Twin Lead Funnels & Product-Led Growth (PLG)",
          target: "#hubMarketingView",
          text: "Tab two — Twin Lead Funnels — compares your two main Product-Led Growth hooks side by side: your free CEFR Level Check funnel versus your Give-three-dollars, Get-three-dollars referral loop, displaying Leads, Conversions, Conversion Rate, and real Net Revenue."
        },
        {
          clipId: "step_13",
          stage: "Stage 4 · Marketing Engine",
          view: "marketing",
          anchor: "#marketing-engine",
          title: "13. Real-Outcome Attribution: UTM Links & Referral Codes",
          target: "#hubMarketingView",
          text: "Tab three — Real-Outcome Attribution — tracks real paying milestones from Placement to Sign-Up, First Lesson, Classroom Push, and First Stripe Top-Up. UTM tags on your YouTube or Facebook links and unique Creator Ref Codes show you exactly which campaigns produce real net revenue so you double down on winners."
        },
        {
          clipId: "step_14",
          stage: "Stage 4 · Marketing Engine",
          view: "marketing",
          anchor: "#marketing-engine",
          title: "14. Partner & Creator CRM & Your 15-Minute Weekly Routine",
          target: "#hubMarketingView",
          text: "Tab four — Partner and Creator CRM — organizes your thirty verified YouTube and TikTok ESL creators. Filter by New, click Outreach Draft to generate a tailored invite, click Mark Invited once sent, and click Vet fifty percent to promote top partners to High Master Creator — HMC — fifty percent profit share versus the standard ten plus one percent tier. On cloud deployments, click Operator Key to enter your session admin key. Open the full User Guide anytime for the complete glossary!"
        }
      ];

      const FAQS = {
        spor: {
          clipId: "faq_spor",
          title: "What do SPOR, PME, MTTR & MTBF mean?",
          anchor: "#glossary",
          target: "#tabPmeBtn, #pmePanel",
          text: "PME is your Problem Management Engine, and SPOR means Single Point of Reference — one authoritative screen for all incidents and releases. MTTR is Mean Time to Resolution, meaning average minutes to fix a fault; lower is better. MTBF is Mean Time Between Failures, meaning average clean hours between major incidents; higher is better."
        },
        sev: {
          clipId: "faq_sev",
          title: "What are P0–P3, DamageScore & Circuit Breakers?",
          anchor: "#glossary",
          target: "#tabPmeBtn, #pmePanel",
          text: "DamageScore ranks every active problem from zero to one hundred by business impact. P0 is an outage or billing emergency; P1 is a major broken feature; P2 is an early warning like eighty percent quota; P3 is minor. A Circuit Breaker is a remote kill-switch that safely pauses one failing subsystem without taking AI Learning offline."
        },
        mkt: {
          clipId: "faq_mkt",
          title: "What do UTM, HMC, PLG & CRM mean?",
          anchor: "#glossary",
          target: "#tabMktBtn, .topbar",
          text: "UTM tags are tracking labels on links that prove which YouTube or Facebook post produced paying customers. PLG means Product-Led Growth through your free Level Check and referrals. CRM is your Creator Relationship Manager. HMC stands for High Master Creator — vetted top partners earning fifty percent net-profit share versus the standard ten percent plus one percent tier."
        },
        routine: {
          clipId: "faq_routine",
          title: "What is my 15-minute weekly maintenance routine?",
          anchor: "#glossary",
          target: ".action-bar",
          text: "After code changes, run Quick Check Tier zero for green GO. Every Monday morning, spend three minutes in Problem Management confirming zero open P0 or P1 issues, Cost Nominal, and Backup Fresh — then spend ten minutes in Marketing Engine approving two or three Creative Queue drafts and messaging three to five New creators in your CRM."
        }
      };

      const panel = document.getElementById("hubGuidePanel");
      const openBtn = document.getElementById("openHubGuideBtn");
      const closeBtn = document.getElementById("hubGuideCloseBtn");
      const hostToggle = document.getElementById("hubGuideHostToggle");
      const yinYangSvg = document.getElementById("hubYinYangSvg");
      const hostNameEl = document.getElementById("hubGuideHostName");
      const voiceToggle = document.getElementById("hubGuideVoiceToggle");
      const posterEl = document.getElementById("hubGuidePoster");
      const vidEl = document.getElementById("hubGuideVid");
      const statusBadge = document.getElementById("hubGuideStatusBadge");
      const stepTagEl = document.getElementById("hubGuideStepTag");
      const manualAnchorEl = document.getElementById("hubGuideManualAnchor");
      const titleEl = document.getElementById("hubGuideTitle");
      const textEl = document.getElementById("hubGuideText");
      const prevBtn = document.getElementById("hubGuidePrevBtn");
      const nextBtn = document.getElementById("hubGuideNextBtn");
      const replayBtn = document.getElementById("hubGuideReplayBtn");
      const arrowEl = document.getElementById("hubPointerArrow");

      let isOpen = false;
      let host = localStorage.getItem("aiLearning_hubGuideHost") || "female"; // "female" (Clara) | "male" (Oliver)
      let voiceOn = localStorage.getItem("aiLearning_hubGuideVoice") !== "off";
      let stepIdx = 0;
      let clipMode = "idle"; // "idle" | "talking"
      let clipPart = 1;
      let currentHighlightedEl = null;
      let activeUtterance = null;
      let currentSpokenText = "";

      function clearSpotlight() {
        if (currentHighlightedEl) {
          currentHighlightedEl.classList.remove("hub-spotlight-active");
          currentHighlightedEl = null;
        }
        if (arrowEl) arrowEl.classList.add("hidden");
      }

      function pointAt(selector) {
        clearSpotlight();
        if (!selector || !isOpen) return;
        const el = document.querySelector(selector);
        if (!el) return;
        currentHighlightedEl = el;
        el.classList.add("hub-spotlight-active");
        try { el.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (_) {}
        setTimeout(() => {
          if (!isOpen || currentHighlightedEl !== el) return;
          const r = el.getBoundingClientRect();
          const top = Math.max(8, r.top - 42);
          const left = Math.max(12, Math.min(window.innerWidth - 46, r.left + r.width / 2 - 17));
          arrowEl.style.left = left + "px";
          arrowEl.style.top = top + "px";
          arrowEl.classList.remove("hidden");
        }, 180);
      }

      function updateHostUi() {
        const isMale = host === "male";
        hostNameEl.textContent = isMale ? "Oliver" : "Clara";
        yinYangSvg.style.transform = isMale ? "rotate(180deg)" : "rotate(0deg)";
        posterEl.src = \`\${MEDIA_BASE}/\${host}_poster.webp\`;
        vidEl.poster = posterEl.src;
        voiceToggle.textContent = voiceOn ? "🔊" : "🔇";
      }

      function playAvatarClip(mode) {
        if (!isOpen) return;
        clipMode = mode;
        const src = \`\${MEDIA_BASE}/\${host}_\${mode}_\${clipPart}.mp4\`;
        vidEl.onended = () => {
          if (!isOpen || document.hidden) return;
          clipPart = clipPart === 1 ? 2 : 1;
          playAvatarClip(clipMode);
        };
        vidEl.onerror = () => { vidEl.style.opacity = "0"; };
        if (vidEl.getAttribute("data-src") !== src) {
          vidEl.setAttribute("data-src", src);
          vidEl.src = src;
        }
        vidEl.muted = true;
        vidEl.style.opacity = "1";
        vidEl.play().catch(() => { vidEl.style.opacity = "0"; });
      }

      let currentClipId = "step_01";
      let currentAudioBase64 = null;
      let hubAudioCtx = null;
      let activeBufferSource = null;
      let lipTimer = null;
      let askHistory = [];
      let askBusy = false;
      let activeRecognition = null;
      const decodedAudioCache = new Map();

      function ensureHubAudioCtx() {
        if (!hubAudioCtx) {
          const Ctor = window.AudioContext || window.webkitAudioContext;
          if (Ctor) hubAudioCtx = new Ctor();
        }
        if (hubAudioCtx && hubAudioCtx.state === "suspended") {
          hubAudioCtx.resume().catch(() => {});
        }
        return hubAudioCtx;
      }

      async function playDecodedBufferWithWakeup(audioBuf, token) {
        const ctx = ensureHubAudioCtx();
        if (!ctx) throw new Error("No Web Audio");
        if (ctx.state === "suspended") await ctx.resume().catch(() => {});
        if (!isOpen || activeUtterance !== token) return;

        // 180ms inaudible hardware DAC wake-up lead-in so Windows/Bluetooth speakers NEVER clip the first syllable!
        const leadInSec = 0.18;
        const now = ctx.currentTime;
        const wakeLen = Math.max(1, Math.floor(ctx.sampleRate * (leadInSec + 0.04)));
        const wakeBuf = ctx.createBuffer(1, wakeLen, ctx.sampleRate);
        const wakeData = wakeBuf.getChannelData(0);
        for (let i = 0; i < wakeLen; i++) wakeData[i] = (Math.random() * 2 - 1) * 0.000015;
        const wakeSrc = ctx.createBufferSource();
        wakeSrc.buffer = wakeBuf;
        wakeSrc.connect(ctx.destination);
        wakeSrc.start(now);

        const voiceSrc = ctx.createBufferSource();
        voiceSrc.buffer = audioBuf;
        const gain = ctx.createGain();
        const startAt = now + leadInSec;
        gain.gain.setValueAtTime(0.001, startAt);
        gain.gain.linearRampToValueAtTime(1.0, startAt + 0.004);
        voiceSrc.connect(gain);
        gain.connect(ctx.destination);

        activeBufferSource = voiceSrc;
        statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Studio HD";
        lipTimer = setTimeout(() => {
          if (isOpen && activeUtterance === token) playAvatarClip("talking");
        }, Math.max(0, Math.round(leadInSec * 1000) - 40));

        voiceSrc.onended = () => {
          if (activeBufferSource === voiceSrc) activeBufferSource = null;
          if (activeUtterance !== token) return;
          activeUtterance = null;
          if (isOpen) {
            statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Ready";
            playAvatarClip("idle");
          }
        };
        voiceSrc.start(startAt);
      }

      async function speakBase64Mp3(b64, fallbackText) {
        currentClipId = null;
        currentAudioBase64 = b64 || null;
        currentSpokenText = fallbackText || "";
        stopSpeech();
        if (!voiceOn) {
          statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Text Guide";
          playAvatarClip("idle");
          return;
        }
        if (!b64) {
          speakFallbackTts(fallbackText);
          return;
        }
        const token = Symbol("b64");
        activeUtterance = token;
        try {
          const ctx = ensureHubAudioCtx();
          if (!ctx) throw new Error("No Web Audio");
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const audioBuf = await ctx.decodeAudioData(bytes.buffer.slice(0));
          await playDecodedBufferWithWakeup(audioBuf, token);
        } catch (_) {
          if (activeUtterance !== token) return;
          activeUtterance = null;
          speakFallbackTts(fallbackText);
        }
      }

      function stopSpeech() {
        activeUtterance = null;
        clearTimeout(lipTimer);
        lipTimer = null;
        if (activeBufferSource) {
          try {
            activeBufferSource.onended = null;
            activeBufferSource.stop();
            activeBufferSource.disconnect();
          } catch (_) {}
          activeBufferSource = null;
        }
        if ("speechSynthesis" in window) {
          try { window.speechSynthesis.cancel(); } catch (_) {}
        }
        if (isOpen) {
          statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Listening";
          if (clipMode !== "idle") playAvatarClip("idle");
        }
      }

      function pickBritishVoice() {
        if (!("speechSynthesis" in window)) return null;
        const voices = window.speechSynthesis.getVoices() || [];
        const gb = voices.filter((v) => /^en-GB/i.test(v.lang) || /uk english|united kingdom/i.test(v.name || ""));
        const wantMale = host === "male";
        const naturalRx = wantMale
          ? /google uk english male|ryan.*natural|thomas.*natural|alfie.*natural|neural|online/i
          : /google uk english female|sonia.*natural|libby.*natural|maisie.*natural|neural|online/i;
        const fallbackRx = wantMale
          ? /google uk english male|ryan|daniel|arthur|oliver|george|male/i
          : /google uk english female|sonia|libby|serena|martha|kate|female/i;
        return gb.find((v) => naturalRx.test(v.name || "")) || gb.find((v) => fallbackRx.test(v.name || "")) || gb[0] || voices.find((v) => /^en/i.test(v.lang)) || null;
      }

      function speakFallbackTts(text) {
        if (!voiceOn || !text || !("speechSynthesis" in window)) {
          statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Text Guide";
          playAvatarClip("idle");
          return;
        }
        const utter = new SpeechSynthesisUtterance(text);
        const v = pickBritishVoice();
        if (v) { utter.voice = v; utter.lang = v.lang; }
        else utter.lang = "en-GB";
        utter.rate = 0.98;
        utter.pitch = host === "male" ? 0.95 : 1.02;
        activeUtterance = utter;
        utter.onstart = () => {
          if (!isOpen || activeUtterance !== utter) return;
          statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Speaking";
          playAvatarClip("talking");
        };
        const done = () => {
          if (activeUtterance !== utter) return;
          activeUtterance = null;
          if (isOpen) {
            statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Ready";
            playAvatarClip("idle");
          }
        };
        utter.onend = done;
        utter.onerror = done;
        try {
          if (window.speechSynthesis.paused) window.speechSynthesis.resume();
          window.speechSynthesis.speak(utter);
          playAvatarClip("talking");
        } catch (_) {
          done();
        }
      }

      async function speakClip(clipId, text) {
        currentClipId = clipId || null;
        currentAudioBase64 = null;
        currentSpokenText = text || "";
        stopSpeech();
        if (!voiceOn) {
          statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Text Guide";
          playAvatarClip("idle");
          return;
        }
        if (clipId) {
          const mp3Url = \`\${AUDIO_BASE}/\${host}/\${clipId}.mp3\`;
          const token = Symbol("clip");
          activeUtterance = token;
          try {
            const ctx = ensureHubAudioCtx();
            if (!ctx) throw new Error("No Web Audio");
            if (ctx.state === "suspended") await ctx.resume().catch(() => {});
            if (!isOpen || activeUtterance !== token) return;

            let audioBuf = decodedAudioCache.get(mp3Url);
            if (!audioBuf) {
              const res = await fetch(mp3Url, { credentials: "omit" });
              if (!res.ok) throw new Error("HTTP " + res.status);
              const arrBuf = await res.arrayBuffer();
              audioBuf = await ctx.decodeAudioData(arrBuf.slice(0));
              decodedAudioCache.set(mp3Url, audioBuf);
            }
            await playDecodedBufferWithWakeup(audioBuf, token);
            return;
          } catch (_) {
            if (activeUtterance !== token) return;
            activeUtterance = null;
            speakFallbackTts(text);
            return;
          }
        }
        speakFallbackTts(text);
      }

      function renderStep(idx, { speak = true } = {}) {
        stepIdx = Math.max(0, Math.min(STEPS.length - 1, idx));
        const st = STEPS[stepIdx];
        if (STATE.unifiedHub && st.view && typeof window.__switchHubView === "function") {
          window.__switchHubView(st.view);
        }
        stepTagEl.textContent = \`\${st.stage} · \${stepIdx + 1}/\${STEPS.length}\`;
        if (manualAnchorEl && st.anchor) {
          manualAnchorEl.href = "/command-guide" + st.anchor;
        }
        titleEl.textContent = st.title;
        textEl.textContent = st.text;
        prevBtn.disabled = stepIdx === 0;
        nextBtn.textContent = stepIdx === STEPS.length - 1 ? "Finish ✓" : "Next →";
        setTimeout(() => pointAt(st.target), 80);
        if (speak) speakClip(st.clipId, st.text);
      }

      panel.querySelectorAll("[data-chapter-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          renderStep(Number(btn.dataset.chapterIdx || 0), { speak: true });
        });
      });

      function openGuide() {
        isOpen = true;
        panel.classList.remove("hidden");
        updateHostUi();
        playAvatarClip("idle");
        renderStep(stepIdx, { speak: true });
      }

      function closeGuide() {
        isOpen = false;
        stopSpeech();
        clearSpotlight();
        panel.classList.add("hidden");
        try { vidEl.pause(); vidEl.removeAttribute("src"); vidEl.removeAttribute("data-src"); vidEl.load(); } catch (_) {}
      }

      openBtn?.addEventListener("click", () => (isOpen ? closeGuide() : openGuide()));
      closeBtn?.addEventListener("click", closeGuide);
      prevBtn?.addEventListener("click", () => renderStep(stepIdx - 1));
      nextBtn?.addEventListener("click", () => {
        if (stepIdx >= STEPS.length - 1) closeGuide();
        else renderStep(stepIdx + 1);
      });
      replayBtn?.addEventListener("click", () => {
        if (currentAudioBase64) speakBase64Mp3(currentAudioBase64, currentSpokenText);
        else speakClip(currentClipId, currentSpokenText || STEPS[stepIdx].text);
      });
      hostToggle?.addEventListener("click", () => {
        host = host === "female" ? "male" : "female";
        localStorage.setItem("aiLearning_hubGuideHost", host);
        updateHostUi();
        playAvatarClip(activeUtterance ? "talking" : "idle");
        if (voiceOn) {
          if (currentClipId) speakClip(currentClipId, currentSpokenText || STEPS[stepIdx].text);
          else if (currentSpokenText) submitHubQuestion(askHistory[askHistory.length - 2]?.text || "", { forceReplay: true });
        }
      });
      voiceToggle?.addEventListener("click", () => {
        voiceOn = !voiceOn;
        localStorage.setItem("aiLearning_hubGuideVoice", voiceOn ? "on" : "off");
        updateHostUi();
        if (!voiceOn) stopSpeech();
        else if (currentAudioBase64) speakBase64Mp3(currentAudioBase64, currentSpokenText);
        else speakClip(currentClipId, currentSpokenText || STEPS[stepIdx].text);
      });

      const askForm = document.getElementById("hubGuideAskForm");
      const askInput = document.getElementById("hubGuideAskInput");
      const askSendBtn = document.getElementById("hubGuideAskSendBtn");
      const micBtn = document.getElementById("hubGuideMicBtn");
      const SpeechRecCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;
      if (micBtn && !SpeechRecCtor) {
        micBtn.style.display = "none";
      }

      async function submitHubQuestion(rawQ) {
        const q = String(rawQ || "").trim();
        if (q.length < 2 || askBusy) return;
        askBusy = true;
        stopSpeech();
        if (askInput) { askInput.value = ""; askInput.disabled = true; }
        if (askSendBtn) { askSendBtn.disabled = true; askSendBtn.textContent = "…"; }
        statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Thinking…";
        stepTagEl.textContent = "Live Q&A";
        titleEl.textContent = q;
        textEl.textContent = "Checking your Central Command Hub and User Guide…";

        try {
          const res = await fetch("/api/hub/ask", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              question: q,
              host,
              wantVoice: voiceOn,
              activeView: window.__activeHubView || "testing",
              history: askHistory.slice(-6)
            })
          });
          const data = await res.json();
          if (!res.ok || !data.ok) {
            throw new Error(data.error || "Could not reach Hub AI Guide");
          }
          askHistory.push({ role: "user", text: q }, { role: "guide", text: data.answer });
          askHistory = askHistory.slice(-8);

          if (STATE.unifiedHub && data.targetView && typeof window.__switchHubView === "function") {
            window.__switchHubView(data.targetView);
          }
          if (manualAnchorEl && data.guideAnchor) {
            manualAnchorEl.href = "/command-guide" + data.guideAnchor;
          }
          stepTagEl.textContent = "Live Answer · Studio HD";
          textEl.textContent = data.answer;
          setTimeout(() => pointAt(data.highlightTarget), 100);
          if (voiceOn) {
            await speakBase64Mp3(data.audioBase64, data.spokenSummary || data.answer);
          } else {
            statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Text Guide";
          }
        } catch (err) {
          stepTagEl.textContent = "Guide Notice";
          textEl.textContent = err.message || "Unable to answer right now.";
          statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Ready";
        } finally {
          askBusy = false;
          if (askInput) askInput.disabled = false;
          if (askSendBtn) { askSendBtn.disabled = false; askSendBtn.textContent = "Ask"; }
        }
      }

      askForm?.addEventListener("submit", (e) => {
        e.preventDefault();
        submitHubQuestion(askInput?.value || "");
      });

      micBtn?.addEventListener("click", () => {
        if (!SpeechRecCtor || askBusy) return;
        if (activeRecognition) {
          try { activeRecognition.stop(); } catch (_) {}
          return;
        }
        stopSpeech();
        ensureHubAudioCtx();
        const rec = new SpeechRecCtor();
        rec.lang = "en-GB";
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        activeRecognition = rec;
        micBtn.classList.add("hub-guide-mic-live");
        statusBadge.textContent = "🎤 Listening…";
        rec.onresult = (ev) => {
          const spoken = ev.results?.[0]?.[0]?.transcript || "";
          if (spoken.trim()) submitHubQuestion(spoken.trim());
        };
        rec.onerror = () => {
          statusBadge.textContent = (host === "male" ? "Oliver" : "Clara") + " · Ready";
        };
        rec.onend = () => {
          activeRecognition = null;
          micBtn.classList.remove("hub-guide-mic-live");
        };
        try { rec.start(); } catch (_) { activeRecognition = null; micBtn.classList.remove("hub-guide-mic-live"); }
      });
      panel.querySelectorAll("[data-faq]").forEach((b) => {
        b.addEventListener("click", () => {
          const f = FAQS[b.dataset.faq];
          if (!f) return;
          stepTagEl.textContent = "Quick Glossary & Reference";
          if (manualAnchorEl && f.anchor) manualAnchorEl.href = "/command-guide" + f.anchor;
          titleEl.textContent = f.title;
          textEl.textContent = f.text;
          pointAt(f.target);
          speakClip(f.clipId, f.text);
        });
      });

      // Pause avatar decoder when tab hidden (0% idle drain)
      document.addEventListener("visibilitychange", () => {
        if (!isOpen) return;
        if (document.hidden) { try { vidEl.pause(); } catch (_) {} }
        else { try { vidEl.play().catch(() => {}); } catch (_) {} }
      });

      // Drag panel cleanly by header
      const dragHead = document.getElementById("hubGuideDragHead");
      let dragging = false, sx = 0, sy = 0, origR = 20, origB = 20;
      dragHead?.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button")) return;
        dragging = true;
        sx = e.clientX; sy = e.clientY;
        const rect = panel.getBoundingClientRect();
        origR = window.innerWidth - rect.right;
        origB = window.innerHeight - rect.bottom;
      });
      window.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        panel.style.right = Math.max(8, Math.min(window.innerWidth - 260, origR - dx)) + "px";
        panel.style.bottom = Math.max(8, Math.min(window.innerHeight - 160, origB - dy)) + "px";
      });
      window.addEventListener("pointerup", () => { dragging = false; });

      // Warm up voices list
      if ("speechSynthesis" in window) {
        try { window.speechSynthesis.getVoices(); } catch (_) {}
      }
    })();
  </script>
</body>
</html>`;
}

export function writeStaticDashboardHtml(rootDir, reportDir, previewUrl) {
  const runs = loadReleaseHistory(reportDir, 15);
  const qaRoster = loadQaRosterSafe(rootDir);
  const html = renderReleaseDashboardHtml({ runs, qaRoster, interactive: false, previewUrl });
  const outPath = path.join(reportDir, "dashboard.html");
  fs.writeFileSync(outPath, html, "utf8");
  return outPath;
}
