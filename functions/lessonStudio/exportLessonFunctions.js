// functions/lessonStudio/exportLessonFunctions.js
// Magazine-Grade Commercial Exports ($0.00 AI cost!):
// - Glossy Editorial PDF worksheet pack (pdf-lib + sharp + qrcode) with full-bleed hero cover, circular AI Eye emblem,
//   2-column illustrated vocabulary cards (all words, WebP auto-converted), exercises, Wordsearch, Crossword,
//   Teacher Answer Key & scannable QR codes + clickable session links
// - Widescreen Studio PowerPoint Deck (.pptx via pptxgenjs + sharp + qrcode) with full-bleed graded hero cover,
//   rounded-corner vocabulary artwork, native Wordsearch table grid, and classroom QR launch slide
// - Stylized Dark-Twilight Google Slides Presentation (BLANK canvas + 4-colour ribbon + converted WebP art + native tables)

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";
import PptxGenJS from "pptxgenjs";
import JSZip from "jszip";
import sharp from "sharp";
import QRCode from "qrcode";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_PUBLIC_DIR = path.resolve(__dirname, "../../public");

const HOSTING_ORIGIN =
  process.env.GCLOUD_PROJECT === "ai-learning-staging-edu"
    ? "https://ai-learning-staging-edu.web.app"
    : "https://ailearningeducation.com";

const AI_PALETTE_HEX = ["38BDF8", "2DD4BF", "FB923C", "FACC15"];
const AI_PALETTE_RGB = [
  rgb(0.22, 0.74, 0.97), // Sky Blue
  rgb(0.18, 0.83, 0.75), // Turquoise
  rgb(0.98, 0.57, 0.24), // Orange
  rgb(0.98, 0.80, 0.08)  // Yellow
];

export function buildSessionActivityUrl(lessonId, tabId = null, { ctToken = null } = {}) {
  const cleanId = encodeURIComponent(String(lessonId || "lesson").trim());
  const base = `${HOSTING_ORIGIN}/session/${cleanId}`;
  const qs = new URLSearchParams();
  if (tabId) qs.set("tab", String(tabId).trim());
  if (ctToken) qs.set("ct", String(ctToken).trim());
  const qStr = qs.toString();
  return qStr ? `${base}?${qStr}` : base;
}

export function buildReferralLevelTestUrl(ownerUid = null, { isPublicLibrary = false } = {}) {
  const base = `${HOSTING_ORIGIN}/level-test`;
  const clean = String(ownerUid || "").trim();
  if (isPublicLibrary || !clean || clean === "system" || clean === "platform") {
    return base;
  }
  return `${base}?ref=${encodeURIComponent(clean)}`;
}

async function loadAuthorizedLesson(lessonId, context) {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Teacher sign-in required.");
  }
  const snap = await db.collection("LESSON").doc(lessonId).get();
  if (!snap.exists) {
    throw new functions.https.HttpsError("not-found", "Lesson not found.");
  }
  const d = snap.data() || {};
  if (d.ownerUid !== context.auth.uid && context.auth.token.admin !== true) {
    throw new functions.https.HttpsError("permission-denied", "You can only export your own lessons.");
  }
  const payload = typeof d.compiled_json_payload === "string"
    ? JSON.parse(d.compiled_json_payload)
    : (d.compiled_json_payload || {});

  let themeBackdropUrl = null;
  if (!d.lessonImageUrl && !payload.heroImageUrl && !payload.evocation?.studioBackdropUrl && d.themeId) {
    try {
      const tSnap = await db.collection("Themes").doc(String(d.themeId)).get();
      if (tSnap.exists) themeBackdropUrl = tSnap.data()?.studioBackdropUrl || null;
    } catch (_) {}
  }

  // If this lesson is published to Google Classroom, check COURSE.classroomAssignments for its signed ct token
  let classroomCtToken = null;
  if (d.COURSE_ID) {
    try {
      const cSnap = await db.collection("COURSE").doc(String(d.COURSE_ID)).get();
      const assign = cSnap.exists ? cSnap.data()?.classroomAssignments?.[lessonId] : null;
      const link = typeof assign?.sessionLink === "string" ? assign.sessionLink : "";
      const ctMatch = link.match(/[?&]ct=([^&]+)/);
      if (ctMatch && ctMatch[1]) classroomCtToken = decodeURIComponent(ctMatch[1]);
    } catch (_) {}
  }

  return {
    lesson: d,
    payload: {
      ...payload,
      TITLE: payload.TITLE || d.TITLE,
      CEFR_LEVEL: payload.CEFR_LEVEL || d.CEFR_LEVEL,
      THEME: payload.THEME || d.THEME,
      Main_Text: payload.Main_Text || d.Main_Text,
      lessonImageUrl: d.lessonImageUrl || payload.lessonImageUrl || payload.heroImageUrl || null,
      themeBackdropUrl,
      classroomCtToken,
      ownerUid: d.ownerUid || context.auth.uid
    }
  };
}

export function toWinAnsiSafe(text) {
  return String(text || "")
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00B7/g, " - ")
    .replace(/\u2192/g, "->")
    .replace(/\u2022/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function wrapLines(text, maxChars = 84) {
  const words = toWinAnsiSafe(text).split(" ").filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
    } else {
      cur = (cur + " " + w).trim();
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Deterministic Wordsearch grid generator for Printable Magazine Exports.
 */
export function buildExportWordsearchGrid(vocabularyList = [], seed = 2026) {
  const words = [...new Set(
    (vocabularyList || [])
      .map((v) => String(v?.word || v || "").toUpperCase().replace(/[^A-Z]/g, ""))
      .filter((w) => w.length >= 3 && w.length <= 12)
  )].slice(0, 10);

  const longest = words.reduce((m, w) => Math.max(m, w.length), 7);
  const size = Math.max(10, Math.min(13, longest + 2));
  const grid = Array.from({ length: size }, () => Array(size).fill(""));

  const dirs = [
    { dr: 0, dc: 1 },
    { dr: 1, dc: 0 },
    { dr: 1, dc: 1 }
  ];

  let s = Number(seed) || 2026;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const placed = [];
  words
    .sort((a, b) => b.length - a.length)
    .forEach((word, idx) => {
      let okPlaced = false;
      for (let dTry = 0; dTry < dirs.length && !okPlaced; dTry++) {
        const dir = dirs[(idx + dTry) % dirs.length];
        for (let r = 0; r < size && !okPlaced; r++) {
          for (let c = 0; c < size && !okPlaced; c++) {
            const er = r + dir.dr * (word.length - 1);
            const ec = c + dir.dc * (word.length - 1);
            if (er < 0 || er >= size || ec < 0 || ec >= size) continue;
            let fits = true;
            for (let i = 0; i < word.length; i++) {
              const cur = grid[r + dir.dr * i][c + dir.dc * i];
              if (cur && cur !== word[i]) {
                fits = false;
                break;
              }
            }
            if (fits) {
              for (let i = 0; i < word.length; i++) {
                grid[r + dir.dr * i][c + dir.dc * i] = word[i];
              }
              placed.push(word);
              okPlaced = true;
            }
          }
        }
      }
    });

  const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!grid[r][c]) {
        grid[r][c] = ALPHA[Math.floor(nextRand() * ALPHA.length)];
      }
    }
  }

  return { size, grid, wordBank: placed };
}

/**
 * Deterministic Crossword grid + numbered Across/Down clues for Magazine Exports.
 */
export function buildExportCrosswordData(vocabularyList = []) {
  const entries = (vocabularyList || [])
    .map((v) => ({
      word: String(v?.word || "").toUpperCase().replace(/[^A-Z]/g, ""),
      clue: String(v?.definition || "Target lesson word").trim()
    }))
    .filter((e) => e.word.length >= 3 && e.word.length <= 12)
    .slice(0, 8);

  if (!entries.length) {
    return { rows: 0, cols: 0, grid: [], across: [], down: [] };
  }

  const size = 14;
  const grid = Array.from({ length: size }, () => Array(size).fill("#"));
  const placed = [];

  const placeWord = (entry, r, c, dir) => {
    for (let i = 0; i < entry.word.length; i++) {
      const nr = r + (dir === "D" ? i : 0);
      const nc = c + (dir === "A" ? i : 0);
      grid[nr][nc] = entry.word[i];
    }
    placed.push({ ...entry, r, c, dir });
  };

  const canPlace = (word, r, c, dir) => {
    const dr = dir === "D" ? 1 : 0;
    const dc = dir === "A" ? 1 : 0;
    const er = r + dr * (word.length - 1);
    const ec = c + dc * (word.length - 1);
    if (r < 0 || c < 0 || er >= size || ec >= size) return false;

    const br = r - dr;
    const bc = c - dc;
    if (br >= 0 && bc >= 0 && grid[br][bc] !== "#") return false;
    const ar = er + dr;
    const ac = ec + dc;
    if (ar < size && ac < size && grid[ar][ac] !== "#") return false;

    let touches = 0;
    for (let i = 0; i < word.length; i++) {
      const nr = r + dr * i;
      const nc = c + dc * i;
      const cur = grid[nr][nc];
      if (cur !== "#" && cur !== word[i]) return false;
      if (cur === word[i]) touches++;
    }
    return placed.length === 0 || touches > 0;
  };

  const sorted = [...entries].sort((a, b) => b.word.length - a.word.length);
  const first = sorted[0];
  placeWord(first, 5, Math.max(0, Math.floor((size - first.word.length) / 2)), "A");

  for (let idx = 1; idx < sorted.length; idx++) {
    const item = sorted[idx];
    let done = false;
    for (const p of placed) {
      if (done) break;
      const tryDir = p.dir === "A" ? "D" : "A";
      for (let pi = 0; pi < p.word.length && !done; pi++) {
        const pr = p.r + (p.dir === "D" ? pi : 0);
        const pc = p.c + (p.dir === "A" ? pi : 0);
        for (let wi = 0; wi < item.word.length && !done; wi++) {
          if (item.word[wi] !== p.word[pi]) continue;
          const sr = tryDir === "D" ? pr - wi : pr;
          const sc = tryDir === "A" ? pc - wi : pc;
          if (canPlace(item.word, sr, sc, tryDir)) {
            placeWord(item, sr, sc, tryDir);
            done = true;
          }
        }
      }
    }
  }

  let minR = size, maxR = 0, minC = size, maxC = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c] !== "#") {
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        minC = Math.min(minC, c);
        maxC = Math.max(maxC, c);
      }
    }
  }

  const rows = Math.max(1, maxR - minR + 1);
  const cols = Math.max(1, maxC - minC + 1);
  const cropped = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => ({
      letter: grid[minR + r][minC + c],
      number: null
    }))
  );

  const startCells = new Map();
  let nextNum = 1;
  placed.sort((a, b) => a.r - b.r || a.c - b.c);
  const across = [];
  const down = [];
  for (const p of placed) {
    const key = `${p.r - minR}:${p.c - minC}`;
    let num = startCells.get(key);
    if (!num) {
      num = nextNum++;
      startCells.set(key, num);
      cropped[p.r - minR][p.c - minC].number = num;
    }
    const clueObj = { number: num, word: p.word, clue: p.clue, length: p.word.length };
    if (p.dir === "A") across.push(clueObj);
    else down.push(clueObj);
  }

  return { rows, cols, grid: cropped, across, down };
}

// =============================================================================
// IMAGE, WEBP TRANSCODING, BRAND EMBLEM & QR ENGINE ($0.00 AI COST)
// =============================================================================

function resolveHeroImageUrl(payload = {}) {
  // For OCR-uploaded textbook images, prefer clean text-free studio artwork over text-heavy scans
  const isOcrScan = String(payload.sourceMode || "").toLowerCase() === "image_ocr";
  const candidates = isOcrScan
    ? [
        payload.heroImageUrl,
        payload.coverImageUrl,
        payload.evocation?.studioBackdropUrl,
        payload.studioBackdropUrl,
        payload.themeBackdropUrl,
        "/assets/evocation-teachers-default.webp"
      ]
    : [
        payload.heroImageUrl,
        payload.coverImageUrl,
        payload.lessonImageUrl,
        payload.evocation?.studioBackdropUrl,
        payload.studioBackdropUrl,
        payload.themeBackdropUrl,
        "/assets/evocation-teachers-default.webp"
      ];
  for (const u of candidates) {
    if (typeof u === "string" && u.trim()) return u.trim();
  }
  return "/assets/evocation-teachers-default.webp";
}

async function fetchRawAssetBytes(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Support local /assets/... fast-path when running locally (unit tests & preview scripts)
  if (trimmed.startsWith("/")) {
    const cleanRel = trimmed.split("?")[0].replace(/^\/+/, "");
    const localPath = path.join(LOCAL_PUBLIC_DIR, cleanRel);
    if (existsSync(localPath)) {
      try {
        return readFileSync(localPath);
      } catch (_) {}
    }
  }

  const targetUrl = trimmed.startsWith("/") ? `${HOSTING_ORIGIN}${trimmed}` : trimmed;
  if (!/^https?:\/\//i.test(targetUrl)) return null;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(targetUrl, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length >= 16 ? buf : null;
  } catch (_) {
    return null;
  }
}

/**
 * Fetches ANY web image (WebP, PNG, JPEG, AVIF) and normalizes it via sharp into a crisp
 * PDF/PPTX/Slides-compatible buffer, with optional rounded corners or dark editorial scrim.
 */
export async function fetchNormalizedImage(rawUrl, opts = {}) {
  const {
    width = 320,
    height = 320,
    fit = "cover",
    format = "jpeg",
    quality = 86,
    roundedRadius = 0,
    circleMask = false,
    scrimMode = null // "pdf_header" | "pptx_cover" | null
  } = opts;

  const rawBuf = await fetchRawAssetBytes(rawUrl);
  if (!rawBuf) return null;

  try {
    let pipe = sharp(rawBuf, { failOn: "none" }).rotate().resize(width, height, {
      fit,
      position: "attention"
    });

    const composites = [];

    if (scrimMode === "pdf_header") {
      const svg = Buffer.from(`
        <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#060B1C" stop-opacity="0.90"/>
              <stop offset="58%" stop-color="#0A1430" stop-opacity="0.72"/>
              <stop offset="100%" stop-color="#0D1E44" stop-opacity="0.46"/>
            </linearGradient>
          </defs>
          <rect width="${width}" height="${height}" fill="url(#g)"/>
        </svg>`);
      composites.push({ input: svg, blend: "over" });
    } else if (scrimMode === "pptx_cover") {
      const svg = Buffer.from(`
        <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="g" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#060A18" stop-opacity="0.93"/>
              <stop offset="52%" stop-color="#0A132B" stop-opacity="0.80"/>
              <stop offset="100%" stop-color="#0C1938" stop-opacity="0.34"/>
            </linearGradient>
            <linearGradient id="v" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#060A18" stop-opacity="0.45"/>
              <stop offset="45%" stop-color="#060A18" stop-opacity="0.05"/>
              <stop offset="100%" stop-color="#060A18" stop-opacity="0.62"/>
            </linearGradient>
          </defs>
          <rect width="${width}" height="${height}" fill="url(#g)"/>
          <rect width="${width}" height="${height}" fill="url(#v)"/>
        </svg>`);
      composites.push({ input: svg, blend: "over" });
    }

    if (circleMask) {
      const r = Math.floor(Math.min(width, height) / 2);
      const maskSvg = Buffer.from(
        `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><circle cx="${width / 2}" cy="${height / 2}" r="${r - 1}" fill="#fff"/></svg>`
      );
      composites.push({ input: maskSvg, blend: "dest-in" });
    } else if (roundedRadius > 0) {
      const maskSvg = Buffer.from(
        `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${width}" height="${height}" rx="${roundedRadius}" ry="${roundedRadius}" fill="#fff"/></svg>`
      );
      composites.push({ input: maskSvg, blend: "dest-in" });
    }

    if (composites.length) {
      pipe = pipe.ensureAlpha().composite(composites);
    }

    const outFormat = (circleMask || roundedRadius > 0 || format === "png") ? "png" : "jpeg";
    const outBuf = outFormat === "png"
      ? await pipe.png({ compressionLevel: 7 }).toBuffer()
      : await pipe.flatten({ background: "#0B1228" }).jpeg({ quality, mozjpeg: true }).toBuffer();

    return { buf: outBuf, kind: outFormat === "png" ? "png" : "jpg" };
  } catch (_) {
    return null;
  }
}

export async function generateStyledQrPng(url, { size = 220 } = {}) {
  try {
    const buf = await QRCode.toBuffer(String(url || HOSTING_ORIGIN), {
      type: "png",
      width: size,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#09132A", light: "#FFFFFF" }
    });
    return { buf, kind: "png" };
  } catch (_) {
    return null;
  }
}

async function loadBrandEyePng(size = 128) {
  return fetchNormalizedImage("/assets/brand/eye-open.webp", {
    width: size,
    height: size,
    fit: "cover",
    format: "png",
    circleMask: true
  });
}

function cefrBadgeColors(level = "B1") {
  const lvl = String(level || "B1").toUpperCase();
  if (lvl === "A0" || lvl === "A1") return { hex: "38BDF8", pdf: rgb(0.22, 0.74, 0.97), textPdf: rgb(0.04, 0.09, 0.18) };
  if (lvl === "A2" || lvl === "B1") return { hex: "2DD4BF", pdf: rgb(0.18, 0.83, 0.75), textPdf: rgb(0.04, 0.09, 0.18) };
  if (lvl === "B2") return { hex: "FB923C", pdf: rgb(0.98, 0.57, 0.24), textPdf: rgb(0.08, 0.06, 0.04) };
  return { hex: "FACC15", pdf: rgb(0.98, 0.80, 0.08), textPdf: rgb(0.08, 0.07, 0.03) };
}

function addPdfLinkAnnotation(pdfDoc, page, rect, url) {
  try {
    const annot = pdfDoc.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: rect,
      Border: [0, 0, 0],
      A: {
        Type: "Action",
        S: "URI",
        URI: PDFString.of(url)
      }
    });
    const ref = pdfDoc.context.register(annot);
    const existingAnnots = page.node.get(PDFName.of("Annots"));
    if (existingAnnots) {
      const arr = pdfDoc.context.lookup(existingAnnots);
      if (arr && typeof arr.push === "function") arr.push(ref);
    } else {
      page.node.set(PDFName.of("Annots"), pdfDoc.context.obj([ref]));
    }
  } catch (_) {}
}

// =============================================================================
// 1. MAGAZINE-GRADE EDITORIAL PDF WORKSHEET PACK
// =============================================================================

export async function buildMagazinePdfBytes(lessonId, payload = {}, { fetchImages = true, printerFriendly = false } = {}) {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const sessionUrl = buildSessionActivityUrl(lessonId, null, { ctToken: payload.classroomCtToken || null });
  const referralUrl = buildReferralLevelTestUrl(payload.ownerUid || null);
  const vocabList = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
  const heroUrl = resolveHeroImageUrl(payload);

  // Parallel image & QR pipeline ($0.00 AI cost)
  const vocabImages = new Map();
  let heroEmbedded = null;
  let eyeEmbedded = null;
  let sessionQrEmbedded = null;
  let referralQrEmbedded = null;

  const qrTasks = [
    generateStyledQrPng(sessionUrl, { size: 220 }),
    generateStyledQrPng(referralUrl, { size: 180 })
  ];
  const imgTasks = fetchImages && !printerFriendly
    ? [
        fetchNormalizedImage(heroUrl, { width: 1200, height: 470, fit: "cover", format: "jpeg", quality: 86, scrimMode: "pdf_header" }),
        loadBrandEyePng(140),
        ...vocabList.slice(0, 16).map(async (v) => [
          v.word,
          await fetchNormalizedImage(v.imageUrl || v.IMAGEURL || v.image_url, {
            width: 240,
            height: 240,
            fit: "cover",
            format: "png",
            roundedRadius: 22
          })
        ])
      ]
    : [Promise.resolve(null), loadBrandEyePng(140)];

  const [[sessionQrData, refQrData], [heroData, eyeData, ...vocabFetched]] = await Promise.all([
    Promise.all(qrTasks),
    Promise.all(imgTasks)
  ]);

  const safeEmbed = async (imgObj) => {
    if (!imgObj || !imgObj.buf) return null;
    try {
      return imgObj.kind === "png" ? await pdfDoc.embedPng(imgObj.buf) : await pdfDoc.embedJpg(imgObj.buf);
    } catch (_) {
      return null;
    }
  };

  heroEmbedded = await safeEmbed(heroData);
  eyeEmbedded = await safeEmbed(eyeData);
  sessionQrEmbedded = await safeEmbed(sessionQrData);
  referralQrEmbedded = await safeEmbed(refQrData);

  for (const pair of vocabFetched) {
    if (!Array.isArray(pair)) continue;
    const [w, imgData] = pair;
    const emb = await safeEmbed(imgData);
    if (emb) vocabImages.set(w, emb);
  }

  const W = 595.28;
  const H = 841.89;
  // Clean white print margin all the way around every page + single narrow rectangular frame line
  const FRAME_PAD = 24;
  const FRAME_X = FRAME_PAD;
  const FRAME_Y = FRAME_PAD;
  const FRAME_W = W - FRAME_PAD * 2;
  const FRAME_H = H - FRAME_PAD * 2;
  const FRAME_TOP = FRAME_Y + FRAME_H;
  const MARGIN = 40;
  const CONTENT_W = W - MARGIN * 2;
  const FOOTER_H = FRAME_Y + 26;
  const allPages = [];

  let page = pdfDoc.addPage([W, H]);
  allPages.push(page);

  // --- PAGE 1 FRAMED GLOSSY MAGAZINE HERO COVER HEADER (OR INK-SAVING ECO PRINT HEADER) ---
  const HEADER_H = printerFriendly ? 136 : 198;
  if (printerFriendly) {
    // Ink-saving clean white header with thin bottom separator (saves ~80% printer ink!)
    page.drawRectangle({ x: FRAME_X, y: FRAME_TOP - HEADER_H, width: FRAME_W, height: HEADER_H, color: rgb(1, 1, 1) });
    page.drawLine({ start: { x: FRAME_X, y: FRAME_TOP - HEADER_H }, end: { x: FRAME_X + FRAME_W, y: FRAME_TOP - HEADER_H }, thickness: 1.2, color: rgb(0.15, 0.18, 0.24) });
  } else if (heroEmbedded) {
    page.drawImage(heroEmbedded, { x: FRAME_X, y: FRAME_TOP - HEADER_H, width: FRAME_W, height: HEADER_H });
  } else {
    page.drawRectangle({ x: FRAME_X, y: FRAME_TOP - HEADER_H, width: FRAME_W, height: HEADER_H, color: rgb(0.045, 0.075, 0.17) });
  }

  // 4-colour AI Learning sequence accent bar cleanly spanning frame width (subtle hairline in eco mode)
  if (!printerFriendly) {
    AI_PALETTE_RGB.forEach((c, idx) => {
      page.drawRectangle({ x: FRAME_X + idx * (FRAME_W / 4), y: FRAME_TOP - HEADER_H - 4.5, width: FRAME_W / 4, height: 4.5, color: c });
    });
  }

  const hdrInkPrimary = printerFriendly ? rgb(0.08, 0.10, 0.14) : rgb(1, 1, 1);
  const hdrInkSub = printerFriendly ? rgb(0.28, 0.32, 0.38) : rgb(0.84, 0.90, 0.96);
  const hdrInkAccent = printerFriendly ? rgb(0.12, 0.16, 0.22) : rgb(0.49, 0.85, 0.99);

  // Circular Luminous AI Learning Eye Emblem + Masthead Eyebrow
  let titleLeft = MARGIN;
  if (eyeEmbedded) {
    page.drawImage(eyeEmbedded, { x: MARGIN, y: FRAME_TOP - 54, width: 36, height: 36 });
    titleLeft = MARGIN + 46;
  }
  page.drawText(printerFriendly ? "AI LEARNING  -  ECO PRINT WORKSHEET EDITION" : "AI LEARNING  -  MAGAZINE STUDIO EDITION", {
    x: titleLeft,
    y: FRAME_TOP - 30,
    size: 8.5,
    font: bold,
    color: hdrInkAccent
  });
  page.drawText("Interactive Classroom & Self-Study Print Pack", {
    x: titleLeft,
    y: FRAME_TOP - 43,
    size: 8.3,
    font,
    color: hdrInkSub
  });

  // Top-right Crisp White QR Launch Card
  const qrCardW = 84;
  const qrCardH = 100;
  const qrCardX = W - MARGIN - qrCardW;
  const qrCardY = FRAME_TOP - (printerFriendly ? 112 : 116);
  page.drawRectangle({
    x: qrCardX,
    y: qrCardY,
    width: qrCardW,
    height: qrCardH,
    color: rgb(0.99, 0.995, 1),
    borderColor: printerFriendly ? rgb(0.2, 0.2, 0.2) : rgb(0.18, 0.83, 0.75),
    borderWidth: printerFriendly ? 0.8 : 1.4
  });
  if (sessionQrEmbedded) {
    page.drawImage(sessionQrEmbedded, { x: qrCardX + 8, y: qrCardY + 23, width: 68, height: 68 });
  }
  page.drawText("SCAN TO PLAY", {
    x: qrCardX + 12,
    y: qrCardY + 12.5,
    size: 7.1,
    font: bold,
    color: rgb(0.05, 0.11, 0.24)
  });
  page.drawText("LIVE LESSON", {
    x: qrCardX + 16,
    y: qrCardY + 4.5,
    size: 6.7,
    font: bold,
    color: printerFriendly ? rgb(0.2, 0.2, 0.2) : rgb(0.08, 0.56, 0.54)
  });
  addPdfLinkAnnotation(pdfDoc, page, [qrCardX, qrCardY, qrCardX + qrCardW, qrCardY + qrCardH], sessionUrl);

  // CEFR & Theme Pills inside Hero Banner
  const cefrLvl = toWinAnsiSafe(payload.CEFR_LEVEL || "B1").toUpperCase();
  const cefrCol = cefrBadgeColors(cefrLvl);
  page.drawRectangle({
    x: MARGIN,
    y: FRAME_TOP - (printerFriendly ? 76 : 88),
    width: 60,
    height: 17,
    color: printerFriendly ? rgb(0.95, 0.95, 0.95) : cefrCol.pdf,
    borderColor: printerFriendly ? rgb(0.2, 0.2, 0.2) : undefined,
    borderWidth: printerFriendly ? 0.7 : 0
  });
  page.drawText(`CEFR ${cefrLvl}`, { x: MARGIN + 7, y: FRAME_TOP - (printerFriendly ? 70.8 : 82.8), size: 8.3, font: bold, color: printerFriendly ? rgb(0.08, 0.08, 0.10) : cefrCol.textPdf });

  const themeLabel = toWinAnsiSafe(payload.THEME || "English Studio").slice(0, 38);
  const themePillW = Math.min(250, Math.max(92, themeLabel.length * 5.2 + 20));
  page.drawRectangle({
    x: MARGIN + 68,
    y: FRAME_TOP - (printerFriendly ? 76 : 88),
    width: themePillW,
    height: 17,
    color: printerFriendly ? rgb(1, 1, 1) : rgb(0.08, 0.15, 0.30),
    borderColor: printerFriendly ? rgb(0.45, 0.45, 0.45) : rgb(0.42, 0.78, 0.96),
    borderWidth: 0.75
  });
  page.drawText(themeLabel, { x: MARGIN + 76, y: FRAME_TOP - (printerFriendly ? 70.8 : 82.8), size: 8.1, font: bold, color: printerFriendly ? rgb(0.12, 0.12, 0.14) : rgb(0.92, 0.97, 1) });

  // Editorial Display Title (wraps cleanly up to 2 lines)
  const titleLines = wrapLines(payload.TITLE || "AI Learning Studio Lesson", 34).slice(0, printerFriendly ? 1 : 2);
  let titleY = FRAME_TOP - (printerFriendly ? 102 : 119);
  titleLines.forEach((ln) => {
    page.drawText(ln, { x: MARGIN, y: titleY, size: printerFriendly ? 18 : 20.5, font: bold, color: hdrInkPrimary });
    titleY -= 24;
  });

  // Learning Point (LP) Bar & Clickable URL
  const lpText = toWinAnsiSafe(`Learning Point (LP): ${payload.learningPointName || "Core English Mastery"}`).slice(0, 72);
  page.drawText(lpText, {
    x: MARGIN,
    y: FRAME_TOP - (printerFriendly ? 117 : 169),
    size: 9.4,
    font: bold,
    color: printerFriendly ? rgb(0.18, 0.20, 0.24) : rgb(0.99, 0.88, 0.42)
  });
  page.drawText(toWinAnsiSafe(`Interactive Lesson: ${sessionUrl}`).slice(0, 86), {
    x: MARGIN,
    y: FRAME_TOP - (printerFriendly ? 130 : 186),
    size: 7.8,
    font: bold,
    color: printerFriendly ? rgb(0.24, 0.28, 0.34) : rgb(0.45, 0.94, 0.87)
  });
  addPdfLinkAnnotation(pdfDoc, page, [MARGIN, FRAME_TOP - (printerFriendly ? 134 : 190), W - MARGIN, FRAME_TOP - (printerFriendly ? 120 : 176)], sessionUrl);

  let y = FRAME_TOP - HEADER_H - 22;

  // --- PAGE HELPERS ---
  const newPageWithHeader = (sectionBanner) => {
    page = pdfDoc.addPage([W, H]);
    allPages.push(page);
    if (printerFriendly) {
      page.drawLine({ start: { x: FRAME_X, y: FRAME_TOP - 36 }, end: { x: FRAME_X + FRAME_W, y: FRAME_TOP - 36 }, thickness: 0.8, color: rgb(0.25, 0.28, 0.34) });
    } else {
      page.drawRectangle({ x: FRAME_X, y: FRAME_TOP - 40, width: FRAME_W, height: 40, color: rgb(0.045, 0.078, 0.17) });
      AI_PALETTE_RGB.forEach((c, idx) => {
        page.drawRectangle({ x: FRAME_X + idx * (FRAME_W / 4), y: FRAME_TOP - 43, width: FRAME_W / 4, height: 3, color: c });
      });
    }
    let hdrX = MARGIN;
    if (eyeEmbedded) {
      page.drawImage(eyeEmbedded, { x: MARGIN, y: FRAME_TOP - 30, width: 20, height: 20 });
      hdrX = MARGIN + 28;
    }
    page.drawText(toWinAnsiSafe(`AI LEARNING  -  ${sectionBanner}`).slice(0, 68), {
      x: hdrX,
      y: FRAME_TOP - 23,
      size: 9.4,
      font: bold,
      color: printerFriendly ? rgb(0.10, 0.12, 0.16) : rgb(0.96, 0.98, 1)
    });
    page.drawText(`CEFR ${cefrLvl}`, {
      x: W - MARGIN - 46,
      y: FRAME_TOP - 23,
      size: 8.3,
      font: bold,
      color: printerFriendly ? rgb(0.15, 0.18, 0.24) : cefrCol.pdf
    });
    y = FRAME_TOP - 58;
  };

  const ensureSpace = (needed = 42, banner = payload.TITLE || "Lesson") => {
    if (y - needed < FOOTER_H + 18) newPageWithHeader(banner);
  };

  const drawSectionBar = (stageTag, title, accent = AI_PALETTE_RGB[0]) => {
    ensureSpace(36);
    page.drawRectangle({ x: MARGIN, y: y - 4, width: 5, height: 18, color: accent });
    const cleanTag = stageTag ? toWinAnsiSafe(stageTag) : "";
    const tagTextW = cleanTag ? bold.widthOfTextAtSize(cleanTag, 7.5) : 0;
    const tagW = cleanTag ? Math.ceil(tagTextW + 14) : 0;
    let titleX = MARGIN + 12;
    if (cleanTag) {
      page.drawRectangle({ x: MARGIN + 10, y: y - 3, width: tagW, height: 15, color: accent });
      page.drawText(cleanTag, { x: MARGIN + 17, y: y + 1, size: 7.5, font: bold, color: rgb(0.04, 0.08, 0.18) });
      titleX = MARGIN + 18 + tagW;
    }
    page.drawText(toWinAnsiSafe(title), { x: titleX, y, size: 12.5, font: bold, color: rgb(0.07, 0.13, 0.27) });
    page.drawLine({
      start: { x: MARGIN, y: y - 8 },
      end: { x: W - MARGIN, y: y - 8 },
      thickness: 0.6,
      color: rgb(0.86, 0.90, 0.95)
    });
    y -= 24;
  };

  const drawBody = (txt, size = 10, maxChars = 88, x = MARGIN, color = rgb(0.14, 0.18, 0.24), useFont = font) => {
    for (const line of wrapLines(txt, maxChars)) {
      ensureSpace(size + 8);
      page.drawText(line, { x, y, size, font: useFont, color });
      y -= size + 4.4;
    }
    y -= 3;
  };

  // --- SECTION 1: FEATURE READING PASSAGE + EDITORIAL PULL-QUOTE ---
  drawSectionBar("READ", "1. Feature Reading Passage", AI_PALETTE_RGB[0]);
  const paras = (Array.isArray(payload.Main_Text)
    ? payload.Main_Text
    : String(payload.Main_Text || "").split(/\n{2,}/)
  ).map((p) => String(p || "").trim()).filter(Boolean);

  // Subtle editorial reading container tint
  for (const para of paras) {
    const pLines = wrapLines(para, 86);
    const boxH = pLines.length * 14.8 + 10;
    ensureSpace(boxH + 6);
    page.drawRectangle({
      x: MARGIN,
      y: y - boxH + 11,
      width: CONTENT_W,
      height: boxH,
      color: rgb(0.975, 0.985, 0.998)
    });
    page.drawRectangle({
      x: MARGIN,
      y: y - boxH + 11,
      width: 2.5,
      height: boxH,
      color: rgb(0.68, 0.87, 0.98)
    });
    pLines.forEach((ln) => {
      page.drawText(ln, { x: MARGIN + 12, y, size: 10.2, font, color: rgb(0.12, 0.16, 0.24) });
      y -= 14.8;
    });
    y -= 9;
  }

  if (payload.sourceTitle || (Array.isArray(payload.citations) && payload.citations.length)) {
    const citText = `Source: ${payload.sourceTitle || payload.citations?.[0]?.title || "Curated Editorial Material"}`;
    drawBody(citText, 8.2, 96, MARGIN + 6, rgb(0.42, 0.48, 0.58), italic);
  }

  // Meaning / Learning Point Spotlight Callout (if available)
  const meaningStops = Array.isArray(payload.meaningSection?.stops) ? payload.meaningSection.stops.slice(0, 3) : [];
  if (meaningStops.length) {
    const boxH = 26 + meaningStops.length * 26;
    ensureSpace(boxH + 12);
    const boxTop = y + 4;
    page.drawRectangle({
      x: MARGIN,
      y: boxTop - boxH,
      width: CONTENT_W,
      height: boxH,
      color: rgb(0.94, 0.985, 0.98),
      borderColor: rgb(0.18, 0.83, 0.75),
      borderWidth: 1
    });
    page.drawText(toWinAnsiSafe(`LANGUAGE SPOTLIGHT  -  ${payload.learningPointName || "Key Patterns"}`), {
      x: MARGIN + 12,
      y: boxTop - 16,
      size: 8.8,
      font: bold,
      color: rgb(0.05, 0.44, 0.44)
    });
    let sy = boxTop - 32;
    meaningStops.forEach((st) => {
      const head = toWinAnsiSafe(`${st.label || st.tense || "Pattern"}: "${st.sentence || ""}"`).slice(0, 86);
      const note = toWinAnsiSafe(st.note || "").slice(0, 92);
      page.drawText(head, { x: MARGIN + 12, y: sy, size: 9, font: bold, color: rgb(0.07, 0.14, 0.28) });
      if (note) {
        page.drawText(note, { x: MARGIN + 12, y: sy - 11, size: 8.2, font, color: rgb(0.24, 0.30, 0.38) });
      }
      sy -= 25;
    });
    y = boxTop - boxH - 14;
  }

  // --- SECTION 2: 2-COLUMN ILLUSTRATED VOCABULARY MAGAZINE SPREAD ---
  if (vocabList.length) {
    drawSectionBar("VOCAB", "2. Illustrated Vocabulary Magazine Spread", AI_PALETTE_RGB[1]);
    const COL_GAP = 14;
    const CARD_W = (CONTENT_W - COL_GAP) / 2;
    const CARD_H = 98;
    const IMG_SZ = 74;

    const items = vocabList.slice(0, 16);
    for (let i = 0; i < items.length; i += 2) {
      ensureSpace(CARD_H + 12, "Illustrated Target Vocabulary");
      const pair = items.slice(i, i + 2);
      const rowTop = y + 6;

      pair.forEach((v, colIdx) => {
        const cx = MARGIN + colIdx * (CARD_W + COL_GAP);
        const cy = rowTop - CARD_H;
        const img = vocabImages.get(v.word);

        // Sleek magazine vocabulary card
        page.drawRectangle({
          x: cx,
          y: cy,
          width: CARD_W,
          height: CARD_H,
          color: rgb(0.97, 0.98, 0.995),
          borderColor: rgb(0.80, 0.88, 0.94),
          borderWidth: 0.9
        });
        // Top micro accent bar
        page.drawRectangle({
          x: cx,
          y: rowTop - 3,
          width: CARD_W,
          height: 3,
          color: AI_PALETTE_RGB[(i + colIdx) % 4]
        });

        const imgX = cx + 10;
        const imgY = cy + (CARD_H - IMG_SZ) / 2 - 1;
        if (img) {
          page.drawImage(img, { x: imgX, y: imgY, width: IMG_SZ, height: IMG_SZ });
        } else {
          // Stylish monogram placeholder when a word genuinely has no stored artwork
          page.drawRectangle({
            x: imgX,
            y: imgY,
            width: IMG_SZ,
            height: IMG_SZ,
            color: rgb(0.07, 0.13, 0.27)
          });
          const mono = toWinAnsiSafe(String(v.word || "?").slice(0, 2).toUpperCase());
          page.drawText(mono, { x: imgX + 20, y: imgY + 27, size: 22, font: bold, color: AI_PALETTE_RGB[(i + colIdx) % 4] });
        }

        const tx = imgX + IMG_SZ + 10;
        const maxTextChars = 27;
        page.drawText(toWinAnsiSafe(v.word || "").slice(0, 22), {
          x: tx,
          y: rowTop - 19,
          size: 11.2,
          font: bold,
          color: rgb(0.05, 0.11, 0.24)
        });

        const metaBadge = toWinAnsiSafe(
          `${v.pos || "word"}${v.originLanguage ? `  -  ${v.originLanguage}` : ""}`
        ).slice(0, 28);
        page.drawText(metaBadge, {
          x: tx,
          y: rowTop - 31,
          size: 7.4,
          font: bold,
          color: rgb(0.08, 0.50, 0.56)
        });

        const defLines = wrapLines(v.definition || "", maxTextChars + 2).slice(0, 4);
        defLines.forEach((ln, li) => {
          page.drawText(ln, {
            x: tx,
            y: rowTop - 43 - li * 9.8,
            size: 8.0,
            font,
            color: rgb(0.18, 0.23, 0.30)
          });
        });

        if (v.exampleSentence && defLines.length <= 3) {
          const ex = wrapLines(`"${v.exampleSentence}"`, maxTextChars + 2)[0] || "";
          page.drawText(ex, {
            x: tx,
            y: cy + 7,
            size: 7.3,
            font: italic,
            color: rgb(0.36, 0.42, 0.52)
          });
        }
      });

      y = rowTop - CARD_H - 12;
    }
  }

  // --- SECTION 3: GAP-FILL, COMPREHENSION & TRUE/FALSE PRACTICE ---
  const bridgeSteps = Array.isArray(payload.bridgeSteps) ? payload.bridgeSteps.slice(0, 6) : [];
  const compItems = Array.isArray(payload.comprehensionItems) ? payload.comprehensionItems.slice(0, 6) : [];
  const tfItems = Array.isArray(payload.trueFalseItems) ? payload.trueFalseItems.slice(0, 5) : [];

  if (bridgeSteps.length) {
    drawSectionBar("PRACTICE", "3. Vocabulary & Grammar Gap-Fill", AI_PALETTE_RGB[2]);
    bridgeSteps.forEach((b, i) => {
      const ch = Array.isArray(b.choices) && b.choices.length ? `   [${b.choices.join(" / ")}]` : "";
      drawBody(`${i + 1}. ${b.before || ""} ______________ ${b.after || ""}${ch}`, 9.6, 88);
    });
  }

  if (compItems.length) {
    drawSectionBar("CHECK", "4. Reading Comprehension", AI_PALETTE_RGB[0]);
    compItems.forEach((q, i) => {
      ensureSpace(54);
      drawBody(`${i + 1}. ${q.question}`, 9.8, 86, MARGIN, rgb(0.06, 0.12, 0.26), bold);
      (q.options || []).forEach((o, oi) => {
        drawBody(`   (${String.fromCharCode(65 + oi)})  ${o}`, 9, 82, MARGIN + 8);
      });
      y -= 3;
    });
  }

  if (tfItems.length) {
    // Keep True/False block cleanly together so it never leaves a 2-line orphan page
    ensureSpace(34 + tfItems.length * 19, "True or False Quick Check");
    drawSectionBar("T / F", "5. True or False Quick Check", AI_PALETTE_RGB[1]);
    tfItems.forEach((item, i) => {
      ensureSpace(22);
      page.drawText(toWinAnsiSafe(`${i + 1}. ${item.statement}`).slice(0, 74), {
        x: MARGIN,
        y,
        size: 9.4,
        font,
        color: rgb(0.14, 0.18, 0.24)
      });
      // Crisp [ T ] [ F ] checkboxes on the right
      const bx = W - MARGIN - 64;
      page.drawRectangle({ x: bx, y: y - 3, width: 26, height: 13, borderColor: rgb(0.18, 0.68, 0.62), borderWidth: 0.8 });
      page.drawText("T", { x: bx + 10, y: y + 0.5, size: 8, font: bold, color: rgb(0.08, 0.45, 0.42) });
      page.drawRectangle({ x: bx + 34, y: y - 3, width: 26, height: 13, borderColor: rgb(0.90, 0.42, 0.35), borderWidth: 0.8 });
      page.drawText("F", { x: bx + 44.5, y: y + 0.5, size: 8, font: bold, color: rgb(0.68, 0.22, 0.18) });
      y -= 19;
    });
    y -= 6;
  }

  // --- SECTION 4: PUZZLE STUDIO SPREAD (WORDSEARCH + CROSSWORD) ---
  const ws = vocabList.length ? buildExportWordsearchGrid(vocabList) : null;
  const cw = vocabList.length ? buildExportCrosswordData(vocabList) : null;

  if (ws && ws.grid.length) {
    // Only start a fresh page if not already near top of a fresh page (prevents empty orphan pages!)
    if (y < H - 240) {
      newPageWithHeader("Wordsearch & Crossword Studio Puzzles");
    }
    drawSectionBar("PUZZLE", "6. Constellation Wordsearch", AI_PALETTE_RGB[1]);
    const cellSz = Math.min(18, Math.floor(245 / ws.size));
    const gridTop = y + 4;
    const gridW = ws.size * cellSz;

    // Subtle decorative frame behind wordsearch
    page.drawRectangle({
      x: MARGIN - 3,
      y: gridTop - ws.size * cellSz - 3,
      width: gridW + 6,
      height: ws.size * cellSz + 6,
      color: rgb(0.95, 0.98, 1),
      borderColor: rgb(0.22, 0.74, 0.97),
      borderWidth: 1.2
    });

    ws.grid.forEach((row, r) => {
      row.forEach((ch, c) => {
        const cx = MARGIN + c * cellSz;
        const cy = gridTop - (r + 1) * cellSz;
        page.drawRectangle({
          x: cx,
          y: cy,
          width: cellSz,
          height: cellSz,
          color: (r + c) % 2 === 0 ? rgb(1, 1, 1) : rgb(0.96, 0.985, 0.995),
          borderColor: rgb(0.80, 0.86, 0.92),
          borderWidth: 0.45
        });
        page.drawText(ch, {
          x: cx + cellSz * 0.29,
          y: cy + cellSz * 0.24,
          size: cellSz * 0.55,
          font: bold,
          color: rgb(0.07, 0.13, 0.27)
        });
      });
    });

    // Side-by-side Word Bank Panel
    const wbX = MARGIN + gridW + 22;
    const wbW = W - MARGIN - wbX;
    page.drawRectangle({
      x: wbX,
      y: gridTop - ws.size * cellSz - 3,
      width: wbW,
      height: ws.size * cellSz + 6,
      color: rgb(0.96, 0.98, 0.99),
      borderColor: rgb(0.82, 0.88, 0.94),
      borderWidth: 0.8
    });
    page.drawText(`FIND THESE ${ws.wordBank.length} WORDS:`, {
      x: wbX + 12,
      y: gridTop - 16,
      size: 8.8,
      font: bold,
      color: rgb(0.06, 0.42, 0.50)
    });
    ws.wordBank.forEach((w, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const px = wbX + 12 + col * ((wbW - 24) / 2);
      const py = gridTop - 36 - row * 20;
      if (py > gridTop - ws.size * cellSz + 6) {
        page.drawRectangle({
          x: px,
          y: py - 4,
          width: (wbW - 32) / 2,
          height: 15,
          color: rgb(1, 1, 1),
          borderColor: rgb(0.75, 0.86, 0.92),
          borderWidth: 0.6
        });
        page.drawText(w, { x: px + 6, y: py, size: 8.2, font: bold, color: rgb(0.08, 0.15, 0.30) });
      }
    });

    y = gridTop - ws.size * cellSz - 24;

    if (cw && cw.rows > 0 && cw.cols > 0) {
      drawSectionBar("CROSSWORD", "7. Illuminated Crossword", AI_PALETTE_RGB[3]);
      const cwCell = Math.min(20, Math.floor(235 / Math.max(cw.cols, cw.rows)));
      const cwTop = y + 4;

      cw.grid.forEach((row, r) => {
        row.forEach((cell, c) => {
          const cx = MARGIN + c * cwCell;
          const cy = cwTop - (r + 1) * cwCell;
          if (cell.letter === "#") {
            page.drawRectangle({ x: cx, y: cy, width: cwCell, height: cwCell, color: rgb(0.08, 0.13, 0.24) });
          } else {
            page.drawRectangle({
              x: cx,
              y: cy,
              width: cwCell,
              height: cwCell,
              color: rgb(1, 1, 1),
              borderColor: rgb(0.26, 0.34, 0.46),
              borderWidth: 0.8
            });
            if (cell.number) {
              page.drawText(String(cell.number), {
                x: cx + 2,
                y: cy + cwCell - 6.8,
                size: 5.8,
                font: bold,
                color: rgb(0.14, 0.22, 0.38)
              });
            }
          }
        });
      });

      const clueX = MARGIN + cw.cols * cwCell + 18;
      let clueY = cwTop - 8;
      const drawClueCol = (heading, arr, colRgb) => {
        if (!arr.length) return;
        page.drawText(heading, { x: clueX, y: clueY, size: 8.8, font: bold, color: colRgb });
        clueY -= 12;
        arr.slice(0, 6).forEach((item) => {
          for (const ln of wrapLines(`${item.number}. ${item.clue} (${item.length})`, 46).slice(0, 2)) {
            if (clueY > FOOTER_H + 14) {
              page.drawText(ln, { x: clueX, y: clueY, size: 8, font, color: rgb(0.16, 0.20, 0.28) });
              clueY -= 10.5;
            }
          }
        });
        clueY -= 6;
      };
      drawClueCol("ACROSS", cw.across, rgb(0.08, 0.45, 0.68));
      drawClueCol("DOWN", cw.down, rgb(0.75, 0.42, 0.08));
      y = Math.min(cwTop - cw.rows * cwCell - 18, clueY - 8);
    }
  }

  // --- FINAL PAGE: SPEAK & CREATE + TEACHER ANSWER KEY + STAFFROOM QR ---
  ensureSpace(220, "Speak & Create + Teacher Key");
  const discQs = Array.isArray(payload.discussionQuestions) ? payload.discussionQuestions.slice(0, 5) : [];
  if (discQs.length) {
    drawSectionBar("SPEAK", "8. Speak & Create Discussion Prompts", AI_PALETTE_RGB[3]);
    discQs.forEach((q, i) => {
      drawBody(`${i + 1}. ${q}`, 9.8, 86, MARGIN, rgb(0.10, 0.15, 0.26));
    });
    if (Array.isArray(payload.starterPhrases) && payload.starterPhrases.length) {
      drawBody(`Starter Phrases: ${payload.starterPhrases.join("   |   ")}`, 8.8, 90, MARGIN, rgb(0.08, 0.45, 0.50), bold);
    }
    y -= 6;
  }

  // Teacher Answer Key Box
  const answerLines = [];
  if (bridgeSteps.length) {
    answerLines.push(`Gap-Fill: ${bridgeSteps.map((b, i) => `${i + 1}) ${b.answer || ""}`).join("  |  ")}`);
  }
  if (compItems.length) {
    answerLines.push(`Comprehension: ${compItems.map((q, i) => `${i + 1}) ${String.fromCharCode(65 + (Number(q.correct) || 0))}`).join("  |  ")}`);
  }
  if (tfItems.length) {
    answerLines.push(`True/False: ${tfItems.map((t, i) => `${i + 1}) ${t.answer ? "T" : "F"}`).join("  |  ")}`);
  }
  if (cw && (cw.across.length || cw.down.length)) {
    const cwAns = [...cw.across.map((c) => `${c.number}A ${c.word}`), ...cw.down.map((c) => `${c.number}D ${c.word}`)];
    answerLines.push(`Crossword: ${cwAns.join("  |  ")}`);
  }

  if (answerLines.length) {
    const wrappedAns = answerLines.flatMap((line) => wrapLines(line, 88));
    const keyH = 26 + wrappedAns.length * 11.5;
    ensureSpace(keyH + 86, "Teacher Answer Key");
    const keyTop = y + 4;
    page.drawRectangle({
      x: MARGIN,
      y: keyTop - keyH,
      width: CONTENT_W,
      height: keyH,
      color: rgb(0.95, 0.96, 0.985),
      borderColor: rgb(0.76, 0.81, 0.90),
      borderWidth: 0.8
    });
    page.drawText("TEACHER ANSWER KEY (DETACH OR FOLD BEFORE PRINTING FOR STUDENTS)", {
      x: MARGIN + 10,
      y: keyTop - 15,
      size: 7.8,
      font: bold,
      color: rgb(0.32, 0.38, 0.48)
    });
    let ky = keyTop - 28;
    wrappedAns.forEach((ln) => {
      page.drawText(ln, { x: MARGIN + 10, y: ky, size: 8, font, color: rgb(0.18, 0.22, 0.30) });
      ky -= 11.2;
    });
    y = keyTop - keyH - 16;
  }

  // Interactive Launch + Prominently Labeled FREE CEFR TEST QR Card at bottom of closing page
  ensureSpace(94);
  const bannerTop = y + 4;
  const bannerH = 84;
  page.drawRectangle({
    x: MARGIN,
    y: bannerTop - bannerH,
    width: CONTENT_W,
    height: bannerH,
    color: rgb(0.05, 0.09, 0.19)
  });
  const cefrQrBoxW = 74;
  const cefrQrBoxH = 74;
  const cefrQrBoxX = W - MARGIN - cefrQrBoxW - 6;
  const cefrQrBoxY = bannerTop - bannerH + 5;
  if (referralQrEmbedded) {
    page.drawRectangle({
      x: cefrQrBoxX,
      y: cefrQrBoxY,
      width: cefrQrBoxW,
      height: cefrQrBoxH,
      color: rgb(1, 1, 1),
      borderColor: rgb(0.98, 0.80, 0.08),
      borderWidth: 1.2
    });
    page.drawImage(referralQrEmbedded, { x: cefrQrBoxX + 9, y: cefrQrBoxY + 15, width: 56, height: 56 });
    page.drawText("FREE CEFR TEST", {
      x: cefrQrBoxX + 6.5,
      y: cefrQrBoxY + 4.5,
      size: 6.8,
      font: bold,
      color: rgb(0.05, 0.11, 0.24)
    });
  }
  page.drawText("LAUNCH FULL INTERACTIVE AUDIO, FLASHCARDS & GAMES", {
    x: MARGIN + 14,
    y: bannerTop - 20,
    size: 8.6,
    font: bold,
    color: rgb(0.49, 0.85, 0.99)
  });
  page.drawText(toWinAnsiSafe(`Live Lesson: ${sessionUrl}`).slice(0, 70), {
    x: MARGIN + 14,
    y: bannerTop - 36,
    size: 8.2,
    font: bold,
    color: rgb(0.18, 0.88, 0.78)
  });
  addPdfLinkAnnotation(pdfDoc, page, [MARGIN + 12, bannerTop - 42, cefrQrBoxX - 8, bannerTop - 26], sessionUrl);
  page.drawText("FIND YOUR ENGLISH LEVEL (A0 - C2) IN 2 MINUTES - FREE:", {
    x: MARGIN + 14,
    y: bannerTop - 54,
    size: 7.8,
    font: bold,
    color: rgb(0.99, 0.86, 0.36)
  });
  page.drawText("Scan the QR on the right to take our adaptive CEFR test & explore free lessons.", {
    x: MARGIN + 14,
    y: bannerTop - 68,
    size: 7.5,
    font,
    color: rgb(0.84, 0.90, 0.96)
  });
  addPdfLinkAnnotation(pdfDoc, page, [cefrQrBoxX, cefrQrBoxY, cefrQrBoxX + cefrQrBoxW, cefrQrBoxY + cefrQrBoxH], referralUrl);

  // Clean magazine footer + single narrow rectangular outer border on EVERY page (with crisp white margin all around!)
  const totalPages = allPages.length;
  allPages.forEach((pg, idx) => {
    pg.drawLine({
      start: { x: MARGIN, y: FRAME_Y + 22 },
      end: { x: W - MARGIN, y: FRAME_Y + 22 },
      thickness: 0.5,
      color: rgb(0.84, 0.88, 0.94)
    });
    pg.drawText(
      toWinAnsiSafe(`AI Learning  -  ${payload.TITLE || "Studio Lesson"}  -  CEFR ${cefrLvl}`).slice(0, 72),
      { x: MARGIN, y: FRAME_Y + 9, size: 7.4, font, color: rgb(0.42, 0.48, 0.58) }
    );
    pg.drawText(`Page ${idx + 1} of ${totalPages}`, {
      x: W - MARGIN - 48,
      y: FRAME_Y + 9,
      size: 7.4,
      font: bold,
      color: rgb(0.28, 0.34, 0.45)
    });
    // Single narrow-width rectangular border all the way around inside the white outer margin
    pg.drawRectangle({
      x: FRAME_X,
      y: FRAME_Y,
      width: FRAME_W,
      height: FRAME_H,
      borderColor: rgb(0.24, 0.34, 0.50),
      borderWidth: 0.75
    });
  });

  return Buffer.from(await pdfDoc.save({ useObjectStreams: false }));
}

// =============================================================================
// 2. WIDESCREEN STUDIO POWERPOINT DECK (.PPTX)
// =============================================================================

export async function buildMagazinePptxBuffer(lessonId, payload = {}, { fetchImages = true } = {}) {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13.333 x 7.5 in
  pptx.author = "AI Learning Education";
  pptx.title = `${payload.CEFR_LEVEL || "ESL"} — ${payload.TITLE || "AI Learning Magazine Deck"}`;

  const sessionUrl = buildSessionActivityUrl(lessonId, null, { ctToken: payload.classroomCtToken || null });
  const referralUrl = buildReferralLevelTestUrl(payload.ownerUid || null);
  const vocabList = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
  const heroUrl = resolveHeroImageUrl(payload);
  const cefrLvl = String(payload.CEFR_LEVEL || "B1").toUpperCase();
  const cefrCol = cefrBadgeColors(cefrLvl);

  const toDataUri = (imgObj) => {
    if (!imgObj || !imgObj.buf) return null;
    const mime = imgObj.kind === "png" ? "image/png" : "image/jpeg";
    return `data:${mime};base64,${imgObj.buf.toString("base64")}`;
  };

  // Parallel image + QR prep
  const [sessionQrObj, referralQrObj, heroCoverObj, heroThumbObj, eyeObj, ...vocabFetched] = await Promise.all([
    generateStyledQrPng(sessionUrl, { size: 260 }),
    generateStyledQrPng(referralUrl, { size: 220 }),
    fetchImages
      ? fetchNormalizedImage(heroUrl, { width: 1600, height: 900, fit: "cover", format: "jpeg", quality: 86, scrimMode: "pptx_cover" })
      : Promise.resolve(null),
    fetchImages
      ? fetchNormalizedImage(heroUrl, { width: 540, height: 320, fit: "cover", format: "png", roundedRadius: 24 })
      : Promise.resolve(null),
    loadBrandEyePng(160),
    ...(fetchImages
      ? vocabList.slice(0, 16).map(async (v) => [
          v.word,
          await fetchNormalizedImage(v.imageUrl || v.IMAGEURL || v.image_url, {
            width: 340,
            height: 340,
            fit: "cover",
            format: "png",
            roundedRadius: 26
          })
        ])
      : [])
  ]);

  const sessionQrUri = toDataUri(sessionQrObj);
  const referralQrUri = toDataUri(referralQrObj);
  const heroCoverUri = toDataUri(heroCoverObj);
  const heroThumbUri = toDataUri(heroThumbObj);
  const eyeUri = toDataUri(eyeObj);
  const vocabImgs = new Map();
  for (const pair of vocabFetched) {
    if (!Array.isArray(pair)) continue;
    const uri = toDataUri(pair[1]);
    if (uri) vocabImgs.set(pair[0], uri);
  }

  const addMagazineFrame = (title, subtitle, stageIndex = 0) => {
    const slide = pptx.addSlide();
    slide.background = { color: "091024" };

    // Subtle decorative twilight corner glow panel
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.333, h: 1.18, fill: { color: "0D1732" } });

    // AI Learning 4-colour top stripe
    AI_PALETTE_HEX.forEach((hex, idx) => {
      slide.addShape(pptx.ShapeType.rect, { x: idx * 3.333, y: 0, w: 3.334, h: 0.09, fill: { color: hex } });
    });

    if (eyeUri) {
      slide.addImage({ data: eyeUri, x: 0.48, y: 0.24, w: 0.64, h: 0.64 });
    }
    const tx = eyeUri ? 1.24 : 0.55;
    slide.addText(title, {
      x: tx, y: 0.22, w: 8.8, h: 0.52,
      fontFace: "Segoe UI", fontSize: 22, bold: true, color: "F8FAFC"
    });
    if (subtitle) {
      slide.addText(subtitle, {
        x: tx, y: 0.72, w: 8.8, h: 0.34,
        fontFace: "Segoe UI", fontSize: 11.5, color: AI_PALETTE_HEX[stageIndex % 4]
      });
    }

    // Top-right Live Lesson Pill
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 10.35, y: 0.34, w: 2.5, h: 0.44,
      fill: { color: "2DD4BF" }, rectRadius: 0.22
    });
    slide.addText("Open Live Lesson →", {
      x: 10.35, y: 0.34, w: 2.5, h: 0.44,
      fontFace: "Segoe UI", fontSize: 11, bold: true, color: "06101F",
      align: "center", valign: "middle", hyperlink: { url: sessionUrl }
    });

    // Subtle footer line
    slide.addText(`AI Learning Magazine Deck  ·  ${payload.TITLE || ""}  ·  CEFR ${cefrLvl}`, {
      x: 0.5, y: 7.12, w: 9.5, h: 0.28,
      fontFace: "Segoe UI", fontSize: 9, color: "64748B"
    });
    return slide;
  };

  // --- SLIDE 1: FULL-BLEED CINEMATIC HERO COVER ---
  const s1 = pptx.addSlide();
  s1.background = { color: "080F22" };
  if (heroCoverUri) {
    s1.addImage({ data: heroCoverUri, x: 0, y: 0, w: 13.333, h: 7.5 });
  }
  AI_PALETTE_HEX.forEach((hex, idx) => {
    s1.addShape(pptx.ShapeType.rect, { x: idx * 3.333, y: 0, w: 3.334, h: 0.11, fill: { color: hex } });
  });
  if (eyeUri) {
    s1.addImage({ data: eyeUri, x: 0.65, y: 0.52, w: 0.82, h: 0.82 });
  }
  s1.addText("AI LEARNING  ·  MAGAZINE STUDIO EDITION", {
    x: eyeUri ? 1.62 : 0.65, y: 0.64, w: 6.5, h: 0.36,
    fontFace: "Segoe UI", fontSize: 11.5, bold: true, color: "7DD3FC"
  });
  s1.addText("Interactive Classroom Presentation & Live Companion", {
    x: eyeUri ? 1.62 : 0.65, y: 0.96, w: 6.5, h: 0.3,
    fontFace: "Segoe UI", fontSize: 10.5, color: "CBD5E1"
  });

  // CEFR & Theme Pill Badges
  s1.addShape(pptx.ShapeType.roundRect, {
    x: 0.65, y: 1.75, w: 1.45, h: 0.42, fill: { color: cefrCol.hex }, rectRadius: 0.2
  });
  s1.addText(`CEFR ${cefrLvl}`, {
    x: 0.65, y: 1.75, w: 1.45, h: 0.42,
    fontFace: "Segoe UI", fontSize: 12, bold: true, color: "091024", align: "center", valign: "middle"
  });
  s1.addShape(pptx.ShapeType.roundRect, {
    x: 2.24, y: 1.75, w: 4.4, h: 0.42,
    fill: { color: "101D3D" }, line: { color: "38BDF8", pt: 1 }, rectRadius: 0.2
  });
  s1.addText(String(payload.THEME || "English Studio").slice(0, 38), {
    x: 2.38, y: 1.75, w: 4.1, h: 0.42,
    fontFace: "Segoe UI", fontSize: 11.5, bold: true, color: "E0F2FE", valign: "middle"
  });

  // Main Cover Display Title
  s1.addText(String(payload.TITLE || "AI Learning Magazine Lesson"), {
    x: 0.65, y: 2.38, w: 8.6, h: 1.65,
    fontFace: "Segoe UI", fontSize: 36, bold: true, color: "FFFFFF", valign: "top"
  });

  // Learning Point Glass Callout Card
  s1.addShape(pptx.ShapeType.roundRect, {
    x: 0.65, y: 4.25, w: 8.3, h: 1.02,
    fill: { color: "0E1935" }, line: { color: "FACC15", pt: 1.2 }, rectRadius: 0.14
  });
  s1.addText(`Learning Point (LP): ${payload.learningPointName || "Core English Pattern"}`, {
    x: 0.88, y: 4.42, w: 7.85, h: 0.68,
    fontFace: "Segoe UI", fontSize: 17, bold: true, color: "FEF08A", valign: "middle"
  });

  // Launch CTA Button
  s1.addShape(pptx.ShapeType.roundRect, {
    x: 0.65, y: 5.72, w: 3.6, h: 0.62,
    fill: { color: "2DD4BF" }, rectRadius: 0.31
  });
  s1.addText("Launch Interactive Session →", {
    x: 0.65, y: 5.72, w: 3.6, h: 0.62,
    fontFace: "Segoe UI", fontSize: 13.5, bold: true, color: "06101F",
    align: "center", valign: "middle", hyperlink: { url: sessionUrl }
  });
  s1.addText(sessionUrl, {
    x: 0.65, y: 6.48, w: 8.4, h: 0.35,
    fontFace: "Segoe UI", fontSize: 10.5, color: "7DD3FC", hyperlink: { url: sessionUrl }
  });

  // Cover QR Card (Bottom-Right)
  if (sessionQrUri) {
    s1.addShape(pptx.ShapeType.roundRect, {
      x: 10.15, y: 4.18, w: 2.55, h: 2.78,
      fill: { color: "FFFFFF" }, line: { color: "2DD4BF", pt: 2 }, rectRadius: 0.18
    });
    s1.addImage({ data: sessionQrUri, x: 10.42, y: 4.38, w: 2.0, h: 2.0 });
    s1.addText("SCAN TO PLAY LIVE", {
      x: 10.15, y: 6.46, w: 2.55, h: 0.36,
      fontFace: "Segoe UI", fontSize: 10.5, bold: true, color: "0B1228", align: "center", valign: "middle"
    });
  }

  // --- SLIDE 2: FEATURE READING SPREAD + VISUAL SIDEBAR ---
  const s2 = addMagazineFrame("Feature Reading Spread", payload.sourceTitle || payload.THEME || "", 0);
  const paras = (Array.isArray(payload.Main_Text) ? payload.Main_Text : [payload.Main_Text || ""]).filter(Boolean);

  s2.addShape(pptx.ShapeType.roundRect, {
    x: 0.55, y: 1.42, w: 8.35, h: 5.45,
    fill: { color: "101A34" }, line: { color: "38BDF8", pt: 1 }, rectRadius: 0.16
  });
  s2.addText(paras.join("\n\n").slice(0, 1750), {
    x: 0.85, y: 1.66, w: 7.75, h: 5.0,
    fontFace: "Segoe UI", fontSize: 13.5, color: "F1F5F9", valign: "top", paraSpaceAfter: 10
  });

  // Right visual sidebar with hero thumbnail + key words
  s2.addShape(pptx.ShapeType.roundRect, {
    x: 9.15, y: 1.42, w: 3.65, h: 5.45,
    fill: { color: "0F1B38" }, line: { color: "2DD4BF", pt: 1 }, rectRadius: 0.16
  });
  let sideY = 1.62;
  if (heroThumbUri) {
    s2.addImage({ data: heroThumbUri, x: 9.38, y: sideY, w: 3.18, h: 1.85 });
    sideY += 2.04;
  }
  s2.addText("KEY VOCABULARY", {
    x: 9.38, y: sideY, w: 3.18, h: 0.32,
    fontFace: "Segoe UI", fontSize: 11, bold: true, color: "2DD4BF"
  });
  s2.addText(vocabList.slice(0, 10).map((v) => `•  ${v.word}`).join("\n"), {
    x: 9.38, y: sideY + 0.36, w: 3.18, h: 3.1,
    fontFace: "Segoe UI", fontSize: 12, color: "E0F2FE", valign: "top"
  });

  // --- SLIDES 3+: ILLUSTRATED VOCABULARY GALLERY (4 CARDS PER SLIDE, ALL WORDS) ---
  const pptxVocab = vocabList.slice(0, 16);
  const totalVocabSlides = Math.max(1, Math.ceil(pptxVocab.length / 4));
  for (let i = 0; i < pptxVocab.length; i += 4) {
    const chunk = pptxVocab.slice(i, i + 4);
    const sv = addMagazineFrame(
      `Illustrated Vocabulary (${Math.floor(i / 4) + 1}/${totalVocabSlides})`,
      "High-resolution studio imagery · Tap any word in Live Session for British RP audio",
      1
    );
    chunk.forEach((v, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 0.55 + col * 6.22;
      const y = 1.42 + row * 2.82;
      const accentHex = AI_PALETTE_HEX[(i + idx) % 4];

      sv.addShape(pptx.ShapeType.roundRect, {
        x, y, w: 5.98, h: 2.58,
        fill: { color: "111C38" }, line: { color: accentHex, pt: 1.1 }, rectRadius: 0.16
      });
      const imgUri = vocabImgs.get(v.word);
      const imgSize = 2.08;
      if (imgUri) {
        sv.addImage({ data: imgUri, x: x + 0.22, y: y + 0.25, w: imgSize, h: imgSize });
      } else {
        sv.addShape(pptx.ShapeType.roundRect, {
          x: x + 0.22, y: y + 0.25, w: imgSize, h: imgSize,
          fill: { color: "18274A" }, rectRadius: 0.15
        });
        sv.addText(String(v.word || "?").slice(0, 2).toUpperCase(), {
          x: x + 0.22, y: y + 0.25, w: imgSize, h: imgSize,
          fontFace: "Segoe UI", fontSize: 34, bold: true, color: accentHex, align: "center", valign: "middle"
        });
      }

      const tx = x + 2.52;
      const tw = 3.28;
      sv.addText(String(v.word || ""), {
        x: tx, y: y + 0.22, w: tw, h: 0.42,
        fontFace: "Segoe UI", fontSize: 18, bold: true, color: "FFFFFF"
      });
      sv.addText(`${v.pos || "word"}${v.originLanguage ? `  ·  Origin: ${v.originLanguage}` : ""}`, {
        x: tx, y: y + 0.64, w: tw, h: 0.28,
        fontFace: "Segoe UI", fontSize: 10, bold: true, color: accentHex
      });
      sv.addText(String(v.definition || "").slice(0, 140), {
        x: tx, y: y + 0.96, w: tw, h: 1.05,
        fontFace: "Segoe UI", fontSize: 11.5, color: "E2E8F0", valign: "top"
      });
      if (v.exampleSentence) {
        sv.addText(`"${String(v.exampleSentence).slice(0, 74)}"`, {
          x: tx, y: y + 2.06, w: tw, h: 0.36,
          fontFace: "Segoe UI", fontSize: 9.5, italic: true, color: "94A3B8"
        });
      }
    });
  }

  // --- OPTIONAL SLIDE: MEANING & LANGUAGE SPOTLIGHT ---
  const stops = Array.isArray(payload.meaningSection?.stops) ? payload.meaningSection.stops.slice(0, 3) : [];
  if (stops.length) {
    const sm = addMagazineFrame("Discover: Language Spotlight", `Learning Point (LP): ${payload.learningPointName || ""}`, 1);
    const cardW = 3.88;
    stops.forEach((st, idx) => {
      const cx = 0.55 + idx * 4.18;
      const accentHex = AI_PALETTE_HEX[idx % 4];
      sm.addShape(pptx.ShapeType.roundRect, {
        x: cx, y: 1.65, w: cardW, h: 4.85,
        fill: { color: "111C38" }, line: { color: accentHex, pt: 1.2 }, rectRadius: 0.18
      });
      sm.addShape(pptx.ShapeType.roundRect, {
        x: cx + 0.24, y: 1.92, w: 1.8, h: 0.36, fill: { color: accentHex }, rectRadius: 0.18
      });
      sm.addText(String(st.label || st.tense || `Stop ${idx + 1}`).slice(0, 22), {
        x: cx + 0.24, y: 1.92, w: 1.8, h: 0.36,
        fontFace: "Segoe UI", fontSize: 10.5, bold: true, color: "06101F", align: "center", valign: "middle"
      });
      sm.addText(`"${st.sentence || ""}"`, {
        x: cx + 0.24, y: 2.52, w: cardW - 0.48, h: 1.65,
        fontFace: "Segoe UI", fontSize: 17, bold: true, color: "FFFFFF", valign: "top"
      });
      sm.addText(st.note || "", {
        x: cx + 0.24, y: 4.35, w: cardW - 0.48, h: 1.85,
        fontFace: "Segoe UI", fontSize: 12.5, color: "CBD5E1", valign: "top"
      });
    });
  }

  // --- SLIDE: COMPREHENSION & GAP-FILL CHECK ---
  const sq = addMagazineFrame("Comprehension & Gap-Fill Practice", "Stage 3 Interactive Exercises", 2);
  sq.addShape(pptx.ShapeType.roundRect, {
    x: 0.55, y: 1.42, w: 5.95, h: 5.45,
    fill: { color: "111C38" }, line: { color: "38BDF8", pt: 1 }, rectRadius: 0.16
  });
  sq.addText("READING COMPREHENSION", {
    x: 0.8, y: 1.62, w: 5.45, h: 0.36, fontFace: "Segoe UI", fontSize: 12, bold: true, color: "38BDF8"
  });
  const compRows = (payload.comprehensionItems || [])
    .slice(0, 4)
    .map((q, i) => `${i + 1}. ${q.question}`)
    .join("\n\n");
  sq.addText(compRows || "Check reading understanding with the class.", {
    x: 0.8, y: 2.08, w: 5.45, h: 4.55, fontFace: "Segoe UI", fontSize: 13, color: "F1F5F9", valign: "top"
  });

  sq.addShape(pptx.ShapeType.roundRect, {
    x: 6.82, y: 1.42, w: 5.98, h: 5.45,
    fill: { color: "111C38" }, line: { color: "FB923C", pt: 1 }, rectRadius: 0.16
  });
  sq.addText("VOCABULARY & GRAMMAR GAP-FILL", {
    x: 7.06, y: 1.62, w: 5.5, h: 0.36, fontFace: "Segoe UI", fontSize: 12, bold: true, color: "FB923C"
  });
  const gapRows = (payload.bridgeSteps || [])
    .slice(0, 4)
    .map((b, i) => `${i + 1}. ${b.before || ""} ______ ${b.after || ""}${b.choices?.length ? `  [${b.choices.join(" / ")}]` : ""}`)
    .join("\n\n");
  sq.addText(gapRows || "Fill in the missing target words.", {
    x: 7.06, y: 2.08, w: 5.5, h: 4.55, fontFace: "Segoe UI", fontSize: 13, color: "FEF08A", valign: "top"
  });

  // --- SLIDE: VISUAL PUZZLE STUDIO (NATIVE TABLE WORDSEARCH + CROSSWORD CLUES) ---
  const sp = addMagazineFrame("Puzzle Studio: Wordsearch & Crossword", "Play interactive puzzles live in Stage 3B", 2);
  const ws = buildExportWordsearchGrid(vocabList);
  const cw = buildExportCrosswordData(vocabList);

  const cellIn = Math.min(0.42, 4.65 / Math.max(1, ws.size));
  const tableRows = ws.grid.map((row) =>
    row.map((ch) => ({
      text: ch,
      options: {
        align: "center",
        valign: "middle",
        bold: true,
        fontFace: "Segoe UI",
        fontSize: ws.size > 11 ? 10.5 : 12,
        color: "E0F2FE",
        fill: { color: "132142" },
        border: { type: "solid", color: "2E4878", pt: 0.6 }
      }
    }))
  );
  if (tableRows.length) {
    sp.addTable(tableRows, {
      x: 0.55,
      y: 1.45,
      colW: Array(ws.size).fill(cellIn),
      rowH: Array(ws.size).fill(cellIn)
    });
  }
  sp.addText(`Word Bank: ${ws.wordBank.join("  ·  ")}`, {
    x: 0.55, y: 6.32, w: 6.0, h: 0.58,
    fontFace: "Segoe UI", fontSize: 10.5, bold: true, color: "2DD4BF", valign: "top"
  });

  sp.addShape(pptx.ShapeType.roundRect, {
    x: 6.82, y: 1.42, w: 5.98, h: 5.45,
    fill: { color: "111C38" }, line: { color: "FACC15", pt: 1 }, rectRadius: 0.16
  });
  sp.addText("ILLUMINATED CROSSWORD CLUES", {
    x: 7.06, y: 1.62, w: 5.5, h: 0.36, fontFace: "Segoe UI", fontSize: 12, bold: true, color: "FACC15"
  });
  const cwClues = [
    ...(cw.across || []).slice(0, 4).map((c) => `Across ${c.number}: ${c.clue} (${c.length})`),
    ...(cw.down || []).slice(0, 4).map((c) => `Down ${c.number}: ${c.clue} (${c.length})`)
  ].join("\n\n");
  sp.addText(cwClues || "Play the live Illuminated Crossword in your browser.", {
    x: 7.06, y: 2.08, w: 5.5, h: 4.55, fontFace: "Segoe UI", fontSize: 11.5, color: "FEF9C3", valign: "top"
  });

  // --- FINAL SLIDE: SPEAK & CREATE + CLASSROOM QR LAUNCH ---
  const ss = addMagazineFrame("Speak & Create Stage", "Group conversation prompts + instant classroom phone launch", 3);
  ss.addShape(pptx.ShapeType.roundRect, {
    x: 0.55, y: 1.42, w: 8.2, h: 5.45,
    fill: { color: "111C38" }, line: { color: "FACC15", pt: 1.1 }, rectRadius: 0.16
  });
  ss.addText(
    (payload.discussionQuestions || []).slice(0, 5).map((q, i) => `${i + 1}.  ${q}`).join("\n\n") || "Discuss today's theme with a partner.",
    { x: 0.85, y: 1.68, w: 7.6, h: 3.85, fontFace: "Segoe UI", fontSize: 15, color: "FEF08A", valign: "top" }
  );
  if (Array.isArray(payload.starterPhrases) && payload.starterPhrases.length) {
    ss.addText(`Starter Phrases:  ${payload.starterPhrases.join("   ·   ")}`, {
      x: 0.85, y: 5.75, w: 7.6, h: 0.85, fontFace: "Segoe UI", fontSize: 12, bold: true, color: "7DD3FC", valign: "middle"
    });
  }

  // Right Dual-QR Launch Panel (Live Lesson QR + Free CEFR Test QR side by side!)
  ss.addShape(pptx.ShapeType.roundRect, {
    x: 8.95, y: 1.42, w: 3.85, h: 2.62,
    fill: { color: "FFFFFF" }, line: { color: "2DD4BF", pt: 2 }, rectRadius: 0.16
  });
  if (sessionQrUri) {
    ss.addImage({ data: sessionQrUri, x: 9.15, y: 1.62, w: 1.72, h: 1.72 });
  }
  ss.addText("SCAN TO PLAY\nLIVE LESSON", {
    x: 10.96, y: 1.68, w: 1.75, h: 0.72,
    fontFace: "Segoe UI", fontSize: 11, bold: true, color: "0B1228", valign: "top"
  });
  ss.addText("Audio, Flashcards, Games & Wheel", {
    x: 10.96, y: 2.42, w: 1.75, h: 0.65,
    fontFace: "Segoe UI", fontSize: 9.5, color: "334155", valign: "top"
  });
  ss.addShape(pptx.ShapeType.roundRect, {
    x: 9.18, y: 3.46, w: 3.4, h: 0.42, fill: { color: "0B1228" }, rectRadius: 0.21
  });
  ss.addText("Open Speaking Wheel →", {
    x: 9.18, y: 3.46, w: 3.4, h: 0.42,
    fontFace: "Segoe UI", fontSize: 10.5, bold: true, color: "2DD4BF", align: "center", valign: "middle",
    hyperlink: { url: buildSessionActivityUrl(lessonId, "m_wheel", { ctToken: payload.classroomCtToken || null }) }
  });

  // Bottom-Right Free CEFR Test QR Card
  ss.addShape(pptx.ShapeType.roundRect, {
    x: 8.95, y: 4.22, w: 3.85, h: 2.65,
    fill: { color: "FFFFFF" }, line: { color: "FACC15", pt: 2 }, rectRadius: 0.16
  });
  if (referralQrUri) {
    ss.addImage({ data: referralQrUri, x: 9.15, y: 4.44, w: 1.72, h: 1.72 });
  }
  ss.addText("FREE 2-MIN\nCEFR LEVEL TEST", {
    x: 10.96, y: 4.48, w: 1.75, h: 0.72,
    fontFace: "Segoe UI", fontSize: 11, bold: true, color: "0B1228", valign: "top"
  });
  ss.addText("Find your exact A0–C2 English level & unlock free lessons.", {
    x: 10.96, y: 5.22, w: 1.75, h: 0.85,
    fontFace: "Segoe UI", fontSize: 9.2, color: "334155", valign: "top"
  });
  ss.addText("ailearningeducation.com/level-test", {
    x: 9.1, y: 6.32, w: 3.55, h: 0.36,
    fontFace: "Segoe UI", fontSize: 9.2, bold: true, color: "0F766E", align: "center", hyperlink: { url: referralUrl }
  });

  const buffer = await pptx.write({ outputType: "nodebuffer" });
  return sanitizePptxBufferForPowerPoint(Buffer.from(buffer));
}

/**
 * Post-process pptxgenjs output for 100% strict ECMA-376 compatibility across
 * Microsoft PowerPoint 2010, 2013, 2016, 2019, 365, Keynote, and LibreOffice:
 *  1. Strip phantom <Override> entries in [Content_Types].xml that point to non-existent parts
 *     (pptxgenjs emits slideMaster2..N overrides even when only slideMaster1.xml exists)
 *     and fix invalid MIME "image/jpg" -> "image/jpeg".
 *  2. Deduplicate <p:cNvPr id="..."> per slide (pptxgenjs hardcodes id="8" for addTable,
 *     colliding with existing shapes).
 *  3. Strip Office-2019+ ahyp:hlinkClr <a:extLst> & empty attributes inside <a:hlinkClick>
 *     so PowerPoint 2010-2016 never shows "found content it did not understand".
 */
async function sanitizePptxBufferForPowerPoint(rawBuf) {
  try {
    const zip = await JSZip.loadAsync(rawBuf);

    // 1. Clean [Content_Types].xml
    if (zip.files["[Content_Types].xml"]) {
      let ct = await zip.files["[Content_Types].xml"].async("string");
      ct = ct.replace(/ContentType="image\/jpg"/g, 'ContentType="image/jpeg"');
      ct = ct.replace(/<Override\s+PartName="\/([^"]+)"[^>]*\/>/g, (match, partPath) =>
        zip.files[partPath] ? match : ""
      );
      zip.file("[Content_Types].xml", ct);
    }

    // 2 & 3. Clean every slide XML
    const slidePaths = Object.keys(zip.files).filter(
      (name) => name.startsWith("ppt/slides/slide") && name.endsWith(".xml")
    );
    for (const slidePath of slidePaths) {
      let xml = await zip.files[slidePath].async("string");

      // Re-index every <p:cNvPr id="..."> uniquely (1, 2, 3, ...) within the slide
      let nextId = 1;
      xml = xml.replace(/(<p:cNvPr\b[^>]*\bid=")(\d+)(")/g, (_m, pre, _oldId, post) => `${pre}${nextId++}${post}`);

      // Simplify <a:hlinkClick ...><a:extLst>...ahyp...</a:extLst></a:hlinkClick> -> clean <a:hlinkClick r:id="..."/>
      xml = xml.replace(
        /<a:hlinkClick\b([^>]*)>[\s\S]*?<\/a:hlinkClick>/g,
        (_m, attrs) => {
          const ridMatch = attrs.match(/r:id="([^"]+)"/);
          return ridMatch ? `<a:hlinkClick r:id="${ridMatch[1]}"/>` : "";
        }
      );
      xml = xml.replace(
        /<a:hlinkClick\b([^>]*)\/>/g,
        (_m, attrs) => {
          const ridMatch = attrs.match(/r:id="([^"]+)"/);
          return ridMatch ? `<a:hlinkClick r:id="${ridMatch[1]}"/>` : "";
        }
      );

      zip.file(slidePath, xml);
    }

    const cleaned = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    return Buffer.from(cleaned);
  } catch (err) {
    console.warn("[exportLessonPptx] PPTX OpenXML sanitizer skipped:", err?.message || err);
    return rawBuf;
  }
}

// =============================================================================
// STORAGE HELPERS & CLOUD FUNCTIONS
// =============================================================================

async function savePrivateExportAndSign(ownerUid, fileName, buffer, contentType, { inline = false } = {}) {
  const bucket = getStorage().bucket();
  const storagePath = `exports/${ownerUid}/${fileName}`;
  const file = bucket.file(storagePath);
  await file.save(buffer, {
    resumable: false,
    metadata: { contentType, cacheControl: "private, max-age=3600" }
  });
  const [downloadUrl] = await file.getSignedUrl({
    action: "read",
    expires: Date.now() + 60 * 60 * 1000,
    ...(inline ? {} : { responseDisposition: `attachment; filename="${fileName}"` })
  });
  return { storagePath, downloadUrl };
}

export const exportLessonPdf = regionalFunctions.https.onCall(async (data, context) => {
  const lessonId = String(data?.lessonId || "").trim();
  const printerFriendly = Boolean(data?.printerFriendly);
  const { payload } = await loadAuthorizedLesson(lessonId, context);
  const pdfBuf = await buildMagazinePdfBytes(lessonId, payload, {
    fetchImages: !printerFriendly,
    printerFriendly
  });
  const saved = await savePrivateExportAndSign(
    context.auth.uid,
    `${lessonId}_${printerFriendly ? "eco_print_worksheet" : "magazine_worksheet"}.pdf`,
    pdfBuf,
    "application/pdf"
  );
  return { success: true, printerFriendly, ...saved };
});

export const exportLessonPptx = regionalFunctions.https.onCall(async (data, context) => {
  const lessonId = String(data?.lessonId || "").trim();
  const { payload } = await loadAuthorizedLesson(lessonId, context);
  const buffer = await buildMagazinePptxBuffer(lessonId, payload, { fetchImages: true });
  const saved = await savePrivateExportAndSign(
    context.auth.uid,
    `${lessonId}_magazine_deck.pptx`,
    buffer,
    "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  );
  return { success: true, ...saved };
});

// =============================================================================
// 3. STYLIZED DARK-TWILIGHT NATIVE GOOGLE SLIDES PRESENTATION (BLANK CANVAS)
// =============================================================================

function hexToSlidesRgb(hex) {
  const clean = String(hex || "0B1228").replace("#", "");
  return {
    red: parseInt(clean.slice(0, 2), 16) / 255,
    green: parseInt(clean.slice(2, 4), 16) / 255,
    blue: parseInt(clean.slice(4, 6), 16) / 255
  };
}

function slideRectReq(objectId, pageId, { x, y, w, h, fillHex, borderHex = null, borderPt = 1, shapeType = "RECTANGLE" }) {
  const reqs = [
    {
      createShape: {
        objectId,
        shapeType,
        elementProperties: {
          pageObjectId: pageId,
          size: { width: { magnitude: w, unit: "PT" }, height: { magnitude: h, unit: "PT" } },
          transform: { scaleX: 1, scaleY: 1, translateX: x, translateY: y, unit: "PT" }
        }
      }
    },
    {
      updateShapeProperties: {
        objectId,
        shapeProperties: {
          shapeBackgroundFill: fillHex
            ? { solidFill: { color: { rgbColor: hexToSlidesRgb(fillHex) } } }
            : { propertyState: "NOT_RENDERED" },
          outline: borderHex
            ? {
                outlineFill: { solidFill: { color: { rgbColor: hexToSlidesRgb(borderHex) } } },
                weight: { magnitude: borderPt, unit: "PT" }
              }
            : { propertyState: "NOT_RENDERED" }
        },
        fields: "shapeBackgroundFill,outline"
      }
    }
  ];
  return reqs;
}

function slideTextReq(objectId, pageId, text, { x, y, w, h, size = 14, colorHex = "F8FAFC", bold = false, italic = false, align = "START", linkUrl = null }) {
  const safeText = String(text || " ");
  const style = {
    fontFamily: "Inter",
    fontSize: { magnitude: size, unit: "PT" },
    bold,
    italic,
    foregroundColor: { opaqueColor: { rgbColor: hexToSlidesRgb(colorHex) } },
    ...(linkUrl ? { link: { url: linkUrl } } : {})
  };
  const fields = linkUrl
    ? "fontFamily,fontSize,bold,italic,foregroundColor,link"
    : "fontFamily,fontSize,bold,italic,foregroundColor";

  return [
    {
      createShape: {
        objectId,
        shapeType: "TEXT_BOX",
        elementProperties: {
          pageObjectId: pageId,
          size: { width: { magnitude: w, unit: "PT" }, height: { magnitude: h, unit: "PT" } },
          transform: { scaleX: 1, scaleY: 1, translateX: x, translateY: y, unit: "PT" }
        }
      }
    },
    { insertText: { objectId, text: safeText } },
    { updateTextStyle: { objectId, textRange: { type: "ALL" }, style, fields } },
    { updateParagraphStyle: { objectId, textRange: { type: "ALL" }, style: { alignment: align }, fields: "alignment" } }
  ];
}

export const exportLessonGoogleSlides = regionalFunctions.https.onCall(async (data, context) => {
  const lessonId = String(data?.lessonId || "").trim();
  const accessToken = String(data?.accessToken || "").trim();
  if (!accessToken) {
    throw new functions.https.HttpsError("invalid-argument", "Google OAuth accessToken is required.");
  }
  const { payload } = await loadAuthorizedLesson(lessonId, context);
  const uid = context.auth.uid;
  const sessionUrl = buildSessionActivityUrl(lessonId, null, { ctToken: payload.classroomCtToken || null });
  const referralUrl = buildReferralLevelTestUrl(payload.ownerUid || null);
  const cefrLvl = String(payload.CEFR_LEVEL || "B1").toUpperCase();
  const cefrCol = cefrBadgeColors(cefrLvl);
  const vocabList = Array.isArray(payload.vocabulary) ? payload.vocabulary.slice(0, 16) : [];
  const heroUrl = resolveHeroImageUrl(payload);

  // Convert hero, eye, QR, and all vocab images (including WebP!) to PNG/JPG and upload temporarily with 1h signed URLs
  // so Google Slides API `createImage` renders 100% of artwork cleanly.
  const stamp = Date.now();
  const uploadAssetForSlides = async (name, imgObj) => {
    if (!imgObj || !imgObj.buf) return null;
    try {
      const ext = imgObj.kind === "png" ? "png" : "jpg";
      const mime = imgObj.kind === "png" ? "image/png" : "image/jpeg";
      const saved = await savePrivateExportAndSign(uid, `slides_assets/${lessonId}_${stamp}_${name}.${ext}`, imgObj.buf, mime, { inline: true });
      return saved.downloadUrl;
    } catch (_) {
      return null;
    }
  };

  const [heroObj, eyeObj, qrObj, cefrQrObj, ...vocabRaw] = await Promise.all([
    fetchNormalizedImage(heroUrl, { width: 1280, height: 720, fit: "cover", format: "jpeg", quality: 84, scrimMode: "pptx_cover" }),
    loadBrandEyePng(128),
    generateStyledQrPng(sessionUrl, { size: 220 }),
    generateStyledQrPng(referralUrl, { size: 220 }),
    ...vocabList.map(async (v, idx) => [
      idx,
      v.word,
      await fetchNormalizedImage(v.imageUrl || v.IMAGEURL || v.image_url, {
        width: 260,
        height: 260,
        fit: "cover",
        format: "png",
        roundedRadius: 22
      })
    ])
  ]);

  const [heroSignedUrl, eyeSignedUrl, qrSignedUrl, cefrQrSignedUrl, ...vocabSignedPairs] = await Promise.all([
    uploadAssetForSlides("hero", heroObj),
    uploadAssetForSlides("eye", eyeObj),
    uploadAssetForSlides("qr", qrObj),
    uploadAssetForSlides("cefrqr", cefrQrObj),
    ...vocabRaw.map(async ([idx, word, imgObj]) => [word, await uploadAssetForSlides(`v${idx}`, imgObj)])
  ]);
  const vocabUrlMap = new Map(vocabSignedPairs.filter((p) => p[1]));

  const { google } = await import("googleapis");
  const authClient = new google.auth.OAuth2();
  authClient.setCredentials({ access_token: accessToken });
  const slidesApi = google.slides({ version: "v1", auth: authClient });

  const created = await slidesApi.presentations.create({
    requestBody: { title: `${cefrLvl} — ${payload.TITLE || "AI Learning"} (Magazine Studio)` }
  });
  const presentationId = created.data.presentationId;
  const defaultSlideId = created.data.slides?.[0]?.objectId;

  const vocabChunks = [];
  for (let i = 0; i < vocabList.length; i += 4) vocabChunks.push(vocabList.slice(i, i + 4));
  if (!vocabChunks.length) vocabChunks.push([]);

  // Google Slides default 16:9 canvas is 720pt x 405pt
  const SLIDE_W = 720;
  const SLIDE_H = 405;
  let seq = 0;
  const oid = (prefix) => `${prefix}_${++seq}`;

  const slideDefs = [
    { id: "sl_cover" },
    { id: "sl_reading" },
    ...vocabChunks.map((_, idx) => ({ id: `sl_vocab_${idx}` })),
    { id: "sl_practice" },
    { id: "sl_puzzles" },
    { id: "sl_speak" }
  ];

  const reqs = [];
  for (const s of slideDefs) {
    reqs.push({ createSlide: { objectId: s.id, slideLayoutReference: { predefinedLayout: "BLANK" } } });
    reqs.push({
      updatePageProperties: {
        objectId: s.id,
        pageProperties: { pageBackgroundFill: { solidFill: { color: { rgbColor: hexToSlidesRgb("091024") } } } },
        fields: "pageBackgroundFill"
      }
    });
  }
  if (defaultSlideId) {
    reqs.push({ deleteObject: { objectId: defaultSlideId } });
  }

  const addRibbonAndHeader = (pageId, title, subtitle, stageIdx = 0) => {
    reqs.push(...slideRectReq(oid("hdr"), pageId, { x: 0, y: 0, w: SLIDE_W, h: 62, fillHex: "0D1732" }));
    AI_PALETTE_HEX.forEach((hex, idx) => {
      reqs.push(...slideRectReq(oid("rib"), pageId, { x: idx * 180, y: 0, w: 180, h: 5, fillHex: hex }));
    });
    let tx = 28;
    if (eyeSignedUrl) {
      reqs.push({
        createImage: {
          objectId: oid("eye"),
          url: eyeSignedUrl,
          elementProperties: {
            pageObjectId: pageId,
            size: { width: { magnitude: 34, unit: "PT" }, height: { magnitude: 34, unit: "PT" } },
            transform: { scaleX: 1, scaleY: 1, translateX: 24, translateY: 15, unit: "PT" }
          }
        }
      });
      tx = 66;
    }
    reqs.push(...slideTextReq(oid("ttl"), pageId, title, { x: tx, y: 12, w: 480, h: 26, size: 17, bold: true, colorHex: "F8FAFC" }));
    if (subtitle) {
      reqs.push(...slideTextReq(oid("sub"), pageId, subtitle, { x: tx, y: 37, w: 480, h: 18, size: 9.5, colorHex: AI_PALETTE_HEX[stageIdx % 4] }));
    }
    reqs.push(...slideRectReq(oid("cta"), pageId, { x: 562, y: 18, w: 132, h: 25, fillHex: "2DD4BF", shapeType: "ROUND_RECTANGLE" }));
    reqs.push(...slideTextReq(oid("ctat"), pageId, "Open Live Lesson →", {
      x: 562, y: 21, w: 132, h: 20, size: 9, bold: true, colorHex: "06101F", align: "CENTER", linkUrl: sessionUrl
    }));
  };

  // --- SLIDE 1: FULL-BLEED COVER ---
  if (heroSignedUrl) {
    reqs.push({
      createImage: {
        objectId: oid("hero"),
        url: heroSignedUrl,
        elementProperties: {
          pageObjectId: "sl_cover",
          size: { width: { magnitude: SLIDE_W, unit: "PT" }, height: { magnitude: SLIDE_H, unit: "PT" } },
          transform: { scaleX: 1, scaleY: 1, translateX: 0, translateY: 0, unit: "PT" }
        }
      }
    });
  }
  AI_PALETTE_HEX.forEach((hex, idx) => {
    reqs.push(...slideRectReq(oid("crib"), "sl_cover", { x: idx * 180, y: 0, w: 180, h: 6, fillHex: hex }));
  });
  if (eyeSignedUrl) {
    reqs.push({
      createImage: {
        objectId: oid("ceye"),
        url: eyeSignedUrl,
        elementProperties: {
          pageObjectId: "sl_cover",
          size: { width: { magnitude: 44, unit: "PT" }, height: { magnitude: 44, unit: "PT" } },
          transform: { scaleX: 1, scaleY: 1, translateX: 34, translateY: 28, unit: "PT" }
        }
      }
    });
  }
  reqs.push(...slideTextReq(oid("cbr"), "sl_cover", "AI LEARNING  ·  MAGAZINE STUDIO EDITION", {
    x: eyeSignedUrl ? 88 : 34, y: 36, w: 360, h: 22, size: 10, bold: true, colorHex: "7DD3FC"
  }));
  reqs.push(...slideRectReq(oid("ccefr"), "sl_cover", { x: 34, y: 92, w: 78, h: 23, fillHex: cefrCol.hex, shapeType: "ROUND_RECTANGLE" }));
  reqs.push(...slideTextReq(oid("ccefrt"), "sl_cover", `CEFR ${cefrLvl}`, {
    x: 34, y: 94, w: 78, h: 20, size: 9.5, bold: true, colorHex: "06101F", align: "CENTER"
  }));
  reqs.push(...slideTextReq(oid("cttl"), "sl_cover", payload.TITLE || "AI Learning Studio Lesson", {
    x: 34, y: 126, w: 470, h: 86, size: 28, bold: true, colorHex: "FFFFFF"
  }));
  reqs.push(...slideRectReq(oid("clp"), "sl_cover", {
    x: 34, y: 228, w: 455, h: 52, fillHex: "0E1935", borderHex: "FACC15", borderPt: 1.2, shapeType: "ROUND_RECTANGLE"
  }));
  reqs.push(...slideTextReq(oid("clpt"), "sl_cover", `Learning Point (LP): ${payload.learningPointName || ""}`, {
    x: 46, y: 240, w: 430, h: 30, size: 13, bold: true, colorHex: "FEF08A"
  }));
  reqs.push(...slideRectReq(oid("cbtn"), "sl_cover", { x: 34, y: 306, w: 196, h: 34, fillHex: "2DD4BF", shapeType: "ROUND_RECTANGLE" }));
  reqs.push(...slideTextReq(oid("cbtnt"), "sl_cover", "Launch Live Lesson →", {
    x: 34, y: 312, w: 196, h: 24, size: 11, bold: true, colorHex: "06101F", align: "CENTER", linkUrl: sessionUrl
  }));
  if (qrSignedUrl) {
    reqs.push(...slideRectReq(oid("cqrbg"), "sl_cover", { x: 548, y: 224, w: 136, h: 150, fillHex: "FFFFFF", borderHex: "2DD4BF", borderPt: 1.5, shapeType: "ROUND_RECTANGLE" }));
    reqs.push({
      createImage: {
        objectId: oid("cqr"),
        url: qrSignedUrl,
        elementProperties: {
          pageObjectId: "sl_cover",
          size: { width: { magnitude: 108, unit: "PT" }, height: { magnitude: 108, unit: "PT" } },
          transform: { scaleX: 1, scaleY: 1, translateX: 562, translateY: 234, unit: "PT" }
        }
      }
    });
    reqs.push(...slideTextReq(oid("cqrt"), "sl_cover", "SCAN TO PLAY LIVE", {
      x: 548, y: 348, w: 136, h: 20, size: 8.5, bold: true, colorHex: "091024", align: "CENTER"
    }));
  }

  // --- SLIDE 2: READING SPREAD ---
  addRibbonAndHeader("sl_reading", "Feature Reading Spread", payload.sourceTitle || payload.THEME || "", 0);
  const paras = (Array.isArray(payload.Main_Text) ? payload.Main_Text : [payload.Main_Text || ""]).filter(Boolean);
  reqs.push(...slideRectReq(oid("rdbox"), "sl_reading", { x: 28, y: 76, w: 455, h: 304, fillHex: "111C38", borderHex: "38BDF8", borderPt: 1, shapeType: "ROUND_RECTANGLE" }));
  reqs.push(...slideTextReq(oid("rdtxt"), "sl_reading", paras.join("\n\n").slice(0, 1500), {
    x: 42, y: 88, w: 428, h: 280, size: 10.5, colorHex: "F1F5F9"
  }));
  reqs.push(...slideRectReq(oid("rdside"), "sl_reading", { x: 498, y: 76, w: 196, h: 304, fillHex: "0F1B38", borderHex: "2DD4BF", borderPt: 1, shapeType: "ROUND_RECTANGLE" }));
  reqs.push(...slideTextReq(oid("rdsh"), "sl_reading", "KEY VOCABULARY", { x: 512, y: 88, w: 170, h: 20, size: 9.5, bold: true, colorHex: "2DD4BF" }));
  reqs.push(...slideTextReq(oid("rdsl"), "sl_reading", vocabList.slice(0, 10).map((v) => `• ${v.word}`).join("\n"), {
    x: 512, y: 112, w: 170, h: 256, size: 10.5, colorHex: "E0F2FE"
  }));

  // --- SLIDES 3+: 2x2 ILLUSTRATED VOCABULARY CARDS (EVERY WORD'S ART!) ---
  vocabChunks.forEach((chunk, chunkIdx) => {
    const pageId = `sl_vocab_${chunkIdx}`;
    addRibbonAndHeader(pageId, `Illustrated Vocabulary (${chunkIdx + 1}/${vocabChunks.length})`, "High-res artwork & clear definitions", 1);
    chunk.forEach((v, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 28 + col * 338;
      const y = 76 + row * 156;
      const accent = AI_PALETTE_HEX[(chunkIdx * 4 + idx) % 4];
      reqs.push(...slideRectReq(oid("vc"), pageId, { x, y, w: 326, h: 144, fillHex: "111C38", borderHex: accent, borderPt: 1, shapeType: "ROUND_RECTANGLE" }));
      const imgUrl = vocabUrlMap.get(v.word);
      const tx = imgUrl ? x + 128 : x + 16;
      const tw = imgUrl ? 186 : 294;
      if (imgUrl) {
        reqs.push({
          createImage: {
            objectId: oid("vi"),
            url: imgUrl,
            elementProperties: {
              pageObjectId: pageId,
              size: { width: { magnitude: 106, unit: "PT" }, height: { magnitude: 106, unit: "PT" } },
              transform: { scaleX: 1, scaleY: 1, translateX: x + 14, translateY: y + 19, unit: "PT" }
            }
          }
        });
      }
      reqs.push(...slideTextReq(oid("vw"), pageId, String(v.word || ""), { x: tx, y: y + 12, w: tw, h: 24, size: 14, bold: true, colorHex: "FFFFFF" }));
      reqs.push(...slideTextReq(oid("vp"), pageId, `${v.pos || "word"}${v.originLanguage ? ` · ${v.originLanguage}` : ""}`, {
        x: tx, y: y + 36, w: tw, h: 16, size: 8.5, bold: true, colorHex: accent
      }));
      reqs.push(...slideTextReq(oid("vd"), pageId, String(v.definition || "").slice(0, 130), {
        x: tx, y: y + 54, w: tw, h: 78, size: 9.5, colorHex: "E2E8F0"
      }));
    });
  });

  // --- PRACTICE SLIDE ---
  addRibbonAndHeader("sl_practice", "Comprehension & Gap-Fill Practice", "Stage 3 Interactive Check", 2);
  reqs.push(...slideRectReq(oid("pc1"), "sl_practice", { x: 28, y: 76, w: 324, h: 304, fillHex: "111C38", borderHex: "38BDF8", borderPt: 1, shapeType: "ROUND_RECTANGLE" }));
  reqs.push(...slideTextReq(oid("pc1h"), "sl_practice", "COMPREHENSION", { x: 42, y: 88, w: 296, h: 20, size: 10, bold: true, colorHex: "38BDF8" }));
  reqs.push(...slideTextReq(
    oid("pc1b"),
    "sl_practice",
    (payload.comprehensionItems || []).slice(0, 4).map((q, i) => `${i + 1}. ${q.question}`).join("\n\n") || "Check comprehension.",
    { x: 42, y: 112, w: 296, h: 256, size: 10, colorHex: "F1F5F9" }
  ));
  reqs.push(...slideRectReq(oid("pc2"), "sl_practice", { x: 368, y: 76, w: 326, h: 304, fillHex: "111C38", borderHex: "FB923C", borderPt: 1, shapeType: "ROUND_RECTANGLE" }));
  reqs.push(...slideTextReq(oid("pc2h"), "sl_practice", "GAP-FILL", { x: 382, y: 88, w: 298, h: 20, size: 10, bold: true, colorHex: "FB923C" }));
  reqs.push(...slideTextReq(
    oid("pc2b"),
    "sl_practice",
    (payload.bridgeSteps || []).slice(0, 4).map((b, i) => `${i + 1}. ${b.before || ""} ____ ${b.after || ""}`).join("\n\n") || "Complete the blanks.",
    { x: 382, y: 112, w: 298, h: 256, size: 10, colorHex: "FEF08A" }
  ));

  // --- PUZZLES SLIDE ---
  addRibbonAndHeader("sl_puzzles", "Wordsearch & Crossword Studio", "Play live puzzles in Stage 3B", 2);
  const ws = buildExportWordsearchGrid(vocabList);
  const cw = buildExportCrosswordData(vocabList);
  reqs.push(...slideRectReq(oid("pz1"), "sl_puzzles", { x: 28, y: 76, w: 324, h: 304, fillHex: "111C38", borderHex: "2DD4BF", borderPt: 1, shapeType: "ROUND_RECTANGLE" }));
  reqs.push(...slideTextReq(oid("pz1h"), "sl_puzzles", "CONSTELLATION WORDSEARCH", { x: 42, y: 86, w: 296, h: 20, size: 9.5, bold: true, colorHex: "2DD4BF" }));
  reqs.push(...slideTextReq(oid("pz1g"), "sl_puzzles", ws.grid.map((r) => r.join("  ")).join("\n"), {
    x: 42, y: 110, w: 296, h: 215, size: 10, bold: true, colorHex: "BAE6FD", align: "CENTER"
  }));
  reqs.push(...slideTextReq(oid("pz1w"), "sl_puzzles", `Words: ${ws.wordBank.join(" · ")}`, {
    x: 42, y: 332, w: 296, h: 40, size: 8.5, bold: true, colorHex: "2DD4BF"
  }));

  reqs.push(...slideRectReq(oid("pz2"), "sl_puzzles", { x: 368, y: 76, w: 326, h: 304, fillHex: "111C38", borderHex: "FACC15", borderPt: 1, shapeType: "ROUND_RECTANGLE" }));
  reqs.push(...slideTextReq(oid("pz2h"), "sl_puzzles", "CROSSWORD CLUES", { x: 382, y: 86, w: 298, h: 20, size: 9.5, bold: true, colorHex: "FACC15" }));
  const cwSummary = [
    ...(cw.across || []).slice(0, 4).map((c) => `Across ${c.number}: ${c.clue} (${c.length})`),
    ...(cw.down || []).slice(0, 4).map((c) => `Down ${c.number}: ${c.clue} (${c.length})`)
  ].join("\n\n");
  reqs.push(...slideTextReq(oid("pz2b"), "sl_puzzles", cwSummary || "Play Crossword live.", {
    x: 382, y: 112, w: 298, h: 256, size: 9.5, colorHex: "FEF9C3"
  }));

  // --- SPEAK & CREATE SLIDE ---
  addRibbonAndHeader("sl_speak", "Speak & Create Stage", "Group prompts + instant classroom QR launch", 3);
  reqs.push(...slideRectReq(oid("sp1"), "sl_speak", { x: 28, y: 76, w: 455, h: 304, fillHex: "111C38", borderHex: "FACC15", borderPt: 1, shapeType: "ROUND_RECTANGLE" }));
  reqs.push(...slideTextReq(
    oid("sp1b"),
    "sl_speak",
    (payload.discussionQuestions || []).slice(0, 5).map((q, i) => `${i + 1}. ${q}`).join("\n\n") || "Discuss with your class.",
    { x: 42, y: 92, w: 428, h: 274, size: 12, colorHex: "FEF08A" }
  ));
  // Dual QR cards on Google Slides closing slide: Live Lesson + Free CEFR Test
  reqs.push(...slideRectReq(oid("sp2"), "sl_speak", { x: 498, y: 76, w: 196, h: 146, fillHex: "FFFFFF", borderHex: "2DD4BF", borderPt: 1.5, shapeType: "ROUND_RECTANGLE" }));
  if (qrSignedUrl) {
    reqs.push({
      createImage: {
        objectId: oid("spqr"),
        url: qrSignedUrl,
        elementProperties: {
          pageObjectId: "sl_speak",
          size: { width: { magnitude: 94, unit: "PT" }, height: { magnitude: 94, unit: "PT" } },
          transform: { scaleX: 1, scaleY: 1, translateX: 508, translateY: 88, unit: "PT" }
        }
      }
    });
  }
  reqs.push(...slideTextReq(oid("sp2t"), "sl_speak", "SCAN TO PLAY\nLIVE LESSON", {
    x: 606, y: 92, w: 84, h: 52, size: 8.8, bold: true, colorHex: "091024"
  }));
  reqs.push(...slideRectReq(oid("sp2b"), "sl_speak", { x: 510, y: 188, w: 172, h: 24, fillHex: "091024", shapeType: "ROUND_RECTANGLE" }));
  reqs.push(...slideTextReq(oid("sp2bt"), "sl_speak", "Open Speaking Wheel →", {
    x: 510, y: 192, w: 172, h: 18, size: 8.2, bold: true, colorHex: "2DD4BF", align: "CENTER",
    linkUrl: buildSessionActivityUrl(lessonId, "m_wheel", { ctToken: payload.classroomCtToken || null })
  }));

  reqs.push(...slideRectReq(oid("sp3"), "sl_speak", { x: 498, y: 234, w: 196, h: 146, fillHex: "FFFFFF", borderHex: "FACC15", borderPt: 1.5, shapeType: "ROUND_RECTANGLE" }));
  if (cefrQrSignedUrl) {
    reqs.push({
      createImage: {
        objectId: oid("spcefrqr"),
        url: cefrQrSignedUrl,
        elementProperties: {
          pageObjectId: "sl_speak",
          size: { width: { magnitude: 94, unit: "PT" }, height: { magnitude: 94, unit: "PT" } },
          transform: { scaleX: 1, scaleY: 1, translateX: 508, translateY: 246, unit: "PT" }
        }
      }
    });
  }
  reqs.push(...slideTextReq(oid("sp3t"), "sl_speak", "FREE 2-MIN\nCEFR TEST\n(A0 - C2)", {
    x: 606, y: 250, w: 84, h: 66, size: 8.8, bold: true, colorHex: "091024"
  }));
  reqs.push(...slideTextReq(oid("sp3u"), "sl_speak", "Start Free CEFR Check →", {
    x: 506, y: 348, w: 180, h: 20, size: 8.2, bold: true, colorHex: "0F766E", align: "CENTER", linkUrl: referralUrl
  }));

  await slidesApi.presentations.batchUpdate({ presentationId, requestBody: { requests: reqs } });

  return {
    success: true,
    presentationId,
    presentationUrl: `https://docs.google.com/presentation/d/${presentationId}/edit`
  };
});
