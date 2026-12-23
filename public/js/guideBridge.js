// public/js/guideBridge.js
// Ultra-lightweight (<1.5 KB) bridge so StudioGuide.js is strictly lazy-loaded on demand
// when the teacher clicks "Help Me" (0 KB / 0 DOM / 0 CPU when unused).
// Also keeps a tiny sessionStorage ring buffer of recent workspace actions so the Guide
// can orient or remind the teacher even if opened mid-session.

const GUIDE_OPEN_KEY = "aiLearning_guideOpen";
const GUIDE_ACTIONS_KEY = "aiLearning_guideActions";
const MAX_RECENT_ACTIONS = 8;

let guideModulePromise = null;
let lastContext = { screen: "hub" };

async function loadGuideModule() {
  if (!guideModulePromise) {
    guideModulePromise = import("./StudioGuide.js?v=avatar14");
  }
  return guideModulePromise;
}

export function isGuideOpenPreference() {
  try {
    return sessionStorage.getItem(GUIDE_OPEN_KEY) === "1";
  } catch (_) {
    return false;
  }
}

export function getRecentGuideActions() {
  try {
    const raw = sessionStorage.getItem(GUIDE_ACTIONS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(-MAX_RECENT_ACTIONS) : [];
  } catch (_) {
    return [];
  }
}

export function recordGuideAction(label) {
  const clean = String(label || "").trim().slice(0, 110);
  if (!clean) return;
  try {
    const list = getRecentGuideActions();
    if (list[list.length - 1] === clean) return;
    list.push(clean);
    if (list.length > MAX_RECENT_ACTIONS) list.splice(0, list.length - MAX_RECENT_ACTIONS);
    sessionStorage.setItem(GUIDE_ACTIONS_KEY, JSON.stringify(list));
  } catch (_) {}
}

function summarizeContextAction(ctx) {
  if (!ctx || typeof ctx !== "object") return "";
  if (ctx.screen === "hub") return "Opened Launch Hub";
  if (ctx.screen === "studio") {
    const step = Number(ctx.step ?? 0);
    if (step === 0) return "Opened Lesson Studio starter";
    if (step === 1) return "In Lesson Studio Step 1 (CEFR Level)";
    if (step === 2) return `In Lesson Studio Step 2 (Theme${ctx.cefrLevel ? ` · ${ctx.cefrLevel}` : ""})`;
    if (step === 3) return `In Lesson Studio Step 3 (Learning Point${ctx.theme ? ` · ${ctx.theme}` : ""})`;
    if (step === 4) return ctx.materialFirst ? "In Re-Invigorate Upload screen" : "In Lesson Studio Step 4 (Main Text)";
    if (step === 5) return "In Lesson Studio Step 5 (Vocabulary Review)";
    return "In Lesson Studio Step 6 (Confirm & Compile)";
  }
  if (ctx.screen === "workspace") {
    if (ctx.drawerOpen) return `Opened Lesson Detail drawer${ctx.summary ? ` (${ctx.summary.slice(0, 48)})` : ""}`;
    if (ctx.isExpanded) return "Opened Expanded Lessons view";
    if (ctx.courseState === "green") return "Viewing Classroom-synced Course (Green)";
    if (ctx.courseState === "amber") return "Viewing unsynced Course with lessons (Amber)";
    if (ctx.courseState === "red") return "Editing new/empty Course (Red)";
    return "Viewing Courses & Lessons Workspace";
  }
  return "";
}

export function setGuideContext(ctx) {
  lastContext = { ...(ctx || {}) };
  window.__aiLearningGuideContext = lastContext;
  const actionNote = summarizeContextAction(lastContext);
  if (actionNote) recordGuideAction(actionNote);

  if (guideModulePromise) {
    guideModulePromise.then((m) => m.updateGuideContext(lastContext)).catch(() => {});
  }
}

export async function toggleStudioGuide() {
  const mod = await loadGuideModule();
  mod.toggleGuide(lastContext);
}

export function bindHelpMeButton(btn) {
  if (!btn || btn.dataset.guideBound === "1") return;
  btn.dataset.guideBound = "1";
  btn.addEventListener("click", () => {
    toggleStudioGuide();
  });

  const syncBtnState = (isOpen) => {
    btn.setAttribute("aria-pressed", String(Boolean(isOpen)));
    btn.classList.toggle("ring-2", Boolean(isOpen));
    btn.classList.toggle("ring-sky-300/75", Boolean(isOpen));
  };

  syncBtnState(isGuideOpenPreference());
  window.addEventListener("aiLearning:guideStateChanged", (e) => {
    syncBtnState(Boolean(e.detail?.open));
  });
}

// Auto-resume ONLY if the user explicitly kept Help Me open while navigating between pages
export function resumeGuideIfOpen() {
  if (isGuideOpenPreference()) {
    loadGuideModule()
      .then((m) => m.openGuide(lastContext))
      .catch(() => {});
  }
}
