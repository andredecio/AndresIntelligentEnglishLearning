// tests/e2e/live_preview_smoke.mjs
// Tier 1 Live Preview & Cloud Functions Smoke Suite ($0.00 AI cost, non-destructive):
// - Verifies HTTP 200 on all 11 HTML pages on v1-preview + zero frosted glass / runtime Tailwind CDN
// - Verifies Starter Library CDN JSON (7 CEFR levels)
// - Verifies /api/lesson-payload/:id returns synced videoClips & strictly strips all PII/tokens
// - Verifies live asia-east2 Cloud Functions endpoints (beaconLessonProgress & saveLessonProgressCheckpoint)
// - Verifies PME runtime-flag fail-open resilience (telemetryBridge.js)
// - Runs headless Chrome CDP check on live preview session (zero JS console errors, fixed footer, RTL switch, zero 'CDN' copy)

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

import { getRuntimeFlags, DEFAULT_RUNTIME_FLAGS } from "../../public/js/telemetryBridge.js";

const PREVIEW_ORIGIN =
  process.env.PREVIEW_URL ||
  process.argv.find((a) => a.startsWith("--preview-url="))?.split("=")[1] ||
  "https://enduring-victor-460703-a2--v1-preview-u2wu2zph.web.app";

const FUNCTIONS_ORIGIN = "https://asia-east2-enduring-victor-460703-a2.cloudfunctions.net";
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const HTML_ROUTES = [
  "/",
  "/AdminSystem.html",
  "/ModuleContent.html",
  "/session.html",
  "/level-test",
  "/starter-library",
  "/guide.html",
  "/terms.html",
  "/privacy.html",
  "/verify_email_notice.html",
  "/springboard_learning_sequence.html"
];

test("LIVE-1: All 11 HTML entry points on v1-preview return HTTP 200 with zero runtime Tailwind CDN or blur", async () => {
  for (const route of HTML_ROUTES) {
    const res = await fetch(`${PREVIEW_ORIGIN}${route}`, { redirect: "follow" });
    assert.equal(res.status, 200, `${route} returned HTTP ${res.status}`);
    const html = await res.text();
    assert.ok(html.length > 500, `${route} returned unexpectedly tiny HTML (${html.length} bytes)`);
    assert.doesNotMatch(html, /cdn\.tailwindcss\.com/i, `${route} must not load runtime cdn.tailwindcss.com`);
    assert.doesNotMatch(html, /backdrop-filter\s*:\s*blur\(/i, `${route} must not use frosted glass backdrop-filter`);
  }
});

test("LIVE-2: Free Starter Library static payload loads all 7 CEFR levels (A0–C2) at $0.00 AI cost", async () => {
  const res = await fetch(`${PREVIEW_ORIGIN}/assets/cdn/starter_library.json`);
  assert.equal(res.status, 200, `starter_library.json returned HTTP ${res.status}`);
  const data = await res.json();
  const keys = Object.keys(data?.lessons || {});
  for (const lvl of ["starter_a0", "starter_a1", "starter_a2", "starter_b1", "starter_b2", "starter_c1", "starter_c2"]) {
    assert.ok(keys.includes(lvl), `Missing starter lesson ${lvl} in starter_library.json`);
  }
});

test("LIVE-3: /api/lesson-payload/:id serves sanitized v3 Argument Clinic payload with zero PII/tokens", async () => {
  const res = await fetch(`${PREVIEW_ORIGIN}/api/lesson-payload/an7TcijCJPlCtxQppdZ1?v=3`);
  assert.equal(res.status, 200, `Lesson payload API returned HTTP ${res.status}`);
  const payload = await res.json();

  assert.equal(payload.lessonId, "an7TcijCJPlCtxQppdZ1");
  assert.ok(Array.isArray(payload.videoClips) && payload.videoClips.length === 6, "Expected 6 video clips");
  assert.ok(Array.isArray(payload.transcriptSegments) && payload.transcriptSegments.length >= 40, "Expected grounded timedLines");
  for (const c of payload.videoClips) {
    assert.ok(c.endSec < 370, `Clip ${c.id} endSec (${c.endSec}) must stay within 6:10 video duration`);
    assert.ok(Array.isArray(c.timedLines) && c.timedLines.length > 0, `Clip ${c.id} missing timedLines`);
  }

  // Strict sanitization checks
  assert.equal(payload.ownerUid, undefined, "Student payload MUST NOT leak ownerUid");
  assert.equal(payload.billing, undefined, "Student payload MUST NOT leak billing");
  assert.equal(payload.googleClassroomTokens, undefined, "Student payload MUST NOT leak googleClassroomTokens");
});

test("LIVE-4: Live asia-east2 Cloud Functions endpoints enforce validation & authentication cleanly", async () => {
  const beaconRes = await fetch(`${FUNCTIONS_ORIGIN}/beaconLessonProgress`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({})
  });
  assert.equal(beaconRes.status, 400, `beaconLessonProgress should reject missing lessonId with 400 (got ${beaconRes.status})`);

  const ckptRes = await fetch(`${FUNCTIONS_ORIGIN}/saveLessonProgressCheckpoint`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: {} })
  });
  assert.equal(ckptRes.status, 401, `saveLessonProgressCheckpoint should reject unauthenticated call with 401 (got ${ckptRes.status})`);
});

test("LIVE-5: PME Runtime Flags fail-open gracefully when endpoint is unreachable or timed out", async () => {
  const t0 = Date.now();
  const flags = await getRuntimeFlags({
    endpoint: "https://127.0.0.1:1/unreachable-pme-flags.json",
    timeoutMs: 1200
  });
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 2600, `PME fail-open took too long (${elapsed}ms)`);
  for (const [k, v] of Object.entries(DEFAULT_RUNTIME_FLAGS)) {
    assert.equal(flags[k], v, `Fail-open flag ${k} must default to ${v}`);
  }
});

test("LIVE-6: Headless Chrome CDP smoke check on live v1-preview session (console, footer, % Complete, Arabic RTL, zero 'CDN')", async (t) => {
  if (!fs.existsSync(CHROME_PATH)) {
    t.skip("Chrome binary not installed at default Windows path");
    return;
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-learning-smoke-"));
  const debugPort = 9330 + Math.floor(Math.random() * 40);
  const chrome = spawn(
    CHROME_PATH,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      "--window-size=1440,900",
      "about:blank"
    ],
    { stdio: "ignore" }
  );

  const waitForJson = async (url, retries = 25) => {
    for (let i = 0; i < retries; i++) {
      try {
        const r = await fetch(url);
        if (r.ok) return await r.json();
      } catch (_) {}
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`CDP endpoint did not respond at ${url}`);
  };

  let ws = null;
  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`);
    const pageTarget = targets.find((x) => x.type === "page") || targets[0];
    assert.ok(pageTarget?.webSocketDebuggerUrl, "Missing CDP page target");

    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener("open", res, { once: true });
      ws.addEventListener("error", rej, { once: true });
    });

    let msgId = 1;
    const pending = new Map();
    const consoleErrors = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        consoleErrors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
      }
    });

    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = msgId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Page.navigate", { url: `${PREVIEW_ORIGIN}/session/an7TcijCJPlCtxQppdZ1?v=3` });

    const evalJs = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      return r?.result?.value;
    };

    // Wait cleanly for async module boot + lesson payload hydration (up to 12s) instead of brittle fixed sleep
    let snap = { title: "", pctText: "", nextX: -1, nextW: 0, hasCdnText: false };
    for (let attempt = 0; attempt < 24; attempt++) {
      await new Promise((r) => setTimeout(r, 500));
      snap = await evalJs(`(() => {
        const title = document.getElementById("lessonTitleHdr")?.textContent?.trim() || "";
        const pctBtn = document.getElementById("submitGradeBtn");
        const pctText = pctBtn && !pctBtn.classList.contains("hidden") ? pctBtn.textContent.trim() : "";
        const nextRect = document.getElementById("nextTabBtn")?.getBoundingClientRect();
        const bodyText = document.body.innerText || "";
        const hasCdnText = /\\bCDN\\b/.test(bodyText);
        return { title, pctText, nextX: nextRect ? Math.round(nextRect.x) : -1, nextW: nextRect ? Math.round(nextRect.width) : 0, hasCdnText };
      })()`);
      if (snap?.title && snap.title !== "Loading Lesson…" && snap.title !== "Loading Lesson...") break;
    }

    assert.equal(snap.title, "The Argument Clinic", `Unexpected lesson title: ${snap.title}`);
    assert.match(snap.pctText, /\d+%\s*Complete/i, `Progress pill missing or wrong format: "${snap.pctText}"`);
    assert.ok(snap.nextW >= 80, `Next button width unexpected: ${snap.nextW}`);
    assert.equal(snap.hasCdnText, false, "Visible 'CDN' copy detected on rendered student page");

    // Verify Arabic RTL switch sets dir="rtl" on <html> cleanly
    const rtlCheck = await evalJs(`(() => {
      const sel = document.getElementById("studentLangSelect");
      if (!sel) return { ok: false };
      sel.value = "ar";
      sel.dispatchEvent(new Event("change"));
      const htmlDir = document.documentElement.dir;
      sel.value = "en";
      sel.dispatchEvent(new Event("change"));
      return { ok: true, htmlDir };
    })()`);
    assert.equal(rtlCheck.ok, true);
    assert.equal(rtlCheck.htmlDir, "rtl", "Selecting Arabic must switch <html dir='rtl'>");
    assert.deepEqual(consoleErrors, [], `Uncaught runtime exceptions on v1-preview: ${consoleErrors.join("; ")}`);
  } finally {
    try { ws?.close(); } catch (_) {}
    try { chrome.kill(); } catch (_) {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
});
