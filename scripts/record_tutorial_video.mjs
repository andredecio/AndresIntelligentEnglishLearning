// scripts/record_tutorial_video.mjs
// Automated Live Button-by-Button Tutorial Video Studio for AI Learning Education Ltd
// - Launches visible Chrome (or --headless) at 1280x720 so the Founder can watch every click live
// - Injects unmistakable branded VIDEO TUTORIAL cinema frame, step badge, glowing cursor, click ripples,
//   dynamic smooth ZOOM-IN / ZOOM-OUT onto exact buttons & form fields, and crisp bottom visual captions
// - Synthesizes synced Chirp 3 HD studio commentary per step (cached in .local-secrets/tutorial-audio-cache)
// - Captures frames via CDP Page.startScreencast and encodes crisp 1280x720 H.264 MP4 + WebP poster via ffmpeg
//
// Usage:
//   node scripts/record_tutorial_video.mjs --clip=1
//   node scripts/record_tutorial_video.mjs --clip=2
//   node scripts/record_tutorial_video.mjs --clip=3
//   node scripts/record_tutorial_video.mjs --clip=all [--headless]

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const OUT_DIR = path.join(ROOT, "marketing", "tutorial-videos");
const AUDIO_CACHE_DIR = path.join(ROOT, ".local-secrets", "tutorial-audio-cache");
const BASE_URL = process.env.TUTORIAL_BASE_URL || "https://ailearningeducation.com";
const HEADLESS = process.argv.includes("--headless");
const CLIP_ARG = (process.argv.find((a) => a.startsWith("--clip=")) || "--clip=1").split("=")[1];

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(AUDIO_CACHE_DIR, { recursive: true });

// --- 1. Chirp 3 HD Studio Commentary Generator (Cached locally so re-runs cost $0.00) ---
let ttsClient = null;
function getTtsClient() {
  if (ttsClient !== null) return ttsClient;
  const keyFile = path.join(ROOT, ".local-secrets", "key.json");
  if (!fs.existsSync(keyFile)) {
    ttsClient = false;
    return false;
  }
  try {
    const req = createRequire(path.join(ROOT, "functions", "package.json"));
    const textToSpeech = req("@google-cloud/text-to-speech");
    ttsClient = new textToSpeech.TextToSpeechClient({ keyFilename: keyFile });
    return ttsClient;
  } catch (err) {
    console.warn("[tutorial] Cloud TTS init skipped:", err.message);
    ttsClient = false;
    return false;
  }
}

function getAudioDurationSec(mp3Path) {
  try {
    const out = execFileSync("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      mp3Path
    ], { encoding: "utf8" }).trim();
    const d = Number(out);
    return Number.isFinite(d) && d > 0.3 ? d : 3.5;
  } catch (_) {
    return 3.5;
  }
}

async function synthesizeCommentary(text, voiceName = "en-GB-Chirp3-HD-Kore") {
  const hash = crypto.createHash("sha1").update(`${voiceName}|${text}`).digest("hex").slice(0, 14);
  const mp3Path = path.join(AUDIO_CACHE_DIR, `narr_${hash}.mp3`);
  if (fs.existsSync(mp3Path) && fs.statSync(mp3Path).size > 500) {
    return { mp3Path, durationSec: getAudioDurationSec(mp3Path) };
  }
  const client = getTtsClient();
  if (!client) {
    // Fallback silent track sized to reading speed (~14 chars/sec)
    const est = Math.max(2.6, Math.min(9, text.length / 14));
    execFileSync("ffmpeg", [
      "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
      "-t", est.toFixed(2), "-q:a", "4", mp3Path
    ], { stdio: "ignore" });
    return { mp3Path, durationSec: est };
  }
  const [resp] = await client.synthesizeSpeech({
    input: { text },
    voice: { languageCode: "en-GB", name: voiceName },
    audioConfig: { audioEncoding: "MP3", speakingRate: 0.96 }
  });
  fs.writeFileSync(mp3Path, Buffer.from(resp.audioContent, "base64"));
  return { mp3Path, durationSec: getAudioDurationSec(mp3Path) };
}

// --- 2. Lightweight Chrome CDP Client (Native Node WebSocket) ---
async function launchChrome(port) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-tut-chrome-"));
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    "--window-size=1296,810",
    "--window-position=80,50",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-infobars",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--autoplay-policy=no-user-gesture-required",
    "about:blank"
  ];
  if (HEADLESS) args.push("--headless=new");
  const proc = spawn(CHROME_PATH, args, { stdio: "ignore" });

  let wsUrl = "";
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch (_) {}
  }
  if (!wsUrl) throw new Error("Chrome CDP did not start in time.");

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", rej, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result || {});
    } else if (msg.method && listeners.has(msg.method)) {
      for (const fn of listeners.get(msg.method)) fn(msg.params || {});
    }
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  const on = (method, fn) => {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false
  });

  return {
    send,
    on,
    evalJs: async (expression) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) {
        throw new Error(r.exceptionDetails.text || "Runtime eval error");
      }
      return r.result?.value;
    },
    close: async () => {
      try { ws.close(); } catch (_) {}
      try { proc.kill(); } catch (_) {}
      await new Promise((r) => setTimeout(r, 400));
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
    }
  };
}

// --- 3. Branded Video Tutorial Overlay + Smooth Zoom-In / Zoom-Out + Glowing Cursor ---
const OVERLAY_BOOT_JS = `(() => {
  if (document.getElementById("__aiTutRoot")) return true;
  const style = document.createElement("style");
  style.id = "__aiTutStyle";
  style.textContent = \`
    body { transition: transform 1100ms cubic-bezier(0.22, 1, 0.36, 1), transform-origin 1100ms cubic-bezier(0.22, 1, 0.36, 1); will-change: transform; }
    #__aiTutFrame {
      position: fixed; inset: 0; pointer-events: none; z-index: 2147483640;
      border: 4px solid rgba(250, 204, 21, 0.78);
      box-shadow: inset 0 0 36px rgba(45, 212, 191, 0.22);
    }
    #__aiTutBadge {
      position: fixed; top: 14px; left: 16px; z-index: 2147483645; pointer-events: none;
      display: inline-flex; align-items: center; gap: 9px;
      padding: 7px 15px; border-radius: 999px;
      background: linear-gradient(90deg, rgba(11, 18, 38, 0.96), rgba(15, 32, 58, 0.96));
      border: 1.5px solid rgba(250, 204, 21, 0.9);
      color: #fef08a; font-family: Inter, system-ui, sans-serif;
      font-size: 13px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase;
      box-shadow: 0 8px 24px rgba(0,0,0,0.55);
    }
    #__aiTutDot {
      width: 9px; height: 9px; border-radius: 50%; background: #2dd4bf;
      box-shadow: 0 0 10px #2dd4bf;
    }
    #__aiTutCaption {
      position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%);
      z-index: 2147483645; pointer-events: none; max-width: 960px; width: calc(100% - 64px);
      background: linear-gradient(135deg, rgba(7, 13, 28, 0.96), rgba(14, 26, 50, 0.96));
      border: 1.5px solid rgba(250, 204, 21, 0.72);
      border-radius: 16px; padding: 11px 20px; text-align: center;
      color: #f8fafc; font-family: Inter, system-ui, sans-serif;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.68);
    }
    #__aiTutStepTitle {
      font-size: 12px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase;
      color: #5eead4; margin-bottom: 3px;
    }
    #__aiTutStepText {
      font-size: 16px; font-weight: 600; color: #ffffff; line-height: 1.38;
    }
    #__aiTutSpotlight {
      position: fixed; z-index: 2147483643; pointer-events: none; display: none;
      border-radius: 12px; border: 3px solid #facc15;
      box-shadow: 0 0 0 6px rgba(250, 204, 21, 0.28), 0 0 28px rgba(45, 212, 191, 0.65);
      transition: all 340ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #__aiTutCursor {
      position: fixed; left: 640px; top: 360px; z-index: 2147483647; pointer-events: none;
      width: 28px; height: 28px; margin-left: -4px; margin-top: -4px;
      transition: left 560ms cubic-bezier(0.22, 1, 0.36, 1), top 560ms cubic-bezier(0.22, 1, 0.36, 1);
      filter: drop-shadow(0 4px 8px rgba(0,0,0,0.65));
    }
    .__aiTutRipple {
      position: fixed; z-index: 2147483646; pointer-events: none;
      width: 26px; height: 26px; margin-left: -13px; margin-top: -13px;
      border-radius: 50%; border: 3px solid #2dd4bf; background: rgba(250, 204, 21, 0.42);
      transform: scale(0.4); opacity: 1;
      transition: transform 460ms ease-out, opacity 460ms ease-out;
    }
  \`;
  document.head.appendChild(style);
  const root = document.createElement("div");
  root.id = "__aiTutRoot";
  root.innerHTML = \`
    <div id="__aiTutFrame"></div>
    <div id="__aiTutBadge"><span id="__aiTutDot"></span><span id="__aiTutBadgeText">VIDEO TUTORIAL · AI LEARNING</span></div>
    <div id="__aiTutSpotlight"></div>
    <div id="__aiTutCaption">
      <div id="__aiTutStepTitle">AI Learning Guided Walkthrough</div>
      <div id="__aiTutStepText">Preparing live tutorial…</div>
    </div>
    <div id="__aiTutCursor">
      <svg viewBox="0 0 28 28" width="28" height="28">
        <path d="M4 2 L24 13 L15 15.5 L12 24 Z" fill="#facc15" stroke="#070b17" stroke-width="2" stroke-linejoin="round"/>
      </svg>
    </div>
  \`;
  // Attach directly to <html> OUTSIDE <body> so zooming <body> keeps cinema frame & captions rock-steady at 1.0x!
  document.documentElement.appendChild(root);

  window.__aiTut = {
    setBanner(badge, title, text) {
      const b = document.getElementById("__aiTutBadgeText");
      const t = document.getElementById("__aiTutStepTitle");
      const x = document.getElementById("__aiTutStepText");
      if (b) b.textContent = badge;
      if (t) t.textContent = title;
      if (x) x.textContent = text;
    },
    zoomIn(selector, scale = 1.52) {
      const el = selector ? document.querySelector(selector) : null;
      const sp = document.getElementById("__aiTutSpotlight");
      if (!el) { if (sp) sp.style.display = "none"; return null; }
      el.scrollIntoView({ behavior: "instant", block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      const cx = Math.max(100, Math.min(window.innerWidth - 100, r.left + r.width / 2));
      const cy = Math.max(90, Math.min(window.innerHeight - 130, r.top + r.height / 2));
      const cur = document.getElementById("__aiTutCursor");
      if (cur) { cur.style.left = cx + "px"; cur.style.top = cy + "px"; }
      document.body.style.transformOrigin = (cx + window.scrollX) + "px " + (cy + window.scrollY) + "px";
      document.body.style.transform = "scale(" + scale + ")";
      if (sp) {
        const sw = Math.min(window.innerWidth - 40, (r.width + 14) * scale);
        const sh = Math.min(window.innerHeight - 120, (r.height + 14) * scale);
        sp.style.display = "block";
        sp.style.left = Math.max(14, cx - sw / 2) + "px";
        sp.style.top = Math.max(14, cy - sh / 2) + "px";
        sp.style.width = sw + "px";
        sp.style.height = sh + "px";
      }
      return { cx, cy };
    },
    zoomOut() {
      document.body.style.transform = "scale(1)";
      const sp = document.getElementById("__aiTutSpotlight");
      if (sp) sp.style.display = "none";
    },
    clickRipple(selector) {
      const el = selector ? document.querySelector(selector) : null;
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const rip = document.createElement("div");
      rip.className = "__aiTutRipple";
      rip.style.left = cx + "px";
      rip.style.top = cy + "px";
      document.documentElement.appendChild(rip);
      requestAnimationFrame(() => { rip.style.transform = "scale(3.0)"; rip.style.opacity = "0"; });
      setTimeout(() => rip.remove(), 500);
      el.click();
      return true;
    },
    async typeSlowly(selector, text) {
      const el = selector ? document.querySelector(selector) : null;
      if (!el) return false;
      el.focus();
      el.value = "";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      for (const ch of String(text || "")) {
        el.value += ch;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 85));
      }
      return true;
    }
  };
  return true;
})()`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForSelector(chrome, selector, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const found = await chrome.evalJs(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })()`);
      if (found) return true;
    } catch (_) {}
    await sleep(220);
  }
  return false;
}

// --- 4. Real-Time Frame Capture Engine (Pause-Safe Timeline + Strictly Synchronous Audio!) ---
async function recordClip({ id, filename, title, steps }) {
  console.log(`\n=== Recording Tutorial Clip: ${title} ===`);
  const chrome = await launchChrome(9320 + Number(id));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `ai-tut-frames-${id}-`));
  const frames = [];
  const audioEvents = [];
  let recording = false;
  let timelineSec = 0;
  let lastTickMs = 0;

  const advanceClock = () => {
    const now = Date.now();
    if (recording && lastTickMs > 0) {
      timelineSec += Math.min(0.6, (now - lastTickMs) / 1000);
    }
    lastTickMs = now;
  };
  const pauseRecording = () => { advanceClock(); recording = false; };
  const resumeRecording = () => { lastTickMs = Date.now(); recording = true; };

  chrome.on("Page.screencastFrame", async (params) => {
    try {
      await chrome.send("Page.screencastFrameAck", { sessionId: params.sessionId });
    } catch (_) {}
    if (!recording) return;
    advanceClock();
    const framePath = path.join(tmpDir, `f_${String(frames.length).padStart(5, "0")}.jpg`);
    fs.writeFileSync(framePath, Buffer.from(params.data, "base64"));
    frames.push({ framePath, tSec: timelineSec });
  });

  // Pre-synthesize all step voiceovers so timing is exact during live playback!
  const preparedSteps = [];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    const audio = await synthesizeCommentary(st.narration);
    preparedSteps.push({ ...st, ...audio, index: i + 1, total: steps.length });
  }

  try {
    await chrome.send("Page.navigate", { url: preparedSteps[0].url });
    await waitForSelector(chrome, preparedSteps[0].waitFor || preparedSteps[0].targetSelector || "body", 15000);
    await sleep(600);
    await chrome.evalJs(OVERLAY_BOOT_JS);

    await chrome.send("Page.startScreencast", {
      format: "jpeg",
      quality: 90,
      maxWidth: 1280,
      maxHeight: 720,
      everyNthFrame: 1
    });
    resumeRecording();

    const heartbeat = setInterval(() => {
      if (!recording) return;
      chrome.evalJs("document.getElementById('__aiTutDot') && (document.getElementById('__aiTutDot').style.opacity = document.getElementById('__aiTutDot').style.opacity === '0.7' ? '1' : '0.7')").catch(() => {});
    }, 100);

    let prevAudioEndSec = -1.2;
    for (const st of preparedSteps) {
      // Pause recording cleanly during navigation/loading so ZERO dead air or waiting spinners appear in the video!
      if (st.url && st.index > 1) {
        pauseRecording();
        await chrome.send("Page.navigate", { url: st.url });
      }
      if (st.waitFor) {
        pauseRecording();
        const ok = await waitForSelector(chrome, st.waitFor, 18000);
        if (!ok) throw new Error(`Visual sync gate failed: selector "${st.waitFor}" did not appear for Step ${st.index}`);
        await sleep(350);
      }
      await chrome.evalJs(OVERLAY_BOOT_JS);
      // ALWAYS show the full page / full Word Mastery panel at 1.0x FIRST before gently zooming in!
      await chrome.evalJs("window.__aiTut.zoomOut()");
      if (st.beforeZoomJs) {
        pauseRecording();
        await chrome.evalJs(st.beforeZoomJs);
        await sleep(250);
      }
      resumeRecording();

      const badge = `VIDEO TUTORIAL · STEP ${st.index} OF ${st.total}`;
      const stepTitle = `Step ${st.index} of ${st.total} · ${st.stepTitle}`;
      await chrome.evalJs(`window.__aiTut.setBanner(${JSON.stringify(badge)}, ${JSON.stringify(stepTitle)}, ${JSON.stringify(st.caption || st.narration)})`);

      // Give the viewer 1.4s of unhurried full-screen orientation at 1.0x AND mathematically guarantee ZERO audio overlap!
      await sleep(1400);
      advanceClock();
      const stepStartSec = Math.max(timelineSec, prevAudioEndSec + 1.15);
      if (stepStartSec > timelineSec) {
        await sleep(Math.round((stepStartSec - timelineSec) * 1000));
        advanceClock();
      }
      audioEvents.push({ mp3Path: st.mp3Path, startSec: stepStartSec, durationSec: st.durationSec });
      prevAudioEndSec = stepStartSec + st.durationSec;
      console.log(`  [${stepStartSec.toFixed(1)}s -> ${prevAudioEndSec.toFixed(1)}s] ${stepTitle}`);

      const narrMs = Math.round(st.durationSec * 1000);

      // Show full page for the opening moment, then gently zoom in on the highlighted control!
      if (st.targetSelector) {
        await sleep(800);
        const pos = await chrome.evalJs(`window.__aiTut.zoomIn(${JSON.stringify(st.targetSelector)}, ${st.zoomScale || 1.45})`);
        if (!pos) console.warn(`  [warn] targetSelector not visible: ${st.targetSelector}`);
      }

      const preActionMs = Math.max(1200, Math.round(narrMs * 0.42));
      await sleep(preActionMs);

      // Execute synchronous live interaction (character-by-character typing OR click ripple) while zoomed in!
      const actionStart = Date.now();
      if (st.typeText && st.targetSelector) {
        await chrome.evalJs(`window.__aiTut.typeSlowly(${JSON.stringify(st.targetSelector)}, ${JSON.stringify(st.typeText)})`);
      } else if (st.actionJs) {
        await chrome.evalJs(st.actionJs);
      } else if (st.clickTarget && st.targetSelector) {
        await chrome.evalJs(`window.__aiTut.clickRipple(${JSON.stringify(st.targetSelector)})`);
      }
      const actionElapsed = Date.now() - actionStart;

      // Hold calmly so the viewer absorbs the result, then gently zoom back out to 1.0x with breathing room!
      const remainingMs = Math.max(1400, narrMs - preActionMs - actionElapsed + 1100);
      await sleep(Math.round(remainingMs * 0.48));
      if (st.targetSelector) {
        await chrome.evalJs("window.__aiTut && window.__aiTut.zoomOut()").catch(() => {});
      }
      await sleep(Math.max(1100, Math.round(remainingMs * 0.52)));
    }

    clearInterval(heartbeat);
    await sleep(600);
    pauseRecording();
    await chrome.send("Page.stopScreencast").catch(() => {});

    const totalDurSec = Math.max(3, timelineSec);
    console.log(`  Captured ${frames.length} live frames across ${totalDurSec.toFixed(1)}s. Encoding MP4...`);
    if (frames.length < 3) throw new Error("Too few frames captured.");

    // Build ffmpeg concat demuxer script with exact frame durations matching wall-clock timestamps
    const concatPath = path.join(tmpDir, "frames.txt");
    const concatLines = [];
    for (let i = 0; i < frames.length; i++) {
      const nextT = i + 1 < frames.length ? frames[i + 1].tSec : totalDurSec;
      const dur = Math.max(0.03, Math.min(2.5, nextT - frames[i].tSec));
      concatLines.push(`file '${frames[i].framePath.replace(/\\/g, "/")}'`);
      concatLines.push(`duration ${dur.toFixed(4)}`);
    }
    concatLines.push(`file '${frames[frames.length - 1].framePath.replace(/\\/g, "/")}'`);
    fs.writeFileSync(concatPath, concatLines.join("\n"), "utf8");

    // Mix all step narration MP3s at their exact wall-clock timestamps
    const mp4Path = path.join(OUT_DIR, filename);
    const posterPath = path.join(OUT_DIR, filename.replace(/\.mp4$/i, ".webp"));
    const ffArgs = ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", concatPath];
    const filterParts = [];
    const mixInputs = [];
    audioEvents.forEach((ev, idx) => {
      ffArgs.push("-i", ev.mp3Path);
      const delayMs = Math.round(ev.startSec * 1000);
      filterParts.push(`[${idx + 1}:a]adelay=${delayMs}|${delayMs},volume=1.15[a${idx}]`);
      mixInputs.push(`[a${idx}]`);
    });
    filterParts.push(`${mixInputs.join("")}amix=inputs=${audioEvents.length}:duration=longest:normalize=0[aout]`);

    ffArgs.push(
      "-filter_complex", filterParts.join(";"),
      "-map", "0:v:0",
      "-map", "[aout]",
      "-r", "24",
      "-vf", "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2",
      "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-level", "3.1", "-pix_fmt", "yuv420p", "-crf", "24",
      "-c:a", "aac", "-b:a", "128k",
      "-movflags", "+faststart",
      "-t", (totalDurSec + 0.5).toFixed(2),
      mp4Path
    );

    execFileSync("ffmpeg", ffArgs, { stdio: "ignore" });

    // Generate lightweight WebP poster from mid-video frame
    const midFrame = frames[Math.floor(frames.length * 0.35)].framePath;
    execFileSync("ffmpeg", ["-y", "-i", midFrame, "-vf", "scale=640:-1", "-q:v", "80", posterPath], { stdio: "ignore" });

    const sizeKb = Math.round(fs.statSync(mp4Path).size / 1024);
    console.log(`  SUCCESS: ${mp4Path} (${sizeKb} KB, ${totalDurSec.toFixed(1)}s)`);
    return { mp4Path, posterPath, sizeKb, durationSec: Number(totalDurSec.toFixed(1)) };
  } finally {
    await chrome.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
}

// --- 5. Pilot Tutorial Definitions (Natural Human Pace + Zoom-In/Zoom-Out + Commentary) ---
const CLIPS = {
  "1": {
    id: 1,
    filename: "01_free_library_and_word_clearing.mp4",
    title: "Browse the Free Global Library & Tap Any Word for Syllables & Phonemes",
    steps: [
      {
        url: `${BASE_URL}/library`,
        waitFor: "a[href*='/session/']",
        stepTitle: "Filter the Free Global Library by CEFR Level",
        caption: "Browse 63 free International English lessons across A0 to C2 — tap any CEFR chip like B1.",
        narration: "Welcome to the AI Learning Free Global Library. Let's zoom in on the level bar and tap B1 Intermediate to filter lessons immediately.",
        targetSelector: "#cefrChipRow button[data-cefr='B1']",
        zoomScale: 1.62,
        clickTarget: true
      },
      {
        waitFor: "a[href^='/session/'][href*='_b1']",
        stepTitle: "Launch Any B1 Lesson Free With One Click",
        caption: "Only B1 Intermediate lessons now appear. Click 'Play Free →' on any card — zero sign-in required.",
        narration: "Now only B1 Intermediate lessons appear on screen. Let's zoom into Play Free and launch this four-stage interactive B1 lesson right away.",
        targetSelector: "a[href^='/session/'][href*='_b1']",
        zoomScale: 1.55,
        clickTarget: true,
        zoomOut: false
      },
      {
        waitFor: "#stageBar button[data-stage='consolidation']",
        stepTitle: "Open Stage 3 · Reading & Vocabulary Story",
        caption: "Click Stage 3 (Practice & Games) and open 'Reading / Clips' to read the story with glowing vocabulary.",
        narration: "Your lesson opens in the Broadcast Studio welcome screen. Now let's zoom into Stage Three and open the Reading Story where key vocabulary glows in turquoise.",
        targetSelector: "#stageBar button[data-stage='consolidation']",
        zoomScale: 1.55,
        actionJs: `(() => {
          window.__aiTut.clickRipple("#stageBar button[data-stage='consolidation']");
          setTimeout(() => {
            const readBtn = document.querySelector("#subtabBar button[data-tab='e_reading']");
            if (readBtn) readBtn.click();
          }, 500);
        })()`
      },
      {
        waitFor: "span.pre-highlighted-vocab[data-vocab]",
        stepTitle: "Tap Any Highlighted Word to Master It",
        caption: "Tap any glowing vocabulary word — or double-click ANY word on screen — to open the Word Mastery Inspector.",
        narration: "Here in the Main Text, key vocabulary glows in turquoise. Let's zoom right in on a highlighted word and tap it to open the Word Mastery Inspector.",
        targetSelector: "span.pre-highlighted-vocab[data-vocab]",
        zoomScale: 1.72,
        clickTarget: true,
        zoomOut: false
      },
      {
        waitFor: "#popSyllablesSection",
        stepTitle: "Hear Syllables, Phonemes & Practice 3 Sentences",
        caption: "Tap any syllable or phoneme sound tile, check word origins, and practice 3 sentences at $0.00.",
        narration: "Instantly, the Word Mastery panel opens with plain meanings, word origins, clickable syllables and individual phoneme tiles, slow audio, and three-sentence practice.",
        targetSelector: "#popSyllablesSection",
        zoomScale: 1.38,
        actionJs: `(() => {
          const btn = document.querySelector('#popSyllablesRow button');
          if (btn) btn.click();
        })()`
      }
    ]
  },
  "2": {
    id: 2,
    filename: "02_cefr_level_check_and_certificate.mp4",
    title: "2-Minute CEFR Level Check & Official 24K Gold-Leaf Certificate",
    steps: [
      {
        url: `${BASE_URL}/level-test?previewCert=B2&name=Nadia%20Al-Mansour&ref=demo_teacher_uid`,
        waitFor: "#cefrCertPrintSheet",
        stepTitle: "Instant CEFR Results & 24K Gold-Leaf Certificate",
        caption: "Learners finish the free 2-minute check and receive their headline CEFR band plus an official certificate.",
        narration: "After completing the free two-minute Level Check, learners immediately receive their official CEFR band alongside this twenty-four carat gold-leaf certificate.",
        targetSelector: "#cefrCertPrintSheet",
        zoomScale: 1.24
      },
      {
        waitFor: "#ltCertNameInput",
        stepTitle: "Personalize Your Name Live on the Certificate",
        caption: "Zooming into 'Name on Certificate' — type your full name and watch the certificate update live.",
        narration: "Watch as we zoom into the Name on Certificate field and type Sarah Thompson. The gold certificate and verification badge update live right in front of you.",
        targetSelector: "#ltCertNameInput",
        zoomScale: 1.62,
        typeText: "Sarah Thompson"
      },
      {
        waitFor: "#ltPrintCertBtn",
        stepTitle: "Print A4 PDF or Download 300-DPI PNG Free",
        caption: "Click 'Print / Save Official PDF' or 'Download PNG' at $0.00, then click Save Profile & Sign Up Free.",
        narration: "Finally, let's zoom into Print Official PDF and Download PNG. With one click, learners save their crisp A4 certificate completely free.",
        targetSelector: "#ltPrintCertBtn",
        zoomScale: 1.58
      }
    ]
  }
};

async function main() {
  const keys = CLIP_ARG === "all" ? Object.keys(CLIPS) : [CLIP_ARG];
  const results = [];
  for (const k of keys) {
    if (!CLIPS[k]) throw new Error(`Unknown clip id: ${k}`);
    results.push(await recordClip(CLIPS[k]));
  }
  console.log("\nAll requested tutorial recordings finished:", JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error("Tutorial recording error:", err);
  process.exit(1);
});
