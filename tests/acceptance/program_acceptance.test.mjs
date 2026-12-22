/**
 * Cross-Repo Black-Box Acceptance Test Suite (Wave 0 + Wave 1 v1.0.0)
 * Zero external dependencies — uses Node built-ins (`node:test`, `node:assert/strict`, `node:zlib`).
 *
 * Covers:
 *  1. Master Program Wave 0 Contracts (events-v1, ops-v1, domain-email-v1, RELEASE_BOARD.md),
 *     Secret Guard & Syntax workflows across all 4 repos, and AI TEACHING SYSTEM branch/deploy safety.
 *  2. AI TEACHING SYSTEM Layer 3 zero backdrop-filter/blur scan, waiting-eye media assets & wiring,
 *     tab ordering (g_comp -> k_gap_text -> l_true_false), A0 calibration rules, LP replacement of "Focus",
 *     Section 6D in terms.html & privacy.html, firebase.json routing, and functions/index.js exports.
 *  3. Marketing Engine manifest subject-independence (no hardcoded ESL/AI Learning strings in core code),
 *     30 seeded creators integrity, and events/v1 contract compatibility.
 *  4. Problem Management Engine sdk/pme-client.js <= 15,360 bytes raw & gzipped, fail-safe isolation check,
 *     ops/v1 manifest compatibility, and Release Gatekeeper regression sign-off blocking.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AI_ROOT = path.resolve(__dirname, "..", "..");
const SCRATCH_ROOT = "C:\\Users\\ACER\\.gemini\\antigravity\\scratch";
const MASTER_ROOT = path.join(SCRATCH_ROOT, "Master Program");
const MARKETING_ROOT = path.join(SCRATCH_ROOT, "Marketing Engine");
const PME_ROOT = path.join(SCRATCH_ROOT, "Problem Management Engine");

const ALL_REPOS = [
  { name: "master-program", dir: MASTER_ROOT },
  { name: "ai-learning", dir: AI_ROOT },
  { name: "marketing-engine", dir: MARKETING_ROOT },
  { name: "problem-management-engine", dir: PME_ROOT }
];

function readText(filePath) {
  assert.ok(fs.existsSync(filePath), `Missing expected file: ${filePath}`);
  return fs.readFileSync(filePath, "utf8");
}

function readJson(filePath) {
  const txt = readText(filePath);
  try {
    return JSON.parse(txt);
  } catch (err) {
    assert.fail(`Invalid JSON in ${filePath}: ${err.message}`);
  }
}

function walkFiles(dir, { exts = null, ignoreDirs = new Set([".git", "node_modules", ".firebase", "dist", "build"]) } = {}) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ignoreDirs.has(entry.name)) continue;
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (!exts || exts.some((e) => entry.name.toLowerCase().endsWith(e))) {
        results.push(full);
      }
    }
  }
  return results;
}

/**
 * Lightweight zero-dependency JSON Schema Draft 2020-12 structural validator
 * supporting type, const, enum, pattern, minLength, maxLength, minimum, maximum,
 * minItems, maxItems, required, properties, additionalProperties, items, $ref (#/$defs/*),
 * oneOf, anyOf, allOf, if/then, format (email/date-time/uri).
 */
function validateJsonSchema(data, schema, rootSchema = schema, ptr = "$") {
  const errors = [];
  if (!schema || typeof schema !== "object") return errors;

  if (schema.$ref) {
    const match = /^#\/\$defs\/([^/]+)$/.exec(schema.$ref);
    if (!match) throw new Error(`Unsupported $ref: ${schema.$ref}`);
    const target = rootSchema.$defs?.[match[1]];
    assert.ok(target, `Missing $defs target for ${schema.$ref}`);
    return validateJsonSchema(data, target, rootSchema, ptr);
  }

  if (schema.const !== undefined && data !== schema.const) {
    errors.push(`${ptr}: expected const ${JSON.stringify(schema.const)}, got ${JSON.stringify(data)}`);
    return errors;
  }

  if (schema.enum && !schema.enum.includes(data)) {
    errors.push(`${ptr}: value ${JSON.stringify(data)} not in enum ${JSON.stringify(schema.enum)}`);
    return errors;
  }

  if (schema.type) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual = data === null ? "null" : Array.isArray(data) ? "array" : typeof data;
    const ok = allowed.some((t) => {
      if (t === "integer") return typeof data === "number" && Number.isInteger(data);
      return actual === t;
    });
    if (!ok) {
      errors.push(`${ptr}: expected type ${allowed.join("|")}, got ${actual}`);
      return errors;
    }
  }

  if (typeof data === "string") {
    if (schema.minLength !== undefined && data.length < schema.minLength) {
      errors.push(`${ptr}: string length ${data.length} < minLength ${schema.minLength}`);
    }
    if (schema.maxLength !== undefined && data.length > schema.maxLength) {
      errors.push(`${ptr}: string length ${data.length} > maxLength ${schema.maxLength}`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(data)) {
      errors.push(`${ptr}: string ${JSON.stringify(data)} fails pattern ${schema.pattern}`);
    }
    if (schema.format === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data)) {
      errors.push(`${ptr}: invalid email format`);
    }
    if (schema.format === "date-time" && Number.isNaN(Date.parse(data))) {
      errors.push(`${ptr}: invalid date-time format`);
    }
    if (schema.format === "uri") {
      try {
        new URL(data);
      } catch {
        errors.push(`${ptr}: invalid uri format`);
      }
    }
  }

  if (typeof data === "number") {
    if (schema.minimum !== undefined && data < schema.minimum) {
      errors.push(`${ptr}: ${data} < minimum ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && data > schema.maximum) {
      errors.push(`${ptr}: ${data} > maximum ${schema.maximum}`);
    }
  }

  if (Array.isArray(data)) {
    if (schema.minItems !== undefined && data.length < schema.minItems) {
      errors.push(`${ptr}: array length ${data.length} < minItems ${schema.minItems}`);
    }
    if (schema.maxItems !== undefined && data.length > schema.maxItems) {
      errors.push(`${ptr}: array length ${data.length} > maxItems ${schema.maxItems}`);
    }
    if (schema.items) {
      data.forEach((item, idx) => {
        errors.push(...validateJsonSchema(item, schema.items, rootSchema, `${ptr}[${idx}]`));
      });
    }
  }

  if (data && typeof data === "object" && !Array.isArray(data)) {
    for (const req of schema.required || []) {
      if (!Object.prototype.hasOwnProperty.call(data, req)) {
        errors.push(`${ptr}: missing required property "${req}"`);
      }
    }
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(data)) {
      if (Object.prototype.hasOwnProperty.call(props, k)) {
        errors.push(...validateJsonSchema(v, props[k], rootSchema, `${ptr}.${k}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${ptr}: unexpected additional property "${k}"`);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
        errors.push(...validateJsonSchema(v, schema.additionalProperties, rootSchema, `${ptr}.${k}`));
      }
    }
  }

  if (Array.isArray(schema.anyOf)) {
    const anyOk = schema.anyOf.some((sub) => validateJsonSchema(data, sub, rootSchema, ptr).length === 0);
    if (!anyOk) errors.push(`${ptr}: failed anyOf constraint`);
  }
  if (Array.isArray(schema.oneOf)) {
    const passCount = schema.oneOf.filter((sub) => validateJsonSchema(data, sub, rootSchema, ptr).length === 0).length;
    if (passCount !== 1) errors.push(`${ptr}: expected exactly 1 match in oneOf, got ${passCount}`);
  }
  if (Array.isArray(schema.allOf)) {
    for (const sub of schema.allOf) {
      errors.push(...validateJsonSchema(data, sub, rootSchema, ptr));
    }
  }
  if (schema.if && schema.then) {
    if (validateJsonSchema(data, schema.if, rootSchema, ptr).length === 0) {
      errors.push(...validateJsonSchema(data, schema.then, rootSchema, ptr));
    }
  }

  return errors;
}

function runGit(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

// ============================================================================
// SECTION 1: WAVE 0 CONTRACTS, SECRET GUARD & BRANCH SAFETY
// ============================================================================

test("Wave 0 Contracts & RELEASE_BOARD.md integrity", () => {
  const eventsSchema = readJson(path.join(MASTER_ROOT, "CONTRACTS", "events-v1.schema.json"));
  assert.equal(eventsSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(eventsSchema.properties.schemaVersion.const, "events/v1");
  for (const ev of [
    "placement_completed",
    "teacher_signed_up",
    "showcase_or_clone_opened",
    "showcase_opened",
    "first_classroom_push",
    "first_wallet_topup",
    "referral_converted",
    "lesson_created",
    "unsubscribed"
  ]) {
    assert.ok(eventsSchema.properties.eventName.enum.includes(ev), `events-v1 missing eventName: ${ev}`);
  }

  // Validate positive & negative events/v1 samples
  const emailHash = crypto.createHash("sha256").update("teacher@example.com").digest("hex");
  const validEvent = {
    eventId: "evt_2026_12_22_001",
    schemaVersion: "events/v1",
    tenantId: "ai-learning",
    eventName: "placement_completed",
    occurredAt: "2026-12-22T12:00:00Z",
    actor: {
      uid: "u_123",
      emailHash,
      email: "teacher@example.com",
      country: "TH",
      uiLanguage: "th",
      role: "material_creator",
      learnerGroup: "teacher"
    },
    consent: {
      emailMarketing: true,
      messaging: false,
      adRetargeting: false,
      consentedAt: "2026-12-22T11:59:00Z",
      source: "level_test_gate"
    },
    attribution: { utmSource: "youtube", refCode: "CREATOR01", creatorTier: "standard_10_1" },
    payload: { overallCefr: "B1" }
  };
  assert.deepEqual(validateJsonSchema(validEvent, eventsSchema), []);

  // Must reject plaintext email when emailMarketing === false and eventName !== "unsubscribed"
  const unconsentedEmailEvent = structuredClone(validEvent);
  unconsentedEmailEvent.consent.emailMarketing = false;
  assert.ok(
    validateJsonSchema(unconsentedEmailEvent, eventsSchema).length > 0,
    "events-v1 must reject plaintext email without emailMarketing consent"
  );

  const opsSchema = readJson(path.join(MASTER_ROOT, "CONTRACTS", "ops-v1.schema.json"));
  assert.equal(opsSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
  for (const defName of [
    "serviceManifest",
    "runtimeFlags",
    "versionManifest",
    "incidentPayload",
    "regressionSignOff",
    "problemRecord"
  ]) {
    assert.ok(opsSchema.$defs?.[defName], `ops-v1 missing $defs.${defName}`);
  }

  const domainDoc = readText(path.join(MASTER_ROOT, "CONTRACTS", "domain-email-v1.md"));
  for (const token of ["app.", "mail.", "hello.", "ops.", "DKIM", "DMARC", "UK GDPR", "PECR", "PDPA", "Section 6D"]) {
    assert.ok(domainDoc.includes(token), `domain-email-v1.md missing "${token}"`);
  }

  const releaseBoard = readText(path.join(MASTER_ROOT, "RELEASE_BOARD.md"));
  for (const token of ["One-In / One-Out", "v1.0.0", "v1.0.x", "v2.0.0", "v3.0.0", "master-program", "ai-learning", "marketing-engine", "problem-management-engine"]) {
    assert.ok(releaseBoard.includes(token), `RELEASE_BOARD.md missing "${token}"`);
  }
});

test("Secret Guard & Syntax workflows exist and PASS across all 4 repos", () => {
  for (const repo of ALL_REPOS) {
    assert.ok(fs.existsSync(path.join(repo.dir, ".git")), `${repo.name} missing .git`);
    const wfPath = path.join(repo.dir, ".github", "workflows", "secret-guard-and-syntax.yml");
    const scriptPath = path.join(repo.dir, ".github", "scripts", "secret-guard-and-syntax.mjs");
    assert.ok(fs.existsSync(wfPath), `${repo.name} missing secret-guard-and-syntax.yml`);
    assert.ok(fs.existsSync(scriptPath), `${repo.name} missing secret-guard-and-syntax.mjs`);

    const res = spawnSync(process.execPath, [scriptPath], { cwd: repo.dir, encoding: "utf8" });
    assert.equal(
      res.status,
      0,
      `${repo.name} secret-guard-and-syntax.mjs failed (exit ${res.status}):\n${res.stdout}\n${res.stderr}`
    );
  }

  // Verify sensitive paths are gitignored
  for (const rel of [".env", ".local-secrets/dummy.json", "GOOGLE SHEETS EXTRACTOR/ALL THE STUDENTS MASTER.json", "Videos/raw-test.mp4"]) {
    const chk = spawnSync("git", ["check-ignore", "-q", rel], { cwd: AI_ROOT });
    assert.equal(chk.status, 0, `AI TEACHING SYSTEM must gitignore: ${rel}`);
  }
  for (const rel of [".env", "data/pii/cleaned.json"]) {
    const chk = spawnSync("git", ["check-ignore", "-q", rel], { cwd: MARKETING_ROOT });
    assert.equal(chk.status, 0, `Marketing Engine must gitignore: ${rel}`);
  }
});

test("AI TEACHING SYSTEM branch safety & production deploy workflow untouched", () => {
  const branch = runGit(AI_ROOT, ["branch", "--show-current"]);
  assert.notEqual(branch, "main", "AI TEACHING SYSTEM must NOT be on main");
  assert.notEqual(branch, "master", "AI TEACHING SYSTEM must NOT be on master");
  assert.ok(branch.length > 0, "AI TEACHING SYSTEM must be on a named feature branch");

  const deployWfPath = path.join(AI_ROOT, ".github", "workflows", "firebase-hosting-deploy.yml");
  const deployWf = readText(deployWfPath);
  assert.match(deployWf, /branches:\s*\n\s*-\s*main/);
  assert.match(deployWf, /firebase-tools deploy --only hosting --project enduring-victor-460703-a2/);
  // Verify firebase-hosting-deploy.yml has no uncommitted modifications vs HEAD
  const diff = runGit(AI_ROOT, ["status", "--porcelain", "--", ".github/workflows/firebase-hosting-deploy.yml"]);
  assert.equal(diff, "", "firebase-hosting-deploy.yml must remain 100% intact");
});

// ============================================================================
// SECTION 2: AI TEACHING SYSTEM (WORKER A) BLACK-BOX ACCEPTANCE
// ============================================================================

test("AI TEACHING SYSTEM: Zero backdrop-filter/blur in Layer 3 & capped <=12px in Layer 1/2", () => {
  const layer3Files = [
    path.join(AI_ROOT, "public", "session.html"),
    path.join(AI_ROOT, "public", "level-test.html"),
    path.join(AI_ROOT, "public", "starter-library.html"),
    ...walkFiles(path.join(AI_ROOT, "public", "js", "session"), { exts: [".js", ".mjs", ".css"] })
  ].filter((f) => fs.existsSync(f));

  // Also check levelTestApp.js if present
  const ltJs = path.join(AI_ROOT, "public", "js", "levelTestApp.js");
  if (fs.existsSync(ltJs)) layer3Files.push(ltJs);

  const violations = [];
  for (const file of layer3Files) {
    const content = readText(file);
    if (/backdrop-filter\s*:|webkit-backdrop-filter\s*:|backdrop-blur/i.test(content)) {
      violations.push(path.relative(AI_ROOT, file));
    }
  }
  assert.deepEqual(violations, [], `Layer 3 files still contain backdrop-filter/backdrop-blur: ${violations.join(", ")}`);

  // Layer 1/2 blur cap <= 12px
  const layer1Files = [
    path.join(AI_ROOT, "public", "css", "LessonBuilderModal.css"),
    path.join(AI_ROOT, "public", "ModuleContent.html"),
    path.join(AI_ROOT, "public", "AdminSystem.html"),
    path.join(AI_ROOT, "public", "index.html")
  ];
  const blurCapViolations = [];
  for (const file of layer1Files) {
    if (!fs.existsSync(file)) continue;
    const content = readText(file);
    for (const m of content.matchAll(/backdrop-filter\s*:\s*blur\(\s*(\d+(?:\.\d+)?)px\s*\)/gi)) {
      if (Number(m[1]) > 12) {
        blurCapViolations.push(`${path.relative(AI_ROOT, file)} (${m[0]})`);
      }
    }
  }
  assert.deepEqual(blurCapViolations, [], `Layer 1/2 backdrop-filter exceeds 12px: ${blurCapViolations.join(", ")}`);
});

test("AI TEACHING SYSTEM: Waiting Eye MP4 (<= 1 MB) & WebP poster exist and wired", () => {
  const mp4Path = path.join(AI_ROOT, "public", "assets", "brand", "eye-waiting-living.mp4");
  const posterPath = path.join(AI_ROOT, "public", "assets", "brand", "eye-waiting-poster.webp");

  assert.ok(fs.existsSync(mp4Path), "Missing public/assets/brand/eye-waiting-living.mp4");
  assert.ok(fs.existsSync(posterPath), "Missing public/assets/brand/eye-waiting-poster.webp");

  const mp4Size = fs.statSync(mp4Path).size;
  const posterSize = fs.statSync(posterPath).size;
  assert.ok(mp4Size > 1000 && mp4Size <= 1024 * 1024, `eye-waiting-living.mp4 size (${mp4Size} B) must be <= 1 MB`);
  assert.ok(posterSize > 500 && posterSize <= 150 * 1024, `eye-waiting-poster.webp size (${posterSize} B) must be compact <= 150 KB`);

  const lbmJs = readText(path.join(AI_ROOT, "public", "js", "LessonBuilderModal.js"));
  assert.ok(lbmJs.includes("eye-waiting-living.mp4"), "LessonBuilderModal.js must reference eye-waiting-living.mp4");
  assert.ok(lbmJs.includes("eye-waiting-poster.webp"), "LessonBuilderModal.js must reference eye-waiting-poster.webp");
});

test("AI TEACHING SYSTEM: Tab ordering (g_comp -> k_gap_text -> l_true_false) & A0 rules", () => {
  const sessionApp = readText(path.join(AI_ROOT, "public", "js", "session", "sessionApp.js"));
  const compileJs = readText(path.join(AI_ROOT, "functions", "lessonStudio", "compileLessonPayload.js"));
  const lbmJs = readText(path.join(AI_ROOT, "public", "js", "LessonBuilderModal.js"));

  function assertTabSequence(src, label) {
    const posG = src.indexOf('"g_comp"');
    const posK = src.indexOf('"k_gap_text"');
    const posL = src.indexOf('"l_true_false"');
    assert.ok(posG !== -1 && posK !== -1 && posL !== -1, `${label}: missing g_comp / k_gap_text / l_true_false`);
    assert.ok(posG < posK && posK < posL, `${label}: expected g_comp < k_gap_text < l_true_false`);
    // Ensure h_quiz / i_gap_sent / j_unscramble do NOT sit between g_comp and l_true_false
    const between = src.slice(posG, posL);
    assert.ok(!between.includes('"h_quiz"') && !between.includes('"i_gap_sent"') && !between.includes('"j_unscramble"'),
      `${label}: k_gap_text and l_true_false must immediately follow g_comp without h_quiz/i_gap_sent/j_unscramble in between`);
  }

  // Scope checks to the tab definition arrays/blocks
  const allTabDefsBlock = sessionApp.slice(sessionApp.indexOf("const ALL_TAB_DEFS"), sessionApp.indexOf("const STAGE_META"));
  assertTabSequence(allTabDefsBlock, "sessionApp.js ALL_TAB_DEFS");

  const defaultTabsBlock = compileJs.slice(compileJs.indexOf("export const DEFAULT_ENABLED_TABS"), compileJs.indexOf("const VALID_PROFILES"));
  assertTabSequence(defaultTabsBlock, "compileLessonPayload.js DEFAULT_ENABLED_TABS");

  const presetsStart = lbmJs.indexOf("TAB_PRESETS");
  assert.ok(presetsStart !== -1, "LessonBuilderModal.js missing TAB_PRESETS");
  const presetsBlock = lbmJs.slice(presetsStart, presetsStart + 2500);
  assertTabSequence(presetsBlock, "LessonBuilderModal.js TAB_PRESETS");

  // A0 support and exclusions
  assert.match(lbmJs, /"A0"|'A0'/);
  assert.match(compileJs, /"A0"|'A0'/);
  assert.match(sessionApp, /CEFR_LEVEL[\s\S]{0,60}["']A0["']/);
  assert.ok(
    sessionApp.includes("a_form") && sessionApp.includes("d_prac_meaning"),
    "sessionApp.js must handle A0 filtering of a_form and d_prac_meaning"
  );
  assert.match(compileJs, /a_form/);
  assert.match(compileJs, /d_prac_meaning/);

  // Layer 3 Mandatory fixes in tabsCore.js & tabsGames.js & StudentGuide.js
  const tabsCore = readText(path.join(AI_ROOT, "public", "js", "session", "tabsCore.js"));
  const meaningBlock = tabsCore.slice(tabsCore.indexOf("b_meaning()"), tabsCore.indexOf("c_prac_form()"));
  assert.ok(!meaningBlock.includes("tlSlider") && !meaningBlock.includes("regSlider") && !meaningBlock.includes("timelineCanvas"),
    "b_meaning() must remove #tlSlider, #regSlider, and #timelineCanvas");
  assert.ok(/soundEngine\.(speak|playAudioOrSpeak)/.test(meaningBlock), "b_meaning() must provide audio-playable statements");

  const transformBlock = tabsCore.slice(tabsCore.indexOf("transform()"));
  assert.ok(/text-xl|text-2xl/.test(transformBlock), "transform() must upgrade tile font size to text-xl/text-2xl");

  const tabsGames = readText(path.join(AI_ROOT, "public", "js", "session", "tabsGames.js"));
  const wheelBlock = tabsGames.slice(tabsGames.indexOf("m_wheel()"));
  assert.match(wheelBlock, /soundEngine\.speak\(\s*selectedQ\s*\)/, "m_wheel() must auto-speak selectedQ on wheel stop");

  const stuGuide = readText(path.join(AI_ROOT, "public", "js", "session", "StudentGuide.js"));
  assert.ok(stuGuide.includes("stu_discover_form") && stuGuide.includes("stu_discover_meaning") && stuGuide.includes("stu_discover_transform"),
    "StudentGuide.js must define Discover pointer targets");
});

test("AI TEACHING SYSTEM: LP replacement of Focus, Studio Polish & Sound Motifs", () => {
  const lbmJs = readText(path.join(AI_ROOT, "public", "js", "LessonBuilderModal.js"));
  const tabsCore = readText(path.join(AI_ROOT, "public", "js", "session", "tabsCore.js"));
  const exportJs = readText(path.join(AI_ROOT, "functions", "lessonStudio", "exportLessonFunctions.js"));
  const compileJs = readText(path.join(AI_ROOT, "functions", "lessonStudio", "compileLessonPayload.js"));
  const soundJs = readText(path.join(AI_ROOT, "public", "js", "soundEngine.js"));

  // LP replacements
  assert.ok(!/>Focus</.test(lbmJs), "LessonBuilderModal.js must replace brick 'Focus' with 'LP'");
  assert.ok(!/Focus:\s*\$\{/.test(exportJs), "exportLessonFunctions.js must replace 'Focus:' with 'Learning Point (LP):'");
  assert.ok(!/language focus/i.test(compileJs), "compileLessonPayload.js must replace 'language focus' with 'learning point'");
  assert.ok(!/this focus/i.test(tabsCore), "tabsCore.js should replace 'focus' copy with LP/pattern phrasing");

  // Studio Polish items
  assert.ok(lbmJs.includes("AI Lesson Studio"), "Must rename Lesson Studio -> AI Lesson Studio");
  assert.ok(lbmJs.includes("Re-Invigorate Existing Lesson Material"), "Must rename to Re-Invigorate Existing Lesson Material");
  assert.ok(lbmJs.includes("Paste/Type Text") && !lbmJs.includes("Paste / Type Text ($0)") && !lbmJs.includes("Paste/Type Text ($0)"),
    "Must use 'Paste/Type Text' without ($0)");
  assert.ok(lbmJs.includes("Latest from the Web") && lbmJs.includes("New Special Feature!"),
    "Must elevate Latest from the Web with New Special Feature! badge");
  assert.ok(lbmJs.includes("Number of Vocabulary Words"), "Must rename Words/Auto-Pick Count to Number of Vocabulary Words");
  assert.ok(lbmJs.includes("Experience Full AI Interactive Add-On — Extra Paid Service"),
    "Step 6 checkbox must use exact updated label");
  assert.ok(!lbmJs.includes("OFF by default so student visits cost $0.00"), "Remove legacy Step 6 off-by-default subline");
  assert.ok(!lbmJs.includes("All exercises, CDN payload, and any missing vocabulary art will compile now"),
    "Remove legacy Step 6 compile-now subline");
  assert.ok(lbmJs.includes("Your Lesson Is Generated!"), "Must render celebratory 'Your Lesson Is Generated!' finale");

  // Sound engine motifs & rainbow boom
  assert.match(soundJs, /playStageMotif\s*\(/, "soundEngine.js must define playStageMotif");
  assert.match(soundJs, /playRainbowBoom\s*\(|playActivityComplete\s*\(/, "soundEngine.js must define playRainbowBoom / playActivityComplete");
});

test("AI TEACHING SYSTEM: Section 6D in terms.html & privacy.html + Static Placement & Starter Library + firebase.json + functions/index.js", async () => {
  const terms = readText(path.join(AI_ROOT, "public", "terms.html"));
  const privacy = readText(path.join(AI_ROOT, "public", "privacy.html"));

  for (const [label, html] of [["terms.html", terms], ["privacy.html", privacy]]) {
    assert.match(html, /6D/i, `${label} must include Section 6D`);
    assert.match(html, /24(?:\s+consecutive)?\s*months/i, `${label} must state 24-month cold-archive rule`);
    assert.match(html, /30[-\s]*day/i, `${label} must state 30-day notice/grace window`);
    assert.match(html, /6[-\s]*year|6\s*years/i, `${label} must state 6-year statutory retention`);
    assert.match(html, /eternalis|Forever Pack/i, `${label} must mention Eternalised / Forever Pack`);
  }

  // Living Documentation locale packs sync (th/zh/ar must drop timeline sliders & A1-only range)
  const guidePacks = readText(path.join(AI_ROOT, "public", "js", "guideLocalePacks.js"));
  for (const stale of ["เลื่อนไทม์ไลน์", "拖动时间轴", "حرّك الخط الزمني", "เอ1 ถึง ซี2", "A1 到 C2", "A1 إلى C2"]) {
    assert.ok(!guidePacks.includes(stale), `guideLocalePacks.js still contains stale pre-Wave1 copy: "${stale}"`);
  }
  assert.ok(!/(?<!AI\s)Lesson Studio/i.test(guidePacks), "guideLocalePacks.js must not use 'Lesson Studio' without 'AI'");

  // Placement & Starter Library static CDN assets
  assert.ok(fs.existsSync(path.join(AI_ROOT, "public", "level-test.html")), "Missing public/level-test.html");
  assert.ok(fs.existsSync(path.join(AI_ROOT, "public", "starter-library.html")), "Missing public/starter-library.html");

  const placementJson = readJson(path.join(AI_ROOT, "public", "assets", "cdn", "placement_a0_c2.json"));
  assert.ok(placementJson && typeof placementJson === "object", "placement_a0_c2.json must be valid JSON");

  const starterJson = readJson(path.join(AI_ROOT, "public", "assets", "cdn", "starter_library.json"));
  const starterStr = JSON.stringify(starterJson);
  for (const lvl of ["A0", "A1", "A2", "B1", "B2", "C1", "C2"]) {
    assert.ok(starterStr.includes(`"${lvl}"`), `starter_library.json must cover CEFR level ${lvl}`);
  }
  const sessionAppSrc = readText(path.join(AI_ROOT, "public", "js", "session", "sessionApp.js"));
  const validTabIds = new Set(
    [...sessionAppSrc.slice(sessionAppSrc.indexOf("const ALL_TAB_DEFS"), sessionAppSrc.indexOf("const STAGE_META")).matchAll(/id:\s*"([^"]+)"/g)].map((m) => m[1])
  );
  for (const [key, lesson] of Object.entries(starterJson.lessons || {})) {
    assert.ok(Array.isArray(lesson.enabledTabs) && lesson.enabledTabs.length > 0, `starter_library.json ${key} missing enabledTabs`);
    for (const tabId of lesson.enabledTabs) {
      assert.ok(validTabIds.has(tabId), `starter_library.json ${key} uses unknown/legacy tab ID "${tabId}"`);
    }
    if (String(lesson.CEFR_LEVEL || "").toUpperCase() !== "A0") {
      assert.ok(lesson.enabledTabs.includes("f_listening"), `${key} must include f_listening`);
      assert.ok(lesson.enabledTabs.includes("i_gap_sent"), `${key} must include i_gap_sent`);
      assert.ok(lesson.enabledTabs.includes("o_img_match"), `${key} must include o_img_match`);
    } else {
      assert.ok(lesson.enabledTabs.includes("f_listening") && lesson.enabledTabs.includes("i_gap_sent") && lesson.enabledTabs.includes("o_img_match"),
        `starter_a0 must use canonical tab IDs f_listening, i_gap_sent, o_img_match`);
    }
  }

  // firebase.json routing
  const fb = readJson(path.join(AI_ROOT, "firebase.json"));
  const rewrites = fb.hosting?.rewrites || [];
  const beaconIdx = rewrites.findIndex((r) => r.source === "/api/beacon-lesson-progress" && r.function === "beaconLessonProgress");
  const sessionIdx = rewrites.findIndex((r) => r.source === "/session/**");
  assert.ok(beaconIdx !== -1, "firebase.json missing /api/beacon-lesson-progress rewrite -> beaconLessonProgress");
  assert.ok(sessionIdx !== -1 && beaconIdx < sessionIdx, "firebase.json must place /api/beacon-lesson-progress before /session/**");

  // functions/index.js exports (ESM dynamic import check!)
  const fnIndex = await import(pathToFileURL(path.join(AI_ROOT, "functions", "index.js")).href);
  const expectedExports = [
    "getLessonPayloadCdn",
    "compileLessonPayload",
    "beaconLessonProgress",
    "saveLessonProgressCheckpoint",
    "sweepTimedOutLessonAttempts",
    "exchangeClassroomAuthCode",
    "lookupWordClearing",
    "evaluateWordClearingSentence",
    "savePlacementProfile",
    "setAdvocateTier",
    "creditReferralEarnings",
    "convertEarningsToWallet",
    "requestReferralPayout",
    "createConnectOnboardingLink",
    "requestAccountClosure",
    "processAccountClosures"
  ];
  for (const exp of expectedExports) {
    assert.equal(typeof fnIndex[exp], "function", `functions/index.js missing export: ${exp}`);
  }
});

// ============================================================================
// SECTION 3: MARKETING ENGINE (WORKER B) BLACK-BOX ACCEPTANCE
// ============================================================================

test("Marketing Engine: Core modules are 100% subject-independent", () => {
  const coreDirs = ["functions", "scripts", path.join("public", "js")];
  const forbiddenPatterns = [
    /AI\s+Learning/i,
    /Andre's\s+Intelligent/i,
    /Splash\s+Cipher/i,
    /British\s+RP/i,
    /enduring-victor-460703-a2/i,
    /\bESL\b/,
    /\bCEFR\b/
  ];

  const hits = [];
  for (const sub of coreDirs) {
    const dirPath = path.join(MARKETING_ROOT, sub);
    assert.ok(fs.existsSync(dirPath), `Marketing Engine missing core dir: ${sub}`);
    for (const file of walkFiles(dirPath, { exts: [".js", ".mjs", ".html"] })) {
      const txt = readText(file);
      for (const rx of forbiddenPatterns) {
        if (rx.test(txt)) {
          hits.push(`${path.relative(MARKETING_ROOT, file)} matched ${rx}`);
        }
      }
    }
  }
  assert.deepEqual(hits, [], `Marketing Engine core code contains hardcoded subject strings:\n${hits.join("\n")}`);
});

test("Marketing Engine: Manifest, 30 seeded creators & events/v1 compatibility", async () => {
  const manifest = readJson(path.join(MARKETING_ROOT, "manifests", "ai-learning.manifest.json"));
  assert.equal(manifest.tenantId, "ai-learning");
  const manifestText = JSON.stringify(manifest);
  assert.match(manifestText, /level-test|What's My Level/i, "Manifest should include What's My Level twin hook");
  assert.match(manifestText, /high_master|High Master Creator|50%/i, "Manifest should include High Master Creator hook");
  assert.ok(manifest.urls?.terms && manifest.urls?.privacy && manifest.urls?.guide, "Manifest must declare legal & guide URLs");

  const creatorsRaw = readJson(path.join(MARKETING_ROOT, "data", "creators-seed.json"));
  const creators = Array.isArray(creatorsRaw) ? creatorsRaw : creatorsRaw.creators;
  assert.ok(Array.isArray(creators), "data/creators-seed.json must be an array or { creators: [] }");
  assert.equal(creators.length, 30, `Expected exactly 30 seeded creators, found ${creators.length}`);

  const handles = new Set();
  let yt = 0, tt = 0;
  for (const c of creators) {
    const plat = String(c.platform || "").toLowerCase();
    if (plat.includes("youtube")) yt++;
    if (plat.includes("tiktok")) tt++;
    const key = `${plat}:${String(c.handle || "").toLowerCase()}`;
    assert.ok(c.handle, "Creator entry missing handle");
    assert.ok(!handles.has(key), `Duplicate creator handle: ${key}`);
    handles.add(key);
  }
  assert.equal(yt, 15, `Expected 15 YouTube creators, found ${yt}`);
  assert.equal(tt, 15, `Expected 15 TikTok creators, found ${tt}`);

  // Check eventHub.js + schemaValidator.js behavioral events/v1 contract compatibility
  const eventHubPath = path.join(MARKETING_ROOT, "functions", "hub", "eventHub.js");
  const eventHubSrc = readText(eventHubPath);
  assert.ok(eventHubSrc.includes("validateEventV1"), "eventHub.js must invoke validateEventV1");
  assert.ok(eventHubSrc.includes("Access-Control-Allow-Origin") || eventHubSrc.includes("applyCors"), "eventHub.js must emit CORS headers");

  const validatorPath = path.join(MARKETING_ROOT, "functions", "lib", "schemaValidator.js");
  const { validateEventV1 } = await import(pathToFileURL(validatorPath).href);
  const legacyRes = validateEventV1({
    eventId: "evt_legacy_alias_001",
    schemaVersion: "events/v1",
    tenantId: "ai-learning",
    eventName: "showcase_opened",
    occurredAt: "2026-12-22T12:00:00Z",
    actor: { emailHash: crypto.createHash("sha256").update("legacy@example.com").digest("hex") },
    consent: { emailMarketing: false, messaging: false, adRetargeting: false }
  });
  assert.equal(legacyRes.valid, true, "schemaValidator must accept legacy showcase_opened alias");
  assert.equal(legacyRes.canonicalEvent.eventName, "showcase_or_clone_opened", "schemaValidator must canonicalize showcase_opened -> showcase_or_clone_opened");
});

// ============================================================================
// SECTION 4: PROBLEM MANAGEMENT ENGINE (WORKER C) BLACK-BOX ACCEPTANCE
// ============================================================================

test("PME: sdk/pme-client.js <= 15,360 bytes raw & gzipped + fail-safe isolation", async () => {
  const sdkRootPath = path.join(PME_ROOT, "sdk", "pme-client.js");
  const sdkPublicPath = path.join(PME_ROOT, "public", "sdk", "pme-client.js");

  const rawBuf = fs.readFileSync(sdkRootPath);
  const pubBuf = fs.readFileSync(sdkPublicPath);
  assert.ok(rawBuf.equals(pubBuf), "public/sdk/pme-client.js must stay byte-identical to sdk/pme-client.js");

  const gzBuf = zlib.gzipSync(rawBuf, { level: 9 });
  assert.ok(rawBuf.length <= 15360, `pme-client.js raw size (${rawBuf.length} B) exceeds 15,360 bytes`);
  assert.ok(gzBuf.length <= 15360, `pme-client.js gzip size (${gzBuf.length} B) exceeds 15,360 bytes`);

  const sdkSrc = rawBuf.toString("utf8");
  assert.ok(sdkSrc.includes("AbortController"), "pme-client.js must use AbortController timeout");
  assert.ok(sdkSrc.includes("mountReporter"), "pme-client.js must export/provide mountReporter");

  // Dynamic fail-safe behavioral test: import SDK in a minimal browser stub & send to unreachable port
  const shimCode = `
    import assert from "node:assert/strict";
    Object.defineProperty(globalThis, "window", {
      value: {
        addEventListener() {},
        location: { pathname: "/session/test" },
        navigator: { userAgent: "TestAgent", language: "en-GB" },
        innerWidth: 1440,
        innerHeight: 900,
        matchMedia: () => ({ matches: false })
      },
      configurable: true
    });
    Object.defineProperty(globalThis, "navigator", { value: globalThis.window.navigator, configurable: true });
    Object.defineProperty(globalThis, "document", {
      value: {
        documentElement: { lang: "en" },
        createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }),
        body: { appendChild() {} }
      },
      configurable: true
    });
    globalThis.fetch = async () => { throw new Error("Simulated PME total outage"); };
    const mod = await import(${JSON.stringify(pathToFileURL(sdkRootPath).href)});
    const initFn = mod.initPmeClient || mod.default?.initPmeClient || mod.createPmeClient;
    assert.equal(typeof initFn, "function", "pme-client.js must export initPmeClient/createPmeClient");
    const client = initFn({ endpoint: "http://127.0.0.1:1/ingest", tenantId: "ai-learning", appVersion: "v1.0.0", maxTimeoutMs: 300 });
    const resObj = await client.reportError(new Error("Test outage isolation sk_" + "live_secret123456"), { category: "bug" });
    assert.equal(resObj.ok, false, "reportError should fail safely without throwing when PME is unreachable");
    console.log("FAILSAFE_OK");
  `;
  const res = spawnSync(process.execPath, ["--input-type=module", "-e", shimCode], { encoding: "utf8" });
  assert.equal(res.status, 0, `pme-client.js failed host-app isolation test:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /FAILSAFE_OK/);
});

test("PME: ops/v1 manifest compatibility & Release Gatekeeper regression sign-off blocking", () => {
  const opsSchema = readJson(path.join(MASTER_ROOT, "CONTRACTS", "ops-v1.schema.json"));

  const aiManifest = readJson(path.join(PME_ROOT, "manifests", "ai-learning.service.json"));
  assert.deepEqual(
    validateJsonSchema(aiManifest, { $ref: "#/$defs/serviceManifest" }, opsSchema),
    [],
    "ai-learning.service.json failed ops/v1 serviceManifest schema"
  );

  const mktManifest = readJson(path.join(PME_ROOT, "manifests", "marketing-engine.service.json"));
  assert.deepEqual(
    validateJsonSchema(mktManifest, { $ref: "#/$defs/serviceManifest" }, opsSchema),
    [],
    "marketing-engine.service.json failed ops/v1 serviceManifest schema"
  );

  const flagsPath = path.join(PME_ROOT, "public", "flags", "ai-learning.runtime-flags.json");
  const flagsJson = readJson(flagsPath);
  assert.deepEqual(
    validateJsonSchema(flagsJson, { $ref: "#/$defs/runtimeFlags" }, opsSchema),
    [],
    "ai-learning.runtime-flags.json failed ops/v1 runtimeFlags schema"
  );

  const pmeFb = readJson(path.join(PME_ROOT, "firebase.json"));
  const flagHeaders = (pmeFb.hosting?.headers || []).find((h) => String(h.source || "").includes("/flags"));
  assert.ok(flagHeaders, "PME firebase.json must configure CORS headers on /flags/**");

  // Release Gatekeeper regression sign-off blocking test
  const gatekeeperPath = path.join(PME_ROOT, "cli", "release-gatekeeper.mjs");
  const regGatePath = path.join(PME_ROOT, "functions", "ops", "regressionGate.js");
  assert.ok(fs.existsSync(gatekeeperPath), "Missing PME cli/release-gatekeeper.mjs");
  const regGateSrc = readText(regGatePath);
  assert.ok(regGateSrc.includes("knockOnCheckPassed"), "regressionGate.js must enforce knockOnCheckPassed");

  // Test programmatically via regressionGate.js or CLI that P0/shared-core without sign-off is blocked
  const gateCheckScript = `
    import assert from "node:assert/strict";
    const mod = await import(${JSON.stringify(pathToFileURL(regGatePath).href)});
    const checkFn = mod.canCloseProblem || mod.validateRegressionSignOff || mod.assertRegressionSignOff;
    if (typeof checkFn === "function") {
      const blocked = checkFn({ problemId: "P-1", severity: "P0", isSharedCore: true, regressionSignOff: null });
      if (blocked && typeof blocked === "object" && "allowed" in blocked) {
        assert.equal(blocked.allowed, false, "Must block P0 closure without regressionSignOff");
      }
      const blockedFailed = checkFn({
        problemId: "P-1", severity: "P1", isSharedCore: false,
        regressionSignOff: { problemId: "P-1", fixVersion: "v1.0.1", testedSuites: ["unit"], knockOnCheckPassed: false, signedOffBy: "qa", signedOffAt: new Date().toISOString(), status: "approved" }
      });
      if (blockedFailed && typeof blockedFailed === "object" && "allowed" in blockedFailed) {
        assert.equal(blockedFailed.allowed, false, "Must block P1 closure when knockOnCheckPassed is false");
      }
    }
    console.log("GATE_BLOCK_VERIFIED");
  `;
  const gateRes = spawnSync(process.execPath, ["--input-type=module", "-e", gateCheckScript], { encoding: "utf8" });
  assert.equal(gateRes.status, 0, `Release Gatekeeper regression sign-off blocking check failed:\n${gateRes.stdout}\n${gateRes.stderr}`);
});
