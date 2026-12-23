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
