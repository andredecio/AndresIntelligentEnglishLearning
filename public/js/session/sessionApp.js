// public/js/session/sessionApp.js
// Master Layer 3 Dynamic Lesson Web App Orchestrator (/session/<lessonId>)
// Loads versioned student-safe JSON from Firebase Hosting CDN (/api/lesson-payload/<lessonId>)
// with 0 Firestore reads on cache hits!

import { auth, functions, signInWithGoogle, signOutCurrentUser } from "../../firebase-services.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-auth.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";
import { soundEngine } from "../soundEngine.js?v=perf16";
import { createTwilightBackdrop } from "./bgCanvas.js?v=perf2";
import { GroupRoomSync, randomRoomCode } from "./roomSync.js";
import { createCoreRenderers, esc } from "./tabsCore.js?v=vocab44";
import { createGameRenderers } from "./tabsGames.js?v=vocab43";
import { bindStudentHelpButton, setStudentGuideContext } from "./studentGuideBridge.js?v=stuguide20";
import { computeSequentialConformityPct, computeAutoGradedScore8020 } from "./gradingMath.js?v=grade2";
import { checkWordClearingSentence, checkAllThreeSentences } from "./sentenceChecker.js?v=wc6";
import { normalizeLangCode, guideLocaleForLang, localeForLang, detectAutoLang, populateLangSelect, loadLangPack } from "../langRegistry.js?v=lang12";
import { getRuntimeFlags, applyFlagDrivenVisibility, emitTelemetryEvent, initAiLearningOpsBridge } from "../telemetryBridge.js";

initAiLearningOpsBridge();

const STUDENT_LANG_KEY = "aiLearning_studentLang";
const STU_LOCALE_KEY = "aiLearning_stuGuideLocale";

function normalizeStudentLang(raw) {
  return normalizeLangCode(raw);
}

function localeForStudentLang(code) {
  return guideLocaleForLang(code);
}

// 3-step detection cascade: (1) explicit manual choice, (2) signed-in profile, (3) browser language + timezone fallback
function resolveInitialStudentLang(profileLang = null) {
  try {
    const manual = localStorage.getItem(STUDENT_LANG_KEY);
    if (manual) return normalizeLangCode(manual);
  } catch (_) {}
  if (profileLang) return normalizeLangCode(profileLang);
  return detectAutoLang();
}

// Localized Student Lesson Shell UI (English inline for 0ms boot; other 11 Top-12 languages lazy-load on demand)
const STUDENT_SHELL_UI = {
  en: {
    signIn: "Sign in (Google)",
    solo: "Solo",
    roomPrefix: "Room",
    projector: "🖥️ Projector",
    voiceSound: "Voice & Sound",
    sound: "Sound",
    help: "Help",
    journey: "Journey",
    pages: "pages",
    prev: "← Prev",
    next: "Next →",
    restart: "Restart ↺",
    submitting: "Saving Progress…",
    doItAgain: "Do it again",
    gradeLocked: () => `✓ 100% Complete`,
    progressPct: (pct) => `<span id="liveScorePct">${pct}%</span> Complete`,
    stages: {
      evocation: "1. Welcome",
      intake: "2. Discover",
      consolidation: "3. Practice & Games",
      expansion: "4. Speak & Create"
    },
    tabs: {
      first: "Welcome",
      a_form: "Form",
      b_meaning: "Meaning",
      transform: "Transform",
      c_prac_form: "Practice Form",
      d_prac_meaning: "Practice Meaning",
      e_reading: "Reading / Clips",
      f_listening: "Listening",
      g_comp: "Comprehension",
      h_quiz: "Quiz",
      i_gap_sent: "Gap Sentences",
      j_unscramble: "Unscramble",
      k_gap_text: "Gap-fill Text",
      l_true_false: "True / False",
      n_flashcards: "Vocabulary",
      o_img_match: "Lantern Lexicon",
      p_wordsearch: "Wordsearch",
      q_crossword: "Crossword",
      r_cipher: "Splash Cipher",
      m_wheel: "Question Wheel",
      ai_chat: "AI Chat",
      acoustic_quiz: "Voice Quiz"
    }
  }
};

async function ensureStudentShellPack(rawLang) {
  const code = normalizeLangCode(rawLang);
  if (STUDENT_SHELL_UI[code]) return STUDENT_SHELL_UI[code];
  const pack = await loadLangPack(code);
  if (pack?.student) {
    const st = pack.student;
    const lockedLbl = st.gradeLockedLabel || "✓ 100% Complete";
    const suffix = st.completeSuffix || "Complete";
    STUDENT_SHELL_UI[code] = {
      ...STUDENT_SHELL_UI.en,
      ...st,
      gradeLocked: () => lockedLbl,
      progressPct: (pct) =>
        code === "ar"
          ? `${suffix} <span id="liveScorePct">${pct}%</span>`
          : `<span id="liveScorePct">${pct}%</span> ${suffix}`,
      stages: { ...STUDENT_SHELL_UI.en.stages, ...(st.stages || {}) },
      tabs: { ...STUDENT_SHELL_UI.en.tabs, ...(st.tabs || {}) }
    };
  }
  return STUDENT_SHELL_UI[code] || STUDENT_SHELL_UI.en;
}

function getShellUi() {
  return STUDENT_SHELL_UI[state?.studentLang || "en"] || STUDENT_SHELL_UI.en;
}

const ALL_TAB_DEFS = [
  { id: "first", stage: "evocation", label: "Welcome", spec: "Lesson Introduction" },
  { id: "a_form", stage: "intake", label: "Form", spec: "Language Pattern Board" },
  { id: "b_meaning", stage: "intake", label: "Meaning", spec: "Living Timeline & Register" },
  { id: "transform", stage: "intake", label: "Transform", spec: "Kinetic Morph Workshop" },
  { id: "c_prac_form", stage: "consolidation", label: "Practice Form", spec: "Glass Snap Builder" },
  { id: "d_prac_meaning", stage: "consolidation", label: "Practice Meaning", spec: "Floating Card Sort" },
  { id: "e_reading", stage: "consolidation", label: "Reading / Clips", spec: "Story Reader & Video Spotlight" },
  { id: "f_listening", stage: "consolidation", label: "Listening", spec: "Aurora Waveform Studio" },
  { id: "g_comp", stage: "consolidation", label: "Comprehension", spec: "Clip-Linked Studio Deck" },
  { id: "k_gap_text", stage: "consolidation", label: "Gap-fill Text", spec: "Illuminated Passage" },
  { id: "l_true_false", stage: "consolidation", label: "True / False", spec: "Luminous Dual Orbs" },
  { id: "h_quiz", stage: "consolidation", label: "Quiz", spec: "MCQ & Inline Dropdowns" },
  { id: "i_gap_sent", stage: "consolidation", label: "Gap Sentences", spec: "Bridge Builder" },
  { id: "j_unscramble", stage: "consolidation", label: "Unscramble", spec: "Kinetic Word Tiles" },
  { id: "n_flashcards", stage: "consolidation", label: "Vocabulary", spec: "Interactive Words, Syllables & Phonemes" },
  { id: "o_img_match", stage: "consolidation", label: "Lantern Lexicon", spec: "Floating Lantern Canvas" },
  { id: "p_wordsearch", stage: "consolidation", label: "Wordsearch", spec: "Constellation Finder" },
  { id: "q_crossword", stage: "consolidation", label: "Crossword", spec: "Illuminated Grid" },
  { id: "r_cipher", stage: "consolidation", label: "Splash Cipher", spec: "Dunk Bucket Rescue" },
  { id: "m_wheel", stage: "expansion", label: "Question Wheel", spec: "Luminous Spin & Starter Chips" },
  { id: "ai_chat", stage: "expansion", label: "AI Chat", spec: "Vocab-Tracker Discussion" },
  { id: "acoustic_quiz", stage: "expansion", label: "Voice Quiz", spec: "Studio Mic Pronunciation" }
];

// Clean student-facing sections (SLS terminology reserved exclusively for Teacher Lesson Generation)
const STAGE_META = [
  { id: "evocation", title: "1. Welcome", sub: "Introduction", colorCls: "stage-title-evocation" },
  { id: "intake", title: "2. Discover", sub: "Form & Meaning", colorCls: "text-teal-300" },
  { id: "consolidation", title: "3. Practice & Games", sub: "Activities", colorCls: "text-orange-300" },
  { id: "expansion", title: "4. Speak & Create", sub: "Discussion & Voice", colorCls: "text-yellow-300" }
];

const DISCOVER_REQUIRED_TABS = new Set(["a_form", "b_meaning", "transform"]);

// Stage 3 Practice & Games (excluding optional Vocabulary n_flashcards) + opt-in Voice Quiz
const SCORABLE_TABS = new Set([
  "c_prac_form",
  "d_prac_meaning",
  "f_listening",
  "g_comp",
  "h_quiz",
  "i_gap_sent",
  "j_unscramble",
  "k_gap_text",
  "l_true_false",
  "o_img_match",
  "p_wordsearch",
  "q_crossword",
  "r_cipher",
  "acoustic_quiz"
]);

function applyCefrMarbleTheme(cefrLevel) {
  const layer = document.getElementById("cefrMarbleLayer");
  if (!layer) return;
  const lvl = String(cefrLevel || "B1").toUpperCase();
  if (lvl === "A0" || lvl === "A1" || lvl === "A2") {
    layer.style.backgroundImage = 'url("/assets/marble-abyssal-teal-mist.webp")';
    layer.style.opacity = "0.32";
  } else if (lvl === "C1" || lvl === "C2") {
    layer.style.backgroundImage = 'url("/assets/marble-black-gold-prestige.webp")';
    layer.style.opacity = "0.30";
  } else {
    layer.style.backgroundImage = 'url("/assets/marble-electric-cobalt-veins.webp")';
    layer.style.opacity = "0.28";
  }
}

const bgFx = createTwilightBackdrop(document.getElementById("bgCanvas"));

const state = {
  lessonId: null,
  payload: null,
  activeTabs: [],
  activeTabId: null,
  currentStage: null,
  maxUnlockedIdx: 0,
  visited: new Set(),
  discoverCompleted: new Set(),
  completedTabs: new Set(),
  tabRenderToken: 0,
  postCompleteTimer: null,
  cleanupFn: null,
  studentUser: null,
  roomCode: null,
  classroomToken: null,
  isRosterLesson: false,
  rosterPromptShown: false,
  attemptId: null,
  attemptToken: null,
  sequentialMoves: 0,
  outOfOrderMoves: 0,
  sequentialConformityPct: 100,
  officialScoreLocked: false,
  officialFirstScore: null,
  submittingGrade: false,
  scores: new Map(), // key: `${tabId}:${itemIdx}` -> 0..100 (first-attempt weighted!)
  itemAttempts: new Map(), // key: `${tabId}:${itemIdx}` -> { wrongCount, solved, hintUsed, revealed, score }
  tabExpectedTotals: new Map() // tabId -> expected item count
};

function getProgressStorageKey(lessonId = state.lessonId) {
  return lessonId ? `aiLearning_progress_${lessonId}` : null;
}

function saveProgressToSessionStorage() {
  const key = getProgressStorageKey();
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify({
      activeTabId: state.activeTabId,
      visited: [...state.visited],
      discoverCompleted: [...state.discoverCompleted],
      completedTabs: [...state.completedTabs],
      sequentialMoves: state.sequentialMoves,
      outOfOrderMoves: state.outOfOrderMoves,
      sequentialConformityPct: state.sequentialConformityPct,
      officialScoreLocked: state.officialScoreLocked,
      officialFirstScore: state.officialFirstScore,
      scores: [...state.scores.entries()],
      itemAttempts: [...state.itemAttempts.entries()],
      tabExpectedTotals: [...state.tabExpectedTotals.entries()]
    }));
  } catch (_) {}
}

function restoreProgressFromSessionStorage(lessonId) {
  const key = getProgressStorageKey(lessonId);
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return null;
    if (Array.isArray(saved.visited)) state.visited = new Set(saved.visited);
    if (Array.isArray(saved.discoverCompleted)) state.discoverCompleted = new Set(saved.discoverCompleted);
    if (Array.isArray(saved.completedTabs)) state.completedTabs = new Set(saved.completedTabs);
    for (const tid of state.discoverCompleted) state.completedTabs.add(tid);
    if (Number.isFinite(saved.sequentialMoves)) state.sequentialMoves = saved.sequentialMoves;
    if (Number.isFinite(saved.outOfOrderMoves)) state.outOfOrderMoves = saved.outOfOrderMoves;
    if (Number.isFinite(saved.sequentialConformityPct)) state.sequentialConformityPct = saved.sequentialConformityPct;
    if (typeof saved.officialScoreLocked === "boolean") state.officialScoreLocked = saved.officialScoreLocked;
    if (typeof saved.officialFirstScore === "number") state.officialFirstScore = saved.officialFirstScore;
    if (Array.isArray(saved.scores)) state.scores = new Map(saved.scores);
    if (Array.isArray(saved.itemAttempts)) state.itemAttempts = new Map(saved.itemAttempts);
    if (Array.isArray(saved.tabExpectedTotals)) state.tabExpectedTotals = new Map(saved.tabExpectedTotals);
    return typeof saved.activeTabId === "string" ? saved.activeTabId : null;
  } catch (_) {
    return null;
  }
}

const OFFLINE_GRADE_QUEUE_KEY = "aiLearning_offlineGradeQueue";

const roomSync = new GroupRoomSync((peers) => {
  const strip = document.getElementById("roomStandingsStrip");
  if (!state.roomCode) {
    strip.innerHTML = "";
    return;
  }
  strip.innerHTML = peers
    .slice(0, 4)
    .map((p, i) => `<span class="px-2 py-0.5 rounded-full bg-white/10 border border-emerald-400/35">#${i + 1} ${esc(p.name)} · ${p.score}</span>`)
    .join("");
});

function parseLessonId() {
  const params = new URLSearchParams(window.location.search);
  const ct = params.get("ct") ? params.get("ct").trim() : null;
  const roster = params.get("roster") === "1" || params.get("roster") === "true";
  const qId = params.get("lessonId");
  if (qId) return { lessonId: qId.trim(), v: params.get("v"), ct, roster };
  const parts = window.location.pathname.split("/").filter(Boolean);
  const sIdx = parts.indexOf("session");
  if (sIdx >= 0 && parts[sIdx + 1]) {
    return { lessonId: parts[sIdx + 1].trim(), v: params.get("v"), ct, roster };
  }
  return { lessonId: null, v: null, ct, roster };
}

function hasInlineClipChecks() {
  return Boolean(
    (state.payload?.youtubeVideoId || state.payload?.lessonVideoUrl) &&
    state.payload?.captionGrounded !== false &&
    Array.isArray(state.payload?.videoClips) &&
    state.payload.videoClips.length > 0
  );
}

function getTabSolvedCount(tabId) {
  let count = 0;
  for (const [key, entry] of state.itemAttempts.entries()) {
    if (String(key).split(":")[0] === tabId && entry?.solved) count++;
  }
  return count;
}

function isTabCompleted(tabId) {
  if (!tabId || tabId === "n_flashcards" || tabId === "first") return false;
  if (state.completedTabs.has(tabId)) return true;
  if (DISCOVER_REQUIRED_TABS.has(tabId)) return state.discoverCompleted.has(tabId);
  if (tabId === "f_listening" || tabId === "e_reading") return false;
  const expected = state.tabExpectedTotals.get(tabId) || 0;
  if (expected > 0 && getTabSolvedCount(tabId) >= expected) return true;
  return false;
}

function computeCompletionStats() {
  const inlineClipsActive = hasInlineClipChecks();
  const requiredEnabled = state.activeTabs.filter(
    (t) => SCORABLE_TABS.has(t.id) || DISCOVER_REQUIRED_TABS.has(t.id) || (inlineClipsActive && t.id === "e_reading")
  );
  const totalCount = requiredEnabled.length;
  if (totalCount === 0) {
    return { doneCount: 0, totalCount: 0, completedPct: 100 };
  }

  let doneCount = 0;
  let partialUnits = 0;
  for (const t of requiredEnabled) {
    if (isTabCompleted(t.id)) {
      doneCount++;
      partialUnits += 1;
    } else if (!DISCOVER_REQUIRED_TABS.has(t.id) && t.id !== "f_listening") {
      const expected = state.tabExpectedTotals.get(t.id) || 0;
      const solved = getTabSolvedCount(t.id);
      if (solved > 0 && expected > 1) {
        partialUnits += Math.min(0.95, solved / expected);
      }
    }
  }
  const completedPct = doneCount >= totalCount
    ? 100
    : Math.min(99, Math.round((partialUnits / totalCount) * 100));
  return { doneCount, totalCount, completedPct };
}

function markActivityCompleted(tabId, { celebrate = false, replayAfterBoom = false, onReplay = null } = {}) {
  if (!tabId) return;
  const newlyCompleted = !state.completedTabs.has(tabId);
  state.completedTabs.add(tabId);
  if (DISCOVER_REQUIRED_TABS.has(tabId)) {
    state.discoverCompleted.add(tabId);
  }
  saveProgressToSessionStorage();
  updateSubmitButtonUi();
  if (state.activeTabs?.length) renderNavigation();
  if (newlyCompleted) {
    sendCheckpoint();
    const { completedPct } = computeCompletionStats();
    if (
      completedPct >= 100 &&
      !state.officialScoreLocked &&
      !state.submittingGrade &&
      state.studentUser &&
      (state.classroomToken || state.isRosterLesson)
    ) {
      submitScoreToClassroom({ autoSubmitted: true });
    }
  }
  if (replayAfterBoom) {
    finishExerciseWithReplay(onReplay);
  } else if (celebrate) {
    celebrateActivityComplete();
  }
}

function markDiscoverCompleted(tabId) {
  if (!DISCOVER_REQUIRED_TABS.has(tabId)) return;
  markActivityCompleted(tabId, { celebrate: true });
}

function finishExerciseWithReplay(onReplay = null) {
  const token = state.tabRenderToken;
  const replayTabId = state.activeTabId;
  if (replayTabId) {
    markActivityCompleted(replayTabId, { celebrate: false, replayAfterBoom: false });
  }
  if (state.postCompleteTimer) {
    clearTimeout(state.postCompleteTimer);
    state.postCompleteTimer = null;
  }
  if (state.boomDelayTimer) {
    clearTimeout(state.boomDelayTimer);
    state.boomDelayTimer = null;
  }
  // Let the student clearly see the completed final answer for ~1.35s BEFORE firing the Colour Boom!
  state.boomDelayTimer = setTimeout(() => {
    state.boomDelayTimer = null;
    if (state.tabRenderToken !== token) return;
    celebrateActivityComplete();
  }, 1350);
  state.postCompleteTimer = setTimeout(() => {
    state.postCompleteTimer = null;
    if (state.tabRenderToken !== token) return;
    const stageEl = document.getElementById("tabStage");
    if (!stageEl) return;
    if (state.cleanupFn) { try { state.cleanupFn(); } catch (_) {} state.cleanupFn = null; }
    const ui = getShellUi();
    const label = ui.doItAgain || "Do it again";
    stageEl.innerHTML = `
      <div class="glide-in w-full min-h-[52vh] flex items-center justify-center p-8">
        <button id="exerciseReplayBtn" type="button" class="luminous-btn px-8 py-3.5 rounded-full text-sm sm:text-base font-semibold tracking-wide shadow-2xl cursor-pointer">
          ↺ ${esc(label)}
        </button>
      </div>
    `;
    const btn = document.getElementById("exerciseReplayBtn");
    if (btn) {
      btn.onclick = () => {
        soundEngine.ensureContext();
        soundEngine.playTap();
        if (typeof onReplay === "function") {
          onReplay();
        } else if (replayTabId && allRenderers[replayTabId]) {
          allRenderers[replayTabId]();
        }
      };
    }
  }, 3850);
}

function computeLiveScorePct() {
  return computeAutoGradedScore8020({
    scoresMap: state.scores,
    sequentialConformityPct: state.sequentialConformityPct
  }).autoGradedScorePct;
}

function computeSkillBreakdown() {
  const buckets = {
    grammar: { tabs: new Set(["c_prac_form", "d_prac_meaning", "j_unscramble", "h_quiz"]), vals: [] },
    reading: { tabs: new Set(["e_reading", "g_comp", "k_gap_text", "l_true_false"]), vals: [] },
    vocabulary: { tabs: new Set(["i_gap_sent", "o_img_match", "p_wordsearch", "q_crossword", "r_cipher"]), vals: [] },
    speaking: { tabs: new Set(["acoustic_quiz", "ai_chat"]), vals: [] }
  };
  let firstTryHits = 0, totalAttempted = 0;
  for (const [key, entry] of state.itemAttempts.entries()) {
    const tabId = key.split(":")[0];
    totalAttempted++;
    if (entry.solved && entry.wrongCount === 0 && !entry.hintUsed && !entry.revealed) firstTryHits++;
    for (const b of Object.values(buckets)) {
      if (b.tabs.has(tabId)) b.vals.push(entry.score);
    }
  }
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  return {
    grammarPct: avg(buckets.grammar.vals),
    readingPct: avg(buckets.reading.vals),
    vocabularyPct: avg(buckets.vocabulary.vals),
    speakingPct: avg(buckets.speaking.vals),
    firstTryAccuracyPct: totalAttempted ? Math.round((firstTryHits / totalAttempted) * 100) : 0,
    itemsAttempted: totalAttempted
  };
}

/**
 * Anti-click-spam strict attempt-decay grading engine:
 * - Binary True/False (2 choices): 1st try right = 100%, wrong = 0% (no free 50% for clicking the only other button!)
 * - 3+ choice & game items: 1st try right = 100%, 1 wrong then right = 40%, 2+ wrong = 0%
 * - Hint / Reveal Letter used: capped at 50%
 * - Show Answer used: 0%
 */
function recordScore(tabId, itemIdx, isCorrect, totalItems, explicitPct = null, meta = {}) {
  const expectedTotal = Number(totalItems);
  if (Number.isFinite(expectedTotal) && expectedTotal > 0) {
    state.tabExpectedTotals.set(tabId, expectedTotal);
  }
  const key = `${tabId}:${itemIdx}`;
  const entry = state.itemAttempts.get(key) || { wrongCount: 0, solved: false, hintUsed: false, revealed: false, score: 0 };

  if (meta?.hintUsed) {
    entry.hintUsed = true;
    if (entry.solved) entry.score = Math.min(entry.score, 50);
  } else if (meta?.revealed) {
    entry.revealed = true;
    entry.solved = true;
    entry.score = 0;
  } else if (explicitPct !== null && Number.isFinite(Number(explicitPct))) {
    entry.solved = true;
    entry.score = Math.max(0, Math.min(100, Math.round(Number(explicitPct))));
  } else if (!isCorrect) {
    if (!entry.solved) {
      entry.wrongCount += 1;
      entry.score = 0;
    }
  } else if (!entry.solved) {
    entry.solved = true;
    const isBinary = tabId === "l_true_false";
    const base = isBinary
      ? (entry.wrongCount === 0 ? 100 : 0)
      : (entry.wrongCount === 0 ? 100 : entry.wrongCount === 1 ? 40 : 0);
    entry.score = entry.revealed ? 0 : entry.hintUsed ? Math.min(base, 50) : base;
  }

  state.itemAttempts.set(key, entry);
  state.scores.set(key, entry.score);
  if (tabId !== "e_reading" && Number.isFinite(expectedTotal) && expectedTotal > 0 && getTabSolvedCount(tabId) >= expectedTotal) {
    state.completedTabs.add(tabId);
  }
  saveProgressToSessionStorage();
  updateSubmitButtonUi();
  if (state.completedTabs.has(tabId) && state.activeTabs?.length) renderNavigation();

  const { doneCount, totalCount } = computeCompletionStats();
  if (
    state.classroomToken &&
    state.studentUser &&
    !state.officialScoreLocked &&
    !state.submittingGrade &&
    totalCount > 0 &&
    doneCount >= totalCount
  ) {
    submitScoreToClassroom({ autoSubmitted: true });
  }
}

// --- Global Word, Syllable, Origin & Recursive Word-Clearing Inspector (Depth <= 4) ---
const wordPopover = document.getElementById("wordPopover");
const MAX_WORD_CLEARING_DEPTH = 4;
const lookupWordClearingFn = httpsCallable(functions, "lookupWordClearing", { timeout: 45000 });
const evalWordSentenceFn = httpsCallable(functions, "evaluateWordClearingSentence", { timeout: 45000 });
const wordClearingCache = new Map();
let popTrail = []; // [{ word, data, contextSentence }]
let popVocab = null;
let popActiveSylIdx = -1;
let popSylSeqTimer = null;

function normalizeClearWord(raw) {
  return String(raw || "").toLowerCase().trim().replace(/^[^a-z]+|[^a-z-]+$/g, "").slice(0, 48);
}

function clearSylSeq() {
  if (popSylSeqTimer) {
    clearTimeout(popSylSeqTimer);
    popSylSeqTimer = null;
  }
  popActiveSylIdx = -1;
}

function ipaToSpeakableEnglish(rawIpa) {
  let s = String(rawIpa || "")
    .replace(/[/[\]ˈˌ.()_'"\\]/g, "")
    .replace(/ɹ/g, "r")
    .replace(/ɡ/g, "g")
    .replace(/:/g, "ː")
    .trim();
  if (!s) return "";

  // Step 1: Convert IPA consonants + non-diphthong vowels FIRST (before inserting ASCII magic-e "i"/"a"/"o")
  const preMap = [
    ["aɪə", "ire"], ["aʊə", "our"], ["eɪə", "ayer"],
    ["stjuː", "stew"], ["juː", "you"],
    ["tʃ", "ch"], ["dʒ", "j"],
    ["ʃ", "sh"], ["ʒ", "zh"], ["θ", "th"], ["ð", "th"], ["ŋ", "ng"],
    ["ɪə", "eer"], ["eə", "air"], ["ʊə", "oor"],
    ["ɔɪ", "oy"], ["aʊ", "ow"],
    ["iː", "ee"], ["ɑː", "ah"], ["ɔː", "aw"], ["uː", "oo"], ["ɜː", "er"],
    ["ɒ", "o"], ["ɑ", "o"], ["ɔ", "aw"], ["æ", "a"], ["ʌ", "u"], ["ɐ", "u"],
    ["ʊ", "oo"], ["ɛ", "e"], ["ɜ", "er"], ["ɝ", "er"], ["ɚ", "er"],
    ["ɘ", "uh"], ["u", "oo"], ["j", "y"]
  ];

  // Protect diphthongs aɪ / eɪ / əʊ / oʊ with placeholders so single-char IPA vowels ("ɪ", "i", "ə") never corrupt them
  s = s
    .replace(/aɪ/g, "\uE001")
    .replace(/eɪ/g, "\uE002")
    .replace(/əʊ|oʊ/g, "\uE003");

  let out = "";
  let i = 0;
  while (i < s.length) {
    let hit = false;
    for (const [ipaTok, eng] of preMap) {
      if (s.startsWith(ipaTok, i)) {
        out += eng;
        i += ipaTok.length;
        hit = true;
        break;
      }
    }
    if (!hit) {
      const ch = s[i];
      if (ch === "ɪ") out += "i";
      else if (ch === "i") out += "ee";
      else if (ch === "ə") out += "uh";
      else out += ch;
      i += 1;
    }
  }

  // Step 2: Expand protected diphthongs using context-aware English spelling (e.g. b\uE001nz -> bines, tr\uE003l -> trole, fl\uE001 -> fly)
  out = out
    .replace(/\uE001([bcdfghjklmnpqrstvwxz]+?)(s|z)?$/g, (_, c, pl) => `i${c}e${pl || ""}`)
    .replace(/\uE002([bcdfghjklmnpqrstvwxz]+?)(s|z)?$/g, (_, c, pl) => `a${c}e${pl || ""}`)
    .replace(/\uE003([bcdfghjklmnpqrstvwxz]+?)(s|z)?$/g, (_, c, pl) => `o${c}e${pl || ""}`)
    .replace(/\uE001$/g, "y")
    .replace(/\uE001/g, "igh")
    .replace(/\uE002/g, "ay")
    .replace(/\uE003/g, "oh");

  out = out.replace(/[^a-zA-Z\s'-]/g, "").trim();
  if (/^[bcdfghjklmnpqrstvwxz]+i$/.test(out)) out += "h";
  return out || rawIpa;
}

function renderPopSyllables(v) {
  clearSylSeq();
  const sec = document.getElementById("popSyllablesSection");
  const row = document.getElementById("popSyllablesRow");
  const tray = document.getElementById("popPhonemesTray");
  const pRow = document.getElementById("popPhonemesRow");
  const pDetail = document.getElementById("popPhonemeDetail");
  const pHead = document.getElementById("popPhonemesHeading");
  const playAllBtn = document.getElementById("popPlayAllSylBtn");
  const replaySylBtn = document.getElementById("popReplaySylBtn");

  popActiveSylIdx = -1;
  if (tray) tray.classList.add("hidden");
  if (pDetail) pDetail.classList.add("hidden");

  const tree = Array.isArray(v?.syllableTree) ? v.syllableTree : [];
  if (!sec || !row) return;
  if (!tree.length) {
    sec.classList.add("hidden");
    row.innerHTML = "";
    return;
  }

  sec.classList.remove("hidden");

  // Always prefer the true British RP IPA SSML WaveNet MP3 (`en-GB-Wavenet-A`) cached per syllable
  // so every syllable and phoneme shares one studio-grade British voice with exact IPA accuracy;
  // fall back to phonetic respelling only if an MP3 is temporarily unavailable offline.
  const playSyllableConsistently = (syl) => {
    const speakText = syl.spokenText || ipaToSpeakableEnglish(syl.ipa || syl.syllable || "");
    soundEngine.playAudioOrSpeak(syl.audioUrl || null, speakText);
  };

  const renderPhonemesForSyllable = (syl) => {
    const phonemes = Array.isArray(syl?.phonemes) ? syl.phonemes : [];
    if (!tray || !pRow || !phonemes.length) {
      if (tray) tray.classList.add("hidden");
      return;
    }
    tray.classList.remove("hidden");
    if (pDetail) {
      pDetail.classList.add("hidden");
      pDetail.innerHTML = "";
    }
    if (pHead) {
      pHead.innerHTML = `<span class="uppercase">Phonemes in</span> <span class="ipa-font normal-case text-sm text-amber-100 font-bold tracking-normal">&ldquo;${esc(syl.ipa || syl.spokenText || "")}&rdquo;</span> <span class="uppercase">&middot; Tap Each Sound</span>`;
    }
    pRow.innerHTML = phonemes.map((ph, pi) => {
      const sym = String(ph.symbol || ph.ipa || ph.id || ph.grapheme || "?").replace(/^\/+|\/+$/g, "");
      return `<button type="button" data-ph-idx="${pi}" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-bold border border-amber-300/45 bg-amber-500/18 hover:bg-amber-500/35 text-amber-100 transition cursor-pointer"><span class="text-xs opacity-80">🔊</span><span>${esc(sym)}</span></button>`;
    }).join("");
    pRow.querySelectorAll("[data-ph-idx]").forEach((pb) => {
      pb.onclick = () => {
        const ph = phonemes[Number(pb.dataset.phIdx)];
        if (!ph) return;
        soundEngine.ensureContext();
        pRow.querySelectorAll("[data-ph-idx]").forEach((b) => {
          b.classList.remove("ring-2", "ring-amber-300", "bg-amber-500/45", "text-white");
        });
        pb.classList.add("ring-2", "ring-amber-300", "bg-amber-500/45", "text-white");
        if (ph.audioUrl) {
          soundEngine.playAudioOrSpeak(ph.audioUrl, ph.symbol || ph.id || "");
        } else {
          soundEngine.playAudioOrSpeak(null, ph.spokenText || ph.exampleWord || ph.symbol || "");
        }
        if (pDetail) {
          const cleanTitle = String(ph.title || ph.symbol || "").replace(/^[a-zæɑɒɔəɛɜɪʊʌθðʃʒŋɡːʳ]+\s*-\s*/i, "");
          const desc = ph.description || ph.tip || "";
          const catBadge = ph.category ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-amber-400/20 border border-amber-300/40 text-amber-100">${esc(ph.category)}</span>` : "";
          pDetail.classList.remove("hidden");
          const cleanSym = String(ph.symbol || ph.id || "").replace(/^\/+|\/+$/g, "");
          pDetail.innerHTML = `
            <div class="flex items-center gap-2 flex-wrap">
              <strong class="ipa-font text-amber-200">${esc(cleanSym)}</strong>
              ${catBadge}
              <span class="text-white font-semibold">${esc(cleanTitle)}</span>
            </div>
            ${desc ? `<p class="mt-1 text-xs text-slate-300 leading-relaxed">${esc(desc)}</p>` : ""}
          `;
        }
      };
    });
    if (replaySylBtn) {
      replaySylBtn.onclick = () => {
        soundEngine.ensureContext();
        playSyllableConsistently(syl);
      };
    }
  };

  const renderChips = () => {
    row.innerHTML = tree.map((syl, idx) => {
      const label = syl.spokenText || syl.ipa || syl.syllable || `S${idx + 1}`;
      const active = idx === popActiveSylIdx;
      return `<button type="button" data-syl-idx="${idx}" class="px-3.5 py-1.5 rounded-full border text-sm font-semibold transition ${active ? "bg-teal-400/30 border-teal-300 text-white shadow" : "bg-white/10 border-white/20 text-teal-100 hover:bg-white/15"}">${esc(label)}</button>`;
    }).join("");

    row.querySelectorAll("[data-syl-idx]").forEach((btn) => {
      btn.onclick = () => {
        clearSylSeq();
        const sIdx = Number(btn.dataset.sylIdx);
        const syl = tree[sIdx];
        if (!syl) return;
        popActiveSylIdx = sIdx;
        renderChips();
        soundEngine.ensureContext();
        playSyllableConsistently(syl);
        renderPhonemesForSyllable(syl);
      };
    });
  };

  // Auto-select first syllable on open so the Phonemes section is immediately visible without an extra hidden click!
  popActiveSylIdx = 0;
  renderChips();
  renderPhonemesForSyllable(tree[0]);

  if (playAllBtn) {
    playAllBtn.onclick = () => {
      clearSylSeq();
      soundEngine.ensureContext();
      let idx = 0;
      const step = () => {
        if (idx >= tree.length) {
          return;
        }
        popActiveSylIdx = idx;
        renderChips();
        const syl = tree[idx];
        renderPhonemesForSyllable(syl);
        playSyllableConsistently(syl);
        idx++;
        popSylSeqTimer = setTimeout(step, 700);
      };
      step();
    };
  }
}

function linkifyClearableTokens(text, currentWord, allowDrill) {
  const raw = String(text || "");
  if (!allowDrill) return esc(raw);
  const curLow = String(currentWord || "").toLowerCase();
  // Tokenize raw text BEFORE HTML-escaping so entities like &quot; / &amp; are NEVER matched or broken!
  return raw
    .split(/([a-zA-Z]{3,})/)
    .map((part, idx) => {
      if (idx % 2 === 0) return esc(part);
      const low = part.toLowerCase();
      if (low === curLow) return esc(part);
      return `<button type="button" data-clear-word="${esc(low)}" class="underline decoration-sky-400/45 decoration-dotted underline-offset-2 hover:text-sky-200 hover:bg-sky-500/20 rounded px-0.5 transition cursor-pointer">${esc(part)}</button>`;
    })
    .join("");
}

let popAvatarSuggestTimer = null;
let popSentencesPassed = false;
const completedWordClearings = new Set();

function clearPopAvatarSuggestTimer() {
  if (popAvatarSuggestTimer) {
    clearTimeout(popAvatarSuggestTimer);
    popAvatarSuggestTimer = null;
  }
}

function renderWordClearingInspector(v, depth = 1, { speakNow = true } = {}) {
  popVocab = v;
  const allowDrill = depth < MAX_WORD_CLEARING_DEPTH;

  // Breadcrumb bar
  const bcBar = document.getElementById("popBreadcrumbBar");
  const bcList = document.getElementById("popBreadcrumbs");
  const depthBadge = document.getElementById("popDepthBadge");
  if (popTrail.length > 1) {
    bcBar?.classList.remove("hidden");
    if (bcList) {
      bcList.innerHTML = popTrail.map((step, i) => `
        ${i > 0 ? `<span class="text-slate-500">→</span>` : ""}
        <button type="button" data-trail-idx="${i}" class="px-2.5 py-0.5 rounded-full border text-xs font-semibold transition ${i === popTrail.length - 1 ? "bg-sky-500/25 border-sky-400/60 text-white" : "bg-white/5 border-white/15 text-sky-300 hover:bg-white/10"}">${esc(step.word)}</button>
      `).join("");
      bcList.querySelectorAll("[data-trail-idx]").forEach((btn) => {
        btn.onclick = () => {
          const targetIdx = Number(btn.dataset.trailIdx);
          if (targetIdx >= 0 && targetIdx < popTrail.length - 1) {
            popTrail = popTrail.slice(0, targetIdx + 1);
            const target = popTrail[popTrail.length - 1];
            renderWordClearingInspector(target.data, popTrail.length);
          }
        };
      });
    }
  } else {
    bcBar?.classList.add("hidden");
  }
  if (depthBadge) {
    if (depth > 1) {
      depthBadge.textContent = `Depth ${depth}/${MAX_WORD_CLEARING_DEPTH}`;
      depthBadge.classList.remove("hidden");
    } else {
      depthBadge.classList.add("hidden");
    }
  }

  document.getElementById("popArt").innerHTML = v.imageUrl
    ? `<img src="${esc(v.imageUrl)}" alt="${esc(v.word)}" class="w-full h-full object-cover" />`
    : `<span class="text-3xl text-amber-200">${esc((v.word || "◈").slice(0, 1).toUpperCase())}</span>`;
  document.getElementById("popWord").textContent = v.word;
  const cleanIpa = String(v.ipa || "").replace(/^\/+|\/+$/g, "").trim();
  document.getElementById("popIpa").textContent = cleanIpa;
  const posEl = document.getElementById("popPos");
  posEl.textContent = v.pos || "";
  posEl.classList.toggle("hidden", !v.pos);

  document.getElementById("popDef").innerHTML = linkifyClearableTokens(v.definition || "", v.word, allowDrill);
  const popExampleEl = document.getElementById("popExample");
  if (popExampleEl) {
    const exSentence = String(v.sentence || v.exampleSentence || "").trim();
    popExampleEl.classList.toggle("hidden", !exSentence);
    popExampleEl.innerHTML = exSentence
      ? `<strong class="text-sky-300">Example:</strong> ${esc(exSentence).replace("_____", `<span class="text-white font-bold underline">${esc(v.word)}</span>`)}`
      : "";
  }

  // Components & Origin Language
  const originBlock = document.getElementById("popOriginBlock");
  const originLangBadge = document.getElementById("popOriginLangBadge");
  const compRow = document.getElementById("popComponentsRow");
  const etyNoteEl = document.getElementById("popEtymologyNote");
  const comps = v.components && typeof v.components === "object" ? v.components : null;
  const hasOriginInfo = Boolean(v.originLanguage || v.etymologyNote || (comps && (comps.prefix || comps.root || comps.suffix)));
  if (originBlock) {
    originBlock.classList.toggle("hidden", !hasOriginInfo);
    if (hasOriginInfo) {
      if (originLangBadge) originLangBadge.textContent = v.originLanguage ? `Origin: ${v.originLanguage}` : "Word Parts";
      if (compRow) {
        const parts = [];
        if (comps?.prefix) parts.push({ role: "Prefix", val: `${String(comps.prefix).replace(/-+$/, "")}-`, cls: "bg-sky-500/20 border-sky-400/45 text-sky-100" });
        if (comps?.root) parts.push({ role: "Root", val: comps.root, cls: "bg-amber-400/20 border-amber-300/50 text-amber-100" });
        if (comps?.infix) parts.push({ role: "Infix", val: comps.infix, cls: "bg-violet-500/20 border-violet-400/45 text-violet-100" });
        if (comps?.suffix) parts.push({ role: "Suffix", val: `-${String(comps.suffix).replace(/^-+/, "")}`, cls: "bg-teal-500/20 border-teal-400/45 text-teal-100" });
        compRow.innerHTML = parts.map((p) => `<span class="px-2.5 py-1 rounded-lg border text-xs font-semibold ${p.cls}"><span class="opacity-70 text-[10px] uppercase mr-1">${esc(p.role)}:</span>${esc(p.val)}</span>`).join("");
      }
      if (etyNoteEl) {
        etyNoteEl.innerHTML = v.etymologyNote ? linkifyClearableTokens(v.etymologyNote, v.word, allowDrill) : "";
      }
    }
  }

  // All Common Meanings
  const allMeaningsWrap = document.getElementById("popAllMeanings");
  const allMeaningsList = document.getElementById("popAllMeaningsList");
  const meanings = Array.isArray(v.allMeanings) && v.allMeanings.length ? v.allMeanings : [];
  if (allMeaningsWrap && allMeaningsList) {
    allMeaningsWrap.classList.toggle("hidden", meanings.length === 0);
    allMeaningsList.innerHTML = meanings.map((m, i) => `
      <div class="p-2.5 rounded-xl border ${m.isPrimary || i === 0 ? "bg-sky-500/12 border-sky-400/40" : "bg-white/5 border-white/10"} text-xs space-y-0.5">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="font-bold text-sky-300">${i + 1}.</span>
          ${m.pos ? `<span class="italic text-amber-200">(${esc(m.pos)})</span>` : ""}
          <span class="text-slate-100">${linkifyClearableTokens(m.definition || "", v.word, allowDrill)}</span>
        </div>
        ${m.example ? `<div class="text-slate-400 italic pl-4">“${esc(m.example)}”</div>` : ""}
      </div>
    `).join("");
  }

  // Step 3: Speak & Write 3 Sentences Practice Box (Keyword + Grammar Gate with 3-Attempt Safety Unlock)
  clearPopAvatarSuggestTimer();
  const wordKey = String(v.word || "").trim().toLowerCase();
  popSentencesPassed = completedWordClearings.has(wordKey);
  let popFailedAttempts = 0;
  const sentInputs = [...document.querySelectorAll("[data-wc-sent]")];
  const errSlots = [...document.querySelectorAll("[data-wc-err]")];
  const fbEl = document.getElementById("popSentenceFeedback");
  const aiCheckBtn = document.getElementById("popAiCheckBtn");
  const checkBtn = document.getElementById("popCheckBtn");
  const modeBadge = document.getElementById("popPracticeModeBadge");

  const renderSingleBoxFeedback = (idx, res) => {
    const inp = sentInputs[idx];
    const slot = errSlots[idx];
    if (!inp) return;
    inp.classList.remove("border-rose-400/80", "bg-rose-950/40", "border-emerald-400/60");
    if (!res) {
      if (slot) { slot.classList.add("hidden"); slot.innerHTML = ""; }
      return;
    }
    if (res.valid) {
      inp.classList.add("border-emerald-400/60");
      if (slot) {
        slot.classList.remove("hidden");
        slot.innerHTML = `<span class="text-emerald-300 font-semibold">✓ Sentence ${idx + 1} looks great!</span>`;
      }
    } else {
      inp.classList.add("border-rose-400/80", "bg-rose-950/40");
      if (slot) {
        slot.classList.remove("hidden");
        slot.innerHTML = `<span class="text-rose-300 font-medium">⚠ ${esc(res.issues[0] || "Please revise this sentence.")}</span>`;
      }
    }
  };

  sentInputs.forEach((inp, idx) => {
    inp.value = "";
    renderSingleBoxFeedback(idx, null);
    inp.oninput = () => {
      clearPopAvatarSuggestTimer();
      popSentencesPassed = false;
      inp.classList.remove("border-rose-400/80", "bg-rose-950/40", "border-emerald-400/60");
      if (errSlots[idx]) { errSlots[idx].classList.add("hidden"); errSlots[idx].innerHTML = ""; }
    };
    inp.onblur = () => {
      const txt = inp.value.trim();
      if (!txt) return;
      renderSingleBoxFeedback(idx, checkWordClearingSentence(txt, v.word));
    };
    inp.onkeydown = (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        if (idx < sentInputs.length - 1 && !sentInputs[idx + 1].value.trim()) {
          const single = checkWordClearingSentence(inp.value.trim(), v.word);
          renderSingleBoxFeedback(idx, single);
          if (single.valid) sentInputs[idx + 1].focus();
        } else {
          checkBtn?.click();
        }
      }
    };
  });

  if (fbEl) {
    fbEl.innerHTML = popSentencesPassed
      ? `<span class="text-emerald-300 font-semibold">✓ Mastered &ldquo;${esc(v.word)}&rdquo;</span>`
      : "";
  }

  const aiWordClearingOn = Boolean(
    state.payload?.advancedAi?.enabled &&
    state.payload?.advancedAi?.wordClearingAiEnabled !== false &&
    state.studentUser &&
    !String(state.lessonId || "").startsWith("starter_")
  );
  if (aiCheckBtn) aiCheckBtn.classList.toggle("hidden", !aiWordClearingOn);
  if (modeBadge) modeBadge.textContent = aiWordClearingOn ? "AI Feedback Ready" : "Keyword + Grammar Check";

  const runFullThreeSentenceCheck = ({ speakOnPass = true, fromCloseAttempt = false } = {}) => {
    clearPopAvatarSuggestTimer();
    soundEngine.ensureContext();
    const vals = sentInputs.map((i) => i.value.trim());
    const report = checkAllThreeSentences(vals, v.word);
    report.results.forEach((r, idx) => renderSingleBoxFeedback(idx, r));

    if (!report.allValid) {
      popSentencesPassed = false;
      popFailedAttempts += 1;

      // Safety Escape Hatch: after 3 failed attempts, NEVER trap or freeze the student on this modal!
      if (fromCloseAttempt && popFailedAttempts >= 3) {
        showSessionToast(`Panel closed — you can come back and practice "${v.word}" anytime.`);
        return true;
      }

      soundEngine.playGentleMiss();
      const firstFail = report.failing[0];
      const card = document.getElementById("wordPopoverCard");
      if (card) {
        card.classList.remove("shake-gentle");
        void card.offsetWidth;
        card.classList.add("shake-gentle");
      }
      const firstEmptyOrBadInp = sentInputs[(firstFail?.index || 1) - 1];
      if (firstEmptyOrBadInp) firstEmptyOrBadInp.focus();

      const unlockHint = popFailedAttempts >= 3
        ? " (You can now close this panel anytime and come back later.)"
        : "";
      const summary = fromCloseAttempt
        ? `Sentence ${firstFail.index}: ${firstFail.issues[0]}${unlockHint}`
        : `Sentence ${firstFail.index}: ${firstFail.issues[0]}${unlockHint}`;

      if (fbEl) {
        fbEl.innerHTML = `<span class="text-rose-300 font-semibold">⚠ ${esc(summary)}</span>`;
      }
      // Strictly DO NOT speak the student's sentences when any keyword or grammar check fails!
      soundEngine.speak(`Sentence ${firstFail.index}: ${firstFail.issues[0]}`);
      window.dispatchEvent(new CustomEvent("aiLearning:avatarNudge", {
        detail: { text: summary, target: "stu_wc_sentences", alreadySpoken: true }
      }));
      return false;
    }

    // All 3 sentences passed keyword + grammar checks!
    popSentencesPassed = true;
    completedWordClearings.add(wordKey);
    soundEngine.playCorrect(1);
    if (fbEl) {
      fbEl.innerHTML = `<span class="text-emerald-300 font-semibold">✦ All 3 sentences using &ldquo;${esc(v.word)}&rdquo; passed! ${speakOnPass ? "Listening back now…" : "You can close anytime."}</span>`;
    }
    if (speakOnPass) {
      soundEngine.speak(vals.join(". "));
    }
    return true;
  };

  window.__validateWordPopoverBeforeClose = () => {
    const anyTyped = sentInputs.some((i) => i.value.trim().length > 0);
    if (!anyTyped || popSentencesPassed || popFailedAttempts >= 3) return true;
    return runFullThreeSentenceCheck({ speakOnPass: false, fromCloseAttempt: true });
  };

  if (checkBtn) {
    checkBtn.onclick = () => runFullThreeSentenceCheck({ speakOnPass: true, fromCloseAttempt: false });
  }

  const speakCheckBtn = document.getElementById("popSpeakCheckBtn");
  if (speakCheckBtn) {
    speakCheckBtn.onclick = () => runFullThreeSentenceCheck({ speakOnPass: true, fromCloseAttempt: false });
  }

  if (aiCheckBtn) {
    aiCheckBtn.onclick = async () => {
      if (!runFullThreeSentenceCheck({ speakOnPass: false, fromCloseAttempt: false })) return;
      const sents = sentInputs.map((i) => i.value.trim());
      aiCheckBtn.disabled = true;
      if (fbEl) fbEl.textContent = "Checking your sentences with AI Tutor…";
      try {
        const res = await evalWordSentenceFn({
          lessonId: state.lessonId,
          word: v.word,
          meaning: v.definition || "",
          sentences: sents
        });
        const d = res.data || {};
        if (fbEl) {
          const itemLines = Array.isArray(d.items)
            ? d.items.map((it, idx) => `<div>${it.correct ? "✓" : "◈"} <strong>#${idx + 1}:</strong> ${esc(it.feedback || "")}</div>`).join("")
            : "";
          fbEl.innerHTML = `<div class="space-y-1 text-emerald-200">${itemLines}${d.overallPraise ? `<div class="font-semibold pt-0.5">${esc(d.overallPraise)}</div>` : ""}</div>`;
        }
      } catch (err) {
        if (fbEl) fbEl.innerHTML = `<span class="text-rose-300">${esc(err.message)}</span>`;
      } finally {
        aiCheckBtn.disabled = false;
      }
    };
  }

  renderPopSyllables(v);
  wordPopover.classList.remove("hidden");
  wordPopover.classList.add("flex");
  soundEngine.ensureContext();
  soundEngine.preloadWordTree(v);
  if (speakNow) {
    soundEngine.playAudioOrSpeak(v.audioUrl || null, v.word);
  }
}

async function openWordInspector(wordStr, { contextSentence = "", pushTrail = false, isProperName = false } = {}) {
  const clean = normalizeClearWord(wordStr);
  if (!clean) return;
  if (pushTrail && popTrail.length >= MAX_WORD_CLEARING_DEPTH) {
    showSessionToast(`Maximum word-clearing depth (${MAX_WORD_CLEARING_DEPTH}) reached. Tap Back in the breadcrumb bar to return.`);
    return;
  }
  // Lock ONE consistent British voice for the entire Word Panel session (zero mid-word voice switching!)
  if (!pushTrail) {
    soundEngine.lockSpeechVoice();
  }

  const fromLesson = (state.payload?.vocabulary || []).find((x) => String(x.word || "").toLowerCase() === clean);
  let resolved = fromLesson || wordClearingCache.get(clean) || null;

  if (!resolved) {
    // Immediate zero-latency placeholder + instant pronunciation (0ms wait — NEVER wait 3-4s for backend lookup!)
    resolved = {
      word: clean,
      ipa: "",
      pos: "word",
      definition: "Looking up meaning, syllables & origin…",
      sentence: contextSentence || "",
      originLanguage: "",
      etymologyNote: "",
      components: { prefix: null, root: clean, infix: null, suffix: null },
      allMeanings: [],
      syllableTree: []
    };
    if (!pushTrail) popTrail = [{ word: clean, data: resolved, contextSentence }];
    else popTrail.push({ word: clean, data: resolved, contextSentence });
    renderWordClearingInspector(resolved, popTrail.length, { speakNow: true });

    try {
      const res = await lookupWordClearingFn({
        word: clean,
        depth: popTrail.length,
        lessonId: state.lessonId && !String(state.lessonId).startsWith("starter_") ? state.lessonId : null,
        cefrLevel: state.payload?.CEFR_LEVEL || "B1",
        contextSentence,
        isProperName: Boolean(isProperName)
      });
      if (res?.data?.word) {
        resolved = res.data;
        wordClearingCache.set(clean, resolved);
        const top = popTrail[popTrail.length - 1];
        if (top && top.word === clean && !wordPopover.classList.contains("hidden")) {
          top.data = resolved;
          // Hydrate UI & preload MP3 buffers silently without re-speaking 3 seconds later!
          renderWordClearingInspector(resolved, popTrail.length, { speakNow: false });
        }
      }
    } catch (_) {
      resolved.definition = `Tap Audio to hear "${clean}", break it into parts below, and write a sentence with it.`;
      renderWordClearingInspector(resolved, popTrail.length, { speakNow: false });
    }
    return;
  }

  if (!pushTrail) {
    popTrail = [{ word: clean, data: resolved, contextSentence }];
  } else {
    popTrail.push({ word: clean, data: resolved, contextSentence });
  }
  renderWordClearingInspector(resolved, popTrail.length, { speakNow: true });

  // If a cached/lesson vocab entry has no syllableTree yet, hydrate syllables & phonemes in the background at $0.00!
  if (!Array.isArray(resolved.syllableTree) || resolved.syllableTree.length === 0) {
    lookupWordClearingFn({
      word: clean,
      depth: popTrail.length,
      lessonId: state.lessonId && !String(state.lessonId).startsWith("starter_") ? state.lessonId : null,
      cefrLevel: state.payload?.CEFR_LEVEL || "B1",
      contextSentence,
      isProperName: Boolean(isProperName)
    })
      .then((res) => {
        const d = res?.data;
        if (!d || !Array.isArray(d.syllableTree) || !d.syllableTree.length) return;
        const merged = {
          ...resolved,
          ipa: resolved.ipa || d.ipa,
          syllables: resolved.syllables || d.syllables,
          syllableTree: d.syllableTree,
          imageUrl: resolved.imageUrl || d.imageUrl || null,
          audioUrl: resolved.audioUrl || d.audioUrl || null
        };
        wordClearingCache.set(clean, merged);
        const top = popTrail[popTrail.length - 1];
        if (top && top.word === clean && !wordPopover.classList.contains("hidden")) {
          top.data = merged;
          renderWordClearingInspector(merged, popTrail.length, { speakNow: false });
        }
      })
      .catch(() => {});
  }
  // Summon Living Avatar right after the word's pronunciation finishes:
  // - Opens #1 & #2: speak the 3-sentence practice invitation in the student's chosen language
  // - Open #3+: keep the avatar present quietly (no tedious repetition!)
  clearPopAvatarSuggestTimer();
  const targetWord = resolved.word;
  popAvatarSuggestTimer = setTimeout(() => {
    if (wordPopover.classList.contains("hidden")) return;
    const anyTyped = [...document.querySelectorAll("[data-wc-sent]")].some((el) => el.value.trim().length > 0);
    if (anyTyped) return;

    let introCount = 0;
    try {
      introCount = Number(sessionStorage.getItem("aiLearning_wcAvatarIntroCount") || "0");
    } catch (_) {}
    const shouldSpeakIntro = introCount < 2;
    if (shouldSpeakIntro) {
      try { sessionStorage.setItem("aiLearning_wcAvatarIntroCount", String(introCount + 1)); } catch (_) {}
    }

    const activeLang = (() => {
      try {
        const raw =
          state.studentLang ||
          localStorage.getItem(STU_LOCALE_KEY) ||
          localStorage.getItem("aiLearning_studentLang") ||
          localStorage.getItem("aiLearning_uiLang") ||
          "en";
        return String(raw).toLowerCase().split("-")[0];
      } catch (_) {
        return "en";
      }
    })();
    const localizedSuggest = {
      en: `Would you like to practice "${targetWord}" by writing 3 sentences below? Or simply close this window whenever you're ready.`,
      th: `อยากลองฝึกใช้คำว่า "${targetWord}" โดยเขียน 3 ประโยคด้านล่างไหมคะ? หรือจะปิดหน้าต่างนี้เมื่อพร้อมก็ได้เลยค่ะ`,
      zh: `想在下面用“${targetWord}”写3个句子练习一下吗？或者准备好后随时关闭此窗口。`,
      ar: `هل تود التدرب على كلمة "${targetWord}" بكتابة 3 جمل أدناه؟ أو يمكنك إغلاق هذه النافذة متى شئت.`,
      es: `¿Quieres practicar "${targetWord}" escribiendo 3 frases abajo? O cierra esta ventana cuando estés listo.`,
      pt: `Gostaria de praticar "${targetWord}" escrevendo 3 frases abaixo? Ou feche esta janela quando estiver pronto.`,
      uk: `Хочете потренувати слово "${targetWord}", написавши 3 речення нижче? Або просто закрийте це вікно, коли будете готові.`,
      ru: `Хотите потренировать слово "${targetWord}", написав 3 предложения ниже? Или просто закройте это окно, когда будете готовы.`,
      id: `Ingin berlatih kata "${targetWord}" dengan menulis 3 kalimat di bawah ini? Atau tutup jendela ini kapan saja.`,
      vi: `Bạn có muốn luyện từ "${targetWord}" bằng cách viết 3 câu bên dưới không? Hoặc đóng cửa sổ này bất cứ khi nào bạn sẵn sàng.`,
      ja: `下の欄に「${targetWord}」を使って3つ文を書いて練習してみませんか？準備ができたらこのウィンドウを閉じてください。`,
      ko: `아래에 "${targetWord}" 단어로 3문장을 써서 연습해 볼까요? 준비되면 언제든 이 창을 닫으세요.`
    };
    const localizedQuiet = {
      en: `Here to help with "${targetWord}" whenever you need.`,
      th: `พร้อมช่วยเรื่องคำว่า "${targetWord}" ทุกเมื่อนะคะ`,
      zh: `随时为你解答“${targetWord}”相关问题。`,
      ar: `أنا هنا لمساعدتك في كلمة "${targetWord}" متى شئت.`,
      es: `Aquí para ayudarte con "${targetWord}" cuando lo necesites.`,
      pt: `Aqui para ajudar com "${targetWord}" sempre que precisar.`,
      uk: `Готова допомогти зі словом "${targetWord}" у будь-який момент.`,
      ru: `Готова помочь со словом "${targetWord}" в любой момент.`,
      id: `Siap membantu dengan kata "${targetWord}" kapan saja.`,
      vi: `Sẵn sàng hỗ trợ bạn với từ "${targetWord}" bất cứ lúc nào.`,
      ja: `「${targetWord}」についていつでもお手伝いします。`,
      ko: `"${targetWord}" 학습을 언제든 도와드릴게요.`
    };
    const suggestMsg = shouldSpeakIntro
      ? (localizedSuggest[activeLang] || localizedSuggest.en)
      : (localizedQuiet[activeLang] || localizedQuiet.en);
    soundEngine.ensureContext();
    window.dispatchEvent(new CustomEvent("aiLearning:avatarNudge", {
      detail: {
        text: suggestMsg,
        target: shouldSpeakIntro ? "stu_wc_sentences" : null,
        alreadySpoken: !shouldSpeakIntro,
        silent: !shouldSpeakIntro,
        lang: activeLang
      }
    }));
  }, 1150);
}

const closePop = () => {
  if (typeof window.__validateWordPopoverBeforeClose === "function" && !window.__validateWordPopoverBeforeClose()) {
    return;
  }
  clearSylSeq();
  clearPopAvatarSuggestTimer();
  // Immediately halt any ongoing Word Panel narration or Living Avatar speech when returning to main screen
  soundEngine.stopSpeech?.();
  try { window.dispatchEvent(new CustomEvent("aiLearning:stopGuideVoice", { detail: { hidePointer: true } })); } catch (_) {}
  soundEngine.unlockSpeechVoice();
  popTrail = [];
  wordPopover.classList.add("hidden");
  wordPopover.classList.remove("flex");
};
document.getElementById("closePopoverBtn").onclick = closePop;
document.getElementById("popBackTrailBtn")?.addEventListener("click", () => {
  if (popTrail.length > 1) {
    popTrail.pop();
    const prev = popTrail[popTrail.length - 1];
    renderWordClearingInspector(prev.data, popTrail.length);
  }
});
wordPopover.onclick = (e) => { if (e.target === wordPopover) closePop(); };
document.getElementById("popSpeakBtn").onclick = () => popVocab && soundEngine.playAudioOrSpeak(popVocab.audioUrl || null, popVocab.word);
document.getElementById("popSlowBtn").onclick = () => popVocab && soundEngine.playAudioOrSpeak(popVocab.audioUrl || null, popVocab.word, { slow: true });
document.addEventListener("click", (e) => {
  const drill = e.target.closest("[data-clear-word]");
  if (drill) {
    e.stopPropagation();
    openWordInspector(drill.dataset.clearWord, { pushTrail: true });
    return;
  }
  const hit = e.target.closest("[data-vocab]");
  if (hit) {
    e.stopPropagation();
    openWordInspector(hit.dataset.vocab, { pushTrail: false });
  }
});
// Double-click or right-click any English word inside #tabStage reading/activity prose to clear it on the spot!
const stageContainerEl = document.getElementById("tabStage");
if (stageContainerEl) {
  const extractWordFromPoint = (ev) => {
    const isAllowed = (w) => w && (w.length >= 2 || /^[aAiI]$/.test(w));
    const sel = window.getSelection?.()?.toString?.().trim();
    if (sel && /^[a-zA-Z-]{1,36}$/.test(sel) && isAllowed(sel)) {
      return { token: sel, isProperName: /^[A-Z][a-z]+$/.test(sel) };
    }
    if (document.caretRangeFromPoint) {
      const range = document.caretRangeFromPoint(ev.clientX, ev.clientY);
      const node = range?.startContainer;
      if (node && node.nodeType === 3) {
        const txt = node.textContent || "";
        let start = range.startOffset;
        let end = range.startOffset;
        while (start > 0 && /[a-zA-Z-]/.test(txt[start - 1])) start--;
        while (end < txt.length && /[a-zA-Z-]/.test(txt[end])) end++;
        const tok = txt.slice(start, end).trim();
        if (isAllowed(tok)) {
          const before = txt.slice(0, start).trimEnd();
          const midSentenceCap = /^[A-Z][a-z]+$/.test(tok) && before.length > 0 && !/[.!?:"'(]$/.test(before);
          return { token: tok, isProperName: midSentenceCap };
        }
      }
    }
    return null;
  };
  stageContainerEl.addEventListener("dblclick", (e) => {
    if (e.target.closest("button, input, textarea, select, a, [data-vocab]")) return;
    const hit = extractWordFromPoint(e);
    if (hit?.token) {
      openWordInspector(hit.token, {
        contextSentence: e.target.textContent?.slice(0, 220) || "",
        pushTrail: false,
        isProperName: hit.isProperName
      });
    }
  });
  stageContainerEl.addEventListener("contextmenu", (e) => {
    if (e.target.closest("button, input, textarea, select, a, [data-vocab]")) return;
    const hit = extractWordFromPoint(e);
    if (hit?.token) {
      e.preventDefault();
      openWordInspector(hit.token, {
        contextSentence: e.target.textContent?.slice(0, 220) || "",
        pushTrail: false,
        isProperName: hit.isProperName
      });
    }
  });
}

// --- Shell Controls & Voice Drawer ---
document.getElementById("projectorBtn").onclick = (e) => {
  const on = document.body.classList.toggle("projector-mode");
  e.currentTarget.textContent = on ? "🖥️ Exit Projector" : "🖥️ Projector";
  soundEngine.playTap();
};

document.getElementById("roomModeBtn").onclick = () => {
  if (state.roomCode) {
    state.roomCode = null;
    roomSync.leave();
    document.getElementById("roomModeLabel").textContent = "Solo";
  } else {
    const code = prompt("Enter a 4-letter Room Code to sync rounds with your class (e.g. MOON):", randomRoomCode());
    if (!code) return;
    const name = state.studentUser?.displayName || prompt("Your display name:", "Learner") || "Learner";
    state.roomCode = code.trim().toUpperCase().slice(0, 6);
    document.getElementById("roomModeLabel").textContent = `Room ${state.roomCode}`;
    roomSync.join(state.lessonId, state.roomCode, name);
  }
  soundEngine.playTap();
  if (state.activeTabId) openTab(state.activeTabId);
};

const drawer = document.getElementById("settingsDrawer");
document.getElementById("audioDrawerBtn").onclick = () => { soundEngine.ensureContext(); soundEngine.playTap(); drawer.classList.toggle("hidden"); };
document.getElementById("closeSettingsBtn").onclick = () => drawer.classList.add("hidden");
bindStudentHelpButton(document.getElementById("studentHelpBtn"));
const voiceSel = document.getElementById("voiceSelect");
soundEngine.onVoicesReady((voices, selected) => {
  voiceSel.innerHTML = "";
  const presets = [
    { value: "__auto_natural__", label: "✦ Auto (Natural English Voice)" },
    { value: "__auto_en_us__", label: "✦ Natural US English" },
    { value: "__auto_en_gb__", label: "✦ Natural UK English" }
  ];
  for (const p of presets) {
    const opt = document.createElement("option");
    opt.value = p.value;
    opt.textContent = p.label;
    if (selected === p.value || (p.value === "__auto_natural__" && selected === "__auto_gb_female__")) opt.selected = true;
    voiceSel.appendChild(opt);
  }

  voices.forEach((v) => {
    const opt = document.createElement("option");
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    if (selected && typeof selected === "object" && v.voiceURI === selected.voiceURI) opt.selected = true;
    voiceSel.appendChild(opt);
  });
});
voiceSel.onchange = () => soundEngine.setVoiceByURI(voiceSel.value);
document.getElementById("rateSlider").oninput = (e) => {
  soundEngine.speechRate = Number(e.target.value);
  document.getElementById("rateValue").textContent = `${soundEngine.speechRate.toFixed(2)}×`;
};
document.getElementById("sfxToggle").onchange = (e) => soundEngine.setSfxEnabled(e.target.checked);
document.getElementById("ambientToggle").onchange = (e) => soundEngine.setAmbientEnabled(e.target.checked);

// --- Student Auth & Individual Classroom Grade Submit ---
const authBtn = document.getElementById("studentAuthBtn");
const submitBtn = document.getElementById("submitGradeBtn");

const SUBMIT_STYLE_CLASSES = [
  "text-emerald-300",
  "border-emerald-400/40",
  "text-emerald-200",
  "border-emerald-400/60",
  "bg-emerald-500/20",
  "text-emerald-100",
  "border-emerald-400/80",
  "bg-emerald-500/30",
  "text-amber-200",
  "border-amber-400/45",
  "bg-amber-500/15"
];

function syncStudentGuideContext({ suppressAutoSpeak = false } = {}) {
  const tabId = state.activeTabId || state.activeTabs[0]?.id || "first";
  const hasReadingVideo = Boolean(state.payload?.youtubeVideoId || state.payload?.lessonVideoUrl);
  const isVideoTab =
    tabId === "first" ||
    tabId === "r_cipher" ||
    (tabId === "e_reading" && hasReadingVideo);

  setStudentGuideContext({
    lessonId: state.lessonId,
    tabId,
    cefrLevel: state.payload?.CEFR_LEVEL || "B1",
    isClassroomAssignment: Boolean(state.classroomToken),
    advancedAiEnabled: Boolean(state.payload?.advancedAi?.enabled),
    isVideoTab,
    isSignedIn: Boolean(state.studentUser),
    lang: state.studentLang || resolveInitialStudentLang(),
    suppressAutoSpeak: Boolean(suppressAutoSpeak)
  });
}

function applyStudentShellLanguage() {
  const lang = state.studentLang || "en";
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = localeForLang(lang);
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }
  if (lang !== "en" && !STUDENT_SHELL_UI[lang]) {
    ensureStudentShellPack(lang).then(() => {
      if ((state.studentLang || "en") === lang) applyStudentShellLanguage();
    });
  }
  const ui = getShellUi();
  if (authBtn && !state.studentUser) authBtn.textContent = ui.signIn;
  const roomLbl = document.getElementById("roomModeLabel");
  if (roomLbl) {
    roomLbl.textContent = state.roomCode ? `${ui.roomPrefix}: ${state.roomCode}` : ui.solo;
  }
  const projBtn = document.getElementById("projectorBtn");
  if (projBtn) projBtn.textContent = ui.projector;
  const audioFull = document.getElementById("audioDrawerLabelFull");
  if (audioFull) audioFull.textContent = ui.voiceSound;
  const audioShort = document.getElementById("audioDrawerLabelShort");
  if (audioShort) audioShort.textContent = ui.sound;
  const helpLbl = document.getElementById("studentHelpLabel");
  if (helpLbl) helpLbl.textContent = ui.help;
  const journeyLbl = document.getElementById("journeyLabel");
  if (journeyLbl) journeyLbl.textContent = ui.journey;
  const prevBtn = document.getElementById("prevTabBtn");
  if (prevBtn) prevBtn.textContent = ui.prev;
  updateSubmitButtonUi();
  if (state.activeTabs?.length) renderNavigation();
}

// Wire compact 🌐 Language Dropdown (Top 12 Global Languages, $0.00 lazy-loaded packs)
const studentLangSelect = document.getElementById("studentLangSelect");
state.studentLang = resolveInitialStudentLang();
if (studentLangSelect) {
  populateLangSelect(studentLangSelect, { short: true, selected: state.studentLang });
  studentLangSelect.addEventListener("change", () => {
    const nextLang = normalizeStudentLang(studentLangSelect.value);
    state.studentLang = nextLang;
    try {
      localStorage.setItem(STUDENT_LANG_KEY, nextLang);
      localStorage.setItem(STU_LOCALE_KEY, localeForStudentLang(nextLang));
    } catch (_) {}
    if (soundEngine.accentMode === "auto") soundEngine._refreshVoicePools?.();
    applyStudentShellLanguage();
    syncStudentGuideContext();
  });
}
window.addEventListener("aiLearning:studentLangChanged", (e) => {
  const nextLang = normalizeStudentLang(e.detail?.lang);
  if (!nextLang) return;
  state.studentLang = nextLang;
  if (studentLangSelect) studentLangSelect.value = nextLang;
  applyStudentShellLanguage();
});
applyStudentShellLanguage();

function updateAuthButtonVisibility() {
  if (!authBtn) return;
  const shouldShowAuth =
    Boolean(state.classroomToken) || Boolean(state.payload?.advancedAi?.enabled);
  authBtn.classList.toggle("hidden", !shouldShowAuth);
}

function updateSubmitButtonUi() {
  updateAuthButtonVisibility();
  if (!submitBtn) return;
  // Always display the clean % Complete pill across both Classroom assignments and standalone/preview lessons
  if (!state.activeTabs.length) {
    submitBtn.classList.add("hidden");
    return;
  }

  submitBtn.classList.remove("hidden", ...SUBMIT_STYLE_CLASSES);

  const ui = getShellUi();
  if (state.submittingGrade) {
    submitBtn.disabled = true;
    submitBtn.classList.add("text-emerald-200", "border-emerald-400/60", "bg-emerald-500/20");
    submitBtn.textContent = ui.submitting;
    return;
  }

  submitBtn.disabled = false;

  if (state.officialScoreLocked) {
    submitBtn.classList.add("text-emerald-200", "border-emerald-400/60", "bg-emerald-500/20");
    submitBtn.textContent = ui.gradeLocked();
    return;
  }

  const { completedPct } = computeCompletionStats();
  if (completedPct < 75) {
    submitBtn.classList.add("text-amber-200", "border-amber-400/45", "bg-amber-500/15");
  } else {
    submitBtn.classList.add("text-emerald-100", "border-emerald-400/80", "bg-emerald-500/30");
  }
  submitBtn.innerHTML = ui.progressPct(completedPct);
}

onAuthStateChanged(auth, (user) => {
  state.studentUser = user && !user.isAnonymous ? user : null;
  if (state.studentUser) {
    authBtn.textContent = state.studentUser.displayName || state.studentUser.email || "Signed In";
    const rosterModal = document.getElementById("mcRosterSignUpPrompt");
    if (rosterModal) rosterModal.remove();
    flushOfflineGradeQueue();
  } else {
    authBtn.textContent = getShellUi().signIn;
    maybeShowRosterSignUpPrompt();
  }
  updateSubmitButtonUi();
  syncStudentGuideContext();
});

function showSessionToast(msg, isError = false) {
  const t = document.getElementById("sessionToast");
  if (!t) return;
  t.textContent = msg;
  t.classList.remove("hidden", "border-sky-400/40", "text-sky-100", "border-rose-400/50", "text-rose-200");
  t.classList.add(isError ? "border-rose-400/50" : "border-sky-400/40", isError ? "text-rose-200" : "text-sky-100");
  clearTimeout(showSessionToast._timer);
  showSessionToast._timer = setTimeout(() => t.classList.add("hidden"), 5500);
}

authBtn.onclick = async () => {
  if (state.studentUser) {
    const label = state.studentUser.email || state.studentUser.displayName || "this account";
    if (!window.confirm(`Signed in as ${label}. Sign out to switch accounts?`)) return;
    try {
      await signOutCurrentUser();
      showSessionToast("Signed out. Click Sign in (Google) to choose another account.");
    } catch (err) {
      showSessionToast(`Sign-out failed: ${err.message}`, true);
    }
    return;
  }
  try { await signInWithGoogle(); } catch (err) { showSessionToast(`Sign-in failed: ${err.message}`, true); }
};

function maybeShowRosterSignUpPrompt() {
  if (state.studentUser || state.rosterPromptShown) return;
  if (!state.classroomToken && !state.isRosterLesson) return;
  state.rosterPromptShown = true;
  if (document.getElementById("mcRosterSignUpPrompt")) return;

  const overlay = document.createElement("div");
  overlay.id = "mcRosterSignUpPrompt";
  overlay.className = "fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4";
  overlay.innerHTML = `
    <div class="w-full max-w-md rounded-3xl border border-sky-400/35 bg-slate-900 p-6 shadow-2xl text-slate-100">
      <div class="text-xs font-bold uppercase tracking-wider text-sky-300 mb-1">Classroom Assignment</div>
      <h3 class="text-xl font-semibold text-white">Sign In to Save Your Official Grade</h3>
      <p class="mt-2 text-xs sm:text-sm text-slate-300 leading-relaxed">
        Your teacher assigned this lesson through a class roster. Sign in with Google so your 1st-attempt mastery &amp; completion grade records cleanly, or dismiss to preview first.
      </p>
      <div class="mt-5 flex flex-wrap items-center justify-end gap-2.5">
        <button type="button" id="mcRosterDismissBtn"
          class="rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5">
          Continue as Guest
        </button>
        <button type="button" id="mcRosterSignInBtn"
          class="rounded-full bg-gradient-to-r from-sky-400 to-teal-400 px-5 py-2 text-xs font-bold text-slate-950 hover:opacity-95">
          Sign In with Google →
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  document.getElementById("mcRosterDismissBtn").onclick = () => overlay.remove();
  document.getElementById("mcRosterSignInBtn").onclick = async () => {
    try {
      await signInWithGoogle();
      overlay.remove();
    } catch (err) {
      showSessionToast(`Sign-in failed: ${err.message}`, true);
    }
  };
}

function enqueueOfflineGrade(payload) {
  try {
    const raw = localStorage.getItem(OFFLINE_GRADE_QUEUE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const filtered = Array.isArray(list) ? list.filter((x) => x.lessonId !== payload.lessonId) : [];
    filtered.push({ ...payload, queuedAtMs: Date.now() });
    localStorage.setItem(OFFLINE_GRADE_QUEUE_KEY, JSON.stringify(filtered.slice(-20)));
  } catch (_) {}
}

async function flushOfflineGradeQueue() {
  if (!state.studentUser || !navigator.onLine) return;
  let list = [];
  try {
    const raw = localStorage.getItem(OFFLINE_GRADE_QUEUE_KEY);
    list = raw ? JSON.parse(raw) : [];
  } catch (_) { list = []; }
  if (!Array.isArray(list) || !list.length) return;

  const fn = httpsCallable(functions, "submitLessonGradeToClassroom", { timeout: 120000 });
  const remaining = [];
  for (const item of list) {
    try {
      await fn(item);
      if (item.lessonId === state.lessonId) {
        state.officialScoreLocked = true;
        showSessionToast("Wi-Fi restored — your saved lesson grade synced automatically!");
      }
    } catch (_) {
      remaining.push(item);
    }
  }
  try {
    if (remaining.length) localStorage.setItem(OFFLINE_GRADE_QUEUE_KEY, JSON.stringify(remaining));
    else localStorage.removeItem(OFFLINE_GRADE_QUEUE_KEY);
  } catch (_) {}
  updateSubmitButtonUi();
}

window.addEventListener("online", () => { flushOfflineGradeQueue(); });

function buildCheckpointPayload() {
  const { completedPct } = computeCompletionStats();
  const grade = computeAutoGradedScore8020({
    scoresMap: state.scores,
    sequentialConformityPct: state.sequentialConformityPct
  });
  return {
    attemptId: state.attemptId || `${state.lessonId}_${state.studentUser?.uid || "guest"}`,
    lessonId: state.lessonId,
    classroomToken: state.classroomToken || null,
    autoGradedScorePct: grade.autoGradedScorePct,
    firstAttemptMasteryPct: grade.firstAttemptMasteryPct,
    sequentialConformityPct: grade.sequentialConformityPct,
    tabScores: Object.fromEntries(state.scores),
    skillBreakdown: computeSkillBreakdown(),
    completedPct
  };
}

const saveCheckpointFn = httpsCallable(functions, "saveLessonProgressCheckpoint", { timeout: 30000 });
async function sendCheckpoint({ force = false } = {}) {
  if (!state.studentUser || !state.lessonId || state.officialScoreLocked) return;
  if (!force && state.scores.size === 0) return;
  try {
    const res = await saveCheckpointFn(buildCheckpointPayload());
    if (res?.data?.attemptId) state.attemptId = res.data.attemptId;
    if (res?.data?.attemptToken) state.attemptToken = res.data.attemptToken;
  } catch (_) {}
}

function dispatchProgressBeacon() {
  if (!state.lessonId || !state.studentUser || state.officialScoreLocked || state.scores.size === 0) return;
  if (typeof navigator.sendBeacon !== "function") return;
  try {
    const body = JSON.stringify({
      ...buildCheckpointPayload(),
      attemptToken: state.attemptToken || null,
      idToken: state.studentUser.accessToken || null
    });
    const blob = new Blob([body], { type: "application/json" });
    navigator.sendBeacon("/api/beacon-lesson-progress", blob);
  } catch (_) {}
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") dispatchProgressBeacon();
});
window.addEventListener("pagehide", dispatchProgressBeacon);
setInterval(() => { sendCheckpoint(); }, 60000);

async function submitScoreToClassroom({ autoSubmitted = false } = {}) {
  if (!state.studentUser || !state.lessonId || state.submittingGrade) return;

  if (state.officialScoreLocked) {
    if (!autoSubmitted) {
      showSessionToast(
        "Practice Replay mode — your completed lesson progress is already saved."
      );
    }
    return;
  }

  const { completedPct } = computeCompletionStats();
  if (!autoSubmitted && completedPct < 75) {
    showSessionToast(
      `Keep going — you're ${completedPct}% complete! Your progress saves automatically once you finish.`
    );
    return;
  }

  const gradeStats = computeAutoGradedScore8020({
    scoresMap: state.scores,
    sequentialConformityPct: state.sequentialConformityPct
  });
  const pct = gradeStats.autoGradedScorePct;
  state.submittingGrade = true;
  updateSubmitButtonUi();

  const submitPayload = {
    lessonId: state.lessonId,
    classroomToken: state.classroomToken || null,
    autoGradedScorePct: pct,
    firstAttemptMasteryPct: gradeStats.firstAttemptMasteryPct,
    sequentialConformityPct: gradeStats.sequentialConformityPct,
    tabScores: Object.fromEntries(state.scores),
    skillBreakdown: computeSkillBreakdown(),
    completedPct,
    autoSubmitted: Boolean(autoSubmitted)
  };

  if (!navigator.onLine) {
    enqueueOfflineGrade(submitPayload);
    state.submittingGrade = false;
    updateSubmitButtonUi();
    showSessionToast("Offline — your progress is queued and will save automatically once Wi-Fi reconnects.");
    return;
  }

  try {
    const fn = httpsCallable(functions, "submitLessonGradeToClassroom", { timeout: 120000 });
    const res = await fn(submitPayload);

    const data = res.data || {};
    const officialScore =
      typeof data.officialFirstScore === "number"
        ? data.officialFirstScore
        : typeof data.combinedScore === "number"
          ? data.combinedScore
          : pct;

    state.officialScoreLocked = true;
    state.officialFirstScore = officialScore;
    saveProgressToSessionStorage();

    if (data.alreadyLocked) {
      showSessionToast(
        data.classroomNote || "Practice Replay — your completed lesson progress is already saved."
      );
    } else {
      soundEngine.playCelebration();
      bgFx.sparkle("#34d399");
      if (autoSubmitted) {
        showSessionToast(
          data.classroomSynced
            ? "All activities complete! Your progress has been saved to Google Classroom."
            : `All activities complete! Your progress has been saved. ${data.classroomNote || ""}`.trim()
        );
      } else {
        showSessionToast(
          data.classroomSynced
            ? `Your progress (${completedPct}% complete) has been saved to Google Classroom!`
            : `Your progress (${completedPct}% complete) has been saved. ${data.classroomNote || ""}`.trim()
        );
      }
    }
  } catch (err) {
    if (!navigator.onLine || /network|failed to fetch|unavailable/i.test(String(err?.message || ""))) {
      enqueueOfflineGrade(submitPayload);
      showSessionToast("Connection hiccup — your progress is queued safely offline and will save automatically when back online.");
    } else {
      showSessionToast(`Progress save error: ${err.message}`, true);
    }
  } finally {
    state.submittingGrade = false;
    updateSubmitButtonUi();
  }
}

submitBtn.title = "Click to show or hide your Journey progress bar";
submitBtn.onclick = () => {
  const jBar = document.getElementById("journeyMomentumBar");
  if (jBar) {
    const willShow = jBar.classList.contains("hidden");
    jBar.classList.toggle("hidden", !willShow);
    submitBtn.setAttribute("aria-expanded", String(willShow));
  }
  soundEngine.playTap();
};

// --- Navigation & Tab Rendering ---
let allRenderers = {};

// --- Draggable + Mouse-Wheel Horizontal Panning for #subtabBar ---
(() => {
  const bar = document.getElementById("subtabBar");
  if (!bar) return;
  let down = false, dragged = false, startX = 0, startLeft = 0;
  bar.style.cursor = "grab";
  bar.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    down = true;
    dragged = false;
    startX = e.clientX;
    startLeft = bar.scrollLeft;
    bar.style.scrollBehavior = "auto";
    bar.style.cursor = "grabbing";
  });
  window.addEventListener("pointermove", (e) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) > 5) dragged = true;
    if (dragged) {
      e.preventDefault();
      bar.scrollLeft = startLeft - dx;
    }
  });
  window.addEventListener("pointerup", () => {
    if (!down) return;
    down = false;
    bar.style.cursor = "grab";
    if (dragged) setTimeout(() => { dragged = false; }, 0);
  });
  bar.addEventListener("click", (e) => {
    if (dragged) { e.preventDefault(); e.stopPropagation(); dragged = false; }
  }, true);
  bar.addEventListener("wheel", (e) => {
    if (bar.scrollWidth > bar.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      bar.style.scrollBehavior = "auto";
      bar.scrollLeft += e.deltaY;
    }
  }, { passive: false });
})();

function isA0Lesson() {
  return String(state.payload?.CEFR_LEVEL || "").toUpperCase() === "A0";
}

function isTabUnlocked(tabId) {
  if (!isA0Lesson()) return true;
  const idx = state.activeTabs.findIndex((t) => t.id === tabId);
  if (idx <= 0) return true;
  return idx <= state.maxUnlockedIdx;
}

function triggerA0SequenceNudge() {
  const nextTab = state.activeTabs[Math.min(state.maxUnlockedIdx, state.activeTabs.length - 1)];
  const ui = getShellUi();
  const label = ui.tabs?.[nextTab?.id] || nextTab?.label || "Next";
  const msg = `Let's go step by step! Finish "${label}" first.`;
  soundEngine.ensureContext();
  soundEngine.speak(msg);
  showSessionToast(msg);
  window.dispatchEvent(new CustomEvent("aiLearning:avatarNudge", { detail: { text: msg, target: "stu_subtab_bar", alreadySpoken: true } }));
}

function triggerSequenceJumpWarning(prevIdx) {
  const nextRecommended = state.activeTabs[Math.min(prevIdx + 1, state.activeTabs.length - 1)];
  const ui = getShellUi();
  const label = ui.tabs?.[nextRecommended?.id] || nextRecommended?.label || "the next step";
  const msg = `Hold on! Try not to skip ahead — jumping out of sequence can cost up to 10% of your final score. Let's do "${label}" first!`;
  soundEngine.ensureContext();
  soundEngine.playGentleMiss();
  soundEngine.speak(msg);
  showSessionToast(msg, true);
  window.dispatchEvent(new CustomEvent("aiLearning:avatarNudge", { detail: { text: msg, target: "stu_subtab_bar", alreadySpoken: true } }));
}

function renderNavigation() {
  const activeTab = state.activeTabs.find((t) => t.id === state.activeTabId) || state.activeTabs[0];
  if (!activeTab) return;

  const aura = document.getElementById("stageAuraVeil");
  if (aura) aura.setAttribute("data-stage-aura", activeTab.stage);

  const ui = getShellUi();
  const presentStages = STAGE_META.filter((st) => state.activeTabs.some((t) => t.stage === st.id));
  const stageBar = document.getElementById("stageBar");
  stageBar.className = `grid gap-2 ${presentStages.length === 1 ? "grid-cols-1" : presentStages.length === 2 ? "grid-cols-2" : presentStages.length === 3 ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4"}`;
  stageBar.innerHTML = presentStages.map((st) => {
    const first = state.activeTabs.find((t) => t.stage === st.id);
    const locked = first && !isTabUnlocked(first.id);
    return `
      <button type="button" dir="auto" data-stage="${st.id}" class="stage-btn ${st.id === activeTab.stage ? "active" : ""} ${locked ? "opacity-55" : ""} glass-panel rounded-2xl px-4 py-3 flex items-center justify-center text-center">
        <div class="text-xs sm:text-sm font-bold tracking-wider ${st.colorCls}">${locked ? "🔒 " : ""}${esc(ui.stages?.[st.id] || st.title)}</div>
      </button>
    `;
  }).join("");

  stageBar.querySelectorAll(".stage-btn").forEach((b) => {
    b.onclick = () => {
      soundEngine.ensureContext();
      const first = state.activeTabs.find((t) => t.stage === b.dataset.stage);
      if (first && !isTabUnlocked(first.id)) {
        soundEngine.playGentleMiss();
        triggerA0SequenceNudge();
        return;
      }
      soundEngine.playTap();
      if (first) openTab(first.id);
    };
  });

  const stageTabs = state.activeTabs.filter((t) => t.stage === activeTab.stage);
  const subBar = document.getElementById("subtabBar");
  const prevScrollLeft = subBar.scrollLeft || 0;
  if (stageTabs.length <= 1) {
    subBar.className = "hidden";
    subBar.innerHTML = "";
  } else {
    subBar.className = `flex items-center gap-2 overflow-x-auto py-0.5 ${stageTabs.length <= 5 ? "justify-center" : "justify-start"}`;
    subBar.innerHTML = stageTabs.map((t) => {
      const locked = !isTabUnlocked(t.id);
      const completed = !locked && isTabCompleted(t.id);
      return `
      <button type="button" dir="auto" data-tab="${t.id}" data-stage="${activeTab.stage}" class="subtab-btn inline-flex items-center justify-center text-center shrink-0 px-4 py-2 rounded-full text-xs font-semibold ${t.id === activeTab.id ? "active" : ""} ${completed ? "completed" : ""} ${locked ? "opacity-50" : ""}">
        ${locked ? '<span class="mr-1">🔒</span>' : completed ? '<span class="text-emerald-300/90 mr-1.5 font-bold">✓</span>' : state.visited.has(t.id) ? '<span class="text-emerald-300 mr-1.5">•</span>' : ""}${esc(ui.tabs?.[t.id] || t.label)}
      </button>
    `;
    }).join("");
    subBar.querySelectorAll("[data-tab]").forEach((b) => {
      b.onclick = () => {
        soundEngine.ensureContext();
        if (!isTabUnlocked(b.dataset.tab)) {
          soundEngine.playGentleMiss();
          triggerA0SequenceNudge();
          return;
        }
        soundEngine.playTap();
        openTab(b.dataset.tab);
      };
    });

    // Preserve previous scroll offset across re-render, then smoothly glide to center the active pill
    subBar.style.scrollBehavior = "auto";
    subBar.scrollLeft = prevScrollLeft;
    requestAnimationFrame(() => {
      const activePill = subBar.querySelector(".subtab-btn.active");
      if (activePill && subBar.scrollWidth > subBar.clientWidth) {
        const targetLeft = Math.max(0, activePill.offsetLeft - (subBar.clientWidth - activePill.offsetWidth) / 2);
        subBar.style.scrollBehavior = "smooth";
        subBar.scrollTo({ left: targetLeft, behavior: "smooth" });
      }
    });
  }

  const pct = Math.round((state.visited.size / Math.max(1, state.activeTabs.length)) * 100);
  document.getElementById("momentumText").textContent = `${state.visited.size} / ${state.activeTabs.length} ${ui.pages}`;
  document.getElementById("momentumFill").style.width = `${pct}%`;

  const idx = state.activeTabs.findIndex((t) => t.id === activeTab.id);
  const localizedTabLabel = ui.tabs?.[activeTab.id] || activeTab.label;
  document.getElementById("footerTabTitle").textContent = `${idx + 1}/${state.activeTabs.length} · ${localizedTabLabel}`;
  document.getElementById("footerTabSpec").textContent = activeTab.spec;
  const prevBtn = document.getElementById("prevTabBtn");
  const canStepPrev = Boolean(state.navInterceptor?.canPrev?.());
  const canStepNext = Boolean(state.navInterceptor?.canNext?.());
  prevBtn.textContent = ui.prev;
  prevBtn.disabled = idx === 0 && !canStepPrev;
  prevBtn.style.opacity = prevBtn.disabled ? "0.35" : "1";
  document.getElementById("nextTabBtn").textContent = (idx === state.activeTabs.length - 1 && !canStepNext) ? ui.restart : ui.next;
}

let visualBoomBag = [];
let lastCompleteVisualIdx = -1;
function drawNextVisualBoom() {
  if (!visualBoomBag.length) {
    const bag = [1, 2, 3, 4, 5];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    // Never allow back-to-back repeat across bag boundary
    if (bag[bag.length - 1] === lastCompleteVisualIdx) {
      [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
    }
    visualBoomBag = bag;
  }
  const next = visualBoomBag.pop();
  lastCompleteVisualIdx = next;
  return next;
}
const COMPLETE_BADGE_LABELS = {
  en: "✦ Activity Complete!",
  th: "✦ ทำกิจกรรมครบแล้ว!",
  zh: "✦ 活动已完成！",
  ar: "✦ اكتمل النشاط!"
};

// Randomized 5-style "AI Learning Sequence" 4-colour glowing end-boom (Blue, Turquoise, Orange, Yellow)
// paired with 5 randomized joyful Concert-Hall Orchestral endings ($0.00, composite-only GPU animations)
function celebrateActivityComplete({ silent = false, badgeText = null } = {}) {
  if (!silent) {
    soundEngine.ensureContext();
    soundEngine.playActivityComplete();
  }
  bgFx.sparkle("#facc15");

  const stageEl = document.getElementById("tabStage");
  if (!stageEl) return;

  const existing = document.getElementById("aiSeqCompleteOverlay");
  if (existing) existing.remove();

  // Mount on document.body aligned to #tabStage's exact rect so synchronous draw() innerHTML rewrites
  // inside activities (c_prac_form, d_prac_meaning, l_true_false, j_unscramble, k_gap_text, wordsearch, crossword)
  // NEVER wipe out the celebration glow!
  const rect = stageEl.getBoundingClientRect();
  const radius = getComputedStyle(stageEl).borderRadius || "24px";

  const overlay = document.createElement("div");
  overlay.id = "aiSeqCompleteOverlay";
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.cssText =
    `position:fixed;left:${Math.round(rect.left)}px;top:${Math.round(rect.top)}px;` +
    `width:${Math.round(rect.width)}px;height:${Math.round(rect.height)}px;border-radius:${radius};` +
    `pointer-events:none;overflow:hidden;z-index:60;`;

  const badge = document.createElement("div");
  const lang = state.studentLang || "en";
  badge.textContent = badgeText || COMPLETE_BADGE_LABELS[lang] || COMPLETE_BADGE_LABELS.en;
  badge.setAttribute("dir", "auto");
  badge.style.cssText =
    "position:absolute;top:14px;left:50%;transform:translateX(-50%) scale(0.92);padding:5px 16px;border-radius:9999px;" +
    "font-size:12px;font-weight:700;letter-spacing:0.04em;white-space:nowrap;color:#fef08a;" +
    "background:linear-gradient(90deg,rgba(56,189,248,0.34),rgba(45,212,191,0.34),rgba(251,146,60,0.36),rgba(250,204,21,0.40));" +
    "border:1px solid rgba(250,204,21,0.72);box-shadow:0 8px 26px rgba(0,0,0,0.45);opacity:0;will-change:transform,opacity;";
  overlay.appendChild(badge);
  document.body.appendChild(overlay);

  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  if (typeof badge.animate === "function") {
    badge.animate(
      [
        { transform: "translateX(-50%) scale(0.88)", opacity: 0 },
        { transform: "translateX(-50%) scale(1.03)", opacity: 1, offset: 0.14 },
        { transform: "translateX(-50%) scale(1)", opacity: 1, offset: 0.78 },
        { transform: "translateX(-50%) scale(0.96)", opacity: 0 }
      ],
      { duration: 2550, easing: "ease-out", fill: "forwards" }
    );
  } else {
    badge.style.opacity = "1";
  }

  if (!reducedMotion && typeof overlay.animate === "function") {
    const vis = drawNextVisualBoom();

    const mkLayer = (cssText) => {
      const d = document.createElement("div");
      d.style.cssText = `position:absolute;inset:0;pointer-events:none;opacity:0;will-change:transform,opacity;${cssText}`;
      overlay.appendChild(d);
      return d;
    };

    if (vis === 1) {
      // 1. Golden-Orange Supernova Bloom (unhurried warm sun burst expanding from center)
      const rad = mkLayer(
        "background:radial-gradient(circle at 50% 50%,rgba(250,204,21,0.62) 0%,rgba(251,146,60,0.46) 36%,rgba(251,146,60,0.18) 68%,transparent 100%);"
      );
      rad.animate(
        [
          { transform: "scale(0.24)", opacity: 0 },
          { transform: "scale(1.04)", opacity: 1, offset: 0.28 },
          { transform: "scale(1.22)", opacity: 0.82, offset: 0.62 },
          { transform: "scale(1.52)", opacity: 0 }
        ],
        { duration: 2450, easing: "cubic-bezier(0.16, 0.84, 0.44, 1)" }
      );
    } else if (vis === 2) {
      // 2. Diagonal 4-Colour Prism Curtain Sweep (lush slow Blue -> Turquoise -> Orange -> Yellow ribbon)
      const sweep = mkLayer(
        "background:linear-gradient(112deg,transparent 5%,rgba(56,189,248,0.55) 24%,rgba(45,212,191,0.58) 44%,rgba(251,146,60,0.58) 64%,rgba(250,204,21,0.62) 82%,transparent 96%);"
      );
      sweep.animate(
        [
          { transform: "translateX(-100%)", opacity: 0.35 },
          { transform: "translateX(-6%)", opacity: 1, offset: 0.38 },
          { transform: "translateX(22%)", opacity: 0.92, offset: 0.68 },
          { transform: "translateX(108%)", opacity: 0 }
        ],
        { duration: 2350, easing: "cubic-bezier(0.22, 0.78, 0.36, 1)" }
      );
    } else if (vis === 3) {
      // 3. Electric Blue & Turquoise Twin Shockwave Rings (lush unhurried double ripple)
      const r1 = mkLayer(
        "background:radial-gradient(circle at 50% 50%,transparent 36%,rgba(45,212,191,0.72) 47%,rgba(56,189,248,0.52) 55%,transparent 64%);"
      );
      const r2 = mkLayer(
        "background:radial-gradient(circle at 50% 50%,transparent 32%,rgba(56,189,248,0.72) 45%,rgba(45,212,191,0.50) 54%,transparent 64%);"
      );
      r1.animate(
        [
          { transform: "scale(0.2)", opacity: 0 },
          { transform: "scale(0.98)", opacity: 1, offset: 0.34 },
          { transform: "scale(1.88)", opacity: 0 }
        ],
        { duration: 2250, easing: "cubic-bezier(0.16, 0.84, 0.44, 1)" }
      );
      r2.animate(
        [
          { transform: "scale(0.18)", opacity: 0 },
          { transform: "scale(1.04)", opacity: 0.95, offset: 0.36 },
          { transform: "scale(2.08)", opacity: 0 }
        ],
        { duration: 2400, delay: 260, easing: "cubic-bezier(0.16, 0.84, 0.44, 1)" }
      );
    } else if (vis === 4) {
      // 4. Four-Corner AI Learning Sequence Spotlight Perimeter (slow breathing 4-colour corner aura)
      const corners = mkLayer(
        "border-radius:inherit;" +
        "background:" +
        "radial-gradient(circle at 0% 0%,rgba(56,189,248,0.62) 0%,transparent 44%)," +
        "radial-gradient(circle at 100% 0%,rgba(45,212,191,0.62) 0%,transparent 44%)," +
        "radial-gradient(circle at 100% 100%,rgba(251,146,60,0.62) 0%,transparent 44%)," +
        "radial-gradient(circle at 0% 100%,rgba(250,204,21,0.62) 0%,transparent 44%);" +
        "box-shadow:inset 0 0 0 3px rgba(250,204,21,0.85);"
      );
      corners.animate(
        [{ opacity: 0 }, { opacity: 1, offset: 0.22 }, { opacity: 0.92, offset: 0.70 }, { opacity: 0 }],
        { duration: 2600, easing: "ease-in-out" }
      );
    } else {
      // 5. Grand 4-Colour Rising Spark Shower (40 luminous Blue/Turquoise/Orange/Yellow orbs floating smoothly upward)
      const cols = ["#38bdf8", "#2dd4bf", "#fb923c", "#facc15"];
      for (let i = 0; i < 40; i++) {
        const dot = document.createElement("span");
        const sz = 6 + Math.random() * 8;
        const col = cols[i % cols.length];
        dot.style.cssText =
          `position:absolute;border-radius:9999px;pointer-events:none;will-change:transform,opacity;` +
          `width:${sz}px;height:${sz}px;left:${4 + Math.random() * 92}%;top:${48 + Math.random() * 48}%;` +
          `background:${col};box-shadow:0 0 14px ${col};`;
        overlay.appendChild(dot);
        const dx = (Math.random() - 0.5) * 95;
        const dy = -(120 + Math.random() * 210);
        dot.animate(
          [
            { transform: "translate(0,0) scale(0.35)", opacity: 0 },
            { transform: `translate(${dx * 0.42}px,${dy * 0.42}px) scale(1.25)`, opacity: 1, offset: 0.25 },
            { transform: `translate(${dx}px,${dy}px) scale(0.25)`, opacity: 0 }
          ],
          { duration: 2050 + Math.random() * 580, easing: "cubic-bezier(0.16, 0.84, 0.44, 1)", fill: "forwards" }
        );
      }
    }
  }

  setTimeout(() => {
    if (overlay.parentNode) overlay.remove();
  }, 2750);
}

function openTab(tabId, { fromBoot = false } = {}) {
  const tabObj = state.activeTabs.find((t) => t.id === tabId) || state.activeTabs[0];
  if (!tabObj) return;
  if (isA0Lesson() && !fromBoot && !isTabUnlocked(tabObj.id)) {
    triggerA0SequenceNudge();
    return;
  }
  if (state.cleanupFn) { try { state.cleanupFn(); } catch (_) {} state.cleanupFn = null; }
  state.tabRenderToken += 1;
  if (state.postCompleteTimer) { clearTimeout(state.postCompleteTimer); state.postCompleteTimer = null; }
  const oldFx = document.getElementById("aiSeqCompleteOverlay");
  if (oldFx) oldFx.remove();
  state.navInterceptor = null;
  soundEngine.stopSpeech();

  const prevStage = state.currentStage;
  const prevIdx = state.activeTabId ? state.activeTabs.findIndex((t) => t.id === state.activeTabId) : -1;
  const nextIdx = state.activeTabs.findIndex((t) => t.id === tabObj.id);
  let jumpedAhead = false;
  if (!fromBoot && prevIdx >= 0 && nextIdx >= 0 && nextIdx !== prevIdx) {
    if (nextIdx === prevIdx + 1 || state.visited.has(tabObj.id) || nextIdx < prevIdx) {
      state.sequentialMoves += 1;
    } else {
      state.outOfOrderMoves += 1;
      jumpedAhead = true;
    }
    state.sequentialConformityPct = computeSequentialConformityPct({
      sequentialMoves: state.sequentialMoves,
      outOfOrderMoves: state.outOfOrderMoves
    });
  }

  state.activeTabId = tabObj.id;
  state.currentStage = tabObj.stage;
  state.visited.add(tabObj.id);
  saveProgressToSessionStorage();
  const tabIdx = nextIdx;
  if (tabIdx >= 0) {
    state.maxUnlockedIdx = Math.max(state.maxUnlockedIdx, Math.min(state.activeTabs.length - 1, tabIdx + 1));
  }

  const stageChangedForward = !fromBoot && !jumpedAhead && Boolean(prevStage) && tabObj.stage !== prevStage && nextIdx > prevIdx;
  if (!fromBoot && prevStage && tabObj.stage !== prevStage) {
    soundEngine.playStageMotif(tabObj.stage);
    sendCheckpoint();
  }
  if (jumpedAhead) {
    triggerSequenceJumpWarning(prevIdx);
  }

  const stageEl = document.getElementById("tabStage");
  stageEl.className = tabObj.id === "first"
    ? "main-stage-area flex-1 rounded-3xl p-0 relative overflow-hidden shadow-2xl"
    : "main-stage-area flex-1 rounded-3xl p-1.5 sm:p-2.5 pb-6 relative";
  renderNavigation();
  if (allRenderers[tabObj.id]) allRenderers[tabObj.id]();
  syncStudentGuideContext({ suppressAutoSpeak: jumpedAhead });

  // Fire the 4-colour AI Learning Sequence Rainbow Boom when completing a stage and stepping cleanly into the next stage!
  if (stageChangedForward) {
    if (!state.celebratedStages) state.celebratedStages = new Set();
    if (!state.celebratedStages.has(prevStage)) {
      state.celebratedStages.add(prevStage);
      const ui = getShellUi();
      const prevStageTitle = ui.stages?.[prevStage] || STAGE_META.find((s) => s.id === prevStage)?.title || "Stage";
      requestAnimationFrame(() => {
        celebrateActivityComplete({ silent: true, badgeText: `✦ ${prevStageTitle} Complete!` });
      });
    }
  }
}

document.getElementById("prevTabBtn").onclick = () => {
  if (state.navInterceptor?.canPrev?.()) {
    state.navInterceptor.prev();
    renderNavigation();
    return;
  }
  const idx = state.activeTabs.findIndex((t) => t.id === state.activeTabId);
  if (idx > 0) { soundEngine.playTap(); openTab(state.activeTabs[idx - 1].id); }
};
document.getElementById("nextTabBtn").onclick = () => {
  if (state.navInterceptor?.canNext?.()) {
    state.navInterceptor.next();
    renderNavigation();
    return;
  }
  const idx = state.activeTabs.findIndex((t) => t.id === state.activeTabId);
  soundEngine.playTap();
  openTab(state.activeTabs[(idx + 1) % state.activeTabs.length].id);
};

// --- Boot: Load Lesson Payload From Edge CDN ---
async function boot() {
  const { lessonId, v, ct, roster } = parseLessonId();
  if (!lessonId) {
    document.getElementById("tabStage").innerHTML = `<div class="p-16 text-center text-sm text-slate-300">Missing lesson ID in URL. Open a lesson via <code>/session/&lt;lessonId&gt;</code>.</div>`;
    return;
  }
  state.lessonId = lessonId;
  state.isRosterLesson = Boolean(roster || ct);

  const ctStorageKey = `aiLearning_ct_${lessonId}`;
  if (ct) {
    state.classroomToken = ct;
    try { sessionStorage.setItem(ctStorageKey, ct); } catch (_) {}
  } else {
    try {
      const savedCt = sessionStorage.getItem(ctStorageKey);
      if (savedCt) state.classroomToken = savedCt;
    } catch (_) {}
  }
  updateSubmitButtonUi();
  maybeShowRosterSignUpPrompt();

  try {
    getRuntimeFlags().then((flags) => applyFlagDrivenVisibility(flags)).catch(() => {});
    emitTelemetryEvent("session_boot", { lessonId });
    let loadedPayload = null;
    const isStarterSlug = /^starter_(a0|a1|a2|b1|b2|c1|c2)$/i.test(lessonId);
    const isPublicLibSlug = /^lib_[a-z0-9_]+_(a0|a1|a2|b1|b2|c1|c2)$/i.test(lessonId);
    if (isStarterSlug) {
      try {
        const starterRes = await fetch("/assets/cdn/starter_library.json");
        if (starterRes.ok) {
          const starterJson = await starterRes.json();
          loadedPayload = starterJson?.lessons?.[lessonId.toLowerCase()] || null;
        }
      } catch (_) {}
    } else if (isPublicLibSlug) {
      try {
        const libRes = await fetch(`/assets/cdn/library/${encodeURIComponent(lessonId.toLowerCase())}.json`);
        if (libRes.ok) {
          loadedPayload = await libRes.json();
        }
      } catch (_) {}
    }
    if (!loadedPayload) {
      const apiUrl = `/api/lesson-payload/${encodeURIComponent(lessonId)}${v ? `?v=${encodeURIComponent(v)}` : ""}`;
      const res = await fetch(apiUrl);
      if (!res.ok) throw new Error(`Lesson not found (HTTP ${res.status})`);
      loadedPayload = await res.json();
    }
    state.payload = loadedPayload;
    // Disambiguate English heteronyms (e.g. "read" /riːd/ vs /rɛd/, "live", "lead", "wind", "tear", "bow", "close")
    // using the exact in-context IPA-synthesized syllable MP3 when available!
    const HETERONYM_WORDS = new Set(["read", "lead", "live", "wind", "tear", "bow", "close", "row", "bass"]);
    for (const v of state.payload.vocabulary || []) {
      const wLow = String(v?.word || "").trim().toLowerCase();
      const syl0Url = v?.syllableTree?.length === 1 ? v.syllableTree[0]?.audioUrl : null;
      if (HETERONYM_WORDS.has(wLow) && syl0Url) {
        v.audioUrl = syl0Url;
      }
    }
    soundEngine.preloadLessonAudio(state.payload);

    document.title = `${state.payload.TITLE || "Lesson"} — AI Learning`;
    document.getElementById("lessonTitleHdr").textContent = state.payload.TITLE || "Lesson";
    const cefrLvl = String(state.payload.CEFR_LEVEL || "B1").toUpperCase();
    const CEFR_DESC = {
      A0: "Pre-Beginner (first words & simple everyday phrases)",
      A1: "Beginner (everyday expressions & basic sentences)",
      A2: "Elementary (routine topics & simple conversations)",
      B1: "Intermediate (independent everyday communication)",
      B2: "Upper-Intermediate (fluent, detailed discussion)",
      C1: "Advanced (nuanced academic & professional English)",
      C2: "Proficiency (near-native mastery)"
    };
    const cefrBadgeEl = document.getElementById("lessonCefrBadge");
    if (cefrBadgeEl) {
      cefrBadgeEl.innerHTML = `<abbr title="Common European Framework of Reference for Languages — ${CEFR_DESC[cefrLvl] || cefrLvl}" class="no-underline cursor-help">CEFR ${esc(cefrLvl)}</abbr>`;
    }
    document.getElementById("lessonSubtitleHdr").textContent = `${state.payload.THEME || ""} · ${state.payload.learningPointName || ""}`;
    applyCefrMarbleTheme(state.payload.CEFR_LEVEL || "B1");

    const enabledSet = new Set(state.payload.enabledTabs || ALL_TAB_DEFS.map((t) => t.id));
    if (String(state.payload.CEFR_LEVEL || "").toUpperCase() === "A0") {
      enabledSet.delete("a_form");
      enabledSet.delete("d_prac_meaning");
    }
    if (state.payload.advancedAi?.enabled && state.payload.advancedAi?.chatbotEnabled) enabledSet.add("ai_chat");
    else enabledSet.delete("ai_chat");
    if (state.payload.advancedAi?.enabled && state.payload.advancedAi?.acousticQuizEnabled) enabledSet.add("acoustic_quiz");
    else enabledSet.delete("acoustic_quiz");

    state.activeTabs = ALL_TAB_DEFS.filter((t) => enabledSet.has(t.id));
    if (!state.activeTabs.length) state.activeTabs = [ALL_TAB_DEFS[0]];
    state.maxUnlockedIdx = isA0Lesson() ? Math.min(1, state.activeTabs.length - 1) : Math.max(0, state.activeTabs.length - 1);
    updateSubmitButtonUi();
    syncStudentGuideContext();

    const rendererCtx = {
      payload: state.payload,
      stageEl: document.getElementById("tabStage"),
      bgFx,
      recordScore,
      registerCleanup: (fn) => { state.cleanupFn = fn; },
      registerNavInterceptor: (interceptor) => { state.navInterceptor = interceptor || null; renderNavigation(); },
      refreshNav: () => renderNavigation(),
      celebrateActivityComplete,
      markDiscoverCompleted,
      markActivityCompleted,
      finishExerciseWithReplay,
      getRoomSeed: (salt) => (state.roomCode ? `${state.lessonId}_${state.roomCode}_${salt}` : null),
      getStudentUser: () => state.studentUser,
      onRoomScore: (score) => { if (state.roomCode) roomSync.updateSelf(score); }
    };

    allRenderers = {
      ...createCoreRenderers(rendererCtx),
      ...createGameRenderers(rendererCtx)
    };

    const restoredTabId = restoreProgressFromSessionStorage(lessonId);
    const initialTabId = restoredTabId && state.activeTabs.some((t) => t.id === restoredTabId)
      ? restoredTabId
      : state.activeTabs[0].id;
    updateSubmitButtonUi();
    openTab(initialTabId, { fromBoot: true });
  } catch (err) {
    document.getElementById("tabStage").innerHTML = `<div class="p-16 text-center text-sm text-rose-300">Could not load lesson: ${esc(err.message)}</div>`;
  }
}

boot();
