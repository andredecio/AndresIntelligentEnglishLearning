// public/js/ModuleContent_Studio.js
// Reworked Layer 1 Courses & Lessons Studio:
// - 4/8 desktop split with stretchable 12-col Option A dense lessons view & persistent active-Course glow cues
// - Default Slot 0 ("No Course Selected") state, strict CEFR scoping/locking, 1-click Copy Course
// - Live ranked Title auto-search, dynamic Theme/LP dropdowns, CEFR filter & Order By controls
// - Decoupled Course-driven Google Classroom publishing, auto-push, Publish All Unposted, Roster Sync,
//   live Google Classroom removal guards, and Course-scoped 1st-attempt Submissions viewer.

import {
  db,
  functions,
  observeAuthState,
  signOutCurrentUser,
  GOOGLE_CLIENT_ID
} from "../firebase-services.js";
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  query,
  where,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.3.0/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";
import { LessonBuilderModal } from "./LessonBuilderModal.js?v=wallet30";
import { soundEngine } from "./soundEngine.js?v=perf7";
import { ensureFxRatesLoaded, formatMoneyFromUsd, setDisplayCurrencyLocal } from "./currencyHelper.js?v=wallet1";
import { WalletModal } from "./WalletModal.js?v=tiers7";
import { bindHelpMeButton, setGuideContext, resumeGuideIfOpen } from "./guideBridge.js?v=avatar13";

const CLASSROOM_SCOPES =
  "https://www.googleapis.com/auth/classroom.courses https://www.googleapis.com/auth/classroom.coursework.students https://www.googleapis.com/auth/classroom.rosters.readonly https://www.googleapis.com/auth/classroom.profile.emails";
const CLASSROOM_TOKEN_TTL_MS = 50 * 60 * 1000; // 50 minutes in-memory reuse
const CEFR_ORDER = { A0: 0, A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };
const CEFR_BANDS = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"];

const state = {
  user: null,
  courses: [],
  courseMode: "none", // "none" (Slot 0 default) | "existing" | "new"
  activeCourseIndex: -1,
  activeCourseLessonIds: [],
  selectedCefrGroupView: null,
  isCopiedDraft: false,
  isStretched: false,
  manualCefrFilter: "ALL",
  lessons: [],
  activeLessonId: null,
  activeLessonHasSubmissions: false,
  cachedClassroomToken: null,
  cachedClassroomTokenAt: 0,
  classroomTokenExpired: false
};

const el = (id) => document.getElementById(id);

function showToast(msg, isError = false, durationMs = 5500) {
  const t = el("studioToast");
  if (!t) return;
  t.textContent = msg;
  t.classList.remove("hidden", "border-sky-400/40", "text-sky-100", "border-rose-400/50", "text-rose-200");
  t.classList.add(isError ? "border-rose-400/50" : "border-sky-400/40", isError ? "text-rose-200" : "text-sky-100");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.add("hidden"), durationMs);
}

function esc(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function getTimestampMs(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts.seconds === "number") return ts.seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1e6);
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === "number") return ts;
  if (typeof ts === "string") {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function formatShortDate(ts) {
  const ms = getTimestampMs(ts);
  if (!ms) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(ms));
  } catch {
    return "";
  }
}

function getActiveSavedCourse() {
  if (state.courseMode !== "existing") return null;
  if (state.activeCourseIndex < 0 || state.activeCourseIndex >= state.courses.length) return null;
  return state.courses[state.activeCourseIndex] || null;
}

function getActiveCourseCefr() {
  if (state.courseMode === "none") return "";
  const selVal = String(el("courseCefrSelect")?.value || "").trim().toUpperCase();
  if (selVal) return selVal;
  const saved = getActiveSavedCourse();
  return String(saved?.CEFR_LEVEL || "").trim().toUpperCase();
}

function getRosterCount(course) {
  if (!course || !course.studentRoster) return 0;
  if (Array.isArray(course.studentRoster)) return course.studentRoster.length;
  if (typeof course.studentRoster === "object") return Object.keys(course.studentRoster).length;
  return 0;
}

function getUnpostedLessonIds(course, lessonIds) {
  const assignments = course?.classroomAssignments || {};
  return (lessonIds || []).filter((lid) => !assignments[lid]?.courseWorkId);
}

function isAuthTokenError(err) {
  const msg = String(err?.message || "").toLowerCase();
  return (
    msg.includes("invalid credentials") ||
    msg.includes("unauthenticated") ||
    msg.includes("invalid_grant") ||
    msg.includes("401") ||
    msg.includes("token") && msg.includes("expired")
  );
}

// --- Shared Multi-Currency Wallet Modal ---
const walletModal = window.__sharedWalletModal || new WalletModal();
window.__sharedWalletModal = walletModal;

let studioBalanceUsd = 0;

function renderStudioWallet() {
  const amtEl = el("studioWalletAmount");
  if (amtEl) amtEl.textContent = formatMoneyFromUsd(studioBalanceUsd);
}

el("studioWalletPill")?.addEventListener("click", () => {
  walletModal.open({ initialTab: "topup" });
});

window.addEventListener("aiLearning:walletUpdated", (e) => {
  if (typeof e.detail?.currentBalanceUsd === "number") {
    studioBalanceUsd = e.detail.currentBalanceUsd;
    if (state.user?.profile) state.user.profile.currentBalance = studioBalanceUsd;
    if (window.__currentStudioUser?.profile) window.__currentStudioUser.profile.currentBalance = studioBalanceUsd;
  }
  renderStudioWallet();
});

window.addEventListener("aiLearning:currencyChanged", () => {
  renderStudioWallet();
});

// --- Shared AI Builder Modal (New Lesson & Clone & Customize) ---
const builderModal = new LessonBuilderModal({
  onSuccess: async (res) => {
    showToast("Lesson ready! Opening details…");
    await loadAllData();
    if (res?.lessonId) {
      openLessonDrawer(res.lessonId);
    }
  }
});

// --- Data Loading ---
async function loadAllData({ selectCourseId = null } = {}) {
  if (!state.user) return;
  const uid = state.user.uid;
  const isAdmin = Boolean(state.user.customClaims?.admin);
  const prevActiveCourseId = selectCourseId || getActiveSavedCourse()?.id || null;

  try {
    const courseQuery = isAdmin
      ? query(collection(db, "COURSE"), orderBy("createdAt", "desc"))
      : query(collection(db, "COURSE"), where("ownerUid", "==", uid), orderBy("createdAt", "desc"));
    const lessonQuery = isAdmin
      ? query(collection(db, "LESSON"), orderBy("createdAt", "desc"))
      : query(collection(db, "LESSON"), where("ownerUid", "==", uid), orderBy("createdAt", "desc"));

    const [cSnap, lSnap] = await Promise.all([
      getDocs(courseQuery).catch(() => getDocs(query(collection(db, "COURSE"), where("ownerUid", "==", uid)))),
      getDocs(lessonQuery).catch(() => getDocs(query(collection(db, "LESSON"), where("ownerUid", "==", uid))))
    ]);

    state.courses = cSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
    state.lessons = lSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

    // Reconcile active Course selection without auto-selecting on initial load (default stays Slot 0 "none")
    if (selectCourseId) {
      const idx = state.courses.findIndex((c) => c.id === selectCourseId);
      if (idx >= 0) {
        state.courseMode = "existing";
        state.activeCourseIndex = idx;
        state.isCopiedDraft = false;
      } else {
        state.courseMode = "none";
        state.activeCourseIndex = -1;
      }
    } else if (state.courseMode === "existing") {
      const idx = prevActiveCourseId ? state.courses.findIndex((c) => c.id === prevActiveCourseId) : -1;
      if (idx >= 0) {
        state.activeCourseIndex = idx;
      } else {
        state.courseMode = "none";
        state.activeCourseIndex = -1;
        state.activeCourseLessonIds = [];
      }
    }

    populateDynamicFilters();
    renderCoursePanel({ preserveDraftInputs: state.courseMode === "new" });
    syncCefrFilterWithActiveCourse();
    updateStretchLayout();
    renderLessonsList();

    if (state.activeLessonId && !el("lessonDrawer").classList.contains("hidden")) {
      if (state.lessons.some((l) => l.id === state.activeLessonId)) {
        await openLessonDrawer(state.activeLessonId);
      } else {
        el("lessonDrawer").classList.add("hidden");
        state.activeLessonId = null;
      }
    }
  } catch (err) {
    console.error("Error loading courses/lessons:", err);
    showToast(`Could not load records: ${err.message}`, true);
  }
}

// --- Dynamic Theme & Learning Point Filters ---
function populateDynamicFilters() {
  const themeSel = el("lessonThemeFilter");
  const lpSel = el("lessonLpFilter");

  if (themeSel) {
    const prevTheme = themeSel.value || "ALL";
    const themes = Array.from(
      new Set(
        state.lessons
          .map((l) => String(l.THEME || "").trim())
          .filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

    const allThemesLabel = window.__aiLearningTeacherI18n ? window.__aiLearningTeacherI18n.t("allThemes") : "All Themes";
    themeSel.innerHTML =
      `<option value="ALL">${esc(allThemesLabel)}</option>` +
      themes.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join("");
    themeSel.value = themes.includes(prevTheme) ? prevTheme : "ALL";
  }

  if (lpSel) {
    const prevLp = lpSel.value || "ALL";
    const lps = Array.from(
      new Set(
        state.lessons
          .map((l) => String(l.learningPointName || "").trim())
          .filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

    const allLpsLabel = window.__aiLearningTeacherI18n ? window.__aiLearningTeacherI18n.t("allLps") : "All Learning Points";
    lpSel.innerHTML =
      `<option value="ALL">${esc(allLpsLabel)}</option>` +
      lps.map((lp) => `<option value="${esc(lp)}">${esc(lp)}</option>`).join("");
    lpSel.value = lps.includes(prevLp) ? prevLp : "ALL";
  }
}

function syncCefrFilterWithActiveCourse() {
  const cefrFilter = el("lessonCefrFilter");
  if (!cefrFilter) return;

  const activeCefr = getActiveCourseCefr();
  if (state.courseMode !== "none" && activeCefr) {
    cefrFilter.value = activeCefr;
    cefrFilter.disabled = true;
    cefrFilter.title = `Scoped to active Course CEFR (${activeCefr})`;
    cefrFilter.classList.add("opacity-75", "cursor-not-allowed", "border-sky-400/40");
  } else {
    cefrFilter.disabled = false;
    cefrFilter.title = "Filter lessons by CEFR level";
    cefrFilter.value = state.manualCefrFilter || "ALL";
    cefrFilter.classList.remove("opacity-75", "cursor-not-allowed", "border-sky-400/40");
  }
  updateActiveFilterHighlights();
}

function updateActiveFilterHighlights() {
  const searchEl = el("lessonSearchInput");
  const themeEl = el("lessonThemeFilter");
  const lpEl = el("lessonLpFilter");
  const cefrEl = el("lessonCefrFilter");

  searchEl?.classList.toggle("mc-filter-active", Boolean((searchEl.value || "").trim()));
  themeEl?.classList.toggle("mc-filter-active", Boolean(themeEl.value && themeEl.value !== "ALL"));
  lpEl?.classList.toggle("mc-filter-active", Boolean(lpEl.value && lpEl.value !== "ALL"));
  cefrEl?.classList.toggle("mc-filter-active", Boolean(cefrEl && !cefrEl.disabled && cefrEl.value && cefrEl.value !== "ALL"));
}

// Dynamically stretch Course Description downward ONLY when synced with Google Classroom (where attached list is hidden)
function syncCourseDescHeight() {
  const descEl = el("courseDescInput");
  const wrapEl = el("courseDescWrap");
  if (!descEl || !wrapEl) return;

  const activeCourse = getActiveSavedCourse();
  const isSynced = Boolean(activeCourse?.classroomCourseId);

  if (!isSynced) {
    wrapEl.classList.remove("flex-1", "min-h-0");
    wrapEl.classList.add("shrink-0");
    descEl.style.height = "";
    descEl.style.maxHeight = "";
    return;
  }

  wrapEl.classList.remove("shrink-0");
  wrapEl.classList.add("flex-1", "min-h-0");
  descEl.style.height = "auto";

  // Measure available height inside #courseDescWrap after layout so it expands cleanly without overflowing footer
  requestAnimationFrame(() => {
    const labelH = wrapEl.querySelector("label")?.offsetHeight || 20;
    const availH = Math.max(108, wrapEl.clientHeight - labelH - 6);
    const naturalH = Math.max(108, descEl.scrollHeight + 4);
    descEl.style.maxHeight = `${availH}px`;
    descEl.style.height = `${Math.min(naturalH, availH)}px`;
  });
}

// --- Stretchable Right Panel & Active Course Glow Cues ---
function updateStretchLayout() {
  const coursePanel = el("mcCoursePanel");
  const lessonsPanel = el("mcLessonsPanel");
  const lessonsCard = el("mcLessonsCard");
  const stretchBtn = el("toggleStretchBtn");
  const bannerBtn = el("stretchedActiveCourseBanner");
  const bannerText = el("stretchedActiveCourseText");

  const stretched = Boolean(state.isStretched);
  const hasActiveCourse = state.courseMode === "existing" || state.courseMode === "new";

  coursePanel?.classList.toggle("mc-course-hidden-stretched", stretched);
  lessonsPanel?.classList.toggle("mc-lessons-stretched", stretched);
  lessonsCard?.classList.toggle("mc-stretched-course-pulse", stretched && hasActiveCourse);

  if (stretchBtn) {
    const i18n = window.__aiLearningTeacherI18n;
    stretchBtn.textContent = stretched
      ? (i18n ? i18n.t("backBtn") : "← Back")
      : (i18n ? i18n.t("expandBtn") : "⤢ Expand");
    stretchBtn.setAttribute("aria-pressed", String(stretched));
  }

  if (bannerBtn && bannerText) {
    if (stretched && hasActiveCourse) {
      let title = "New Course Draft";
      let cefr = "Mixed";
      if (state.courseMode === "existing") {
        const c = getActiveSavedCourse();
        title = c?.TITLE || "Untitled Course";
        cefr = c?.CEFR_LEVEL || "Mixed";
      } else {
        title = el("courseTitleInput")?.value.trim() || (state.isCopiedDraft ? "Copied Course Draft" : "New Course Draft");
        cefr = el("courseCefrSelect")?.value || "Mixed";
      }
      bannerText.textContent = `Active Course: ${title} (${cefr})`;
      bannerBtn.classList.remove("hidden");
    } else {
      bannerBtn.classList.add("hidden");
    }
  }
}

// --- Course Panel Rendering & Strict Field/CEFR Locks ---
function updateCourseFieldLocks() {
  const activeCourse = getActiveSavedCourse();
  const isLinked = Boolean(activeCourse?.classroomCourseId);
  const hasAttached = state.activeCourseLessonIds.length > 0;
  const lockCefr = isLinked || hasAttached;

  const titleInput = el("courseTitleInput");
  const cefrSelect = el("courseCefrSelect");
  const descInput = el("courseDescInput");
  const recordHeading = el("courseRecordHeading");
  const recordLockIcon = el("courseRecordLockIcon");

  if (titleInput) {
    titleInput.disabled = isLinked;
    titleInput.classList.toggle("mc-locked-input", isLinked);
    titleInput.title = isLinked ? "Locked — synced with Google Classroom" : "";
  }
  if (descInput) {
    descInput.disabled = isLinked;
    descInput.classList.toggle("mc-locked-input", isLinked);
    descInput.title = isLinked ? "Locked — synced with Google Classroom" : "";
  }
  if (cefrSelect) {
    cefrSelect.disabled = lockCefr;
    cefrSelect.classList.toggle("mc-locked-input", lockCefr);
    cefrSelect.title = isLinked
      ? "Locked — synced with Google Classroom"
      : hasAttached
        ? "Remove attached lessons to change CEFR"
        : "";
  }
  if (recordLockIcon) {
    recordLockIcon.classList.toggle("hidden", !isLinked);
  }
  if (recordHeading) {
    recordHeading.title = isLinked
      ? "Title, CEFR & Description are locked while synced with Google Classroom."
      : "";
  }
}

// Dual-purpose Google Classroom icon in the Course header:
// - Hidden in Slot 0 or when an unsynced Course has 0 lessons (Red state)
// - Slightly greyed-out (Amber state): click to sync & push the course + lessons to Google Classroom
// - Full colour (Green state): click to open Google Classroom (or finish syncing any unposted lessons)
function updateCourseClassroomIcon() {
  const gcBtn = el("courseClassroomBtn");
  if (!gcBtn) return;

  const activeCourse = getActiveSavedCourse();
  const isSynced = Boolean(activeCourse?.classroomCourseId);
  const hasLessons = state.activeCourseLessonIds.length > 0;

  if (state.courseMode === "none" || (!isSynced && !hasLessons)) {
    gcBtn.classList.add("hidden");
    gcBtn.classList.remove("mc-gc-icon-presync", "mc-gc-icon-synced");
    return;
  }

  gcBtn.classList.remove("hidden", "mc-gc-icon-presync", "mc-gc-icon-synced");
  if (isSynced) {
    const unposted = getUnpostedLessonIds(activeCourse, state.activeCourseLessonIds);
    const rosterCount = getRosterCount(activeCourse);
    if (state.classroomTokenExpired) {
      gcBtn.classList.add("mc-gc-icon-presync");
      gcBtn.setAttribute("aria-label", "Reconnect Google Classroom");
      gcBtn.title = "Google Classroom session expired — click to reconnect & sync";
      return;
    }
    gcBtn.classList.add("mc-gc-icon-synced");
    gcBtn.setAttribute("aria-label", "Google Classroom");
    if (unposted.length > 0) {
      gcBtn.title = `Sync ${unposted.length} unposted lesson${unposted.length === 1 ? "" : "s"} to Google Classroom`;
    } else {
      gcBtn.title = rosterCount
        ? `Open in Google Classroom · ${rosterCount} Enrolled Student${rosterCount === 1 ? "" : "s"}`
        : "Open in Google Classroom";
    }
  } else {
    gcBtn.classList.add("mc-gc-icon-presync");
    gcBtn.setAttribute("aria-label", "Google Classroom");
    gcBtn.title = "Sync this course & its lessons to Google Classroom";
  }
}

// Subtle 3-state traffic-light tint on the Course glass card:
// - Neutral: No Course Selected (Slot 0)
// - Subtle Red: No attached lessons & not synced to Google Classroom
// - Subtle Amber: Has attached lesson(s) & not synced to Google Classroom
// - Subtle Green: Synced with Google Classroom
function emitWorkspaceGuideContext() {
  const activeCourse = getActiveSavedCourse();
  const isSynced = Boolean(activeCourse?.classroomCourseId);
  const isActive = state.courseMode === "new" || Boolean(activeCourse);
  const hasLessons = state.activeCourseLessonIds.length > 0;
  const courseState = !isActive ? "none" : isSynced ? "green" : hasLessons ? "amber" : "red";
  const drawerOpen = Boolean(state.activeLessonId && !el("lessonDrawer")?.classList.contains("hidden"));

  setGuideContext({
    screen: "workspace",
    courseState,
    cefrLevel: getActiveCourseCefr(),
    isExpanded: Boolean(state.isStretched),
    drawerOpen,
    summary: drawerOpen
      ? "Viewing Lesson Detail Sheet"
      : state.isStretched
        ? "Expanded Lessons View"
        : `Courses & Lessons (${courseState})`
  });
}

function updateLessonDrawerTint(lessonId = state.activeLessonId) {
  const drawer = el("lessonDrawer");
  if (!drawer) return;
  const activeCourse = getActiveSavedCourse();
  const isAttached =
    Boolean(lessonId) &&
    state.courseMode === "existing" &&
    Boolean(activeCourse) &&
    state.activeCourseLessonIds.includes(lessonId);
  const isSynced = Boolean(activeCourse?.classroomCourseId);

  drawer.classList.toggle("mc-drawer-state-green", isAttached && isSynced);
  drawer.classList.toggle("mc-drawer-state-amber", isAttached && !isSynced);
}

function updateCoursePanelTint() {
  const courseCard = el("mcCourseCard");
  const activeCourse = getActiveSavedCourse();
  const isSynced = Boolean(activeCourse?.classroomCourseId);
  const isActive = state.courseMode === "new" || Boolean(activeCourse);
  const hasLessons = state.activeCourseLessonIds.length > 0;

  if (courseCard) {
    courseCard.classList.toggle("mc-course-state-red", isActive && !isSynced && !hasLessons);
    courseCard.classList.toggle("mc-course-state-amber", isActive && !isSynced && hasLessons);
    courseCard.classList.toggle("mc-course-state-green", isActive && isSynced);
  }
  el("lessonsClassroomSuffix")?.classList.toggle("hidden", !isSynced);
  updateLessonDrawerTint();
  updateCourseClassroomIcon();
  emitWorkspaceGuideContext();
}

function updateCourseCounterLabel(statusSuffix = "") {
  const countLbl = el("courseCounterLabel");
  if (!countLbl) return;
  let base = "";
  if (state.courseMode === "none") {
    base = state.courses.length ? `No Course Selected · ${state.courses.length} saved` : "No Course Selected";
  } else if (state.courseMode === "new") {
    base = "New Course";
  } else {
    base = `Course ${state.activeCourseIndex + 1} of ${state.courses.length}`;
  }
  countLbl.textContent = statusSuffix ? `${base} · ${statusSuffix}` : base;
}

function renderCoursePanel({ preserveDraftInputs = false } = {}) {
  const prevBtn = el("prevCourseBtn");
  const nextBtn = el("nextCourseBtn");
  const delBtn = el("deleteCourseBtn");
  const copyBtn = el("copyCourseBtn");
  const emptyState = el("courseEmptyState");
  const emptyBrowseBtn = el("emptyBrowseFirstCourseBtn");
  const editorBody = el("courseEditorBody");
  const editorFooter = el("courseEditorFooter");

  const activeCourse = getActiveSavedCourse();

  if (state.courseMode === "none") {
    updateCourseCounterLabel();
    state.activeCourseLessonIds = [];
    emptyState.classList.remove("hidden");
    editorBody.classList.add("hidden");
    editorFooter.classList.add("hidden");
    emptyBrowseBtn?.classList.toggle("hidden", state.courses.length === 0);

    prevBtn.disabled = true;
    nextBtn.disabled = state.courses.length === 0;
    updateCourseFieldLocks();
    updateCoursePanelTint();
    return;
  }

  emptyState.classList.add("hidden");
  editorBody.classList.remove("hidden");

  if (state.courseMode === "new") {
    updateCourseCounterLabel();
    if (!preserveDraftInputs) {
      el("courseTitleInput").value = "";
      el("courseCefrSelect").value = "";
      el("courseDescInput").value = "";
      state.activeCourseLessonIds = [];
    }
    editorFooter.classList.add("hidden");
    delBtn.classList.add("hidden");
    copyBtn.classList.add("hidden");

    prevBtn.disabled = false; // Returns to Slot 0 "none"
    nextBtn.disabled = state.courses.length === 0;
  } else if (activeCourse) {
    updateCourseCounterLabel();
    el("courseTitleInput").value = activeCourse.TITLE || "";
    el("courseCefrSelect").value = activeCourse.CEFR_LEVEL || "";
    el("courseDescInput").value = activeCourse.DESCRIPTION || "";
    state.activeCourseLessonIds = Array.isArray(activeCourse.lessonIds) ? [...activeCourse.lessonIds] : [];

    editorFooter.classList.remove("hidden");
    delBtn.classList.remove("hidden");
    copyBtn.classList.remove("hidden");

    // From Course 1 (index 0), < Prev returns cleanly to Slot 0 "No Course Selected"
    prevBtn.disabled = false;
    nextBtn.disabled = state.activeCourseIndex >= state.courses.length - 1;
  }

  renderAttachedLessons();
  renderIntakeGroupsPanel();
  updateCourseFieldLocks();

  if (activeCourse?.classroomCourseId) {
    reconcileActiveCourseClassroom();
  }
}

function summarizeCourseCefrGroups(course) {
  const groups = Object.fromEntries(CEFR_BANDS.map((b) => [b, []]));
  const unplaced = [];
  const roster = Array.isArray(course?.studentRoster) ? course.studentRoster : [];
  for (const s of roster) {
    if (s?.status === "removed") continue;
    const band = String(s?.cefrGroup || "").trim().toUpperCase();
    if (CEFR_BANDS.includes(band)) groups[band].push(s);
    else unplaced.push(s);
  }
  return { groups, unplaced, total: roster.filter((s) => s?.status !== "removed").length };
}

function renderIntakeGroupsPanel() {
  const sec = el("courseIntakeSection");
  const chipsEl = el("courseCefrGroupChips");
  const rosterEl = el("courseCefrGroupRoster");
  const assignBtn = el("assignIntakeLevelCheckBtn");
  const copyLinkBtn = el("copyIntakeLinkBtn");
  const gcLink = el("openIntakeClassroomLink");
  if (!sec || !chipsEl || !rosterEl) return;

  const activeCourse = getActiveSavedCourse();
  if (!activeCourse) {
    sec.classList.add("hidden");
    return;
  }

  const summary = summarizeCourseCefrGroups(activeCourse);
  const hasPlaced = CEFR_BANDS.some((b) => summary.groups[b].length > 0);
  const cefrNorm = String(activeCourse.CEFR_LEVEL || "").trim().toUpperCase();
  const isMixedIntake = !cefrNorm || cefrNorm === "ALL";
  const hasPlacement = Boolean(activeCourse.intakePlacement?.sessionLink);

  if (!isMixedIntake && !hasPlacement && !hasPlaced) {
    sec.classList.add("hidden");
    return;
  }

  sec.classList.remove("hidden");

  if (assignBtn) {
    if (hasPlacement && activeCourse.intakePlacement?.courseWorkId) {
      assignBtn.textContent = "✓ Level Check Live";
      assignBtn.disabled = true;
    } else if (hasPlacement) {
      assignBtn.textContent = "✦ Post Level Check";
      assignBtn.disabled = false;
    } else {
      assignBtn.textContent = "✦ Assign Level Check";
      assignBtn.disabled = false;
    }
  }
  if (copyLinkBtn) {
    copyLinkBtn.classList.toggle("hidden", !hasPlacement);
  }
  if (gcLink) {
    gcLink.classList.add("hidden");
  }

  const activeBands = CEFR_BANDS.filter((b) => summary.groups[b].length > 0);
  if (!activeBands.length && summary.unplaced.length === 0) {
    chipsEl.innerHTML = `<span class="text-slate-400">Assign the Adaptive Level Check to auto-group students into A0–C2 bands.</span>`;
    rosterEl.classList.add("hidden");
    state.selectedCefrGroupView = null;
    return;
  }

  const chipParts = activeBands.map((b) => {
    const isSel = state.selectedCefrGroupView === b;
    return `<button type="button" data-cefr-chip="${b}" class="px-2.5 py-0.5 rounded-full border font-semibold transition ${
      isSel
        ? "bg-teal-400/25 border-teal-300 text-white"
        : "bg-teal-500/12 border-teal-400/35 text-teal-200 hover:bg-teal-500/25"
    }">${b} · ${summary.groups[b].length}</button>`;
  });
  if (summary.unplaced.length > 0) {
    const isSel = state.selectedCefrGroupView === "UNPLACED";
    chipParts.push(
      `<button type="button" data-cefr-chip="UNPLACED" class="px-2.5 py-0.5 rounded-full border font-medium transition ${
        isSel
          ? "bg-amber-400/25 border-amber-300 text-white"
          : "bg-white/6 border-white/15 text-slate-300 hover:bg-white/12"
      }">Unplaced · ${summary.unplaced.length}</button>`
    );
  }
  chipsEl.innerHTML = chipParts.join("");

  chipsEl.querySelectorAll("[data-cefr-chip]").forEach((btn) => {
    btn.onclick = () => {
      const band = btn.dataset.cefrChip;
      state.selectedCefrGroupView = state.selectedCefrGroupView === band ? null : band;
      renderIntakeGroupsPanel();
    };
  });

  if (!state.selectedCefrGroupView) {
    rosterEl.classList.add("hidden");
    return;
  }

  const members =
    state.selectedCefrGroupView === "UNPLACED"
      ? summary.unplaced
      : (summary.groups[state.selectedCefrGroupView] || []);

  if (!members.length) {
    rosterEl.classList.add("hidden");
    state.selectedCefrGroupView = null;
    return;
  }

  rosterEl.classList.remove("hidden");
  rosterEl.innerHTML = members
    .map((m) => {
      const curBand = String(m.cefrGroup || "").toUpperCase();
      return `
        <div class="flex items-center justify-between gap-2 px-2 py-1 rounded-xl bg-white/5 border border-white/8 text-[11px]">
          <div class="min-w-0 truncate text-slate-200" title="${esc(m.email || "")}">
            <span class="font-medium">${esc(m.name || m.email || "Student")}</span>
            ${m.email && m.name && m.name !== m.email ? `<span class="text-slate-400 ml-1">${esc(m.email)}</span>` : ""}
          </div>
          <select data-override-email="${esc(m.email || "")}" data-override-uid="${esc(m.studentUid || "")}" data-override-gid="${esc(m.googleUserId || "")}" aria-label="Change student CEFR group" class="shrink-0 px-1.5 py-0.5 rounded-lg bg-slate-900 border border-white/15 text-[11px] text-teal-200 outline-none">
            <option value="">Unplaced</option>
            ${CEFR_BANDS.map((b) => `<option value="${b}" ${curBand === b ? "selected" : ""}>${b}</option>`).join("")}
          </select>
        </div>
      `;
    })
    .join("");

  rosterEl.querySelectorAll("select[data-override-email]").forEach((sel) => {
    sel.onchange = async () => {
      const nextBand = sel.value || null;
      sel.disabled = true;
      try {
        const fn = httpsCallable(functions, "updateStudentCefrGroup", { timeout: 60000 });
        const res = await fn({
          firestoreCourseId: activeCourse.id,
          email: sel.dataset.overrideEmail || "",
          studentUid: sel.dataset.overrideUid || null,
          googleUserId: sel.dataset.overrideGid || null,
          cefrGroup: nextBand,
          accessToken: state.cachedClassroomToken || null
        });
        if (Array.isArray(res.data?.studentRoster)) {
          activeCourse.studentRoster = res.data.studentRoster;
        }
        const added = Number(res.data?.addedAssignments || 0);
        showToast(
          `Updated student CEFR group to ${nextBand || "Unplaced"}${added ? ` (+${added} Classroom assignment${added === 1 ? "" : "s"} unlocked)` : ""}.`
        );
        renderIntakeGroupsPanel();
      } catch (err) {
        showToast(`Could not update CEFR group: ${err.message}`, true);
        renderIntakeGroupsPanel();
      }
    };
  });
}

function renderAttachedLessons() {
  const list = el("courseAttachedLessons");
  const section = el("courseAttachedSection");
  const activeCourse = getActiveSavedCourse();
  const isSynced = Boolean(activeCourse?.classroomCourseId);
  const assignments = activeCourse?.classroomAssignments || {};

  el("courseLessonCountBadge").textContent = `${state.activeCourseLessonIds.length} Lesson${state.activeCourseLessonIds.length === 1 ? "" : "s"} Attached`;
  updateCoursePanelTint();

  // Hide the redundant attached-lessons list once synced with Google Classroom (already shown in the green In Course block)
  if (section) {
    section.classList.toggle("hidden", isSynced);
  }
  syncCourseDescHeight();
  if (isSynced) {
    updateCourseFieldLocks();
    return;
  }

  if (!state.activeCourseLessonIds.length) {
    list.innerHTML = `<li class="text-xs text-slate-400 p-2.5 rounded-2xl bg-white/5 text-center">No lessons attached yet. Click “+ Add to Course” on a matching lesson on the right.</li>`;
    updateCourseFieldLocks();
    return;
  }

  list.innerHTML = state.activeCourseLessonIds
    .map((lid, idx) => {
      const l = state.lessons.find((x) => x.id === lid);
      const isPosted = Boolean(assignments[lid]?.courseWorkId);
      const removeBtnHtml = isSynced
        ? ""
        : `<button type="button" data-rem-lid="${esc(lid)}" class="px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/30 transition">Remove</button>`;
      return `
        <li class="flex items-center justify-between gap-2 p-1.5 rounded-xl bg-white/5 border border-white/10 text-xs">
          <button type="button" data-open-lid="${esc(lid)}" class="text-left flex-1 min-w-0 hover:text-sky-300 truncate">
            <span class="text-sky-400 font-bold mr-1">${idx + 1}.</span>
            ${esc(l ? l.TITLE : `Lesson (${lid.slice(0, 6)}…)`)}
          </button>
          <div class="flex items-center gap-1.5 shrink-0">
            ${isPosted ? `<span title="Published to Google Classroom" class="px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[10px] font-semibold text-emerald-200">✓ GC</span>` : ""}
            ${removeBtnHtml}
          </div>
        </li>
      `;
    })
    .join("");

  list.querySelectorAll("[data-open-lid]").forEach((b) => {
    b.onclick = () => openLessonDrawer(b.dataset.openLid);
  });

  list.querySelectorAll("[data-rem-lid]").forEach((b) => {
    b.onclick = async () => {
      const currentCourse = getActiveSavedCourse();
      if (currentCourse?.classroomCourseId) return; // Synced Courses do not allow detaching lessons
      const lid = b.dataset.remLid;

      // Unsynced Course: instant frictionless detach + silent auto-save!
      state.activeCourseLessonIds = state.activeCourseLessonIds.filter((id) => id !== lid);
      soundEngine.playTap();
      renderAttachedLessons();
      renderLessonsList();
      refreshOpenDrawerIfNeeded();
      await persistActiveCourseNow();
    };
  });

  updateCourseFieldLocks();
}

// --- Search Scoring, Filtering, Sorting & 2-Zone / Stretched Dense Rendering ---
function isCefrCompatibleWithActiveCourse(lessonCefr) {
  if (state.courseMode === "none") return false;
  const activeCourseCefr = getActiveCourseCefr();
  if (!activeCourseCefr) return true; // "Mixed / Any" allows all CEFR levels
  return String(lessonCefr || "").trim().toUpperCase() === activeCourseCefr;
}

function getSearchScore(lesson, q) {
  if (!q) return 1;
  const title = String(lesson.TITLE || "").toLowerCase();
  const theme = String(lesson.THEME || "").toLowerCase();
  const lp = String(lesson.learningPointName || "").toLowerCase();

  if (title === q) return 100;
  if (title.startsWith(q)) return 90;
  const words = title.split(/[\s\-_/:,()]+/).filter(Boolean);
  if (words.some((w) => w.startsWith(q))) return 80;
  if (title.includes(q)) return 60;
  if (theme.includes(q) || lp.includes(q)) return 30;
  return 0;
}

function compareLessons(a, b, sortBy, q) {
  if (q) {
    const sa = getSearchScore(a, q);
    const sb = getSearchScore(b, q);
    if (sa !== sb) return sb - sa; // Best title match FIRST!
  }

  if (sortBy === "title") {
    return String(a.TITLE || "").localeCompare(String(b.TITLE || ""), undefined, { sensitivity: "base" });
  }

  if (sortBy === "cefr") {
    const ra = CEFR_ORDER[String(a.CEFR_LEVEL || "").trim().toUpperCase()] ?? 99;
    const rb = CEFR_ORDER[String(b.CEFR_LEVEL || "").trim().toUpperCase()] ?? 99;
    if (ra !== rb) return ra - rb;
    const da = getTimestampMs(a.createdAt);
    const dbMs = getTimestampMs(b.createdAt);
    if (da !== dbMs) return dbMs - da;
    return String(a.TITLE || "").localeCompare(String(b.TITLE || ""), undefined, { sensitivity: "base" });
  }

  // Default: "date" — Date Created (Newest first -> Title A-Z)
  const da = getTimestampMs(a.createdAt);
  const dbMs = getTimestampMs(b.createdAt);
  if (da !== dbMs) return dbMs - da;
  return String(a.TITLE || "").localeCompare(String(b.TITLE || ""), undefined, { sensitivity: "base" });
}

function renderLessonRowHtml(l, { inCourse, showAddButton, isPostedInCourse, assignmentMeta, dense }) {
  const isSelected = state.activeLessonId === l.id;
  const dateStr = formatShortDate(l.createdAt);
  const cefr = l.CEFR_LEVEL || "B1";
  const title = l.TITLE || "Untitled Lesson";
  const theme = l.THEME || "General";
  const lp = l.learningPointName || "Core English";

  const targetTag =
    isPostedInCourse && assignmentMeta?.assigneeMode === "INDIVIDUAL_STUDENTS" && assignmentMeta?.targetCefrGroup
      ? ` · GC (${esc(assignmentMeta.targetCefrGroup)}${assignmentMeta.targetedStudentCount ? ` · ${assignmentMeta.targetedStudentCount}` : ""})`
      : isPostedInCourse
        ? " · GC"
        : "";

  const statusPill = inCourse
    ? `<span class="px-2.5 py-1 rounded-full text-[11px] font-semibold border bg-emerald-500/20 border-emerald-400/40 text-emerald-200 whitespace-nowrap">✓ In Course${targetTag}</span>`
    : showAddButton
      ? `<button type="button" data-add-course="${esc(l.id)}" class="px-2.5 py-1 rounded-full text-[11px] font-semibold border bg-white/8 hover:bg-sky-500/20 border-white/15 text-slate-200 transition whitespace-nowrap">+ Add to Course</button>`
      : "";

  if (dense) {
    // Option A: Wide 1-Column Dense Row (Stretched View — ~2x more lessons visible!)
    return `
      <li class="py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border ${isSelected ? "border-sky-400 bg-sky-500/12" : "border-white/10"} transition flex items-center gap-2.5">
        <button type="button" data-select-lesson="${esc(l.id)}" class="flex-1 min-w-0 flex items-center gap-2.5 text-left">
          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-violet-500/20 text-violet-200 border border-violet-400/35 shrink-0">${esc(cefr)}</span>
          <span class="text-xs sm:text-sm font-semibold text-white truncate flex-[1.5] min-w-[120px]">${esc(title)}</span>
          <span class="text-xs text-slate-300 truncate flex-1 min-w-[90px] mc-dense-theme">${esc(theme)}</span>
          <span class="text-xs text-sky-300 truncate flex-1 min-w-[100px] mc-dense-lp">${esc(lp)}</span>
          <span class="text-[11px] text-slate-400 tabular-nums shrink-0 w-14 text-right">${esc(dateStr)}</span>
        </button>
        <div class="flex items-center gap-1.5 shrink-0">
          ${statusPill}
          <button type="button" data-select-lesson="${esc(l.id)}" class="px-2.5 py-1 rounded-full bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-[11px] font-semibold text-sky-200 transition">Open</button>
        </div>
      </li>
    `;
  }

  // Standard Split View Row
  return `
    <li class="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border ${isSelected ? "border-sky-400 bg-sky-500/10" : "border-white/10"} transition flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <button type="button" data-select-lesson="${esc(l.id)}" class="text-left flex-1 min-w-0">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-violet-500/20 text-violet-200 border border-violet-400/35 shrink-0">${esc(cefr)}</span>
          <span class="text-sm font-semibold text-white truncate flex-1 min-w-0">${esc(title)}</span>
          ${dateStr ? `<span class="text-[11px] text-slate-400 tabular-nums shrink-0">${esc(dateStr)}</span>` : ""}
        </div>
        <div class="text-xs text-slate-400 mt-1 truncate">
          ${esc(theme)} &middot; <span class="text-sky-300">${esc(lp)}</span>
        </div>
      </button>
      <div class="flex items-center gap-1.5 shrink-0">
        ${statusPill}
        <button type="button" data-select-lesson="${esc(l.id)}" class="px-3 py-1.5 rounded-full bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-semibold text-sky-200 transition">Open</button>
      </div>
    </li>
  `;
}

function renderLessonsList() {
  updateActiveFilterHighlights();
  const q = (el("lessonSearchInput")?.value || "").toLowerCase().trim();
  const themeFilter = el("lessonThemeFilter")?.value || "ALL";
  const lpFilter = el("lessonLpFilter")?.value || "ALL";
  const sortBy = el("lessonSortSelect")?.value || "date";
  const activeCourse = getActiveSavedCourse();
  const activeCourseCefr = getActiveCourseCefr();
  const effectiveCefr = state.courseMode !== "none" && activeCourseCefr ? activeCourseCefr : (el("lessonCefrFilter")?.value || "ALL");

  const list = el("lessonsList");
  const dense = Boolean(state.isStretched);

  if (state.courseMode === "none") {
    const filtered = state.lessons
      .filter((l) => {
        if (effectiveCefr !== "ALL" && String(l.CEFR_LEVEL || "").trim().toUpperCase() !== effectiveCefr) return false;
        if (themeFilter !== "ALL" && String(l.THEME || "").trim() !== themeFilter) return false;
        if (lpFilter !== "ALL" && String(l.learningPointName || "").trim() !== lpFilter) return false;
        if (q && getSearchScore(l, q) <= 0) return false;
        return true;
      })
      .sort((a, b) => compareLessons(a, b, sortBy, q));

    el("lessonCountPill").textContent = `${filtered.length} Lesson${filtered.length === 1 ? "" : "s"}`;

    // Slot 0: Single flat list of all matching lessons — ZERO "+ Add to Course" buttons!
    if (!filtered.length) {
      list.innerHTML = `<li class="p-8 text-center text-xs text-slate-400 rounded-2xl bg-white/5">No matching lessons found. Try clearing your filters or click <strong>✦ Create Lesson</strong>.</li>`;
      return;
    }

    list.innerHTML = filtered
      .map((l) =>
        renderLessonRowHtml(l, {
          inCourse: false,
          showAddButton: false,
          isPostedInCourse: false,
          dense
        })
      )
      .join("");
  } else {
    // Active Course ("existing" or "new"): 2-Zone Display
    // Top zone (In Course) is NEVER filtered by search/theme/LP — filters apply ONLY to the lower Available panel!
    const assignments = activeCourse?.classroomAssignments || {};
    const inCourseLessons = state.lessons
      .filter((l) => state.activeCourseLessonIds.includes(l.id))
      .sort((a, b) => compareLessons(a, b, sortBy, ""));
    const availableLessons = state.lessons
      .filter((l) => {
        if (state.activeCourseLessonIds.includes(l.id)) return false;
        if (effectiveCefr !== "ALL" && String(l.CEFR_LEVEL || "").trim().toUpperCase() !== effectiveCefr) return false;
        if (themeFilter !== "ALL" && String(l.THEME || "").trim() !== themeFilter) return false;
        if (lpFilter !== "ALL" && String(l.learningPointName || "").trim() !== lpFilter) return false;
        if (q && getSearchScore(l, q) <= 0) return false;
        return true;
      })
      .sort((a, b) => compareLessons(a, b, sortBy, q));

    const totalVisible = inCourseLessons.length + availableLessons.length;
    el("lessonCountPill").textContent = `${totalVisible} Lesson${totalVisible === 1 ? "" : "s"}`;

    const cefrLabel = activeCourseCefr ? `${activeCourseCefr} ` : "";
    const parts = [];

    // Top Zone: ✓ In Course (mirrors parent Course's amber or green tint when lessons are attached)
    const isParentSynced = Boolean(activeCourse?.classroomCourseId);
    const hasAttached = state.activeCourseLessonIds.length > 0;
    const inCourseBlockCls = hasAttached
      ? (isParentSynced ? "mc-course-state-green" : "mc-course-state-amber")
      : "bg-white/5 border border-dashed border-white/12";
    const inCourseHeaderTone = hasAttached
      ? (isParentSynced ? "text-emerald-200" : "text-amber-200")
      : "text-slate-300";

    const inCourseRowsHtml = inCourseLessons.length
      ? `<ul class="space-y-2 mt-2">${inCourseLessons
          .map((l) =>
            renderLessonRowHtml(l, {
              inCourse: true,
              showAddButton: false,
              isPostedInCourse: Boolean(assignments[l.id]?.courseWorkId),
              assignmentMeta: assignments[l.id] || null,
              dense
            })
          )
          .join("")}</ul>`
      : `<div class="mt-2 px-3 py-2 text-center text-xs text-slate-400">No matching lessons currently attached to this Course.</div>`;

    parts.push(`
      <li class="p-3 rounded-2xl transition-all duration-300 ${inCourseBlockCls}">
        <div class="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider ${inCourseHeaderTone}">
          <span>✓ In Course (${inCourseLessons.length})</span>
          ${activeCourseCefr ? `<span class="text-[10px] font-medium text-sky-200/85 normal-case">Scoped to CEFR ${esc(activeCourseCefr)}</span>` : ""}
        </div>
        ${inCourseRowsHtml}
      </li>
    `);

    // Bottom Zone: Available <CEFR> Lessons
    parts.push(`
      <li class="pt-3 pb-1 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-sky-300 border-t border-white/10 mt-2">
        <span>Available ${esc(cefrLabel)}Lessons (${availableLessons.length})</span>
      </li>
    `);
    if (availableLessons.length) {
      parts.push(
        ...availableLessons.map((l) =>
          renderLessonRowHtml(l, {
            inCourse: false,
            showAddButton: isCefrCompatibleWithActiveCourse(l.CEFR_LEVEL),
            isPostedInCourse: false,
            dense
          })
        )
      );
    } else {
      parts.push(
        `<li class="px-3.5 py-4 text-center text-xs text-slate-400 rounded-2xl bg-white/5">No additional ${esc(cefrLabel)}lessons available matching your filters.</li>`
      );
    }

    list.innerHTML = parts.join("");
  }

  list.querySelectorAll("[data-select-lesson]").forEach((b) => {
    b.onclick = () => openLessonDrawer(b.dataset.selectLesson);
  });

  list.querySelectorAll("[data-add-course]").forEach((b) => {
    b.onclick = () => attachLessonToActiveCourse(b.dataset.addCourse);
  });
}

// --- Lesson Detail Overlay (#lessonDrawer) ---
function refreshOpenDrawerIfNeeded() {
  if (state.activeLessonId && !el("lessonDrawer").classList.contains("hidden")) {
    openLessonDrawer(state.activeLessonId);
  }
}

function isLessonInSyncedActiveCourse(lessonId) {
  const activeCourse = getActiveSavedCourse();
  if (!activeCourse || !activeCourse.classroomCourseId) return false;
  const inSaved = Array.isArray(activeCourse.lessonIds) && activeCourse.lessonIds.includes(lessonId);
  const inActive = state.activeCourseLessonIds.includes(lessonId);
  return inSaved || inActive;
}

function updateDrawerClassroomVisibility(lessonId, { hasSubmissions = state.activeLessonHasSubmissions } = {}) {
  const box = el("drawerClassroomBox");
  const grid = el("drawerBodyGrid");
  if (!box || !grid) return;

  const showBox = isLessonInSyncedActiveCourse(lessonId) || Boolean(hasSubmissions);
  box.classList.toggle("hidden", !showBox);
  grid.classList.toggle("md:grid-cols-2", showBox);
  grid.classList.toggle("md:grid-cols-1", !showBox);
}

function renderDrawerClassroomGate(lessonId) {
  const syncBtn = el("drawerClassroomSyncBtn");
  const hintEl = el("drawerClassroomCourseHint");
  const infoEl = el("drawerClassroomInfo");
  const activeCourse = getActiveSavedCourse();
  const isAttached = state.courseMode === "existing" && Boolean(activeCourse) && state.activeCourseLessonIds.includes(lessonId);

  updateDrawerClassroomVisibility(lessonId);
  updateLessonDrawerTint(lessonId);

  if (!isAttached) {
    if (syncBtn) {
      syncBtn.disabled = true;
      syncBtn.textContent = "Post Assignment";
    }
    if (hintEl) {
      hintEl.textContent = "Select a saved Course on the left and attach this lesson to publish to Google Classroom.";
    }
    if (infoEl) {
      infoEl.textContent = "Google Classroom assignments are managed per Course (1 Course = 1 Google Class).";
    }
    return;
  }

  const existingAssign = activeCourse.classroomAssignments?.[lessonId];
  if (existingAssign?.courseWorkId) {
    if (syncBtn) {
      syncBtn.disabled = true;
      syncBtn.textContent = "✓ Published";
    }
    const targetInfo =
      existingAssign.assigneeMode === "INDIVIDUAL_STUDENTS" && existingAssign.targetCefrGroup
        ? ` privately to ${existingAssign.targetCefrGroup} group (${existingAssign.targetedStudentCount || 0} student${existingAssign.targetedStudentCount === 1 ? "" : "s"})`
        : "";
    if (hintEl) {
      hintEl.textContent = `Published to Google Classroom class for “${activeCourse.TITLE}”${targetInfo} (duplicate posts prevented).`;
    }
    if (infoEl) {
      const linkHtml = existingAssign.alternateLink
        ? ` &middot; <a href="${esc(existingAssign.alternateLink)}" target="_blank" rel="noopener" data-classroom-open-link="1" class="text-emerald-300 underline font-semibold">Open Assignment ↗</a>`
        : "";
      infoEl.innerHTML = `<span class="text-emerald-200 font-semibold">✓ Published to &ldquo;${esc(activeCourse.TITLE)}&rdquo;${esc(targetInfo)}</span>${linkHtml}`;
    }
  } else {
    const lessonObj = state.lessons.find((x) => x.id === lessonId);
    const lBand = String(lessonObj?.CEFR_LEVEL || "").trim().toUpperCase();
    const isMixed = !String(activeCourse.CEFR_LEVEL || "").trim();
    const summary = summarizeCourseCefrGroups(activeCourse);
    const targetCount = isMixed && CEFR_BANDS.includes(lBand) ? summary.groups[lBand].length : 0;
    if (syncBtn) {
      syncBtn.disabled = false;
      syncBtn.textContent = targetCount > 0 ? `Post to ${lBand} Group (${targetCount})` : "Post Assignment";
    }
    if (hintEl) {
      hintEl.textContent = targetCount > 0
        ? `Will post privately inside “${activeCourse.TITLE}” ONLY to the ${targetCount} placed ${lBand} student${targetCount === 1 ? "" : "s"}.`
        : activeCourse.classroomCourseId
          ? `Ready to publish into linked Google Classroom class “${activeCourse.TITLE}”.`
          : `Will auto-create Google Classroom class “${activeCourse.TITLE}” and post this lesson as an assignment.`;
    }
    if (infoEl) {
      infoEl.textContent = `Not posted to “${activeCourse.TITLE}” yet.`;
    }
  }
}

function formatLessonSourceLabel(lesson) {
  const mode = String(lesson?.sourceMode || "").trim().toLowerCase();
  const clipCount = Array.isArray(lesson?.videoClips) ? lesson.videoClips.length : 0;
  const map = {
    youtube: clipCount > 0 ? `YouTube (${clipCount} ${clipCount === 1 ? "Clip" : "Clips"})` : "YouTube",
    upload: "Uploaded File",
    paste: "Pasted Text",
    latest_news: "Latest on the Internet",
    webpage: "Web Page",
    url: "Web Page",
    google_doc: "Google Doc",
    google_slides: "Google Slides"
  };
  return `Source: ${map[mode] || "Studio"}`;
}

async function openLessonDrawer(lessonId) {
  const l = state.lessons.find((x) => x.id === lessonId);
  if (!l) return;
  state.activeLessonId = lessonId;
  state.activeLessonHasSubmissions = false;
  renderLessonsList();

  el("drawerCefr").textContent = l.CEFR_LEVEL || "B1";
  el("drawerSource").textContent = formatLessonSourceLabel(l);
  el("drawerTitle").textContent = l.TITLE || "Untitled Lesson";
  el("drawerMeta").textContent = `${l.THEME || "Theme"} · ${l.learningPointName || "Learning Point"}`;

  const baseSessionUrl = (l.sessionUrl || `/session/${l.id}`).split("?")[0];
  const sessionUrl = l.payloadVersion ? `${baseSessionUrl}?v=${l.payloadVersion}` : baseSessionUrl;
  el("drawerOpenSessionLink").href = sessionUrl;

  const attachBtn = el("drawerAttachCourseBtn");
  if (attachBtn) {
    if (state.courseMode === "none") {
      attachBtn.classList.add("hidden");
    } else {
      const alreadyIn = state.activeCourseLessonIds.includes(l.id);
      const compatible = isCefrCompatibleWithActiveCourse(l.CEFR_LEVEL);
      attachBtn.classList.toggle("hidden", !alreadyIn && !compatible);
      attachBtn.disabled = alreadyIn;
      attachBtn.textContent = alreadyIn ? "✓ In Active Course" : "+ Attach to Active Course";
    }
  }

  const words = Array.isArray(l.vocabularyWords) ? l.vocabularyWords : [];
  el("drawerVocabPills").innerHTML = words.length
    ? words.map((w) => `<span class="px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-200">${esc(w)}</span>`).join("")
    : `<span class="text-slate-500">None</span>`;

  const tabs = Array.isArray(l.enabledTabs) ? l.enabledTabs : [];
  el("drawerTabsCount").textContent = `${tabs.length} ${tabs.length === 1 ? "exercise" : "exercises"}`;

  const adv = l.advancedAi || {};
  el("drawerAdvAiStatus").textContent = adv.enabled
    ? `Advanced AI ON (Lite) · Spent $${Number(adv.spendUsd || 0).toFixed(4)} / $${Number(adv.maxBudgetUsd || 0.5).toFixed(2)} cap`
    : "Advanced AI OFF";

  renderDrawerClassroomGate(lessonId);

  const exportBox = el("drawerExportLinks");
  if (exportBox) exportBox.innerHTML = "";

  el("lessonDrawer").classList.remove("hidden");
  emitWorkspaceGuideContext();
  await loadLessonSubmissions(lessonId);
}

async function loadLessonSubmissions(lessonId) {
  const box = el("drawerSubmissionsList");
  const scopeBadge = el("drawerSubmissionsScopeBadge");
  const activeCourse = getActiveSavedCourse();
  const useCourseScope = isLessonInSyncedActiveCourse(lessonId);

  box.textContent = "Loading submissions…";
  try {
    let snap;
    if (useCourseScope) {
      if (scopeBadge) {
        scopeBadge.textContent = `Course: ${activeCourse.TITLE || "Active"}`;
        scopeBadge.className = "text-[10px] px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-200 truncate max-w-[160px]";
      }
      const courseSubQuery = query(
        collection(db, "COURSE", activeCourse.id, "submissions"),
        where("lessonId", "==", lessonId)
      );
      snap = await getDocs(courseSubQuery);
    } else {
      if (scopeBadge) {
        scopeBadge.textContent = "All / Standalone";
        scopeBadge.className = "text-[10px] px-2 py-0.5 rounded-full bg-white/8 border border-white/15 text-slate-300";
      }
      snap = await getDocs(collection(db, "LESSON", lessonId, "submissions"));
    }

    if (state.activeLessonId !== lessonId) return;

    if (!useCourseScope) {
      state.activeLessonHasSubmissions = !snap.empty;
    }
    updateDrawerClassroomVisibility(lessonId);

    if (snap.empty) {
      box.textContent = useCourseScope
        ? `No student submissions for this lesson in “${activeCourse.TITLE}” yet.`
        : "No student submissions yet.";
      return;
    }

    const docs = snap.docs;
    const pendingCount = useCourseScope && activeCourse?.classroomCourseId
      ? docs.filter((d) => !(d.data()?.classroomSynced)).length
      : 0;

    const pendingBanner = pendingCount > 0
      ? `
        <div class="mb-2 p-2.5 rounded-xl bg-amber-500/12 border border-amber-400/35 flex items-center justify-between gap-2 flex-wrap">
          <span class="text-[11px] text-amber-200 font-medium">${pendingCount} grade${pendingCount === 1 ? "" : "s"} waiting to push to Google Classroom</span>
          <button type="button" id="pushPendingClassroomGradesBtn" class="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-300/50 text-amber-100 text-[11px] font-semibold transition">
            Push Pending Grades to Classroom
          </button>
        </div>
      `
      : "";

    box.innerHTML = pendingBanner + docs
      .map((d) => {
        const s = d.data() || {};
        const hasOfficial = typeof s.officialFirstScore === "number";
        const displayScore = Math.round(Number(hasOfficial ? s.officialFirstScore : (s.combinedScore ?? s.overallScore ?? 0)));
        const replayCount = Number(s.practiceReplayCount || 0);
        return `
          <div class="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 space-y-1">
            <div class="flex items-center justify-between gap-2">
              <strong class="text-white truncate">${esc(s.studentName || s.studentEmail || d.id)}</strong>
              <span class="text-emerald-300 font-bold shrink-0">${displayScore}%${hasOfficial ? ` <span class="text-[10px] font-medium text-sky-300">(1st Official)</span>` : ""}</span>
            </div>
            ${s.acousticFeedback ? `<div class="text-slate-300">${esc(s.acousticFeedback)}</div>` : ""}
            <div class="flex items-center flex-wrap gap-2 text-[11px]">
              ${s.classroomSynced
                ? `<span class="text-emerald-400 font-medium">✓ Synced to Google Classroom</span>`
                : (useCourseScope && activeCourse?.classroomCourseId
                    ? `<span class="text-amber-300 font-medium">⏳ Pending Classroom push</span>`
                    : "")}
              ${replayCount > 0 ? `<span class="text-amber-300">↻ ${replayCount} Practice Replay${replayCount === 1 ? "" : "s"}${typeof s.latestScore === "number" ? ` (Latest: ${Math.round(s.latestScore)}%)` : ""}</span>` : ""}
            </div>
          </div>
        `;
      })
      .join("");

    const pushBtn = box.querySelector("#pushPendingClassroomGradesBtn");
    if (pushBtn && activeCourse?.id) {
      pushBtn.addEventListener("click", async () => {
        pushBtn.disabled = true;
        pushBtn.textContent = "Pushing…";
        try {
          const accessToken = await getClassroomAccessToken({ forceRefresh: true, requestOffline: true });
          const syncFn = httpsCallable(functions, "syncCourseClassroomRoster", { timeout: 60000 });
          const res = await syncFn({ firestoreCourseId: activeCourse.id, accessToken });
          const pushed = Number(res?.data?.pushedPendingGradesCount || 0);
          pushBtn.textContent = pushed > 0 ? `✓ Pushed ${pushed}` : "✓ Checked";
          await loadLessonSubmissions(lessonId);
        } catch (err) {
          pushBtn.disabled = false;
          pushBtn.textContent = "Push Pending Grades to Classroom";
          alert(`Could not push grades to Google Classroom: ${err?.message || err}`);
        }
      });
    }
  } catch (err) {
    console.warn("loadLessonSubmissions error:", err);
    if (state.activeLessonId !== lessonId) return;
    if (!useCourseScope) {
      state.activeLessonHasSubmissions = false;
    }
    updateDrawerClassroomVisibility(lessonId);
    box.textContent = "No submissions available.";
  }
}

// --- Google OAuth Token Helper (50-min In-Memory Cache for Classroom) ---
function requestGoogleToken(scope) {
  return new Promise((resolve, reject) => {
    if (!window.google?.accounts?.oauth2) {
      reject(new Error("Google Identity Services not loaded yet."));
      return;
    }
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope,
      callback: (resp) => {
        if (resp.error) reject(new Error(resp.error));
        else resolve(resp.access_token);
      },
      error_callback: (err) => {
        if (err?.type === "popup_failed_to_open") {
          reject(new Error("Google sign-in popup was blocked by your browser — please allow pop-ups for this site and click again."));
        } else if (err?.type === "popup_closed") {
          reject(new Error("Google sign-in popup was closed before completing."));
        } else {
          reject(new Error(err?.message || "Google authorization failed."));
        }
      }
    });
    client.requestAccessToken();
  });
}

function clearCachedClassroomToken() {
  state.cachedClassroomToken = null;
  state.cachedClassroomTokenAt = 0;
}

const exchangeClassroomCodeFn = httpsCallable(functions, "exchangeClassroomAuthCode", { timeout: 30000 });
function requestClassroomOfflineAuthCode(scope) {
  return new Promise((resolve) => {
    if (!window.google?.accounts?.oauth2?.initCodeClient) {
      resolve(null);
      return;
    }
    try {
      const codeClient = window.google.accounts.oauth2.initCodeClient({
        client_id: GOOGLE_CLIENT_ID,
        scope,
        ux_mode: "popup",
        select_account: false,
        callback: async (resp) => {
          if (!resp?.code) {
            resolve(null);
            return;
          }
          try {
            const res = await exchangeClassroomCodeFn({ code: resp.code });
            resolve(res?.data || null);
          } catch (_) {
            resolve(null);
          }
        },
        error_callback: () => resolve(null)
      });
      codeClient.requestCode();
    } catch (_) {
      resolve(null);
    }
  });
}

async function getClassroomAccessToken({ forceRefresh = false, requestOffline = false } = {}) {
  const now = Date.now();
  if (
    !forceRefresh &&
    state.cachedClassroomToken &&
    now - state.cachedClassroomTokenAt < CLASSROOM_TOKEN_TTL_MS
  ) {
    return state.cachedClassroomToken;
  }
  const token = await requestGoogleToken(CLASSROOM_SCOPES);
  state.cachedClassroomToken = token;
  state.cachedClassroomTokenAt = Date.now();
  if (requestOffline && !state.offlineClassroomGranted) {
    state.offlineClassroomGranted = true;
    requestClassroomOfflineAuthCode(CLASSROOM_SCOPES).catch(() => {});
  }
  return token;
}

// --- Serialized Auto-Save, Auto-Sync, Copy & Classroom Icon Sync ---
let courseAutoSaveTimer = null;
let courseSavedClearTimer = null;
let coursePersistChain = Promise.resolve();

function flashCourseSavedIndicator() {
  updateCourseCounterLabel("Saved");
  clearTimeout(courseSavedClearTimer);
  courseSavedClearTimer = setTimeout(() => updateCourseCounterLabel(), 1600);
}

function persistActiveCourseNow() {
  if (!state.user || state.courseMode === "none") return Promise.resolve(null);
  clearTimeout(courseAutoSaveTimer);
  courseAutoSaveTimer = null;

  coursePersistChain = coursePersistChain
    .catch(() => {})
    .then(async () => {
      if (!state.user || state.courseMode === "none") return null;
      const activeCourse = getActiveSavedCourse();
      const isLinked = Boolean(activeCourse?.classroomCourseId);
      const rawTitle = (el("courseTitleInput")?.value || "").trim();
      const desc = (el("courseDescInput")?.value || "").trim();
      const cefr = el("courseCefrSelect")?.value || "";
      const lessonIds = [...state.activeCourseLessonIds];

      if (state.courseMode === "new" || !activeCourse) {
        // Don't create empty phantom docs if nothing has been entered at all
        if (!rawTitle && !desc && !cefr && !lessonIds.length) return null;
        const safeTitle = rawTitle || (cefr ? `Untitled ${cefr} Course` : "Untitled Course");
        updateCourseCounterLabel("Saving…");

        const ref = await addDoc(collection(db, "COURSE"), {
          MODULETYPE: "COURSE",
          TITLE: safeTitle,
          DESCRIPTION: desc,
          CEFR_LEVEL: cefr,
          lessonIds,
          ownerUid: state.user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });

        const createdObj = {
          id: ref.id,
          MODULETYPE: "COURSE",
          TITLE: safeTitle,
          DESCRIPTION: desc,
          CEFR_LEVEL: cefr,
          lessonIds,
          ownerUid: state.user.uid,
          createdAt: { toMillis: () => Date.now() },
          classroomCourseId: null,
          classroomAssignments: {}
        };
        state.courses.unshift(createdObj);
        state.courseMode = "existing";
        state.activeCourseIndex = 0;
        state.isCopiedDraft = false;

        // Reveal Copy/Delete buttons without resetting focus or overwriting the user's typing
        el("courseEditorFooter")?.classList.remove("hidden");
        el("copyCourseBtn")?.classList.remove("hidden");
        el("deleteCourseBtn")?.classList.remove("hidden");
        el("prevCourseBtn").disabled = false;
        el("nextCourseBtn").disabled = state.courses.length <= 1;

        updateCoursePanelTint();
        updateCourseFieldLocks();
        updateStretchLayout();
        renderIntakeGroupsPanel();
        if (state.activeLessonId && !el("lessonDrawer").classList.contains("hidden")) {
          renderDrawerClassroomGate(state.activeLessonId);
        }
        flashCourseSavedIndicator();
        return createdObj;
      }

      // Existing saved Course update
      const effectiveTitle = isLinked ? (activeCourse.TITLE || "Untitled Course") : (rawTitle || activeCourse.TITLE || "Untitled Course");
      const updatePayload = isLinked
        ? {
            lessonIds,
            updatedAt: serverTimestamp()
          }
        : {
            TITLE: effectiveTitle,
            DESCRIPTION: desc,
            CEFR_LEVEL: cefr,
            lessonIds,
            updatedAt: serverTimestamp()
          };

      updateCourseCounterLabel("Saving…");
      await updateDoc(doc(db, "COURSE", activeCourse.id), updatePayload);

      if (!isLinked) {
        activeCourse.TITLE = effectiveTitle;
        activeCourse.DESCRIPTION = desc;
        activeCourse.CEFR_LEVEL = cefr;
      }
      activeCourse.lessonIds = [...lessonIds];

      updateCoursePanelTint();
      updateStretchLayout();
      renderIntakeGroupsPanel();
      flashCourseSavedIndicator();
      return activeCourse;
    })
    .catch((err) => {
      console.error("Course auto-save failed:", err);
      showToast(`Auto-save failed: ${err.message}`, true);
      updateCourseCounterLabel();
      return null;
    });

  return coursePersistChain;
}

function scheduleCourseAutoSave(delayMs = 550) {
  if (!state.user || state.courseMode === "none") return;
  clearTimeout(courseAutoSaveTimer);
  courseAutoSaveTimer = setTimeout(() => {
    persistActiveCourseNow();
  }, delayMs);
}

async function flushCourseAutoSave() {
  if (courseAutoSaveTimer) {
    clearTimeout(courseAutoSaveTimer);
    courseAutoSaveTimer = null;
    await persistActiveCourseNow();
  } else {
    await coursePersistChain.catch(() => {});
  }
}

async function attachLessonToActiveCourse(lid) {
  if (!lid || state.courseMode === "none") return;
  const lessonObj = state.lessons.find((x) => x.id === lid);
  if (lessonObj && !isCefrCompatibleWithActiveCourse(lessonObj.CEFR_LEVEL)) return;
  if (state.activeCourseLessonIds.includes(lid)) return;

  const activeBefore = getActiveSavedCourse();
  const isLinked = Boolean(activeBefore?.classroomCourseId);
  const alreadyPosted = Boolean(activeBefore?.classroomAssignments?.[lid]?.courseWorkId);

  // If already synced with Google Classroom, acquire OAuth token synchronously inside the click gesture!
  let autoPushToken = null;
  let oauthErrMsg = null;
  if (isLinked && !alreadyPosted) {
    try {
      autoPushToken = await getClassroomAccessToken();
    } catch (authErr) {
      oauthErrMsg = authErr.message;
    }
  }

  state.activeCourseLessonIds.push(lid);
  soundEngine.playCorrect(1);
  renderAttachedLessons();
  renderLessonsList();
  refreshOpenDrawerIfNeeded();

  const savedCourse = await persistActiveCourseNow();

  if (isLinked && !alreadyPosted && savedCourse) {
    if (autoPushToken) {
      showToast("Lesson saved — syncing to Google Classroom…");
      try {
        const publishFn = httpsCallable(functions, "publishLessonToClassroom", { timeout: 120000 });
        await publishFn({
          lessonId: lid,
          firestoreCourseId: savedCourse.id,
          hostingOrigin: window.location.origin,
          accessToken: autoPushToken
        });
        showToast("Lesson added & synced to Google Classroom!");
        await loadAllData({ selectCourseId: savedCourse.id });
      } catch (pubErr) {
        if (isAuthTokenError(pubErr)) clearCachedClassroomToken();
        showToast(`Lesson saved to Course, but Classroom sync failed: ${pubErr.message}`, true, 6500);
      }
    } else {
      showToast(`Lesson saved to Course (Classroom sync skipped: ${oauthErrMsg || "auth cancelled"}). Click the Classroom icon to sync.`, true, 6500);
    }
  }
}

el("copyCourseBtn").onclick = async () => {
  await flushCourseAutoSave();
  const src = getActiveSavedCourse();
  if (!src || !state.user) return;

  const copyBtn = el("copyCourseBtn");
  copyBtn.disabled = true;
  try {
    const ref = await addDoc(collection(db, "COURSE"), {
      MODULETYPE: "COURSE",
      TITLE: `${src.TITLE || "Untitled Course"} (Copy)`,
      DESCRIPTION: src.DESCRIPTION || "",
      CEFR_LEVEL: src.CEFR_LEVEL || "",
      lessonIds: Array.isArray(src.lessonIds) ? [...src.lessonIds] : [],
      ownerUid: state.user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    soundEngine.playCorrect(1);
    showToast("Course copied (unlinked from Google Classroom).");
    await loadAllData({ selectCourseId: ref.id });
  } catch (err) {
    showToast(`Copy failed: ${err.message}`, true);
  } finally {
    copyBtn.disabled = false;
  }
};

// --- Silent Automatic Google Classroom Reconciliation (Class & Assignment Deletions + Roster) ---
const lastClassroomReconcileAt = new Map();
const inFlightClassroomReconcile = new Set();
let pendingReturnFromClassroomCourseId = null;

async function reconcileActiveCourseClassroom({ force = false } = {}) {
  const activeCourse = getActiveSavedCourse();
  if (!state.user || !activeCourse?.id || !activeCourse.classroomCourseId) return;

  const cid = activeCourse.id;
  if (inFlightClassroomReconcile.has(cid)) return;
  const lastAt = lastClassroomReconcileAt.get(cid) || 0;
  // Reconcile at most once per 10 minutes per Course unless returning directly from Google Classroom
  if (!force && Date.now() - lastAt < 10 * 60 * 1000) return;

  inFlightClassroomReconcile.add(cid);
  lastClassroomReconcileAt.set(cid, Date.now());

  try {
    const syncFn = httpsCallable(functions, "syncCourseClassroomRoster", { timeout: 60000 });
    const res = await syncFn({
      firestoreCourseId: cid,
      accessToken: state.cachedClassroomToken || ""
    });
    const d = res.data || {};
    const current = state.courses.find((c) => c.id === cid);
    if (!current) return;

    if (d.status === "token_expired") {
      clearCachedClassroomToken();
      state.classroomTokenExpired = true;
      if (getActiveSavedCourse()?.id === cid) {
        updateCourseClassroomIcon();
      }
      showToast(
        "Google Classroom session expired — click the Classroom icon to reconnect & sync.",
        false,
        6500
      );
      return;
    }

    if (d.status === "course_deleted") {
      state.classroomTokenExpired = false;
      current.classroomCourseId = null;
      current.classroomCourseName = null;
      current.classroomAlternateLink = null;
      current.classroomAssignments = {};

      if (getActiveSavedCourse()?.id === cid) {
        renderCourseEditor();
        renderLessonsList();
        if (state.activeLessonId && !el("lessonDrawer").classList.contains("hidden")) {
          renderDrawerClassroomGate(state.activeLessonId);
        }
        emitWorkspaceGuideContext();
      }
      showToast("Google Classroom class was deleted — Course returned to unsynced (Amber).", false, 6500);
      return;
    }

    if (d.status === "synced") {
      state.classroomTokenExpired = false;
      if (Array.isArray(d.studentRoster)) current.studentRoster = d.studentRoster;
      if (d.remoteClassName) current.classroomCourseName = d.remoteClassName;

      const removedCount = Array.isArray(d.removedLessonIds) ? d.removedLessonIds.length : 0;
      if (removedCount > 0) {
        current.lessonIds = Array.isArray(d.lessonIds) ? [...d.lessonIds] : [];
        current.classroomAssignments = d.classroomAssignments || {};
        if (getActiveSavedCourse()?.id === cid) {
          state.activeCourseLessonIds = [...current.lessonIds];
          renderCourseEditor();
          renderLessonsList();
          if (state.activeLessonId && !el("lessonDrawer").classList.contains("hidden")) {
            renderDrawerClassroomGate(state.activeLessonId);
          }
          emitWorkspaceGuideContext();
        }
        showToast(
          `Synced with Google Classroom: removed ${removedCount} deleted assignment${removedCount === 1 ? "" : "s"} from this Course.`,
          false,
          6500
        );
      } else if (getActiveSavedCourse()?.id === cid) {
        updateCourseClassroomIcon();
        renderIntakeGroupsPanel();
      }
    }
  } catch (_) {
    // Silent background check — never interrupt workflow on transient network/token expiry
  } finally {
    inFlightClassroomReconcile.delete(cid);
  }
}

document.addEventListener("click", (e) => {
  if (e.target?.closest?.('[data-classroom-open-link="1"]')) {
    const active = getActiveSavedCourse();
    if (active?.classroomCourseId) pendingReturnFromClassroomCourseId = active.id;
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  // ONLY check on tab return if the teacher actually opened Google Classroom from this app
  if (!pendingReturnFromClassroomCourseId) return;
  const targetId = pendingReturnFromClassroomCourseId;
  pendingReturnFromClassroomCourseId = null;
  const active = getActiveSavedCourse();
  if (active?.classroomCourseId && active.id === targetId) {
    reconcileActiveCourseClassroom({ force: true });
  }
});

el("courseClassroomBtn").onclick = async () => {
  const activeBefore = getActiveSavedCourse();
  const isSyncedBefore = Boolean(activeBefore?.classroomCourseId);
  const unpostedBefore = isSyncedBefore
    ? getUnpostedLessonIds(activeBefore, state.activeCourseLessonIds)
    : [...state.activeCourseLessonIds];

  // Expired Classroom session on an already-synced Course → reconnect & refresh token/roster right here
  if (isSyncedBefore && state.classroomTokenExpired && unpostedBefore.length === 0) {
    const btn = el("courseClassroomBtn");
    btn.disabled = true;
    try {
      const accessToken = await getClassroomAccessToken({ forceRefresh: true });
      const syncFn = httpsCallable(functions, "syncCourseClassroomRoster", { timeout: 60000 });
      const res = await syncFn({
        firestoreCourseId: activeBefore.id,
        accessToken
      });
      const d = res.data || {};
      if (d.status === "synced") {
        state.classroomTokenExpired = false;
        lastClassroomReconcileAt.set(activeBefore.id, Date.now());
        if (Array.isArray(d.studentRoster)) activeBefore.studentRoster = d.studentRoster;
        if (d.remoteClassName) activeBefore.classroomCourseName = d.remoteClassName;
        if (Array.isArray(d.removedLessonIds) && d.removedLessonIds.length > 0) {
          activeBefore.lessonIds = Array.isArray(d.lessonIds) ? [...d.lessonIds] : [];
          activeBefore.classroomAssignments = d.classroomAssignments || {};
          state.activeCourseLessonIds = [...activeBefore.lessonIds];
          renderCourseEditor();
          renderLessonsList();
        } else {
          updateCourseClassroomIcon();
        }
        const count = getRosterCount(activeBefore);
        showToast(
          `Reconnected to Google Classroom · ${count} enrolled student${count === 1 ? "" : "s"} synced.`,
          false,
          5500
        );
      } else if (d.status === "course_deleted") {
        state.classroomTokenExpired = false;
        activeBefore.classroomCourseId = null;
        activeBefore.classroomCourseName = null;
        activeBefore.classroomAlternateLink = null;
        activeBefore.classroomAssignments = {};
        renderCourseEditor();
        renderLessonsList();
        showToast("Google Classroom class was deleted — Course returned to unsynced (Amber).", false, 6500);
      } else {
        showToast("Google Classroom reconnect did not complete — please try clicking again.", true, 5500);
      }
    } catch (err) {
      showToast(err?.message || "Could not reconnect Google Classroom.", true, 6500);
    } finally {
      btn.disabled = false;
    }
    return;
  }

  // Already synced & nothing pending → open Google Classroom immediately!
  if (isSyncedBefore && unpostedBefore.length === 0 && activeBefore?.classroomAlternateLink) {
    pendingReturnFromClassroomCourseId = activeBefore.id;
    window.open(activeBefore.classroomAlternateLink, "_blank", "noopener");
    return;
  }

  if (!state.activeCourseLessonIds.length) {
    showToast("Attach at least one lesson before syncing to Google Classroom.", true);
    return;
  }

  const btn = el("courseClassroomBtn");
  btn.disabled = true;
  try {
    // Acquire Google OAuth token synchronously inside click gesture so browser never blocks popup
    const accessToken = await getClassroomAccessToken();

    // Flush any pending auto-save / create brand-new Course before publishing
    await flushCourseAutoSave();
    const activeCourse = getActiveSavedCourse() || (await persistActiveCourseNow());
    if (!activeCourse) {
      showToast("Could not save Course before syncing to Google Classroom.", true);
      return;
    }

    const unposted = getUnpostedLessonIds(activeCourse, state.activeCourseLessonIds);
    if (!unposted.length) {
      if (activeCourse.classroomAlternateLink) {
        window.open(activeCourse.classroomAlternateLink, "_blank", "noopener");
      }
      return;
    }

    const publishFn = httpsCallable(functions, "publishLessonToClassroom", { timeout: 120000 });
    let publishedCount = 0;
    let failedCount = 0;
    let lastError = "";

    for (let i = 0; i < unposted.length; i++) {
      const lid = unposted[i];
      showToast(`Syncing lesson ${i + 1} of ${unposted.length} to Google Classroom…`);
      try {
        await publishFn({
          lessonId: lid,
          firestoreCourseId: activeCourse.id,
          hostingOrigin: window.location.origin,
          accessToken
        });
        publishedCount++;
      } catch (pubErr) {
        failedCount++;
        lastError = pubErr.message;
        if (isAuthTokenError(pubErr)) clearCachedClassroomToken();
      }
    }

    if (failedCount === 0) {
      showToast(
        `Synced to Google Classroom (${publishedCount} lesson${publishedCount === 1 ? "" : "s"})! Click the Classroom icon anytime to open your class.`,
        false,
        6500
      );
      soundEngine.playCorrect(1);
    } else {
      showToast(`Synced ${publishedCount} of ${unposted.length} (${failedCount} failed: ${lastError}).`, true, 7500);
    }

    await loadAllData({ selectCourseId: activeCourse.id });
  } catch (err) {
    if (isAuthTokenError(err)) clearCachedClassroomToken();
    showToast(`Google Classroom sync failed: ${err.message}`, true);
  } finally {
    btn.disabled = false;
  }
};

el("deleteCourseBtn").onclick = async () => {
  clearTimeout(courseAutoSaveTimer);
  courseAutoSaveTimer = null;
  const c = getActiveSavedCourse();
  if (!c) return;

  const delBtn = el("deleteCourseBtn");
  delBtn.disabled = true;
  try {
    if (c.classroomCourseId) {
      // Live Google Classroom Existence Guard BEFORE deleting a linked Course
      const accessToken = await getClassroomAccessToken();
      showToast("Checking Google Classroom class status before deletion…");
      const verifyFn = httpsCallable(functions, "verifyClassroomBeforeRemoval", { timeout: 60000 });
      const res = await verifyFn({
        firestoreCourseId: c.id,
        accessToken
      });

      if (!res.data?.canRemove) {
        showToast(
          res.data?.message || "Archive & delete the Google Classroom Class first before deleting this Course.",
          true,
          8000
        );
        return;
      }

      if (!confirm(`Google Classroom class is removed. Permanently delete Course “${c.TITLE}” from AI Learning? (Lessons inside will NOT be deleted.)`)) {
        if (res.data?.cleanedStale) {
          showToast("Google Classroom class was deleted — Course returned to unsynced (Amber).", false, 6000);
          await loadAllData({ selectCourseId: c.id });
        }
        return;
      }
    } else {
      if (!confirm(`Delete course “${c.TITLE}”? (Lessons inside will NOT be deleted.)`)) {
        return;
      }
    }

    await deleteDoc(doc(db, "COURSE", c.id));
    state.courseMode = "none";
    state.activeCourseIndex = -1;
    state.activeCourseLessonIds = [];
    showToast("Course deleted.");
    await loadAllData();
  } catch (err) {
    if (isAuthTokenError(err)) clearCachedClassroomToken();
    showToast(`Delete failed: ${err.message}`, true);
  } finally {
    delBtn.disabled = false;
  }
};

// --- Course Navigation (Slot 0 "none" <-> Courses 1..N / "+ New") ---
function onCourseSelectionChanged({ preserveDraftInputs = false } = {}) {
  renderCoursePanel({ preserveDraftInputs });
  syncCefrFilterWithActiveCourse();
  updateStretchLayout();
  renderLessonsList();
  refreshOpenDrawerIfNeeded();
}

el("prevCourseBtn").onclick = async () => {
  if (state.courseMode === "none") return;
  await flushCourseAutoSave();
  if (state.courseMode === "new" || state.activeCourseIndex <= 0) {
    state.courseMode = "none";
    state.activeCourseIndex = -1;
    state.isCopiedDraft = false;
  } else {
    state.activeCourseIndex--;
  }
  onCourseSelectionChanged();
};

el("nextCourseBtn").onclick = async () => {
  if (!state.courses.length) return;
  await flushCourseAutoSave();
  if (state.courseMode === "none" || state.courseMode === "new") {
    state.courseMode = "existing";
    state.activeCourseIndex = 0;
    state.isCopiedDraft = false;
  } else if (state.activeCourseIndex < state.courses.length - 1) {
    state.activeCourseIndex++;
  }
  onCourseSelectionChanged();
};

el("newCourseBtn").onclick = async () => {
  await flushCourseAutoSave();
  state.courseMode = "new";
  state.activeCourseIndex = -1;
  state.isCopiedDraft = false;
  state.activeCourseLessonIds = [];
  onCourseSelectionChanged({ preserveDraftInputs: false });
  el("courseTitleInput")?.focus();
};

el("emptyBrowseFirstCourseBtn").onclick = () => {
  if (!state.courses.length) return;
  state.courseMode = "existing";
  state.activeCourseIndex = 0;
  state.isCopiedDraft = false;
  onCourseSelectionChanged();
};

el("emptyCreateCourseBtn").onclick = () => {
  el("newCourseBtn").click();
};

// --- Stretch Toggle ---
el("toggleStretchBtn").onclick = () => {
  state.isStretched = !state.isStretched;
  updateStretchLayout();
  renderLessonsList();
  emitWorkspaceGuideContext();
};

// --- Filter, Search, Sort & Live Form Listeners ---
window.addEventListener("resize", () => {
  if (getActiveSavedCourse()?.classroomCourseId) syncCourseDescHeight();
});
el("lessonSearchInput").oninput = renderLessonsList;
el("lessonThemeFilter").onchange = renderLessonsList;
el("lessonLpFilter").onchange = renderLessonsList;
el("lessonSortSelect").onchange = renderLessonsList;
el("lessonCefrFilter").onchange = () => {
  if (!el("lessonCefrFilter").disabled) {
    state.manualCefrFilter = el("lessonCefrFilter").value || "ALL";
  }
  renderLessonsList();
};

el("courseTitleInput").oninput = () => {
  if (state.isStretched) {
    updateStretchLayout();
  }
  scheduleCourseAutoSave(550);
};
el("courseTitleInput").onblur = () => {
  if (courseAutoSaveTimer) persistActiveCourseNow();
};

el("courseDescInput").oninput = () => {
  scheduleCourseAutoSave(550);
};
el("courseDescInput").onblur = () => {
  if (courseAutoSaveTimer) persistActiveCourseNow();
};

el("courseCefrSelect").onchange = () => {
  syncCefrFilterWithActiveCourse();
  updateStretchLayout();
  renderLessonsList();
  refreshOpenDrawerIfNeeded();
  persistActiveCourseNow().then(() => renderIntakeGroupsPanel());
};

el("closeDrawerBtn").onclick = () => {
  el("lessonDrawer").classList.add("hidden");
  emitWorkspaceGuideContext();
};
el("createNewLessonTopBtn").onclick = () => builderModal.open({ user: state.user });
el("signOutBtn").onclick = async () => {
  await signOutCurrentUser();
  window.location.href = "AdminSystem.html";
};

// --- Year-Intake Level Check & Differentiate by CEFR Modal Handlers ---
el("assignIntakeLevelCheckBtn")?.addEventListener("click", async () => {
  await flushCourseAutoSave();
  const activeCourse = getActiveSavedCourse() || (await persistActiveCourseNow());
  if (!activeCourse) {
    showToast("Save your Course first before assigning an Intake Level Check.", true);
    return;
  }

  const btn = el("assignIntakeLevelCheckBtn");
  btn.disabled = true;
  try {
    let accessToken = "";
    let classroomSync = true;
    try {
      accessToken = await getClassroomAccessToken();
    } catch (_) {
      classroomSync = false;
    }

    showToast(
      classroomSync
        ? `Publishing Intake Level Check to Google Classroom (“${activeCourse.TITLE}”)…`
        : `Creating tracked Intake Level Check link for “${activeCourse.TITLE}”…`
    );
    const fn = httpsCallable(functions, "publishIntakeLevelCheckToClassroom", { timeout: 120000 });
    const res = await fn({
      firestoreCourseId: activeCourse.id,
      hostingOrigin: window.location.origin,
      classroomSync,
      accessToken
    });
    const d = res.data || {};
    if (d.sessionLink) {
      navigator.clipboard?.writeText(d.sessionLink).catch(() => {});
    }
    soundEngine.playCorrect(1);
    showToast(
      d.courseWorkId
        ? "Intake Level Check posted to Google Classroom & link copied! Students will auto-sort into CEFR groups as they finish."
        : "Tracked Intake Level Check link created & copied! Share it with your students to auto-sort them into CEFR groups.",
      false,
      7000
    );
    await loadAllData({ selectCourseId: activeCourse.id });
  } catch (err) {
    if (isAuthTokenError(err)) clearCachedClassroomToken();
    showToast(`Could not publish Intake Level Check: ${err.message}`, true, 6500);
    btn.disabled = false;
  }
});

el("copyIntakeLinkBtn")?.addEventListener("click", () => {
  const link = getActiveSavedCourse()?.intakePlacement?.sessionLink;
  if (!link) return;
  navigator.clipboard?.writeText(link).then(() => showToast(`Copied Intake Level Check link: ${link}`));
});

let diffModalSourceLesson = null;
const diffSelectedBands = new Set();
let diffIsGenerating = false;

function teardownCefrDiffEyeVideo() {
  const med = el("cefrDiffMedallion");
  if (!med) return;
  const vid = med.querySelector("video");
  if (vid) {
    try {
      vid.pause();
      vid.removeAttribute("src");
      vid.load();
    } catch (_) {}
  }
  med.innerHTML = `<img src="/assets/brand/eye-waiting-poster.webp" alt="" class="lbm-disc-eye" />`;
}

function mountCefrDiffEyeVideo() {
  const med = el("cefrDiffMedallion");
  if (!med) return;
  const reduceMotion = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  if (reduceMotion) {
    med.innerHTML = `<img src="/assets/brand/eye-waiting-poster.webp" alt="" class="lbm-disc-eye" />`;
    return;
  }
  med.innerHTML = `<video src="/assets/brand/eye-waiting-living.mp4" poster="/assets/brand/eye-waiting-poster.webp" autoplay loop muted playsinline class="lbm-disc-eye"></video>`;
}

function setCefrDiffTheaterMode(active) {
  diffIsGenerating = Boolean(active);
  el("cefrDiffSetupPane")?.classList.toggle("hidden", diffIsGenerating);
  el("cefrDiffTheater")?.classList.toggle("hidden", !diffIsGenerating);
  const closeBtn = el("cefrDiffCloseBtn");
  if (closeBtn) closeBtn.classList.toggle("hidden", diffIsGenerating);
  if (diffIsGenerating) mountCefrDiffEyeVideo();
  else teardownCefrDiffEyeVideo();
}

function renderCefrDiffTheaterProgress(targets, activeIndex) {
  const band = targets[activeIndex] || targets[targets.length - 1] || "";
  const titleEl = el("cefrDiffTheaterTitle");
  const subEl = el("cefrDiffTheaterSub");
  const fillEl = el("cefrDiffBarFill");
  const pillsEl = el("cefrDiffStagePills");

  if (titleEl) {
    titleEl.textContent = `Recalibrating ${band} (${activeIndex + 1} of ${targets.length})`;
  }
  if (subEl) {
    subEl.textContent = `Adapting reading gradient, vocabulary & exercises for ${band} — reusing studio backdrops & artwork…`;
  }
  if (fillEl) {
    const pct = Math.max(8, Math.min(96, Math.round(((activeIndex + 0.35) / Math.max(1, targets.length)) * 100)));
    fillEl.style.width = `${pct}%`;
  }
  if (pillsEl) {
    pillsEl.innerHTML = targets
      .map((b, idx) => {
        const cls = idx < activeIndex ? "done" : idx === activeIndex ? "active" : "";
        const icon = idx < activeIndex ? "✓" : idx === activeIndex ? "✦" : "○";
        return `<span class="lbm-stage-pill ${cls}"><span>${icon}</span><span>${esc(b)}</span></span>`;
      })
      .join("");
  }
}

document.addEventListener("visibilitychange", () => {
  if (!diffIsGenerating) return;
  const vid = el("cefrDiffMedallion")?.querySelector("video");
  if (!vid) return;
  if (document.hidden) vid.pause();
  else vid.play().catch(() => {});
});

function closeCefrDiffModal() {
  if (diffIsGenerating) return;
  teardownCefrDiffEyeVideo();
  el("cefrDiffTheater")?.classList.add("hidden");
  el("cefrDiffSetupPane")?.classList.remove("hidden");
  el("cefrDiffCloseBtn")?.classList.remove("hidden");
  el("cefrDiffModal")?.classList.add("hidden");
  diffModalSourceLesson = null;
  diffSelectedBands.clear();
}

function openCefrDiffModal(lesson) {
  if (!lesson || diffIsGenerating) return;
  diffModalSourceLesson = lesson;
  diffSelectedBands.clear();
  setCefrDiffTheaterMode(false);

  const srcBand = String(lesson.CEFR_LEVEL || "B1").trim().toUpperCase();
  const activeCourse = getActiveSavedCourse();
  const isMixedCourse = Boolean(activeCourse && !String(activeCourse.CEFR_LEVEL || "").trim());
  const summary = activeCourse ? summarizeCourseCefrGroups(activeCourse) : null;
  const activeGroupBands = summary ? CEFR_BANDS.filter((b) => summary.groups[b].length > 0) : [];

  // Auto-pre-select active Intake Course CEFR groups (excluding the source lesson's own CEFR band)
  for (const b of activeGroupBands) {
    if (b !== srcBand) diffSelectedBands.add(b);
  }

  el("cefrDiffSourceTitle").textContent = `${lesson.TITLE || "Untitled Lesson"} (${srcBand})`;
  const hintEl = el("cefrDiffCourseHint");
  if (hintEl) {
    hintEl.textContent = activeGroupBands.length
      ? `Pre-selected from active Intake Course groups: ${activeGroupBands.map((b) => `${b} (${summary.groups[b].length})`).join(", ")}.`
      : "Pick any target CEFR levels below to create calibrated sibling versions of this lesson.";
  }

  const attachRow = el("cefrDiffAttachRow");
  const attachChk = el("cefrDiffAttachChk");
  const attachLbl = el("cefrDiffAttachLabel");
  if (attachRow && attachChk && attachLbl) {
    attachRow.classList.toggle("hidden", !isMixedCourse);
    attachChk.checked = isMixedCourse;
    if (isMixedCourse) {
      attachLbl.textContent = `Auto-attach generated versions to “${activeCourse.TITLE || "Active Intake Course"}”`;
    }
  }

  const prog = el("cefrDiffProgress");
  if (prog) {
    prog.classList.add("hidden");
    prog.textContent = "";
  }

  const renderBandGrid = () => {
    const grid = el("cefrDiffBandGrid");
    if (!grid) return;
    grid.innerHTML = CEFR_BANDS.map((b) => {
      const isSrc = b === srcBand;
      const isSel = diffSelectedBands.has(b);
      const grpCount = summary ? summary.groups[b].length : 0;
      return `
        <button type="button" data-diff-band="${b}" ${isSrc ? "disabled" : ""}
          class="py-2 px-1 rounded-2xl border text-center transition ${
            isSrc
              ? "opacity-40 cursor-not-allowed bg-white/5 border-white/10 text-slate-400"
              : isSel
                ? "bg-teal-500/25 border-teal-300 text-white font-bold"
                : "bg-slate-900 border-white/15 text-slate-200 hover:border-sky-400/50"
          }">
          <div class="text-xs">${b}</div>
          <div class="text-[10px] ${isSrc ? "text-slate-500" : grpCount ? "text-teal-200" : "text-slate-400"}">${isSrc ? "Source" : grpCount ? `${grpCount} stu` : "—"}</div>
        </button>
      `;
    }).join("");
    grid.querySelectorAll("[data-diff-band]").forEach((btn) => {
      btn.onclick = () => {
        const b = btn.dataset.diffBand;
        if (b === srcBand) return;
        if (diffSelectedBands.has(b)) diffSelectedBands.delete(b);
        else diffSelectedBands.add(b);
        soundEngine.playTap();
        renderBandGrid();
      };
    });
    const runBtn = el("cefrDiffRunBtn");
    if (runBtn) {
      runBtn.disabled = diffSelectedBands.size === 0;
      runBtn.textContent =
        diffSelectedBands.size > 0
          ? `Generate ${diffSelectedBands.size} CEFR Version${diffSelectedBands.size === 1 ? "" : "s"}`
          : "Select at Least 1 Level";
    }
  };

  renderBandGrid();
  el("cefrDiffModal")?.classList.remove("hidden");
}

el("cefrDiffCloseBtn")?.addEventListener("click", closeCefrDiffModal);
el("cefrDiffCancelBtn")?.addEventListener("click", closeCefrDiffModal);
el("drawerDiffCefrBtn")?.addEventListener("click", () => {
  const l = state.lessons.find((x) => x.id === state.activeLessonId);
  if (!l) return;
  openCefrDiffModal(l);
});

el("cefrDiffRunBtn")?.addEventListener("click", async () => {
  if (!diffModalSourceLesson || !diffSelectedBands.size || diffIsGenerating) return;
  const targets = CEFR_BANDS.filter((b) => diffSelectedBands.has(b));
  const activeCourse = getActiveSavedCourse();
  const shouldAttach = Boolean(
    activeCourse && !String(activeCourse.CEFR_LEVEL || "").trim() && el("cefrDiffAttachChk")?.checked
  );

  const runBtn = el("cefrDiffRunBtn");
  const cancelBtn = el("cefrDiffCancelBtn");
  const prog = el("cefrDiffProgress");
  runBtn.disabled = true;
  if (cancelBtn) cancelBtn.disabled = true;
  if (prog) {
    prog.classList.add("hidden");
    prog.textContent = "";
  }

  soundEngine.playTap();
  setCefrDiffTheaterMode(true);
  renderCefrDiffTheaterProgress(targets, 0);

  const compileFn = httpsCallable(functions, "compileLessonPayload", { timeout: 540000 });
  let createdCount = 0;
  let totalCharged = 0;

  try {
    for (let i = 0; i < targets.length; i++) {
      const band = targets[i];
      renderCefrDiffTheaterProgress(targets, i);
      const res = await compileFn({
        mode: "clone_cefr",
        sourceLessonId: diffModalSourceLesson.id,
        cefrLevel: band,
        attachToCourseId: shouldAttach ? activeCourse.id : null
      });
      createdCount++;
      totalCharged += Number(res.data?.billing?.customerChargeUsd || 0);
    }

    const fillEl = el("cefrDiffBarFill");
    if (fillEl) fillEl.style.width = "100%";
    const pillsEl = el("cefrDiffStagePills");
    if (pillsEl) {
      pillsEl.innerHTML = targets
        .map((b) => `<span class="lbm-stage-pill done"><span>✓</span><span>${esc(b)}</span></span>`)
        .join("");
    }

    soundEngine.playCorrect(1);
    setCefrDiffTheaterMode(false);
    closeCefrDiffModal();

    // Return directly to the course's full lesson list by default so all leveled versions are immediately visible
    el("lessonDrawer")?.classList.add("hidden");
    state.activeLessonId = null;

    showToast(
      `Created ${createdCount} differentiated CEFR lesson${createdCount === 1 ? "" : "s"} (${targets.join(", ")}) · ${formatMoneyFromUsd(totalCharged)} charged.`,
      false,
      7000
    );
    await loadAllData({ selectCourseId: activeCourse?.id || null });
    el("mcTabLessons")?.click();
    const listWrap = el("lessonsList");
    if (listWrap) listWrap.scrollTop = 0;
  } catch (err) {
    setCefrDiffTheaterMode(false);
    if (prog) {
      prog.classList.remove("hidden");
      prog.textContent = `Stopped after ${createdCount} of ${targets.length}: ${err.message}`;
    }
    soundEngine.playGentleMiss();
    showToast(`CEFR differentiation error: ${err.message}`, true, 7000);
    if (createdCount > 0) {
      await loadAllData({ selectCourseId: activeCourse?.id || null });
    }
  } finally {
    setCefrDiffTheaterMode(false);
    runBtn.disabled = false;
    if (cancelBtn) cancelBtn.disabled = false;
  }
});

// --- Drawer Actions ---
el("drawerCloneBtn").onclick = () => {
  const l = state.lessons.find((x) => x.id === state.activeLessonId);
  if (!l) return;
  builderModal.open({ cloneSource: l, user: state.user });
};

el("drawerCopyUrlBtn").onclick = () => {
  const l = state.lessons.find((x) => x.id === state.activeLessonId);
  if (!l) return;
  const baseSessionUrl = (l.sessionUrl || `/session/${l.id}`).split("?")[0];
  const versionedPath = l.payloadVersion ? `${baseSessionUrl}?v=${l.payloadVersion}` : baseSessionUrl;
  const fullUrl = new URL(versionedPath, window.location.origin).toString();
  navigator.clipboard?.writeText(fullUrl).then(() => showToast(`Copied student link: ${fullUrl}`));
};

el("drawerAttachCourseBtn").onclick = () => {
  if (!state.activeLessonId || state.courseMode === "none") return;
  attachLessonToActiveCourse(state.activeLessonId);
};

el("drawerDeleteLessonBtn").onclick = async () => {
  const l = state.lessons.find((x) => x.id === state.activeLessonId);
  if (!l || !confirm(`Permanently delete lesson “${l.TITLE}”?`)) return;
  try {
    await deleteDoc(doc(db, "LESSON", l.id));
    el("lessonDrawer").classList.add("hidden");
    state.activeLessonId = null;
    showToast("Lesson deleted.");
    await loadAllData();
  } catch (err) {
    showToast(`Delete failed: ${err.message}`, true);
  }
};

// --- Exports & Classroom Triggers ---
function deliverExportUrl(url, label, { isFileDownload = true } = {}) {
  const box = el("drawerExportLinks");
  if (box) {
    const linkEl = document.createElement("a");
    linkEl.href = url;
    linkEl.target = "_blank";
    linkEl.rel = "noopener";
    if (isFileDownload) linkEl.setAttribute("download", "");
    linkEl.className = "flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/60 text-xs font-semibold text-emerald-100 shadow-lg shadow-emerald-950/40 transition";
    linkEl.innerHTML = `<span>${isFileDownload ? "⬇ Download" : "↗ Open"} ${esc(label)}</span><span class="px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 text-[11px]">Ready</span>`;
    box.prepend(linkEl);
    linkEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  soundEngine.playCorrect(1);
}

async function triggerExport(fnName, label, extraArgs = {}) {
  if (!state.activeLessonId) return;
  showToast(`Generating ${label}…`);
  try {
    const fn = httpsCallable(functions, fnName, { timeout: 180000 });
    const res = await fn({ lessonId: state.activeLessonId, ...extraArgs });
    if (res.data?.downloadUrl) {
      deliverExportUrl(res.data.downloadUrl, label, { isFileDownload: true });
      showToast(`${label} ready! Check your Downloads or click the green download button in the panel.`);
    } else if (res.data?.presentationUrl) {
      deliverExportUrl(res.data.presentationUrl, "Google Slides Deck", { isFileDownload: false });
      showToast("Google Slides deck created! Click the green link in the panel to open it.");
    }
  } catch (err) {
    showToast(`${label} failed: ${err.message}`, true);
  }
}

el("drawerExportPdfBtn").onclick = () => triggerExport("exportLessonPdf", "Magazine PDF Pack", { printerFriendly: false });
if (el("drawerExportEcoPdfBtn")) {
  el("drawerExportEcoPdfBtn").onclick = () => triggerExport("exportLessonPdf", "Eco Print PDF", { printerFriendly: true });
}
el("drawerExportPptxBtn").onclick = () => triggerExport("exportLessonPptx", "PowerPoint (.pptx)");

el("drawerExportSlidesBtn").onclick = async () => {
  if (!state.activeLessonId) return;
  try {
    const accessToken = await requestGoogleToken("https://www.googleapis.com/auth/presentations https://www.googleapis.com/auth/drive.file");
    showToast("Creating Google Slides presentation…");
    const fn = httpsCallable(functions, "exportLessonGoogleSlides", { timeout: 180000 });
    const res = await fn({ lessonId: state.activeLessonId, accessToken });
    if (res.data?.presentationUrl) {
      deliverExportUrl(res.data.presentationUrl, "Google Slides Presentation", { isFileDownload: false });
      showToast("Google Slides presentation created! Click the green link in the panel to open it.");
    }
  } catch (err) {
    showToast(`Google Slides export failed: ${err.message}`, true);
  }
};

el("drawerClassroomSyncBtn").onclick = async () => {
  const activeCourse = getActiveSavedCourse();
  if (!state.activeLessonId || !activeCourse || !state.activeCourseLessonIds.includes(state.activeLessonId)) {
    showToast("Select a saved Course on the left and attach this lesson to publish to Google Classroom.", true);
    return;
  }
  if (activeCourse.classroomAssignments?.[state.activeLessonId]?.courseWorkId) {
    showToast(`Already published to “${activeCourse.TITLE}”.`);
    return;
  }

  const syncBtn = el("drawerClassroomSyncBtn");
  syncBtn.disabled = true;
  try {
    // Synchronously acquire token inside click gesture (reusing <50min cached token if warm)
    const accessToken = await getClassroomAccessToken();

    // If user just attached this lesson in memory without clicking Save Course yet, persist lessonIds first
    const savedIds = Array.isArray(activeCourse.lessonIds) ? activeCourse.lessonIds : [];
    if (!savedIds.includes(state.activeLessonId)) {
      await updateDoc(doc(db, "COURSE", activeCourse.id), {
        lessonIds: [...state.activeCourseLessonIds],
        updatedAt: serverTimestamp()
      });
    }

    showToast(`Publishing assignment to Google Classroom (“${activeCourse.TITLE}”)…`);
    const fn = httpsCallable(functions, "publishLessonToClassroom", { timeout: 120000 });
    const res = await fn({
      lessonId: state.activeLessonId,
      firestoreCourseId: activeCourse.id,
      hostingOrigin: window.location.origin,
      accessToken
    });

    const clsName = res.data?.classroomCourseName ? ` in “${res.data.classroomCourseName}”` : "";
    showToast(`Lesson published to Google Classroom${clsName}! Click “Open Assignment ↗” below.`, false, 6500);
    soundEngine.playCorrect(1);
    await loadAllData({ selectCourseId: activeCourse.id });
  } catch (err) {
    if (isAuthTokenError(err)) clearCachedClassroomToken();
    showToast(`Classroom publish failed: ${err.message}`, true);
    renderDrawerClassroomGate(state.activeLessonId);
  }
};

// --- Auth Boot ---
observeAuthState(async (augmentedUser) => {
  if (!augmentedUser || augmentedUser.isAnonymous) {
    window.location.href = "AdminSystem.html";
    return;
  }
  state.user = augmentedUser;
  window.__currentStudioUser = augmentedUser;
  const userPill = el("studioUserIdPill");
  const userText = el("studioUserIdText");
  if (userPill && userText) {
    const label = augmentedUser.email || augmentedUser.displayName || augmentedUser.uid || "";
    if (label) {
      userText.textContent = label;
      const tipParts = [augmentedUser.displayName, augmentedUser.email, augmentedUser.uid ? `UID: ${augmentedUser.uid}` : ""].filter(Boolean);
      userPill.title = tipParts.join(" · ");
      userPill.classList.remove("hidden");
    }
  }
  studioBalanceUsd = Number(augmentedUser.profile?.currentBalance ?? 0);
  await ensureFxRatesLoaded();
  if (augmentedUser.profile?.displayCurrency) {
    setDisplayCurrencyLocal(augmentedUser.profile.displayCurrency);
  }
  renderStudioWallet();
  bindHelpMeButton(el("workspaceHelpMeBtn"));
  window.addEventListener("aiLearning:studioModalClosed", () => emitWorkspaceGuideContext());

  await loadAllData();
  emitWorkspaceGuideContext();
  resumeGuideIfOpen();

  // Auto-open newly created lesson if redirected with ?lessonId=<id>
  const params = new URLSearchParams(window.location.search);
  const initialLessonId = params.get("lessonId");
  if (initialLessonId && state.lessons.some((l) => l.id === initialLessonId)) {
    openLessonDrawer(initialLessonId);
  }

  // Auto-open Clone & Customize studio modal when coming from Free Global Library (?cloneLibrary=<slug>)
  const cloneLibId = params.get("cloneLibrary");
  if (cloneLibId && /^[a-z0-9_-]{3,80}$/i.test(cloneLibId)) {
    try {
      let libPayload = null;
      if (/^starter_(a0|a1|a2|b1|b2|c1|c2)$/i.test(cloneLibId)) {
        const sr = await fetch("/assets/cdn/starter_library.json");
        if (sr.ok) libPayload = (await sr.json())?.lessons?.[cloneLibId.toLowerCase()] || null;
      } else if (/^lib_[a-z0-9_]+_(a0|a1|a2|b1|b2|c1|c2)$/i.test(cloneLibId)) {
        const lr = await fetch(`/assets/cdn/library/${encodeURIComponent(cloneLibId.toLowerCase())}.json`);
        if (lr.ok) libPayload = await lr.json();
      }
      if (libPayload) {
        const cloneSource = {
          id: libPayload.lessonId || cloneLibId,
          TITLE: libPayload.TITLE || "Library Lesson",
          CEFR_LEVEL: libPayload.CEFR_LEVEL || "B1",
          THEME: libPayload.THEME || "General English",
          learningPointName: libPayload.learningPointName || "Core English",
          Main_Text: Array.isArray(libPayload.Main_Text) ? libPayload.Main_Text.join("\n\n") : String(libPayload.Main_Text || ""),
          vocabularyWords: (libPayload.vocabulary || []).map((v) => v.word).filter(Boolean),
          enabledTabs: libPayload.enabledTabs || [],
          sourceMode: "library",
          isPublicLibrary: true,
          compiled_json_payload: libPayload
        };
        builderModal.open({ cloneSource, user: state.user });
      }
    } catch (libErr) {
      console.warn("[ModuleContent] Could not load Free Library clone source:", libErr);
    }
  }

  // Handle return from Stripe Checkout / Card Setup
  const walletStatus = params.get("wallet");
  const returnedSessionId = params.get("session_id") || "";
  if (walletStatus) {
    params.delete("wallet");
    params.delete("session_id");
    const cleanUrl = `${window.location.pathname}${params.toString() ? "?" + params.toString() : ""}`;
    window.history.replaceState({}, "", cleanUrl);
    if (walletStatus === "success") {
      walletModal.open({
        initialTab: "topup",
        confirmSessionId: returnedSessionId,
        bannerMsg: "✓ Top-up successful! Your updated credit balance is now live in your wallet."
      });
    } else if (walletStatus === "card_saved") {
      walletModal.open({
        initialTab: "rules",
        bannerMsg: "Payment card saved securely with Stripe for Auto-Top-Up!"
      });
    } else if (walletStatus === "cancelled") {
      walletModal.open({
        initialTab: "topup",
        bannerMsg: "Stripe Checkout was cancelled — no charge was made.",
        bannerIsError: true
      });
    }
  }
});
