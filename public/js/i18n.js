// Lightweight ES-module i18n & RTL helper (compliant with GEMINI.md Section 6)
const RTL_LOCALES = new Set(["ar", "he", "fa", "ur"]);

let currentLocale = "en";
let dictionary = {};
let loadedPromise = null;

function resolvePath(obj, key) {
  return key.split(".").reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

export async function initI18n(locale = "en") {
  const safeLocale = /^[a-z]{2}(-[A-Z]{2})?$/.test(locale) ? locale : "en";
  currentLocale = safeLocale;
  const isRtl = RTL_LOCALES.has(safeLocale.split("-")[0]);
  document.documentElement.lang = safeLocale;
  document.documentElement.dir = isRtl ? "rtl" : "ltr";

  loadedPromise = (async () => {
    try {
      const res = await fetch(`/i18n/${safeLocale}.json`, { cache: "no-cache" });
      if (!res.ok) throw new Error(`Missing locale ${safeLocale}`);
      dictionary = await res.json();
    } catch (_) {
      if (safeLocale !== "en") {
        try {
          const fallback = await fetch("/i18n/en.json", { cache: "no-cache" });
          dictionary = fallback.ok ? await fallback.json() : {};
        } catch (__) {
          dictionary = {};
        }
      }
    }
    applyTranslations();
    return dictionary;
  })();

  return loadedPromise;
}

export function t(key, vars = {}, fallback = "") {
  const raw = resolvePath(dictionary, key);
  let template = typeof raw === "string" ? raw : (fallback || key);
  for (const [k, v] of Object.entries(vars)) {
    template = template.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
  }
  return template;
}

export function applyTranslations(root = document) {
  root.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (!key) return;
    const translated = t(key, {}, el.textContent);
    if (translated) el.textContent = translated;
  });
}

export function formatUsd(amount) {
  const num = Number(amount);
  return new Intl.NumberFormat(currentLocale, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4
  }).format(Number.isFinite(num) ? num : 0);
}

export function getLocale() {
  return currentLocale;
}
