// functions/lessonStudio/mediaHelper.js
// Shared Storage CDN upload, Cloud TTS synthesis, YouTube transcript extraction, and safe URL fetch.

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import textToSpeech from "@google-cloud/text-to-speech";
import fetch from "node-fetch";
import * as functions from "firebase-functions/v1";
import { reportEcosystemOps } from "../helpers/ecosystemBridge.js";

if (!getApps().length) {
  initializeApp();
}

const ttsClient = new textToSpeech.TextToSpeechClient();

export function getPublicStorageUrl(bucketName, filePath) {
  return `https://storage.googleapis.com/${bucketName}/${encodeURI(filePath)}`;
}

/**
 * Uploads a Buffer to Firebase Storage with immutable CDN cache headers and makes it publicly readable
 * (aligned with storage.rules public-read CDN prefixes).
 */
export async function uploadCdnBuffer(filePath, buffer, contentType, cacheControl = "public, max-age=31536000, immutable") {
  const bucket = getStorage().bucket();
  const file = bucket.file(filePath);
  await file.save(buffer, {
    resumable: false,
    metadata: {
      contentType,
      cacheControl
    }
  });
  try {
    await file.makePublic();
  } catch (err) {
    // Uniform Bucket-Level Access buckets rely on storage.rules / IAM; log softly and continue
    functions.logger.debug(`makePublic skipped for ${filePath}: ${err.message}`);
  }
  return getPublicStorageUrl(bucket.name, filePath);
}

// Natural British English (en-GB) female Chirp 3 HD voice roster — studio-grade human intonation,
// rotated randomly across words/passages for authentic British variety
const BRITISH_FEMALE_CHIRP3_HD_VOICES = [
  "en-GB-Chirp3-HD-Aoede",   // Warm, breezy, expressive
  "en-GB-Chirp3-HD-Kore",    // Articulate, clear classroom teacher
  "en-GB-Chirp3-HD-Leda",    // Bright, friendly
  "en-GB-Chirp3-HD-Zephyr",  // Cheerful, lively
  "en-GB-Chirp3-HD-Sulafat", // Warm, conversational
  "en-GB-Chirp3-HD-Despina"  // Smooth, polished
];

export function pickRandomBritishFemaleVoice() {
  return BRITISH_FEMALE_CHIRP3_HD_VOICES[Math.floor(Math.random() * BRITISH_FEMALE_CHIRP3_HD_VOICES.length)];
}

/**
 * Strips decorative emojis, pictographs (e.g. 👤 "bust in silhouette", 👨 "man", 👩 "woman"),
 * arrows (e.g. → "right arrow"), bullets, and UI icons before sending text to TTS so speakers
 * only read genuine prose — never Unicode icon names.
 */
export function sanitizeTextForTts(raw) {
  let s = String(raw || "");
  if (!s) return "";
  // Replace inline arrows between words with a natural spoken pause (", ")
  s = s.replace(/\s*[\u2190-\u21FF\u2794-\u27BF\u2B00-\u2BFF]+\s*/g, ", ");
  // Strip emoji / pictographs, ZWJ sequences, variation selectors, keycaps, flags, dingbats, geometric shapes & misc symbols
  s = s.replace(
    /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2500}-\u{25FF}\u{2B00}-\u{2BFF}\u{FE0E}\u{FE0F}\u{200D}\u{20E3}]/gu,
    " "
  );
  // Strip Extended_Pictographic catch-all (covers newer Unicode emoji blocks)
  try {
    s = s.replace(/\p{Extended_Pictographic}/gu, " ");
  } catch (_) {}
  // Strip decorative bullets / middle dots / sparkles
  s = s.replace(/[•·▪▫◆◇●○✦✧★☆✓✔✕✖]/g, " ");
  // Tidy leftover whitespace & redundant commas/punctuation
  s = s
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/,\s*,+/g, ", ")
    .replace(/^[\s,;]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return s;
}

/**
 * Synthesizes studio-grade Chirp 3 HD MP3 audio in any supported locale (default en-GB)
 * and returns { buffer, charsCount } without uploading to Storage
 * (used for short ephemeral responses like Live Guide voice replies).
 */
export async function synthesizeTtsBuffer(text, voiceName = "en-GB-Chirp3-HD-Kore", languageCode = null) {
  const cleanText = sanitizeTextForTts(text);
  if (!cleanText) return { buffer: null, charsCount: 0 };

  const inferredLang = voiceName.match(/^([a-z]{2,3}-[A-Z0-9]{2,3})-/)?.[1] || "en-GB";
  const resolvedLang = String(languageCode || inferredLang || "en-GB").trim();
  const isMale = /-(Charon|Fenrir|Orus|Puck|Algenib|Enceladus|Iapetus|Umbriel|Neural2-B|Neural2-D)$/i.test(voiceName);

  let response;
  try {
    [response] = await ttsClient.synthesizeSpeech({
      input: { text: cleanText },
      voice: { languageCode: resolvedLang, name: voiceName },
      audioConfig: { audioEncoding: "MP3", speakingRate: 0.98 }
    });
  } catch (chirpErr) {
    functions.logger.warn(`Chirp 3 HD TTS (${voiceName}) failed, falling back to auto ${resolvedLang} voice:`, chirpErr.message);
    try {
      [response] = await ttsClient.synthesizeSpeech({
        input: { text: cleanText },
        voice: { languageCode: resolvedLang, ssmlGender: isMale ? "MALE" : "FEMALE" },
        audioConfig: { audioEncoding: "MP3", speakingRate: 0.98 }
      });
    } catch (localeErr) {
      functions.logger.warn(`Locale TTS (${resolvedLang}) failed, falling back to en-GB-Neural2:`, localeErr.message);
      [response] = await ttsClient.synthesizeSpeech({
        input: { text: cleanText },
        voice: {
          languageCode: "en-GB",
          name: isMale ? "en-GB-Neural2-B" : "en-GB-Neural2-A",
          ssmlGender: isMale ? "MALE" : "FEMALE"
        },
        audioConfig: { audioEncoding: "MP3", speakingRate: 0.98 }
      });
    }
  }

  const buffer = Buffer.isBuffer(response.audioContent)
    ? response.audioContent
    : Buffer.from(response.audioContent, "base64");
  return { buffer, charsCount: cleanText.length };
}

/**
 * Synthesizes studio-grade British English (en-GB Chirp 3 HD) MP3 audio and uploads it to Firebase Storage.
 * Randomly rotates across natural British female Chirp 3 HD voices when voiceName is omitted,
 * with automatic fallback to en-GB-Neural2-A if Chirp 3 HD rejects an edge-case input.
 * Returns { url, charsCount }.
 */
export async function synthesizeAndUploadTts(text, storagePath, voiceName = null) {
  const cleanText = sanitizeTextForTts(text);
  if (!cleanText) return { url: null, charsCount: 0 };
  const chosenVoice = voiceName || pickRandomBritishFemaleVoice();

  let response;
  try {
    [response] = await ttsClient.synthesizeSpeech({
      input: { text: cleanText },
      voice: { languageCode: "en-GB", name: chosenVoice },
      audioConfig: { audioEncoding: "MP3", speakingRate: 0.96 }
    });
  } catch (chirpErr) {
    functions.logger.warn(`Chirp 3 HD TTS (${chosenVoice}) failed, falling back to en-GB-Neural2-A:`, chirpErr.message);
    [response] = await ttsClient.synthesizeSpeech({
      input: { text: cleanText },
      voice: { languageCode: "en-GB", name: "en-GB-Neural2-A", ssmlGender: "FEMALE" },
      audioConfig: { audioEncoding: "MP3", speakingRate: 0.96 }
    });
  }

  const audioBuffer = Buffer.isBuffer(response.audioContent)
    ? response.audioContent
    : Buffer.from(response.audioContent, "base64");

  const url = await uploadCdnBuffer(storagePath, audioBuffer, "audio/mpeg");
  return { url, charsCount: cleanText.length };
}

/**
 * Extracts a YouTube 11-character video ID from standard watch, youtu.be, or shorts URLs.
 */
export function extractYouTubeVideoId(urlStr) {
  if (!urlStr || typeof urlStr !== "string") return null;
  try {
    const u = new URL(urlStr.trim());
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") {
      const id = u.pathname.split("/").filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.endsWith("youtube.com")) {
      const v = u.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      if ((parts[0] === "shorts" || parts[0] === "embed") && parts[1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[1])) {
        return parts[1];
      }
    }
  } catch (_) {
    return null;
  }
  return null;
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parses YouTube timedtext XML across all formats:
 * - Format 3 (<p t="ms" d="ms">...</p>, including ASR <s>word</s> spans)
 * - Legacy Format 1 (<text start="sec" dur="sec">...</text>)
 */
export function parseYouTubeCaptionXml(xml) {
  const raw = String(xml || "");
  if (!raw) return [];

  const segments = [];
  // Format 3 (Innertube ANDROID / IOS / modern timedtext): timestamps in milliseconds
  const pRegex = /<p\b[^>]*\bt="(\d+)"(?:[^>]*\bd="(\d+)")?[^>]*>([\s\S]*?)<\/p>/g;
  let m;
  while ((m = pRegex.exec(raw)) !== null) {
    const startSec = Number(m[1] || 0) / 1000;
    const durSec = Math.max(0.4, Number(m[2] || 2500) / 1000);
    const text = decodeXmlEntities(m[3]);
    // Skip empty newline cues and pure non-speech tags like [Music] or [Applause]
    if (!text || /^\[[^\]]+\]$/.test(text)) continue;
    segments.push({
      startSec: Number(startSec.toFixed(2)),
      endSec: Number((startSec + durSec).toFixed(2)),
      text
    });
  }

  // Legacy Format 1 fallback: <text start="sec" dur="sec">...</text>
  if (!segments.length) {
    const tRegex = /<text\s+start="([\d.]+)"(?:\s+dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
    while ((m = tRegex.exec(raw)) !== null) {
      const startSec = Number(m[1] || 0);
      const dur = Math.max(0.4, Number(m[2] || 3));
      const text = decodeXmlEntities(m[3]);
      if (!text || /^\[[^\]]+\]$/.test(text)) continue;
      segments.push({
        startSec: Number(startSec.toFixed(2)),
        endSec: Number((startSec + dur).toFixed(2)),
        text
      });
    }
  }

  // Clamp overlapping endSec cleanly against the next cue's startSec so live highlighting never flickers
  segments.sort((a, b) => a.startSec - b.startSec);
  for (let i = 0; i < segments.length - 1; i++) {
    if (segments[i].endSec > segments[i + 1].startSec) {
      segments[i].endSec = Number(Math.max(segments[i].startSec + 0.25, segments[i + 1].startSec).toFixed(2));
    }
  }
  return segments;
}

/**
 * Normalizes Supadata JSON transcript chunks ({ text, offset (ms), duration (ms), lang })
 * into millisecond-accurate [{ startSec, endSec, text }] with overlap clamping.
 */
export function normalizeSupadataSegments(content) {
  if (!Array.isArray(content) || !content.length) return [];
  const segments = [];
  for (const item of content) {
    const startSec = Number((Math.max(0, Number(item?.offset || 0)) / 1000).toFixed(2));
    const durSec = Math.max(0.4, Number(item?.duration || 2500) / 1000);
    const text = decodeXmlEntities(item?.text || "");
    if (!text || /^\[[^\]]+\]$/.test(text)) continue;
    segments.push({
      startSec,
      endSec: Number((startSec + durSec).toFixed(2)),
      text
    });
  }
  segments.sort((a, b) => a.startSec - b.startSec);
  for (let i = 0; i < segments.length - 1; i++) {
    if (segments[i].endSec > segments[i + 1].startSec) {
      segments[i].endSec = Number(Math.max(segments[i].startSec + 0.25, segments[i + 1].startSec).toFixed(2));
    }
  }
  return segments;
}

const DEFAULT_SUPADATA_OPS_CONFIG = {
  plan: "free",
  monthlyLimit: 100,
  warnPct: 80
};
let supadataOpsConfigCache = { data: null, expiresAt: 0 };

async function getSupadataOpsConfig(dbOverride = null) {
  const now = Date.now();
  if (!dbOverride && supadataOpsConfigCache.data && now < supadataOpsConfigCache.expiresAt) {
    return supadataOpsConfigCache.data;
  }
  try {
    const db = dbOverride || getFirestore();
    const snap = await db.collection("ops_config").doc("supadata").get();
    const raw = snap.exists ? (snap.data() || {}) : {};
    const merged = {
      plan: String(raw.plan || DEFAULT_SUPADATA_OPS_CONFIG.plan),
      monthlyLimit: Math.max(10, Number(raw.monthlyLimit || DEFAULT_SUPADATA_OPS_CONFIG.monthlyLimit)),
      warnPct: Math.min(98, Math.max(50, Number(raw.warnPct || DEFAULT_SUPADATA_OPS_CONFIG.warnPct)))
    };
    if (!dbOverride) supadataOpsConfigCache = { data: merged, expiresAt: now + 60_000 };
    return merged;
  } catch (_) {
    return { ...DEFAULT_SUPADATA_OPS_CONFIG };
  }
}

/**
 * Pure operational threshold evaluator for Supadata YouTube Transcript quota & health.
 * Drives automated PME (ops/v1) alerts + Firestore ops_alerts so quota cliffs never surprise ops.
 */
export function evaluateSupadataOpsAlert({
  outcome,
  httpStatus = 200,
  apiCreditsUsed = 0,
  monthlyLimit = 100,
  warnPct = 80,
  warned80Sent = false,
  plan = "free",
  videoId = ""
} = {}) {
  if (httpStatus === 401 || httpStatus === 403) {
    return {
      alertId: "auth_error",
      category: "transcript_auth_error",
      severityHint: "P1",
      message: `Supadata API authentication failed (HTTP ${httpStatus}) on video ${videoId}. Check SUPADATA_API_KEY in functions/.env.`
    };
  }
  if (httpStatus === 402 || httpStatus === 429 || outcome === "quota_exceeded") {
    return {
      alertId: "quota_exhausted",
      category: "transcript_quota_exhausted",
      severityHint: "P1",
      message: `Supadata YouTube Transcript quota/rate limit hit (HTTP ${httpStatus}, plan=${plan}, ~${apiCreditsUsed}/${monthlyLimit} credits used this month). Upgrade plan at dash.supadata.ai and update ops_config/supadata.`
    };
  }
  const threshold = Math.ceil(monthlyLimit * (warnPct / 100));
  if (outcome === "api_hit" && !warned80Sent && apiCreditsUsed >= threshold) {
    const pct = Math.min(100, Math.round((apiCreditsUsed / Math.max(1, monthlyLimit)) * 100));
    return {
      alertId: "warn_80",
      category: "transcript_quota_warning",
      severityHint: "P2",
      message: `Supadata YouTube Transcript usage reached ${apiCreditsUsed}/${monthlyLimit} credits (${pct}%, plan=${plan}). Upgrade to next tier at dash.supadata.ai and update ops_config/supadata.monthlyLimit before hitting 100%.`
    };
  }
  return null;
}

/**
 * Records non-blocking monthly operational telemetry (`ops_telemetry/supadata_monthly_{YYYY-MM}`)
 * and emits PME (ops/v1) + Firestore `ops_alerts` notifications when thresholds or errors trigger.
 */
export async function recordSupadataTelemetry(
  { outcome = "cache_hit", httpStatus = 200, videoId = "", errorMsg = "" } = {},
  { dbOverride = null, opsReporter = reportEcosystemOps } = {}
) {
  try {
    const db = dbOverride || getFirestore();
    const monthKey = new Date().toISOString().slice(0, 7); // YYYY-MM
    const docId = `supadata_monthly_${monthKey}`;
    const ref = db.collection("ops_telemetry").doc(docId);
    const cfg = await getSupadataOpsConfig(db);

    const inc = {
      month: monthKey,
      plan: cfg.plan,
      monthlyLimit: cfg.monthlyLimit,
      lastOutcome: outcome,
      lastStatus: Number(httpStatus || 0),
      lastVideoId: String(videoId || ""),
      ...(errorMsg ? { lastError: String(errorMsg).slice(0, 240) } : {}),
      updatedAt: FieldValue.serverTimestamp()
    };

    if (outcome === "cache_hit") inc.cacheHits = FieldValue.increment(1);
    else if (outcome === "api_hit") inc.apiCreditsUsed = FieldValue.increment(1);
    else if (outcome === "no_captions") inc.apiNoCaptionsCount = FieldValue.increment(1);
    else if (outcome === "quota_exceeded") inc.quotaExceededCount = FieldValue.increment(1);
    else if (outcome === "api_error") inc.apiErrors = FieldValue.increment(1);

    await ref.set(inc, { merge: true });

    // Only check alert thresholds on live API hits, quota/rate limits, or auth errors (zero extra reads on cache hits!)
    if (outcome === "cache_hit" || outcome === "no_captions") return null;

    const snap = await ref.get();
    const cur = snap.exists ? (snap.data() || {}) : {};
    const alert = evaluateSupadataOpsAlert({
      outcome,
      httpStatus,
      apiCreditsUsed: Number(cur.apiCreditsUsed || 0),
      monthlyLimit: cfg.monthlyLimit,
      warnPct: cfg.warnPct,
      warned80Sent: Boolean(cur.warned80Sent),
      plan: cfg.plan,
      videoId
    });

    if (alert) {
      if (alert.alertId === "warn_80") {
        await ref.set({ warned80Sent: true }, { merge: true });
      }
      await db.collection("ops_alerts").doc(`supadata_${alert.alertId}_${monthKey}`).set(
        {
          service: "supadata_youtube_transcripts",
          month: monthKey,
          category: alert.category,
          severity: alert.severityHint,
          message: alert.message,
          plan: cfg.plan,
          apiCreditsUsed: Number(cur.apiCreditsUsed || 0),
          monthlyLimit: cfg.monthlyLimit,
          lastVideoId: String(videoId || ""),
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      if (alert.severityHint === "P1") functions.logger.error(`[OPS][Supadata] ${alert.message}`);
      else functions.logger.warn(`[OPS][Supadata] ${alert.message}`);
      await opsReporter(alert.category, {
        severityHint: alert.severityHint,
        route: "/functions/prepareMainText",
        surface: "functions",
        message: alert.message
      });
    }
    return alert;
  } catch (err) {
    functions.logger.debug(`Supadata telemetry skipped: ${err.message}`);
    return null;
  }
}

/**
 * Fetches YouTube timed captions via Supadata API (immune to GCP datacenter IP blocks).
 * Default mode="native" uses 1 credit synchronously (<1s) for [CC]-enabled videos.
 */
export async function fetchYouTubeTranscriptFromSupadata(videoId, { apiKey = process.env.SUPADATA_API_KEY, mode = "native" } = {}) {
  const key = String(apiKey || "").trim();
  if (!key || !videoId) return null;

  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  const endpoint = `https://api.supadata.ai/v1/transcript?url=${encodeURIComponent(watchUrl)}&lang=en&text=false&mode=${encodeURIComponent(mode)}`;

  try {
    const res = await fetch(endpoint, {
      headers: { "x-api-key": key, Accept: "application/json" },
      timeout: 15000
    });

    if (res.status === 200) {
      const data = await res.json();
      const segments = normalizeSupadataSegments(data?.content);
      if (!segments.length) {
        recordSupadataTelemetry({ outcome: "no_captions", httpStatus: 200, videoId }).catch(() => {});
        return { segments: [], fromExternalApi: false, lang: data?.lang || "en" };
      }
      recordSupadataTelemetry({ outcome: "api_hit", httpStatus: 200, videoId }).catch(() => {});
      const lastEnd = Math.ceil(segments[segments.length - 1].endSec || 0);
      return {
        segments,
        durationSec: lastEnd,
        lang: String(data?.lang || "en"),
        fromExternalApi: true
      };
    }

    if (res.status === 402 || res.status === 429) {
      recordSupadataTelemetry({ outcome: "quota_exceeded", httpStatus: res.status, videoId }).catch(() => {});
      return null;
    }

    if (res.status === 401 || res.status === 403) {
      recordSupadataTelemetry({ outcome: "api_error", httpStatus: res.status, videoId, errorMsg: `Auth HTTP ${res.status}` }).catch(() => {});
      return null;
    }

    if (res.status === 206 || res.status === 404) {
      recordSupadataTelemetry({ outcome: "no_captions", httpStatus: res.status, videoId }).catch(() => {});
      functions.logger.info(`Supadata transcript lookup for ${videoId} returned HTTP ${res.status} (no native captions)`);
      return null;
    }

    // Optional async polling when mode="auto" or long videos return HTTP 202 { jobId }
    if (res.status === 202 && mode !== "native") {
      const { jobId } = await res.json();
      if (jobId) {
        for (let attempt = 0; attempt < 12; attempt++) {
          await new Promise((r) => setTimeout(r, 2500));
          const pollRes = await fetch(`https://api.supadata.ai/v1/transcript/${encodeURIComponent(jobId)}`, {
            headers: { "x-api-key": key, Accept: "application/json" },
            timeout: 12000
          });
          if (!pollRes.ok) break;
          const pollData = await pollRes.json();
          if (pollData?.status === "completed" && Array.isArray(pollData?.content)) {
            const segments = normalizeSupadataSegments(pollData.content);
            const lastEnd = segments.length ? Math.ceil(segments[segments.length - 1].endSec || 0) : 0;
            recordSupadataTelemetry({ outcome: "api_hit", httpStatus: 200, videoId }).catch(() => {});
            return { segments, durationSec: lastEnd, lang: String(pollData?.lang || "en"), fromExternalApi: true };
          }
          if (pollData?.status === "failed") break;
        }
      }
    }

    recordSupadataTelemetry({ outcome: "api_error", httpStatus: res.status, videoId, errorMsg: `HTTP ${res.status}` }).catch(() => {});
    functions.logger.info(`Supadata transcript lookup for ${videoId} returned HTTP ${res.status}`);
    return null;
  } catch (err) {
    recordSupadataTelemetry({ outcome: "api_error", httpStatus: 0, videoId, errorMsg: err.message }).catch(() => {});
    functions.logger.warn(`Supadata transcript lookup failed for ${videoId}: ${err.message}`);
    return null;
  }
}

async function readCachedYouTubeTranscript(videoId) {
  try {
    const snap = await getFirestore().collection("youtube_transcripts").doc(videoId).get();
    if (!snap.exists) return null;
    const d = snap.data() || {};
    if (!Array.isArray(d.segments) || !d.segments.length) return null;
    return {
      title: String(d.title || `YouTube Video (${videoId})`),
      durationSec: Number(d.durationSec || 0),
      segments: d.segments,
      captionSource: "firestore_cache",
      fromExternalApi: false
    };
  } catch (_) {
    return null;
  }
}

async function writeCachedYouTubeTranscript(videoId, { title, durationSec, segments, captionSource, lang = "en" }) {
  if (!videoId || !Array.isArray(segments) || !segments.length) return;
  try {
    await getFirestore().collection("youtube_transcripts").doc(videoId).set(
      {
        videoId,
        title: String(title || `YouTube Video (${videoId})`).slice(0, 160),
        durationSec: Number(durationSec || 0),
        lang: String(lang || "en"),
        captionSource: String(captionSource || "supadata"),
        segmentCount: segments.length,
        segments: segments.slice(0, 2000),
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );
  } catch (err) {
    functions.logger.debug(`Transcript cache write skipped for ${videoId}: ${err.message}`);
  }
}

function pickPreferredEnglishCaptionTrack(tracks) {
  if (!Array.isArray(tracks) || !tracks.length) return null;
  return (
    tracks.find((t) => /^en(-GB|-US)?$/i.test(t.languageCode) && !t.kind) ||
    tracks.find((t) => /^en/i.test(t.languageCode) && !t.kind) ||
    tracks.find((t) => /^en(-GB|-US)?$/i.test(t.languageCode)) ||
    tracks.find((t) => /^en/i.test(t.languageCode)) ||
    tracks[0]
  );
}

export function formatSecLabel(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

/**
 * Fetches lightweight public YouTube metadata via oEmbed (never bot-gated on Cloud IPs).
 * Returns { title, authorName, reachable } so we can verify public visibility & get exact titles.
 */
export async function fetchYouTubeMeta(videoId) {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
    const res = await fetch(oembedUrl, { timeout: 8000 });
    if (!res.ok) return { title: `YouTube Video (${videoId})`, authorName: "", reachable: false };
    const data = await res.json();
    return {
      title: String(data?.title || `YouTube Video (${videoId})`).trim(),
      authorName: String(data?.author_name || "").trim(),
      reachable: true
    };
  } catch (_) {
    return { title: `YouTube Video (${videoId})`, authorName: "", reachable: true };
  }
}

async function fetchCaptionTrackSegments(tracks, userAgent = null) {
  const preferred = pickPreferredEnglishCaptionTrack(tracks);
  if (!preferred?.baseUrl) return { segments: [], rateLimited: false };
  try {
    const headers = userAgent ? { "User-Agent": userAgent, "Accept-Language": "en-GB,en;q=0.9" } : {};
    const capRes = await fetch(preferred.baseUrl, { headers, timeout: 10000 });
    if (capRes.status === 429) return { segments: [], rateLimited: true };
    if (!capRes.ok) return { segments: [], rateLimited: false };
    const xml = await capRes.text();
    return { segments: parseYouTubeCaptionXml(xml), rateLimited: false };
  } catch (_) {
    return { segments: [], rateLimited: false };
  }
}

/**
 * Fetches English timed captions for a public YouTube video using a 3-tier pipeline:
 * 0. Firestore forever cache (`youtube_transcripts/{videoId}`) -> $0.00, ~40ms
 * 1. Supadata Transcript API (when `SUPADATA_API_KEY` is configured) -> immune to GCP IP blocks
 * 2. Innertube ANDROID / IOS + Watch-page fallback -> $0.00 fallback
 * Returns { title, durationSec, segments: [{ startSec, endSec, text }], captionSource, fromExternalApi } or null.
 */
export async function fetchYouTubeTranscript(videoId, { skipCache = false, mode = "native" } = {}) {
  try {
    // 0. Reuse-Before-Generate: Firestore forever cache ($0.00, instant!)
    if (!skipCache) {
      const cached = await readCachedYouTubeTranscript(videoId);
      if (cached) {
        recordSupadataTelemetry({ outcome: "cache_hit", httpStatus: 200, videoId }).catch(() => {});
        return cached;
      }
    }

    // 1. Primary Cloud-Safe API: Supadata (immune to GCP datacenter IP blocks!)
    if (process.env.SUPADATA_API_KEY) {
      const supa = await fetchYouTubeTranscriptFromSupadata(videoId, {
        apiKey: process.env.SUPADATA_API_KEY,
        mode
      });
      if (supa && supa.segments.length) {
        const meta = await fetchYouTubeMeta(videoId);
        const title = meta?.title || `YouTube Video (${videoId})`;
        const durationSec = Number(supa.durationSec || 0);
        await writeCachedYouTubeTranscript(videoId, {
          title,
          durationSec,
          segments: supa.segments,
          captionSource: "supadata",
          lang: supa.lang
        });
        return {
          title,
          durationSec,
          segments: supa.segments,
          captionSource: "supadata",
          fromExternalApi: true
        };
      }
    }

    // 2. Free Fallback: Watch page + Innertube ANDROID / IOS player endpoints
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`;
    const res = await fetch(watchUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
        "Accept-Language": "en-GB,en;q=0.9"
      },
      timeout: 12000
    });
    if (!res.ok) return null;

    const html = await res.text();
    const titleMatch = html.match(/<title>(.*?)<\/title>/i);
    let title = titleMatch ? decodeXmlEntities(titleMatch[1].replace(/\s*-\s*YouTube\s*$/i, "")) : `YouTube Video (${videoId})`;

    const rawLenMatch = html.match(/"lengthSeconds":"(\d+)"/);
    let durationSec = rawLenMatch ? Number(rawLenMatch[1] || 0) : 0;

    const keyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
    if (keyMatch && keyMatch[1]) {
      const innertubeClients = [
        {
          source: "innertube_android",
          ua: "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
          client: { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 34, hl: "en", gl: "US" }
        },
        {
          source: "innertube_ios",
          ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_2 like Mac OS X)",
          client: { clientName: "IOS", clientVersion: "20.10.4", deviceModel: "iPhone16,2", hl: "en", gl: "US" }
        }
      ];
      for (const cfg of innertubeClients) {
        try {
          const itRes = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(keyMatch[1])}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "User-Agent": cfg.ua },
            body: JSON.stringify({ context: { client: cfg.client }, videoId }),
            timeout: 10000
          });
          if (!itRes.ok) continue;
          const itJson = await itRes.json();
          const itDur = Number(itJson?.videoDetails?.lengthSeconds || 0);
          if (itDur > 0) durationSec = itDur;
          if (itJson?.videoDetails?.title) title = String(itJson.videoDetails.title).trim();

          const itTracks = itJson?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
          if (!itTracks.length) break; // Video genuinely has no caption tracks at all
          const capOut = await fetchCaptionTrackSegments(itTracks, cfg.ua);
          if (capOut.segments.length) {
            await writeCachedYouTubeTranscript(videoId, {
              title,
              durationSec,
              segments: capOut.segments,
              captionSource: cfg.source
            });
            return { title, durationSec, segments: capOut.segments, captionSource: cfg.source, fromExternalApi: false };
          }
          if (capOut.rateLimited) break; // Respect YouTube 429 cleanly rather than hammering
        } catch (_) {}
      }
    }

    // 3. Tertiary fallback: Watch-page ytInitialPlayerResponse
    const playerMatch = html.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\});/);
    if (playerMatch) {
      try {
        const playerData = JSON.parse(playerMatch[1]);
        const detailDur = Number(playerData?.videoDetails?.lengthSeconds || 0);
        if (detailDur > 0) durationSec = detailDur;
        const watchTracks = playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
        const capOut = await fetchCaptionTrackSegments(watchTracks);
        if (capOut.segments.length) {
          await writeCachedYouTubeTranscript(videoId, {
            title,
            durationSec,
            segments: capOut.segments,
            captionSource: "watch"
          });
          return { title, durationSec, segments: capOut.segments, captionSource: "watch", fromExternalApi: false };
        }
      } catch (_) {}
    }

    return { title, durationSec, segments: [], captionSource: "none", fromExternalApi: false };
  } catch (_) {
    return null;
  }
}

const GATED_SOCIAL_HOSTS = [
  "facebook.com",
  "fb.com",
  "instagram.com",
  "tiktok.com",
  "twitter.com",
  "x.com",
  "linkedin.com"
];

/**
 * Safely fetches a public webpage (blocking SSRF private/loopback addresses and detecting gated social sites).
 */
export async function fetchReadableWebpage(urlStr) {
  let u;
  try {
    u = new URL(urlStr.trim());
  } catch (_) {
    throw new Error("Please enter a valid http(s) URL.");
  }

  if (u.protocol !== "https:" && u.protocol !== "http:") {
    throw new Error("Only http and https URLs are supported.");
  }

  const host = u.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new Error("Private or local network URLs are not permitted.");
  }

  if (GATED_SOCIAL_HOSTS.some((d) => host === d || host.endsWith("." + d))) {
    return {
      gatedSocial: true,
      title: "",
      text: "",
      message: "Social platforms like Facebook, Instagram, TikTok, or X require login. Please copy & paste the post text directly instead."
    };
  }

  const res = await fetch(u.toString(), {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; AITeachingSystemBot/1.0)",
      "Accept": "text/html,application/xhtml+xml,text/plain;q=0.9"
    },
    timeout: 12000
  });
  if (!res.ok) {
    return {
      gatedSocial: true,
      title: "",
      text: "",
      message: `Could not read that webpage (HTTP ${res.status}). Please copy & paste the article text directly.`
    };
  }

  const html = await res.text();
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : u.hostname;

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<header[\s\S]*?<\/header>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<\/(p|div|h1|h2|h3|h4|li|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const lines = cleaned
    .split("\n")
    .map((l) => decodeXmlEntities(l))
    .filter((l) => l.length > 35);

  const text = lines.slice(0, 30).join("\n\n").slice(0, 5000);
  if (text.length < 120) {
    return {
      gatedSocial: true,
      title,
      text: "",
      message: "That page appears to be paywalled or script-rendered. Please copy & paste the text directly."
    };
  }

  return { gatedSocial: false, title, text };
}

export function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "item";
}
