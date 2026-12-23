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
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  loadReleaseHistory,
  loadQaRosterSafe,
  renderReleaseDashboardHtml
} from "./lib/render_release_dashboard.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SCRATCH_ROOT = "C:\\Users\\ACER\\.gemini\\antigravity\\scratch";
const PME_ROOT = path.join(SCRATCH_ROOT, "Problem Management Engine");
const MKT_ROOT = path.join(SCRATCH_ROOT, "Marketing Engine");
const REPORT_DIR = path.join(ROOT, ".local-secrets", "release-reports");
const PREVIEW_URL = process.env.PREVIEW_URL || "https://enduring-victor-460703-a2--v1-preview-u2wu2zph.web.app";
const PORT = Number(process.argv.find((a) => a.startsWith("--port="))?.split("=")[1] || 4177);

// --- Lazy-load PME & Marketing Engine local backends so all 3 systems work live in 1 hub ---
let pmeRuntime = null;
let mktRuntime = null;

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

const MIME_MAP = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp4": "video/mp4",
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
    if (pathname.startsWith("/api/queue")) {
      await mktRuntime.handleCreativeQueueApi(adaptedReq, adaptedRes, { store: mktRuntime.store });
    } else if (pathname.startsWith("/api/crm")) {
      await mktRuntime.handleCreatorCrmApi(adaptedReq, adaptedRes, { store: mktRuntime.store });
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
