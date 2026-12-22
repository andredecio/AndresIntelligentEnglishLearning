// public/js/session/studentGuideBridge.js
// Lazy bridge (<1.2 KB) for StudentGuide.js — 0 KB / 0 DOM / 0 CPU until clicked.

let modPromise = null;
let lastCtx = { tabId: "first", isClassroomAssignment: false, advancedAiEnabled: false, isVideoTab: true, isSignedIn: false };
let nudgeListenerBound = false;

function loadGuide() {
  if (!modPromise) modPromise = import("./StudentGuide.js?v=stuguide15");
  return modPromise;
}

export function setStudentGuideContext(ctx) {
  lastCtx = { ...lastCtx, ...(ctx || {}) };
  if (modPromise) modPromise.then((m) => m.updateStudentGuideContext(lastCtx)).catch(() => {});
}

export function bindStudentHelpButton(btn) {
  if (!nudgeListenerBound && typeof window !== "undefined") {
    nudgeListenerBound = true;
    window.addEventListener("aiLearning:avatarNudge", (ev) => {
      const detail = ev?.detail;
      if (!detail?.text) return;
      // If StudentGuide is not loaded yet, lazy-load it now so the Living Avatar pops up automatically!
      if (!modPromise) {
        loadGuide()
          .then((m) => {
            if (typeof m.triggerStudentGuideNudge === "function") {
              m.triggerStudentGuideNudge(detail, lastCtx);
            } else {
              m.openStudentGuide(lastCtx);
            }
          })
          .catch(() => {});
      }
    });
  }
  if (!btn || btn.dataset.studentGuideBound === "1") return;
  btn.dataset.studentGuideBound = "1";
  btn.addEventListener("click", () => {
    loadGuide().then((m) => m.toggleStudentGuide(lastCtx)).catch(() => {});
  });
  window.addEventListener("aiLearning:studentGuideStateChanged", (e) => {
    const open = Boolean(e.detail?.open);
    btn.setAttribute("aria-pressed", String(open));
    btn.classList.toggle("ring-2", open);
    btn.classList.toggle("ring-amber-300/75", open);
  });
}
