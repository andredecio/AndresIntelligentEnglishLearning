// functions/lessonStudio/phonologyHelper.js
// Resolves the 3-tier Vocabulary -> Syllables (MODULEID_ARRAY) -> Phonemes (MODULEID_ARRAY) relational tree
// using Firestore `syllables` and `phonemes` collections, JIT-synthesizing any missing syllable MP3 ONCE
// via British RP IPA SSML and returning the enriched CDN-ready subtree for Layer 3.

import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { getPhonemeIDsFromSyllableIPA } from "../helpers/ipaUtils.js";
import { generateAudioAndUpload } from "../helpers/generateAudioAndUpload.js";

function extractStoragePathFromUrl(urlStr, bucketName) {
  if (!urlStr || typeof urlStr !== "string") return null;
  const escaped = bucketName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = urlStr.match(new RegExp(`${escaped}/(.+?)(?:\\?|$)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * Strips leading/trailing slashes, brackets, underscores, quotes, and normalizes ASCII `g` / `:`
 * and syllabic diacritics to canonical IPA so keys across `vocabulary`, `syllables`, and `phonemes`
 * never contain spurious characters.
 */
export function sanitizeIpaNoSlashes(rawIpa) {
  return String(rawIpa || "")
    .trim()
    .replace(/^[/[\s_]+|[/\]\s_]+$/g, "")
    .replace(/[/\\[\]()_'"]/g, "")
    .replace(/g/g, "ɡ")
    .replace(/:/g, "ː")
    .replace(/l̩/g, "əl")
    .replace(/n̩/g, "ən")
    .replace(/m̩/g, "əm")
    .trim();
}

/**
 * Splits a dot/stress-delimited British RP IPA string (sans slashes) into ordered discrete syllable IDs.
 * Example: "enˈdɔː.fɪnz" -> ["en", "dɔː", "fɪnz"]
 */
export function splitCleanIpaToSyllableIds(cleanIpa) {
  const s = sanitizeIpaNoSlashes(cleanIpa);
  if (!s) return [];
  // Treat stress marks, dots, hyphens, slashes, and spaces as syllable boundaries
  return s
    .replace(/[ˈˌ/\-\s]+/g, ".")
    .split(".")
    .map((part) => part.replace(/[.#$[\]()/_'"\\0-9]/g, "").trim())
    .filter(Boolean);
}

/**
 * Resolves all child syllables (`syllables` collection) and grandchild phonemes (`phonemes` collection)
 * for a vocabulary word, JIT-creating any missing syllable docs/MP3s once for global $0.00 reuse.
 *
 * Returns: { cleanIpa, syllableIds, syllableTree }
 */
export async function resolveWordSyllablePhonemeTree({
  rawIpa,
  ttsRespelling = "",
  existingModuleIdArray = null,
  metricsTracker = null
}) {
  const db = getFirestore();
  const bucket = getStorage().bucket();
  const cleanIpa = sanitizeIpaNoSlashes(rawIpa);

  const syllableIds =
    Array.isArray(existingModuleIdArray) && existingModuleIdArray.length > 0
      ? existingModuleIdArray.map((s) => sanitizeIpaNoSlashes(s)).filter(Boolean)
      : splitCleanIpaToSyllableIds(cleanIpa);

  if (!syllableIds.length) {
    return { cleanIpa, syllableIds: [], syllableTree: [] };
  }

  const respellingParts = String(ttsRespelling || "")
    .split(/[\s\-·.]+/)
    .map((x) => x.trim())
    .filter(Boolean);

  // 1. Batch-read all unique syllable docs from Firestore `syllables`
  const uniqueSylIds = [...new Set(syllableIds)];
  const sylRefs = uniqueSylIds.map((id) => db.collection("syllables").doc(id));
  const sylSnaps = await db.getAll(...sylRefs);
  const sylMap = new Map();

  await Promise.all(
    uniqueSylIds.map(async (sylId, idx) => {
      const snap = sylSnaps[idx];
      const existing = snap.exists ? snap.data() || {} : {};
      const parsedPhonemes = getPhonemeIDsFromSyllableIPA(sylId);
      const storedPhonemes = Array.isArray(existing.MODULEID_ARRAY) ? existing.MODULEID_ARRAY.filter(Boolean) : [];
      // Prefer the richer phoneme breakdown so legacy partial docs (e.g. `baɪ` missing `aɪ`) heal automatically
      const phonemeIds = parsedPhonemes.length >= storedPhonemes.length ? parsedPhonemes : storedPhonemes;

      let audioUrl = existing.audioUrl || null;
      let needsWrite = !snap.exists;

      // Verify existing audioUrl actually exists in Storage (heals legacy 404 dead links!)
      if (audioUrl) {
        const sp = extractStoragePathFromUrl(audioUrl, bucket.name);
        if (sp) {
          const [exists] = await bucket.file(sp).exists().catch(() => [false]);
          if (!exists) audioUrl = null;
        }
      }

      if (!audioUrl) {
        const safeHex = Buffer.from(sylId, "utf8").toString("hex").slice(0, 24);
        audioUrl = await generateAudioAndUpload(sylId, sylId, "", `syl_wv_${safeHex}`, "syllable_audio/");
        if (metricsTracker) {
          metricsTracker.ttsChars = (metricsTracker.ttsChars || 0) + sylId.length;
        }
        needsWrite = true;
      }

      if (phonemeIds.length > storedPhonemes.length) {
        needsWrite = true;
      }

      if (needsWrite) {
        const docPayload = {
          MODULEID: sylId,
          MODULETYPE: "SYLLABLE",
          TITLE: sylId,
          IPA: sylId,
          DESCRIPTION: existing.DESCRIPTION || `Audio and details for the English syllable "${sylId}".`,
          normalizedTitle: sylId.toLowerCase(),
          audioUrl: audioUrl || null,
          MODULEID_ARRAY: phonemeIds,
          updatedAt: FieldValue.serverTimestamp()
        };
        if (!snap.exists) {
          docPayload.createdAt = FieldValue.serverTimestamp();
        }
        await db.collection("syllables").doc(sylId).set(docPayload, { merge: true });
      }

      sylMap.set(sylId, {
        id: sylId,
        ipa: sylId,
        audioUrl: audioUrl || null,
        phonemeIds
      });
    })
  );

  // 2. Batch-read all unique grandchild phoneme docs from Firestore `phonemes`
  const allPhonemeIds = [
    ...new Set(
      uniqueSylIds.flatMap((id) => sylMap.get(id)?.phonemeIds || [])
    )
  ];
  const phonemeMap = new Map();
  if (allPhonemeIds.length) {
    const phRefs = allPhonemeIds.map((id) => db.collection("phonemes").doc(id));
    const phSnaps = await db.getAll(...phRefs);
    phSnaps.forEach((snap, i) => {
      const phId = allPhonemeIds[i];
      if (snap.exists) {
        const pd = snap.data() || {};
        phonemeMap.set(phId, {
          id: phId,
          symbol: pd.IPA_SYMBOL || phId,
          title: pd.TITLE || phId,
          category: pd.THEME || "",
          description: pd.DESCRIPTION || "",
          audioUrl: pd.audioUrl || null
        });
      } else {
        phonemeMap.set(phId, {
          id: phId,
          symbol: phId,
          title: phId,
          category: "",
          description: "",
          audioUrl: null
        });
      }
    });
  }

  // 3. Assemble ordered syllable -> phoneme tree (preserving duplicate syllables in order, e.g. "ba.na.na")
  const syllableTree = syllableIds.map((sylId) => {
    const s = sylMap.get(sylId);
    const phIds = s?.phonemeIds || [];
    return {
      id: sylId,
      ipa: sylId,
      audioUrl: s?.audioUrl || null,
      phonemeIds: phIds,
      phonemes: phIds.map((pid) => phonemeMap.get(pid) || { id: pid, symbol: pid, title: pid, category: "", description: "", audioUrl: null })
    };
  });

  return {
    cleanIpa,
    syllableIds,
    syllableTree
  };
}
