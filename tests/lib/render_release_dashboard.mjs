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
  previewUrl = "https://enduring-victor-460703-a2--v1-preview-u2wu2zph.web.app"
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
        <button id="openHubGuideBtn" type="button" class="btn btn-blue" aria-label="Open Living Help Guide">
          <span>✦</span><span>Help Guide</span>
        </button>
        <div id="verdictPill" class="verdict-pill">
          <span class="dot"></span>
          <span id="verdictText">${escHtml(verdictLabel)}</span>
        </div>
      </div>
    </header>

    ${unifiedHub ? `
      <nav id="hubSwitcherBar" class="hub-switcher" aria-label="Central Hub Systems">
        <button id="tabTestingBtn" type="button" class="hub-tab-btn active-testing" data-hub-view="testing">✦ AI Learning &amp; Release Testing</button>
        ${pmeAvailable ? `<button id="tabPmeBtn" type="button" class="hub-tab-btn" data-hub-view="pme">🛡️ Problem Management (PME)</button>` : ""}
        ${marketingAvailable ? `<button id="tabMktBtn" type="button" class="hub-tab-btn" data-hub-view="marketing">📣 Marketing Engine</button>` : ""}
        <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;">
          <a id="hubSignInPreviewLink" class="link-pill" style="border-color:rgba(56,189,248,0.6);color:#e0f2fe;" href="${escHtml(previewUrl)}/index.html" target="_blank" rel="noopener">AI Learning Sign-In (Preview) ↗</a>
          <a id="hubSignInLiveLink" class="link-pill" style="border-color:rgba(45,212,191,0.55);color:#ccfbf1;" href="https://enduring-victor-460703-a2.web.app/index.html" target="_blank" rel="noopener">AI Learning Sign-In (Live) ↗</a>
        </div>
      </nav>
    ` : ""}

    <div id="hubTestingView" style="display:flex;flex-direction:column;gap:16px;">
    <section class="action-bar">
      <div class="btn-group">
        ${interactive ? `
          <button id="btnTier0" type="button" class="btn btn-blue">▶ Quick Check (Tier 0 · ~60s · $0)</button>
          <button id="btnTier1" type="button" class="btn btn-turq">▶ Preview Test Drive (Tier 1 · ~4m)</button>
          <button id="btnTier2" type="button" class="btn btn-orange">▶ Full Pre-Prod MOT (Tier 2)</button>
          <button id="btnQaSeed" type="button" class="btn btn-yellow">👤 Sync 6 QA Accounts</button>
        ` : `
          <span class="chip">Snapshot Mode</span>
          <span class="sub">Start interactive hub: <code>Open-Release-Hub.bat</code> or <code>node tests/release_hub.mjs</code></span>
        `}
      </div>
      <div class="links-row">
        ${unifiedHub ? "" : `<a class="link-pill" href="${escHtml(previewUrl)}/index.html" target="_blank" rel="noopener">AI Learning Sign-In (Preview) ↗</a><a class="link-pill" href="https://enduring-victor-460703-a2.web.app/index.html" target="_blank" rel="noopener">AI Learning Sign-In (Live) ↗</a>`}
        <a class="link-pill" href="${escHtml(previewUrl)}/AdminSystem.html" target="_blank" rel="noopener">Teacher Studio ↗</a>
        <a class="link-pill" href="${escHtml(previewUrl)}/level-test" target="_blank" rel="noopener">Level Check ↗</a>
        <a class="link-pill" href="${escHtml(previewUrl)}/session/an7TcijCJPlCtxQppdZ1?v=3" target="_blank" rel="noopener">YouTube Sync Test ↗</a>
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
        <div id="pmePanel" class="panel">
          <div class="panel-head">
            <h2 class="panel-title">Problem Management Engine (PME)</h2>
            <span id="pmeStatusChip" class="chip chip-pass">Connected</span>
          </div>
          <div id="pmeBox" class="check-list"></div>
        </div>

        <div id="qaRosterPanel" class="panel">
          <div class="panel-head">
            <h2 class="panel-title">Dedicated Multi-User QA Roster</h2>
            <span id="qaCountChip" class="chip">—</span>
          </div>
          <div id="qaRosterBox" class="check-list"></div>
        </div>

        <div id="historyPanel" class="panel">
          <div class="panel-head">
            <h2 class="panel-title">Past Release Runs</h2>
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
      <div id="hubGuideStepTag" class="hub-guide-step-tag">Step 1 of 7</div>
      <h3 id="hubGuideTitle" class="hub-guide-title">Welcome to Your Release Command Hub</h3>
      <p id="hubGuideText" class="hub-guide-text"></p>
      <div class="hub-guide-faq">
        <button type="button" data-faq="which">Which button do I click?</button>
        <button type="button" data-faq="red">What if a check turns red?</button>
        <button type="button" data-faq="cost">Does this cost money?</button>
      </div>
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

      const totalSec = cur ? ((cur.results || []).reduce((a, r) => a + (r.durationMs || 0), 0) / 1000).toFixed(1) : "0";
      const kpis = [
        { label: "Latest Tier Run", val: cur ? "Tier " + cur.tier : "—", sub: cur ? fmtTime(cur.generatedAt) : "Run a check above", col: "#38bdf8" },
        { label: "Checks Passed", val: cur ? (cur.passedCount + " / " + cur.totalCount) : "0 / 0", sub: cur && cur.failedCount ? (cur.failedCount + " blocking failure(s)") : "Zero regressions", col: cur && cur.failedCount ? "#f87171" : "#2dd4bf" },
        { label: "Run Duration", val: totalSec + "s", sub: "End-to-end automated time", col: "#fb923c" },
        { label: "QA Test Accounts", val: (STATE.qaRoster?.accounts?.length || 0) + " + 3 Google", sub: STATE.qaRoster?.ready ? "Multi-user roster ready" : "Click Sync QA Accounts", col: "#facc15" }
      ];
      document.getElementById("kpiGrid").innerHTML = kpis.map((k) => \`
        <article class="kpi-card">
          <div class="kpi-label">\${esc(k.label)}</div>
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
          <article class="check-card \${r.passed ? "pass" : "fail"}">
            <div class="check-top">
              <span class="check-name">[\${esc(r.id)}] \${esc(r.name)}</span>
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
        <div class="row-item"><span>Release Gatekeeper</span><span class="chip chip-pass">Wired (ops/v1)</span></div>
        <div class="row-item"><span>Auto-Runbook Routing</span><span class="chip">Stripe · Classroom · Outage</span></div>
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
      const buttons = ["btnTier0", "btnTier1", "btnTier2", "btnQaSeed"].map((id) => document.getElementById(id)).filter(Boolean);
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
      pollJob();

      // Unified 1-Bookmark Tab Switcher (Testing <-> PME <-> Marketing)
      if (STATE.unifiedHub) {
        const testingView = document.getElementById("hubTestingView");
        const pmeView = document.getElementById("hubPmeView");
        const mktView = document.getElementById("hubMarketingView");
        const pmeFrame = document.getElementById("pmeFrame");
        const mktFrame = document.getElementById("marketingFrame");
        const tabs = [...document.querySelectorAll("[data-hub-view]")];

        const switchHubView = (view) => {
          testingView?.classList.toggle("hidden", view !== "testing");
          pmeView?.classList.toggle("hidden", view !== "pme");
          mktView?.classList.toggle("hidden", view !== "marketing");
          if (view === "pme" && pmeFrame && !pmeFrame.src) pmeFrame.src = "/pme";
          if (view === "marketing" && mktFrame && !mktFrame.src) mktFrame.src = "/marketing";
          tabs.forEach((b) => {
            b.classList.remove("active-testing", "active-pme", "active-marketing");
            if (b.dataset.hubView === view) b.classList.add("active-" + view);
          });
        };
        tabs.forEach((b) => b.addEventListener("click", () => switchHubView(b.dataset.hubView)));
      }
    }

    // -------------------------------------------------------------------------
    // LIVING HELP AVATAR (Clara / Oliver) — Guided Walkthrough + Spotlight + British Voice
    // -------------------------------------------------------------------------
    (() => {
      const MEDIA_BASE = STATE.interactive ? "/assets/studio/guide" : "../../public/assets/studio/guide";
      const STEPS = [
        {
          title: "Welcome to Your Central Command Hub",
          target: "#verdictPill",
          text: "Hello! Welcome to your single AI Learning Central Command Hub. You only ever need this one bookmark to check releases, monitor problems, and manage marketing. At the top right, you always see one clear verdict: green GO when ship-ready, or red NO-GO if anything needs fixing."
        },
        ...(STATE.unifiedHub ? [{
          title: "One Bookmark for All Three Systems",
          target: "#hubSwitcherBar",
          text: "Use this top bar to jump in one click between AI Learning Release Testing, your Problem Management Engine console, and your Marketing Engine with its thirty-creator CRM — plus quick links to your Preview and Live websites."
        }] : []),
        {
          title: "Quick Check (Tier 0 · ~1 Minute · Free)",
          target: "#btnTier0, .action-bar",
          text: "Click Quick Check after any small code change. It runs locally at zero cost in about a minute, checking your billing math, profit margins, Word-Clearing grammar rules, YouTube sync, and security guardrails."
        },
        {
          title: "Preview Test Drive (Tier 1 · ~4 Minutes)",
          target: "#btnTier1, .action-bar",
          text: "Click Preview Test Drive after any bigger update to your preview site. An automated browser visits all eleven pages on desktop, portrait phone, and landscape phone, tests Arabic right-to-left layout, and runs your Problem Management Engine Gatekeeper."
        },
        {
          title: "Full Pre-Prod MOT (Tier 2)",
          target: "#btnTier2, .action-bar",
          text: "Before releasing to real paying customers, run the Full Pre-Prod MOT. It runs the strict production Gatekeeper and verifies your dedicated multi-user QA accounts are ready for financial and GDPR checks."
        },
        {
          title: "Your Dedicated Multi-User QA Roster",
          target: "#qaRosterPanel",
          text: "Here are your six dedicated Email and Password test accounts, including a two-tier referral chain and a disposable GDPR test account, alongside your three real Google Classroom accounts. You never need to create extra Gmail accounts."
        },
        {
          title: "Problem Management Engine (PME) Link",
          target: "#pmePanel",
          text: "This hub talks directly to your Problem Management Engine. If any check ever fails, an incident report is filed automatically and linked to the right fix-it runbook for Stripe, Classroom, or rollback."
        },
        {
          title: "Inspecting Checks & Past History",
          target: "#checksPanel",
          text: "Every test card shows green for pass or red for fail with its exact timing. Click any past run on the right to compare releases over time, or expand any red card to read the exact error details."
        }
      ];

      const FAQS = {
        which: {
          title: "Which button should I click?",
          target: ".action-bar",
          text: "For day-to-day peace of mind after small edits, click Quick Check Tier zero. After deploying new features to preview, click Preview Test Drive Tier one. Right before launching live to customers, click Full Pre-Prod MOT Tier two."
        },
        red: {
          title: "What happens if a check turns red?",
          target: "#checksPanel",
          text: "Don't panic! A red card means the safety net caught an issue before any teacher or student saw it. Click Inspect Error Output on the red card to see the exact cause, and your Problem Management Engine logs an incident with the matching fix-it runbook."
        },
        cost: {
          title: "Does running these checks cost money?",
          target: "#btnTier0, .action-bar",
          text: "Tier zero and Tier one cost zero dollars in AI usage because they test your math, puzzles, security, and live preview pages without triggering paid Gemini or image generation calls."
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

      function stopSpeech() {
        activeUtterance = null;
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
        const gb = voices.filter((v) => /^en-GB/i.test(v.lang));
        const wantMale = host === "male";
        const maleRx = /george|daniel|ryan|arthur|oliver|male/i;
        const femaleRx = /sonia|libby|hazel|serena|martha|kate|female|susan/i;
        const match = gb.find((v) => (wantMale ? maleRx.test(v.name) : femaleRx.test(v.name))) || gb[0] || voices.find((v) => /^en/i.test(v.lang)) || null;
        return match;
      }

      function speakText(text) {
        currentSpokenText = text;
        stopSpeech();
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
        utter.pitch = host === "male" ? 0.94 : 1.03;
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

      function renderStep(idx, { speak = true } = {}) {
        stepIdx = Math.max(0, Math.min(STEPS.length - 1, idx));
        const st = STEPS[stepIdx];
        stepTagEl.textContent = \`Step \${stepIdx + 1} of \${STEPS.length}\`;
        titleEl.textContent = st.title;
        textEl.textContent = st.text;
        prevBtn.disabled = stepIdx === 0;
        nextBtn.textContent = stepIdx === STEPS.length - 1 ? "Finish ✓" : "Next →";
        pointAt(st.target);
        if (speak) speakText(st.text);
      }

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
      replayBtn?.addEventListener("click", () => speakText(currentSpokenText || STEPS[stepIdx].text));
      hostToggle?.addEventListener("click", () => {
        host = host === "female" ? "male" : "female";
        localStorage.setItem("aiLearning_hubGuideHost", host);
        updateHostUi();
        playAvatarClip(activeUtterance ? "talking" : "idle");
        if (voiceOn) speakText(currentSpokenText || STEPS[stepIdx].text);
      });
      voiceToggle?.addEventListener("click", () => {
        voiceOn = !voiceOn;
        localStorage.setItem("aiLearning_hubGuideVoice", voiceOn ? "on" : "off");
        updateHostUi();
        if (!voiceOn) stopSpeech();
        else speakText(currentSpokenText || STEPS[stepIdx].text);
      });
      panel.querySelectorAll("[data-faq]").forEach((b) => {
        b.addEventListener("click", () => {
          const f = FAQS[b.dataset.faq];
          if (!f) return;
          stepTagEl.textContent = "Quick Answer";
          titleEl.textContent = f.title;
          textEl.textContent = f.text;
          pointAt(f.target);
          speakText(f.text);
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
