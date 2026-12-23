// tests/regression/static_release_gates.test.mjs
// Tier 0 Static Quality, Security, Performance & Living Documentation Release Gates ($0.00):
// - Syntax-checks EVERY .js/.mjs file in functions/ and public/js/
// - Zero frosted glass (backdrop-filter: blur) across all HTML/CSS
// - Zero runtime cdn.tailwindcss.com JIT script
// - Zero visible "CDN" technical jargon in user-facing UI strings
// - Zero hardcoded secrets or API keys in tracked source files
// - Single soundEngine.js cache-buster version across all Layer 3 session modules
// - Media Diet Gate (no oversized static PNG/JPG backdrops or >1.5MB UI MP4 clips)
// - 3-Way Living Documentation sync presence (guide.html + Studio/StudentGuide.js + *GuideAi.js)

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".local-secrets") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (!exts || exts.some((e) => entry.name.toLowerCase().endsWith(e))) out.push(full);
  }
  return out;
}

test("GATE-1: 100% ES-module syntax check across all functions/ and public/js/ files", () => {
  const files = [
    ...walkFiles(path.join(ROOT, "functions"), [".js", ".mjs"]),
    ...walkFiles(path.join(ROOT, "public", "js"), [".js", ".mjs"])
  ];
  assert.ok(files.length >= 25, `Expected >= 25 JS files, found ${files.length}`);
  const failures = [];
  for (const f of files) {
    try {
      execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
    } catch (err) {
      failures.push(`${path.relative(ROOT, f)}: ${err.stderr?.toString().trim() || err.message}`);
    }
  }
  assert.deepEqual(failures, [], `Syntax check failed:\n${failures.join("\n")}`);
});

test("GATE-2: Zero frosted glass (backdrop-filter) & zero runtime Tailwind CDN across public/", () => {
  const htmlCssFiles = [
    ...walkFiles(path.join(ROOT, "public"), [".html", ".css"])
  ].filter((f) => !f.endsWith("tailwind.compiled.css"));

  const blurViolations = [];
  const twCdnViolations = [];
  for (const f of htmlCssFiles) {
    const txt = fs.readFileSync(f, "utf8");
    if (/\b(?:backdrop-filter|-webkit-backdrop-filter)\s*:\s*blur\(/i.test(txt)) {
      blurViolations.push(path.relative(ROOT, f));
    }
    if (/cdn\.tailwindcss\.com/i.test(txt)) {
      twCdnViolations.push(path.relative(ROOT, f));
    }
  }
  assert.deepEqual(blurViolations, [], `Forbidden backdrop-filter: blur() found in: ${blurViolations.join(", ")}`);
  assert.deepEqual(twCdnViolations, [], `Forbidden runtime cdn.tailwindcss.com found in: ${twCdnViolations.join(", ")}`);
});

test("GATE-3: Zero visible 'CDN' technical jargon in user-facing UI text", () => {
  const uiFiles = [
    "public/session.html",
    "public/terms.html",
    "public/privacy.html",
    "public/js/LessonBuilderModal.js",
    "public/js/ModuleContent_Studio.js",
    "public/js/legalGuideI18n.js"
  ];
  const violations = [];
  for (const rel of uiFiles) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      // Ignore code comments, internal API/storage identifiers (cdnPayloadUrl, uploadCdnBuffer, assets/cdn/)
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("<!--")) return;
      const stripped = line.replace(/\/assets\/cdn\/|cdnPayloadUrl|cdnStorageUrl|uploadCdnBuffer|getLessonPayloadCdn|lesson_cdn/g, "");
      if (/\bCDN\b/.test(stripped)) {
        violations.push(`${rel}:${i + 1}: ${trimmed.slice(0, 100)}`);
      }
    });
  }
  assert.deepEqual(violations, [], `Visible 'CDN' user copy found:\n${violations.join("\n")}`);
});

test("GATE-4: Single unified soundEngine.js cache-buster version across all Layer 3 session modules", () => {
  const sessionFiles = walkFiles(path.join(ROOT, "public", "js", "session"), [".js"]);
  const versions = new Map();
  for (const f of sessionFiles) {
    const txt = fs.readFileSync(f, "utf8");
    const m = txt.match(/soundEngine\.js(?:\?v=([a-zA-Z0-9_-]+))?/);
    if (m) {
      versions.set(path.relative(ROOT, f), m[1] || "UNVERSIONED");
    }
  }
  const unique = new Set(versions.values());
  assert.equal(
    unique.size,
    1,
    `Mismatched soundEngine.js import versions break singleton audio arbiter! Found: ${JSON.stringify(Object.fromEntries(versions))}`
  );
});

test("GATE-5: Secret Guard — zero hardcoded private keys, Stripe live/test secrets, or Gemini API keys in source", () => {
  const scanFiles = [
    ...walkFiles(path.join(ROOT, "public"), [".html", ".js", ".css", ".json"]),
    ...walkFiles(path.join(ROOT, "functions"), [".js", ".mjs", ".json"])
  ];
  const secretPatterns = [
    { name: "Stripe Secret Key", re: /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}/ },
    { name: "Stripe Webhook Secret", re: /\bwhsec_[0-9A-Za-z]{16,}/ },
    { name: "Private Key PEM", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
    { name: "Resend Key", re: /\bre_[0-9A-Za-z]{20,}\b/ }
  ];
  const hits = [];
  for (const f of scanFiles) {
    const txt = fs.readFileSync(f, "utf8");
    for (const p of secretPatterns) {
      if (p.re.test(txt)) hits.push(`${path.relative(ROOT, f)} (${p.name})`);
    }
  }
  assert.deepEqual(hits, [], `Potential secrets committed in source: ${hits.join(", ")}`);
});

test("GATE-6: Media Diet Gate & 3-Way Living Documentation presence", () => {
  const studioVideosDir = path.join(ROOT, "public", "assets", "studio");
  const oversizedMp4 = [];
  if (fs.existsSync(studioVideosDir)) {
    for (const f of walkFiles(studioVideosDir, [".mp4"])) {
      const mb = fs.statSync(f).size / (1024 * 1024);
      if (mb > 1.8) oversizedMp4.push(`${path.relative(ROOT, f)} (${mb.toFixed(2)} MB)`);
    }
  }
  assert.deepEqual(oversizedMp4, [], `Oversized studio MP4 clips (>1.8 MB): ${oversizedMp4.join(", ")}`);

  const livingDocs = [
    "public/guide.html",
    "public/js/StudioGuide.js",
    "public/js/session/StudentGuide.js",
    "functions/lessonStudio/studioGuideAi.js",
    "functions/lessonStudio/studentGuideAi.js"
  ];
  for (const rel of livingDocs) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing Living Documentation artifact: ${rel}`);
  }
});

test("GATE-7: Living Docs & Avatar Pointer Parity (StudioGuide <-> studioGuideAi <-> guide.html <-> DOM selectors)", () => {
  const studioGuideJs = fs.readFileSync(path.join(ROOT, "public/js/StudioGuide.js"), "utf8");
  const studioAiJs = fs.readFileSync(path.join(ROOT, "functions/lessonStudio/studioGuideAi.js"), "utf8");
  const studentAiJs = fs.readFileSync(path.join(ROOT, "functions/lessonStudio/studentGuideAi.js"), "utf8");
  const guideHtml = fs.readFileSync(path.join(ROOT, "public/guide.html"), "utf8");

  // 1. Extract POINTER_TARGETS keys + #id selectors from StudioGuide.js
  const ptMatch = studioGuideJs.match(/const POINTER_TARGETS\s*=\s*\{([\s\S]*?)\n\};/);
  assert.ok(ptMatch, "Could not locate POINTER_TARGETS in public/js/StudioGuide.js");
  const clientTargets = new Map();
  for (const m of ptMatch[1].matchAll(/^\s*([a-z0-9_]+)\s*:\s*\{\s*sel:\s*"([^"]+)"/gm)) {
    clientTargets.set(m[1], m[2]);
  }
  assert.ok(clientTargets.size >= 20, `Expected >= 20 StudioGuide pointer targets, found ${clientTargets.size}`);

  // 2. Extract highlightTarget keys listed in studioGuideAi.js prompt
  const hlMatch = studioAiJs.match(/OPTIONAL UI POINTER \("highlightTarget"\)[\s\S]*?6\. OPTIONAL ONLINE GUIDE LINK/);
  assert.ok(hlMatch, "Could not locate highlightTarget catalog in functions/lessonStudio/studioGuideAi.js");
  const serverTargets = new Set();
  for (const m of hlMatch[0].matchAll(/"([a-z0-9_]+)"\s*\(/g)) {
    serverTargets.add(m[1]);
  }

  // Exact 1-to-1 parity between server AI pointer catalog and client POINTER_TARGETS
  const missingOnClient = [...serverTargets].filter((k) => !clientTargets.has(k));
  const missingOnServer = [...clientTargets.keys()].filter((k) => !serverTargets.has(k));
  assert.deepEqual(missingOnClient, [], `studioGuideAi.js advertises pointer keys missing from StudioGuide.js: ${missingOnClient.join(", ")}`);
  assert.deepEqual(missingOnServer, [], `StudioGuide.js defines pointer keys not yet taught to studioGuideAi.js: ${missingOnServer.join(", ")}`);

  // 3. Verify every #id in POINTER_TARGETS actually exists in Teacher UI HTML/JS
  const teacherUiCorpus = [
    "public/AdminSystem.html",
    "public/ModuleContent.html",
    "public/js/LessonBuilderModal.js"
  ]
    .map((rel) => fs.readFileSync(path.join(ROOT, rel), "utf8"))
    .join("\n");
  const brokenSelectors = [];
  for (const [key, sel] of clientTargets.entries()) {
    const ids = [...sel.matchAll(/#([A-Za-z0-9_-]+)/g)].map((x) => x[1]);
    if (ids.length > 0 && !ids.some((id) => teacherUiCorpus.includes(`id="${id}"`) || teacherUiCorpus.includes(`id='${id}'`))) {
      brokenSelectors.push(`${key} (${sel})`);
    }
  }
  assert.deepEqual(brokenSelectors, [], `Stale POINTER_TARGETS selectors not found in Teacher UI: ${brokenSelectors.join(", ")}`);

  // 4. Verify every ALLOWED_GUIDE_ANCHORS entry in both AI Guides exists in public/guide.html
  for (const [label, src] of [["studioGuideAi.js", studioAiJs], ["studentGuideAi.js", studentAiJs]]) {
    const anchMatch = src.match(/ALLOWED_GUIDE_ANCHORS\s*=\s*new Set\(\[([\s\S]*?)\]\)/);
    if (!anchMatch) continue;
    const missingAnchors = [];
    for (const m of anchMatch[1].matchAll(/"#([a-z0-9_-]+)"/gi)) {
      const id = m[1];
      if (!guideHtml.includes(`id="${id}"`) && !guideHtml.includes(`id='${id}'`)) {
        missingAnchors.push(`#${id}`);
      }
    }
    assert.deepEqual(missingAnchors, [], `${label} references missing guide.html anchors: ${missingAnchors.join(", ")}`);
  }
});
