// public/js/guideLocalePacks.js
// Zero-bloat lazy-loaded locale packs for StudioGuide.js & StudentGuide.js across Top 12 Global Languages.
// Languages with pre-recorded $0.00 Chirp 3 HD studio audio packs: en, th, zh, ar.
// Additional 8 languages (es, pt, uk, ru, id, vi, ja, ko) lazy-load ~5 KB JSON packs + speak via $0.00 native browser voices.

import {
  TOP_12_LANGS,
  normalizeLangCode,
  guideLocaleForLang,
  detectAutoLang,
  hasPreRecordedStudioAudio,
  loadLangPack
} from "./langRegistry.js?v=lang12";

export const SUPPORTED_GUIDE_LANGS = TOP_12_LANGS.map((l) => ({
  code: l.code,
  locale: l.guideLocale,
  shortLabel: l.shortLabel,
  label: l.label
}));

export const normalizeGuideLang = normalizeLangCode;
export const localeForGuideLang = guideLocaleForLang;
export const detectAutoGuideLang = detectAutoLang;
export const hasStudioAudioPack = hasPreRecordedStudioAudio;

export function adaptPoliteText(text, lang, isMale) {
  if (lang === "th" && isMale) return String(text || "").replace(/ค่ะ/g, "ครับ");
  return String(text || "");
}

const FEMALE_VOICE_HINTS = /\b(female|woman|helena|laura|elvira|sabina|paloma|dalia|monica|paulina|lucia|francisca|maria|luciana|raquel|polina|lesya|svetlana|dariya|milena|irina|gadis|damayanti|hoaimy|linh|nanami|haruka|kyoko|ayumi|sunhi|yuna|seoyeon|libby|sonia|maisie|aria|jenny|ava|samantha|victoria|karen|serena|premwadee|xiaoxiao|zariyah|salma)\b/i;
const MALE_VOICE_HINTS = /\b(male|man|pablo|alvaro|jorge|tomas|raul|diego|antonio|daniel|duarte|ostap|dmitry|pavel|yuri|ardi|andika|namminh|an|keita|ichiro|otoya|injoon|bongjin|george|ryan|oliver|david|mark|guy|niwat|yunxi|hamed)\b/i;
const ROBOTIC_SAPI_HINTS = /\b(microsoft\s+(?:an|pablo|helena|david|mark|zira|hazel|susan|pavel|irina|andika|heami|haruka|ichiro|paul|hortense|hedda|stefan|cosimo|elsa|pattara)|espeak)\b/i;

/**
 * Picks the highest-quality gender-matched browser voice for Clara (female) or Oliver (male)
 * across all Top 12 languages, strongly prioritizing Natural/Neural/Online/Google voices over
 * legacy robotic offline Windows SAPI voices.
 */
export function pickBestGuideVoice(voices, langCode, isMale = false) {
  const list = Array.isArray(voices) ? voices : [];
  if (!list.length) return null;
  const code = normalizeLangCode(langCode);
  const matching = list.filter((v) => {
    const vl = String(v.lang || "").toLowerCase().replace("_", "-");
    if (code === "zh") return vl.startsWith("zh") || vl.startsWith("cmn");
    return vl.startsWith(code);
  });
  if (!matching.length) return null;

  const scoreVoice = (v) => {
    const name = String(v.name || "");
    const low = name.toLowerCase();
    let score = 0;
    // Strongly prefer Natural / Neural / Online / Google voices over robotic offline SAPI
    if (/natural|neural|online/i.test(low)) score += 220;
    else if (low.includes("google")) score += 170;
    if (ROBOTIC_SAPI_HINTS.test(low) && !/natural|neural|online/i.test(low)) score -= 80;

    // Match Clara (female) vs Oliver (male) strictly whenever a matching-gender voice exists
    const isFem = FEMALE_VOICE_HINTS.test(low);
    const isMal = MALE_VOICE_HINTS.test(low);
    if (isMale) {
      if (isMal) score += 140;
      else if (isFem) score -= 120;
    } else {
      if (isFem) score += 140;
      else if (isMal) score -= 120;
      // Google Chrome's default "Google español" / "Google português do Brasil" / "Google Tiếng Việt" / "Google 日本語" are female!
      if (low.includes("google") && !isMal) score += 90;
    }
    return score;
  };

  return [...matching].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || matching[0];
}

export const GUIDE_LINK_LABEL = {
  en: "📖 Read full guide →"
};

export const STUDENT_TAB_PACKS = {};
export const STUDENT_FAQ_PACKS = {};
export const TEACHER_STEP_PACKS = {};
export const TEACHER_FAQ_PACKS = {};

export async function ensureGuideLocalePack(rawLang) {
  const code = normalizeLangCode(rawLang);
  if (code === "en") return true;
  if (STUDENT_TAB_PACKS[code] && TEACHER_STEP_PACKS[code]) return true;
  const pack = await loadLangPack(code);
  if (!pack?.guide) return false;
  if (pack.guide.guideLinkLabel) GUIDE_LINK_LABEL[code] = pack.guide.guideLinkLabel;
  if (pack.guide.studentTabs) STUDENT_TAB_PACKS[code] = pack.guide.studentTabs;
  if (pack.guide.studentFaqs) STUDENT_FAQ_PACKS[code] = pack.guide.studentFaqs;
  if (pack.guide.teacherSteps) TEACHER_STEP_PACKS[code] = pack.guide.teacherSteps;
  if (pack.guide.teacherFaqs) TEACHER_FAQ_PACKS[code] = pack.guide.teacherFaqs;
  return true;
}
