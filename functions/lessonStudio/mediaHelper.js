// functions/lessonStudio/mediaHelper.js
// Shared Storage CDN upload, Cloud TTS synthesis, YouTube transcript extraction, and safe URL fetch.

import { getApps, initializeApp } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import textToSpeech from "@google-cloud/text-to-speech";
import fetch from "node-fetch";
import * as functions from "firebase-functions/v1";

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
 * Synthesizes studio-grade Chirp 3 HD MP3 audio in any supported locale (default en-GB)
 * and returns { buffer, charsCount } without uploading to Storage
 * (used for short ephemeral responses like Live Guide voice replies).
 */
export async function synthesizeTtsBuffer(text, voiceName = "en-GB-Chirp3-HD-Kore", languageCode = null) {
  const cleanText = String(text || "").trim();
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
  const cleanText = String(text || "").trim();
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
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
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

/**
 * Fetches English timed captions directly from a public YouTube watch page.
 * Returns { title, segments: [{ startSec, endSec, text }] } or null if captions are unavailable.
 */
export async function fetchYouTubeTranscript(videoId) {
  try {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`;
    const res = await fetch(watchUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36",
        "Accept-Language": "en-GB,en;q=0.9"
      },
      timeout: 12000
    });
    if (!res.ok) return null;

    const html = await res.text();
    const titleMatch = html.match(/<title>(.*?)<\/title>/i);
    const title = titleMatch ? decodeXmlEntities(titleMatch[1].replace(/\s*-\s*YouTube\s*$/i, "")) : `YouTube Video (${videoId})`;

    const playerMatch = html.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\});/);
    if (!playerMatch) return { title, segments: [] };

    let playerData = null;
    try {
      playerData = JSON.parse(playerMatch[1]);
    } catch (_) {
      return { title, segments: [] };
    }

    const tracks = playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    if (!tracks.length) return { title, segments: [] };

    const preferred =
      tracks.find((t) => /^en(-GB|-US)?$/i.test(t.languageCode) && !t.kind) ||
      tracks.find((t) => /^en/i.test(t.languageCode)) ||
      tracks[0];

    if (!preferred?.baseUrl) return { title, segments: [] };

    const capRes = await fetch(preferred.baseUrl, { timeout: 10000 });
    if (!capRes.ok) return { title, segments: [] };
    const xml = await capRes.text();

    const segments = [];
    const regex = /<text\s+start="([\d.]+)"(?:\s+dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
    let m;
    while ((m = regex.exec(xml)) !== null) {
      const startSec = Number(m[1] || 0);
      const dur = Number(m[2] || 3);
      const text = decodeXmlEntities(m[3]);
      if (text) {
        segments.push({ startSec, endSec: startSec + dur, text });
      }
    }
    return { title, segments };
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
