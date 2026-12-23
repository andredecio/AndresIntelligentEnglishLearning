// public/js/langRegistry.js
// Single source of truth for AI Learning's Top 12 Global Languages + $0.00 lazy-loaded JSON packs.
// 0 KB extra boot weight for unused languages: packs load on demand from /i18n/packs/<code>.json.

export const TOP_12_LANGS = [
  { code: "en", locale: "en-GB", guideLocale: "en-GB", shortLabel: "ENG", label: "English", dir: "ltr", hasStudioAudio: true },
  { code: "zh", locale: "zh-CN", guideLocale: "cmn-CN", shortLabel: "ZHO", label: "中文 (Chinese)", dir: "ltr", hasStudioAudio: true },
  { code: "es", locale: "es-ES", guideLocale: "es-ES", shortLabel: "ESP", label: "Español (Spanish)", dir: "ltr", hasStudioAudio: false },
  { code: "pt", locale: "pt-BR", guideLocale: "pt-BR", shortLabel: "POR", label: "Português (Brasil)", dir: "ltr", hasStudioAudio: false },
  { code: "ar", locale: "ar-SA", guideLocale: "ar-XA", shortLabel: "ARA", label: "العربية (Arabic)", dir: "rtl", hasStudioAudio: true },
  { code: "th", locale: "th-TH", guideLocale: "th-TH", shortLabel: "THA", label: "ไทย (Thai)", dir: "ltr", hasStudioAudio: true },
  { code: "uk", locale: "uk-UA", guideLocale: "uk-UA", shortLabel: "UKR", label: "Українська (Ukrainian)", dir: "ltr", hasStudioAudio: false },
  { code: "ru", locale: "ru-RU", guideLocale: "ru-RU", shortLabel: "RUS", label: "Русский (Russian)", dir: "ltr", hasStudioAudio: false },
  { code: "id", locale: "id-ID", guideLocale: "id-ID", shortLabel: "IND", label: "Bahasa Indonesia", dir: "ltr", hasStudioAudio: false },
  { code: "vi", locale: "vi-VN", guideLocale: "vi-VN", shortLabel: "VIE", label: "Tiếng Việt (Vietnamese)", dir: "ltr", hasStudioAudio: false },
  { code: "ja", locale: "ja-JP", guideLocale: "ja-JP", shortLabel: "JPN", label: "日本語 (Japanese)", dir: "ltr", hasStudioAudio: false },
  { code: "ko", locale: "ko-KR", guideLocale: "ko-KR", shortLabel: "KOR", label: "한국어 (Korean)", dir: "ltr", hasStudioAudio: false }
];

export const STUDIO_AUDIO_LANGS = new Set(["en", "th", "zh", "ar"]);
const VALID_CODES = new Set(TOP_12_LANGS.map((l) => l.code));
const PACK_VERSION = "v1";
const packCache = new Map();
const inflightCache = new Map();

export function normalizeLangCode(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "en";
  if (s.startsWith("zh") || s.startsWith("cmn") || s.startsWith("yue")) return "zh";
  if (s.startsWith("es")) return "es";
  if (s.startsWith("pt")) return "pt";
  if (s.startsWith("ar")) return "ar";
  if (s.startsWith("th")) return "th";
  if (s.startsWith("uk")) return "uk";
  if (s.startsWith("ru")) return "ru";
  if (s.startsWith("id") || s.startsWith("in")) return "id";
  if (s.startsWith("vi")) return "vi";
  if (s.startsWith("ja")) return "ja";
  if (s.startsWith("ko")) return "ko";
  if (s.startsWith("en")) return "en";
  return VALID_CODES.has(s) ? s : "en";
}

export function getLangMeta(raw) {
  const code = normalizeLangCode(raw);
  return TOP_12_LANGS.find((l) => l.code === code) || TOP_12_LANGS[0];
}

export function localeForLang(raw) {
  return getLangMeta(raw).locale;
}

export function guideLocaleForLang(raw) {
  return getLangMeta(raw).guideLocale;
}

export function isRtlLang(raw) {
  return getLangMeta(raw).dir === "rtl";
}

export function hasPreRecordedStudioAudio(raw) {
  return STUDIO_AUDIO_LANGS.has(normalizeLangCode(raw));
}

export function detectAutoLang() {
  try {
    const langs = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ""];
    for (const l of langs) {
      const low = String(l || "").toLowerCase();
      if (low.startsWith("en")) return "en";
      const norm = normalizeLangCode(low);
      if (norm !== "en") return norm;
    }
    const tz = String(Intl.DateTimeFormat().resolvedOptions().timeZone || "");
    if (/Bangkok/i.test(tz)) return "th";
    if (/Shanghai|Chongqing|Urumqi|Harbin|Hong_Kong|Macau|Taipei/i.test(tz)) return "zh";
    if (/Riyadh|Dubai|Cairo|Kuwait|Qatar|Bahrain|Muscat|Amman|Beirut|Baghdad|Casablanca|Tunis|Algiers/i.test(tz)) return "ar";
    if (/Sao_Paulo|Recife|Fortaleza|Manaus|Bahia|Belem|Lisbon/i.test(tz)) return "pt";
    if (/Mexico|Bogota|Lima|Santiago|Buenos_Aires|Madrid|Caracas|Guayaquil|Quito|Montevideo/i.test(tz)) return "es";
    if (/Kyiv|Kiev/i.test(tz)) return "uk";
    if (/Moscow|Yekaterinburg|Novosibirsk|Vladivostok|Almaty/i.test(tz)) return "ru";
    if (/Jakarta|Makassar|Jayapura/i.test(tz)) return "id";
    if (/Ho_Chi_Minh|Saigon|Hanoi/i.test(tz)) return "vi";
    if (/Tokyo/i.test(tz)) return "ja";
    if (/Seoul/i.test(tz)) return "ko";
  } catch (_) {}
  return "en";
}

export function populateLangSelect(selectEl, { short = true, selected = "en" } = {}) {
  if (!selectEl) return;
  const cur = normalizeLangCode(selected || selectEl.value || "en");
  selectEl.innerHTML = TOP_12_LANGS.map(
    (l) => `<option value="${l.code}" style="background:#0f172a;color:#f8fafc;">${short ? l.shortLabel : l.label}</option>`
  ).join("");
  selectEl.value = cur;
}

export async function loadLangPack(raw) {
  const code = normalizeLangCode(raw);
  if (packCache.has(code)) return packCache.get(code);
  if (inflightCache.has(code)) return inflightCache.get(code);
  const promise = (async () => {
    try {
      const res = await fetch(`/i18n/packs/${code}.json?v=${PACK_VERSION}`, { cache: "default" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      packCache.set(code, data);
      return data;
    } catch (_) {
      return null;
    } finally {
      inflightCache.delete(code);
    }
  })();
  inflightCache.set(code, promise);
  return promise;
}

export function getCachedLangPack(raw) {
  return packCache.get(normalizeLangCode(raw)) || null;
}
