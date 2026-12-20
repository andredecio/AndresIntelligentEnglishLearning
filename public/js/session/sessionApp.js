// public/js/session/sessionApp.js
// Master Layer 3 Dynamic Lesson Web App Orchestrator (/session/<lessonId>)
// Loads versioned student-safe JSON from Firebase Hosting CDN (/api/lesson-payload/<lessonId>)
// with 0 Firestore reads on cache hits!

import { auth, functions, signInWithGoogle, signOutCurrentUser } from "../../firebase-services.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-auth.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";
import { soundEngine } from "../soundEngine.js?v=perf9";
import { createTwilightBackdrop } from "./bgCanvas.js?v=perf2";
import { GroupRoomSync, randomRoomCode } from "./roomSync.js";
import { createCoreRenderers, esc } from "./tabsCore.js?v=vocab24";
import { createGameRenderers } from "./tabsGames.js?v=vocab29";
import { bindStudentHelpButton, setStudentGuideContext } from "./studentGuideBridge.js?v=stuguide10";

const STUDENT_LANG_KEY = "aiLearning_studentLang";
const STU_LOCALE_KEY = "aiLearning_stuGuideLocale";

function normalizeStudentLang(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s.startsWith("th")) return "th";
  if (s.startsWith("zh") || s.startsWith("cmn")) return "zh";
  if (s.startsWith("ar")) return "ar";
  return "en";
}

function localeForStudentLang(code) {
  if (code === "th") return "th-TH";
  if (code === "zh") return "cmn-CN";
  if (code === "ar") return "ar-XA";
  return "en-GB";
}

// 3-step detection cascade: (1) explicit manual choice, (2) signed-in profile, (3) browser language + timezone fallback
function resolveInitialStudentLang(profileLang = null) {
  try {
    const manual = localStorage.getItem(STUDENT_LANG_KEY);
    if (manual && /^(en|th|zh|ar)$/i.test(manual)) return manual.toLowerCase();
  } catch (_) {}
  if (profileLang) return normalizeStudentLang(profileLang);
  try {
    const langs = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ""];
    for (const l of langs) {
      const low = String(l || "").toLowerCase();
      if (low.startsWith("th")) return "th";
      if (low.startsWith("zh") || low.startsWith("cmn")) return "zh";
      if (low.startsWith("ar")) return "ar";
      if (low.startsWith("en")) return "en";
    }
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (/Bangkok/i.test(tz)) return "th";
    if (/Shanghai|Chongqing|Urumqi|Harbin|Hong_Kong|Macau|Taipei/i.test(tz)) return "zh";
    if (/Riyadh|Dubai|Cairo|Kuwait|Qatar|Bahrain|Muscat|Amman|Beirut|Baghdad|Casablanca|Tunis|Algiers/i.test(tz)) return "ar";
  } catch (_) {}
  return "en";
}

// Localized Student Lesson Shell UI (header pills, 4 stage pills, 22 activity sub-tab pills, footer buttons)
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
    submitting: "Submitting…",
    gradeLocked: (pct) => `✓ Grade Locked (${pct}%)`,
    progressToSubmit: (done, total) => `Progress ${done}/${total} (75% to submit)`,
    submitScore: (pct) => `Submit Score (<span id="liveScorePct">${pct}%</span>)`,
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
  },
  th: {
    signIn: "เข้าสู่ระบบ (Google)",
    solo: "เรียนเดี่ยว",
    roomPrefix: "ห้อง",
    projector: "🖥️ โปรเจกเตอร์",
    voiceSound: "เสียงและคำบรรยาย",
    sound: "เสียง",
    help: "ช่วยเหลือ",
    journey: "ความคืบหน้า",
    pages: "หน้า",
    prev: "← ก่อนหน้า",
    next: "ถัดไป →",
    restart: "เริ่มใหม่ ↺",
    submitting: "กำลังส่ง…",
    gradeLocked: (pct) => `✓ บันทึกคะแนนแล้ว (${pct}%)`,
    progressToSubmit: (done, total) => `ทำแล้ว ${done}/${total} (75% เพื่อส่ง)`,
    submitScore: (pct) => `ส่งคะแนน (<span id="liveScorePct">${pct}%</span>)`,
    stages: {
      evocation: "1. ยินดีต้อนรับ",
      intake: "2. เรียนรู้",
      consolidation: "3. ฝึกฝนและเกม",
      expansion: "4. พูดและสร้างสรรค์"
    },
    tabs: {
      first: "ยินดีต้อนรับ",
      a_form: "โครงสร้าง",
      b_meaning: "ความหมาย",
      transform: "แปลงประโยค",
      c_prac_form: "ฝึกโครงสร้าง",
      d_prac_meaning: "ฝึกความหมาย",
      e_reading: "อ่านเรื่อง / คลิป",
      f_listening: "ฝึกฟัง",
      g_comp: "ความเข้าใจ",
      h_quiz: "แบบทดสอบ",
      i_gap_sent: "เติมคำในประโยค",
      j_unscramble: "เรียงประโยค",
      k_gap_text: "เติมคำในบทความ",
      l_true_false: "จริง / เท็จ",
      n_flashcards: "คำศัพท์",
      o_img_match: "จับคู่ภาพคำศัพท์",
      p_wordsearch: "ค้นหาคำศัพท์",
      q_crossword: "อักษรไขว้",
      r_cipher: "ทายคำกู้ภัย",
      m_wheel: "วงล้อคำถาม",
      ai_chat: "แชตเอไอ",
      acoustic_quiz: "ทดสอบการพูด"
    }
  },
  zh: {
    signIn: "Google 登录",
    solo: "单人",
    roomPrefix: "房间",
    projector: "🖥️ 投影模式",
    voiceSound: "语音与音效",
    sound: "音效",
    help: "帮助",
    journey: "学习进度",
    pages: "页",
    prev: "← 上一步",
    next: "下一步 →",
    restart: "重新开始 ↺",
    submitting: "提交中…",
    gradeLocked: (pct) => `✓ 成绩已锁定 (${pct}%)`,
    progressToSubmit: (done, total) => `进度 ${done}/${total} (满75%可提交)`,
    submitScore: (pct) => `提交成绩 (<span id="liveScorePct">${pct}%</span>)`,
    stages: {
      evocation: "1. 欢迎导入",
      intake: "2. 探索规律",
      consolidation: "3. 练习与游戏",
      expansion: "4. 口语与拓展"
    },
    tabs: {
      first: "欢迎",
      a_form: "句型结构",
      b_meaning: "核心语义",
      transform: "句型变换",
      c_prac_form: "结构练习",
      d_prac_meaning: "语义分类",
      e_reading: "阅读 / 视频",
      f_listening: "听力",
      g_comp: "阅读理解",
      h_quiz: "小测验",
      i_gap_sent: "句子填空",
      j_unscramble: "连词成句",
      k_gap_text: "短文填空",
      l_true_false: "判断题",
      n_flashcards: "词汇卡",
      o_img_match: "灯笼配对",
      p_wordsearch: "星图找词",
      q_crossword: "填字游戏",
      r_cipher: "水桶猜词",
      m_wheel: "问题转盘",
      ai_chat: "AI 对话",
      acoustic_quiz: "口语评测"
    }
  },
  ar: {
    signIn: "تسجيل الدخول (Google)",
    solo: "فردي",
    roomPrefix: "غرفة",
    projector: "🖥️ العرض",
    voiceSound: "الصوت والنطق",
    sound: "الصوت",
    help: "مساعدة",
    journey: "التقدم",
    pages: "صفحات",
    prev: "← السابق",
    next: "التالي →",
    restart: "إعادة ↺",
    submitting: "جارٍ الإرسال…",
    gradeLocked: (pct) => `✓ تم حفظ الدرجة (${pct}%)`,
    progressToSubmit: (done, total) => `التقدم ${done}/${total} (75% للإرسال)`,
    submitScore: (pct) => `إرسال الدرجة (<span id="liveScorePct">${pct}%</span>)`,
    stages: {
      evocation: "1. مرحباً",
      intake: "2. اكتشف",
      consolidation: "3. تدريب وألعاب",
      expansion: "4. تحدث وأبدع"
    },
    tabs: {
      first: "الترحيب",
      a_form: "التركيب",
      b_meaning: "المعنى",
      transform: "التحويل",
      c_prac_form: "تدريب التركيب",
      d_prac_meaning: "تدريب المعنى",
      e_reading: "القراءة / المقاطع",
      f_listening: "الاستماع",
      g_comp: "الفهم",
      h_quiz: "اختبار",
      i_gap_sent: "إكمال الجمل",
      j_unscramble: "ترتيب الجمل",
      k_gap_text: "ملء الفراغات",
      l_true_false: "صح / خطأ",
      n_flashcards: "المفردات",
      o_img_match: "فوانيس الكلمات",
      p_wordsearch: "البحث عن الكلمات",
      q_crossword: "كلمات متقاطعة",
      r_cipher: "تخمين الكلمة",
      m_wheel: "عجلة الأسئلة",
      ai_chat: "محادثة ذكية",
      acoustic_quiz: "اختبار النطق"
    }
  }
};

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
  { id: "h_quiz", stage: "consolidation", label: "Quiz", spec: "MCQ & Inline Dropdowns" },
  { id: "i_gap_sent", stage: "consolidation", label: "Gap Sentences", spec: "Bridge Builder" },
  { id: "j_unscramble", stage: "consolidation", label: "Unscramble", spec: "Kinetic Word Tiles" },
  { id: "k_gap_text", stage: "consolidation", label: "Gap-fill Text", spec: "Illuminated Passage" },
  { id: "l_true_false", stage: "consolidation", label: "True / False", spec: "Luminous Dual Orbs" },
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
  { id: "evocation", title: "1. Welcome", sub: "Introduction", colorCls: "text-sky-300" },
  { id: "intake", title: "2. Discover", sub: "Form & Meaning", colorCls: "text-teal-300" },
  { id: "consolidation", title: "3. Practice & Games", sub: "Activities", colorCls: "text-orange-300" },
  { id: "expansion", title: "4. Speak & Create", sub: "Discussion & Voice", colorCls: "text-yellow-300" }
];

const SCORABLE_TABS = new Set([
  "c_prac_form",
  "d_prac_meaning",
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
  if (lvl === "A1" || lvl === "A2") {
    layer.style.backgroundImage = 'url("/assets/marble-abyssal-teal-mist.jpg")';
    layer.style.opacity = "0.32";
  } else if (lvl === "C1" || lvl === "C2") {
    layer.style.backgroundImage = 'url("/assets/marble-black-gold-prestige.jpg")';
    layer.style.opacity = "0.30";
  } else {
    layer.style.backgroundImage = 'url("/assets/marble-electric-cobalt-veins.jpg")';
    layer.style.opacity = "0.28";
  }
}

const bgFx = createTwilightBackdrop(document.getElementById("bgCanvas"));

const state = {
  lessonId: null,
  payload: null,
  activeTabs: [],
  activeTabId: null,
  visited: new Set(),
  cleanupFn: null,
  studentUser: null,
  roomCode: null,
  classroomToken: null,
  officialScoreLocked: false,
  officialFirstScore: null,
  submittingGrade: false,
  scores: new Map(), // key: `${tabId}:${itemIdx}` -> 0..100 (first-attempt weighted!)
  itemAttempts: new Map() // key: `${tabId}:${itemIdx}` -> { wrongCount, solved, hintUsed, revealed, score }
};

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
  const qId = params.get("lessonId");
  if (qId) return { lessonId: qId.trim(), v: params.get("v"), ct };
  const parts = window.location.pathname.split("/").filter(Boolean);
  const sIdx = parts.indexOf("session");
  if (sIdx >= 0 && parts[sIdx + 1]) {
    return { lessonId: parts[sIdx + 1].trim(), v: params.get("v"), ct };
  }
  return { lessonId: null, v: null, ct };
}

function computeCompletionStats() {
  const scorableEnabled = state.activeTabs.filter((t) => SCORABLE_TABS.has(t.id));
  const totalCount = scorableEnabled.length;
  if (totalCount === 0) {
    return { doneCount: 0, totalCount: 0, completedPct: 100 };
  }
  const scoredTabs = new Set();
  for (const key of state.scores.keys()) {
    const tabId = String(key).split(":")[0];
    if (SCORABLE_TABS.has(tabId)) scoredTabs.add(tabId);
  }
  let doneCount = 0;
  for (const t of scorableEnabled) {
    if (scoredTabs.has(t.id)) doneCount++;
  }
  const completedPct = Math.round((doneCount / totalCount) * 100);
  return { doneCount, totalCount, completedPct };
}

function computeLiveScorePct() {
  if (state.scores.size === 0) return 0;
  let total = 0;
  for (const val of state.scores.values()) total += val;
  return Math.round(total / state.scores.size);
}

function computeSkillBreakdown() {
  const buckets = {
    grammar: { tabs: new Set(["c_prac_form", "d_prac_meaning", "j_unscramble", "h_quiz"]), vals: [] },
    reading: { tabs: new Set(["g_comp", "k_gap_text", "l_true_false"]), vals: [] },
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
 * Anti-click-spam attempt-decay grading engine:
 * - 1st try right: 100%
 * - 1 wrong click, then right: 50%
 * - 2+ wrong clicks, then right: 20%
 * - 50/50 Hint / Reveal Letter used: capped at 50%
 * - Show Answer used: 0%
 */
function recordScore(tabId, itemIdx, isCorrect, _totalItems, explicitPct = null, meta = {}) {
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
    const base = entry.wrongCount === 0 ? 100 : entry.wrongCount === 1 ? 50 : 20;
    entry.score = entry.revealed ? 0 : entry.hintUsed ? Math.min(base, 50) : base;
  }

  state.itemAttempts.set(key, entry);
  state.scores.set(key, entry.score);
  updateSubmitButtonUi();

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

// --- Global Word, Syllable & Phoneme Inspector ---
const wordPopover = document.getElementById("wordPopover");
let popVocab = null;
let popActiveSylIdx = -1;
let popSylSeqTimer = null;

function clearSylSeq() {
  if (popSylSeqTimer) {
    clearTimeout(popSylSeqTimer);
    popSylSeqTimer = null;
  }
}

function renderPopPhonemes(syl) {
  const tray = document.getElementById("popPhonemesTray");
  const heading = document.getElementById("popPhonemesHeading");
  const row = document.getElementById("popPhonemesRow");
  const detail = document.getElementById("popPhonemeDetail");
  const replayBtn = document.getElementById("popReplaySylBtn");

  const phonemes = Array.isArray(syl?.phonemes) ? syl.phonemes : [];
  if (!syl || !phonemes.length) {
    tray.classList.add("hidden");
    return;
  }

  tray.classList.remove("hidden");
  heading.innerHTML = `<span class="uppercase">Phonemes in</span> <span class="ipa-font normal-case text-sm text-amber-100 font-bold tracking-normal">“${esc(syl.ipa)}”</span> <span class="uppercase">&middot; Tap Each Sound</span>`;
  detail.classList.add("hidden");
  detail.innerHTML = "";
  replayBtn.onclick = () => {
    soundEngine.ensureContext();
    soundEngine.playAudioOrSpeak(syl.audioUrl || null, syl.ipa);
  };

  row.innerHTML = phonemes
    .map(
      (ph, pi) => `
      <button type="button" data-phidx="${pi}" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-bold border border-amber-300/45 bg-amber-500/18 hover:bg-amber-500/35 text-amber-100 transition cursor-pointer">
        <span class="text-xs opacity-80">🔊</span>
        <span>${esc(ph.symbol || ph.id)}</span>
      </button>
    `
    )
    .join("");

  row.querySelectorAll("[data-phidx]").forEach((btn) => {
    btn.onclick = () => {
      const ph = phonemes[Number(btn.dataset.phidx)];
      if (!ph) return;
      soundEngine.ensureContext();
      row.querySelectorAll("[data-phidx]").forEach((b) => {
        b.classList.remove("ring-2", "ring-amber-300", "bg-amber-500/45", "text-white");
      });
      btn.classList.add("ring-2", "ring-amber-300", "bg-amber-500/45", "text-white");
      if (ph.audioUrl) {
        soundEngine.playAudioOrSpeak(ph.audioUrl, ph.symbol || ph.id);
      } else {
        soundEngine.playTap();
      }
      const cleanTitle = String(ph.title || ph.symbol || "").replace(/^[a-zæɑɒɔəɛɜɪʊʌθðʃʒŋɡːʳ]+\s*-\s*/i, "");
      detail.innerHTML = `<strong class="text-amber-300">${esc(ph.symbol || ph.id)}</strong>${ph.category ? ` <span class="text-slate-400">&middot; ${esc(ph.category)}</span>` : ""}${cleanTitle && cleanTitle !== ph.symbol ? ` — ${esc(cleanTitle)}` : ""}`;
      detail.classList.remove("hidden");
    };
  });
}

function renderPopSyllables(v) {
  clearSylSeq();
  const sec = document.getElementById("popSyllablesSection");
  const row = document.getElementById("popSyllablesRow");
  const tray = document.getElementById("popPhonemesTray");
  const playAllBtn = document.getElementById("popPlayAllSylBtn");
  const tree = Array.isArray(v?.syllableTree) ? v.syllableTree : [];

  popActiveSylIdx = -1;
  tray.classList.add("hidden");

  if (!tree.length) {
    sec.classList.add("hidden");
    row.innerHTML = "";
    return;
  }

  sec.classList.remove("hidden");
  row.innerHTML = tree
    .map(
      (syl, idx) => `
      ${idx > 0 ? `<span class="text-teal-300/50 font-bold select-none">&middot;</span>` : ""}
      <button type="button" data-sylidx="${idx}" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-bold border border-teal-300/45 bg-teal-500/20 hover:bg-teal-500/38 text-teal-100 transition cursor-pointer">
        <span class="text-xs opacity-85">🔊</span>
        <span>${esc(syl.ipa)}</span>
      </button>
    `
    )
    .join("");

  const selectSyllable = (idx, playAudio = true) => {
    const syl = tree[idx];
    if (!syl) return;
    popActiveSylIdx = idx;
    row.querySelectorAll("[data-sylidx]").forEach((b) => {
      const isAct = Number(b.dataset.sylidx) === idx;
      b.classList.toggle("ring-2", isAct);
      b.classList.toggle("ring-teal-300", isAct);
      b.classList.toggle("bg-teal-500/45", isAct);
      b.classList.toggle("text-white", isAct);
    });
    if (playAudio) {
      soundEngine.ensureContext();
      soundEngine.playAudioOrSpeak(syl.audioUrl || null, syl.ipa);
    }
    renderPopPhonemes(syl);
  };

  row.querySelectorAll("[data-sylidx]").forEach((btn) => {
    btn.onclick = () => {
      clearSylSeq();
      selectSyllable(Number(btn.dataset.sylidx), true);
    };
  });

  playAllBtn.onclick = () => {
    clearSylSeq();
    let i = 0;
    const stepNext = () => {
      if (i >= tree.length) return;
      selectSyllable(i, true);
      i++;
      if (i < tree.length) {
        popSylSeqTimer = setTimeout(stepNext, 780);
      }
    };
    stepNext();
  };
}

function openWordInspector(wordStr) {
  const v = (state.payload?.vocabulary || []).find((x) => x.word.toLowerCase() === String(wordStr || "").toLowerCase());
  if (!v) return;
  popVocab = v;
  document.getElementById("popArt").innerHTML = v.imageUrl
    ? `<img src="${esc(v.imageUrl)}" alt="${esc(v.word)}" class="w-full h-full object-cover" />`
    : `<span class="text-2xl">◈</span>`;
  document.getElementById("popWord").textContent = v.word;
  const cleanIpa = String(v.ipa || "").replace(/^\/+|\/+$/g, "").trim();
  document.getElementById("popIpa").textContent = cleanIpa;
  const posEl = document.getElementById("popPos");
  posEl.textContent = v.pos || "";
  posEl.classList.toggle("hidden", !v.pos);
  document.getElementById("popDef").textContent = v.definition || "";
  document.getElementById("popExample").innerHTML = v.sentence
    ? `<strong class="text-sky-300">Example:</strong> ${esc(v.sentence).replace("_____", `<span class="text-white font-bold underline">${esc(v.word)}</span>`)}`
    : "";
  renderPopSyllables(v);
  wordPopover.classList.remove("hidden");
  wordPopover.classList.add("flex");
  soundEngine.ensureContext();
  soundEngine.preloadWordTree(v);
  soundEngine.playAudioOrSpeak(v.audioUrl || null, v.word);
}
const closePop = () => { clearSylSeq(); wordPopover.classList.add("hidden"); wordPopover.classList.remove("flex"); };
document.getElementById("closePopoverBtn").onclick = closePop;
wordPopover.onclick = (e) => { if (e.target === wordPopover) closePop(); };
document.getElementById("popSpeakBtn").onclick = () => popVocab && soundEngine.playAudioOrSpeak(popVocab.audioUrl || null, popVocab.word);
document.getElementById("popSlowBtn").onclick = () => popVocab && soundEngine.playAudioOrSpeak(popVocab.audioUrl || null, popVocab.word, { slow: true });
document.addEventListener("click", (e) => {
  const hit = e.target.closest("[data-vocab]");
  if (hit) { e.stopPropagation(); openWordInspector(hit.dataset.vocab); }
});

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
  const autoOpt = document.createElement("option");
  autoOpt.value = "__auto_gb_female__";
  autoOpt.textContent = "✦ Auto-Rotate British Female Voices (Random)";
  if (selected === "__auto_gb_female__") autoOpt.selected = true;
  voiceSel.appendChild(autoOpt);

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

function syncStudentGuideContext() {
  const tabId = state.activeTabId || state.activeTabs[0]?.id || "first";
  const hasReadingVideo = Boolean(state.payload?.youtubeVideoId || state.payload?.lessonVideoUrl);
  const isVideoTab =
    tabId === "first" ||
    tabId === "r_cipher" ||
    (tabId === "e_reading" && hasReadingVideo);

  setStudentGuideContext({
    lessonId: state.lessonId,
    tabId,
    isClassroomAssignment: Boolean(state.classroomToken),
    advancedAiEnabled: Boolean(state.payload?.advancedAi?.enabled),
    isVideoTab,
    isSignedIn: Boolean(state.studentUser),
    lang: state.studentLang || resolveInitialStudentLang()
  });
}

function applyStudentShellLanguage() {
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

// Wire compact 🌐 Language Dropdown (single source of truth for Help Guide + localized navigation pills)
const studentLangSelect = document.getElementById("studentLangSelect");
state.studentLang = resolveInitialStudentLang();
if (studentLangSelect) {
  studentLangSelect.value = state.studentLang;
  studentLangSelect.addEventListener("change", () => {
    const nextLang = normalizeStudentLang(studentLangSelect.value);
    state.studentLang = nextLang;
    try {
      localStorage.setItem(STUDENT_LANG_KEY, nextLang);
      localStorage.setItem(STU_LOCALE_KEY, localeForStudentLang(nextLang));
    } catch (_) {}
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
  if (!state.classroomToken || !state.studentUser) {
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
    submitBtn.textContent = ui.gradeLocked(state.officialFirstScore);
    return;
  }

  const { doneCount, totalCount, completedPct } = computeCompletionStats();
  if (completedPct < 75) {
    submitBtn.classList.add("text-amber-200", "border-amber-400/45", "bg-amber-500/15");
    submitBtn.textContent = ui.progressToSubmit(doneCount, totalCount);
  } else {
    submitBtn.classList.add("text-emerald-100", "border-emerald-400/80", "bg-emerald-500/30");
    submitBtn.innerHTML = ui.submitScore(computeLiveScorePct());
  }
}

onAuthStateChanged(auth, (user) => {
  state.studentUser = user && !user.isAnonymous ? user : null;
  if (state.studentUser) {
    authBtn.textContent = state.studentUser.displayName || state.studentUser.email || "Signed In";
  } else {
    authBtn.textContent = getShellUi().signIn;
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

async function submitScoreToClassroom({ autoSubmitted = false } = {}) {
  if (!state.studentUser || !state.lessonId || state.submittingGrade) return;

  if (state.officialScoreLocked) {
    if (!autoSubmitted) {
      showSessionToast(
        `Practice Replay mode — your official 1st-attempt grade (${state.officialFirstScore}%) is already locked.`
      );
    }
    return;
  }

  const { doneCount, totalCount, completedPct } = computeCompletionStats();
  if (!autoSubmitted && completedPct < 75) {
    const neededFor75 = Math.ceil(totalCount * 0.75);
    const remaining = Math.max(1, neededFor75 - doneCount);
    showSessionToast(
      `Complete ${remaining} more ${remaining === 1 ? "activity" : "activities"} (${doneCount}/${totalCount} done) to reach 75% and submit your score.`
    );
    return;
  }

  const pct = computeLiveScorePct();
  state.submittingGrade = true;
  updateSubmitButtonUi();

  try {
    const fn = httpsCallable(functions, "submitLessonGradeToClassroom", { timeout: 120000 });
    const res = await fn({
      lessonId: state.lessonId,
      classroomToken: state.classroomToken || null,
      autoGradedScorePct: pct,
      tabScores: Object.fromEntries(state.scores),
      skillBreakdown: computeSkillBreakdown(),
      completedPct,
      autoSubmitted: Boolean(autoSubmitted)
    });

    const data = res.data || {};
    const officialScore =
      typeof data.officialFirstScore === "number"
        ? data.officialFirstScore
        : typeof data.combinedScore === "number"
          ? data.combinedScore
          : pct;

    state.officialScoreLocked = true;
    state.officialFirstScore = officialScore;

    if (data.alreadyLocked) {
      showSessionToast(
        data.classroomNote || `Practice Replay — your official 1st-attempt grade (${officialScore}%) is locked.`
      );
    } else {
      soundEngine.playCelebration();
      bgFx.sparkle("#34d399");
      if (autoSubmitted) {
        showSessionToast(
          data.classroomSynced
            ? `All activities complete! Grade (${officialScore}%) auto-submitted and synced to Google Classroom.`
            : `All activities complete! Grade (${officialScore}%) locked. ${data.classroomNote || "Saved to teacher report."}`
        );
      } else {
        showSessionToast(
          data.classroomSynced
            ? `Score (${officialScore}%) locked and synced to Google Classroom!`
            : `Score (${officialScore}%) locked. ${data.classroomNote || "Saved to teacher report."}`
        );
      }
    }
  } catch (err) {
    showSessionToast(`Score submit error: ${err.message}`, true);
  } finally {
    state.submittingGrade = false;
    updateSubmitButtonUi();
  }
}

submitBtn.onclick = () => submitScoreToClassroom({ autoSubmitted: false });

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

function renderNavigation() {
  const activeTab = state.activeTabs.find((t) => t.id === state.activeTabId) || state.activeTabs[0];
  if (!activeTab) return;

  const aura = document.getElementById("stageAuraVeil");
  if (aura) aura.setAttribute("data-stage-aura", activeTab.stage);

  const ui = getShellUi();
  const presentStages = STAGE_META.filter((st) => state.activeTabs.some((t) => t.stage === st.id));
  const stageBar = document.getElementById("stageBar");
  stageBar.className = `grid gap-2 ${presentStages.length === 1 ? "grid-cols-1" : presentStages.length === 2 ? "grid-cols-2" : presentStages.length === 3 ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4"}`;
  stageBar.innerHTML = presentStages.map((st) => `
      <button type="button" dir="auto" data-stage="${st.id}" class="stage-btn ${st.id === activeTab.stage ? "active" : ""} glass-panel rounded-2xl px-4 py-3 flex items-center justify-center text-center">
        <div class="text-xs sm:text-sm font-bold tracking-wider ${st.colorCls}">${esc(ui.stages?.[st.id] || st.title)}</div>
      </button>
    `).join("");

  stageBar.querySelectorAll(".stage-btn").forEach((b) => {
    b.onclick = () => {
      soundEngine.ensureContext(); soundEngine.playTap();
      const first = state.activeTabs.find((t) => t.stage === b.dataset.stage);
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
    subBar.innerHTML = stageTabs.map((t) => `
      <button type="button" dir="auto" data-tab="${t.id}" data-stage="${activeTab.stage}" class="subtab-btn inline-flex items-center justify-center text-center shrink-0 px-4 py-2 rounded-full text-xs font-semibold ${t.id === activeTab.id ? "active" : ""}">
        ${state.visited.has(t.id) ? '<span class="text-emerald-300 mr-1.5">•</span>' : ""}${esc(ui.tabs?.[t.id] || t.label)}
      </button>
    `).join("");
    subBar.querySelectorAll("[data-tab]").forEach((b) => {
      b.onclick = () => { soundEngine.ensureContext(); soundEngine.playTap(); openTab(b.dataset.tab); };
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
function celebrateActivityComplete({ silent = false } = {}) {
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
  badge.textContent = COMPLETE_BADGE_LABELS[lang] || COMPLETE_BADGE_LABELS.en;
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

function openTab(tabId) {
  if (state.cleanupFn) { try { state.cleanupFn(); } catch (_) {} state.cleanupFn = null; }
  const oldFx = document.getElementById("aiSeqCompleteOverlay");
  if (oldFx) oldFx.remove();
  state.navInterceptor = null;
  soundEngine.stopSpeech();
  state.activeTabId = tabId;
  state.visited.add(tabId);
  const stageEl = document.getElementById("tabStage");
  stageEl.className = tabId === "first"
    ? "main-stage-area flex-1 rounded-3xl p-0 relative overflow-hidden shadow-2xl"
    : "main-stage-area flex-1 rounded-3xl p-1.5 sm:p-2.5 pb-6 relative";
  renderNavigation();
  if (allRenderers[tabId]) allRenderers[tabId]();
  syncStudentGuideContext();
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
  const { lessonId, v, ct } = parseLessonId();
  if (!lessonId) {
    document.getElementById("tabStage").innerHTML = `<div class="p-16 text-center text-sm text-slate-300">Missing lesson ID in URL. Open a lesson via <code>/session/&lt;lessonId&gt;</code>.</div>`;
    return;
  }
  state.lessonId = lessonId;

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

  try {
    const apiUrl = `/api/lesson-payload/${encodeURIComponent(lessonId)}${v ? `?v=${encodeURIComponent(v)}` : ""}`;
    const res = await fetch(apiUrl);
    if (!res.ok) throw new Error(`Lesson not found (HTTP ${res.status})`);
    state.payload = await res.json();
    soundEngine.preloadLessonAudio(state.payload);

    document.title = `${state.payload.TITLE || "Lesson"} — AI Learning`;
    document.getElementById("lessonTitleHdr").textContent = state.payload.TITLE || "Lesson";
    document.getElementById("lessonCefrBadge").textContent = `CEFR ${state.payload.CEFR_LEVEL || "B1"}`;
    document.getElementById("lessonSubtitleHdr").textContent = `${state.payload.THEME || ""} · ${state.payload.learningPointName || ""}`;
    applyCefrMarbleTheme(state.payload.CEFR_LEVEL || "B1");

    const enabledSet = new Set(state.payload.enabledTabs || ALL_TAB_DEFS.map((t) => t.id));
    if (state.payload.advancedAi?.enabled && state.payload.advancedAi?.chatbotEnabled) enabledSet.add("ai_chat");
    else enabledSet.delete("ai_chat");
    if (state.payload.advancedAi?.enabled && state.payload.advancedAi?.acousticQuizEnabled) enabledSet.add("acoustic_quiz");
    else enabledSet.delete("acoustic_quiz");

    state.activeTabs = ALL_TAB_DEFS.filter((t) => enabledSet.has(t.id));
    if (!state.activeTabs.length) state.activeTabs = [ALL_TAB_DEFS[0]];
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
      getRoomSeed: (salt) => (state.roomCode ? `${state.lessonId}_${state.roomCode}_${salt}` : null),
      getStudentUser: () => state.studentUser,
      onRoomScore: (score) => { if (state.roomCode) roomSync.updateSelf(score); }
    };

    allRenderers = {
      ...createCoreRenderers(rendererCtx),
      ...createGameRenderers(rendererCtx)
    };

    openTab(state.activeTabs[0].id);
  } catch (err) {
    document.getElementById("tabStage").innerHTML = `<div class="p-16 text-center text-sm text-rose-300">Could not load lesson: ${esc(err.message)}</div>`;
  }
}

boot();
