// functions/lessonStudio/exportLessonFunctions.js
// Magazine-Grade Commercial Exports ($0.00 AI cost!):
// - Printable Editorial PDF worksheet pack (pdf-lib) with embedded artwork, Wordsearch, Crossword, Gap-Fill, Comprehension & clickable session links
// - Widescreen PowerPoint Deck (.pptx via pptxgenjs) with vocabulary art, puzzles & clickable session links
// - Live Google Slides Presentation via Google Slides REST API

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";
import PptxGenJS from "pptxgenjs";
import { google } from "googleapis";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();
const HOSTING_ORIGIN = "https://enduring-victor-460703-a2.web.app";

export function buildSessionActivityUrl(lessonId, tabId = null) {
  const cleanId = encodeURIComponent(String(lessonId || "lesson").trim());
  const base = `${HOSTING_ORIGIN}/session/${cleanId}`;
  return tabId ? `${base}?tab=${encodeURIComponent(String(tabId).trim())}` : base;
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
  return { lesson: d, payload };
}

export function toWinAnsiSafe(text) {
  return String(text || "")
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00B7/g, " - ")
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

  // Place longest horizontally across center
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

  // Crop bounding box cleanly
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

  // Assign standard clue numbers sorted top-to-bottom, left-to-right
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

async function fetchImageForExport(imageUrl) {
  if (!imageUrl || typeof imageUrl !== "string" || !imageUrl.startsWith("https://")) return null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(imageUrl, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 16) return null;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (!isPng && !isJpg) return null;
    return { buf, kind: isPng ? "png" : "jpg" };
  } catch (_) {
    return null;
  }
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

/**
 * Pure builder exported for both Cloud Function and unit tests.
 */
export async function buildMagazinePdfBytes(lessonId, payload = {}, { fetchImages = true } = {}) {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const sessionUrl = buildSessionActivityUrl(lessonId);
  const vocabList = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
  const vocabImages = new Map();
  if (fetchImages) {
    const fetched = await Promise.all(
      vocabList.slice(0, 8).map(async (v) => [v.word, await fetchImageForExport(v.imageUrl || v.IMAGEURL)])
    );
    for (const [w, imgData] of fetched) {
      if (imgData) {
        try {
          const embedded = imgData.kind === "png" ? await pdfDoc.embedPng(imgData.buf) : await pdfDoc.embedJpg(imgData.buf);
          vocabImages.set(w, embedded);
        } catch (_) {}
      }
    }
  }

  const W = 595.28;
  const H = 841.89;
  let page = pdfDoc.addPage([W, H]);
  let y = H - 40;

  // Magazine Masthead Header
  page.drawRectangle({ x: 0, y: H - 106, width: W, height: 106, color: rgb(0.045, 0.075, 0.16) });
  // 4-colour AI Learning accent bar
  const barCols = [
    rgb(0.22, 0.74, 0.97),
    rgb(0.18, 0.83, 0.75),
    rgb(0.98, 0.57, 0.24),
    rgb(0.98, 0.80, 0.08)
  ];
  barCols.forEach((c, idx) => {
    page.drawRectangle({ x: idx * (W / 4), y: H - 110, width: W / 4, height: 4, color: c });
  });

  page.drawText("AI LEARNING  |  MAGAZINE WORKSHEET EDITION", {
    x: 40,
    y: H - 30,
    size: 8.5,
    font: bold,
    color: rgb(0.49, 0.83, 0.99)
  });
  page.drawText(toWinAnsiSafe(payload.TITLE || "ESL Studio Lesson").slice(0, 58), {
    x: 40,
    y: H - 56,
    size: 19,
    font: bold,
    color: rgb(0.98, 0.99, 1)
  });
  page.drawText(
    toWinAnsiSafe(`CEFR ${payload.CEFR_LEVEL || "B1"}  -  Theme: ${payload.THEME || "English"}  -  LP: ${payload.learningPointName || ""}`).slice(0, 96),
    { x: 40, y: H - 76, size: 9.5, font, color: rgb(0.80, 0.86, 0.94) }
  );

  const launchLabel = `Interactive Lesson Link: ${sessionUrl}`;
  page.drawText(toWinAnsiSafe(launchLabel), {
    x: 40,
    y: H - 94,
    size: 8.5,
    font: bold,
    color: rgb(0.18, 0.83, 0.75)
  });
  addPdfLinkAnnotation(pdfDoc, page, [38, H - 99, 550, H - 84], sessionUrl);

  y = H - 134;

  const newPageWithHeader = (sectionBanner) => {
    page = pdfDoc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 44, width: W, height: 44, color: rgb(0.045, 0.075, 0.16) });
    page.drawText(toWinAnsiSafe(`AI LEARNING  |  ${sectionBanner}`), {
      x: 40,
      y: H - 27,
      size: 10,
      font: bold,
      color: rgb(0.95, 0.97, 1)
    });
    y = H - 68;
  };

  const ensureSpace = (needed = 42, banner = payload.TITLE || "Lesson") => {
    if (y - needed < 54) newPageWithHeader(banner);
  };

  const drawSectionBar = (title, accent = rgb(0.12, 0.45, 0.78)) => {
    ensureSpace(34);
    page.drawRectangle({ x: 40, y: y - 4, width: 4, height: 16, color: accent });
    page.drawText(toWinAnsiSafe(title), { x: 50, y, size: 12.5, font: bold, color: rgb(0.08, 0.15, 0.30) });
    y -= 22;
  };

  const drawBody = (txt, size = 10, maxChars = 86, x = 40) => {
    for (const line of wrapLines(txt, maxChars)) {
      ensureSpace(16);
      page.drawText(line, { x, y, size, font, color: rgb(0.14, 0.17, 0.22) });
      y -= size + 4.5;
    }
    y -= 3;
  };

  // Section 1: Main Passage + Source Citations
  drawSectionBar("1. Feature Reading Passage", rgb(0.22, 0.74, 0.97));
  const paras = Array.isArray(payload.Main_Text) ? payload.Main_Text : String(payload.Main_Text || "").split(/\n{2,}/);
  paras.filter(Boolean).forEach((p) => drawBody(p, 10.2, 86));
  if (payload.sourceTitle || (Array.isArray(payload.citations) && payload.citations.length)) {
    const citText = `Source: ${payload.sourceTitle || payload.citations?.[0]?.title || "Curated Editorial Material"}`;
    drawBody(citText, 8.5, 92);
  }

  // Section 2: Target Vocabulary Magazine Spread (with artwork thumbnails when available)
  drawSectionBar("2. Illustrated Target Vocabulary", rgb(0.18, 0.83, 0.75));
  for (const v of vocabList.slice(0, 15)) {
    ensureSpace(64);
    const img = vocabImages.get(v.word);
    const cardTop = y + 8;
    const textX = img ? 104 : 50;
    const wrapW = img ? 72 : 84;
    page.drawRectangle({
      x: 40,
      y: cardTop - 52,
      width: W - 80,
      height: 54,
      color: rgb(0.96, 0.97, 0.99),
      borderColor: rgb(0.84, 0.88, 0.94),
      borderWidth: 0.75
    });
    if (img) {
      page.drawImage(img, { x: 46, y: cardTop - 48, width: 48, height: 46 });
    }
    const header = `${v.word || ""} (${v.pos || "word"})${v.originLanguage ? `  [Origin: ${v.originLanguage}]` : ""}`;
    page.drawText(toWinAnsiSafe(header).slice(0, 68), {
      x: textX,
      y: cardTop - 13,
      size: 10.5,
      font: bold,
      color: rgb(0.06, 0.12, 0.25)
    });
    const defLines = wrapLines(v.definition || "", wrapW).slice(0, 2);
    defLines.forEach((ln, li) => {
      page.drawText(ln, {
        x: textX,
        y: cardTop - 27 - li * 11,
        size: 9,
        font,
        color: rgb(0.20, 0.24, 0.30)
      });
    });
    y = cardTop - 60;
  }

  // Section 3: Gap-Fill & Comprehension
  if (Array.isArray(payload.bridgeSteps) && payload.bridgeSteps.length) {
    drawSectionBar("3. Vocabulary & Grammar Gap-Fill", rgb(0.98, 0.57, 0.24));
    payload.bridgeSteps.slice(0, 6).forEach((b, i) => {
      const ch = Array.isArray(b.choices) && b.choices.length ? `   [${b.choices.join(" / ")}]` : "";
      drawBody(`${i + 1}. ${b.before || ""} _________ ${b.after || ""}${ch}`, 9.5, 86);
    });
  }

  if (Array.isArray(payload.comprehensionItems) && payload.comprehensionItems.length) {
    drawSectionBar("4. Reading Comprehension", rgb(0.22, 0.74, 0.97));
    payload.comprehensionItems.slice(0, 6).forEach((q, i) => {
      drawBody(`${i + 1}. ${q.question}`, 9.8, 86);
      (q.options || []).forEach((o, oi) => drawBody(`   ${String.fromCharCode(65 + oi)}) ${o}`, 9, 82));
    });
  }

  // Section 5: Wordsearch & Crossword Puzzles Page
  if (vocabList.length) {
    newPageWithHeader("Wordsearch & Crossword Studio Puzzles");
    const ws = buildExportWordsearchGrid(vocabList);
    drawSectionBar("5. Constellation Wordsearch", rgb(0.18, 0.83, 0.75));
    const cellSz = 16;
    ws.grid.forEach((row, r) => {
      ensureSpace(cellSz + 4);
      row.forEach((ch, c) => {
        const cx = 44 + c * cellSz;
        const cy = y - cellSz + 4;
        page.drawRectangle({ x: cx, y: cy, width: cellSz, height: cellSz, borderColor: rgb(0.75, 0.80, 0.88), borderWidth: 0.5 });
        page.drawText(ch, { x: cx + 4.5, y: cy + 4, size: 9.5, font: bold, color: rgb(0.08, 0.14, 0.28) });
      });
      y -= cellSz;
    });
    y -= 8;
    drawBody(`Find words (${ws.wordBank.length}): ${ws.wordBank.join(", ")}`, 9, 86);

    const cw = buildExportCrosswordData(vocabList);
    if (cw.rows > 0 && cw.cols > 0) {
      y -= 8;
      drawSectionBar("6. Illuminated Crossword", rgb(0.98, 0.80, 0.08));
      const cwCell = Math.min(18, Math.floor(240 / Math.max(cw.cols, cw.rows)));
      const cwStartY = y;
      cw.grid.forEach((row, r) => {
        row.forEach((cell, c) => {
          const cx = 44 + c * cwCell;
          const cy = cwStartY - (r + 1) * cwCell;
          if (cell.letter === "#") {
            page.drawRectangle({ x: cx, y: cy, width: cwCell, height: cwCell, color: rgb(0.10, 0.15, 0.25) });
          } else {
            page.drawRectangle({ x: cx, y: cy, width: cwCell, height: cwCell, color: rgb(1, 1, 1), borderColor: rgb(0.3, 0.35, 0.45), borderWidth: 0.7 });
            if (cell.number) {
              page.drawText(String(cell.number), { x: cx + 1.5, y: cy + cwCell - 6.5, size: 5.5, font: bold, color: rgb(0.2, 0.2, 0.3) });
            }
          }
        });
      });

      const clueX = 44 + cw.cols * cwCell + 18;
      let clueY = cwStartY - 8;
      const drawClueCol = (heading, arr) => {
        if (!arr.length) return;
        page.drawText(heading, { x: clueX, y: clueY, size: 9, font: bold, color: rgb(0.08, 0.15, 0.30) });
        clueY -= 12;
        arr.slice(0, 6).forEach((item) => {
          for (const ln of wrapLines(`${item.number}. ${item.clue} (${item.length})`, 46).slice(0, 2)) {
            if (clueY > 60) {
              page.drawText(ln, { x: clueX, y: clueY, size: 8, font, color: rgb(0.18, 0.22, 0.28) });
              clueY -= 10;
            }
          }
        });
        clueY -= 4;
      };
      drawClueCol("ACROSS", cw.across);
      drawClueCol("DOWN", cw.down);
      y = Math.min(cwStartY - cw.rows * cwCell - 14, clueY - 8);
    }
  }

  // Clickable Live Session Footer
  ensureSpace(44);
  drawSectionBar("7. Live Interactive Student Activities", rgb(0.22, 0.74, 0.97));
  const gameUrl = buildSessionActivityUrl(lessonId, "p_wordsearch");
  const speakUrl = buildSessionActivityUrl(lessonId, "m_wheel");
  drawBody(`Launch Full Interactive Lesson: ${sessionUrl}`, 9, 90);
  addPdfLinkAnnotation(pdfDoc, page, [38, y + 4, 540, y + 18], sessionUrl);
  drawBody(`Interactive Puzzles: ${gameUrl}   |   Speaking Wheel: ${speakUrl}`, 8.5, 92);

  return Buffer.from(await pdfDoc.save({ useObjectStreams: false }));
}

/**
 * Pure PPTX Magazine Deck Builder exported for Cloud Function and unit tests.
 */
export async function buildMagazinePptxBuffer(lessonId, payload = {}, { fetchImages = true } = {}) {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";

  const sessionUrl = buildSessionActivityUrl(lessonId);
  const vocabList = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
  const vocabImgs = new Map();
  if (fetchImages) {
    const fetched = await Promise.all(
      vocabList.slice(0, 8).map(async (v) => [v.word, await fetchImageForExport(v.imageUrl || v.IMAGEURL)])
    );
    for (const [w, imgData] of fetched) {
      if (imgData) {
        const mime = imgData.kind === "png" ? "image/png" : "image/jpeg";
        vocabImgs.set(w, `data:${mime};base64,${imgData.buf.toString("base64")}`);
      }
    }
  }

  const addMagazineFrame = (title, subtitle) => {
    const slide = pptx.addSlide();
    slide.background = { color: "0B1228" };
    // AI Learning 4-colour top stripe
    ["38BDF8", "2DD4BF", "FB923C", "FACC15"].forEach((hex, idx) => {
      slide.addShape(pptx.ShapeType.rect, { x: idx * 3.33, y: 0, w: 3.34, h: 0.08, fill: { color: hex } });
    });
    slide.addText(title, { x: 0.6, y: 0.28, w: 9.6, h: 0.6, fontSize: 23, bold: true, color: "F8FAFC" });
    if (subtitle) {
      slide.addText(subtitle, { x: 0.6, y: 0.88, w: 9.6, h: 0.35, fontSize: 12, color: "7DD3FC" });
    }
    slide.addText("Open Live Lesson →", {
      x: 10.4,
      y: 0.36,
      w: 2.3,
      h: 0.4,
      fontSize: 11,
      bold: true,
      color: "0F172A",
      fill: { color: "2DD4BF" },
      align: "center",
      valign: "middle",
      hyperlink: { url: sessionUrl }
    });
    return slide;
  };

  // Slide 1: Cover Spread
  const s1 = addMagazineFrame(
    payload.TITLE || "AI Learning Magazine Lesson",
    `CEFR ${payload.CEFR_LEVEL || "B1"}  ·  Theme: ${payload.THEME || "English"}`
  );
  s1.addText(`Learning Point (LP): ${payload.learningPointName || ""}`, {
    x: 0.6, y: 2.1, w: 12.1, h: 0.8, fontSize: 20, bold: true, color: "E0F2FE"
  });
  s1.addText(`Interactive Student Session: ${sessionUrl}`, {
    x: 0.6, y: 3.1, w: 12.1, h: 0.5, fontSize: 13, color: "2DD4BF", hyperlink: { url: sessionUrl }
  });

  // Slide 2: Reading Passage Spread
  const s2 = addMagazineFrame("Feature Reading Passage", payload.sourceTitle || payload.THEME || "");
  const paras = Array.isArray(payload.Main_Text) ? payload.Main_Text : [payload.Main_Text || ""];
  s2.addText(paras.join("\n\n").slice(0, 1700), {
    x: 0.6, y: 1.45, w: 8.6, h: 5.4, fontSize: 13.5, color: "E2E8F0", valign: "top"
  });
  s2.addShape(pptx.ShapeType.rect, { x: 9.5, y: 1.45, w: 3.2, h: 5.2, fill: { color: "111C38" }, line: { color: "38BDF8", pt: 1 } });
  s2.addText(
    `Key Vocabulary\n\n${vocabList.slice(0, 8).map((v) => `• ${v.word}`).join("\n")}`,
    { x: 9.7, y: 1.65, w: 2.8, h: 4.8, fontSize: 12, color: "BAE6FD", valign: "top" }
  );

  // Slide 3+: Illustrated Vocabulary Cards (4 per slide)
  for (let i = 0; i < vocabList.length; i += 4) {
    const chunk = vocabList.slice(i, i + 4);
    const sv = addMagazineFrame(
      `Illustrated Vocabulary (${Math.floor(i / 4) + 1}/${Math.max(1, Math.ceil(vocabList.length / 4))})`,
      "Click Flashcards to practise audio & morphology"
    );
    chunk.forEach((v, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 0.6 + col * 6.2;
      const y = 1.45 + row * 2.85;
      sv.addShape(pptx.ShapeType.rect, { x, y, w: 5.9, h: 2.55, fill: { color: "121C36" }, line: { color: "2DD4BF", pt: 0.75 } });
      const imgData = vocabImgs.get(v.word);
      const tx = imgData ? x + 2.1 : x + 0.25;
      const tw = imgData ? 3.6 : 5.4;
      if (imgData) {
        sv.addImage({ data: imgData, x: x + 0.2, y: y + 0.2, w: 1.75, h: 1.75 });
      }
      sv.addText(`${v.word} (${v.pos || "word"})`, { x: tx, y: y + 0.18, w: tw, h: 0.4, fontSize: 15, bold: true, color: "F8FAFC" });
      sv.addText(`${v.originLanguage ? `Origin: ${v.originLanguage} · ` : ""}${v.definition || ""}`.slice(0, 150), {
        x: tx, y: y + 0.62, w: tw, h: 1.7, fontSize: 11.5, color: "CBD5E1", valign: "top"
      });
    });
  }

  // Slide: Gap-Fill & Comprehension
  const sq = addMagazineFrame("Gap-Fill & Comprehension Check", "Interactive quizzes live in Session Stage 3");
  const compRows = (payload.comprehensionItems || []).slice(0, 4).map((q, i) => `${i + 1}. ${q.question}`).join("\n\n");
  const gapRows = (payload.bridgeSteps || []).slice(0, 4).map((b, i) => `${i + 1}. ${b.before || ""} ____ ${b.after || ""}`).join("\n\n");
  sq.addText(`Comprehension\n\n${compRows || "Check reading understanding"}`, { x: 0.6, y: 1.45, w: 5.8, h: 5.4, fontSize: 12.5, color: "E2E8F0", valign: "top" });
  sq.addText(`Gap-Fill\n\n${gapRows || "Fill in the missing words"}`, { x: 6.8, y: 1.45, w: 5.9, h: 5.4, fontSize: 12.5, color: "FEF08A", valign: "top" });

  // Slide: Puzzles Spread (Wordsearch + Crossword Clues)
  const sp = addMagazineFrame("Wordsearch & Crossword Studio", "Play live puzzles at Stage 3B");
  const ws = buildExportWordsearchGrid(vocabList);
  const cw = buildExportCrosswordData(vocabList);
  const wsText = ws.grid.map((r) => r.join(" ")).join("\n");
  sp.addText(`WORDSEARCH\n${wsText}`, { x: 0.6, y: 1.45, w: 5.8, h: 5.4, fontFace: "Courier New", fontSize: 12, color: "7DD3FC", valign: "top" });
  const cwClues = [
    "CROSSWORD CLUES",
    ...(cw.across || []).slice(0, 4).map((c) => `Across ${c.number}: ${c.clue} (${c.length})`),
    ...(cw.down || []).slice(0, 4).map((c) => `Down ${c.number}: ${c.clue} (${c.length})`)
  ].join("\n\n");
  sp.addText(cwClues, { x: 6.7, y: 1.45, w: 6.0, h: 5.4, fontSize: 12, color: "FDE68A", valign: "top" });

  // Slide: Speaking & Expansion
  const ss = addMagazineFrame("Speak & Create Stage", "Starter phrases + group prompts");
  ss.addText((payload.discussionQuestions || []).map((q, i) => `${i + 1}. ${q}`).join("\n\n") || "Discuss with your class.", {
    x: 0.6, y: 1.5, w: 12.1, h: 5.2, fontSize: 14, color: "FEF08A", valign: "top",
    hyperlink: { url: buildSessionActivityUrl(lessonId, "m_wheel") }
  });

  const buffer = await pptx.write({ outputType: "nodebuffer" });
  return Buffer.from(buffer);
}

async function savePrivateExportAndSign(ownerUid, fileName, buffer, contentType) {
  const bucket = getStorage().bucket();
  const path = `exports/${ownerUid}/${fileName}`;
  const file = bucket.file(path);
  await file.save(buffer, {
    resumable: false,
    metadata: { contentType, cacheControl: "private, max-age=3600" }
  });
  const [downloadUrl] = await file.getSignedUrl({
    action: "read",
    expires: Date.now() + 60 * 60 * 1000,
    responseDisposition: `attachment; filename="${fileName}"`
  });
  return { storagePath: path, downloadUrl };
}

export const exportLessonPdf = regionalFunctions.https.onCall(async (data, context) => {
  const lessonId = String(data?.lessonId || "").trim();
  const { lesson, payload } = await loadAuthorizedLesson(lessonId, context);
  const mergedPayload = { TITLE: lesson.TITLE, CEFR_LEVEL: lesson.CEFR_LEVEL, THEME: lesson.THEME, Main_Text: lesson.Main_Text, ...payload };
  const pdfBuf = await buildMagazinePdfBytes(lessonId, mergedPayload, { fetchImages: true });
  const saved = await savePrivateExportAndSign(
    context.auth.uid,
    `${lessonId}_magazine_worksheet.pdf`,
    pdfBuf,
    "application/pdf"
  );
  return { success: true, ...saved };
});

export const exportLessonPptx = regionalFunctions.https.onCall(async (data, context) => {
  const lessonId = String(data?.lessonId || "").trim();
  const { lesson, payload } = await loadAuthorizedLesson(lessonId, context);
  const mergedPayload = { TITLE: lesson.TITLE, CEFR_LEVEL: lesson.CEFR_LEVEL, THEME: lesson.THEME, Main_Text: lesson.Main_Text, ...payload };
  const buffer = await buildMagazinePptxBuffer(lessonId, mergedPayload, { fetchImages: true });
  const saved = await savePrivateExportAndSign(
    context.auth.uid,
    `${lessonId}_magazine_deck.pptx`,
    buffer,
    "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  );
  return { success: true, ...saved };
});

export const exportLessonGoogleSlides = regionalFunctions.https.onCall(async (data, context) => {
  const lessonId = String(data?.lessonId || "").trim();
  const accessToken = String(data?.accessToken || "").trim();
  if (!accessToken) {
    throw new functions.https.HttpsError("invalid-argument", "Google OAuth accessToken is required.");
  }
  const { lesson, payload } = await loadAuthorizedLesson(lessonId, context);

  const authClient = new google.auth.OAuth2();
  authClient.setCredentials({ access_token: accessToken });
  const slidesApi = google.slides({ version: "v1", auth: authClient });

  const created = await slidesApi.presentations.create({
    requestBody: { title: `${payload.CEFR_LEVEL || "ESL"} — ${payload.TITLE || lesson.TITLE} (Magazine Edition)` }
  });
  const presentationId = created.data.presentationId;
  const firstSlideId = created.data.slides?.[0]?.objectId;

  const vocabList = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
  const vocabChunks = [];
  for (let i = 0; i < vocabList.length; i += 4) vocabChunks.push(vocabList.slice(i, i + 4));
  if (!vocabChunks.length) vocabChunks.push([]);

  const requests = [
    { createSlide: { objectId: "slide_reading", slideLayoutReference: { predefinedLayout: "TITLE_AND_BODY" } } },
    ...vocabChunks.map((_, idx) => ({
      createSlide: { objectId: `slide_vocab_${idx}`, slideLayoutReference: { predefinedLayout: "TITLE_AND_BODY" } }
    })),
    { createSlide: { objectId: "slide_puzzles", slideLayoutReference: { predefinedLayout: "TITLE_AND_BODY" } } },
    { createSlide: { objectId: "slide_discussion", slideLayoutReference: { predefinedLayout: "TITLE_AND_BODY" } } }
  ];

  await slidesApi.presentations.batchUpdate({ presentationId, requestBody: { requests } });

  const updated = await slidesApi.presentations.get({ presentationId });
  const textRequests = [];
  const sessionUrl = buildSessionActivityUrl(lessonId);
  const ws = buildExportWordsearchGrid(vocabList);
  const cw = buildExportCrosswordData(vocabList);

  for (const sl of updated.data.slides || []) {
    const titleEl = sl.pageElements?.find((el) => el.shape?.placeholder?.type === "CENTERED_TITLE" || el.shape?.placeholder?.type === "TITLE");
    const bodyEl = sl.pageElements?.find((el) => el.shape?.placeholder?.type === "SUBTITLE" || el.shape?.placeholder?.type === "BODY");
    if (sl.objectId === firstSlideId) {
      if (titleEl) textRequests.push({ insertText: { objectId: titleEl.objectId, text: payload.TITLE || lesson.TITLE || "Lesson" } });
      if (bodyEl) textRequests.push({ insertText: { objectId: bodyEl.objectId, text: `CEFR ${payload.CEFR_LEVEL || "B1"} · ${payload.THEME || ""}\nLearning Point: ${payload.learningPointName || ""}\nInteractive Session: ${sessionUrl}` } });
    } else if (sl.objectId === "slide_reading") {
      const paras = Array.isArray(payload.Main_Text) ? payload.Main_Text : [lesson.Main_Text || ""];
      if (titleEl) textRequests.push({ insertText: { objectId: titleEl.objectId, text: "Reading Passage & Key Terms" } });
      if (bodyEl) textRequests.push({ insertText: { objectId: bodyEl.objectId, text: paras.join("\n\n").slice(0, 1500) } });
    } else if (sl.objectId && sl.objectId.startsWith("slide_vocab_")) {
      const chunkIdx = Number(sl.objectId.replace("slide_vocab_", "")) || 0;
      const chunk = vocabChunks[chunkIdx] || [];
      if (titleEl) textRequests.push({ insertText: { objectId: titleEl.objectId, text: `Target Vocabulary (${chunkIdx + 1}/${vocabChunks.length})` } });
      if (bodyEl) {
        textRequests.push({
          insertText: {
            objectId: bodyEl.objectId,
            text: chunk.map((v) => `• ${v.word} [${v.originLanguage || "EN"}] ${v.ipa || ""}: ${v.definition || ""}`).join("\n\n")
          }
        });
      }
      const imgV = chunk.find((v) => typeof (v.imageUrl || v.IMAGEURL) === "string" && (v.imageUrl || v.IMAGEURL).startsWith("https://"));
      if (imgV) {
        textRequests.push({
          createImage: {
            url: imgV.imageUrl || imgV.IMAGEURL,
            elementProperties: {
              pageObjectId: sl.objectId,
              size: { height: { magnitude: 160, unit: "PT" }, width: { magnitude: 160, unit: "PT" } },
              transform: { scaleX: 1, scaleY: 1, translateX: 520, translateY: 150, unit: "PT" }
            }
          }
        });
      }
    } else if (sl.objectId === "slide_puzzles") {
      if (titleEl) textRequests.push({ insertText: { objectId: titleEl.objectId, text: "Wordsearch & Crossword Studio" } });
      const wsText = ws.grid.map((r) => r.join(" ")).join("\n");
      const cwSummary = [...(cw.across || []).slice(0, 3), ...(cw.down || []).slice(0, 3)]
        .map((c) => `${c.number}. ${c.clue} (${c.length})`)
        .join("\n");
      if (bodyEl) textRequests.push({ insertText: { objectId: bodyEl.objectId, text: `${wsText}\n\nClues:\n${cwSummary}` } });
    } else if (sl.objectId === "slide_discussion") {
      if (titleEl) textRequests.push({ insertText: { objectId: titleEl.objectId, text: "Speak & Create Prompts" } });
      if (bodyEl) textRequests.push({ insertText: { objectId: bodyEl.objectId, text: `${(payload.discussionQuestions || []).map((q, i) => `${i + 1}. ${q}`).join("\n")}\n\nLaunch Wheel: ${buildSessionActivityUrl(lessonId, "m_wheel")}` } });
    }
  }

  if (textRequests.length) {
    await slidesApi.presentations.batchUpdate({ presentationId, requestBody: { requests: textRequests } });
  }

  return {
    success: true,
    presentationId,
    presentationUrl: `https://docs.google.com/presentation/d/${presentationId}/edit`
  };
});
