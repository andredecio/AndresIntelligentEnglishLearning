// tests/run_release_suite.mjs
// Unified "All-Singing, All-Dancing" Master Functional & Business Release Runner
// Integrated with Problem Management Engine (PME) Release Gatekeeper + ops/v1 Incident Bridge.
//
// Usage:
//   node tests/run_release_suite.mjs --tier=0                     # Fast Automated Gate (~60s, $0.00)
//   node tests/run_release_suite.mjs --tier=1                     # Tier 0 + PME Gatekeeper + Live Preview Smoke + Visual CDP
//   node tests/run_release_suite.mjs --tier=2 --preview-url=<url> # Tier 1 + Production Gatekeeper + QA Account & Margin Audit

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { buildOpsV1IncidentPayload } from "../functions/helpers/ecosystemBridge.js";
import { writeStaticDashboardHtml } from "./lib/render_release_dashboard.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PME_ROOT = "C:\\Users\\ACER\\.gemini\\antigravity\\scratch\\Problem Management Engine";
const PME_GATEKEEPER = path.join(PME_ROOT, "cli", "release-gatekeeper.mjs");

function parseArgs(argv) {
  let tier = 0;
  let previewUrl = "https://ai-learning-staging-edu.web.app";
  let reportDir = path.join(ROOT, ".local-secrets", "release-reports");
  let skipVisual = false;
  for (const a of argv) {
    if (a.startsWith("--tier=")) tier = Number(a.split("=")[1] || 0);
    else if (a.startsWith("--preview-url=")) previewUrl = a.split("=")[1];
    else if (a.startsWith("--report-dir=")) reportDir = a.split("=")[1];
    else if (a === "--skip-visual") skipVisual = true;
  }
  return { tier, previewUrl, reportDir, skipVisual };
}

function mapFailureToPmeMeta(check) {
  if (check.domain === "billing" || check.domain === "security" || check.domain === "pme_gatekeeper") {
    return { severity: "P0", runbook: "docs/runbooks/billing-stripe.md" };
  }
  if (check.domain === "classroom") {
    return { severity: "P1", runbook: "docs/runbooks/classroom-oauth.md" };
  }
  if (check.domain === "live_preview" || check.domain === "core_unit") {
    return { severity: "P1", runbook: "docs/runbooks/p0-outage.md" };
  }
  return { severity: "P2", runbook: "docs/runbooks/rollback.md" };
}

function runCheck(check, envExtra = {}) {
  const start = Date.now();
  const proc = spawnSync(check.cmd, check.args, {
    cwd: check.cwd || ROOT,
    env: { ...process.env, ...envExtra },
    encoding: "utf8",
    timeout: check.timeoutMs || 180_000
  });
  const durationMs = Date.now() - start;
  const passed = proc.status === 0 && !proc.error;
  const rawOut = `${proc.stdout || ""}\n${proc.stderr || ""}`.trim();
  const summaryLine =
    rawOut
      .split(/\r?\n/)
      .filter((l) => /pass\s+\d+|fail\s+\d+|PASSED|FAILED|Error:|AssertionError|✔|✖/i.test(l))
      .slice(-4)
      .join(" | ") || (passed ? "OK" : `Exit ${proc.status}`);

  return {
    id: check.id,
    name: check.name,
    domain: check.domain,
    tier: check.tier,
    passed,
    exitCode: proc.status,
    durationMs,
    summary: summaryLine.slice(0, 260),
    tail: rawOut.slice(-1400)
  };
}

async function emitPmeIncidents(incidents, reportDir, stamp) {
  if (!incidents.length) return null;
  const outPath = path.join(reportDir, `pme_ops_incidents_${stamp}.json`);
  fs.writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), incidents }, null, 2), "utf8");

  // Optional live POST into PME ingestion API if PME_INGEST_URL is configured (fail-open <= 2.2s)
  const ingestUrl = process.env.PME_INGEST_URL || "";
  if (ingestUrl) {
    for (const inc of incidents) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 2200);
        await fetch(ingestUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(process.env.PME_INGEST_TOKEN ? { Authorization: `Bearer ${process.env.PME_INGEST_TOKEN}` } : {})
          },
          body: JSON.stringify(inc.opsV1),
          signal: ctrl.signal
        });
        clearTimeout(timer);
      } catch (_) {}
    }
  }
  return outPath;
}

async function main() {
  const { tier, previewUrl, reportDir, skipVisual } = parseArgs(process.argv.slice(2));
  fs.mkdirSync(reportDir, { recursive: true });

  const checks = [
    // --- TIER 0: Automated Fast Gate ($0.00 AI Cost) ---
    { id: "T0-STATIC", name: "Static Quality, Syntax, Zero-Blur, Zero-CDN & Secret Gates", domain: "security", tier: 0, cmd: process.execPath, args: ["--test", "tests/regression/static_release_gates.test.mjs"] },
    { id: "T0-BILLING", name: "Billing, Margin, Stripe Contracts & Zero-Unbilled-AI Audit", domain: "billing", tier: 0, cmd: process.execPath, args: ["--test", "tests/regression/billing_transactions.test.mjs"] },
    { id: "T0-MULTITIER", name: "Multi-Tier Top-Up Ladder, FIFO Bucket, 5-Referral Master Creator & Clean Exports", domain: "billing", tier: 0, cmd: process.execPath, args: ["--test", "tests/regression/multi_tier_topup_exports.test.mjs"] },
    { id: "T0-UNIT", name: "Wave 1 Core Unit Suite (A1-A9, Referrals, Exports, Closure)", domain: "core_unit", tier: 0, cmd: process.execPath, args: ["--test", "tests/wave1_unit.test.mjs"] },
    { id: "T0-CHALLENGER", name: "Wave 1 Adversarial Challenger Probes (Anti-Abuse & Math)", domain: "billing", tier: 0, cmd: process.execPath, args: ["--test", "tests/regression/wave1_challenger.test.mjs"] },
    { id: "T0-PEDAGOGY", name: "Word-Clearing 3-Sentence Checker, Puzzles & GDPR Closure", domain: "pedagogy", tier: 0, cmd: process.execPath, args: ["--test", "tests/regression/word_clearing_and_puzzles.test.mjs"] },
    { id: "T0-CLASSROOM", name: "Google Classroom Sync, Roster Diff & Member Pre-Provisioning", domain: "classroom", tier: 0, cmd: process.execPath, args: ["--test", "tests/regression/classroom_sync_e2e.test.mjs"] },
    { id: "T0-INTAKE-CEFR", name: "Year-Intake CEFR Auto-Grouping, Private Targeting & Differentiate", domain: "classroom", tier: 0, cmd: process.execPath, args: ["--test", "tests/regression/intake_cefr_grouping.test.mjs"] },
    { id: "T0-YOUTUBE", name: "YouTube Supadata/Caption Sync, Non-Overlap Clips & Ops Alerting", domain: "pedagogy", tier: 0, cmd: process.execPath, args: ["--test", "tests/regression/youtube_transcript_sync.test.mjs"] },
    { id: "T0-ECOSYSTEM", name: "Cross-Repo Acceptance Contracts (Master / Marketing / PME)", domain: "ecosystem", tier: 0, cmd: process.execPath, args: ["--test", "tests/acceptance/program_acceptance.test.mjs"] }
  ];

  // PME Release Gatekeeper (runs on Tier 0+ if PME repo is present locally)
  if (fs.existsSync(PME_GATEKEEPER)) {
    checks.push({
      id: "T0-PME-GK",
      name: `PME Release Gatekeeper (${tier >= 2 ? "production" : "preview"})`,
      domain: "pme_gatekeeper",
      tier: 0,
      cmd: process.execPath,
      args: [
        PME_GATEKEEPER,
        "--tenant", "ai-learning",
        "--target", tier >= 2 ? "production" : "preview",
        "--repo", ROOT
      ]
    });
  }

  // --- TIER 1: Live Preview E2E & Multi-Viewport Visual Gate ---
  if (tier >= 1) {
    checks.push({
      id: "T1-PREVIEW",
      name: "Live Preview HTTP, Payload Sanitization, Functions & CDP RTL Smoke",
      domain: "live_preview",
      tier: 1,
      cmd: process.execPath,
      args: ["--test", "tests/e2e/live_staging_smoke.mjs"],
      timeoutMs: 120_000
    });
    if (!skipVisual && fs.existsSync(path.join(ROOT, "tests", "acceptance", "visual_cdp_harness.mjs"))) {
      checks.push({
        id: "T1-VISUAL-CDP",
        name: "3-Viewport Visual CDP Harness (Desktop, Mobile Portrait & Landscape)",
        domain: "visual_ux",
        tier: 1,
        cmd: process.execPath,
        args: ["tests/acceptance/visual_cdp_harness.mjs", "--smoke"],
        timeoutMs: 240_000
      });
    }
  }

  // --- TIER 2: Full Commercial & Ship-Ready Checks ---
  if (tier >= 2) {
    checks.push({
      id: "T2-QA-ROSTER",
      name: "Dedicated Multi-User QA Account Manifest Verification",
      domain: "qa_readiness",
      tier: 2,
      cmd: process.execPath,
      args: [
        "-e",
        `const fs=require('fs'); const p='${path.join(ROOT, ".local-secrets", "qa-accounts.json").replace(/\\/g, "\\\\")}'; if(!fs.existsSync(p)) throw new Error('Run node tests/setup_qa_accounts.mjs --apply first'); const j=JSON.parse(fs.readFileSync(p,'utf8')); const n=Object.keys(j.accounts||{}).length; if(n<6) throw new Error('Expected 6 QA accounts, got '+n); console.log('PASSED: '+n+' dedicated QA accounts verified');`
      ]
    });
  }

  console.log(`\n========================================================================`);
  console.log(`  AI LEARNING — MASTER RELEASE TEST RUNNER (TIER ${tier})`);
  console.log(`  Preview Origin: ${previewUrl}`);
  console.log(`  Checks Queued : ${checks.length}`);
  console.log(`========================================================================\n`);

  const results = [];
  const pmeIncidents = [];

  for (const chk of checks) {
    process.stdout.write(`▶ [${chk.id}] ${chk.name} ... `);
    const res = runCheck(chk, { PREVIEW_URL: previewUrl });
    results.push(res);
    const secs = (res.durationMs / 1000).toFixed(1);
    console.log(res.passed ? `PASS (${secs}s)` : `FAIL (${secs}s)`);

    if (!res.passed) {
      const meta = mapFailureToPmeMeta(chk);
      pmeIncidents.push({
        checkId: chk.id,
        runbook: meta.runbook,
        opsV1: buildOpsV1IncidentPayload({
          appVersion: `tier${tier}-release-check`,
          category: `release_gate_${chk.domain}`,
          route: `/tests/${chk.id}`,
          message: `[${chk.id}] ${chk.name} FAILED: ${res.summary}`,
          severityHint: meta.severity,
          surface: "release_harness",
          stackFingerprint: `${chk.id}:${res.exitCode}`
        })
      });
    }
  }

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  const verdict = failedCount === 0 ? "GO — SHIP READY" : "NO-GO — RELEASE BLOCKED";
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");

  const incidentFile = await emitPmeIncidents(pmeIncidents, reportDir, stamp);

  const scorecardJson = {
    generatedAt: new Date().toISOString(),
    tier,
    previewUrl,
    verdict,
    passedCount,
    failedCount,
    totalCount: results.length,
    pmeIncidentBundle: incidentFile,
    results
  };

  const mdLines = [
    `# AI Learning — Release Readiness Scorecard (Tier ${tier})`,
    ``,
    `- **Verdict:** **${verdict}**`,
    `- **Timestamp:** ${scorecardJson.generatedAt}`,
    `- **Preview URL:** ${previewUrl}`,
    `- **Passed:** ${passedCount} / ${results.length} (${failedCount} failed)`,
    incidentFile ? `- **PME ops/v1 Incident Bundle:** \`${path.relative(ROOT, incidentFile)}\`` : `- **PME ops/v1 Incidents:** None (0 blockers)`,
    ``,
    `| ID | Check | Domain | Result | Time |`,
    `| :--- | :--- | :--- | :---: | :---: |`,
    ...results.map((r) => `| ${r.id} | ${r.name} | ${r.domain} | ${r.passed ? "PASS" : "**FAIL**"} | ${(r.durationMs / 1000).toFixed(1)}s |`)
  ];

  if (failedCount > 0) {
    mdLines.push("", "## Failure Details & PME Runbooks");
    for (const r of results.filter((x) => !x.passed)) {
      const inc = pmeIncidents.find((i) => i.checkId === r.id);
      mdLines.push(`### ${r.id} — ${r.name} (${inc?.opsV1?.severityHint || "P1"} · Runbook: \`${inc?.runbook || "docs/runbooks/rollback.md"}\`)`);
      mdLines.push("```text", r.tail || r.summary, "```");
    }
  }

  const mdPath = path.join(reportDir, `release_scorecard_tier${tier}_${stamp}.md`);
  const jsonPath = path.join(reportDir, `release_scorecard_tier${tier}_${stamp}.json`);
  fs.writeFileSync(mdPath, mdLines.join("\n"), "utf8");
  fs.writeFileSync(jsonPath, JSON.stringify(scorecardJson, null, 2), "utf8");
  const dashboardPath = writeStaticDashboardHtml(ROOT, reportDir, previewUrl);

  // Optional live push of Release Readiness scorecard into PME SPOR Console API (fail-open <= 2.2s)
  const pmeConsoleUrl = process.env.PME_CONSOLE_URL || "";
  if (pmeConsoleUrl && process.env.PME_OPERATOR_TOKEN) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2200);
      await fetch(`${pmeConsoleUrl.replace(/\/$/, "")}/api/ops/release-readiness/record`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.PME_OPERATOR_TOKEN}`
        },
        body: JSON.stringify({ tenantId: "ai-learning", ...scorecardJson }),
        signal: ctrl.signal
      });
      clearTimeout(timer);
    } catch (_) {}
  }

  console.log(`\n========================================================================`);
  console.log(`  VERDICT: ${verdict}  (${passedCount}/${results.length} passed)`);
  console.log(`  Scorecard : ${path.relative(ROOT, mdPath)}`);
  console.log(`  Visual GUI: ${path.relative(ROOT, dashboardPath)}`);
  if (incidentFile) console.log(`  PME Incidents: ${path.relative(ROOT, incidentFile)}`);
  console.log(`========================================================================\n`);

  process.exit(failedCount === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("Release runner crashed:", err);
  process.exit(1);
});
