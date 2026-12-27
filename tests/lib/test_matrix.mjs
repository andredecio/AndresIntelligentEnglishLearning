// tests/lib/test_matrix.mjs
// Dynamic Test Requirements & Traceability Matrix + Live Walkthrough HTML Renderer
// Scans every actual automated test suite so subtest names & line numbers NEVER drift,
// maps each subtest to a plain-English business requirement, exports TEST_REQUIREMENTS_MATRIX.md,
// and powers the live interactive walkthrough viewer at http://127.0.0.1:4177/vault/test-matrix.

import fs from "node:fs";
import path from "node:path";

export const SUITES_CATALOG = [
  {
    id: "T0-STATIC",
    tier: 0,
    domain: "Security & Quality Gates",
    color: "blue",
    title: "Static Quality, Syntax, Zero-Blur, Secret Guard & Living Docs Parity",
    businessPurpose: "Prevents broken JavaScript, leaked API keys, mobile GPU blur drains, technical jargon leaks, and out-of-sync User Manuals/Living Avatars from ever reaching Staging or Live.",
    relFile: "tests/regression/static_release_gates.test.mjs"
  },
  {
    id: "T0-BILLING",
    tier: 0,
    domain: "Billing & Profitability",
    color: "gold",
    title: "Pay-As-You-Go Margin, Stripe Security & Zero-Unbilled-AI Audit",
    businessPurpose: "Guarantees every AI, image, TTS, and search call earns net profit after Stripe/overhead fees, blocks open-redirect attacks, enforces the $10 minimum top-up floor, and audits for zero unbilled API calls.",
    relFile: "tests/regression/billing_transactions.test.mjs"
  },
  {
    id: "T0-CLASSROOM",
    tier: 0,
    domain: "Google Classroom & Grading",
    color: "teal",
    title: "Google Classroom Sync, 90/10 Weighted Grading & Roster Reconciliation",
    businessPurpose: "Verifies tamper-proof Classroom tokens, exact client/server 90/10 weighted grading (75% Core / 25% Games + 10% Order), gradebook syncing, offline beacons, and authoritative roster diffing.",
    relFile: "tests/regression/classroom_sync_e2e.test.mjs"
  },
  {
    id: "T0-INTAKE-CEFR",
    tier: 0,
    domain: "Google Classroom & Grading",
    color: "teal",
    title: "Year-Intake CEFR Auto-Grouping & Differentiate by Level",
    businessPurpose: "Ensures mixed-ability classes automatically group students by A0–C2 placement bands and assign private CEFR-calibrated lessons strictly to the matching students.",
    relFile: "tests/regression/intake_cefr_grouping.test.mjs"
  },
  {
    id: "T0-PEDAGOGY",
    tier: 0,
    domain: "Pedagogy & Student UX",
    color: "orange",
    title: "Word-Clearing Validator, Vocab Highlighting, TTS Sanitizer, A0 Pedagogy & GDPR Closure",
    businessPurpose: "Protects deep learning quality: real-time 3-sentence mastery checking, exact word-boundary highlighting (no 'her' inside 'Here'), icon-free British RP speech, A0 zero-jargon beginner boards, and UK GDPR erasure.",
    relFile: "tests/regression/word_clearing_and_puzzles.test.mjs"
  },
  {
    id: "T0-PLACEMENT",
    tier: 0,
    domain: "Pedagogy & Student UX",
    color: "orange",
    title: "Adaptive CEFR Level Check (A0–C2 Computer-Adaptive Testing)",
    businessPurpose: "Verifies that the free 2-minute Level Check drops absolute beginners gently to A0 without intimidating them and rapidly calibrates fluent C2 speakers in under 9 questions.",
    relFile: "tests/regression/adaptive_placement.test.mjs"
  },
  {
    id: "T0-YOUTUBE",
    tier: 0,
    domain: "YouTube & Media Sync",
    color: "blue",
    title: "YouTube Caption Sync, Non-Overlapping Clips & Supadata Cost Guard",
    businessPurpose: "Ensures YouTube video lessons slice cleanly on exact sentence boundaries with zero overlapping clips, bills Supadata lookups profitably, and alerts PME before monthly quotas run dry.",
    relFile: "tests/regression/youtube_transcript_sync.test.mjs"
  },
  {
    id: "T0-CHALLENGER",
    tier: 0,
    domain: "Adversarial & Anti-Abuse",
    color: "gold",
    title: "Adversarial Challenger Probes (Anti-Exploitation, Attempt-Decay & Budgets)",
    businessPurpose: "Tries to break our own system: tests Gmail alias self-referral exploits, disposable emails, payout thresholds, 50% High Master Creator gating, strict attempt-decay (True/False 0%), and media size budgets.",
    relFile: "tests/regression/wave1_challenger.test.mjs"
  },
  {
    id: "T0-MULTITIER",
    tier: 0,
    domain: "Billing & Commercial Exports",
    color: "gold",
    title: "Multi-Tier Top-Up Ladder ($1/$3/$5/$10/$25), FIFO Bucket, 5-Referral Master Creator & Clean Exports",
    businessPurpose: "Verifies the 5-tier top-up ladder, nearest-lower floor bracket mapping ($12->$10), purchase-order FIFO $1 Clone Pass bucket, automatic 5-paid-referral 50% Master Content Creator promotion, neutral vs. owned Dual QR attribution, Eco Print PDF, and PowerPoint-clean OpenXML .PPTX exports.",
    relFile: "tests/regression/multi_tier_topup_exports.test.mjs"
  },
  {
    id: "T0-UNIT",
    tier: 0,
    domain: "Core Platform Contracts",
    color: "blue",
    title: "Wave 1 Core Unit Suite (Tabs, Exports, Referrals & Telemetry)",
    businessPurpose: "Validates core lesson tab order, magazine-grade PDF/PowerPoint generation, referral profit-share splits, and fail-open telemetry bridges.",
    relFile: "tests/wave1_unit.test.mjs"
  },
  {
    id: "T0-ECOSYSTEM",
    tier: 0,
    domain: "Ecosystem & Governance",
    color: "teal",
    title: "Cross-Repo Acceptance Contracts (AI Learning / Marketing Engine / PME)",
    businessPurpose: "Guarantees branch safety, Marketing Engine subject-independence, PME SDK byte budgets, and strict cross-repo contract compatibility.",
    relFile: "tests/acceptance/program_acceptance.test.mjs"
  },
  {
    id: "T1-PREVIEW",
    tier: 1,
    domain: "Live Staging Verification",
    color: "orange",
    title: "Live Staging HTTP, Payload Sanitization, Functions & Arabic RTL Smoke",
    businessPurpose: "Hits the real live Staging deployment over HTTPS to confirm HTTP 200 across all entry pages, sanitized lesson payloads with zero leaked tokens, live Cloud Functions auth checks, and Arabic RTL rendering.",
    relFile: "tests/e2e/live_staging_smoke.mjs"
  }
];

const REQUIREMENT_EXPLANATIONS = [
  [/^GATE-1:/i, "Checks every frontend & backend ES-module file parses with zero syntax errors before deployment."],
  [/^GATE-2:/i, "Prevents GPU-draining frosted glass blurs in Layer 3 and bans slow runtime Tailwind CDN scripts."],
  [/^GATE-3:/i, "Ensures internal tech jargon like 'CDN' never leaks into teacher- or student-facing screens."],
  [/^GATE-4:/i, "Verifies all student session modules load the exact same soundEngine cache-buster version."],
  [/^GATE-5:/i, "Scans the codebase so no private keys, Stripe secrets, or Gemini API keys are ever hardcoded."],
  [/^GATE-6:/i, "Enforces strict media file size caps and confirms core documentation files remain present."],
  [/^GATE-7:/i, "Enforces 3-way Living Documentation parity across guide.html, StudioGuide, studioGuideAi, and live DOM selectors."],
  [/^BIZ-1:/i, "Proves every paid AI, image, TTS, and search call generates net profit above Google's raw bill."],
  [/^BIZ-2:/i, "Verifies pre-authorization holds include the 15% safety buffer and exact lesson platform fee."],
  [/^BIZ-3:/i, "Confirms Stripe currency conversion handles 2-decimal (USD/GBP/THB) and 0-decimal (JPY/KRW) currencies accurately."],
  [/^BIZ-4:/i, "Verifies 48-hour auto-top-up email confirmation links reject tampered or expired tokens."],
  [/^BIZ-5:/i, "Ensures Stripe checkout redirects only return to approved live or staging domains (blocking open redirects)."],
  [/^BIZ-6:/i, "Enforces the $10 minimum top-up floor and settled-funds-only credit rule inside stripePayments.js."],
  [/^BIZ-7:/i, "Audits every Cloud Function file so zero AI, image, or TTS calls ever bypass billingService.js."],
  [/^BIZ-8:/i, "Guarantees free promotional credits never generate cash referral commissions."],
  [/^GC-1:/i, "Verifies AES-256-GCM Classroom assignment tokens encrypt, decrypt, and reject any 1-character tampering."],
  [/^GC-2:/i, "Verifies signed unload beacons bind attemptId, studentUid, and lessonId to block cross-lesson replay."],
  [/^GC-3:/i, "Verifies exact client/server parity on 90/10 weighted grading (75% Core / 25% Games + 10% Order) and 60/40 acoustic blend."],
  [/^GC-4:/i, "Simulates full Google Classroom gradebook syncing, roster fallbacks, missing submissions, and expired OAuth tokens."],
  [/^GC-5:/i, "Verifies the beaconLessonProgress HTTP endpoint enforces CORS, POST method, and signed token verification."],
  [/^GC-6:/i, "Checks traffic-light Classroom reconciliation, offline OAuth refresh, 15-minute timeout sweeper, and offline Wi-Fi queue."],
  [/^GC-7:/i, "Verifies roster sync archives dropped Classroom students cleanly while restoring returning students' history."],
  [/^GC-8:/i, "Verifies Classroom roster students are pre-provisioned safely without overwriting existing teacher/admin roles."],
  [/^IG-1:/i, "Checks CEFR level normalization accepts A0–C2 case-insensitively and rejects invalid bands."],
  [/^IG-2:/i, "Verifies mixed-level class rosters summarize cleanly by placed CEFR band and unplaced students."],
  [/^IG-3:/i, "Verifies saving a student's placement band updates their roster record without duplicates."],
  [/^IG-4:/i, "Verifies private Classroom assignments target ONLY active students matching that CEFR level."],
  [/^IG-5:/i, "Verifies differentiating a lesson replaces its CEFR suffix cleanly without stacking duplicate tags."],
  [/^IG-6:/i, "Verifies A0 differentiated lessons automatically omit heavy grammar tabs while keeping full tabs for A1–C2."],
  [/^PED-1:/i, "Verifies the 3-sentence word-clearing validator accepts valid inflections (walked, bought, studying, reducing)."],
  [/^PED-2:/i, "Verifies missing keywords, spelling typos, broken auxiliaries, fragments, and gibberish are caught gently."],
  [/^PED-2B:/i, "Verifies real-world ESL grammar errors (like 'I enjoy to swim' or missing articles) are caught without false positives."],
  [/^PED-3:/i, "Verifies Wordsearch hint penalties, 3-letter click selection, and 8-direction ray highlighting contracts."],
  [/^PED-4:/i, "Verifies UK GDPR Section 6D account closure grace periods, community archiving, and statutory retention rules."],
  [/^PED-5:/i, "Verifies word-boundary vocab highlighting never falsely links 'her' inside 'Here' or 'us' inside 'uses'."],
  [/^PED-6:/i, "Verifies emoji icons and arrows are stripped before TTS so speakers never read 'bust in silhouette' or 'right arrow'."],
  [/^PED-7:/i, "Verifies A0 zero-jargon Listen & Repeat boards, beginner prompt rules, and Word-Panel avatar stop/intro-cap behavior."],
  [/^CAT-1:/i, "Verifies the adaptive Level Check bank holds 42 balanced items across A0–C2 and 3 language skills."],
  [/^CAT-2:/i, "Verifies an absolute beginner missing every question drops gently to A0 and finishes early at 7 questions."],
  [/^CAT-3:/i, "Verifies a true A0 learner places accurately at A0 and never encounters intimidating B1+ items."],
  [/^CAT-4:/i, "Verifies a fluent C2 learner ramps rapidly and confirms C2 cleanly within 9 questions."],
  [/^CAT-5:/i, "Verifies every intermediate band (A1, A2, B1, B2, C1) calibrates cleanly to its exact CEFR level."],
  [/^YT-1:/i, "Verifies modern YouTube Format 3 word-level captions parse cleanly, strip [Music], and clamp overlaps."],
  [/^YT-2:/i, "Verifies clean fallback to legacy YouTube Format 1 caption XML."],
  [/^YT-3:/i, "Verifies content-aware word snapping recovers from multi-second YouTube timestamp drift."],
  [/^YT-4:/i, "Verifies silent jumps over 40s are dropped so video clips end crisply at real speech stops."],
  [/^YT-5:/i, "Verifies Supadata transcript segments convert milliseconds cleanly and remove non-speech tags."],
  [/^YT-6:/i, "Verifies uncached Supadata lookups are billed with guaranteed positive net margin."],
  [/^YT-7:/i, "Verifies PME ops alerts trigger at 80% monthly Supadata quota (P2) and immediately on HTTP 401/402/429 (P1)."],
  [/^YT-8:/i, "Verifies video lesson clips and timed lines are strictly non-overlapping with zero repeated dialogue."],
  [/^1\.1 /i, "Stress-tests commissionable net profit against zero, negative, NaN, Infinity, and full promo-credit edge cases."],
  [/^1\.2 /i, "Verifies TopUpCostFactor overhead and promo-credit deductions inside computeUsageCost."],
  [/^1\.3 /i, "Blocks self-referrals across Gmail dots, +tags, googlemail aliases, and 15+ disposable email domains."],
  [/^1\.4 /i, "Verifies 14-day maturation, $1 wallet swap, $25 Stripe / $50 Wise payout floors, and 50% High Master Creator gating."],
  [/^2\.1 /i, "Confirms A0 hides heavy grammar tabs and g_comp -> k_gap_text -> l_true_false adjacency holds across A0–C2."],
  [/^2\.2 /i, "Verifies Unscramble strips punctuation and trailing-space dots cleanly so no stray period tiles appear."],
  [/^2\.3 /i, "Confirms recursive Word-Clearing caps strictly at Depth 4, sanitizes huge inputs, and protects $0 tier lessons."],
  [/^2\.4 /i, "Tests 90/10 grading boundaries, unopened 0%, tightened attempt decay (binary T/F 0%, 3+ choices 100/40/0), and 60/40 blend."],
  [/^2\.5 /i, "Tests all 49 (7×7) CEFR change pairs so teachers cannot accidentally downgrade a lesson below its Learning Point."],
  [/^3\.1 /i, "Verifies zero backdrop-filter/blur exists anywhere across Layer 3 student screens."],
  [/^3\.2 /i, "Enforces <= 1 MB budget on the waiting-eye MP4 and validates all 7 A0–C2 Starter Library JSON lessons."],
  [/^MT-1:/i, "Verifies all 5 top-up tiers ($1/$3/$5/$10/$25) exist and $1 Clone Pass explicitly includes PDF/Eco PDF/PPTX/Slides."],
  [/^MT-2:/i, "Verifies non-standard amounts map to the nearest lower bracket ($12->$10, $7->$5, $4->$3) and $2 is cleanly blocked."],
  [/^MT-3:/i, "Verifies $1 Clone Pass keeps 0% bonus and Give-$3/Get-$3 never double-stacks with Welcome Bonus."],
  [/^MT-4:/i, "Verifies purchase-order FIFO $1 Clone Pass bucket tracking and public library cloning are wired end-to-end."],
  [/^MT-5:/i, "Verifies Master Content Creator (50%) requires strictly 5 unique paid referrals (even $1) with anti-fraud deduplication."],
  [/^MT-6:/i, "Verifies Dual QR attribution stays neutral on Free Library lessons and embeds ?ref=<teacherUid> on owned/cloned lessons."],
  [/^MT-7:/i, "Verifies Eco Print PDF and PowerPoint-clean .PPTX pass strict OpenXML sanitization (0 phantom overrides, 0 dup IDs, 0 ahyp ext)."],
  [/^A1\./i, "Checks core lesson tab ordering, A0 simplification, and Unscramble punctuation rules."],
  [/^A2:/i, "Checks Word-Clearing depth cap and heuristic prefix/root/suffix extraction."],
  [/^A4\./i, "Checks smart CEFR-change Learning Point validation."],
  [/^A5:/i, "Checks zero-cost Placement Test scoring and Starter Library JSON schema."],
  [/^A6:/i, "Checks 90/10 auto-grading, sequential conformity, acoustic blending, and signed unload beacon tokens."],
  [/^A7:/i, "Generates real binary PDF and PowerPoint PPTX exports and checks file magic bytes and puzzle grids."],
  [/^A8:/i, "Checks net-profit separation, 10%/1% and 50% High Master Creator splits, anti-abuse, and account closure."],
  [/^A9:/i, "Checks telemetry and PME ecosystem bridge fail-open resilience and schema compliance."],
  [/^LIVE-1:/i, "Fetches all 11 live Staging HTML pages over HTTPS to confirm HTTP 200 and zero Tailwind CDN or blur."],
  [/^LIVE-2:/i, "Fetches the live Starter Library JSON over HTTPS and confirms all 7 A0–C2 lessons load cleanly."],
  [/^LIVE-3:/i, "Checks the live /api/lesson-payload endpoint strips private tokens/PII before serving student JSON."],
  [/^LIVE-4:/i, "Verifies live asia-east2 Cloud Functions reject unauthenticated or malformed calls cleanly."],
  [/^LIVE-5:/i, "Verifies PME runtime feature flags fail open gracefully when offline."],
  [/^LIVE-6:/i, "Runs a live headless Chrome check on Staging verifying console cleanliness, Arabic RTL, and zero 'CDN' text."]
];

function explainSubtest(name) {
  for (const [re, desc] of REQUIREMENT_EXPLANATIONS) {
    if (re.test(name)) return desc;
  }
  return "Verifies this automated contract passes without regression before release.";
}

function splitSubtestIdAndLabel(rawName) {
  const m = rawName.match(/^([A-Z0-9._-]+(?:\s*&\s*[A-Z0-9._-]+)?)\s*:\s*(.+)$/);
  if (m) return { code: m[1].trim(), title: m[2].trim() };
  const m2 = rawName.match(/^(\d+\.\d+)\s+(.+)$/);
  if (m2) return { code: `CH-${m2[1]}`, title: m2[2].trim() };
  return { code: "CHECK", title: rawName.trim() };
}

export function extractSubtestsFromFile(absPath) {
  if (!fs.existsSync(absPath)) return [];
  const lines = fs.readFileSync(absPath, "utf8").split(/\r?\n/);
  const out = [];
  lines.forEach((line, idx) => {
    const m = line.match(/^\s*test\(\s*(["'`])(.+?)\1/);
    if (!m) return;
    const rawName = m[2];
    const { code, title } = splitSubtestIdAndLabel(rawName);
    out.push({
      key: `${path.basename(absPath)}::${rawName}`,
      code,
      rawName,
      title,
      requirement: explainSubtest(rawName),
      line: idx + 1
    });
  });
  return out;
}

export function buildTestMatrix(rootDir) {
  let totalSubtests = 0;
  const suites = SUITES_CATALOG.map((s) => {
    const absPath = path.join(rootDir, s.relFile);
    const subtests = extractSubtestsFromFile(absPath).map((st, idx) => ({
      ...st,
      id: `${s.id}#${idx + 1}`,
      suiteId: s.id,
      relFile: s.relFile
    }));
    totalSubtests += subtests.length;
    return {
      ...s,
      exists: fs.existsSync(absPath),
      subtestCount: subtests.length,
      subtests
    };
  });
  return {
    generatedAt: new Date().toISOString(),
    suiteCount: suites.length,
    totalSubtests,
    suites
  };
}

export function buildTestRequirementsMarkdown(rootDir) {
  const matrix = buildTestMatrix(rootDir);
  const lines = [
    "# AI Learning — Automated Test Requirements & Traceability Matrix",
    "",
    `> **Auto-Synced From Live Test Suites:** \`${matrix.suiteCount}\` suites · **\`${matrix.totalSubtests}\` named subtests**  `,
    "> **Interactive Live Walkthrough Viewer:** `http://127.0.0.1:4177/vault/test-matrix` (watch every subtest below execute and light up green/red in real time!)",
    "",
    "---",
    ""
  ];
  for (const s of matrix.suites) {
    lines.push(`## ${s.id} — ${s.title} *(Tier ${s.tier} · ${s.domain})*`);
    lines.push(`- **File:** [\`${s.relFile}\`](../${s.relFile})`);
    lines.push(`- **Business Requirement:** ${s.businessPurpose}`);
    lines.push("");
    lines.push("| Subtest ID | Automated Test Name | Plain-English Requirement Checked | Source |");
    lines.push("| :--- | :--- | :--- | :--- |");
    for (const st of s.subtests) {
      const safeTitle = st.title.replace(/\|/g, "\\|");
      const safeReq = st.requirement.replace(/\|/g, "\\|");
      lines.push(`| \`${st.code}\` | ${safeTitle} | ${safeReq} | [L${st.line}](../${s.relFile}#L${st.line}) |`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function writeTestRequirementsMarkdown(rootDir) {
  const outPath = path.join(rootDir, "tests", "TEST_REQUIREMENTS_MATRIX.md");
  fs.writeFileSync(outPath, buildTestRequirementsMarkdown(rootDir), "utf8");
  return outPath;
}

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderTestMatrixHtml(matrix) {
  const domains = [...new Set(matrix.suites.map((s) => s.domain))];
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AI Learning — Automated Test Requirements &amp; Live Walkthrough Matrix</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, -apple-system, sans-serif;
      background: #040914;
      color: #f8fafc;
      line-height: 1.5;
      padding: 22px 18px 64px;
      background-image:
        radial-gradient(75% 40% at 50% 0%, rgba(56, 189, 248, 0.14), rgba(4, 9, 20, 0.96) 72%),
        url("/assets/marble-clean.webp");
      background-size: cover;
      background-attachment: fixed;
    }
    .wrap { max-width: 1280px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
    .hero {
      padding: 22px 24px; border-radius: 22px;
      background: rgba(7, 15, 34, 0.92); border: 1px solid rgba(56, 189, 248, 0.34);
      box-shadow: 0 20px 50px rgba(0,0,0,0.48);
      display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
    }
    .hero-left { display: flex; align-items: center; gap: 14px; }
    .hero-left img { width: 52px; height: 52px; border-radius: 50%; filter: drop-shadow(0 0 14px rgba(45, 212, 191, 0.6)); }
    .hero h1 { font-size: 23px; font-weight: 800; letter-spacing: -0.02em; }
    .hero p { font-size: 13.5px; color: #cbd5e1; margin-top: 2px; max-width: 720px; }
    .toolbar {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 14px 18px; border-radius: 18px;
      background: rgba(7, 15, 34, 0.90); border: 1px solid rgba(148, 163, 184, 0.22);
      position: sticky; top: 10px; z-index: 20;
    }
    .filters { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .input {
      background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(148, 163, 184, 0.3);
      color: #f8fafc; border-radius: 999px; padding: 7px 14px; font-size: 13px; min-width: 210px;
    }
    .sel {
      background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(148, 163, 184, 0.3);
      color: #f8fafc; border-radius: 999px; padding: 7px 12px; font-size: 12.5px;
    }
    .btn {
      display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 999px;
      font-size: 12.8px; font-weight: 700; cursor: pointer; text-decoration: none; color: #fff;
      background: linear-gradient(90deg, #0284c7, #0d9488); border: 1px solid rgba(186, 230, 253, 0.5);
      transition: transform 0.12s ease, filter 0.15s ease;
    }
    .btn:hover:not(:disabled) { transform: translateY(-1px); filter: brightness(1.08); }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn.secondary { background: rgba(255,255,255,0.07); border-color: rgba(255,255,255,0.22); color: #e2e8f0; }
    .btn.gold { background: linear-gradient(90deg, #d97706, #ca8a04); border-color: rgba(254, 240, 138, 0.5); }
    .btn.sm { padding: 5px 12px; font-size: 11.8px; }
    .live-banner {
      display: none; padding: 14px 18px; border-radius: 18px;
      background: rgba(12, 24, 48, 0.94); border: 1px solid rgba(56, 189, 248, 0.45);
      flex-direction: column; gap: 10px;
    }
    .live-banner.show { display: flex; }
    .live-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .prog-track { width: 100%; height: 9px; border-radius: 999px; background: rgba(148, 163, 184, 0.18); overflow: hidden; }
    .prog-fill { height: 100%; width: 0%; background: linear-gradient(90deg, #38bdf8, #2dd4bf, #fb923c, #facc15); transition: width 0.25s ease; }
    .suite {
      background: rgba(7, 15, 34, 0.90); border: 1px solid rgba(125, 211, 252, 0.22);
      border-radius: 20px; padding: 18px 20px; display: flex; flex-direction: column; gap: 12px;
    }
    .suite.active-suite { border-color: rgba(56, 189, 248, 0.75); box-shadow: 0 0 28px rgba(56, 189, 248, 0.18); }
    .suite-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
    .suite-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
    .pill {
      display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 800;
      letter-spacing: 0.06em; text-transform: uppercase;
    }
    .p-blue { background: rgba(56,189,248,0.16); border: 1px solid #38bdf8; color: #7dd3fc; }
    .p-teal { background: rgba(45,212,191,0.16); border: 1px solid #2dd4bf; color: #5eead4; }
    .p-orange { background: rgba(251,146,60,0.16); border: 1px solid #fb923c; color: #fdba74; }
    .p-gold { background: rgba(250,204,21,0.16); border: 1px solid #facc15; color: #fde047; }
    .suite h2 { font-size: 17px; font-weight: 800; color: #fff; }
    .suite-purpose { font-size: 13px; color: #cbd5e1; margin-top: 3px; }
    .suite-file { font-size: 11.5px; color: #94a3b8; font-family: ui-monospace, Consolas, monospace; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th {
      text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em;
      color: #94a3b8; padding: 8px 10px; border-bottom: 1px solid rgba(148, 163, 184, 0.22);
    }
    td { padding: 10px; border-bottom: 1px solid rgba(148, 163, 184, 0.10); vertical-align: top; }
    tr.sub-row { transition: background-color 0.2s ease; }
    tr.sub-row.st-running { background: rgba(56, 189, 248, 0.14); }
    tr.sub-row.st-pass { background: rgba(16, 185, 129, 0.10); }
    tr.sub-row.st-fail { background: rgba(244, 63, 94, 0.14); }
    .status-badge {
      display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px;
      font-size: 11.5px; font-weight: 700; white-space: nowrap;
      background: rgba(148,163,184,0.14); color: #cbd5e1; border: 1px solid rgba(148,163,184,0.28);
    }
    .st-running .status-badge { background: rgba(56,189,248,0.22); color: #bae6fd; border-color: #38bdf8; }
    .st-pass .status-badge { background: rgba(16,185,129,0.22); color: #a7f3d0; border-color: #34d399; }
    .st-fail .status-badge { background: rgba(244,63,94,0.22); color: #fecdd3; border-color: #fb7185; }
    .code-tag {
      font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; font-weight: 700;
      color: #7dd3fc; background: rgba(15,23,42,0.85); border: 1px solid rgba(56,189,248,0.3);
      padding: 2px 7px; border-radius: 7px; white-space: nowrap;
    }
    .req-text { color: #e2e8f0; }
    .sub-title { color: #94a3b8; font-size: 12px; margin-top: 3px; }
    .err-box {
      margin-top: 6px; padding: 8px 10px; border-radius: 10px;
      background: rgba(127, 29, 29, 0.45); border: 1px solid rgba(251, 113, 133, 0.45);
      color: #fecdd3; font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; white-space: pre-wrap;
    }
    abbr { text-decoration: underline dotted; text-underline-offset: 2px; cursor: help; }
    @media (max-width: 780px) {
      th:nth-child(4), td:nth-child(4) { display: none; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="hero">
      <div class="hero-left">
        <img src="/assets/brand/eye-open.webp" alt="AI Learning Eye" />
        <div>
          <h1>Automated Test Requirements &amp; Live Walkthrough Matrix</h1>
          <p>Every automated test requirement mapped 1-to-1 to its real test code (<strong>${matrix.suiteCount} suites · ${matrix.totalSubtests} named subtests</strong>). Click <strong>Walk Through All Tier 0 Subtests Live</strong> or run any individual suite to watch each check light up in real time.</p>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a class="btn secondary" href="/vault">← Founder Vault</a>
        <a class="btn secondary" href="/">Command Hub ↗</a>
        <a class="btn secondary" href="/api/test-matrix/markdown" target="_blank" rel="noopener">Markdown Spec ↗</a>
      </div>
    </section>

    <section class="toolbar">
      <div class="filters">
        <input id="searchInput" class="input" type="search" placeholder="Search requirement, ID, or test…" />
        <select id="tierFilter" class="sel" aria-label="Filter by Tier">
          <option value="all">All Tiers</option>
          <option value="0">Tier 0 · Local Automated ($0)</option>
          <option value="1">Tier 1 · Live Staging Smoke</option>
        </select>
        <select id="domainFilter" class="sel" aria-label="Filter by Domain">
          <option value="all">All Domains</option>
          ${domains.map((d) => `<option value="${escHtml(d)}">${escHtml(d)}</option>`).join("")}
        </select>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:#cbd5e1;cursor:pointer;">
          <input id="autoFollowChk" type="checkbox" checked /> Auto-follow active check
        </label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="runTier0Btn" class="btn" type="button">▶ Walk Through All Tier 0 Live</button>
        <button id="runAllBtn" class="btn gold" type="button">▶ Walk Through Tier 0 + Live Staging</button>
      </div>
    </section>

    <section id="liveBanner" class="live-banner">
      <div class="live-top">
        <div>
          <strong id="liveHeadline" style="font-size:14.5px;color:#fff;">Ready</strong>
          <div id="liveSubline" style="font-size:12.5px;color:#94a3b8;">Click any Run button to watch each subtest execute live.</div>
        </div>
        <div id="liveCounts" style="font-size:13px;font-weight:700;color:#7dd3fc;"></div>
      </div>
      <div class="prog-track"><div id="liveProgFill" class="prog-fill"></div></div>
    </section>

    <div id="suitesRoot">
      ${matrix.suites.map((s) => `
        <section class="suite" data-suite="${escHtml(s.id)}" data-tier="${s.tier}" data-domain="${escHtml(s.domain)}">
          <div class="suite-head">
            <div>
              <div class="suite-meta">
                <span class="pill p-${escHtml(s.color)}">${escHtml(s.id)}</span>
                <span class="pill p-${s.tier === 0 ? "teal" : "orange"}">Tier ${s.tier}</span>
                <span class="pill p-blue">${escHtml(s.domain)}</span>
                <span class="suite-count" style="font-size:12px;color:#94a3b8;">${s.subtestCount} subtests</span>
              </div>
              <h2>${escHtml(s.title)}</h2>
              <p class="suite-purpose">${escHtml(s.businessPurpose)}</p>
              <div class="suite-file">${escHtml(s.relFile)}</div>
            </div>
            <button type="button" class="btn sm secondary run-suite-btn" data-run-suite="${escHtml(s.id)}">▶ Walk Through Suite</button>
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:105px;">ID</th>
                <th>Business Requirement &amp; Automated Test Name</th>
                <th style="width:140px;">Live Status</th>
                <th style="width:76px;">Line</th>
              </tr>
            </thead>
            <tbody>
              ${s.subtests.map((st) => `
                <tr class="sub-row" data-sub-key="${escHtml(st.key)}" data-suite-id="${escHtml(s.id)}" data-search="${escHtml((st.code + " " + st.rawName + " " + st.requirement + " " + s.id + " " + s.domain).toLowerCase())}">
                  <td><span class="code-tag">${escHtml(st.code)}</span></td>
                  <td>
                    <div class="req-text">${escHtml(st.requirement)}</div>
                    <div class="sub-title">${escHtml(st.title)}</div>
                    <div class="err-slot"></div>
                  </td>
                  <td><span class="status-badge">○ Waiting</span></td>
                  <td style="font-family:ui-monospace,Consolas,monospace;font-size:11.5px;color:#94a3b8;">L${st.line}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </section>
      `).join("")}
    </div>
  </div>

  <script>
    const searchInput = document.getElementById("searchInput");
    const tierFilter = document.getElementById("tierFilter");
    const domainFilter = document.getElementById("domainFilter");
    const autoFollowChk = document.getElementById("autoFollowChk");
    const runTier0Btn = document.getElementById("runTier0Btn");
    const runAllBtn = document.getElementById("runAllBtn");
    const liveBanner = document.getElementById("liveBanner");
    const liveHeadline = document.getElementById("liveHeadline");
    const liveSubline = document.getElementById("liveSubline");
    const liveCounts = document.getElementById("liveCounts");
    const liveProgFill = document.getElementById("liveProgFill");
    let pollTimer = null;
    let lastScrolledKey = "";

    function applyFilters() {
      const q = (searchInput.value || "").trim().toLowerCase();
      const tier = tierFilter.value;
      const dom = domainFilter.value;
      document.querySelectorAll(".suite").forEach((sec) => {
        const tierOk = tier === "all" || sec.dataset.tier === tier;
        const domOk = dom === "all" || sec.dataset.domain === dom;
        let visibleRows = 0;
        sec.querySelectorAll(".sub-row").forEach((tr) => {
          const match = !q || (tr.dataset.search || "").includes(q);
          tr.style.display = (tierOk && domOk && match) ? "" : "none";
          if (tierOk && domOk && match) visibleRows++;
        });
        sec.style.display = (tierOk && domOk && visibleRows > 0) ? "" : "none";
      });
    }
    searchInput.addEventListener("input", applyFilters);
    tierFilter.addEventListener("change", applyFilters);
    domainFilter.addEventListener("change", applyFilters);

    function renderRunnerState(run) {
      if (!run || !run.status || run.status === "idle") return;
      liveBanner.classList.add("show");
      const busy = run.status === "running";
      runTier0Btn.disabled = busy;
      runAllBtn.disabled = busy;
      document.querySelectorAll(".run-suite-btn").forEach((b) => { b.disabled = busy; });

      const total = Math.max(1, run.totalPlanned || 1);
      const done = (run.passedCount || 0) + (run.failedCount || 0);
      const pct = Math.min(100, Math.round((done / total) * 100));
      liveProgFill.style.width = pct + "%";
      liveHeadline.textContent = busy
        ? "⏳ Walking through: " + (run.activeSuiteTitle || run.activeSuiteId || "Automated Suites")
        : (run.failedCount === 0 ? "✅ Walkthrough Complete — 100% PASS" : "⚠️ Walkthrough Complete — " + run.failedCount + " Failure(s)");
      liveSubline.textContent = busy
        ? ("Currently checking suite " + (run.activeSuiteId || "") + " (" + done + " / " + total + " subtests verified)")
        : ("Finished in " + ((run.durationMs || 0) / 1000).toFixed(1) + "s · " + (run.passedCount || 0) + " passed, " + (run.failedCount || 0) + " failed");
      liveCounts.textContent = "✅ " + (run.passedCount || 0) + "  ·  ❌ " + (run.failedCount || 0) + "  ·  " + pct + "%";

      document.querySelectorAll(".suite").forEach((sec) => {
        sec.classList.toggle("active-suite", busy && sec.dataset.suite === run.activeSuiteId);
      });

      const results = run.subtestResults || {};
      let activeRow = null;
      document.querySelectorAll(".sub-row").forEach((tr) => {
        const key = tr.dataset.subKey;
        const r = results[key];
        tr.classList.remove("st-running", "st-pass", "st-fail");
        const badge = tr.querySelector(".status-badge");
        const errSlot = tr.querySelector(".err-slot");
        if (!r) {
          if (busy && tr.dataset.suiteId === run.activeSuiteId) {
            tr.classList.add("st-running");
            badge.textContent = "⏳ Checking…";
            if (!activeRow) activeRow = tr;
          } else {
            badge.textContent = "○ Waiting";
          }
          errSlot.innerHTML = "";
          return;
        }
        if (r.status === "pass") {
          tr.classList.add("st-pass");
          badge.textContent = "✅ PASS" + (r.durationMs != null ? " (" + Math.round(r.durationMs) + "ms)" : "");
          errSlot.innerHTML = "";
        } else if (r.status === "fail") {
          tr.classList.add("st-fail");
          badge.textContent = "❌ FAIL";
          errSlot.innerHTML = r.error ? '<div class="err-box"></div>' : "";
          if (r.error) errSlot.querySelector(".err-box").textContent = r.error;
        } else {
          tr.classList.add("st-running");
          badge.textContent = "⏳ Checking…";
          activeRow = tr;
        }
      });

      if (busy && autoFollowChk.checked) {
        const target = activeRow || document.querySelector(".suite.active-suite");
        const scrollKey = target ? (target.dataset.subKey || target.dataset.suite || "") : "";
        if (target && scrollKey && scrollKey !== lastScrolledKey) {
          lastScrolledKey = scrollKey;
          target.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
      if (!busy && pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }

    async function pollState() {
      try {
        const r = await fetch("/api/test-matrix", { cache: "no-store" });
        const d = await r.json();
        if (d?.runner) renderRunnerState(d.runner);
      } catch (_) {}
    }

    async function triggerRun(mode) {
      lastScrolledKey = "";
      try {
        const r = await fetch("/api/test-matrix/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(mode)
        });
        const d = await r.json();
        if (d?.runner) renderRunnerState(d.runner);
        if (!pollTimer) pollTimer = setInterval(pollState, 650);
      } catch (err) {
        alert("Failed to start walkthrough: " + err.message);
      }
    }

    runTier0Btn.addEventListener("click", () => triggerRun({ tier: 0 }));
    runAllBtn.addEventListener("click", () => triggerRun({ tier: 1 }));
    document.querySelectorAll(".run-suite-btn").forEach((btn) => {
      btn.addEventListener("click", () => triggerRun({ suiteId: btn.dataset.runSuite }));
    });

    pollState().then(() => {
      if (runTier0Btn.disabled && !pollTimer) pollTimer = setInterval(pollState, 650);
    });
  </script>
</body>
</html>`;
}
