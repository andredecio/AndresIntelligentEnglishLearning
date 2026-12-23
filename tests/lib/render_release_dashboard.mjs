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
  previewUrl = "https://enduring-victor-460703-a2--v1-preview-u2wu2zph.web.app"
} = {}) {
  const latest = runs[0] || null;
  const isGo = latest ? latest.failedCount === 0 : null;
  const verdictLabel = !latest ? "NO RUNS YET" : isGo ? "GO — SHIP READY" : "NO-GO — BLOCKED";
  const verdictColor = !latest ? "#38bdf8" : isGo ? "#2dd4bf" : "#f87171";

  const initialStateJson = JSON.stringify({
    interactive,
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
  <title>AI Learning — Release &amp; Business Testing Command Hub</title>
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
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <div class="orb">AI</div>
        <div>
          <h1>AI Learning — Release &amp; Business Testing Command Hub</h1>
          <p class="sub" id="hubSubtitle">${interactive ? "Live Interactive Hub (1-click test runner & real-time monitor)" : "Offline Snapshot Dashboard — double-click Open-Release-Hub.bat to run tests live"}</p>
        </div>
      </div>
      <div id="verdictPill" class="verdict-pill">
        <span class="dot"></span>
        <span id="verdictText">${escHtml(verdictLabel)}</span>
      </div>
    </header>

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
        <a class="link-pill" href="${escHtml(previewUrl)}" target="_blank" rel="noopener">Preview App</a>
        <a class="link-pill" href="${escHtml(previewUrl)}/level-test" target="_blank" rel="noopener">Level Check</a>
        <a class="link-pill" href="${escHtml(previewUrl)}/session/an7TcijCJPlCtxQppdZ1?v=3" target="_blank" rel="noopener">YouTube Sync Test</a>
        <a class="link-pill" href="https://enduring-victor-460703-a2.web.app" target="_blank" rel="noopener">Live Production</a>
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
      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title" id="checksHeading">Latest Release Checks</h2>
          <span id="checksMeta" class="chip">—</span>
        </div>
        <div id="checkList" class="check-list"></div>
      </div>

      <aside class="side-stack">
        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">Problem Management Engine (PME)</h2>
            <span id="pmeStatusChip" class="chip chip-pass">Connected</span>
          </div>
          <div id="pmeBox" class="check-list"></div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">Dedicated Multi-User QA Roster</h2>
            <span id="qaCountChip" class="chip">—</span>
          </div>
          <div id="qaRosterBox" class="check-list"></div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">Past Release Runs</h2>
            <span id="historyCountChip" class="chip">0 runs</span>
          </div>
          <div id="historyList" class="check-list"></div>
        </div>
      </aside>
    </section>
  </div>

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
    }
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
