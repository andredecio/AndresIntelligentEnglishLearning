// public/js/langFlagPicker.js
// Crisp full-colour inline SVG national flag dropdown enhancer for AI Learning's Top 12 Languages.
// Works identically on Windows (where OS flag emojis render as plain text), macOS, iOS, and Android.
// Zero backdrop-filter, zero external requests, fixed-width trigger pill (zero horizontal shift),
// and viewport-clamped popover (safe on Desktop, Mobile Portrait 390x844, and Mobile Landscape 844x390).
(function initLangFlagPicker() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.__aiLearningFlagPicker) return;

  const FLAGS = {
    en: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="12" fill="#012169"/>
      <path d="M0,0 L18,12 M18,0 L0,12" stroke="#FFFFFF" stroke-width="2.4"/>
      <path d="M0,0 L18,12 M18,0 L0,12" stroke="#C8102E" stroke-width="1.2"/>
      <path d="M9,0 V12 M0,6 H18" stroke="#FFFFFF" stroke-width="3.6"/>
      <path d="M9,0 V12 M0,6 H18" stroke="#C8102E" stroke-width="2"/>
    </svg>`,
    zh: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="12" fill="#DE2910"/>
      <polygon points="3.5,1.8 4.1,3.5 5.8,3.5 4.4,4.5 4.9,6.2 3.5,5.1 2.1,6.2 2.6,4.5 1.2,3.5 2.9,3.5" fill="#FFDE00"/>
      <circle cx="7.2" cy="1.8" r="0.6" fill="#FFDE00"/><circle cx="8.3" cy="3.1" r="0.6" fill="#FFDE00"/>
      <circle cx="8.3" cy="4.9" r="0.6" fill="#FFDE00"/><circle cx="7.2" cy="6.2" r="0.6" fill="#FFDE00"/>
    </svg>`,
    es: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="12" fill="#AA151B"/>
      <rect y="3" width="18" height="6" fill="#F1BF00"/>
      <rect x="4" y="4.5" width="2.2" height="3" rx="0.5" fill="#AA151B"/>
    </svg>`,
    pt: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="12" fill="#009C3B"/>
      <polygon points="9,1.2 16.5,6 9,10.8 1.5,6" fill="#FFDF00"/>
      <circle cx="9" cy="6" r="2.7" fill="#002776"/>
      <path d="M6.6,5.5 Q9,4.7 11.4,6.4" stroke="#FFF" stroke-width="0.7" fill="none"/>
    </svg>`,
    ar: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="4" y="0" fill="#00732F"/>
      <rect width="18" height="4" y="4" fill="#FFFFFF"/>
      <rect width="18" height="4" y="8" fill="#000000"/>
      <rect width="5" height="12" x="0" fill="#FF0000"/>
    </svg>`,
    th: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="12" fill="#A51931"/>
      <rect y="2" width="18" height="8" fill="#F4F5F8"/>
      <rect y="4" width="18" height="4" fill="#2D2A4A"/>
    </svg>`,
    uk: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="6" y="0" fill="#0057B7"/>
      <rect width="18" height="6" y="6" fill="#FFD700"/>
    </svg>`,
    ru: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="4" y="0" fill="#FFFFFF"/>
      <rect width="18" height="4" y="4" fill="#0039A6"/>
      <rect width="18" height="4" y="8" fill="#D52B1E"/>
    </svg>`,
    id: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="6" y="0" fill="#CE1126"/>
      <rect width="18" height="6" y="6" fill="#FFFFFF"/>
    </svg>`,
    vi: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="12" fill="#DA251D"/>
      <polygon points="9,2.2 10.1,5.4 13.4,5.4 10.7,7.3 11.7,10.4 9,8.5 6.3,10.4 7.3,7.3 4.6,5.4 7.9,5.4" fill="#FFFF00"/>
    </svg>`,
    ja: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="12" fill="#FFFFFF"/>
      <circle cx="9" cy="6" r="3.4" fill="#BC002D"/>
    </svg>`,
    ko: `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" style="border-radius:2px;display:block;flex-shrink:0;box-shadow:0 0 0 1px rgba(255,255,255,0.22);">
      <rect width="18" height="12" fill="#FFFFFF"/>
      <circle cx="9" cy="6" r="3.1" fill="#CD2E3A"/>
      <path d="M5.9,6 A3.1,3.1 0 0,0 12.1,6 A1.55,1.55 0 0,1 9,6 A1.55,1.55 0 0,0 5.9,6 Z" fill="#0047A0"/>
      <path d="M2.5,3.2 L4.5,1.8 M13.5,1.8 L15.5,3.2 M2.5,8.8 L4.5,10.2 M13.5,10.2 L15.5,8.8" stroke="#111" stroke-width="0.9"/>
    </svg>`
  };

  const LANG_LIST = [
    { code: "en", short: "ENG", name: "English", enName: "English" },
    { code: "zh", short: "ZHO", name: "中文", enName: "Chinese (Mandarin)" },
    { code: "es", short: "ESP", name: "Español", enName: "Spanish" },
    { code: "pt", short: "POR", name: "Português", enName: "Portuguese (Brazil)" },
    { code: "ar", short: "ARA", name: "العربية", enName: "Arabic" },
    { code: "th", short: "THA", name: "ไทย", enName: "Thai" },
    { code: "uk", short: "UKR", name: "Українська", enName: "Ukrainian" },
    { code: "ru", short: "RUS", name: "Русский", enName: "Russian" },
    { code: "id", short: "IND", name: "Indonesia", enName: "Indonesian" },
    { code: "vi", short: "VIE", name: "Tiếng Việt", enName: "Vietnamese" },
    { code: "ja", short: "JPN", name: "日本語", enName: "Japanese" },
    { code: "ko", short: "KOR", name: "한국어", enName: "Korean" }
  ];

  let activeMenu = null;
  let activeTrigger = null;

  function ensureStyles() {
    if (document.getElementById("aiLangFlagStyles")) return;
    const style = document.createElement("style");
    style.id = "aiLangFlagStyles";
    style.textContent = `
      .ai-lang-pill-fixed {
        min-width: 102px !important;
        width: 102px !important;
        justify-content: space-between !important;
        flex-shrink: 0 !important;
        white-space: nowrap !important;
        user-select: none;
      }
      .ai-lang-flag-trigger {
        display: inline-flex;
        align-items: center;
        justify-content: space-between;
        gap: 5px;
        width: 100%;
        background: transparent;
        border: none;
        color: inherit;
        font: inherit;
        padding: 0;
        cursor: pointer;
        outline: none;
      }
      .ai-lang-flag-menu {
        position: fixed;
        z-index: 9999;
        width: 204px;
        max-height: min(460px, 78dvh);
        overflow-y: auto;
        overscroll-behavior: contain;
        scrollbar-width: thin;
        scrollbar-color: rgba(125, 211, 252, 0.5) rgba(15, 23, 42, 0.4);
        padding: 6px;
        border-radius: 16px;
        background: #0b132b;
        border: 1px solid rgba(125, 211, 252, 0.35);
        box-shadow: 0 18px 42px rgba(2, 6, 23, 0.85);
        color: #f8fafc;
        font-family: Inter, system-ui, -apple-system, sans-serif;
      }
      .ai-lang-flag-menu::-webkit-scrollbar { width: 6px; }
      .ai-lang-flag-menu::-webkit-scrollbar-track { background: transparent; }
      .ai-lang-flag-menu::-webkit-scrollbar-thumb { background: rgba(125, 211, 252, 0.45); border-radius: 999px; }
      .ai-lang-flag-opt {
        display: flex;
        align-items: center;
        gap: 9px;
        width: 100%;
        padding: 7px 10px;
        border-radius: 10px;
        border: 1px solid transparent;
        background: transparent;
        color: #e2e8f0;
        font-size: 12.5px;
        font-weight: 500;
        text-align: left;
        cursor: pointer;
        transition: background 120ms ease, border-color 120ms ease;
      }
      .ai-lang-flag-opt:hover, .ai-lang-flag-opt:focus-visible {
        background: rgba(56, 189, 248, 0.16);
        border-color: rgba(125, 211, 252, 0.35);
        color: #ffffff;
        outline: none;
      }
      .ai-lang-flag-opt[aria-selected="true"] {
        background: rgba(56, 189, 248, 0.24);
        border-color: rgba(56, 189, 248, 0.55);
        color: #ffffff;
        font-weight: 700;
      }
      .ai-lang-flag-code {
        margin-left: auto;
        font-size: 10px;
        color: #94a3b8;
        font-weight: 600;
        letter-spacing: 0.04em;
      }
    `;
    document.head.appendChild(style);
  }

  function closeMenu() {
    if (activeMenu) {
      activeMenu.remove();
      activeMenu = null;
    }
    if (activeTrigger) {
      activeTrigger.setAttribute("aria-expanded", "false");
      activeTrigger = null;
    }
  }

  function getLangItem(code) {
    const c = String(code || "en").toLowerCase().slice(0, 2);
    return LANG_LIST.find((l) => l.code === c) || LANG_LIST[0];
  }

  function renderTriggerContent(btn, code) {
    const item = getLangItem(code);
    btn.title = `${item.name} (${item.enName} — ${item.short})`;
    const lbl = btn.closest("label");
    if (lbl) lbl.title = `Language: ${item.name} (${item.enName} — ${item.short})`;
    btn.innerHTML = `${FLAGS[item.code] || FLAGS.en}<span style="font-size:11px;font-weight:700;letter-spacing:0.03em;">${item.short}</span><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" style="opacity:0.75;flex-shrink:0;"><path d="M2.5 4.5 L6 8 L9.5 4.5" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  function openMenuFor(selectEl, triggerBtn) {
    if (activeTrigger === triggerBtn && activeMenu) {
      closeMenu();
      return;
    }
    closeMenu();
    const cur = getLangItem(selectEl.value).code;
    const menu = document.createElement("div");
    menu.className = "ai-lang-flag-menu";
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", "Choose language");
    menu.innerHTML = LANG_LIST.map((l) => `
      <button type="button" class="ai-lang-flag-opt" role="option" data-lang-code="${l.code}" title="${l.name} (${l.enName} — ${l.short})" aria-selected="${l.code === cur}">
        ${FLAGS[l.code] || FLAGS.en}
        <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${l.name}</span>
        <span class="ai-lang-flag-code">${l.short}</span>
      </button>
    `).join("");

    document.body.appendChild(menu);

    const anchorEl = triggerBtn.closest("label") || triggerBtn;
    const rect = anchorEl.getBoundingClientRect();
    const menuW = 204;
    const left = Math.max(10, Math.min(window.innerWidth - menuW - 10, rect.right - menuW));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top = spaceBelow >= 170 ? rect.bottom + 6 : Math.max(10, rect.top - Math.min(460, window.innerHeight * 0.78) - 6);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;

    // Prevent scrollbar drag / clicks inside the menu from closing it
    menu.addEventListener("mousedown", (ev) => ev.stopPropagation());
    menu.addEventListener("click", (ev) => ev.stopPropagation());

    menu.querySelectorAll("[data-lang-code]").forEach((optBtn) => {
      optBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const nextCode = optBtn.getAttribute("data-lang-code");
        if (nextCode) {
          selectEl.value = nextCode;
          renderTriggerContent(triggerBtn, nextCode);
          selectEl.dispatchEvent(new Event("change", { bubbles: true }));
        }
        closeMenu();
      });
    });

    activeMenu = menu;
    activeTrigger = triggerBtn;
    triggerBtn.setAttribute("aria-expanded", "true");
  }

  function enhanceSelect(selectEl) {
    if (!selectEl || selectEl.dataset.flagPickerBound === "1") return;
    ensureStyles();
    selectEl.dataset.flagPickerBound = "1";

    const label = selectEl.closest("label");
    if (label) {
      label.classList.add("ai-lang-pill-fixed");
    }

    // Hide native <select> completely so only ONE clean flag dropdown exists while keeping JS listeners 100% intact
    selectEl.style.display = "none";
    selectEl.setAttribute("aria-hidden", "true");
    selectEl.tabIndex = -1;

    const triggerBtn = document.createElement("button");
    triggerBtn.type = "button";
    triggerBtn.className = "ai-lang-flag-trigger";
    triggerBtn.setAttribute("aria-haspopup", "listbox");
    triggerBtn.setAttribute("aria-expanded", "false");
    triggerBtn.setAttribute("aria-label", selectEl.getAttribute("aria-label") || "Choose language");
    renderTriggerContent(triggerBtn, selectEl.value);

    selectEl.insertAdjacentElement("afterend", triggerBtn);

    triggerBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      openMenuFor(selectEl, triggerBtn);
    });

    // Keep trigger synced whenever code updates selectEl.value programmatically
    selectEl.addEventListener("change", () => renderTriggerContent(triggerBtn, selectEl.value));
    const syncFn = () => renderTriggerContent(triggerBtn, selectEl.value);
    window.addEventListener("aiLearning:teacherLangChanged", syncFn);
    window.addEventListener("aiLearning:guideLocaleChanged", syncFn);
    window.addEventListener("aiLearning:studentLangChanged", syncFn);
    // Sync once after initial i18n hydration tick
    setTimeout(syncFn, 60);
    setTimeout(syncFn, 300);
  }

  function scanAll() {
    document
      .querySelectorAll("select[data-teacher-lang-select], select#studentLangSelect, select#legalLangSelect")
      .forEach(enhanceSelect);
  }

  document.addEventListener("click", (ev) => {
    if (activeMenu && !activeMenu.contains(ev.target) && (!activeTrigger || !activeTrigger.contains(ev.target))) {
      closeMenu();
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeMenu();
  });
  window.addEventListener("resize", closeMenu);
  window.addEventListener("scroll", (ev) => {
    if (activeMenu && (ev.target === activeMenu || activeMenu.contains(ev.target))) return;
    closeMenu();
  }, true);

  window.__aiLearningFlagPicker = { enhanceSelect, scanAll, FLAGS };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      scanAll();
      // Catch dynamically injected #legalLangSelect on guide/terms/privacy
      setTimeout(scanAll, 50);
    }, { once: true });
  } else {
    scanAll();
    setTimeout(scanAll, 50);
  }
})();
