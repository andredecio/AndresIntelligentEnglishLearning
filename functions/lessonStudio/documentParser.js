// functions/lessonStudio/documentParser.js
// Parses .pptx, .docx, Google Slides URLs (public export or Slides API token),
// Google Docs URLs, and discovers embedded/linked YouTube & Google Drive videos.

import JSZip from "jszip";
import fetch from "node-fetch";
import { getStorage } from "firebase-admin/storage";
import { extractYouTubeVideoId } from "./mediaHelper.js";

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

export function extractGoogleSlidesId(urlStr) {
  if (!urlStr || typeof urlStr !== "string") return null;
  const m = urlStr.trim().match(/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]{15,})/i);
  return m ? m[1] : null;
}

export function extractGoogleDocId(urlStr) {
  if (!urlStr || typeof urlStr !== "string") return null;
  const m = urlStr.trim().match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]{15,})/i);
  return m ? m[1] : null;
}

export function extractGoogleDriveFileId(urlStr) {
  if (!urlStr || typeof urlStr !== "string") return null;
  const s = urlStr.trim();
  const m1 = s.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{15,})/i);
  if (m1) return m1[1];
  const m2 = s.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]{15,})/i);
  return m2 ? m2[1] : null;
}

function extractXmlParagraphText(xml, paraTag = "a:p", textTag = "a:t") {
  const lines = [];
  const pRegex = new RegExp(`<${paraTag}\\b[^>]*>([\\s\\S]*?)<\\/${paraTag}>`, "g");
  const tRegex = new RegExp(`<${textTag}\\b[^>]*>([\\s\\S]*?)<\\/${textTag}>`, "g");
  let pm;
  while ((pm = pRegex.exec(xml)) !== null) {
    const inner = pm[1];
    const parts = [];
    let tm;
    while ((tm = tRegex.exec(inner)) !== null) {
      const txt = decodeXmlEntities(tm[1]);
      if (txt) parts.push(txt);
    }
    const line = parts.join(" ").replace(/\s+/g, " ").trim();
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * Parses a .pptx Buffer, extracting slide-by-slide text, speaker notes,
 * and every embedded/hyperlinked YouTube or Google Drive URL.
 */
export async function parsePptxBuffer(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const slideEntries = Object.keys(zip.files)
    .map((name) => {
      const m = name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return m ? { name, num: Number(m[1]) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.num - b.num);

  const slides = [];
  const youtubeSet = new Set();
  const driveIdSet = new Set();
  const externalUrls = [];

  const registerUrl = (rawUrl) => {
    const clean = decodeXmlEntities(rawUrl);
    if (!/^https?:\/\//i.test(clean)) return;
    if (!externalUrls.includes(clean)) externalUrls.push(clean);
    const ytId = extractYouTubeVideoId(clean);
    if (ytId) youtubeSet.add(ytId);
    const driveId = extractGoogleDriveFileId(clean);
    if (driveId) driveIdSet.add(driveId);
  };

  for (const entry of slideEntries) {
    const xml = await zip.files[entry.name].async("string");
    const lines = extractXmlParagraphText(xml, "a:p", "a:t");

    // Also scan raw text for pasted URLs
    const textJoined = lines.join("\n");
    const inlineUrls = textJoined.match(/https?:\/\/[^\s"'<>]+/gi) || [];
    inlineUrls.forEach(registerUrl);

    // Inspect slide relationships for hyperlinks, embedded videos & speaker notes
    let notesLines = [];
    const relsPath = `ppt/slides/_rels/slide${entry.num}.xml.rels`;
    if (zip.files[relsPath]) {
      const relsXml = await zip.files[relsPath].async("string");
      const targetRegex = /Target="([^"]+)"/gi;
      let rm;
      while ((rm = targetRegex.exec(relsXml)) !== null) {
        const target = decodeXmlEntities(rm[1]);
        if (/^https?:\/\//i.test(target)) {
          registerUrl(target);
        } else if (/notesSlides\/notesSlide\d+\.xml/i.test(target)) {
          const normNotes = target.replace(/^\.\.\//, "ppt/");
          if (zip.files[normNotes]) {
            const notesXml = await zip.files[normNotes].async("string");
            notesLines = extractXmlParagraphText(notesXml, "a:p", "a:t");
            const notesUrls = notesLines.join("\n").match(/https?:\/\/[^\s"'<>]+/gi) || [];
            notesUrls.forEach(registerUrl);
          }
        }
      }
    }

    if (lines.length || notesLines.length) {
      slides.push({
        slideNumber: entry.num,
        text: lines.join("\n"),
        notes: notesLines.join("\n")
      });
    }
  }

  const fullText = slides
    .map((s) => {
      let block = `--- Slide ${s.slideNumber} ---\n${s.text}`;
      if (s.notes) block += `\n[Speaker Notes]: ${s.notes}`;
      return block;
    })
    .join("\n\n");

  return {
    slideCount: slides.length,
    slides,
    fullText,
    youtubeVideoIds: Array.from(youtubeSet),
    driveFileIds: Array.from(driveIdSet),
    externalUrls
  };
}

/**
 * Parses a Google Slides API v1 JSON presentation response (used when a user authorizes private Google Slides).
 */
export function parseGoogleSlidesApiJson(presJson) {
  const rawSlides = Array.isArray(presJson?.slides) ? presJson.slides : [];
  const slides = [];
  const youtubeSet = new Set();
  const driveIdSet = new Set();
  const externalUrls = [];

  const registerUrl = (rawUrl) => {
    const clean = String(rawUrl || "").trim();
    if (!/^https?:\/\//i.test(clean)) return;
    if (!externalUrls.includes(clean)) externalUrls.push(clean);
    const ytId = extractYouTubeVideoId(clean);
    if (ytId) youtubeSet.add(ytId);
    const driveId = extractGoogleDriveFileId(clean);
    if (driveId) driveIdSet.add(driveId);
  };

  rawSlides.forEach((slide, idx) => {
    const lines = [];
    for (const el of slide.pageElements || []) {
      if (el.video) {
        if (el.video.source === "YOUTUBE" && el.video.id) youtubeSet.add(el.video.id);
        if (el.video.source === "DRIVE" && el.video.id) driveIdSet.add(el.video.id);
        if (el.video.url) registerUrl(el.video.url);
      }
      if (el.image?.imageProperties?.link?.url) {
        registerUrl(el.image.imageProperties.link.url);
      }
      if (el.shape?.text?.textElements) {
        let buf = "";
        for (const te of el.shape.text.textElements) {
          if (te.textRun?.style?.link?.url) registerUrl(te.textRun.style.link.url);
          if (te.textRun?.content) buf += te.textRun.content;
        }
        const clean = buf.replace(/\r/g, "").trim();
        if (clean) lines.push(clean);
      }
      if (el.table?.tableRows) {
        for (const row of el.table.tableRows) {
          const cells = (row.tableCells || [])
            .map((c) => (c.text?.textElements || []).map((t) => t.textRun?.content || "").join("").trim())
            .filter(Boolean);
          if (cells.length) lines.push(cells.join(" | "));
        }
      }
    }

    let notes = "";
    const notesElems = slide.slideProperties?.notesPage?.pageElements || [];
    for (const ne of notesElems) {
      if (ne.shape?.placeholder?.type === "BODY" && ne.shape?.text?.textElements) {
        notes = ne.shape.text.textElements.map((t) => t.textRun?.content || "").join("").trim();
      }
    }

    if (lines.length || notes) {
      slides.push({
        slideNumber: idx + 1,
        text: lines.join("\n"),
        notes
      });
    }
  });

  const fullText = slides
    .map((s) => `--- Slide ${s.slideNumber} ---\n${s.text}${s.notes ? `\n[Speaker Notes]: ${s.notes}` : ""}`)
    .join("\n\n");

  return {
    title: presJson?.title || "",
    slideCount: slides.length,
    slides,
    fullText,
    youtubeVideoIds: Array.from(youtubeSet),
    driveFileIds: Array.from(driveIdSet),
    externalUrls
  };
}

/**
 * Fetches a Google Slides deck — either via public /export/pptx (zero OAuth required when shared as "Anyone with link")
 * or via Google Slides API when an optional teacher Google access token is supplied for private decks.
 */
export async function fetchGoogleSlidesDeck(presId, googleAccessToken = null) {
  // 1. If a Google access token was supplied, call the official Slides API first (handles private decks cleanly!)
  if (googleAccessToken) {
    const apiRes = await fetch(`https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presId)}`, {
      headers: { Authorization: `Bearer ${googleAccessToken}` },
      timeout: 18000
    });
    if (apiRes.ok) {
      const json = await apiRes.json();
      const parsed = parseGoogleSlidesApiJson(json);
      return { privateAccess: false, ...parsed };
    }
  }

  // 2. Try Google's public PPTX export endpoint (works immediately with zero OAuth for link-shared decks)
  const exportUrl = `https://docs.google.com/presentation/d/${encodeURIComponent(presId)}/export/pptx`;
  const res = await fetch(exportUrl, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; AILearningStudio/1.0)"
    },
    redirect: "follow",
    timeout: 22000
  });

  if (!res.ok) {
    return { privateAccess: true, status: res.status };
  }

  const buf = Buffer.from(await res.arrayBuffer());
  // Valid PPTX is a ZIP starting with "PK" (0x50, 0x4B)
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    return { privateAccess: true, status: 403 };
  }

  const parsed = await parsePptxBuffer(buf);
  return { privateAccess: false, ...parsed };
}

/**
 * Fetches a public Google Doc as plain text (zero OAuth required when shared as "Anyone with link").
 */
export async function fetchGoogleDocText(docId, googleAccessToken = null) {
  const exportUrl = `https://docs.google.com/document/d/${encodeURIComponent(docId)}/export?format=txt`;
  const headers = { "User-Agent": "Mozilla/5.0 (compatible; AILearningStudio/1.0)" };
  if (googleAccessToken) headers.Authorization = `Bearer ${googleAccessToken}`;

  const res = await fetch(exportUrl, { headers, redirect: "follow", timeout: 15000 });
  if (!res.ok) return { privateAccess: true, text: "" };

  const text = await res.text();
  if (/^\s*<!doctype html/i.test(text) || /^\s*<html/i.test(text)) {
    return { privateAccess: true, text: "" };
  }
  return { privateAccess: false, text: text.trim() };
}

/**
 * Parses a Word .docx Buffer into clean paragraphs.
 */
export async function parseDocxBuffer(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.files["word/document.xml"];
  if (!docFile) {
    throw new Error("Invalid Word (.docx) file — word/document.xml not found.");
  }
  const xml = await docFile.async("string");
  const lines = extractXmlParagraphText(xml, "w:p", "w:t");
  return { fullText: lines.join("\n\n") };
}

/**
 * Attempts to download a linked public Google Drive video/audio file into temporary studio_uploads/
 * so Vertex AI gemini-2.5-flash can watch, transcribe, and cut 6 timestamped clips.
 */
export async function downloadDriveMediaToTempStorage(fileId, uid, uploadId, googleAccessToken = null) {
  const MAX_BYTES = 85 * 1024 * 1024;
  try {
    const url = googleAccessToken
      ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
      : `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
    const headers = { "User-Agent": "Mozilla/5.0 (compatible; AILearningStudio/1.0)" };
    if (googleAccessToken) headers.Authorization = `Bearer ${googleAccessToken}`;

    const res = await fetch(url, { headers, redirect: "follow", timeout: 30000 });
    if (!res.ok) {
      return { skipped: true, reason: `Linked Google Drive video is private (HTTP ${res.status}).` };
    }

    const ct = String(res.headers.get("content-type") || "").toLowerCase();
    if (!ct.startsWith("video/") && !ct.startsWith("audio/")) {
      return { skipped: true, reason: "Linked Google Drive video is private or requires Drive sign-in." };
    }

    const contentLen = Number(res.headers.get("content-length") || 0);
    if (contentLen > MAX_BYTES) {
      return { skipped: true, reason: "Linked Google Drive video exceeds the 85 MB automatic import limit." };
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_BYTES) {
      return { skipped: true, reason: "Linked Google Drive video size outside supported bounds." };
    }

    const ext = ct.includes("webm") ? "webm" : ct.includes("quicktime") ? "mov" : ct.includes("mpeg") ? "mp3" : "mp4";
    const storagePath = `studio_uploads/${uid}/${uploadId}_drive.${ext}`;
    const bucket = getStorage().bucket();
    const file = bucket.file(storagePath);
    await file.save(buf, { resumable: false, metadata: { contentType: ct } });

    return {
      skipped: false,
      storagePath,
      mimeType: ct.split(";")[0],
      gsUri: `gs://${bucket.name}/${storagePath}`,
      bytes: buf.length
    };
  } catch (err) {
    return { skipped: true, reason: `Could not fetch linked Drive video: ${err.message}` };
  }
}
