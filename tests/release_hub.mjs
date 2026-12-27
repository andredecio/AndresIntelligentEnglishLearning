// tests/release_hub.mjs
// Unified Single-Bookmark Local Command Center (http://127.0.0.1:4177)
// Combines ALL THREE systems on ONE port and ONE bookmark:
//   1. AI Learning Release & Business Testing Hub (/, /api/hub/*, Clara/Oliver Living Avatar)
//   2. Problem Management Engine SPOR Command Console (/pme, /docs, /api/ops/*)
//   3. Marketing Engine Human-Gated Growth & Creator CRM Console (/marketing, /api/queue/*, /api/crm/*)
//
// Usage: node tests/release_hub.mjs [--port=4177]

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  loadReleaseHistory,
  loadQaRosterSafe,
  renderReleaseDashboardHtml
} from "./lib/render_release_dashboard.mjs";
import {
  buildTestMatrix,
  buildTestRequirementsMarkdown,
  writeTestRequirementsMarkdown,
  renderTestMatrixHtml
} from "./lib/test_matrix.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SCRATCH_ROOT = "C:\\Users\\ACER\\.gemini\\antigravity\\scratch";
const PME_ROOT = path.join(SCRATCH_ROOT, "Problem Management Engine");
const MKT_ROOT = path.join(SCRATCH_ROOT, "Marketing Engine");
const REPORT_DIR = path.join(ROOT, ".local-secrets", "release-reports");
const PREVIEW_URL = process.env.PREVIEW_URL || "https://ai-learning-staging-edu.web.app";
const PORT = Number(process.argv.find((a) => a.startsWith("--port="))?.split("=")[1] || 4177);

// Load local RESEND_API_KEY in memory (never logged) so human-approved Outreach Campaigns can send branded emails
try {
  const fnEnv = path.join(ROOT, "functions", ".env");
  if (!process.env.RESEND_API_KEY && fs.existsSync(fnEnv)) {
    for (const line of fs.readFileSync(fnEnv, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*RESEND_API_KEY\s*=\s*(.+?)\s*$/);
      if (m) process.env.RESEND_API_KEY = m[1].replace(/^["']|["']$/g, "").trim();
    }
  }
} catch (_) {}

// --- Lazy-load PME & Marketing Engine local backends so all 3 systems work live in 1 hub ---
let pmeRuntime = null;
let mktRuntime = null;
let hubAiRuntime = null;
const hubAskCache = new Map();

function loadLocalGeminiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const envPath = path.join(ROOT, ".local-secrets", "gemini.env");
  if (!fs.existsSync(envPath)) return "";
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*GEMINI_API_KEY\s*=\s*(.+?)\s*$/);
    if (m) return m[1].replace(/^["']|["']$/g, "").trim();
  }
  return "";
}

function initHubAiRuntime() {
  if (hubAiRuntime) return hubAiRuntime;
  const req = createRequire(path.join(ROOT, "functions", "package.json"));
  const apiKey = loadLocalGeminiKey();
  const keyFile = path.join(ROOT, ".local-secrets", "key.json");
  let genaiClient = null;
  let ttsClient = null;
  try {
    if (apiKey) {
      const { GoogleGenAI } = req("@google/genai");
      genaiClient = new GoogleGenAI({ apiKey });
    }
  } catch (err) {
    console.warn("[hub] Gemini client init skipped:", err.message);
  }
  try {
    if (fs.existsSync(keyFile)) {
      const textToSpeech = req("@google-cloud/text-to-speech");
      ttsClient = new textToSpeech.TextToSpeechClient({ keyFilename: keyFile });
    }
  } catch (err) {
    console.warn("[hub] Chirp 3 HD TTS init skipped:", err.message);
  }
  hubAiRuntime = { genaiClient, ttsClient };
  return hubAiRuntime;
}

async function buildLiveHubSnapshot(activeView = "testing") {
  const runs = loadReleaseHistory(REPORT_DIR, 5);
  const latest = runs[0] || null;
  const qaRoster = loadQaRosterSafe(ROOT);
  let pmeOpenCount = 0;
  let pmeTitles = [];
  if (pmeRuntime?.store?.listDocs) {
    try {
      const probs = await pmeRuntime.store.listDocs("problems");
      const open = (probs || []).filter((p) => p?.status !== "Verified Closed");
      pmeOpenCount = open.length;
      pmeTitles = open.slice(0, 4).map((p) => `${p.severity || "P2"}: ${p.title || p.problemId} (Damage ${p.damageScore ?? 0})`);
    } catch (_) {}
  }
  let mktCreators = 0;
  let mktQueue = 0;
  if (mktRuntime?.store?.list) {
    try {
      const cr = await mktRuntime.store.list("creators");
      const qi = await mktRuntime.store.list("creativeQueue");
      mktCreators = Array.isArray(cr) ? cr.length : 0;
      mktQueue = Array.isArray(qi) ? qi.length : 0;
    } catch (_) {}
  }
  return {
    activeView,
    latestRun: latest
      ? {
          tier: latest.tier,
          verdict: latest.verdict,
          passedCount: latest.passedCount,
          totalCount: latest.totalCount,
          failedIds: (latest.results || []).filter((r) => !r.passed).map((r) => r.id)
        }
      : null,
    qaAccountsCount: qaRoster.accounts?.length || 0,
    pmeAvailable: Boolean(pmeRuntime),
    pmeOpenCount,
    pmeTitles,
    marketingAvailable: Boolean(mktRuntime),
    mktCreators,
    mktQueue
  };
}

const HUB_POINTER_ALLOWLIST = new Set([
  "#verdictPill",
  "#hubSwitcherBar",
  "#openHubManualLink",
  "#btnTier0",
  "#btnTier1",
  "#btnTier2",
  "#btnQaSeed",
  "#checksPanel",
  "#pmePanel",
  "#qaRosterPanel",
  "#historyPanel",
  "#tabTestingBtn",
  "#tabPmeBtn",
  "#hubPmeView",
  "#tabMktBtn",
  "#hubMarketingView"
]);
const HUB_ANCHOR_ALLOWLIST = new Set([
  "#central-hub",
  "#release-testing",
  "#pme-console",
  "#marketing-engine",
  "#glossary"
]);

async function handleHubAsk(body) {
  const question = String(body?.question || "").trim().slice(0, 500);
  const host = body?.host === "male" ? "male" : "female";
  const wantVoice = body?.wantVoice !== false;
  const activeView = ["testing", "pme", "marketing"].includes(body?.activeView) ? body.activeView : "testing";
  const history = Array.isArray(body?.history) ? body.history.slice(-6) : [];

  if (question.length < 2) {
    return { status: 400, payload: { ok: false, error: "Please ask a short question." } };
  }

  const cacheKey = `${host}|${wantVoice ? "v" : "t"}|${activeView}|${question.toLowerCase()}`;
  if (hubAskCache.has(cacheKey)) {
    return { status: 200, payload: { ...hubAskCache.get(cacheKey), cached: true } };
  }

  const { genaiClient, ttsClient } = initHubAiRuntime();
  if (!genaiClient) {
    return {
      status: 503,
      payload: { ok: false, error: "Local GEMINI_API_KEY not found in .local-secrets/gemini.env." }
    };
  }

  const guidePath = path.join(ROOT, "COMMAND_HUB_USER_GUIDE.md");
  const guideText = fs.existsSync(guidePath) ? fs.readFileSync(guidePath, "utf8").slice(0, 14000) : "";
  const liveSnap = await buildLiveHubSnapshot(activeView);
  const historyBlock = history
    .map((h) => `${h?.role === "user" ? "Founder" : host === "male" ? "Oliver" : "Clara"}: ${String(h?.text || "").slice(0, 220)}`)
    .filter(Boolean)
    .join("\n");

  const prompt = `You are ${host === "male" ? "Oliver" : "Clara"}, the warm, articulate British English executive guide inside the AI Learning Central Command Hub.
Answer the founder's question in highest business terms — plain, practical, concise (2 to 4 crisp sentences, zero technical waffle). Refer to the exact button labels, tabs, and fields on screen, and explain any mnemonic clearly.

LIVE HUB SNAPSHOT:
${JSON.stringify(liveSnap)}

EXECUTIVE USER GUIDE REFERENCE:
${guideText}

${historyBlock ? `RECENT CONVERSATION:\n${historyBlock}\n\n` : ""}FOUNDER'S QUESTION:
"${question}"

Return STRICT JSON ONLY (no markdown fences):
{
  "answer": string (2-4 crisp plain-English sentences for reading on screen),
  "spokenSummary": string (natural warm British English spoken version, max 360 chars, no markdown or symbols),
  "targetView": "testing" | "pme" | "marketing" | null (set ONLY if switching tabs helps answer the question; otherwise null),
  "highlightTarget": "#verdictPill" | "#hubSwitcherBar" | "#openHubManualLink" | "#btnTier0" | "#btnTier1" | "#btnTier2" | "#btnQaSeed" | "#checksPanel" | "#pmePanel" | "#qaRosterPanel" | "#historyPanel" | "#tabTestingBtn" | "#tabPmeBtn" | "#hubPmeView" | "#tabMktBtn" | "#hubMarketingView" | null,
  "guideAnchor": "#central-hub" | "#release-testing" | "#pme-console" | "#marketing-engine" | "#glossary"
}`;

  let parsed = null;
  let lastErr = null;
  for (const model of ["gemini-3.5-flash-lite", "gemini-3.5-flash"]) {
    try {
      const resp = await genaiClient.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          temperature: 0.25,
          maxOutputTokens: 1200
        }
      });
      const rawTxt = String(resp.text || "").trim().replace(/^```json\s*|\s*```$/g, "");
      parsed = JSON.parse(rawTxt);
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (!parsed) {
    return { status: 500, payload: { ok: false, error: `AI guide error: ${lastErr?.message || "unavailable"}` } };
  }

  const answer = String(parsed.answer || "").trim() || "I'm ready to help with any screen or button in your Central Command Hub.";
  const spokenSummary = String(parsed.spokenSummary || answer)
    .replace(/[*_`#]/g, "")
    .trim()
    .slice(0, 420);
  const targetView = ["testing", "pme", "marketing"].includes(parsed.targetView) ? parsed.targetView : null;
  const highlightTarget = HUB_POINTER_ALLOWLIST.has(parsed.highlightTarget) ? parsed.highlightTarget : null;
  const guideAnchor = HUB_ANCHOR_ALLOWLIST.has(parsed.guideAnchor) ? parsed.guideAnchor : "#central-hub";

  let audioBase64 = null;
  if (wantVoice && ttsClient && spokenSummary) {
    const voiceName = host === "male" ? "en-GB-Chirp3-HD-Charon" : "en-GB-Chirp3-HD-Kore";
    try {
      const [ttsRes] = await ttsClient.synthesizeSpeech({
        input: { text: spokenSummary },
        voice: { languageCode: "en-GB", name: voiceName },
        audioConfig: { audioEncoding: "MP3", speakingRate: 0.98 }
      });
      const buf = Buffer.isBuffer(ttsRes.audioContent)
        ? ttsRes.audioContent
        : Buffer.from(ttsRes.audioContent, "base64");
      audioBase64 = buf.toString("base64");
    } catch (ttsErr) {
      console.warn("[hub] Chirp 3 HD live synthesis fallback:", ttsErr.message);
    }
  }

  const payload = {
    ok: true,
    answer,
    spokenSummary,
    targetView,
    highlightTarget,
    guideAnchor,
    audioBase64
  };
  if (hubAskCache.size >= 40) {
    const firstKey = hubAskCache.keys().next().value;
    hubAskCache.delete(firstKey);
  }
  hubAskCache.set(cacheKey, payload);
  return { status: 200, payload };
}

async function initIntegratedBackends() {
  // 1. Problem Management Engine (PME)
  if (fs.existsSync(path.join(PME_ROOT, "functions", "api", "consoleApi.js"))) {
    try {
      const storeMod = await import(pathToFileURL(path.join(PME_ROOT, "functions", "lib", "storeAdapter.js")).href);
      const apiMod = await import(pathToFileURL(path.join(PME_ROOT, "functions", "api", "consoleApi.js")).href);
      const pmeStore = storeMod.createMemoryStore();
      pmeRuntime = {
        store: pmeStore,
        handleOpsConsoleApi: apiMod.handleOpsConsoleApi,
        manifestsDir: path.join(PME_ROOT, "manifests")
      };
      await syncReleaseReportsIntoPmeStore();
    } catch (err) {
      console.warn("[hub] PME backend init skipped:", err.message);
    }
  }

  // 2. Marketing Engine
  if (fs.existsSync(path.join(MKT_ROOT, "functions", "content", "creativeQueue.js"))) {
    try {
      const storeMod = await import(pathToFileURL(path.join(MKT_ROOT, "functions", "lib", "store.js")).href);
      const queueMod = await import(pathToFileURL(path.join(MKT_ROOT, "functions", "content", "creativeQueue.js")).href);
      const crmMod = await import(pathToFileURL(path.join(MKT_ROOT, "functions", "crm", "creatorCrm.js")).href);
      const hubMod = await import(pathToFileURL(path.join(MKT_ROOT, "functions", "hub", "eventHub.js")).href);
      const mktStore = new storeMod.InMemoryStore();
      try {
        await crmMod.seedCreators({ store: mktStore, tenantId: "ai-learning" });
      } catch (_) {}
      mktRuntime = {
        store: mktStore,
        handleCreativeQueueApi: queueMod.handleCreativeQueueApi,
        handleCreatorCrmApi: crmMod.handleCreatorCrmApi,
        handleIngestEvent: hubMod.handleIngestEvent,
        handleUnsubscribe: hubMod.handleUnsubscribe
      };
    } catch (err) {
      console.warn("[hub] Marketing Engine backend init skipped:", err.message);
    }
  }
}

async function syncReleaseReportsIntoPmeStore() {
  if (!pmeRuntime) return;
  const runs = loadReleaseHistory(REPORT_DIR, 10);
  for (const r of runs) {
    const id = `rr_${String(r.file || r.generatedAt || Date.now()).replace(/[^a-zA-Z0-9_-]/g, "_")}`;
    await pmeRuntime.store.setDoc("releaseReadiness", id, {
      runId: id,
      tenantId: "ai-learning",
      tier: Number(r.tier ?? 0),
      verdict: r.verdict || "UNKNOWN",
      passedCount: Number(r.passedCount ?? 0),
      failedCount: Number(r.failedCount ?? 0),
      totalCount: Number(r.totalCount ?? 0),
      previewUrl: r.previewUrl || PREVIEW_URL,
      generatedAt: r.generatedAt || new Date().toISOString(),
      results: r.results || []
    });
  }
}

// Express-style req/res adapter for PME & Marketing Engine Cloud Function handlers
async function readRequestBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { resolve(raw); }
    });
    req.on("error", () => resolve({}));
  });
}

function createExpressAdapter(req, res, url, parsedBody) {
  const query = {};
  for (const [k, v] of url.searchParams.entries()) query[k] = v;
  const adaptedReq = {
    method: req.method,
    url: url.pathname + url.search,
    path: url.pathname,
    headers: req.headers,
    query,
    body: parsedBody,
    rawBody: typeof parsedBody === "string" ? Buffer.from(parsedBody) : Buffer.from(JSON.stringify(parsedBody || {}))
  };
  let statusCode = 200;
  const headers = {};
  const adaptedRes = {
    setHeader(k, v) { headers[k] = v; },
    set(k, v) { headers[k] = v; return this; },
    status(c) { statusCode = c; return this; },
    json(obj) {
      headers["Content-Type"] = "application/json; charset=utf-8";
      res.writeHead(statusCode, headers);
      res.end(JSON.stringify(obj));
      return this;
    },
    send(val) {
      if (typeof val === "object" && !Buffer.isBuffer(val)) return this.json(val);
      res.writeHead(statusCode, headers);
      res.end(val);
      return this;
    },
    end(val) {
      res.writeHead(statusCode, headers);
      res.end(val);
    }
  };
  return { adaptedReq, adaptedRes };
}

const currentJob = {
  active: false,
  label: "",
  log: "",
  lastLog: "",
  exitCode: null,
  startedAt: null
};

function startSubprocess(label, args) {
  if (currentJob.active) return false;
  currentJob.active = true;
  currentJob.label = label;
  currentJob.log = "";
  currentJob.exitCode = null;
  currentJob.startedAt = new Date().toISOString();

  const child = spawn(process.execPath, args, { cwd: ROOT, env: process.env });
  const append = (chunk) => {
    currentJob.log = (currentJob.log + chunk.toString("utf8")).slice(-32000);
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  child.on("close", async (code) => {
    currentJob.active = false;
    currentJob.exitCode = code ?? 1;
    currentJob.lastLog = currentJob.log;
    await syncReleaseReportsIntoPmeStore().catch(() => {});
  });
  child.on("error", (err) => {
    append(`\nProcess error: ${err.message}\n`);
    currentJob.active = false;
    currentJob.exitCode = 1;
    currentJob.lastLog = currentJob.log;
  });
  return true;
}

const matrixRunner = {
  status: "idle",
  startedAt: null,
  finishedAt: null,
  durationMs: 0,
  activeSuiteId: null,
  activeSuiteTitle: "",
  totalPlanned: 0,
  passedCount: 0,
  failedCount: 0,
  subtestResults: {}
};

function startMatrixWalkthrough({ suiteId = null, tier = 0 } = {}) {
  if (matrixRunner.status === "running") return false;
  const matrix = buildTestMatrix(ROOT);
  const selected = suiteId
    ? matrix.suites.filter((s) => s.id === suiteId && s.exists)
    : matrix.suites.filter((s) => s.tier <= Number(tier || 0) && s.exists);
  if (!selected.length) return false;

  const startMs = Date.now();
  matrixRunner.status = "running";
  matrixRunner.startedAt = new Date().toISOString();
  matrixRunner.finishedAt = null;
  matrixRunner.durationMs = 0;
  matrixRunner.activeSuiteId = selected[0].id;
  matrixRunner.activeSuiteTitle = selected[0].title;
  matrixRunner.totalPlanned = selected.reduce((sum, s) => sum + s.subtestCount, 0);
  matrixRunner.passedCount = 0;
  matrixRunner.failedCount = 0;
  matrixRunner.subtestResults = {};

  (async () => {
    try {
      for (const suite of selected) {
        matrixRunner.activeSuiteId = suite.id;
        matrixRunner.activeSuiteTitle = suite.title;
        const baseFile = path.basename(suite.relFile);
        await new Promise((resolve) => {
          const child = spawn(process.execPath, ["--test", "--test-reporter=tap", suite.relFile], {
            cwd: ROOT,
            env: { ...process.env, PREVIEW_URL }
          });
          let buf = "";
          let lastKey = null;
          let inYaml = false;
          let yamlLines = [];

          const flushYaml = () => {
            if (!lastKey || !yamlLines.length) return;
            const entry = matrixRunner.subtestResults[lastKey];
            if (!entry) return;
            const joined = yamlLines.join("\n");
            const durM = joined.match(/duration_ms:\s*([\d.]+)/);
            if (durM) entry.durationMs = Number(durM[1]);
            if (entry.status === "fail") {
              const errM = joined.match(/error:\s*['"]?(.+)/);
              entry.error = errM ? errM[1].slice(0, 420) : joined.slice(0, 420);
            }
            yamlLines = [];
          };

          const processLine = (rawLine) => {
            const line = rawLine.replace(/\r$/, "");
            if (/^\s+---$/.test(line)) { inYaml = true; yamlLines = []; return; }
            if (/^\s+\.\.\.$/.test(line)) { inYaml = false; flushYaml(); return; }
            if (inYaml) { yamlLines.push(line.trim()); return; }

            const m = line.match(/^(ok|not ok)\s+\d+\s+-\s+(.+)$/);
            if (!m) return;
            const ok = m[1] === "ok";
            const testName = m[2].trim();
            // Skip suite-level wrapper line matching filename
            if (testName.endsWith(".mjs") || testName === suite.relFile) return;
            const matchedSub = suite.subtests.find((st) => st.rawName === testName)
              || suite.subtests.find((st) => testName.includes(st.rawName) || st.rawName.includes(testName));
            const key = matchedSub ? matchedSub.key : `${baseFile}::${testName}`;
            lastKey = key;
            const prev = matrixRunner.subtestResults[key];
            matrixRunner.subtestResults[key] = {
              status: ok ? "pass" : "fail",
              durationMs: prev?.durationMs ?? null,
              error: ok ? "" : (prev?.error || "")
            };
            if (!prev) {
              if (ok) matrixRunner.passedCount += 1;
              else matrixRunner.failedCount += 1;
            }
          };

          child.stdout.on("data", (chunk) => {
            buf += chunk.toString("utf8");
            const parts = buf.split("\n");
            buf = parts.pop() || "";
            for (const p of parts) processLine(p);
          });
          child.stderr.on("data", () => {});
          child.on("close", (code) => {
            if (buf.trim()) processLine(buf);
            flushYaml();
            // Mark any unmatched subtests if whole file crashed before emitting TAP lines
            for (const st of suite.subtests) {
              if (!matrixRunner.subtestResults[st.key]) {
                const ok = code === 0;
                matrixRunner.subtestResults[st.key] = { status: ok ? "pass" : "fail", durationMs: null, error: ok ? "" : `Suite exited with code ${code}` };
                if (ok) matrixRunner.passedCount += 1;
                else matrixRunner.failedCount += 1;
              }
            }
            resolve();
          });
          child.on("error", (err) => {
            for (const st of suite.subtests) {
              if (!matrixRunner.subtestResults[st.key]) {
                matrixRunner.subtestResults[st.key] = { status: "fail", durationMs: null, error: err.message };
                matrixRunner.failedCount += 1;
              }
            }
            resolve();
          });
        });
      }
    } finally {
      matrixRunner.status = "done";
      matrixRunner.activeSuiteId = null;
      matrixRunner.activeSuiteTitle = "";
      matrixRunner.finishedAt = new Date().toISOString();
      matrixRunner.durationMs = Date.now() - startMs;
    }
  })();

  return true;
}

const MIME_MAP = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};

function serveStaticFile(res, fullPath) {
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    res.writeHead(404); res.end("Not found"); return;
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME_MAP[ext] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(fullPath).pipe(res);
}

function renderCommandGuideHtml(mdText) {
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const inlineFmt = (s) =>
    esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");

  const lines = String(mdText || "").split(/\r?\n/);
  const out = [];
  let inUl = false;
  let inOl = false;
  let inTable = false;
  let tableHeaderDone = false;

  const closeListsAndTables = () => {
    if (inUl) { out.push("</ul>"); inUl = false; }
    if (inOl) { out.push("</ol>"); inOl = false; }
    if (inTable) { out.push("</tbody></table></div>"); inTable = false; tableHeaderDone = false; }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeListsAndTables();
      continue;
    }
    if (/^<a id="([a-z0-9_-]+)"><\/a>$/i.test(line)) {
      closeListsAndTables();
      const id = line.match(/id="([a-z0-9_-]+)"/i)[1];
      out.push(`<div id="${id}" class="anchor-target"></div>`);
      continue;
    }
    if (/^---+$/.test(line)) {
      closeListsAndTables();
      out.push("<hr/>");
      continue;
    }
    if (line.startsWith("|") && line.endsWith("|")) {
      const cells = line.slice(1, -1).split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      if (!inTable) {
        if (inUl) { out.push("</ul>"); inUl = false; }
        if (inOl) { out.push("</ol>"); inOl = false; }
        inTable = true;
        tableHeaderDone = false;
        out.push('<div class="table-wrap"><table><thead><tr>' + cells.map((c) => `<th>${inlineFmt(c)}</th>`).join("") + "</tr></thead><tbody>");
        tableHeaderDone = true;
      } else {
        out.push("<tr>" + cells.map((c) => `<td>${inlineFmt(c)}</td>`).join("") + "</tr>");
      }
      continue;
    }
    if (inTable) { out.push("</tbody></table></div>"); inTable = false; tableHeaderDone = false; }

    if (line.startsWith("> ")) {
      closeListsAndTables();
      out.push(`<blockquote>${inlineFmt(line.slice(2))}</blockquote>`);
      continue;
    }
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeListsAndTables();
      const lvl = hMatch[1].length;
      out.push(`<h${lvl}>${inlineFmt(hMatch[2])}</h${lvl}>`);
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      if (inOl) { out.push("</ol>"); inOl = false; }
      if (!inUl) { out.push("<ul>"); inUl = true; }
      out.push(`<li>${inlineFmt(line.replace(/^[-*]\s+/, ""))}</li>`);
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (!inOl) { out.push("<ol>"); inOl = true; }
      out.push(`<li>${inlineFmt(line.replace(/^\d+\.\s+/, ""))}</li>`);
      continue;
    }
    closeListsAndTables();
    out.push(`<p>${inlineFmt(line)}</p>`);
  }
  closeListsAndTables();

  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AI Learning — Central Command Hub User Guide</title>
  <style>
    :root { --bg:#060b19; --surf:#0c142a; --surf2:#121d3b; --border:rgba(148,163,184,0.22); --text:#f8fafc; --muted:#94a3b8; --blue:#38bdf8; --turq:#2dd4bf; --yellow:#facc15; }
    * { box-sizing:border-box; }
    html, body { margin:0; padding:0; min-height:100dvh; background:radial-gradient(75% 55% at 15% 0%, #102047 0%, var(--bg) 60%); color:var(--text); font-family:"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif; line-height:1.6; }
    .wrap { max-width:1040px; margin:0 auto; padding:20px 18px 48px; }
    .nav { position:sticky; top:0; z-index:20; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding:12px 16px; margin-bottom:20px; border-radius:16px; background:var(--surf); border:1px solid var(--border); }
    .pills { display:flex; flex-wrap:wrap; gap:8px; }
    .pill { padding:6px 12px; border-radius:999px; font-size:12px; font-weight:700; text-decoration:none; background:var(--surf2); border:1px solid var(--border); color:#bae6fd; }
    .pill:hover { border-color:var(--blue); color:#fff; }
    .doc { background:var(--surf); border:1px solid var(--border); border-radius:20px; padding:24px 26px; }
    h1 { margin:0 0 12px; font-size:24px; color:#fff; }
    h2 { margin:28px 0 10px; font-size:19px; color:var(--blue); border-bottom:1px solid var(--border); padding-bottom:6px; }
    h3 { margin:18px 0 8px; font-size:15.5px; color:var(--turq); }
    h4 { margin:14px 0 6px; font-size:14px; color:var(--yellow); }
    p, li { font-size:14px; color:#e2e8f0; }
    blockquote { margin:8px 0 14px; padding:10px 14px; border-left:3px solid var(--turq); background:var(--surf2); border-radius:0 12px 12px 0; font-size:13px; color:#cbd5e1; }
    code { background:#040813; border:1px solid rgba(148,163,184,0.25); padding:1px 6px; border-radius:6px; font-size:12.5px; color:#7dd3fc; }
    hr { border:none; border-top:1px solid var(--border); margin:22px 0; }
    .table-wrap { overflow-x:auto; margin:10px 0 16px; border-radius:12px; border:1px solid var(--border); }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    th, td { text-align:left; padding:10px 12px; border-bottom:1px solid var(--border); vertical-align:top; }
    th { background:var(--surf2); color:#bae6fd; font-size:11.5px; text-transform:uppercase; letter-spacing:0.05em; }
    tr:last-child td { border-bottom:none; }
    .anchor-target { scroll-margin-top:78px; }
  </style>
</head>
<body>
  <div class="wrap">
    <nav class="nav" aria-label="User Guide Sections">
      <a class="pill" href="/">← Back to Central Command Hub</a>
      <div class="pills">
        <a class="pill" href="#central-hub">1. Central Hub</a>
        <a class="pill" href="#release-testing">2. Release Testing</a>
        <a class="pill" href="#pme-console">3. Problem Management</a>
        <a class="pill" href="#marketing-engine">4. Marketing Engine</a>
        <a class="pill" href="#glossary">5. Glossary &amp; Mnemonics</a>
      </div>
    </nav>
    <article class="doc">${out.join("\n")}</article>
  </div>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  const pathname = url.pathname;

  // 1. Living Avatar video & poster assets (HTTP Range enabled)
  if (req.method === "GET" && pathname.startsWith("/assets/studio/guide/")) {
    const fileName = path.basename(pathname);
    if (!/^[a-z0-9_.-]+\.(?:mp4|webp|png)$/i.test(fileName)) {
      res.writeHead(400); res.end(); return;
    }
    const fullPath = path.join(ROOT, "public", "assets", "studio", "guide", fileName);
    if (!fs.existsSync(fullPath)) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(fileName).toLowerCase();
    const contentType = MIME_MAP[ext] || "application/octet-stream";
    const stat = fs.statSync(fullPath);
    const range = req.headers.range;
    if (range) {
      const m = range.match(/bytes=(\d+)-(\d*)/);
      const start = m ? Number(m[1]) : 0;
      const end = m && m[2] ? Math.min(stat.size - 1, Number(m[2])) : stat.size - 1;
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400"
      });
      fs.createReadStream(fullPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        "Content-Length": stat.size,
        "Content-Type": contentType,
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=86400"
      });
      fs.createReadStream(fullPath).pipe(res);
    }
    return;
  }

  // 1B. Studio Chirp 3 HD Hub Guide MP3 clips (/assets/audio/hub_guide/female|male/*.mp3)
  if (req.method === "GET" && pathname.startsWith("/assets/audio/hub_guide/")) {
    const rel = pathname.slice("/assets/audio/hub_guide/".length);
    if (!/^(?:female|male)\/[a-z0-9_-]+\.mp3$/i.test(rel)) {
      res.writeHead(400); res.end(); return;
    }
    const fullPath = path.join(ROOT, "public", "assets", "audio", "hub_guide", rel);
    serveStaticFile(res, fullPath);
    return;
  }

  // 2. Unified Command Hub Root (/)
  if (req.method === "GET" && (pathname === "/" || pathname === "/dashboard.html")) {
    const runs = loadReleaseHistory(REPORT_DIR, 15);
    const qaRoster = loadQaRosterSafe(ROOT);
    const html = renderReleaseDashboardHtml({
      runs,
      qaRoster,
      interactive: true,
      unifiedHub: true,
      pmeAvailable: Boolean(pmeRuntime),
      marketingAvailable: Boolean(mktRuntime),
      previewUrl: PREVIEW_URL
    });
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(html);
    return;
  }

  // 2B. Executive Central Command Hub User Guide (/command-guide)
  if (req.method === "GET" && (pathname === "/command-guide" || pathname === "/guide")) {
    const guidePath = path.join(ROOT, "COMMAND_HUB_USER_GUIDE.md");
    const md = fs.existsSync(guidePath) ? fs.readFileSync(guidePath, "utf8") : "# Command Hub User Guide\n\nGuide file not found.";
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(renderCommandGuideHtml(md));
    return;
  }

  // 2C. Founder Vault — Permanent Auto-Starting Home for Screening Room, Playbook, Runway Model, Investor Reports & Human MOT
  const serveVaultFile = (filePath) => {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404); res.end("Not found"); return;
    }
    const stat = fs.statSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap = {
      ".html": "text/html; charset=utf-8", ".mp4": "video/mp4", ".webp": "image/webp",
      ".png": "image/png", ".jpg": "image/jpeg", ".css": "text/css", ".js": "application/javascript",
      ".md": "text/markdown; charset=utf-8"
    };
    const ct = mimeMap[ext] || "application/octet-stream";
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      const start = m && m[1] ? parseInt(m[1], 10) : 0;
      const end = m && m[2] ? Math.min(parseInt(m[2], 10), stat.size - 1) : stat.size - 1;
      if (start > end || start >= stat.size) {
        res.writeHead(416, { "Content-Range": `bytes */${stat.size}` }); res.end(); return;
      }
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Accept-Ranges": "bytes", "Content-Length": end - start + 1, "Content-Type": ct
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { "Accept-Ranges": "bytes", "Content-Length": stat.size, "Content-Type": ct, "Cache-Control": "no-store" });
    fs.createReadStream(filePath).pipe(res);
  };

  if (req.method === "GET" && (pathname === "/vault" || pathname === "/vault/")) {
    serveVaultFile(path.join(ROOT, "marketing", "vault.html"));
    return;
  }
  if (req.method === "GET" && (pathname === "/vault/mot" || pathname === "/vault/mot.html")) {
    serveVaultFile(path.join(ROOT, "marketing", "FOUNDER_MANUAL_PREPROD_MOT.html"));
    return;
  }
  if (req.method === "GET" && (pathname === "/vault/uat" || pathname === "/vault/uat.html")) {
    serveVaultFile(path.join(ROOT, "marketing", "UAT_MASTER_SIGN_OFF.html"));
    return;
  }
  if (req.method === "GET" && (pathname === "/vault/tutorials" || pathname === "/vault/tutorials/")) {
    serveVaultFile(path.join(ROOT, "marketing", "tutorial-videos", "index.html"));
    return;
  }
  if (req.method === "GET" && pathname.startsWith("/vault/tutorials/")) {
    const base = path.basename(pathname);
    serveVaultFile(path.join(ROOT, "marketing", "tutorial-videos", base));
    return;
  }
  if (req.method === "GET" && pathname === "/api/uat-roster") {
    const uatPath = path.join(ROOT, ".local-secrets", "uat-20-roster.json");
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    if (fs.existsSync(uatPath)) {
      res.end(fs.readFileSync(uatPath, "utf8"));
    } else {
      res.end(JSON.stringify({ ok: false, accounts: [], classroomRealAccounts: [] }));
    }
    return;
  }
  if (req.method === "GET" && (pathname === "/vault/partner-pack" || pathname === "/vault/partner-pack.html")) {
    const packPath = path.join(ROOT, "marketing", "PARTNER_CONSULTATION_AND_MONITORING_PACK.md");
    const md = fs.existsSync(packPath) ? fs.readFileSync(packPath, "utf8") : "# Partner Consultation Pack\n\nNot found.";
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(renderCommandGuideHtml(md));
    return;
  }
  if (req.method === "GET" && (pathname === "/vault/test-matrix" || pathname === "/vault/test-matrix.html")) {
    const matrix = buildTestMatrix(ROOT);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(renderTestMatrixHtml(matrix));
    return;
  }
  if (req.method === "GET" && pathname === "/api/test-matrix") {
    const matrix = buildTestMatrix(ROOT);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ ok: true, matrix, runner: matrixRunner }));
    return;
  }
  if (req.method === "GET" && pathname === "/api/test-matrix/markdown") {
    const md = buildTestRequirementsMarkdown(ROOT);
    res.writeHead(200, { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store" });
    res.end(md);
    return;
  }
  if (req.method === "POST" && pathname === "/api/test-matrix/run") {
    const body = await readRequestBody(req);
    const started = startMatrixWalkthrough(body || {});
    res.writeHead(started ? 202 : 409, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ ok: started, busy: !started, runner: matrixRunner }));
    return;
  }
  if (req.method === "GET" && (pathname.startsWith("/vault/promo/posters/") || pathname.startsWith("/promo/posters/"))) {
    serveVaultFile(path.join(ROOT, "marketing", "promo-videos", "posters", path.basename(pathname)));
    return;
  }
  if (req.method === "GET" && (pathname.startsWith("/vault/promo/") || pathname.startsWith("/promo/"))) {
    const base = path.basename(pathname) || "index.html";
    serveVaultFile(path.join(ROOT, "marketing", "promo-videos", base));
    return;
  }
  if (req.method === "GET" && pathname.startsWith("/vault/reports/")) {
    serveVaultFile(path.join(ROOT, "marketing", "reports", path.basename(pathname)));
    return;
  }
  if (req.method === "GET" && pathname.startsWith("/assets/")) {
    const safeRel = path.normalize(pathname.slice(1)).replace(/^(\.\.(\/|\\|$))+/, "");
    const pubPath = path.join(ROOT, "public", safeRel);
    if (fs.existsSync(pubPath) && fs.statSync(pubPath).isFile()) {
      serveVaultFile(pubPath);
      return;
    }
  }

  // 3. Problem Management Engine (PME) UI & Live Local API (/pme, /docs, /js/consoleApp.js, /api/ops/*)
  if (req.method === "GET" && (pathname === "/pme" || pathname === "/pme/")) {
    serveStaticFile(res, path.join(PME_ROOT, "public", "index.html"));
    return;
  }
  if (req.method === "GET" && (pathname === "/docs" || pathname === "/pme/docs")) {
    serveStaticFile(res, path.join(PME_ROOT, "public", "docs.html"));
    return;
  }
  if (req.method === "GET" && (pathname === "/js/consoleApp.js" || pathname === "/js/docsPortal.js")) {
    serveStaticFile(res, path.join(PME_ROOT, "public", pathname.slice(1)));
    return;
  }
  if (pathname.startsWith("/api/ops") && pmeRuntime) {
    const body = await readRequestBody(req);
    const { adaptedReq, adaptedRes } = createExpressAdapter(req, res, url, body);
    await pmeRuntime.handleOpsConsoleApi(adaptedReq, adaptedRes, {
      store: pmeRuntime.store,
      manifestsDir: pmeRuntime.manifestsDir,
      // Auto-authenticate localhost owner as Commander so 1-click PME tab works without pasting tokens
      verifyAuth: async () => ({ authenticated: true, role: "Commander", uid: "local-owner", email: "owner@localhost" })
    });
    return;
  }

  // 4. Marketing Engine UI & Live Local API (/marketing, /js/queueApp.js, /api/queue/*, /api/crm/*, /api/events)
  if (req.method === "GET" && (pathname === "/marketing" || pathname === "/marketing/")) {
    serveStaticFile(res, path.join(MKT_ROOT, "public", "index.html"));
    return;
  }
  if (req.method === "GET" && pathname === "/js/queueApp.js") {
    serveStaticFile(res, path.join(MKT_ROOT, "public", "js", "queueApp.js"));
    return;
  }
  if ((pathname.startsWith("/api/queue") || pathname.startsWith("/api/crm") || pathname === "/api/events" || pathname === "/api/unsubscribe") && mktRuntime) {
    const body = await readRequestBody(req);
    const { adaptedReq, adaptedRes } = createExpressAdapter(req, res, url, body);
    // Provide local admin key header automatically so the localhost owner can browse/approve without friction
    if (!adaptedReq.headers["x-admin-key"] && process.env.MARKETING_ADMIN_API_KEY) {
      adaptedReq.headers["x-admin-key"] = process.env.MARKETING_ADMIN_API_KEY;
    }
    const localVerifyAuth = async () => ({ authorized: true, actor: "local-owner" });
    if (pathname.startsWith("/api/queue")) {
      await mktRuntime.handleCreativeQueueApi(adaptedReq, adaptedRes, { store: mktRuntime.store, verifyAuth: localVerifyAuth });
    } else if (pathname.startsWith("/api/crm")) {
      await mktRuntime.handleCreatorCrmApi(adaptedReq, adaptedRes, { store: mktRuntime.store, verifyAuth: localVerifyAuth });
    } else if (pathname === "/api/events") {
      await mktRuntime.handleIngestEvent(adaptedReq, adaptedRes, { store: mktRuntime.store });
    } else {
      await mktRuntime.handleUnsubscribe(adaptedReq, adaptedRes, { store: mktRuntime.store });
    }
    return;
  }

  // 5. Release Hub Control API (/api/hub/*)
  if (req.method === "GET" && pathname === "/api/hub/state") {
    const runs = loadReleaseHistory(REPORT_DIR, 15);
    const qaRoster = loadQaRosterSafe(ROOT);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ ok: true, runs, qaRoster, pmeAvailable: Boolean(pmeRuntime), marketingAvailable: Boolean(mktRuntime) }));
    return;
  }
  if (req.method === "GET" && pathname === "/api/hub/job") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(currentJob));
    return;
  }
  if (req.method === "POST" && pathname === "/api/hub/run") {
    const tier = Math.max(0, Math.min(2, Number(url.searchParams.get("tier") || 0)));
    const ok = startSubprocess(`Release Suite · Tier ${tier}`, ["tests/run_release_suite.mjs", `--tier=${tier}`]);
    res.writeHead(ok ? 202 : 409, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok, busy: !ok, tier }));
    return;
  }
  if (req.method === "POST" && pathname === "/api/hub/seed-qa") {
    const ok = startSubprocess("Provision / Sync 6 Dedicated QA Accounts", ["tests/setup_qa_accounts.mjs", "--apply"]);
    res.writeHead(ok ? 202 : 409, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok, busy: !ok }));
    return;
  }
  if (req.method === "POST" && pathname === "/api/hub/sync-staging") {
    const body = await readRequestBody(req);
    const allowedGroups = new Set(["pricing", "themes", "courses", "lessons", "vocabulary", "phonology", "ownerProfile"]);
    const rawCols = Array.isArray(body?.collections) ? body.collections : ["pricing", "themes", "courses", "lessons", "vocabulary", "phonology", "ownerProfile"];
    const safeCols = rawCols.filter((c) => allowedGroups.has(String(c)));
    if (!safeCols.length) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: "Select at least one data subset to sync." }));
      return;
    }
    const args = [
      "scripts/sync_live_to_staging.mjs",
      `--collections=${safeCols.join(",")}`,
      `--lessons-limit=${body?.lessonsLimit === "all" ? "all" : Math.max(1, Number(body?.lessonsLimit) || 50)}`,
      `--vocab-limit=${body?.vocabLimit === "all" ? "all" : Math.max(1, Number(body?.vocabLimit) || 250)}`,
      `--phonology-limit=${body?.phonologyLimit === "all" ? "all" : Math.max(1, Number(body?.phonologyLimit) || 250)}`
    ];
    if (body?.reset === true) args.push("--reset");
    const label = body?.reset
      ? `Reset & Sync Live → Staging (${safeCols.join(", ")})`
      : `Sync Live → Staging DB (${safeCols.join(", ")})`;
    const ok = startSubprocess(label, args);
    res.writeHead(ok ? 202 : 409, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok, busy: !ok, collections: safeCols }));
    return;
  }
  if (req.method === "POST" && pathname === "/api/hub/ask") {
    const body = await readRequestBody(req);
    const result = await handleHubAsk(body);
    res.writeHead(result.status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(result.payload));
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ ok: false, error: "Not found" }));
});

await initIntegratedBackends();
server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n  ==================================================================`);
  console.log(`  AI LEARNING CENTRAL COMMAND HUB:  http://127.0.0.1:${PORT}`);
  console.log(`    - Tab 1: AI Learning & Release Testing Hub  (/)`);
  console.log(`    - Tab 2: Problem Management Engine (PME)    (/pme) [${pmeRuntime ? "LIVE" : "offline"}]`);
  console.log(`    - Tab 3: Marketing Engine & Creator CRM     (/marketing) [${mktRuntime ? "LIVE" : "offline"}]`);
  console.log(`  Press Ctrl+C to stop.`);
  console.log(`  ==================================================================\n`);
});
