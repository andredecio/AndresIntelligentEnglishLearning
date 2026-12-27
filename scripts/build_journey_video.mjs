// scripts/build_journey_video.mjs
// Builds the ~75-second v1.0 Stages 1-5 Narrated Journey Video:
// "From First QR Scan to 50% Master Content Creator" (Tariq & Nadia dual protagonists, zero v2.0 Level 3 websites yet)
// Uses existing photorealistic keyframes + crisp sharp SVG lower-third overlays + British narration + ffmpeg Ken-Burns.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
const sharp = require(path.join(ROOT, "functions/node_modules/sharp"));
const QRCode = require(path.join(ROOT, "functions/node_modules/qrcode"));
const { GoogleGenAI } = await import("file:///" + path.join(ROOT, "functions/node_modules/@google/genai/dist/node/index.mjs").replace(/\\/g, "/"));

function readGeminiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const envPath = path.join(ROOT, ".env");
  const m = fs.readFileSync(envPath, "utf8").match(/^GEMINI_API_KEY=(.+)$/m);
  if (!m) throw new Error("GEMINI_API_KEY missing");
  return m[1].trim().replace(/^["']|["']$/g, "");
}

const ai = new GoogleGenAI({ apiKey: readGeminiKey() });

const TMP_DIR = "C:/Users/ACER/.gemini/antigravity/brain/afe70b81-65d6-470d-b13a-9ccfec9b1989/scratch/journey_vid";
fs.mkdirSync(TMP_DIR, { recursive: true });
const OUT_MP4 = path.join(ROOT, "marketing/promo-videos/07_From_QR_To_Master_Creator_16x9.mp4");
fs.mkdirSync(path.dirname(OUT_MP4), { recursive: true });

const SCENES = [
  {
    id: "s1",
    img: path.join(ROOT, "marketing/reports/journey_stage_1.webp"),
    badge: "STAGE 1 · FREE 2-MIN CEFR TEST",
    headline: "One Scan. Your Exact English Level (A0–C2).",
    sub: "Zero sign-up paywall · Instant access to our Free Global Lesson Library",
    accent: "#38bdf8",
    vo: "It starts with a single scan. Tariq scans a free CEFR Level Test QR code on a friend's English worksheet. In two minutes on his phone, AI Learning grades his exact level — B1 — and unlocks a free global library of real-world interactive lessons."
  },
  {
    id: "s2",
    img: path.join(ROOT, "marketing/reports/journey_stage_2_nadia.webp"),
    badge: "STAGE 2 · $1 LIBRARY CLONE PASS",
    headline: "Try It for Just $1 — Clone 4 Tailored Lessons",
    sub: "Includes Free Magazine PDF · Eco Print PDF · PowerPoint · Google Slides",
    accent: "#2dd4bf",
    vo: "No twenty-four dollar monthly subscription here. At her home desk, Nadia tries the one-dollar Library Clone Pass — adapting four real-world lessons to her learners' exact CEFR level and grammar focus, complete with free Magazine PDFs, ink-saving Eco PDFs, PowerPoint, and Google Slides."
  },
  {
    id: "s3",
    img: path.join(ROOT, "marketing/reports/journey_stage_3.webp"),
    badge: "STAGE 3 · FULL STUDIO ($3 / $5 / $10 / $25)",
    headline: "Create Original Lessons From Any Article, Video or Photo",
    sub: "One-off +$3 Welcome Credit on your 1st $10 top-up · Up to +25% bonus credit",
    accent: "#fb923c",
    vo: "Ready to build from scratch? Top up three dollars — or ten dollars to unlock a one-off three-dollar welcome bonus — and Full Studio opens up. Paste any web article, YouTube clip, or textbook photo, and create a complete four-stage interactive lesson in under a minute."
  },
  {
    id: "s4",
    img: path.join(ROOT, "marketing/reports/journey_stage_4_nadia.webp"),
    badge: "STAGE 4 · TEACH & GOOGLE CLASSROOM SYNC",
    headline: "Teach Real Students. Unlimited Free Student Visits.",
    sub: "1-Click Google Classroom Publishing · 90/10 Weighted Auto-Grading",
    accent: "#2dd4bf",
    vo: "Now Nadia runs thriving online and small-group classes on her own schedule. She publishes straight to Google Classroom with one click; students scan her QR code or tap their Google assignment, play every audio exercise on their phones at zero cost per student, and grades sync back automatically."
  },
  {
    id: "s5",
    img: path.join(ROOT, "marketing/reports/journey_stage_5.webp"),
    badge: "STAGE 5 · 50% MASTER CONTENT CREATOR",
    headline: "Share Your Lesson QR → 5 Paid Referrals Unlock 50%",
    sub: "Level 1: 10% + 1% Net Profit  ·  Level 2 Master Creator: 50% + 1% Net Profit",
    accent: "#facc15",
    vo: "Every lesson you own or clone stamps your personal CEFR QR code. Anyone who joins and tops up earns you ten percent of net profit, plus one percent from teachers they invite. Once five real people top up — even just one dollar — you automatically unlock Master Content Creator status: fifty percent of net profit."
  }
];

function escXml(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function renderFramedSlide(scene) {
  const outPng = path.join(TMP_DIR, `${scene.id}_frame.png`);
  const svgOverlay = Buffer.from(`
    <svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="botGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#060b19" stop-opacity="0"/>
          <stop offset="45%" stop-color="#060b19" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="#060b19" stop-opacity="0.95"/>
        </linearGradient>
      </defs>
      <!-- Top 4-colour AI Learning ribbon -->
      <rect x="0" y="0" width="320" height="6" fill="#38bdf8"/>
      <rect x="320" y="0" width="320" height="6" fill="#2dd4bf"/>
      <rect x="640" y="0" width="320" height="6" fill="#fb923c"/>
      <rect x="960" y="0" width="320" height="6" fill="#facc15"/>
      <!-- Bottom gradient scrim -->
      <rect x="0" y="455" width="1280" height="265" fill="url(#botGrad)"/>
      <!-- Stage badge pill -->
      <rect x="54" y="510" width="${Math.min(540, scene.badge.length * 10.5 + 36)}" height="34" rx="17" fill="#091228" stroke="${scene.accent}" stroke-width="2"/>
      <text x="72" y="532" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="700" fill="${scene.accent}" letter-spacing="1">${escXml(scene.badge)}</text>
      <!-- Main headline -->
      <text x="54" y="596" font-family="Segoe UI, Arial, sans-serif" font-size="38" font-weight="700" fill="#ffffff">${escXml(scene.headline)}</text>
      <!-- Subtitle -->
      <text x="54" y="640" font-family="Segoe UI, Arial, sans-serif" font-size="21" font-weight="500" fill="#cbd5e1">${escXml(scene.sub)}</text>
      <!-- Corner brand watermark -->
      <text x="1226" y="688" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="700" fill="#7dd3fc">AI LEARNING · ailearningeducation.com</text>
    </svg>
  `);

  await sharp(scene.img)
    .resize(1280, 720, { fit: "cover" })
    .composite([{ input: svgOverlay, top: 0, left: 0 }])
    .png()
    .toFile(outPng);
  return outPng;
}

async function renderEndCard() {
  const outPng = path.join(TMP_DIR, "s6_endcard.png");
  const qrBuf = await QRCode.toBuffer("https://ailearningeducation.com/level-test", {
    type: "png",
    width: 240,
    margin: 2,
    color: { dark: "#081228", light: "#ffffff" }
  });
  const eyeBuf = await sharp(path.join(ROOT, "public/assets/brand/eye-open.webp"))
    .resize(136, 136, { fit: "cover" })
    .png()
    .toBuffer();

  const bgSvg = Buffer.from(`
    <svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="glow" cx="35%" cy="45%" r="65%">
          <stop offset="0%" stop-color="#13254d"/>
          <stop offset="100%" stop-color="#060b19"/>
        </radialGradient>
      </defs>
      <rect width="1280" height="720" fill="url(#glow)"/>
      <rect x="0" y="0" width="320" height="7" fill="#38bdf8"/>
      <rect x="320" y="0" width="320" height="7" fill="#2dd4bf"/>
      <rect x="640" y="0" width="320" height="7" fill="#fb923c"/>
      <rect x="960" y="0" width="320" height="7" fill="#facc15"/>
      <text x="275" y="218" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="700" fill="#7dd3fc" letter-spacing="3">AI LEARNING EDUCATION</text>
      <text x="275" y="280" font-family="Segoe UI, Arial, sans-serif" font-size="48" font-weight="700" fill="#ffffff">Start Free. Teach Globally.</text>
      <text x="115" y="388" font-family="Segoe UI, Arial, sans-serif" font-size="25" fill="#cbd5e1">1. Scan for your Free 2-Minute CEFR Level Check (A0–C2)</text>
      <text x="115" y="438" font-family="Segoe UI, Arial, sans-serif" font-size="25" fill="#cbd5e1">2. Explore 56+ Free Global Lessons — or try the $1 Clone Pass</text>
      <text x="115" y="488" font-family="Segoe UI, Arial, sans-serif" font-size="25" fill="#fde047">3. Share your QR &amp; unlock 50% Master Content Creator</text>
      <text x="115" y="592" font-family="Segoe UI, Arial, sans-serif" font-size="28" font-weight="700" fill="#2dd4bf">ailearningeducation.com/level-test</text>
      <!-- QR card frame -->
      <rect x="904" y="190" width="286" height="346" rx="24" fill="#ffffff" stroke="#2dd4bf" stroke-width="4"/>
      <text x="1047" y="492" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="20" font-weight="800" fill="#081228">FREE CEFR TEST</text>
      <text x="1047" y="518" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="600" fill="#0f766e">SCAN TO START NOW</text>
    </svg>
  `);

  await sharp(bgSvg)
    .composite([
      { input: eyeBuf, top: 162, left: 112 },
      { input: qrBuf, top: 214, left: 927 }
    ])
    .png()
    .toFile(outPng);
  return outPng;
}

async function synthesizeBritishWav(id, text) {
  const wavPath = path.join(TMP_DIR, `${id}.wav`);
  if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 2000) return wavPath;

  // Use Gemini 2.5 Flash Preview TTS (natural British English studio voice, ~$0.01/clip!)
  const resp = await ai.models.generateContent({
    model: "gemini-2.5-flash-preview-tts",
    contents: `Read this warmly, clearly, and confidently in natural educated British English (RP accent) at a steady commercial explainer pace:\n\n${text}`,
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: "Charon" }
        }
      }
    }
  });
  const part = resp.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part) throw new Error(`No audio returned for ${id}`);
  const pcmBuf = Buffer.from(part.inlineData.data, "base64");
  const rawPath = path.join(TMP_DIR, `${id}.pcm`);
  fs.writeFileSync(rawPath, pcmBuf);
  // Gemini TTS returns 24kHz 16-bit mono signed PCM -> wrap as clean 48kHz stereo WAV via ffmpeg
  execFileSync("ffmpeg", [
    "-y", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", rawPath,
    "-ar", "48000", "-ac", "2", "-af", "adelay=250|250,apad=pad_dur=0.6",
    wavPath
  ], { stdio: "pipe" });
  return wavPath;
}

function getDurationSec(filePath) {
  const out = execFileSync("ffprobe", [
    "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath
  ], { encoding: "utf8" }).trim();
  return Math.max(4, Number(out) || 8);
}

const allScenes = [
  ...SCENES,
  {
    id: "s6",
    isEndCard: true,
    vo: "Start free, teach globally, and grow on your own terms. Scan the code now for your free two-minute CEFR Level Check — AI Learning."
  }
];

const clipPaths = [];
for (const sc of allScenes) {
  console.log(`Building scene ${sc.id}...`);
  const pngPath = sc.isEndCard ? await renderEndCard() : await renderFramedSlide(sc);
  const wavPath = await synthesizeBritishWav(sc.id, sc.vo);
  const dur = getDurationSec(wavPath);
  const clipMp4 = path.join(TMP_DIR, `${sc.id}_clip.mp4`);
  const frames = Math.ceil(dur * 30);

  // Subtle composite Ken-Burns slow zoom on photo slides; crisp steady hold on end-card
  const vf = sc.isEndCard
    ? "scale=1280:720,format=yuv420p"
    : `scale=1408:792,zoompan=z='min(zoom+0.00025,1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1280x720:fps=30,fade=t=in:st=0:d=0.4,fade=t=out:st=${Math.max(0.5, dur - 0.45).toFixed(2)}:d=0.45,format=yuv420p`;

  execFileSync("ffmpeg", [
    "-y",
    "-loop", "1", "-i", pngPath,
    "-i", wavPath,
    "-vf", vf,
    "-c:v", "libx264", "-profile:v", "main", "-level", "3.1", "-preset", "veryfast", "-crf", "22",
    "-c:a", "aac", "-b:a", "128k",
    "-t", dur.toFixed(2),
    "-shortest",
    clipMp4
  ], { stdio: "pipe" });
  console.log(`  ✔ ${sc.id}_clip.mp4 (${dur.toFixed(1)}s)`);
  clipPaths.push(clipMp4);
}

const listPath = path.join(TMP_DIR, "concat.txt");
fs.writeFileSync(listPath, clipPaths.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"), "utf8");

execFileSync("ffmpeg", [
  "-y", "-f", "concat", "-safe", "0", "-i", listPath,
  "-c:v", "libx264", "-profile:v", "main", "-level", "3.1", "-preset", "medium", "-crf", "23",
  "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
  OUT_MP4
], { stdio: "pipe" });

const finalDur = getDurationSec(OUT_MP4);
const sizeMb = (fs.statSync(OUT_MP4).size / (1024 * 1024)).toFixed(2);
console.log(`\n✅ JOURNEY VIDEO READY: ${OUT_MP4} (${finalDur.toFixed(1)}s, ${sizeMb} MB)`);
