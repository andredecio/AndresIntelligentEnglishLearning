// tests/release_hub.mjs
// Local Interactive Release & Business Testing Command Hub (http://127.0.0.1:4177)
// Lets the owner click 1 button to run Tier 0 / Tier 1 / Tier 2 checks or sync QA accounts
// and watch live progress + GO/NO-GO scorecards in a clean twilight browser GUI.
//
// Usage: node tests/release_hub.mjs [--port=4177]

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  loadReleaseHistory,
  loadQaRosterSafe,
  renderReleaseDashboardHtml
} from "./lib/render_release_dashboard.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const REPORT_DIR = path.join(ROOT, ".local-secrets", "release-reports");
const PREVIEW_URL = process.env.PREVIEW_URL || "https://enduring-victor-460703-a2--v1-preview-u2wu2zph.web.app";
const PORT = Number(process.argv.find((a) => a.startsWith("--port="))?.split("=")[1] || 4177);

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
  child.on("close", (code) => {
    currentJob.active = false;
    currentJob.exitCode = code ?? 1;
    currentJob.lastLog = currentJob.log;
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
  ".mp4": "video/mp4",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);

  // Serve Clara/Oliver living avatar clips & posters cleanly from public/assets/studio/guide/ (supports HTTP Range for smooth video seeking)
  if (req.method === "GET" && url.pathname.startsWith("/assets/studio/guide/")) {
    const fileName = path.basename(url.pathname);
    if (!/^[a-z0-9_.-]+\.(?:mp4|webp|png)$/i.test(fileName)) {
      res.writeHead(400); res.end(); return;
    }
    const fullPath = path.join(ROOT, "public", "assets", "studio", "guide", fileName);
    if (!fs.existsSync(fullPath)) {
      res.writeHead(404); res.end(); return;
    }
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

  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/dashboard.html")) {
    const runs = loadReleaseHistory(REPORT_DIR, 15);
    const qaRoster = loadQaRosterSafe(ROOT);
    const html = renderReleaseDashboardHtml({ runs, qaRoster, interactive: true, previewUrl: PREVIEW_URL });
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(html);
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/hub/state") {
    const runs = loadReleaseHistory(REPORT_DIR, 15);
    const qaRoster = loadQaRosterSafe(ROOT);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ ok: true, runs, qaRoster }));
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/hub/job") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(currentJob));
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/hub/run") {
    const tier = Math.max(0, Math.min(2, Number(url.searchParams.get("tier") || 0)));
    const ok = startSubprocess(`Release Suite · Tier ${tier}`, ["tests/run_release_suite.mjs", `--tier=${tier}`]);
    res.writeHead(ok ? 202 : 409, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok, busy: !ok, tier }));
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/hub/seed-qa") {
    const ok = startSubprocess("Provision / Sync 6 Dedicated QA Accounts", ["tests/setup_qa_accounts.mjs", "--apply"]);
    res.writeHead(ok ? 202 : 409, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok, busy: !ok }));
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ ok: false, error: "Not found" }));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n  AI Learning Release Command Hub running at: http://127.0.0.1:${PORT}`);
  console.log(`  Press Ctrl+C to stop.\n`);
});
