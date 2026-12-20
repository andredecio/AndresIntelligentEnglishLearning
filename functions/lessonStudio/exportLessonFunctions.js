// functions/lessonStudio/exportLessonFunctions.js
// Generates printable PDF worksheet packs (pdf-lib), PowerPoint decks (.pptx via pptxgenjs),
// and live Google Slides decks directly from LESSON.compiled_json_payload ($0.00 AI cost!).

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import PptxGenJS from "pptxgenjs";
import { google } from "googleapis";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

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

/**
 * Sanitizes text for pdf-lib StandardFonts (WinAnsi encoding) so curly quotes,
 * dashes, ellipses, or Unicode IPA glyphs never throw WinAnsi encoding errors.
 */
function toWinAnsiSafe(text) {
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
    expires: Date.now() + 60 * 60 * 1000, // 1 hour
    responseDisposition: `attachment; filename="${fileName}"`
  });
  return { storagePath: path, downloadUrl };
}

export const exportLessonPdf = regionalFunctions.https.onCall(async (data, context) => {
  const lessonId = String(data?.lessonId || "").trim();
  const { lesson, payload } = await loadAuthorizedLesson(lessonId, context);

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let page = pdfDoc.addPage([595.28, 841.89]); // A4
  let y = 795;

  const ensureSpace = (needed = 40) => {
    if (y - needed < 55) {
      page = pdfDoc.addPage([595.28, 841.89]);
      y = 795;
    }
  };

  const drawHeading = (txt, size = 14) => {
    ensureSpace(32);
    y -= 10;
    page.drawText(toWinAnsiSafe(txt), { x: 48, y, size, font: bold, color: rgb(0.1, 0.25, 0.55) });
    y -= size + 8;
  };

  const drawBody = (txt, size = 10.5) => {
    for (const line of wrapLines(txt, 86)) {
      ensureSpace(18);
      page.drawText(line, { x: 48, y, size, font, color: rgb(0.12, 0.14, 0.18) });
      y -= size + 5;
    }
    y -= 4;
  };

  page.drawText(toWinAnsiSafe(payload.TITLE || lesson.TITLE || "ESL Lesson Worksheet").slice(0, 72), {
    x: 48,
    y,
    size: 18,
    font: bold,
    color: rgb(0.06, 0.12, 0.24)
  });
  y -= 24;
  drawBody(
    `CEFR Level: ${payload.CEFR_LEVEL || lesson.CEFR_LEVEL || "B1"}  |  Theme: ${payload.THEME || lesson.THEME || ""}  |  Focus: ${payload.learningPointName || lesson.learningPointName || ""}`,
    10
  );

  drawHeading("1. Main Reading Passage");
  const paras = Array.isArray(payload.Main_Text)
    ? payload.Main_Text
    : String(lesson.Main_Text || "").split(/\n{2,}/);
  paras.forEach((p) => drawBody(p));

  drawHeading("2. Target Vocabulary");
  (payload.vocabulary || []).forEach((v) => {
    const syl = v.syllables ? ` [${toWinAnsiSafe(v.syllables)}]` : "";
    drawBody(`${v.word}${syl} (${v.pos || "word"}): ${v.definition || ""}`);
  });

  if (Array.isArray(payload.comprehensionItems) && payload.comprehensionItems.length) {
    drawHeading("3. Comprehension Questions");
    payload.comprehensionItems.forEach((q, i) => {
      drawBody(`${i + 1}. ${q.question}`);
      (q.options || []).forEach((o, oi) => drawBody(`   ${String.fromCharCode(65 + oi)}) ${o}`, 9.5));
    });
  }

  if (Array.isArray(payload.discussionQuestions) && payload.discussionQuestions.length) {
    drawHeading("4. Discussion Questions");
    payload.discussionQuestions.forEach((q, i) => drawBody(`${i + 1}. ${q}`));
  }

  const pdfBytes = await pdfDoc.save();
  const saved = await savePrivateExportAndSign(
    context.auth.uid,
    `${lessonId}_worksheet.pdf`,
    Buffer.from(pdfBytes),
    "application/pdf"
  );
  return { success: true, ...saved };
});

export const exportLessonPptx = regionalFunctions.https.onCall(async (data, context) => {
  const lessonId = String(data?.lessonId || "").trim();
  const { lesson, payload } = await loadAuthorizedLesson(lessonId, context);

  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";

  const addTwilightSlide = (title, subtitle) => {
    const slide = pptx.addSlide();
    slide.background = { color: "0B1228" };
    slide.addText(title, { x: 0.6, y: 0.4, w: 12.1, h: 0.7, fontSize: 24, bold: true, color: "F8FAFC" });
    if (subtitle) {
      slide.addText(subtitle, { x: 0.6, y: 1.05, w: 12.1, h: 0.4, fontSize: 13, color: "7DD3FC" });
    }
    return slide;
  };

  // Slide 1: Evocation Title
  const s1 = addTwilightSlide(
    payload.TITLE || lesson.TITLE || "Springboard Lesson",
    `CEFR ${payload.CEFR_LEVEL || "B1"}  ·  Theme: ${payload.THEME || ""}`
  );
  s1.addText(`Learning Point: ${payload.learningPointName || ""}`, {
    x: 0.6,
    y: 2.2,
    w: 12.1,
    h: 1.0,
    fontSize: 20,
    color: "E0F2FE"
  });

  // Slide 2: Main Text
  const s2 = addTwilightSlide("Reading Passage", payload.THEME || "");
  const paras = Array.isArray(payload.Main_Text) ? payload.Main_Text : [lesson.Main_Text || ""];
  s2.addText(paras.join("\n\n").slice(0, 1600), {
    x: 0.6,
    y: 1.6,
    w: 12.1,
    h: 5.2,
    fontSize: 14,
    color: "E2E8F0",
    valign: "top"
  });

  // Slide 3+: Target Vocabulary (auto-split into 8 words/slide so up to 15 words never overflow)
  const vocabList = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
  const VOCAB_PER_SLIDE = 8;
  const vocabChunks = [];
  for (let i = 0; i < vocabList.length; i += VOCAB_PER_SLIDE) {
    vocabChunks.push(vocabList.slice(i, i + VOCAB_PER_SLIDE));
  }
  if (!vocabChunks.length) vocabChunks.push([]);
  vocabChunks.forEach((chunk, idx) => {
    const titleSuffix = vocabChunks.length > 1 ? ` (${idx + 1}/${vocabChunks.length})` : "";
    const sVocab = addTwilightSlide(`Target Vocabulary${titleSuffix}`, "Key lesson terms & British IPA");
    const rows = chunk.map((v) => `${v.word} ${v.ipa || ""} — ${v.definition || ""}`);
    sVocab.addText(rows.join("\n\n") || "Vocabulary terms", {
      x: 0.6,
      y: 1.55,
      w: 12.1,
      h: 5.3,
      fontSize: chunk.length > 6 ? 13 : 15,
      color: "F1F5F9",
      valign: "top"
    });
  });

  // Slide 4: Discussion & Speaking
  const s4 = addTwilightSlide("Discussion & Expansion", "Starter phrases + group prompts");
  const qs = (payload.discussionQuestions || []).map((q, i) => `${i + 1}. ${q}`).join("\n\n");
  s4.addText(qs || "Discuss the main theme with your partner.", {
    x: 0.6,
    y: 1.6,
    w: 12.1,
    h: 5.2,
    fontSize: 15,
    color: "FEF08A",
    valign: "top"
  });

  const buffer = await pptx.write({ outputType: "nodebuffer" });
  const saved = await savePrivateExportAndSign(
    context.auth.uid,
    `${lessonId}_deck.pptx`,
    Buffer.from(buffer),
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
    requestBody: { title: `${payload.CEFR_LEVEL || "ESL"} — ${payload.TITLE || lesson.TITLE}` }
  });
  const presentationId = created.data.presentationId;
  const firstSlideId = created.data.slides?.[0]?.objectId;

  const vocabList = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
  const VOCAB_PER_SLIDE = 8;
  const vocabChunks = [];
  for (let i = 0; i < vocabList.length; i += VOCAB_PER_SLIDE) {
    vocabChunks.push(vocabList.slice(i, i + VOCAB_PER_SLIDE));
  }
  if (!vocabChunks.length) vocabChunks.push([]);

  const requests = [
    ...vocabChunks.map((_, idx) => ({
      createSlide: {
        objectId: `slide_vocab_${idx}`,
        slideLayoutReference: { predefinedLayout: "TITLE_AND_BODY" }
      }
    })),
    {
      createSlide: {
        objectId: "slide_discussion",
        slideLayoutReference: { predefinedLayout: "TITLE_AND_BODY" }
      }
    }
  ];

  await slidesApi.presentations.batchUpdate({ presentationId, requestBody: { requests } });

  // Populate text placeholders cleanly on created slides
  const updated = await slidesApi.presentations.get({ presentationId });
  const textRequests = [];
  for (const sl of updated.data.slides || []) {
    const titleEl = sl.pageElements?.find((el) => el.shape?.placeholder?.type === "CENTERED_TITLE" || el.shape?.placeholder?.type === "TITLE");
    const bodyEl = sl.pageElements?.find((el) => el.shape?.placeholder?.type === "SUBTITLE" || el.shape?.placeholder?.type === "BODY");
    if (sl.objectId === firstSlideId) {
      if (titleEl) textRequests.push({ insertText: { objectId: titleEl.objectId, text: payload.TITLE || lesson.TITLE || "Lesson" } });
      if (bodyEl) textRequests.push({ insertText: { objectId: bodyEl.objectId, text: `CEFR ${payload.CEFR_LEVEL || "B1"} · ${payload.THEME || ""}\nFocus: ${payload.learningPointName || ""}` } });
    } else if (sl.objectId && sl.objectId.startsWith("slide_vocab_")) {
      const chunkIdx = Number(sl.objectId.replace("slide_vocab_", "")) || 0;
      const chunk = vocabChunks[chunkIdx] || [];
      const titleSuffix = vocabChunks.length > 1 ? ` (${chunkIdx + 1}/${vocabChunks.length})` : "";
      if (titleEl) textRequests.push({ insertText: { objectId: titleEl.objectId, text: `Target Vocabulary${titleSuffix}` } });
      if (bodyEl) textRequests.push({ insertText: { objectId: bodyEl.objectId, text: chunk.map((v) => `• ${v.word} ${v.ipa || ""}: ${v.definition || ""}`).join("\n") } });
    } else if (sl.objectId === "slide_discussion") {
      if (titleEl) textRequests.push({ insertText: { objectId: titleEl.objectId, text: "Discussion Questions" } });
      if (bodyEl) textRequests.push({ insertText: { objectId: bodyEl.objectId, text: (payload.discussionQuestions || []).map((q, i) => `${i + 1}. ${q}`).join("\n") } });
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
