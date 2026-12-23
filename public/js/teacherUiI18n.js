// public/js/teacherUiI18n.js
// Zero-bloat $0.00 Teacher UI language switcher for Top 12 Global Languages.
// English stays inline for 0ms boot; other 11 languages lazy-load on demand from /i18n/packs/<code>.json.
// Syncs bi-directionally with StudioGuide.js via localStorage("aiLearning_guideLocale").
(function initTeacherUiI18n() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.__aiLearningTeacherI18n) return;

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

  function detectAutoLang() {
    try {
      const langs = Array.isArray(navigator.languages) && navigator.languages.length
        ? navigator.languages
        : [navigator.language || ""];
      for (const l of langs) {
        const s = String(l || "").toLowerCase();
        if (s.startsWith("en")) return "en";
        const n = normalizeLang(s);
        if (n !== "en") return n;
      }
      const tz = String(Intl.DateTimeFormat().resolvedOptions().timeZone || "");
      if (tz === "Asia/Bangkok") return "th";
      if (/^Asia\/(Shanghai|Chongqing|Harbin|Urumqi|Hong_Kong|Taipei|Macau)/.test(tz)) return "zh";
      if (/^(Asia\/(Riyadh|Dubai|Kuwait|Qatar|Bahrain|Baghdad|Amman|Beirut|Damascus)|Africa\/(Cairo|Casablanca|Algiers|Tunis))/.test(tz)) return "ar";
      if (/Sao_Paulo|Recife|Fortaleza|Manaus|Bahia|Belem|Lisbon/i.test(tz)) return "pt";
      if (/Mexico|Bogota|Lima|Santiago|Buenos_Aires|Madrid|Caracas|Quito/i.test(tz)) return "es";
      if (/Kyiv|Kiev/i.test(tz)) return "uk";
      if (/Moscow|Yekaterinburg|Novosibirsk|Almaty/i.test(tz)) return "ru";
      if (/Jakarta|Makassar|Jayapura/i.test(tz)) return "id";
      if (/Ho_Chi_Minh|Saigon|Hanoi/i.test(tz)) return "vi";
      if (/Tokyo/i.test(tz)) return "ja";
      if (/Seoul/i.test(tz)) return "ko";
    } catch (_) {}
    return "en";
  }

  function readSavedLang() {
    try {
      const saved = localStorage.getItem(LOCALE_KEY) || sessionStorage.getItem(LOCALE_KEY);
      if (saved) return normalizeLang(saved);
    } catch (_) {}
    return detectAutoLang();
  }

  const STRINGS = {
    en: {
      walletPrefix: "Wallet:",
      topUp: "+ Top Up",
      topUpNow: "+ Top Up Now",
      helpMe: "? Help Me",
      hub: "Hub",
      signOut: "Sign Out",
      userGuide: "User Guide",
      terms: "Terms of Service",
      privacy: "Privacy Policy",
      signInSub: "Sign in to build English lessons with Inexpensive, Pay-As-You-Go billing",
      continueGoogle: "Continue with Google",
      continueFacebook: "Continue with Facebook",
      orEmailPass: "or Email & Password",
      emailPlaceholder: "Email address",
      emailLabel: "Email",
      passwordLabel: "Password",
      passwordPlaceholder: "Password",
      signInBtn: "Sign In",
      signInEmail: "Sign In with Email",
      createAccount: "Create Account",
      continueGuest: "Continue as Guest",
      hubHeadline: "Build Your Next English Lesson",
      hubBody: "Create your own custom-built lesson using the latest articles or videos. Choose your own THEME, Learning Point, and Vocabulary, Quiz, Games, and more for an engaging student experience. Monitor and grade student performance on your Google Classroom. From Lesson Planning to Grading, AI Learning eases your workload.",
      createNewLessonCta: "✦ Create New Lesson",
      manageCoursesCta: "Manage Courses & Lessons →",
      workspaceSub: "Courses & Lessons Workspace",
      createLessonTop: "✦ Create Lesson",
      yourLessons: "Your Lessons",
      courseRecord: "Course Record",
      prevCourse: "< Prev",
      newCourse: "+ New",
      nextCourse: "Next >",
      noCourseSelected: "No Course Selected",
      browseCourses: "Browse Courses →",
      newCourseBtn: "+ New Course",
      courseTitleLabel: "Title",
      courseTitlePh: "e.g., B1 Everyday English Term 1",
      cefrLevelLabel: "CEFR Level",
      cefrAll: "All",
      descLabel: "Description",
      descPh: "Brief overview of this course…",
      lessonsInsideCourse: "Lessons Inside This Course",
      copyCourse: "⧉ Copy Course",
      deleteCourse: "Delete Course",
      classroomSuffix: "Coursework Assignments)",
      expandBtn: "⤢ Expand",
      backBtn: "← Back",
      searchTitlePh: "Search Title",
      allThemes: "All Themes",
      allLps: "All Learning Points",
      allCefr: "All CEFR",
      sortDate: "Date Created (Newest)",
      sortTitle: "Title (A–Z)",
      sortCefr: "CEFR Level (A0 → C2)",
      backToList: "← Back to List",
      openStudentLesson: "▶ Open Student Lesson",
      cloneCustomize: "✦ Clone & Customize AI",
      copyLink: "🔗 Copy Link",
      attachCourse: "+ Attach to Course",
      targetVocab: "Target Vocabulary",
      enabledActivities: "Enabled Lesson Activities",
      exportMaterials: "Export Lesson Materials",
      pdfPack: "PDF Pack",
      powerPoint: "PowerPoint",
      googleSlides: "Google Slides",
      classroomGrades: "Google Classroom & Grades",
      postAssignment: "Post Assignment",
      studentSubmissions: "Student Submissions & Voice Quiz",
      deleteLesson: "Delete Lesson"
    }
  };

  let currentLang = readSavedLang();
  const inflight = new Map();

  async function ensurePack(code) {
    const c = normalizeLang(code);
    if (STRINGS[c]) return STRINGS[c];
    if (inflight.has(c)) return inflight.get(c);
    const p = fetch(`/i18n/packs/${c}.json?v=${PACK_VERSION}`, { cache: "default" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.teacher) STRINGS[c] = { ...STRINGS.en, ...data.teacher };
        return STRINGS[c] || STRINGS.en;
      })
      .catch(() => STRINGS.en)
      .finally(() => inflight.delete(c));
    inflight.set(c, p);
    return p;
  }

  function setText(el, text) {
    if (!el || text === undefined) return;
    el.textContent = text;
    if (currentLang === "ar") el.setAttribute("dir", "auto");
    else el.removeAttribute("dir");
  }

  function setWalletPill(btnId, valueId, dict) {
    const btn = document.getElementById(btnId);
    const valEl = document.getElementById(valueId);
    if (!btn || !valEl) return;
    const outerSpan = valEl.parentElement;
    if (outerSpan && outerSpan.firstChild && outerSpan.firstChild.nodeType === 3) {
      outerSpan.firstChild.textContent = `${dict.walletPrefix} `;
    }
    const spans = btn.querySelectorAll(":scope > span");
    if (spans.length >= 2) spans[1].textContent = dict.topUp;
  }

  function populateSelectOptions(sel) {
    if (!sel) return;
    sel.innerHTML = TOP_12.map(
      (l) => `<option value="${l.code}" style="background:#0f172a;color:#f8fafc;">${l.shortLabel}</option>`
    ).join("");
    sel.value = currentLang;
  }

  function applyDictNow(d) {
    document.querySelectorAll("[data-teacher-lang-select]").forEach((sel) => {
      if (sel.options.length < TOP_12.length) populateSelectOptions(sel);
      if (sel.value !== currentLang) sel.value = currentLang;
    });

    document.querySelectorAll("[data-ti18n]").forEach((el) => {
      const k = el.getAttribute("data-ti18n");
      if (k && d[k] !== undefined) setText(el, d[k]);
    });
    document.querySelectorAll("[data-ti18n-ph]").forEach((el) => {
      const k = el.getAttribute("data-ti18n-ph");
      if (k && d[k] !== undefined) el.setAttribute("placeholder", d[k]);
    });

    setWalletPill("openWalletBtn", "walletBalanceValue", d);
    setWalletPill("studioWalletPill", "studioWalletAmount", d);

    const stretchBtn = document.getElementById("toggleStretchBtn");
    if (stretchBtn) {
      const isStretched = stretchBtn.getAttribute("aria-pressed") === "true";
      setText(stretchBtn, isStretched ? d.backBtn : d.expandBtn);
    }

    const mapOpt = [
      ['#lessonThemeFilter option[value="ALL"]', d.allThemes],
      ['#lessonLpFilter option[value="ALL"]', d.allLps],
      ['#lessonCefrFilter option[value="ALL"]', d.allCefr],
      ['#courseCefrSelect option[value=""]', d.cefrAll],
      ['#lessonSortSelect option[value="date"]', d.sortDate],
      ['#lessonSortSelect option[value="title"]', d.sortTitle],
      ['#lessonSortSelect option[value="cefr"]', d.sortCefr]
    ];
    for (const [selector, text] of mapOpt) {
      const opt = document.querySelector(selector);
      if (opt && text) opt.textContent = text;
    }
  }

  function applyToPage(langCode) {
    currentLang = normalizeLang(langCode || currentLang);
    if (STRINGS[currentLang]) {
      applyDictNow(STRINGS[currentLang]);
    } else {
      ensurePack(currentLang).then((dict) => {
        if (currentLang === normalizeLang(langCode || currentLang)) {
          applyDictNow(dict);
        }
      });
    }
  }

  function setLang(langCode, { broadcast = true } = {}) {
    const code = normalizeLang(langCode);
    const locale = LOCALE_BY_LANG[code] || "en-GB";
    currentLang = code;
    try { localStorage.setItem(LOCALE_KEY, locale); } catch (_) {}
    try { sessionStorage.setItem(LOCALE_KEY, locale); } catch (_) {}
    applyToPage(code);
    if (broadcast) {
      window.dispatchEvent(new CustomEvent("aiLearning:teacherLangChanged", { detail: { lang: code, locale } }));
    }
  }

  function bindControls() {
    document.querySelectorAll("[data-teacher-lang-select]").forEach((sel) => {
      populateSelectOptions(sel);
      if (sel.dataset.ti18nBound) return;
      sel.dataset.ti18nBound = "1";
      sel.addEventListener("change", () => setLang(sel.value, { broadcast: true }));
    });
    applyToPage(currentLang);
  }

  window.addEventListener("aiLearning:guideLocaleChanged", (ev) => {
    const code = normalizeLang(ev?.detail?.lang || ev?.detail?.locale);
    if (code !== currentLang) applyToPage(code);
  });

  window.__aiLearningTeacherI18n = {
    getLang: () => currentLang,
    setLang,
    applyToPage,
    t: (key) => (STRINGS[currentLang] && STRINGS[currentLang][key]) || STRINGS.en[key] || key
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindControls, { once: true });
  } else {
    bindControls();
  }
})();
