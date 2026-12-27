// functions/lessonStudio/wordClearing.js
// Avatar-Guided Recursive Word-Clearing (Depth <= 4)
// - $0.00 Default Tier: Global shared `vocabulary/{lowercaseWord}` cache + deterministic morphological fallback
// - Opt-In Paid AI Tier: Live uncached lookup & 3-sentence meaning evaluation ONLY when
//   lesson.advancedAi.enabled === true && lesson.advancedAi.wordClearingAiEnabled !== false,
//   strictly billed against the lesson's Hard Spend Cap via billingService.js.

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { regionalFunctions } from "../config.js";
import { GEMINI_MODELS, generateStructuredJson } from "../helpers/gemini.js";
import { sanitizeIpaNoSlashes, splitCleanIpaToSyllableIds } from "./phonologyHelper.js";
import { getPhonemeIDsFromSyllableIPA } from "../helpers/ipaUtils.js";
import { generateAudioAndUpload } from "../helpers/generateAudioAndUpload.js";
import {
  getPricing,
  estimateOperationCost,
  reserveLessonAiSpend,
  reconcileLessonAiSpend,
  refundLessonAiSpend
} from "../helpers/billingService.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

export const MAX_WORD_CLEARING_DEPTH = 4;

const COMMON_PREFIXES = ["un", "re", "pre", "dis", "mis", "non", "over", "under", "sub", "inter", "trans", "anti", "auto", "bi", "co", "de", "en", "ex", "in", "im", "mid", "out", "post", "semi", "super"];
const COMMON_SUFFIXES = ["tion", "sion", "ment", "ness", "able", "ible", "ful", "less", "ous", "ive", "ing", "ed", "er", "est", "ly", "al", "ic", "ity", "ize", "ise", "en", "s", "es"];

export function normalizeWordClearingToken(raw) {
  return String(raw || "")
    .toLowerCase()
    .trim()
    .replace(/^[^a-z]+|[^a-z-]+$/g, "")
    .slice(0, 48);
}

export function clampClearingDepth(depth) {
  const n = Math.floor(Number(depth || 1));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(MAX_WORD_CLEARING_DEPTH, n);
}

export function deriveHeuristicComponents(word) {
  const clean = normalizeWordClearingToken(word);
  if (!clean) return { prefix: null, root: "", infix: null, suffix: null };
  let rem = clean;
  let prefix = null;
  let suffix = null;
  for (const p of COMMON_PREFIXES) {
    if (rem.length > p.length + 2 && rem.startsWith(p)) {
      prefix = p;
      rem = rem.slice(p.length);
      break;
    }
  }
  for (const s of COMMON_SUFFIXES) {
    if (rem.length > s.length + 2 && rem.endsWith(s)) {
      suffix = s;
      rem = rem.slice(0, rem.length - s.length);
      break;
    }
  }
  return { prefix, root: rem || clean, infix: null, suffix };
}

const RP_VOWEL_TOKENS = [
  "aɪə", "aʊə", "eɪə", "ɔɪə", "əʊə",
  "ɪə", "eə", "ʊə", "eɪ", "aɪ", "ɔɪ", "əʊ", "aʊ",
  "iː", "ɑː", "ɔː", "uː", "ɜː",
  "ɪ", "e", "æ", "ʌ", "ɒ", "ʊ", "ə", "i", "u"
];

const RP_VALID_ONSETS = new Set([
  "p", "b", "t", "d", "k", "ɡ", "f", "v", "θ", "ð", "s", "z", "ʃ", "ʒ", "h", "m", "n", "l", "r", "j", "w", "tʃ", "dʒ",
  "pl", "pr", "pj", "bl", "br", "bj", "tr", "tw", "tj", "dr", "dw", "dj", "kl", "kr", "kw", "kj", "ɡl", "ɡr", "ɡw", "ɡj",
  "fl", "fr", "fj", "vj", "θr", "θw", "θj", "sp", "st", "sk", "sm", "sn", "sl", "sw", "sj", "sf", "ʃr", "hj", "mj", "nj", "lj",
  "spl", "spr", "spj", "str", "stj", "skl", "skr", "skw", "skj"
]);

function normalizeExternalRpIpa(rawIpa) {
  let s = String(rawIpa || "").trim();
  if (!s) return "";
  s = s
    .replace(/^[/[\s]+|[/\]\s]+$/g, "")
    .replace(/\(ɹ\)|\(r\)/g, "")
    .replace(/ɹ/g, "r")
    .replace(/ɫ/g, "l")
    .replace(/ɐ/g, "ʌ")
    .replace(/ɘ/g, "ə")
    .replace(/ɝ/g, "ɜː")
    .replace(/ɚ/g, "ə")
    .replace(/oʊ/g, "əʊ")
    .replace(/ɑ(?!ː)/g, "ɒ")
    .replace(/ɛ/g, "e")
    .replace(/a(?!ɪ|ʊ|ː)/g, "æ")
    .replace(/g/g, "ɡ")
    .replace(/:/g, "ː")
    .replace(/[()_'"\\]/g, "")
    .trim();
  return s;
}

const ARPABET_TO_IPA = {
  AA: "ɑː", AE: "æ", AH0: "ə", AH: "ʌ", AO: "ɔː", AW: "aʊ", AY: "aɪ",
  EH: "e", ER0: "ə", ER: "ɜː", EY: "eɪ", IH: "ɪ", IY0: "i", IY: "iː",
  OW: "əʊ", OY: "ɔɪ", UH: "ʊ", UW: "uː",
  B: "b", CH: "tʃ", D: "d", DH: "ð", F: "f", G: "ɡ", HH: "h", JH: "dʒ",
  K: "k", L: "l", M: "m", N: "n", NG: "ŋ", P: "p", R: "r", S: "s",
  SH: "ʃ", T: "t", TH: "θ", V: "v", W: "w", Y: "j", Z: "z", ZH: "ʒ"
};

/**
 * Converts CMUdict ARPAbet (e.g. "W EH1 T L AE0 N D Z") into clean syllable-dot IPA ("ˈwet.lændz")
 * using exact symbols from `phonemeData.js` and the Maximal Onset Principle.
 */
export function arpabetToCleanIpa(arpabetStr) {
  const tokens = String(arpabetStr || "").trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return "";
  const ipaPhones = [];
  let primaryStressVowelPos = -1;
  let vowelCount = 0;

  for (const rawTok of tokens) {
    const m = rawTok.match(/^([A-Z]+)([012])?$/);
    if (!m) continue;
    const base = m[1];
    const stress = m[2] || "";
    const mapped = (stress === "0" && ARPABET_TO_IPA[`${base}0`]) || ARPABET_TO_IPA[base];
    if (!mapped) continue;
    if (stress) {
      if (stress === "1" && primaryStressVowelPos < 0) primaryStressVowelPos = vowelCount;
      vowelCount++;
    }
    ipaPhones.push(mapped);
  }
  if (!ipaPhones.length) return "";
  const syls = splitIpaIntoTrueSyllables(ipaPhones.join(""));
  if (!syls.length) return ipaPhones.join("");
  if (syls.length > 1 && primaryStressVowelPos >= 0 && primaryStressVowelPos < syls.length) {
    syls[primaryStressVowelPos] = `ˈ${syls[primaryStressVowelPos]}`;
  }
  return syls.join(".");
}

async function fetchDatamuseIpa(word) {
  const clean = normalizeWordClearingToken(word);
  if (!clean) return "";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch(`https://api.datamuse.com/words?sp=${encodeURIComponent(clean)}&md=r&ipa=1&max=3`, {
      signal: ctrl.signal
    });
    if (!res.ok) return "";
    const arr = await res.json();
    if (!Array.isArray(arr) || !arr.length) return "";
    const match = arr.find((it) => String(it?.word || "").toLowerCase() === clean) || null;
    if (!match || !Array.isArray(match.tags)) return "";
    const pronTag = match.tags.find((t) => String(t).startsWith("pron:"));
    if (pronTag) {
      const ipaFromArpa = arpabetToCleanIpa(String(pronTag).slice(5));
      if (ipaFromArpa) return ipaFromArpa;
    }
    return "";
  } catch (_) {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deterministic $0.00 offline English grapheme-to-phoneme fallback so NO valid English word
 * ever opens without interactive Syllables & Phonemes even if external dictionaries lack IPA.
 */
export function deriveDeterministicEnglishIpa(word) {
  const clean = normalizeWordClearingToken(word).replace(/-/g, "");
  if (!clean) return "";
  const digraphRules = [
    ["tion", "ʃən"], ["sion", "ʒən"], ["igh", "aɪ"], ["tch", "tʃ"], ["dge", "dʒ"],
    ["ch", "tʃ"], ["sh", "ʃ"], ["th", "θ"], ["ng", "ŋ"], ["ph", "f"], ["ck", "k"], ["wh", "w"], ["qu", "kw"],
    ["ee", "iː"], ["ea", "iː"], ["oo", "uː"], ["ai", "eɪ"], ["ay", "eɪ"], ["oa", "əʊ"],
    ["ou", "aʊ"], ["ow", "aʊ"], ["oi", "ɔɪ"], ["oy", "ɔɪ"], ["aw", "ɔː"], ["au", "ɔː"],
    ["ar", "ɑː"], ["or", "ɔː"], ["er", "ɜː"], ["ir", "ɜː"], ["ur", "ɜː"]
  ];
  const singleMap = {
    a: "æ", b: "b", c: "k", d: "d", e: "e", f: "f", g: "ɡ", h: "h", i: "ɪ", j: "dʒ",
    k: "k", l: "l", m: "m", n: "n", o: "ɒ", p: "p", q: "k", r: "r", s: "s", t: "t",
    u: "ʌ", v: "v", w: "w", x: "ks", y: "i", z: "z"
  };
  let out = "";
  let i = 0;
  while (i < clean.length) {
    // Silent final 'e' on multi-letter words (e.g. "lake", "home")
    if (i === clean.length - 1 && clean[i] === "e" && clean.length > 3 && /[aeiouy]/.test(clean.slice(0, -1))) {
      break;
    }
    let matched = false;
    for (const [pat, rep] of digraphRules) {
      if (clean.startsWith(pat, i)) {
        out += rep;
        i += pat.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const ch = clean[i];
    // Collapse doubled consonants (e.g. "tt" -> "t", "ss" -> "s")
    if (i + 1 < clean.length && clean[i + 1] === ch && !"aeiouy".includes(ch)) {
      i++;
      continue;
    }
    // Plural/3rd-person -s after voiced sound -> /z/
    if (i === clean.length - 1 && ch === "s" && clean.length > 2 && /[bdɡlmnrvzaeiouy]$/.test(clean.slice(0, -1))) {
      out += "z";
    } else if (ch === "y" && i === 0) {
      out += "j";
    } else {
      out += singleMap[ch] || "";
    }
    i++;
  }
  const syls = splitIpaIntoTrueSyllables(out);
  return syls.length ? syls.join(".") : out;
}

/**
 * Splits a British RP IPA string into accurate phonological syllables:
 * 1. Respects explicit stress/dot boundaries (ˈ, ˌ, .)
 * 2. Within any multi-vowel chunk that lacks explicit dots (e.g. "stɪəri" in "mɪˈstɪəɹi.əs"),
 *    splits cleanly between vowel nuclei using English Maximal Onset Principle!
 * Example: "/mɪˈstɪəɹi.əs/" -> ["mɪ", "stɪə", "ri", "əs"]
 */
export function splitIpaIntoTrueSyllables(rawIpa) {
  const norm = normalizeExternalRpIpa(rawIpa);
  if (!norm) return [];
  const roughChunks = splitCleanIpaToSyllableIds(norm);
  const finalSyls = [];

  for (const chunk of roughChunks) {
    const tokens = getPhonemeIDsFromSyllableIPA(chunk);
    if (!tokens.length) {
      if (chunk) finalSyls.push(chunk);
      continue;
    }
    const vowelIndices = [];
    tokens.forEach((tok, idx) => {
      if (RP_VOWEL_TOKENS.includes(tok)) vowelIndices.push(idx);
    });
    if (vowelIndices.length <= 1) {
      finalSyls.push(tokens.join(""));
      continue;
    }
    // Split between consecutive vowel nuclei using Maximal Onset Principle
    const cuts = [0];
    for (let k = 0; k < vowelIndices.length - 1; k++) {
      const v1 = vowelIndices[k];
      const v2 = vowelIndices[k + 1];
      const cluster = tokens.slice(v1 + 1, v2);
      if (cluster.length === 0) {
        cuts.push(v2);
      } else {
        // Find longest valid English onset at the right edge of the consonant cluster
        let onsetStart = v2;
        for (let sIdx = 0; sIdx < cluster.length; sIdx++) {
          const cand = cluster.slice(sIdx).join("");
          if (RP_VALID_ONSETS.has(cand)) {
            onsetStart = v1 + 1 + sIdx;
            break;
          }
        }
        cuts.push(onsetStart);
      }
    }
    cuts.push(tokens.length);
    for (let c = 0; c < cuts.length - 1; c++) {
      const part = tokens.slice(cuts[c], cuts[c + 1]).join("");
      if (part) finalSyls.push(part);
    }
  }
  return finalSyls;
}

async function fetchFreeDictionaryEntry(word) {
  const clean = normalizeWordClearingToken(word);
  if (!clean) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`, {
      signal: ctrl.signal
    });
    if (!res.ok) return null;
    const arr = await res.json();
    if (!Array.isArray(arr) || !arr.length) return null;
    const entry = arr[0] || {};
    const phonetics = Array.isArray(entry.phonetics) ? entry.phonetics : [];
    const ukPh =
      phonetics.find((p) => p?.text && String(p.audio || "").includes("-uk")) ||
      phonetics.find((p) => p?.text && !String(p.audio || "").includes("-us")) ||
      phonetics.find((p) => p?.text) ||
      {};
    const ukAudio =
      phonetics.find((p) => String(p.audio || "").includes("-uk"))?.audio ||
      phonetics.find((p) => p?.audio)?.audio ||
      null;
    const rawIpa = normalizeExternalRpIpa(ukPh.text || entry.phonetic || "");
    const allMeanings = [];
    for (const m of entry.meanings || []) {
      const pos = String(m.partOfSpeech || "word").trim();
      for (const defObj of (m.definitions || []).slice(0, 2)) {
        const defText = String(defObj?.definition || "").trim();
        if (!defText) continue;
        allMeanings.push({
          pos,
          definition: defText,
          example: String(defObj?.example || "").trim(),
          isPrimary: allMeanings.length === 0
        });
        if (allMeanings.length >= 4) break;
      }
      if (allMeanings.length >= 4) break;
    }
    if (!rawIpa && !allMeanings.length) return null;
    return {
      ipa: rawIpa,
      pos: allMeanings[0]?.pos || "word",
      definition: allMeanings[0]?.definition || "",
      exampleSentence: allMeanings[0]?.example || "",
      allMeanings,
      audioUrl: ukAudio || null,
      etymologyNote: String(entry.origin || "").trim()
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveCachedSyllableTree(d = {}, word = "") {
  try {
    const rawIpa = normalizeExternalRpIpa(d.ipa || d.IPA || d.phonetic || "");
    let sylIds = Array.isArray(d.MODULEID_ARRAY) && d.MODULEID_ARRAY.length
      ? d.MODULEID_ARRAY.flatMap((x) => splitIpaIntoTrueSyllables(x)).filter(Boolean)
      : rawIpa
        ? splitIpaIntoTrueSyllables(rawIpa)
        : [];
    if (!sylIds.length) return [];
    const uniqueSylIds = [...new Set(sylIds)];

    const sylMap = new Map();
    if (uniqueSylIds.length) {
      const sylSnaps = await db.getAll(...uniqueSylIds.map((id) => db.collection("syllables").doc(id)));
      const missingForSynth = [];
      sylSnaps.forEach((snap, idx) => {
        const sid = uniqueSylIds[idx];
        const sd = snap.exists ? snap.data() || {} : {};
        const parsedPh = getPhonemeIDsFromSyllableIPA(sid);
        const storedPh = Array.isArray(sd.MODULEID_ARRAY) ? sd.MODULEID_ARRAY.filter(Boolean) : [];
        const phIds = parsedPh.length >= storedPh.length ? parsedPh : storedPh;
        const audioUrl = sd.audioUrl || sd.AUDIOURL || null;
        sylMap.set(sid, {
          id: sid,
          ipa: sid,
          audioUrl,
          phonemeIds: phIds
        });
        if (!audioUrl && sid.length <= 16 && missingForSynth.length < 8) {
          missingForSynth.push({ sid, phIds, existed: snap.exists, existingDesc: sd.DESCRIPTION || "" });
        }
      });

      // JIT-synthesize any missing syllable ONCE via true British RP IPA SSML (en-GB-Wavenet-A)
      // and cache permanently in Firestore `syllables/{sid}` (~$0.00006 once forever, identical voice to phonemes!).
      if (missingForSynth.length) {
        await Promise.all(
          missingForSynth.map(async ({ sid, phIds, existed, existingDesc }) => {
            try {
              const safeHex = Buffer.from(sid, "utf8").toString("hex").slice(0, 24);
              const newUrl = await generateAudioAndUpload(sid, sid, "", `syl_wv_${safeHex}`, "syllable_audio/");
              if (!newUrl) return;
              const entry = sylMap.get(sid);
              if (entry) entry.audioUrl = newUrl;
              const docPayload = {
                MODULEID: sid,
                MODULETYPE: "SYLLABLE",
                TITLE: sid,
                IPA: sid,
                DESCRIPTION: existingDesc || `Audio and details for the English syllable "${sid}".`,
                normalizedTitle: sid.toLowerCase(),
                audioUrl: newUrl,
                MODULEID_ARRAY: phIds,
                updatedAt: FieldValue.serverTimestamp()
              };
              if (!existed) docPayload.createdAt = FieldValue.serverTimestamp();
              await db.collection("syllables").doc(sid).set(docPayload, { merge: true }).catch(() => {});
            } catch (err) {
              functions.logger.warn(`JIT syllable IPA TTS failed for "${sid}":`, err?.message || err);
            }
          })
        );
      }
    }

    const allPhIds = [...new Set(uniqueSylIds.flatMap((id) => sylMap.get(id)?.phonemeIds || []))];
    const phMap = new Map();
    if (allPhIds.length) {
      const phSnaps = await db.getAll(...allPhIds.map((id) => db.collection("phonemes").doc(id)));
      phSnaps.forEach((snap, idx) => {
        const pid = allPhIds[idx];
        const pd = snap.exists ? snap.data() || {} : {};
        phMap.set(pid, {
          id: pid,
          symbol: pd.IPA_SYMBOL || pid,
          title: pd.TITLE || pid,
          category: pd.THEME || "",
          description: pd.DESCRIPTION || "",
          audioUrl: pd.audioUrl || null
        });
      });
    }

    return sylIds.map((sid) => {
      const s = sylMap.get(sid) || { id: sid, ipa: sid, audioUrl: null, phonemeIds: [] };
      const phIds = s.phonemeIds || [];
      return {
        id: sid,
        ipa: sid,
        audioUrl: s.audioUrl || null,
        phonemeIds: phIds,
        phonemes: phIds.map((pid) => phMap.get(pid) || { id: pid, symbol: pid, title: pid, category: "", description: "", audioUrl: null })
      };
    });
  } catch (_) {
    return [];
  }
}

const NON_VISUAL_FUNCTION_WORDS = new Set([
  "a", "an", "the", "i", "you", "he", "she", "it", "we", "they", "me", "him", "her", "us", "them",
  "my", "your", "his", "its", "our", "their", "mine", "yours", "hers", "ours", "theirs",
  "this", "that", "these", "those", "am", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "shall", "should", "can", "could", "may", "might", "must",
  "and", "or", "but", "nor", "so", "yet", "for", "of", "in", "on", "at", "to", "from", "by", "with", "about", "into",
  "through", "during", "before", "after", "above", "below", "between", "under", "over", "again", "further", "then", "once",
  "here", "there", "when", "where", "why", "how", "all", "any", "both", "each", "few", "more", "most", "other", "some", "such",
  "no", "not", "only", "own", "same", "than", "too", "very", "just", "because", "although", "however", "therefore", "while",
  "if", "unless", "until", "since", "whether", "though", "also", "either", "neither", "yes", "please", "sorry", "thank"
]);

const ART_OR_DIAGRAM_WORDS = new Set([
  "painting", "drawing", "sketch", "diagram", "illustration", "cartoon", "portrait",
  "chart", "graph", "map", "poster", "comic", "mural", "fresco", "watercolor", "watercolour",
  "blueprint", "schematic", "icon", "logo", "flag", "emblem", "symbol"
]);

const WIKI_BLOCKED_FILENAME_RE = /(\.svg$|flag_of_|coat_of_arms|map_of_|locator_map|blank_map|wiktionary|wiki-logo|commons-logo|question_book|ambox|padlock|edit-clear|stub|icon\.png$|symbol|diagram|chart|graph|schematic|profile\.png$|cross[_-]?section|anatomy|outline|vector|drawing|illustration|sketch|engraving|woodcut|etching|lithograph|painting|portrait_of_|statue_of_)/i;

function isRealPhotoUrl(url, allowArt) {
  if (!url || !/^https:\/\//i.test(url)) return false;
  let fileName = "";
  try { fileName = decodeURIComponent(new URL(url).pathname.split("/").pop() || ""); } catch (_) {}
  if (!fileName) return false;
  if (/\.svg$/i.test(fileName)) return false;
  if (!allowArt) {
    // Strictly prefer real photographic JPEGs over PNG diagrams/drawings
    if (!/\.jpe?g$/i.test(fileName)) return false;
    if (WIKI_BLOCKED_FILENAME_RE.test(fileName)) return false;
  } else {
    if (/(flag_of_|coat_of_arms|wiktionary|wiki-logo|commons-logo|question_book|ambox|padlock|edit-clear|stub)/i.test(fileName)) return false;
  }
  return true;
}

function upgradeWikimediaThumbTo640(rawUrl, origWidth = 640) {
  let u = String(rawUrl || "").trim();
  if (u.startsWith("//")) u = `https:${u}`;
  if (!/^https:\/\//i.test(u)) return "";
  if (origWidth >= 640 && /\/\d+px-/.test(u)) {
    return u.replace(/\/\d+px-/, "/640px-");
  }
  return u;
}

async function fetchRealJpgFromMediaList(articleTitle, allowArt) {
  if (!articleTitle) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2400);
  try {
    const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(articleTitle)}`, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": "AiLearningEducation/1.1 (https://ailearningeducation.com; support@ailearningeducation.com)"
      }
    });
    if (!res.ok) return null;
    const data = await res.json();
    const items = Array.isArray(data?.items) ? data.items : [];
    for (const item of items) {
      if (item?.type !== "image") continue;
      const srcset = Array.isArray(item.srcset) ? item.srcset : [];
      const bestSrc = srcset[srcset.length - 1]?.src || srcset[0]?.src || "";
      const fullUrl = upgradeWikimediaThumbTo640(bestSrc, 1000);
      if (isRealPhotoUrl(fullUrl, allowArt)) {
        return fullUrl;
      }
    }
  } catch (_) {
    // Non-fatal
  } finally {
    clearTimeout(timer);
  }
  return null;
}

/**
 * Fetches a clean, open-license $0.00 Wikimedia/Wikipedia REAL PHOTOGRAPH for a concrete English word.
 * Strictly prioritizes real JPEG photography and rejects diagrams/drawings/illustrations unless the word
 * itself refers to art or diagrams (e.g. "painting", "drawing", "diagram").
 * Stored ONLY in `wikiImageUrl` (secondary fallback) — NEVER overwriting primary Vertex/Gemini `imageUrl`.
 */
export async function fetchSafeWikipediaImage(word) {
  const clean = normalizeWordClearingToken(word);
  if (!clean || clean.length < 3 || NON_VISUAL_FUNCTION_WORDS.has(clean)) {
    return null;
  }
  const allowArt = ART_OR_DIAGRAM_WORDS.has(clean);
  const candidates = candidateStemLookups(clean).slice(0, 2);
  for (const term of candidates) {
    if (!term || term.length < 3 || NON_VISUAL_FUNCTION_WORDS.has(term)) continue;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2400);
    try {
      const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(term)}`, {
        signal: ctrl.signal,
        headers: {
          "User-Agent": "AiLearningEducation/1.1 (https://ailearningeducation.com; support@ailearningeducation.com)"
        }
      });
      if (!res.ok) continue;
      const d = await res.json();
      if (!d || d.type === "disambiguation" || d.type === "no-extract") continue;
      const pageUrl = d.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(d.title || term)}`;
      const pageTitle = String(d.title || term).slice(0, 80);

      const rawThumb = d.thumbnail?.source || "";
      const w = Number(d.thumbnail?.width || 0);
      const h = Number(d.thumbnail?.height || 0);
      const origW = Number(d.originalimage?.width || 0);

      if (w >= 160 && h >= 120 && isRealPhotoUrl(rawThumb, allowArt)) {
        return {
          wikiImageUrl: upgradeWikimediaThumbTo640(rawThumb, origW),
          wikiImagePageUrl: pageUrl,
          wikiImageTitle: pageTitle
        };
      }

      // If the lead thumbnail was a diagram/PNG/drawing (like Coastal_marsh_profile.png for "wetlands"),
      // inspect the article's media-list for the first real JPEG photograph instead!
      const mediaJpg = await fetchRealJpgFromMediaList(d.titles?.canonical || d.title || term, allowArt);
      if (mediaJpg) {
        return {
          wikiImageUrl: mediaJpg,
          wikiImagePageUrl: pageUrl,
          wikiImageTitle: pageTitle
        };
      }
    } catch (_) {
      // Non-fatal fallback
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export function formatStoredWordClearing(word, d = {}, source = "vocabulary_cache", syllableTree = []) {
  const def = d.definition || d.DEFINITION || d.DESCRIPTION || `Tap Audio to hear "${word}" and see its pronunciation below.`;
  const sentence = d.exampleSentence || d.sentence || "";
  const allMeanings = Array.isArray(d.allMeanings) && d.allMeanings.length
    ? d.allMeanings
    : [{ pos: d.pos || d.WORD_TYPE || "word", definition: def, example: sentence.replace("_____", word), isPrimary: true }];

  const cleanIpa = normalizeExternalRpIpa(d.ipa || d.IPA || d.phonetic || "");
  const cleanSylDisplay = syllableTree.length
    ? syllableTree.map((s) => s.ipa).join(" · ")
    : (d.syllables || "");

  // Dual-layer image priority: ALWAYS prefer bespoke AI studio art (`IMAGEURL` / `imageUrl`),
  // seamlessly falling back to the $0.00 Wikipedia/Wikimedia photo (`wikiImageUrl`) when AI art isn't built yet.
  const primaryImageUrl = d.IMAGEURL || d.imageUrl || null;
  const wikiImageUrl = d.wikiImageUrl || null;
  const effectiveImageUrl = primaryImageUrl || wikiImageUrl || null;

  return {
    word,
    ipa: cleanIpa,
    pos: d.pos || d.WORD_TYPE || allMeanings[0]?.pos || "word",
    syllables: cleanSylDisplay,
    syllableTree: Array.isArray(syllableTree) ? syllableTree : [],
    definition: def,
    sentence,
    tip: d.tip || "",
    originLanguage: d.originLanguage || "English",
    etymologyNote: d.etymologyNote || "",
    components: d.components && typeof d.components === "object"
      ? d.components
      : deriveHeuristicComponents(word),
    allMeanings,
    imageUrl: effectiveImageUrl,
    primaryImageUrl,
    wikiImageUrl,
    imageSource: primaryImageUrl ? "ai_studio" : (wikiImageUrl ? "wikipedia" : null),
    audioUrl: d.audioUrl || d.AUDIOURL || d.ukAudioUrl || null,
    source
  };
}

const BUILTIN_FOUNDATION_WORDS = {
  a: { ipa: "ə", pos: "article", syllables: "a", definition: "Used before a singular noun to mean 'one' (for example: a book, a student).", exampleSentence: "I am _____ student.", originLanguage: "Old English", etymologyNote: "Shortened form of Old English 'ān' (meaning 'one')." },
  i: { ipa: "aɪ", pos: "pronoun", syllables: "I", definition: "The word you use to talk about yourself as the subject of a sentence.", exampleSentence: "_____ am happy to meet you.", originLanguage: "Old English", etymologyNote: "From Old English 'ic', always written with a capital letter 'I'." },
  the: { ipa: "ðə", pos: "article", syllables: "the", definition: "Used before a noun to point to a specific person or thing.", exampleSentence: "_____ teacher is in the classroom.", originLanguage: "Old English" },
  am: { ipa: "æm", pos: "verb", syllables: "am", definition: "Present tense of 'be' used with 'I'.", exampleSentence: "I _____ a student.", originLanguage: "Old English" },
  is: { ipa: "ɪz", pos: "verb", syllables: "is", definition: "Present tense of 'be' used with 'he', 'she', 'it', or a singular noun.", exampleSentence: "He _____ my brother.", originLanguage: "Old English" },
  are: { ipa: "ɑː", pos: "verb", syllables: "are", definition: "Present tense of 'be' used with 'you', 'we', 'they', or plural nouns.", exampleSentence: "They _____ my friends.", originLanguage: "Old English" },
  was: { ipa: "wɒz", pos: "verb", syllables: "was", definition: "Past tense of 'be' used with 'I', 'he', 'she', or 'it'.", exampleSentence: "She _____ at home yesterday.", originLanguage: "Old English" },
  were: { ipa: "wɜː", pos: "verb", syllables: "were", definition: "Past tense of 'be' used with 'you', 'we', or 'they'.", exampleSentence: "We _____ happy to help.", originLanguage: "Old English" },
  be: { ipa: "biː", pos: "verb", syllables: "be", definition: "To exist, happen, or have a certain state or identity.", exampleSentence: "I want to _____ a teacher.", originLanguage: "Old English" },
  my: { ipa: "maɪ", pos: "determiner", syllables: "my", definition: "Belonging to me.", exampleSentence: "This is _____ book.", originLanguage: "Old English" },
  your: { ipa: "jɔː", pos: "determiner", syllables: "your", definition: "Belonging to you.", exampleSentence: "What is _____ name?", originLanguage: "Old English" },
  his: { ipa: "hɪz", pos: "determiner", syllables: "his", definition: "Belonging to a man or boy.", exampleSentence: "That is _____ sister.", originLanguage: "Old English" },
  her: { ipa: "hɜː", pos: "determiner", syllables: "her", definition: "Belonging to a woman or girl.", exampleSentence: "_____ bag is blue.", originLanguage: "Old English" },
  its: { ipa: "ɪts", pos: "determiner", syllables: "its", definition: "Belonging to an animal or thing.", exampleSentence: "The dog wagged _____ tail.", originLanguage: "English" },
  our: { ipa: "aʊə", pos: "determiner", syllables: "our", definition: "Belonging to us.", exampleSentence: "_____ class starts at nine.", originLanguage: "Old English" },
  their: { ipa: "ðeə", pos: "determiner", syllables: "their", definition: "Belonging to them.", exampleSentence: "_____ house is near the park.", originLanguage: "Old Norse" },
  this: { ipa: "ðɪs", pos: "determiner", syllables: "this", definition: "Used to point to one person or thing close to you.", exampleSentence: "_____ is my friend Anna.", originLanguage: "Old English" },
  that: { ipa: "ðæt", pos: "determiner", syllables: "that", definition: "Used to point to one person or thing further away.", exampleSentence: "_____ building is our school.", originLanguage: "Old English" },
  these: { ipa: "ðiːz", pos: "determiner", syllables: "these", definition: "Plural of 'this' — things or people close to you.", exampleSentence: "_____ books are very useful.", originLanguage: "Old English" },
  those: { ipa: "ðəʊz", pos: "determiner", syllables: "those", definition: "Plural of 'that' — things or people further away.", exampleSentence: "_____ students are in Class B.", originLanguage: "Old English" },
  brother: { ipa: "ˈbrʌð.ə", pos: "noun", syllables: "broth·er", definition: "A boy or man who has the same parents as you.", exampleSentence: "He is my _____.", originLanguage: "Old English", etymologyNote: "From Old English 'brōþor', related to Latin 'frāter'." },
  sister: { ipa: "ˈsɪs.tə", pos: "noun", syllables: "sis·ter", definition: "A girl or woman who has the same parents as you.", exampleSentence: "My _____ lives in London.", originLanguage: "Old English" },
  mother: { ipa: "ˈmʌð.ə", pos: "noun", syllables: "moth·er", definition: "A female parent.", exampleSentence: "My _____ is a kind teacher.", originLanguage: "Old English" },
  father: { ipa: "ˈfɑː.ðə", pos: "noun", syllables: "fa·ther", definition: "A male parent.", exampleSentence: "My _____ works in an office.", originLanguage: "Old English" },
  family: { ipa: "ˈfæm.əl.i", pos: "noun", syllables: "fam·i·ly", definition: "Parents, children, and close relatives.", exampleSentence: "I love spending time with my _____.", originLanguage: "Latin" },
  from: { ipa: "frɒm", pos: "preposition", syllables: "from", definition: "Shows the place where someone or something starts or comes.", exampleSentence: "She is _____ Thailand.", originLanguage: "Old English" },
  live: { ipa: "lɪv", pos: "verb", syllables: "live", definition: "To have your home in a particular place.", exampleSentence: "We _____ in a quiet town.", originLanguage: "Old English" },
  like: { ipa: "laɪk", pos: "verb", syllables: "like", definition: "To enjoy or think something or someone is pleasant.", exampleSentence: "I _____ learning English.", originLanguage: "Old English" },
  love: { ipa: "lʌv", pos: "verb", syllables: "love", definition: "To care deeply for someone or enjoy something very much.", exampleSentence: "They _____ reading stories.", originLanguage: "Old English" },
  meet: { ipa: "miːt", pos: "verb", syllables: "meet", definition: "To see and speak with someone for the first time or by arrangement.", exampleSentence: "Nice to _____ you!", originLanguage: "Old English" },
  nice: { ipa: "naɪs", pos: "adjective", syllables: "nice", definition: "Pleasant, kind, or enjoyable.", exampleSentence: "It is very _____ to see you.", originLanguage: "Old French" },
  good: { ipa: "ɡʊd", pos: "adjective", syllables: "good", definition: "Of high quality, pleasant, or helpful.", exampleSentence: "_____ morning, everyone!", originLanguage: "Old English" },
  yes: { ipa: "jes", pos: "adverb", syllables: "yes", definition: "Used to agree or say that something is true.", exampleSentence: "_____, I understand.", originLanguage: "Old English" },
  no: { ipa: "nəʊ", pos: "adverb", syllables: "no", definition: "Used to say that something is not true or to refuse politely.", exampleSentence: "_____, thank you.", originLanguage: "Old English" },
  not: { ipa: "nɒt", pos: "adverb", syllables: "not", definition: "Used to make a verb or statement negative.", exampleSentence: "It is _____ raining today.", originLanguage: "Old English" },
  and: { ipa: "ænd", pos: "conjunction", syllables: "and", definition: "Used to join two words, ideas, or sentences together.", exampleSentence: "Anna _____ Tom are students.", originLanguage: "Old English" },
  or: { ipa: "ɔː", pos: "conjunction", syllables: "or", definition: "Used to show a choice between two or more things.", exampleSentence: "Would you like tea _____ coffee?", originLanguage: "Old English" },
  but: { ipa: "bʌt", pos: "conjunction", syllables: "but", definition: "Used to introduce a contrast or a different idea.", exampleSentence: "The lesson is short _____ helpful.", originLanguage: "Old English" },
  in: { ipa: "ɪn", pos: "preposition", syllables: "in", definition: "Inside a place, area, or period of time.", exampleSentence: "The students are _____ the room.", originLanguage: "Old English" },
  on: { ipa: "ɒn", pos: "preposition", syllables: "on", definition: "Resting on top of a surface, or used with days.", exampleSentence: "The notebook is _____ the desk.", originLanguage: "Old English" },
  at: { ipa: "æt", pos: "preposition", syllables: "at", definition: "Shows an exact place or exact clock time.", exampleSentence: "Class starts _____ nine o'clock.", originLanguage: "Old English" },
  to: { ipa: "tuː", pos: "preposition", syllables: "to", definition: "Shows movement toward a place or introduces an infinitive verb.", exampleSentence: "I walk _____ school every day.", originLanguage: "Old English" },
  for: { ipa: "fɔː", pos: "preposition", syllables: "for", definition: "Intended to be given to or used by someone, or for a purpose.", exampleSentence: "This gift is _____ you.", originLanguage: "Old English" },
  of: { ipa: "ɒv", pos: "preposition", syllables: "of", definition: "Shows belonging, connection, or what something is made of.", exampleSentence: "A cup _____ warm tea.", originLanguage: "Old English" },
  with: { ipa: "wɪð", pos: "preposition", syllables: "with", definition: "Together alongside someone or using something.", exampleSentence: "I study _____ my friend.", originLanguage: "Old English" },
  have: { ipa: "hæv", pos: "verb", syllables: "have", definition: "To own, hold, or experience something.", exampleSentence: "I _____ two sisters.", originLanguage: "Old English" },
  has: { ipa: "hæz", pos: "verb", syllables: "has", definition: "Form of 'have' used with 'he', 'she', 'it', or a singular noun.", exampleSentence: "She _____ a new notebook.", originLanguage: "Old English" },
  do: { ipa: "duː", pos: "verb", syllables: "do", definition: "To perform an action or task; also used to make questions.", exampleSentence: "_____ you speak English?", originLanguage: "Old English" },
  does: { ipa: "dʌz", pos: "verb", syllables: "does", definition: "Form of 'do' used with 'he', 'she', or 'it'.", exampleSentence: "Where _____ he live?", originLanguage: "Old English" },
  can: { ipa: "kæn", pos: "modal verb", syllables: "can", definition: "To be able to do something or have permission.", exampleSentence: "I _____ read this sentence.", originLanguage: "Old English" },
  will: { ipa: "wɪl", pos: "modal verb", syllables: "will", definition: "Used to talk about the future.", exampleSentence: "We _____ practise again tomorrow.", originLanguage: "Old English" },
  here: { ipa: "hɪə", pos: "adverb", syllables: "here", definition: "In or at this place.", exampleSentence: "Please sit _____.", originLanguage: "Old English" },
  there: { ipa: "ðeə", pos: "adverb", syllables: "there", definition: "In or at that place.", exampleSentence: "The library is over _____.", originLanguage: "Old English" },
  what: { ipa: "wɒt", pos: "pronoun", syllables: "what", definition: "Used to ask for information about something.", exampleSentence: "_____ is your favourite colour?", originLanguage: "Old English" },
  who: { ipa: "huː", pos: "pronoun", syllables: "who", definition: "Used to ask about a person.", exampleSentence: "_____ is your teacher?", originLanguage: "Old English" },
  where: { ipa: "weə", pos: "adverb", syllables: "where", definition: "Used to ask about a place.", exampleSentence: "_____ are you from?", originLanguage: "Old English" },
  when: { ipa: "wen", pos: "adverb", syllables: "when", definition: "Used to ask about a time.", exampleSentence: "_____ does the class begin?", originLanguage: "Old English" },
  why: { ipa: "waɪ", pos: "adverb", syllables: "why", definition: "Used to ask for a reason.", exampleSentence: "_____ are you smiling?", originLanguage: "Old English" },
  how: { ipa: "haʊ", pos: "adverb", syllables: "how", definition: "Used to ask about the way something happens or someone's state.", exampleSentence: "_____ are you today?", originLanguage: "Old English" },
  very: { ipa: "ˈver.i", pos: "adverb", syllables: "ver·y", definition: "To a high degree; extremely.", exampleSentence: "Thank you _____ much.", originLanguage: "Old French" },
  much: { ipa: "mʌtʃ", pos: "determiner", syllables: "much", definition: "A large amount of something.", exampleSentence: "I like this lesson very _____.", originLanguage: "Old English" },
  also: { ipa: "ˈɔːl.səʊ", pos: "adverb", syllables: "al·so", definition: "In addition; too.", exampleSentence: "She _____ plays the piano.", originLanguage: "Old English" },
  too: { ipa: "tuː", pos: "adverb", syllables: "too", definition: "As well, or more than is needed.", exampleSentence: "Nice to meet you _____!", originLanguage: "Old English" },
  thank: { ipa: "θæŋk", pos: "verb", syllables: "thank", definition: "To express gratitude to someone.", exampleSentence: "_____ you for your help.", originLanguage: "Old English" },
  please: { ipa: "pliːz", pos: "adverb", syllables: "please", definition: "A polite word used when asking for something.", exampleSentence: "Can you repeat that, _____?", originLanguage: "Old French" },
  sorry: { ipa: "ˈsɒr.i", pos: "adjective", syllables: "sor·ry", definition: "Feeling regret or used politely to apologise.", exampleSentence: "I am _____ I am late.", originLanguage: "Old English" },
  welcome: { ipa: "ˈwel.kəm", pos: "exclamation", syllables: "wel·come", definition: "A friendly greeting when someone arrives.", exampleSentence: "_____ to our English lesson!", originLanguage: "Old English" },
  morning: { ipa: "ˈmɔː.nɪŋ", pos: "noun", syllables: "morn·ing", definition: "The early part of the day from sunrise until noon.", exampleSentence: "Good _____, class!", originLanguage: "Old English" },
  book: { ipa: "bʊk", pos: "noun", syllables: "book", definition: "Printed or written pages bound together for reading.", exampleSentence: "Open your _____ to page one.", originLanguage: "Old English" },
  class: { ipa: "klɑːs", pos: "noun", syllables: "class", definition: "A group of students who learn together.", exampleSentence: "Our _____ is friendly and helpful.", originLanguage: "Latin" },
  word: { ipa: "wɜːd", pos: "noun", syllables: "word", definition: "A single unit of language with a meaning.", exampleSentence: "Tap any _____ to hear how it sounds.", originLanguage: "Old English" },
  sentence: { ipa: "ˈsen.təns", pos: "noun", syllables: "sen·tence", definition: "A group of words that expresses a complete thought.", exampleSentence: "Write a short _____ using this word.", originLanguage: "Latin" },
  english: { ipa: "ˈɪŋ.ɡlɪʃ", pos: "noun", syllables: "Eng·lish", definition: "The international language spoken in the UK and around the world.", exampleSentence: "We practise _____ every day.", originLanguage: "Old English" },
  work: { ipa: "wɜːk", pos: "verb", syllables: "work", definition: "To do a job or put effort into a task.", exampleSentence: "They _____ together on the project.", originLanguage: "Old English" },
  home: { ipa: "həʊm", pos: "noun", syllables: "home", definition: "The place where you live.", exampleSentence: "I go _____ after school.", originLanguage: "Old English" },
  day: { ipa: "deɪ", pos: "noun", syllables: "day", definition: "A period of twenty-four hours.", exampleSentence: "Have a wonderful _____!", originLanguage: "Old English" },
  today: { ipa: "təˈdeɪ", pos: "adverb", syllables: "to·day", definition: "On this present day.", exampleSentence: "_____ we are learning pronouns.", originLanguage: "Old English" },
  man: { ipa: "mæn", pos: "noun", syllables: "man", definition: "An adult male person.", exampleSentence: "The _____ is reading a newspaper.", originLanguage: "Old English" },
  woman: { ipa: "ˈwʊm.ən", pos: "noun", syllables: "wom·an", definition: "An adult female person.", exampleSentence: "The _____ is our new teacher.", originLanguage: "Old English" },
  boy: { ipa: "bɔɪ", pos: "noun", syllables: "boy", definition: "A male child.", exampleSentence: "The _____ is playing football.", originLanguage: "Middle English" },
  girl: { ipa: "ɡɜːl", pos: "noun", syllables: "girl", definition: "A female child.", exampleSentence: "The _____ likes painting.", originLanguage: "Middle English" },
  people: { ipa: "ˈpiː.pəl", pos: "noun", syllables: "peo·ple", definition: "Men, women, and children as a group.", exampleSentence: "Many _____ enjoy travelling.", originLanguage: "Latin" },
  person: { ipa: "ˈpɜː.sən", pos: "noun", syllables: "per·son", definition: "An individual human being.", exampleSentence: "She is a very kind _____.", originLanguage: "Latin" },
  time: { ipa: "taɪm", pos: "noun", syllables: "time", definition: "Minutes, hours, days, and years passing.", exampleSentence: "What _____ is it now?", originLanguage: "Old English" }
};

function candidateStemLookups(word) {
  const cands = [word];
  if (word.length > 3 && word.endsWith("ies")) cands.push(`${word.slice(0, -3)}y`);
  if (word.length > 3 && word.endsWith("es")) cands.push(word.slice(0, -2));
  if (word.length > 2 && word.endsWith("s") && !word.endsWith("ss")) cands.push(word.slice(0, -1));
  if (word.length > 4 && word.endsWith("ing")) {
    cands.push(word.slice(0, -3));
    cands.push(`${word.slice(0, -3)}e`);
  }
  if (word.length > 3 && word.endsWith("ed")) {
    cands.push(word.slice(0, -2));
    cands.push(word.slice(0, -1));
  }
  return [...new Set(cands)];
}

export const lookupWordClearing = regionalFunctions.https.onCall(async (data, context) => {
  const rawToken = String(data?.word || "").trim();
  const word = normalizeWordClearingToken(rawToken);
  const depth = clampClearingDepth(data?.depth);
  const lessonId = String(data?.lessonId || "").trim();
  const cefrLevel = String(data?.cefrLevel || "B1").toUpperCase();
  const contextSentence = String(data?.contextSentence || "").trim().slice(0, 260);
  const looksProperName = Boolean(data?.isProperName);

  if (!word || word.length < 1) {
    throw new functions.https.HttpsError("invalid-argument", "A valid English word is required.");
  }

  // 1. Always check global `vocabulary` collection first ($0.00 AI cost!), including plural/inflection stems
  let vocabRef = db.collection("vocabulary").doc(word);
  let vocabSnap = await vocabRef.get();
  if (!vocabSnap.exists) {
    for (const stem of candidateStemLookups(word).slice(1)) {
      const stemSnap = await db.collection("vocabulary").doc(stem).get();
      if (stemSnap.exists) {
        vocabSnap = stemSnap;
        break;
      }
    }
  }
  if (vocabSnap.exists) {
    const existing = vocabSnap.data() || {};
    const hasPhonology = Boolean(
      normalizeExternalRpIpa(existing.ipa || existing.IPA || existing.phonetic || "") ||
      (Array.isArray(existing.MODULEID_ARRAY) && existing.MODULEID_ARRAY.length > 0)
    );
    const hasRich = Boolean(
      hasPhonology &&
      (existing.definition || existing.DEFINITION) &&
      Array.isArray(existing.allMeanings) &&
      existing.allMeanings.length > 0 &&
      existing.originLanguage &&
      existing.components
    );
    if (hasRich) {
      let enrichedExisting = existing;
      if (!existing.IMAGEURL && !existing.imageUrl && !existing.wikiImageUrl && !existing.wikiImageCheckedAt) {
        const wikiImg = await fetchSafeWikipediaImage(word);
        const wikiPatch = {
          wikiImageCheckedAt: FieldValue.serverTimestamp(),
          ...(wikiImg ? {
            wikiImageUrl: wikiImg.wikiImageUrl,
            wikiImagePageUrl: wikiImg.wikiImagePageUrl,
            wikiImageTitle: wikiImg.wikiImageTitle
          } : {})
        };
        await vocabSnap.ref.set(wikiPatch, { merge: true }).catch(() => {});
        if (wikiImg) enrichedExisting = { ...existing, ...wikiImg };
      }
      const sylTree = await resolveCachedSyllableTree(enrichedExisting, word);
      return {
        ...formatStoredWordClearing(word, enrichedExisting, "global_vocabulary_cache", sylTree),
        depth,
        aiUsed: false
      };
    }
  }

  // 1b. Built-in $0.00 foundation words (exact or stem match, e.g. 'brother', 'is', 'my', 'a', 'I', 'likes') + proper names
  if (!vocabSnap.exists) {
    let builtinKey = BUILTIN_FOUNDATION_WORDS[word] ? word : null;
    if (!builtinKey) {
      for (const stem of candidateStemLookups(word).slice(1)) {
        if (BUILTIN_FOUNDATION_WORDS[stem]) {
          builtinKey = stem;
          break;
        }
      }
    }
    if (builtinKey) {
      const bw = BUILTIN_FOUNDATION_WORDS[builtinKey];
      const sylTree = await resolveCachedSyllableTree(bw, word);
      return {
        ...formatStoredWordClearing(word === "i" ? "I" : word, bw, "builtin_foundation", sylTree),
        depth,
        aiUsed: false
      };
    }
  }
  if (!vocabSnap.exists && looksProperName) {
    const titled = rawToken.replace(/[^a-zA-Z-]/g, "") || word;
    return {
      ...formatStoredWordClearing(
        titled,
        {
          ipa: "",
          pos: "proper noun",
          definition: `"${titled}" is a proper name (a specific person, place, or brand) rather than a general dictionary word.`,
          exampleSentence: `Hello, my name is ${titled}.`,
          originLanguage: "Proper Name",
          etymologyNote: "Proper nouns always begin with a capital letter in English."
        },
        "proper_noun_fastpath",
        []
      ),
      depth,
      aiUsed: false
    };
  }

  // 1c. Check the 16,646 seeded `vocabulary/{word}-{pos}` entries by TITLE + hydrate real British RP IPA
  //     from $0.00 Free Dictionary API when missing, caching back into `vocabulary/{word}` for 20ms global reuse!
  let seededDocs = [];
  if (!vocabSnap.exists) {
    try {
      const qSnap = await db.collection("vocabulary").where("TITLE", "==", word).limit(4).get();
      if (!qSnap.empty) seededDocs = qSnap.docs.map((doc) => doc.data() || {});
    } catch (_) {}
  }

  // 2. Check whether Opt-In Paid AI Word-Clearing is active for this lesson & signed-in user
  let canUsePaidAi = false;
  if (
    lessonId &&
    context.auth &&
    context.auth.token.firebase?.sign_in_provider !== "anonymous"
  ) {
    const lessonSnap = await db.collection("LESSON").doc(lessonId).get();
    if (lessonSnap.exists) {
      const lesson = lessonSnap.data() || {};
      if (
        lesson.advancedAi?.enabled === true &&
        lesson.advancedAi?.wordClearingAiEnabled !== false &&
        lesson.ownerUid
      ) {
        canUsePaidAi = true;
      }
    }
  }

  if (!canUsePaidAi) {
    const existing = vocabSnap.exists ? vocabSnap.data() || {} : {};
    const seededPrimary = seededDocs[0] || {};
    const seededMeanings = seededDocs
      .filter((s) => s.DESCRIPTION || s.DEFINITION)
      .map((s, idx) => ({
        pos: s.WORD_TYPE || "word",
        definition: s.DESCRIPTION || s.DEFINITION,
        example: "",
        isPrimary: idx === 0
      }));

    let merged = {
      ...seededPrimary,
      ...existing,
      definition: existing.definition || existing.DEFINITION || seededPrimary.DESCRIPTION || "",
      pos: existing.pos || existing.WORD_TYPE || seededPrimary.WORD_TYPE || "word",
      ipa: existing.ipa || existing.IPA || seededPrimary.IPA || "",
      allMeanings: Array.isArray(existing.allMeanings) && existing.allMeanings.length
        ? existing.allMeanings
        : seededMeanings
    };

    // Hydrate real IPA & full dictionary meanings at $0.00 if missing, then cache in Firestore forever!
    let dictHit = null;
    const hadCachedIpa = Boolean(normalizeExternalRpIpa(merged.ipa || merged.IPA || ""));
    if (!merged.ipa || !merged.definition) {
      dictHit = await fetchFreeDictionaryEntry(word);
      if (!dictHit || !dictHit.ipa) {
        for (const stem of candidateStemLookups(word).slice(1)) {
          const stemHit = await fetchFreeDictionaryEntry(stem);
          if (stemHit) {
            if (!dictHit) dictHit = stemHit;
            else if (!dictHit.ipa && stemHit.ipa) dictHit = { ...dictHit, ipa: stemHit.ipa };
            if (dictHit.ipa && dictHit.definition) break;
          }
        }
      }
      if (dictHit) {
        merged = {
          ...merged,
          ipa: merged.ipa || dictHit.ipa || "",
          pos: merged.pos && merged.pos !== "word" ? merged.pos : (dictHit.pos || "word"),
          definition: merged.definition || dictHit.definition || "",
          exampleSentence: merged.exampleSentence || dictHit.exampleSentence || "",
          audioUrl: merged.audioUrl || merged.AUDIOURL || dictHit.audioUrl || null,
          etymologyNote: merged.etymologyNote || dictHit.etymologyNote || "",
          allMeanings: (merged.allMeanings && merged.allMeanings.length) ? merged.allMeanings : (dictHit.allMeanings || [])
        };
      }
    }

    // Secondary $0.00 pronunciation lookup (CMUdict via Datamuse — covers 134,000+ compounds & plurals like "wetlands")
    // followed by deterministic English G2P fallback so EVERY word always has Syllables & Phonemes!
    let hydratedIpa = normalizeExternalRpIpa(merged.ipa || "");
    if (!hydratedIpa) {
      hydratedIpa = await fetchDatamuseIpa(word);
    }
    if (!hydratedIpa) {
      hydratedIpa = deriveDeterministicEnglishIpa(word);
    }
    if (hydratedIpa) {
      merged.ipa = hydratedIpa;
    }

    const sylTree = await resolveCachedSyllableTree(merged, word);

    // Secondary $0.00 real-world Wikipedia photo fallback (stored strictly in `wikiImageUrl`,
    // never overwriting primary Vertex/Gemini `imageUrl` so Lesson Vocabulary authoring still upgrades to bespoke AI art!).
    let wikiImg = null;
    const shouldCheckWiki = !merged.IMAGEURL && !merged.imageUrl && !merged.wikiImageUrl && !merged.wikiImageCheckedAt;
    if (shouldCheckWiki) {
      wikiImg = await fetchSafeWikipediaImage(word);
      if (wikiImg) {
        merged.wikiImageUrl = wikiImg.wikiImageUrl;
        merged.wikiImagePageUrl = wikiImg.wikiImagePageUrl;
        merged.wikiImageTitle = wikiImg.wikiImageTitle;
      }
    }

    // Persist newly hydrated dictionary IPA/meanings/Wikipedia photo (or heal an existing cached doc that lacked IPA) once for $0.00 future lookups
    const shouldPersistCache = (dictHit && !vocabSnap.exists && (merged.ipa || merged.definition)) ||
      (!hadCachedIpa && Boolean(merged.ipa) && sylTree.length > 0) ||
      Boolean(wikiImg);
    if (shouldPersistCache) {
      const sylIds = sylTree.map((s) => s.id).filter(Boolean);
      await vocabRef.set(
        {
          word,
          ipa: merged.ipa || "",
          IPA: merged.ipa || "",
          pos: merged.pos || "word",
          ...(merged.definition ? { definition: merged.definition } : {}),
          ...(merged.exampleSentence ? { exampleSentence: merged.exampleSentence } : {}),
          ...(Array.isArray(merged.allMeanings) && merged.allMeanings.length ? { allMeanings: merged.allMeanings } : {}),
          ...(merged.etymologyNote ? { etymologyNote: merged.etymologyNote } : {}),
          ...(merged.audioUrl ? { audioUrl: merged.audioUrl } : {}),
          ...(wikiImg ? {
            wikiImageUrl: wikiImg.wikiImageUrl,
            wikiImagePageUrl: wikiImg.wikiImagePageUrl,
            wikiImageTitle: wikiImg.wikiImageTitle
          } : {}),
          ...(shouldCheckWiki ? { wikiImageCheckedAt: FieldValue.serverTimestamp() } : {}),
          ...(sylIds.length ? { MODULEID_ARRAY: sylIds } : {}),
          dictionaryCachedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      ).catch(() => {});
    }

    const src = vocabSnap.exists
      ? "global_vocabulary_partial"
      : seededDocs.length
        ? "firestore_16k_dictionary"
        : dictHit
          ? "free_dictionary_cached"
          : "free_cdn_fallback";

    return {
      ...formatStoredWordClearing(word, merged, src, sylTree),
      depth,
      aiUsed: false
    };
  }

  // 3. Opt-In Paid AI lookup billed strictly via reserveLessonAiSpend / reconcileLessonAiSpend
  const pricing = await getPricing();
  const est = estimateOperationCost({ liteInputTokens: 420, liteOutputTokens: 320 }, pricing);
  const hold = await reserveLessonAiSpend(lessonId, Math.max(0.001, est.maxHoldUsd), {
    operation: "word_clearing_lookup",
    studentUid: context.auth.uid,
    word
  });

  try {
    const prompt = `Clear the English word "${word}" for a CEFR ${cefrLevel} learner${contextSentence ? ` in this sentence: "${contextSentence}"` : ""}.
${cefrLevel === "A0" || cefrLevel === "A1" ? "Use warm, simple 5-8 word beginner explanations." : ""}
Return STRICT JSON:
{
  "ipa": string (British RP IPA without slashes, dot-delimited syllables),
  "pos": "noun" | "verb" | "adjective" | "adverb" | "preposition" | "pronoun" | "conjunction" | "phrase",
  "syllables": string,
  "definition": string (clear learner-level definition matching context),
  "exampleSentence": string (one clear example sentence with _____ replacing "${word}"),
  "originLanguage": string,
  "etymologyNote": string (concise root origin explanation, max 20 words),
  "components": { "prefix": string | null, "root": string, "infix": string | null, "suffix": string | null },
  "allMeanings": [{ "pos": string, "definition": string, "example": string, "isPrimary": boolean }]
}`;

    const aiRes = await generateStructuredJson({
      model: GEMINI_MODELS.FLASH_LITE,
      prompt,
      thinkingBudget: 0,
      maxOutputTokens: 520,
      temperature: 0.2
    });

    const m = aiRes.data || {};
    const existing = vocabSnap.exists ? vocabSnap.data() || {} : {};
    const def = String(m.definition || existing.definition || `Meaning of ${word}`).trim();
    const sentence = String(m.exampleSentence || existing.exampleSentence || `We use _____ in this sentence.`).trim();
    const comps = m.components && typeof m.components === "object"
      ? {
          prefix: m.components.prefix ? String(m.components.prefix).trim() : null,
          root: String(m.components.root || word).trim(),
          infix: m.components.infix ? String(m.components.infix).trim() : null,
          suffix: m.components.suffix ? String(m.components.suffix).trim() : null
        }
      : deriveHeuristicComponents(word);
    const allMeanings = Array.isArray(m.allMeanings) && m.allMeanings.length
      ? m.allMeanings.slice(0, 4).map((x, idx) => ({
          pos: String(x?.pos || m.pos || "word").trim(),
          definition: String(x?.definition || def).trim(),
          example: String(x?.example || "").trim(),
          isPrimary: typeof x?.isPrimary === "boolean" ? x.isPrimary : idx === 0
        }))
      : [{ pos: m.pos || "word", definition: def, example: sentence.replace("_____", word), isPrimary: true }];

    const patch = {
      word,
      ipa: sanitizeIpaNoSlashes(m.ipa || existing.ipa || word),
      IPA: sanitizeIpaNoSlashes(m.ipa || existing.ipa || word),
      pos: existing.pos || m.pos || "word",
      WORD_TYPE: existing.WORD_TYPE || m.pos || "word",
      syllables: existing.syllables || m.syllables || word,
      definition: existing.definition || def,
      exampleSentence: existing.exampleSentence || sentence,
      originLanguage: String(m.originLanguage || existing.originLanguage || "English").trim(),
      etymologyNote: String(m.etymologyNote || existing.etymologyNote || "").trim(),
      components: comps,
      allMeanings,
      updatedAt: FieldValue.serverTimestamp()
    };
    const mergedAi = { ...existing, ...patch };
    if (!existing.IMAGEURL && !existing.imageUrl && !existing.wikiImageUrl && !existing.wikiImageCheckedAt) {
      const wikiImg = await fetchSafeWikipediaImage(word);
      patch.wikiImageCheckedAt = FieldValue.serverTimestamp();
      if (wikiImg) {
        patch.wikiImageUrl = wikiImg.wikiImageUrl;
        patch.wikiImagePageUrl = wikiImg.wikiImagePageUrl;
        patch.wikiImageTitle = wikiImg.wikiImageTitle;
        mergedAi.wikiImageUrl = wikiImg.wikiImageUrl;
      }
    }
    const sylTree = await resolveCachedSyllableTree(mergedAi, word);
    const sylIds = sylTree.map((s) => s.id).filter(Boolean);
    if (sylIds.length) {
      patch.MODULEID_ARRAY = sylIds;
    }
    if (!vocabSnap.exists) {
      patch.createdAt = FieldValue.serverTimestamp();
      patch.translations = {};
    }
    await vocabRef.set(patch, { merge: true });

    await reconcileLessonAiSpend(
      lessonId,
      hold.teacherUid,
      hold.holdId,
      { aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata }] },
      { operation: "word_clearing_lookup", studentUid: context.auth.uid, word }
    );

    return {
      ...formatStoredWordClearing(word, { ...existing, ...patch }, "ai_enriched_cached", sylTree),
      depth,
      aiUsed: true
    };
  } catch (err) {
    await refundLessonAiSpend(lessonId, hold.teacherUid, hold.holdId, err.message);
    functions.logger.warn(`lookupWordClearing fallback for "${word}":`, err.message);
    const existing = vocabSnap.exists ? vocabSnap.data() || {} : {};
    const fallbackSylTree = await resolveCachedSyllableTree(existing, word);
    return {
      ...formatStoredWordClearing(word, existing, "fallback_after_error", fallbackSylTree),
      depth,
      aiUsed: false
    };
  }
});

export const evaluateWordClearingSentence = regionalFunctions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError("unauthenticated", "Please sign in with Google to check sentences with AI.");
  }

  const lessonId = String(data?.lessonId || "").trim();
  const word = normalizeWordClearingToken(data?.word);
  const meaning = String(data?.meaning || "").trim().slice(0, 220);
  const sentences = Array.isArray(data?.sentences)
    ? data.sentences.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 3)
    : [];

  if (!lessonId || !word || sentences.length === 0) {
    throw new functions.https.HttpsError("invalid-argument", "lessonId, word, and at least 1 sentence are required.");
  }

  const lessonSnap = await db.collection("LESSON").doc(lessonId).get();
  if (!lessonSnap.exists) {
    throw new functions.https.HttpsError("not-found", "Lesson not found.");
  }
  const lesson = lessonSnap.data() || {};
  if (lesson.advancedAi?.enabled !== true || lesson.advancedAi?.wordClearingAiEnabled === false) {
    throw new functions.https.HttpsError("failed-precondition", "AI Word-Clearing is not enabled for this lesson.");
  }

  const cefrLevel = String(lesson.CEFR_LEVEL || "B1").toUpperCase();
  const pricing = await getPricing();
  const est = estimateOperationCost({ liteInputTokens: 480, liteOutputTokens: 220 }, pricing);
  const hold = await reserveLessonAiSpend(lessonId, Math.max(0.001, est.maxHoldUsd), {
    operation: "word_clearing_sentence_eval",
    studentUid: context.auth.uid,
    word
  });

  try {
    const prompt = `You are a warm British ESL teacher checking a CEFR ${cefrLevel} student's sentences using the target word "${word}" (meaning: "${meaning || word}").
${cefrLevel === "A0" || cefrLevel === "A1" ? "Keep feedback in very short, warm 5-8 word beginner sentences." : "Keep feedback warm, constructive, and concise (1-2 sentences per item)."}
STUDENT SENTENCES:
${sentences.map((s, i) => `${i + 1}. "${s}"`).join("\n")}

Return STRICT JSON:
{
  "allCorrect": boolean,
  "items": [{ "index": number, "correct": boolean, "feedback": string }],
  "overallPraise": string
}`;

    const aiRes = await generateStructuredJson({
      model: GEMINI_MODELS.FLASH_LITE,
      prompt,
      thinkingBudget: 0,
      maxOutputTokens: 400,
      temperature: 0.25
    });

    await reconcileLessonAiSpend(
      lessonId,
      hold.teacherUid,
      hold.holdId,
      { aiCalls: [{ model: aiRes.model, usageMetadata: aiRes.usageMetadata }] },
      { operation: "word_clearing_sentence_eval", studentUid: context.auth.uid, word }
    );

    return {
      ok: true,
      word,
      ...(aiRes.data || {})
    };
  } catch (err) {
    await refundLessonAiSpend(lessonId, hold.teacherUid, hold.holdId, err.message);
    throw new functions.https.HttpsError("internal", `Could not evaluate sentences: ${err.message}`);
  }
});
