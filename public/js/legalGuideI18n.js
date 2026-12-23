// public/js/legalGuideI18n.js
// Zero-bloat $0.00 Top-12 Global Language switcher + RTL support for guide.html, terms.html, privacy.html.
// English stays inline for 0ms boot; other 11 languages lazy-load from /i18n/packs/<code>.json.
(function initLegalGuideI18n() {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const LOCALE_KEY = "aiLearning_guideLocale";
  const PACK_VERSION = "v1";
  const TOP_12 = [
    { code: "en", locale: "en-GB", shortLabel: "EN", dir: "ltr" },
    { code: "zh", locale: "zh-CN", shortLabel: "中文", dir: "ltr" },
    { code: "es", locale: "es-ES", shortLabel: "ES", dir: "ltr" },
    { code: "pt", locale: "pt-BR", shortLabel: "PT", dir: "ltr" },
    { code: "ar", locale: "ar-SA", shortLabel: "العربية", dir: "rtl" },
    { code: "th", locale: "th-TH", shortLabel: "ไทย", dir: "ltr" },
    { code: "uk", locale: "uk-UA", shortLabel: "UK", dir: "ltr" },
    { code: "ru", locale: "ru-RU", shortLabel: "RU", dir: "ltr" },
    { code: "id", locale: "id-ID", shortLabel: "ID", dir: "ltr" },
    { code: "vi", locale: "vi-VN", shortLabel: "VI", dir: "ltr" },
    { code: "ja", locale: "ja-JP", shortLabel: "日本語", dir: "ltr" },
    { code: "ko", locale: "ko-KR", shortLabel: "한국어", dir: "ltr" }
  ];
  const LOCALE_BY_LANG = Object.fromEntries(TOP_12.map((l) => [l.code, l.locale]));
  const packCache = new Map();

  function normalizeLang(raw) {
    const s = String(raw || "").trim().toLowerCase();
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
    return "en";
  }

  function readLang() {
    try {
      const qs = new URLSearchParams(window.location.search).get("lang");
      if (qs) return normalizeLang(qs);
      const saved = localStorage.getItem(LOCALE_KEY) || sessionStorage.getItem(LOCALE_KEY);
      if (saved) return normalizeLang(saved);
    } catch (_) {}
    return "en";
  }

  const EN_LEGAL = {
    terms: {
      title: "Terms of Service & Usage Agreement",
      meta: "Effective Date: 22 December 2026 · Platform: AI Learning (Andre's Intelligent Learning)",
      navPrivacy: "Privacy Policy",
      navBack: "Back to Sign In",
      banner: ""
    },
    privacy: {
      title: "Privacy Policy",
      meta: "Effective Date: 22 December 2026 · Platform: AI Learning (Andre's Intelligent Learning)",
      navTerms: "Terms of Service",
      navBack: "Back to Sign In",
      banner: ""
    },
    guide: {
      title: "AI Learning User Guide",
      meta: "Plain-English walkthrough for Material Creators, teachers, and students — printable and free to share.",
      tabTeacher: "Teacher & Creator Guide",
      tabStudent: "Student Guide",
      banner: ""
    }
  };

  async function loadLegalPack(lang) {
    const code = normalizeLang(lang);
    if (code === "en") return EN_LEGAL;
    if (packCache.has(code)) return packCache.get(code);
    try {
      const res = await fetch(`/i18n/packs/${code}.json?v=${PACK_VERSION}`, { cache: "default" });
      if (!res.ok) return EN_LEGAL;
      const data = await res.json();
      const legal = data?.legal || EN_LEGAL;
      packCache.set(code, legal);
      return legal;
    } catch (_) {
      return EN_LEGAL;
    }
  }

  function renderSwitcher(pageKey, curLang) {
    const header = document.querySelector("header");
    if (!header || document.getElementById("legalLangWrap")) return;
    const nav = header.querySelector("nav") || header;
    const label = document.createElement("label");
    label.id = "legalLangWrap";
    label.style.cssText = "display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:rgba(30,58,138,0.28);border:1px solid rgba(125,211,252,0.4);color:#e0f2fe;font-size:0.82rem;font-weight:600;cursor:pointer;";
    label.innerHTML = `
      <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" style="display:block;flex-shrink:0;">
        <circle cx="12" cy="12" r="10.2" fill="#1d4ed8" stroke="#93c5fd" stroke-width="1.1"/>
        <circle cx="10.5" cy="10.2" r="8.2" fill="#3b82f6" fill-opacity="0.62"/>
        <path d="M6.4 7.2c1.1-.9 2.9-1.2 3.8-.4.6.6-.2 1.7.4 2.4.7.8 2.1.4 2.6 1.2.4.7-.6 1.8-.3 2.7.3.8 1.5 1.1 1.3 2.1-.2 1.2-1.8 2.4-2.8 2.1-.9-.3-.8-1.8-1.5-2.5-.8-.8-2.2-.8-2.7-1.8-.4-.8.1-2-.4-2.8-.6-.8-1.4-1.3-.4-3z" fill="#34d399"/>
        <path d="M15.1 5.4c1.3.4 2.8 1.4 3.4 2.8.5 1.1-.2 2.4-1.1 2.7-.8.3-1.4-.6-2.1-.4-.8.2-1.3 1.4-2.1 1-.8-.4-.5-1.9.1-2.8.6-.9.8-2.2 1.8-3.3z" fill="#10b981"/>
      </svg>
      <select id="legalLangSelect" aria-label="Choose language" style="background:transparent;color:#e0f2fe;border:none;outline:none;font-weight:600;cursor:pointer;">
        ${TOP_12.map((l) => `<option value="${l.code}" style="background:#0f172a;color:#f8fafc;">${l.shortLabel}</option>`).join("")}
      </select>
    `;
    nav.appendChild(label);
    const sel = label.querySelector("#legalLangSelect");
    sel.value = curLang;
    sel.addEventListener("change", () => {
      const next = normalizeLang(sel.value);
      try {
        localStorage.setItem(LOCALE_KEY, LOCALE_BY_LANG[next] || "en-GB");
      } catch (_) {}
      applyLang(pageKey, next);
    });
    window.__aiLearningFlagPicker?.enhanceSelect(sel);
  }

  async function applyLang(pageKey, lang) {
    const code = normalizeLang(lang);
    const legalAll = await loadLegalPack(code);
    const pack = legalAll?.[pageKey] || EN_LEGAL[pageKey];
    if (!pack) return;
    document.documentElement.lang = LOCALE_BY_LANG[code] || code;
    document.documentElement.dir = code === "ar" ? "rtl" : "ltr";

    const h1 = document.querySelector("h1");
    if (h1 && pack.title) h1.textContent = pack.title;
    const meta = document.querySelector(".meta");
    if (meta && pack.meta) meta.textContent = pack.meta;

    const sel = document.getElementById("legalLangSelect");
    if (sel) sel.value = code;

    let banner = document.getElementById("legalLocaleBanner");
    if (pack.banner) {
      if (!banner) {
        banner = document.createElement("div");
        banner.id = "legalLocaleBanner";
        banner.className = "callout";
        meta?.insertAdjacentElement("afterend", banner);
      }
      banner.textContent = pack.banner;
      banner.style.display = "block";
    } else if (banner) {
      banner.style.display = "none";
    }

    if (pageKey === "guide") {
      const tT = document.getElementById("tabTeacher");
      const tS = document.getElementById("tabStudent");
      if (tT && pack.tabTeacher) tT.textContent = pack.tabTeacher;
      if (tS && pack.tabStudent) tS.textContent = pack.tabStudent;
    }

    const nav = document.querySelector("header nav") || document.querySelector("header");
    if (nav) {
      const privLink = nav.querySelector('a[href*="privacy.html"]');
      const termsLink = nav.querySelector('a[href*="terms.html"]');
      const backLink = nav.querySelector('a[href*="index.html"], a[href*="AdminSystem.html"], a[href="/"]');
      if (privLink && pack.navPrivacy) privLink.textContent = pack.navPrivacy;
      if (termsLink && pack.navTerms) termsLink.textContent = pack.navTerms;
      if (backLink && pack.navBack) backLink.textContent = pack.navBack;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const p = window.location.pathname.toLowerCase();
    const pageKey = p.includes("terms") ? "terms" : p.includes("privacy") ? "privacy" : "guide";
    const lang = readLang();
    renderSwitcher(pageKey, lang);
    applyLang(pageKey, lang);
  });
})();
