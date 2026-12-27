// public/js/LessonBuilderModal.js
// Shared Conversational AI Lesson Builder & Smart Clone Modal
// Used by BOTH AdminSystem.html (Create New Lesson) and ModuleContent.html (Clone & Customize)

import { db, functions, storage, auth, GOOGLE_CLIENT_ID } from "../firebase-services.js";
import { collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";
import { ref as storageRef, uploadBytesResumable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-storage.js";
import { soundEngine } from "./soundEngine.js?v=perf9";
import { ensureFxRatesLoaded, formatMoneyFromUsd, setDisplayCurrencyLocal } from "./currencyHelper.js?v=wallet1";
import { WalletModal } from "./WalletModal.js?v=tiers7";
import { bindHelpMeButton, setGuideContext } from "./guideBridge.js?v=avatar13";
import { validateCefrChangeForLp } from "./cefrLpValidation.js?v=1";

const MAX_UPLOAD_MB = 100;
const MAX_MEDIA_DURATION_SEC = 600; // 10 minutes

const STUDIO_SPOTLIGHTS = [
  {
    badge: "✦ Genie Re-Invigoration Tip",
    title: "Give Old Slides a Live Web Refresh",
    body: "Drop any PowerPoint (.pptx), PDF, or Google Slides link and tick “Refresh with Latest on the Web” — Genie keeps your grammar syllabus while updating the story with fresh real-world news."
  },
  {
    badge: "✦ Pronunciation Discovery",
    title: "3-Tier Interactive Phonology Built In",
    body: "Students can click any highlighted vocabulary word to drill all the way down from Word → Syllables → Individual IPA Phonemes with clear natural audio."
  },
  {
    badge: "✦ Instant Smart Cloning",
    title: "Customize Tab-Only Clones Instantly",
    body: "Need a shorter Vocabulary & Games warm-up from an existing lesson? Click Clone & Customize in Courses & Lessons and swap activity presets immediately."
  },
  {
    badge: "✦ Unlimited Student Visits",
    title: "Unlimited Replays for Your Whole Class",
    body: "Once your lesson is published, 1 student or 1,000 students can open, replay audio, and play Lantern Lexicon, Wordsearch, Crossword & Splash Cipher with unlimited student visits."
  },
  {
    badge: "✦ Google Classroom Integration",
    title: "First-Attempt Skill Grading",
    body: "Post any lesson straight to Google Classroom — our smart scoring tracks genuine first-try mastery across Grammar, Reading, Vocabulary, and Speaking (no click-spamming to 100%)."
  },
  {
    badge: "✦ Classroom & Live Play",
    title: "Try Projector Mode & Live Group Rooms",
    body: "Inside any student lesson, switch to Projector Mode for big-screen teaching or launch a Live Group Room so students race together on interactive games."
  },
  {
    badge: "✦ Flexible Multi-Currency Wallet",
    title: "Pay Strictly for What You Build",
    body: "Click your Wallet pill anytime to view balances in GBP, EUR, THB, AUD & 12 more currencies — zero monthly subscriptions, plus optional Auto-Top-Up with advance email notice."
  }
];

const TECHNO_BABBLE_LINES = [
  "Calibrating clear IPA phoneme splines…",
  "Spinning up the Wordsearch constellation matrix…",
  "Polishing obsidian marble light-shaders…",
  "Calibrating CEFR syntax magnets for instant snapping…",
  "Tuning Concert-Hall harp harmonics & reverb tails…",
  "Weaving syllable-by-syllable IPA treasure maps…",
  "Sealing high-speed global lesson capsules…"
];

function getBusyStagesForContext(step, busyText, isFreeClone) {
  const txt = String(busyText || "").toLowerCase();
  if (step === 6 && !isFreeClone) {
    return {
      stepMs: 2400,
      stages: [
        { short: "Grammar & Form", detail: "Structuring CEFR Form, Meaning & Transform boards…" },
        { short: "Reading & Quizzes", detail: "Crafting Reading, Listening, Comprehension & Gap-Fill tasks…" },
        { short: "Audio & IPA", detail: "Synthesizing clear natural audio & 3-tier syllable/phoneme trees…" },
        { short: "Vocabulary Art", detail: "Painting bespoke high-resolution vocabulary illustrations…" },
        { short: "Interactive Games", detail: "Assembling Lantern Lexicon, Wordsearch, Crossword & Splash Cipher…" },
        { short: "Instant Publish", detail: "Packaging and publishing your ultra-fast student lesson…" }
      ],
      technoBabble: TECHNO_BABBLE_LINES
    };
  }
  if (txt.includes("youtube") || txt.includes("video")) {
    return {
      stepMs: 4200,
      stages: [
        { short: "Connect Video", detail: "Connecting to your video & checking spoken dialogue…" },
        { short: "Watch & Listen", detail: "Analyzing speech, pacing, and natural sentence boundaries…" },
        { short: "Cut 6 Clips", detail: "Selecting 6 complete-sentence timestamped teaching clips…" },
        { short: "Draft Reading", detail: "Compiling clean CEFR reading paragraphs & lesson metadata…" }
      ]
    };
  }
  if (txt.includes("slides") || txt.includes("deck") || txt.includes("material") || txt.includes("latest")) {
    return {
      stepMs: 3600,
      stages: [
        { short: "Read Source", detail: "Inspecting your teaching material & extracting key concepts…" },
        { short: "Map Pedagogy", detail: "Identifying CEFR level, Theme, Learning Point & grammar rules…" },
        { short: "Craft Reading", detail: "Shaping engaging CEFR reading paragraphs for your students…" }
      ]
    };
  }
  if (step === 5) {
    return {
      stepMs: 2800,
      stages: [
        { short: "Pick Vocabulary", detail: "Selecting high-impact lowercase target words…" },
        { short: "Check Library", detail: "Matching against the global illustrated & audio vocabulary library…" },
        { short: "Estimate Ready", detail: "Preparing your vocabulary preview & final review…" }
      ]
    };
  }
  return {
    stepMs: 3200,
    stages: [
      { short: "Analyze Input", detail: busyText || "Working with Gemini AI…" },
      { short: "Structure Content", detail: "Tailoring activities to your chosen CEFR level & Learning Point…" },
      { short: "Finalize Step", detail: "Almost ready — preparing the next Studio screen…" }
    ]
  };
}

function classifyFile(file) {
  const name = String(file?.name || "").toLowerCase();
  const mime = String(file?.type || "").toLowerCase();
  if (name.endsWith(".pptx") || mime.includes("presentationml")) {
    return { kind: "deck", label: "PowerPoint Deck (.pptx)", mime: mime || "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
  }
  if (name.endsWith(".pdf") || mime === "application/pdf") {
    return { kind: "deck", label: "PDF Document", mime: "application/pdf" };
  }
  if (name.endsWith(".docx") || mime.includes("wordprocessingml")) {
    return { kind: "doc", label: "Word Document (.docx)", mime: mime || "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  }
  if (name.endsWith(".txt") || name.endsWith(".md") || mime.startsWith("text/")) {
    return { kind: "doc", label: "Text File", mime: "text/plain" };
  }
  if (mime.startsWith("image/") || /\.(jpg|jpeg|png|webp)$/i.test(name)) {
    return { kind: "image", label: "Image", mime: mime.startsWith("image/") ? mime : "image/jpeg" };
  }
  if (/\.(mpg|mpeg|avi|wmv|mkv|flv|vob|3gp)$/i.test(name) || /video\/(mpeg|x-msvideo|x-matroska|x-ms-wmv|x-flv|3gpp)/i.test(mime)) {
    return { kind: "unsupported_video", label: "Unsupported video format", mime };
  }
  if (/\.(mp4|m4v|webm|mov)$/i.test(name) || /^video\/(mp4|webm|quicktime)$/i.test(mime)) {
    const resolvedMime = name.endsWith(".webm") || mime === "video/webm"
      ? "video/webm"
      : name.endsWith(".mov") || mime === "video/quicktime"
      ? "video/quicktime"
      : "video/mp4";
    return { kind: "video", label: "Video", mime: resolvedMime };
  }
  if (mime.startsWith("video/")) {
    return { kind: "unsupported_video", label: "Unsupported video format", mime };
  }
  if (mime.startsWith("audio/") || /\.(mp3|m4a|wav)$/i.test(name)) {
    return { kind: "audio", label: "Audio", mime: mime.startsWith("audio/") ? mime : "audio/mpeg" };
  }
  return { kind: "unsupported", label: "Unsupported file", mime };
}

function detectUrlKind(urlStr) {
  const s = String(urlStr || "").trim();
  if (!s) return "";
  if (/(?:youtube\.com\/(?:watch|shorts|embed)|youtu\.be\/)/i.test(s)) return "youtube";
  if (/docs\.google\.com\/presentation\/d\//i.test(s)) return "google_slides";
  if (/docs\.google\.com\/document\/d\//i.test(s)) return "google_doc";
  if (/^https?:\/\//i.test(s)) return "webpage";
  return "";
}

function formatDurationMMSS(sec) {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function inspectMediaFile(file, isVideo) {
  return new Promise((resolve) => {
    const el = document.createElement(isVideo ? "video" : "audio");
    el.preload = "metadata";
    if (isVideo) el.muted = true;
    const objUrl = URL.createObjectURL(file);
    let settled = false;
    const finish = (playable, dur) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.removeAttribute("src");
      try { el.load(); } catch (_) {}
      URL.revokeObjectURL(objUrl);
      resolve({ playable, durationSec: Number.isFinite(dur) ? dur : 0 });
    };
    const timer = setTimeout(() => finish(false, 0), 4500);
    el.onloadedmetadata = () => {
      const dur = el.duration || 0;
      if (isVideo) {
        // Browsers report videoWidth === 0 for unplayable video codecs (e.g. MPEG-1/2 or undecodable HEVC)
        const hasPicture = (el.videoWidth || 0) > 0 && (el.videoHeight || 0) > 0;
        finish(hasPicture, dur);
      } else {
        finish(true, dur);
      }
    };
    el.onerror = () => finish(false, 0);
    el.src = objUrl;
  });
}

async function compressImageIfNeeded(file) {
  if (!file || file.size <= 900 * 1024) return file;
  return new Promise((resolve) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      const maxDim = 1600;
      let { width, height } = img;
      if (width <= maxDim && height <= maxDim && file.size <= 1500 * 1024) {
        resolve(file);
        return;
      }
      const scale = Math.min(1, maxDim / Math.max(width, height));
      width = Math.round(width * scale);
      height = Math.round(height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) return resolve(file);
          const jpgName = file.name.replace(/\.[^.]+$/, "") + ".jpg";
          resolve(new File([blob], jpgName, { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.85
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve(file);
    };
    img.src = objUrl;
  });
}

function ensureGsiLoaded() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Could not load Google Sign-In script."));
    document.head.appendChild(script);
  });
}

async function requestPrivateGoogleSlidesToken() {
  await ensureGsiLoaded();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: "https://www.googleapis.com/auth/presentations.readonly https://www.googleapis.com/auth/drive.readonly",
      callback: (resp) => {
        if (resp?.access_token) resolve(resp.access_token);
        else reject(new Error(resp?.error_description || resp?.error || "Google authorization was cancelled."));
      }
    });
    client.requestAccessToken({ prompt: "consent" });
  });
}

const CEFR_LEVELS = [
  { id: "A0", label: "Absolute Beginner" },
  { id: "A1", label: "Starter" },
  { id: "A2", label: "Elementary" },
  { id: "B1", label: "Intermediate" },
  { id: "B2", label: "Upper-Int" },
  { id: "C1", label: "Advanced" },
  { id: "C2", label: "Mastery" }
];

export const TAB_PRESETS = {
  full: {
    label: "Full Set of Activities (20)",
    tabs: [
      "first", "a_form", "b_meaning", "transform", "c_prac_form", "d_prac_meaning",
      "e_reading", "f_listening", "g_comp", "k_gap_text", "l_true_false",
      "h_quiz", "i_gap_sent", "j_unscramble", "n_flashcards", "o_img_match",
      "p_wordsearch", "q_crossword", "r_cipher", "m_wheel"
    ]
  },
  vocab_games: {
    label: "Vocabulary & Games Only",
    tabs: ["first", "n_flashcards", "o_img_match", "p_wordsearch", "q_crossword", "r_cipher"]
  },
  grammar_reading: {
    label: "Grammar, Reading & Listening",
    tabs: ["first", "a_form", "b_meaning", "c_prac_form", "d_prac_meaning", "transform", "e_reading", "f_listening", "g_comp", "h_quiz"]
  },
  speaking_focus: {
    label: "Speaking & Discussion Pack",
    tabs: ["first", "e_reading", "f_listening", "n_flashcards", "m_wheel"]
  }
};

function shakeErrorCard(el) {
  if (!el) return;
  el.classList.add("lbm-error-flash");
  if (typeof el.animate === "function") {
    el.animate(
      [
        { transform: "translateX(0px)" },
        { transform: "translateX(-12px)" },
        { transform: "translateX(12px)" },
        { transform: "translateX(-9px)" },
        { transform: "translateX(9px)" },
        { transform: "translateX(-4px)" },
        { transform: "translateX(0px)" }
      ],
      { duration: 420, easing: "ease-out" }
    );
  }
  setTimeout(() => el.classList.remove("lbm-error-flash"), 900);
}

export class LessonBuilderModal {
  constructor({ onSuccess = null } = {}) {
    this.onSuccess = onSuccess;
    this.overlay = null;
    this.themes = [];
    this.learningPoints = [];
    this.catalogLoaded = false;

    this.validateCustomFn = httpsCallable(functions, "validateCustomCurriculumItem", { timeout: 120000 });
    this.prepareTextFn = httpsCallable(functions, "prepareMainText", { timeout: 300000 });
    this.inspectVocabFn = httpsCallable(functions, "inspectVocabulary", { timeout: 120000 });
    this.compileLessonFn = httpsCallable(functions, "compileLessonPayload", { timeout: 540000 });
    this.walletModal = window.__sharedWalletModal || new WalletModal();
    window.__sharedWalletModal = this.walletModal;
    this._busyStageTimer = null;
    this._busyTipTimer = null;
    this._busyStageIndex = 0;
    this._busyTipIndex = Math.floor(Math.random() * STUDIO_SPOTLIGHTS.length);
    this._busySignature = "";

    this._resetState();
    this._mountShell();

    window.addEventListener("aiLearning:walletUpdated", (e) => {
      if (typeof e.detail?.currentBalanceUsd === "number") {
        this.state.walletBalanceUsd = e.detail.currentBalanceUsd;
        if (window.__currentStudioUser?.profile) {
          window.__currentStudioUser.profile.currentBalance = e.detail.currentBalanceUsd;
        }
      }
      if (this.overlay && !this.overlay.classList.contains("hidden")) {
        this._render();
      }
    });

    window.addEventListener("aiLearning:currencyChanged", () => {
      if (this.overlay && !this.overlay.classList.contains("hidden")) {
        this._render();
      }
    });
  }

  _resetState(cloneSource = null, user = null) {
    const lessonsCount = Number(user?.profile?.lessonsCreatedCount ?? 0);
    const isClone = Boolean(cloneSource);

    this.state = {
      isClone,
      sourceLessonId: cloneSource?.id || null,
      originalLearningPoint: cloneSource?.learningPointName || "",
      originalMainText: cloneSource?.Main_Text || "",
      originalVocab: (cloneSource?.vocabularyWords || []).join(","),
      // Guided Studio Mode for Lessons #1-3; Express Mode for Lesson #4+ and Clones
      expressMode: isClone || lessonsCount >= 3,
      step: isClone ? 6 : 0,
      cefrLevel: cloneSource?.CEFR_LEVEL || "",
      themeId: cloneSource?.themeId || null,
      theme: cloneSource?.THEME || "",
      themeSearch: "",
      learningPointId: cloneSource?.learningPointId || null,
      learningPointName: cloneSource?.learningPointName || "",
      learningPointCefr: cloneSource?.CEFR_LEVEL || "",
      learningPointProfile: cloneSource?.learningPointProfile || "",
      lpSearch: "",
      latestOnInternet: false, // Always defaults OFF per spec
      materialFirst: false,
      sourceMode: cloneSource?.sourceMode || "upload",
      sourceUrl: cloneSource?.sourceUrl || "",
      sourceTitle: cloneSource?.sourceTitle || "",
      citations: Array.isArray(cloneSource?.citations) ? cloneSource.citations : [],
      youtubeVideoId: cloneSource?.youtubeVideoId || null,
      lessonVideoUrl: cloneSource?.lessonVideoUrl || null,
      lessonImageUrl: cloneSource?.lessonImageUrl || null,
      videoClips: cloneSource?.videoClips || [],
      transcriptSegments: cloneSource?.transcriptSegments || [],
      captionGrounded: cloneSource?.captionGrounded ?? null,
      captionsMissing: false,
      captionNotice: "",
      selectedFile: null,
      selectedFileKind: "",
      selectedFileLabel: "",
      selectedFileDurationSec: 0,
      uploadProgressPct: 0,
      imageIntent: "scene",
      includeMediaInLesson: true,
      refreshWithLatestWeb: false,
      adaptPastedToCefr: true,
      adoptDeckPedagogy: false,
      teacherBlueprint: null,
      linkedVideoNote: "",
      privateGoogleFile: false,
      mainText: cloneSource?.Main_Text || "",
      paragraphs: cloneSource?.Main_Text ? String(cloneSource.Main_Text).split(/\n{2,}/) : [],
      title: cloneSource ? `${cloneSource.TITLE || "Lesson"} (Copy)` : "",
      customVocabInput: (cloneSource?.vocabularyWords || []).join(", "),
      vocabCount: Math.min(15, Math.max(3, (cloneSource?.vocabularyWords || []).length || 6)),
      inspectedVocab: [],
      estimatedCompileUsd: isClone ? 0 : 0.08,
      maxHoldUsd: isClone ? 0 : 0.1,
      walletBalanceUsd: Number(user?.profile?.currentBalance ?? 0),
      enabledTabs: Array.isArray(cloneSource?.enabledTabs) && cloneSource.enabledTabs.length
        ? [...cloneSource.enabledTabs]
        : [...TAB_PRESETS.full.tabs],
      presetKey: "full",
      advancedAiEnabled: Boolean(cloneSource?.advancedAi?.enabled),
      acousticQuizEnabled: Boolean(cloneSource?.advancedAi?.acousticQuizEnabled),
      chatbotEnabled: Boolean(cloneSource?.advancedAi?.chatbotEnabled),
      wordClearingAiEnabled: Boolean(cloneSource?.advancedAi?.enabled && cloneSource?.advancedAi?.wordClearingAiEnabled !== false),
      maxBudgetUsd: Number(cloneSource?.advancedAi?.maxBudgetUsd ?? 0.5),
      busy: false,
      busyText: "",
      showFinale: false,
      errorMsg: ""
    };
  }

  _mountShell() {
    if (document.getElementById("lessonBuilderOverlay")) {
      this.overlay = document.getElementById("lessonBuilderOverlay");
      return;
    }

    const div = document.createElement("div");
    div.id = "lessonBuilderOverlay";
    div.className = "lbm-overlay hidden";
    div.innerHTML = `
      <div class="lbm-modal" role="dialog" aria-modal="true" aria-label="AI Lesson Studio">
        <div class="lbm-forest-bg"></div>
        <header class="lbm-header">
          <div class="lbm-header-left">
            <img src="/android-chrome-192x192.png" alt="AI Learning" class="lbm-brand-eye" />
            <button type="button" id="lbmBackBtn" class="lbm-hdr-btn" style="display:none;">← Back</button>
            <button type="button" id="lbmHelpBtn" class="lbm-hdr-btn" title="Open step-by-step live Help Guide">? Help Me</button>
          </div>
          <div class="lbm-title-group">
            <h2 id="lbmHeading" class="lbm-title">Create New Lesson</h2>
            <div id="lbmStepLabel" class="lbm-step-pill">Step 1 of 6</div>
          </div>
          <div class="lbm-header-right">
            <a href="/library" title="Browse &amp; clone from the 63+ Free Global Lesson Library (~80% less)" style="display:inline-flex; align-items:center; gap:5px; padding:5px 12px; border-radius:999px; background:rgba(20,184,166,0.20); border:1px solid rgba(45,212,191,0.55); color:#ccfbf1; font-size:0.78rem; font-weight:600; text-decoration:none; white-space:nowrap; transition:all 0.2s ease;">
              ✦ Free Library
            </a>
            <button type="button" id="lbmWalletReadout" title="Open Wallet, Top Up &amp; Currency Settings" style="display:inline-flex; align-items:center; gap:7px; padding:5px 12px; border-radius:999px; background:rgba(37,99,235,0.30); border:1px solid rgba(96,165,250,0.62); color:#eff6ff; box-shadow:0 0 16px rgba(37,99,235,0.24); font-size:0.78rem; font-weight:600; cursor:pointer; transition:all 0.2s ease;">
              Wallet: <strong>$0.00 USD</strong>
            </button>
            <button type="button" id="lbmSoundBtn" class="lbm-hdr-btn" title="Toggle harmonic audio">🔊</button>
            <button type="button" id="lbmCloseBtn" class="lbm-hdr-btn" title="Close Studio">✕</button>
          </div>
        </header>
        <div class="lbm-progress-track"><div id="lbmProgressFill" class="lbm-progress-fill" style="width:16%;"></div></div>
        <div id="lbmWall" class="lbm-wall"></div>
        <div id="lbmBody" class="lbm-body"></div>
        <footer style="position:relative; z-index:2; flex-shrink:0; display:flex; align-items:center; justify-content:center; gap:10px; padding:7px 16px; border-top:1px solid rgba(255,255,255,0.08); background:rgba(5,9,20,0.45); font-size:0.72rem; color:#94a3b8;">
          <a href="/guide.html#lesson-studio" target="_blank" rel="noopener" style="color:#94a3b8; text-decoration:none; transition:color 0.15s ease;" onmouseover="this.style.color='#e2e8f0'" onmouseout="this.style.color='#94a3b8'">User Guide</a>
          <span aria-hidden="true" style="opacity:0.45;">·</span>
          <a href="/terms.html" target="_blank" rel="noopener" style="color:#94a3b8; text-decoration:none; transition:color 0.15s ease;" onmouseover="this.style.color='#e2e8f0'" onmouseout="this.style.color='#94a3b8'">Terms of Service</a>
          <span aria-hidden="true" style="opacity:0.45;">·</span>
          <a href="/privacy.html" target="_blank" rel="noopener" style="color:#94a3b8; text-decoration:none; transition:color 0.15s ease;" onmouseover="this.style.color='#e2e8f0'" onmouseout="this.style.color='#94a3b8'">Privacy Policy</a>
        </footer>
      </div>
    `;
    document.body.appendChild(div);
    this.overlay = div;

    div.querySelector("#lbmCloseBtn").onclick = () => this.close();
    div.querySelector("#lbmSoundBtn").onclick = (e) => {
      const on = soundEngine.toggleSfx();
      e.currentTarget.textContent = on ? "🔊" : "🔇";
    };
    div.querySelector("#lbmBackBtn").onclick = () => {
      if (this.state.busy) return;
      if (this.state.step <= 0 || (this.state.step === 1 && this.state.isClone)) {
        soundEngine.playTap();
        this.close();
        return;
      }
      if (this.state.step === 4 && this.state.materialFirst && !this.state.cefrLevel) {
        this.state.step = 0;
        this.state.materialFirst = false;
      } else if (this.state.step === 1 && !this.state.isClone) {
        this.state.step = 0;
      } else {
        this.state.step = Math.max(this.state.isClone ? 1 : 0, this.state.step - 1);
      }
      this.state.errorMsg = "";
      soundEngine.playTap();
      this._render();
    };
    bindHelpMeButton(div.querySelector("#lbmHelpBtn"));
    div.querySelector("#lbmWalletReadout").onclick = () => {
      this.walletModal.open({ initialTab: "topup" });
    };
  }

  async _loadCatalogs(uid) {
    if (this.catalogLoaded) return;
    try {
      const [globalThemesSnap, customThemesSnap, globalLpSnap, customLpSnap] = await Promise.all([
        getDocs(query(collection(db, "Themes"), where("custom", "==", false))).catch(() => ({ docs: [] })),
        uid ? getDocs(query(collection(db, "Themes"), where("created_by_ID", "==", uid))).catch(() => ({ docs: [] })) : Promise.resolve({ docs: [] }),
        getDocs(query(collection(db, "learning_points"), where("custom", "==", false))).catch(() => ({ docs: [] })),
        uid ? getDocs(query(collection(db, "learning_points"), where("created_by_ID", "==", uid))).catch(() => ({ docs: [] })) : Promise.resolve({ docs: [] })
      ]);

      // Fallback if seeded docs don't have custom:false field explicitly
      let allThemes = [...globalThemesSnap.docs, ...customThemesSnap.docs].map((d) => ({ id: d.id, ...d.data() }));
      if (!allThemes.length) {
        const fallbackT = await getDocs(collection(db, "Themes")).catch(() => ({ docs: [] }));
        allThemes = fallbackT.docs.map((d) => ({ id: d.id, ...d.data() }));
      }
      this.themes = allThemes
        .filter((t) => t.name || t.THEME || t.title)
        .map((t) => ({ id: t.id, name: t.name || t.THEME || t.title, custom: Boolean(t.custom) }))
        .sort((a, b) => a.name.localeCompare(b.name));

      let allLps = [...globalLpSnap.docs, ...customLpSnap.docs].map((d) => ({ id: d.id, ...d.data() }));
      if (!allLps.length) {
        const fallbackL = await getDocs(collection(db, "learning_points")).catch(() => ({ docs: [] }));
        allLps = fallbackL.docs.map((d) => ({ id: d.id, ...d.data() }));
      }
      this.learningPoints = allLps
        .filter((l) => l.name || l.title)
        .map((l) => ({
          id: l.id,
          name: l.name || l.title,
          cefr: String(l.CEFR_LEVEL || l.cefr || l.level || "").toUpperCase(),
          profile: l.profile || ""
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      this.catalogLoaded = true;
    } catch (err) {
      console.warn("Catalog load note:", err.message);
    }
  }

  async open({ cloneSource = null, user = window.__currentStudioUser || null } = {}) {
    soundEngine.ensureContext();
    this._resetState(cloneSource, user);
    this.overlay.classList.remove("hidden");
    this._render();
    await Promise.all([
      ensureFxRatesLoaded(),
      this._loadCatalogs(user?.uid || null)
    ]);
    if (user?.profile?.displayCurrency) {
      setDisplayCurrencyLocal(user.profile.displayCurrency);
    }
    this._render();
  }

  _clearBusyTimers() {
    if (this._busyStageTimer) { clearInterval(this._busyStageTimer); this._busyStageTimer = null; }
    if (this._busyTipTimer) { clearInterval(this._busyTipTimer); this._busyTipTimer = null; }
    this._busySignature = "";
  }

  _updateBusyStageDom(stages, technoBabble = null) {
    if (!this.overlay) return;
    const activeStage = stages[this._busyStageIndex % stages.length];
    const detailEl = this.overlay.querySelector("#lbmBusyStageDetail");
    if (detailEl && activeStage) {
      const babble = Array.isArray(technoBabble) && technoBabble.length
        ? technoBabble[this._busyBabbleIndex % technoBabble.length]
        : null;
      detailEl.textContent = babble || activeStage.detail;
    }
    const listEl = this.overlay.querySelector("#lbmBusyStageList");
    if (listEl) {
      const curIdx = this._busyStageIndex % stages.length;
      listEl.innerHTML = stages.map((st, idx) => {
        const cls = idx < curIdx ? "done" : idx === curIdx ? "active" : "";
        const icon = idx < curIdx ? "✓" : idx === curIdx ? "◉" : "○";
        return `<span class="lbm-stage-pill ${cls}"><span>${icon}</span><span>${this._esc(st.short)}</span></span>`;
      }).join("");
    }
  }

  _updateBusyTipDom() {
    if (!this.overlay) return;
    const card = this.overlay.querySelector("#lbmSpotlightCard");
    const tip = STUDIO_SPOTLIGHTS[this._busyTipIndex % STUDIO_SPOTLIGHTS.length];
    if (!card || !tip) return;
    card.style.opacity = "0.25";
    setTimeout(() => {
      const b = this.overlay?.querySelector("#lbmSpotlightBadge");
      const t = this.overlay?.querySelector("#lbmSpotlightTitle");
      const d = this.overlay?.querySelector("#lbmSpotlightBody");
      if (b) b.textContent = tip.badge;
      if (t) t.textContent = tip.title;
      if (d) d.textContent = tip.body;
      card.style.opacity = "1";
    }, 220);
  }

  close() {
    this._clearBusyTimers();
    this.overlay.classList.add("hidden");
    soundEngine.stopSpeech();
    window.dispatchEvent(new CustomEvent("aiLearning:studioModalClosed"));
  }

  _computeCompileMode() {
    if (!this.state.isClone) return "new";
    const lpChanged = this.state.learningPointName.trim() !== this.state.originalLearningPoint.trim();
    const textChanged = this.state.mainText.trim() !== this.state.originalMainText.trim();
    const vocabChanged = this.state.inspectedVocab.map((v) => v.word).join(",") !== this.state.originalVocab && this.state.inspectedVocab.length > 0;
    if (!lpChanged && !textChanged && !vocabChanged) return "clone_tabs_only";
    if (lpChanged && !textChanged) return "clone_partial";
    return "clone_full";
  }

  _renderWall() {
    const wall = this.overlay.querySelector("#lbmWall");
    const bricks = [];
    if (this.state.cefrLevel) bricks.push({ step: 1, key: "CEFR", val: this.state.cefrLevel });
    if (this.state.theme) bricks.push({ step: 2, key: "Theme", val: this.state.theme });
    if (this.state.learningPointName) bricks.push({ step: 3, key: "LP", val: this.state.learningPointName });
    if (this.state.mainText) {
      const sm = this.state.sourceMode;
      const label =
        sm === "youtube"
          ? (this.state.videoClips.length ? `YouTube (${this.state.videoClips.length} synced clips)` : "YouTube (Full Video · No [CC])")
          :
        sm === "local_video" ? `Video (${this.state.videoClips.length} clips)` :
        sm === "genie_web_refresh" ? "Genie · Latest Web" :
        sm === "google_slides" ? "Google Slides Deck" :
        sm === "latest_news" ? "Latest News" :
        sm === "image_scene" ? "Scene Photo" :
        sm === "image_ocr" ? "Scanned Image" :
        sm === "upload" ? "Uploaded Deck/Doc" :
        "Main Text";
      bricks.push({ step: 4, key: "Source", val: label });
    }
    if (this.state.inspectedVocab.length) {
      bricks.push({ step: 5, key: "Vocab", val: `${this.state.inspectedVocab.length} words` });
    }

    wall.innerHTML = bricks
      .map(
        (b) => `<button type="button" class="lbm-brick" data-jump="${b.step}" title="Click to go back and edit Step ${b.step}">
          <span class="lbm-brick-key">${b.key}</span>
          <span>${this._esc(b.val.slice(0, 32))}${b.val.length > 32 ? "…" : ""}</span>
          <span style="opacity:0.55; font-size:0.7rem;">✎</span>
        </button>`
      )
      .join("");

    wall.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.onclick = () => {
        if (this.state.busy) return;
        this.state.step = Number(btn.dataset.jump);
        this.state.errorMsg = "";
        soundEngine.playTap();
        this._render();
      };
    });
  }

  _esc(str) {
    return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  _render() {
    const s = this.state;
    this.overlay.querySelector("#lbmHeading").textContent = s.isClone
      ? "Clone & Customize Lesson"
      : s.step === 0
        ? "AI Lesson Studio"
        : s.materialFirst
          ? "Re-Invigorate Existing Lesson Material"
          : "Create New Lesson";
    this.overlay.querySelector("#lbmStepLabel").textContent =
      s.step === 0
        ? "Choose Starting Point"
        : `Step ${s.step} of 6`;
    const backBtn = this.overlay.querySelector("#lbmBackBtn");
    if (backBtn) {
      backBtn.style.display = !s.busy ? "inline-flex" : "none";
      backBtn.title = s.step === 0 ? "Return to Create / Manage Hub" : "Go back to previous step";
    }
    this.overlay.querySelector("#lbmSoundBtn").textContent = soundEngine.sfxEnabled ? "🔊" : "🔇";
    this.overlay.querySelector("#lbmProgressFill").style.width = s.step === 0 ? "0%" : `${Math.round((s.step / 6) * 100)}%`;

    if (!s.busy && !this.overlay.classList.contains("hidden")) {
      setGuideContext({
        screen: "studio",
        step: s.step,
        cefrLevel: s.cefrLevel,
        theme: s.theme,
        learningPoint: s.learningPointName,
        materialFirst: Boolean(s.materialFirst),
        summary: `AI Lesson Studio Step ${s.step}`
      });
    }

    const walletFormatted = formatMoneyFromUsd(s.walletBalanceUsd);
    this.overlay.querySelector("#lbmWalletReadout").innerHTML = `<span>Wallet: <strong style="color:${s.walletBalanceUsd > 0 ? "#93c5fd" : "#fda4af"};">${this._esc(walletFormatted)}</strong></span><span style="padding:2px 9px; border-radius:999px; background:rgba(59,130,246,0.48); border:1px solid rgba(147,197,253,0.65); color:#ffffff; font-size:0.72rem; font-weight:700;">+ Top Up</span>`;

    this._renderWall();
    const body = this.overlay.querySelector("#lbmBody");

    if (s.showFinale) {
      this._clearBusyTimers();
      body.innerHTML = `
        <div class="lbm-finale-screen">
          <div style="font-size:2.4rem; margin-bottom:10px;">✦</div>
          <h2 style="font-size:clamp(1.75rem,3.4vw,2.5rem); font-weight:300; color:#ffffff; margin:0 0 8px; letter-spacing:0.02em;">Your Lesson Is Generated!</h2>
          <p style="font-size:0.95rem; color:#bae6fd; margin:0;">Opening your lesson workspace now…</p>
        </div>
      `;
      return;
    }

    if (s.busy) {
      const isFreeClone = this._computeCompileMode() === "clone_tabs_only";
      const { stepMs, stages, technoBabble } = getBusyStagesForContext(s.step, s.busyText, isFreeClone);
      const sig = `${s.step}|${s.busyText}`;
      const isUploadBar = s.uploadProgressPct > 0 && s.uploadProgressPct < 100;

      if (this._busySignature !== sig) {
        this._clearBusyTimers();
        this._busySignature = sig;
        this._busyStageIndex = 0;
        this._busyBabbleIndex = 0;
        this._busyStageTimer = setInterval(() => {
          if (!this.state.busy) { this._clearBusyTimers(); return; }
          // Sequential accumulating pill glow repeating smoothly while waiting
          this._busyStageIndex = (this._busyStageIndex + 1) % stages.length;
          this._busyBabbleIndex = (this._busyBabbleIndex || 0) + 1;
          this._updateBusyStageDom(stages, technoBabble);
        }, stepMs);
        this._busyTipTimer = setInterval(() => {
          if (!this.state.busy) { this._clearBusyTimers(); return; }
          this._busyTipIndex = (this._busyTipIndex + 1) % STUDIO_SPOTLIGHTS.length;
          this._updateBusyTipDom();
        }, 7200);
      }

      const curIdx = this._busyStageIndex % stages.length;
      const activeStage = stages[curIdx];
      const activeDetail = (Array.isArray(technoBabble) && technoBabble.length)
        ? technoBabble[(this._busyBabbleIndex || 0) % technoBabble.length]
        : activeStage.detail;
      const tip = STUDIO_SPOTLIGHTS[this._busyTipIndex % STUDIO_SPOTLIGHTS.length];
      const reduceMotion = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

      body.innerHTML = `
        <div class="lbm-card">
          <div class="lbm-theater">
            <div class="lbm-disc-stage" aria-hidden="true">
              <div class="lbm-disc-aura"></div>
              <div class="lbm-disc-ring-outer"></div>
              <div class="lbm-disc-ring-mid"></div>
              <div class="lbm-disc-medallion">
                ${reduceMotion
                  ? `<img src="/assets/brand/eye-waiting-poster.webp" alt="" class="lbm-disc-eye" />`
                  : `<video src="/assets/brand/eye-waiting-living.mp4" poster="/assets/brand/eye-waiting-poster.webp" autoplay loop muted playsinline class="lbm-disc-eye"></video>`}
              </div>
            </div>

            <div class="lbm-busy-commentary">
              <p class="lbm-ai-prompt" style="margin-bottom:4px;">${this._esc(s.busyText || "Generating your Lesson")}</p>
              <p id="lbmBusyStageDetail" class="lbm-ai-sub" style="color:#bae6fd;">${this._esc(activeDetail)}</p>
            </div>

            ${isUploadBar ? `
              <div style="width:100%;">
                <div class="lbm-upload-bar"><div class="lbm-upload-fill" style="width:${s.uploadProgressPct}%;"></div></div>
                <div style="font-size:0.78rem; color:#bae6fd; margin-top:6px;">Uploading securely… ${s.uploadProgressPct}%</div>
              </div>
            ` : `
              <div id="lbmBusyStageList" class="lbm-stage-list">
                ${stages.map((st, idx) => {
                  const cls = idx < curIdx ? "done" : idx === curIdx ? "active" : "";
                  const icon = idx < curIdx ? "✓" : idx === curIdx ? "◉" : "○";
                  return `<span class="lbm-stage-pill ${cls}"><span>${icon}</span><span>${this._esc(st.short)}</span></span>`;
                }).join("")}
              </div>
            `}

            <div id="lbmSpotlightCard" class="lbm-spotlight-card">
              <div class="lbm-spotlight-hdr">
                <span id="lbmSpotlightBadge" class="lbm-spotlight-badge">${this._esc(tip.badge)}</span>
                <button type="button" id="lbmSpotlightNextBtn" class="lbm-spotlight-next">Next Tip →</button>
              </div>
              <div id="lbmSpotlightTitle" class="lbm-spotlight-title">${this._esc(tip.title)}</div>
              <div id="lbmSpotlightBody" class="lbm-spotlight-body">${this._esc(tip.body)}</div>
            </div>
          </div>
        </div>
      `;

      const nextTipBtn = body.querySelector("#lbmSpotlightNextBtn");
      if (nextTipBtn) {
        nextTipBtn.onclick = () => {
          soundEngine.playTap();
          this._busyTipIndex = (this._busyTipIndex + 1) % STUDIO_SPOTLIGHTS.length;
          this._updateBusyTipDom();
        };
      }
      return;
    }

    this._clearBusyTimers();

    if (s.step === 0) this._renderStep0Start(body);
    else if (s.step === 1) this._renderStep1Cefr(body);
    else if (s.step === 2) this._renderStep2Theme(body);
    else if (s.step === 3) this._renderStep3LearningPoint(body);
    else if (s.step === 4) this._renderStep4Source(body);
    else if (s.step === 5) this._renderStep5Vocab(body);
    else this._renderStep6Confirm(body);
  }

  _renderStep0Start(body) {
    body.innerHTML = `
      <div class="lbm-card" id="lbmActiveCard">
        <p class="lbm-ai-prompt">How would you like to build your lesson?</p>
        <p class="lbm-ai-sub">Start fresh step by step, or transform an existing lesson file, deck, image, or video.</p>
        <div style="display:grid; grid-template-columns:minmax(220px,1fr) auto minmax(220px,1fr); gap:18px; align-items:stretch; max-width:780px; margin:10px auto 0;">
          <button type="button" id="lbmStartFreshBtn" class="lbm-cefr-btn" style="text-align:left; align-items:flex-start; padding:22px 20px; gap:8px;">
            <strong style="font-size:1.05rem; color:#e0f2fe;">✦ Create New Lesson</strong>
            <span style="font-size:0.83rem; color:#cbd5e1; line-height:1.5;">Choose your English level (<abbr title="Common European Framework of Reference for Languages — international English proficiency bands from A0 to C2" style="text-decoration:underline dotted;cursor:help;">CEFR</abbr>), theme, learning point, and source step by step.</span>
          </button>
          <div style="display:flex; align-items:center; justify-content:center;">
            <span class="lbm-or-divider" aria-hidden="true">OR</span>
          </div>
          <button type="button" id="lbmStartReinvigorateBtn" class="lbm-cefr-btn" style="text-align:left; align-items:flex-start; padding:22px 20px; gap:8px;">
            <strong style="font-size:1.05rem; color:#fde68a;">✦ Re-Invigorate Existing Material</strong>
            <span style="font-size:0.83rem; color:#cbd5e1; line-height:1.5;">Upload Google Slides, PowerPoint, <abbr title="Portable Document Format — standard document or worksheet file" style="text-decoration:underline dotted;cursor:help;">PDF</abbr>, Word doc, photo, or video to auto-fill <abbr title="Common European Framework of Reference for Languages (A0–C2)" style="text-decoration:underline dotted;cursor:help;">CEFR</abbr>, theme, learning point &amp; exercises.</span>
          </button>
        </div>
      </div>
    `;

    body.querySelector("#lbmStartFreshBtn")?.addEventListener("click", () => {
      this.state.materialFirst = false;
      this.state.adoptDeckPedagogy = false;
      this.state.errorMsg = "";
      soundEngine.playStepConfirm(1);
      this.state.step = 1;
      this._render();
    });

    body.querySelector("#lbmStartReinvigorateBtn")?.addEventListener("click", () => {
      this.state.materialFirst = true;
      this.state.adoptDeckPedagogy = true;
      this.state.sourceMode = "upload";
      this.state.latestOnInternet = false;
      this.state.errorMsg = "";
      this.state.privateGoogleFile = false;
      soundEngine.playStepConfirm(1);
      this.state.step = 4;
      this._render();
    });
  }

  _renderStep1Cefr(body) {
    body.innerHTML = `
      <div class="lbm-card" id="lbmActiveCard">
        <p class="lbm-ai-prompt">Which English Level (CEFR)?</p>
        <p class="lbm-ai-sub">Choose a level to set reading difficulty, vocabulary and grammar</p>
        <div class="lbm-cefr-grid">
          ${CEFR_LEVELS.map(
            (c) => `<button type="button" class="lbm-cefr-btn ${this.state.cefrLevel === c.id ? "active" : ""}" data-cefr="${c.id}">
              <strong>${c.id}</strong>
              <span>${c.label}</span>
            </button>`
          ).join("")}
        </div>
      </div>
    `;
    body.querySelectorAll("[data-cefr]").forEach((btn) => {
      btn.onclick = () => {
        const nextCefr = btn.dataset.cefr;
        const check = validateCefrChangeForLp(nextCefr, this.state.learningPointCefr, this.state.learningPointName);
        this.state.cefrLevel = nextCefr;
        this.state.materialFirst = false;
        if (!check.allowed) {
          this.state.learningPointId = null;
          this.state.learningPointName = "";
          this.state.learningPointCefr = "";
          this.state.learningPointProfile = "";
          this.state.errorMsg = check.message;
          soundEngine.playGentleMiss();
          this.state.step = 3;
          this._render();
          shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
          return;
        }
        this.state.errorMsg = "";
        soundEngine.playStepConfirm(1);
        this.state.step = 2;
        this._render();
      };
    });
  }

  _renderStep2Theme(body) {
    body.innerHTML = `
      <div class="lbm-card" id="lbmActiveCard">
        <p class="lbm-ai-prompt">Choose a lesson Theme—or type your own.</p>
        <p class="lbm-ai-sub">Select from the Themes library below, or enter a custom theme for instant AI validation.</p>
        <div style="display:flex; gap:8px;">
          <input id="lbmThemeInput" class="lbm-input" type="text" value="${this._esc(this.state.themeSearch)}" placeholder="Search Themes or type a custom Theme…" />
          <button id="lbmThemeCustomBtn" type="button" class="lbm-primary-btn" style="white-space:nowrap;">Use Custom</button>
        </div>
        <div class="lbm-chip-list" id="lbmThemeChipList"></div>
        <div class="lbm-error-msg" id="lbmErr">${this._esc(this.state.errorMsg)}</div>
      </div>
    `;

    const input = body.querySelector("#lbmThemeInput");
    const chipList = body.querySelector("#lbmThemeChipList");
    const errEl = body.querySelector("#lbmErr");

    const renderThemeChips = () => {
      const q = this.state.themeSearch.toLowerCase();
      const list = this.themes.filter((t) => !q || t.name.toLowerCase().includes(q)).slice(0, 60);
      chipList.innerHTML = list.length
        ? list.map((t) => `<button type="button" class="lbm-chip ${this.state.theme === t.name ? "active" : ""}" data-tid="${this._esc(t.id)}" data-tname="${this._esc(t.name)}">${this._esc(t.name)}</button>`).join("")
        : `<span style="font-size:0.8rem; color:#94a3b8;">No library match — click "Use Custom" to validate and save your own theme.</span>`;
      chipList.querySelectorAll("[data-tname]").forEach((btn) => {
        btn.onclick = () => {
          this.state.themeId = btn.dataset.tid;
          this.state.theme = btn.dataset.tname;
          this.state.errorMsg = "";
          soundEngine.playStepConfirm(2);
          this.state.step = 3;
          this._render();
        };
      });
    };

    renderThemeChips();

    input.oninput = (e) => {
      this.state.themeSearch = e.target.value;
      this.state.errorMsg = "";
      if (errEl) errEl.textContent = "";
      renderThemeChips();
    };

    const submitCustom = async () => {
      const val = input.value.trim();
      if (!val) {
        this.state.errorMsg = "Please type a Theme or select one from the list.";
        soundEngine.playGentleMiss();
        shakeErrorCard(body.querySelector("#lbmActiveCard"));
        body.querySelector("#lbmErr").textContent = this.state.errorMsg;
        return;
      }
      this.state.busy = true;
      this.state.busyText = `Validating custom theme “${val}”…`;
      this._render();
      try {
        const res = await this.validateCustomFn({ itemType: "theme", value: val, cefrLevel: this.state.cefrLevel });
        this.state.busy = false;
        if (!res.data?.valid) {
          this.state.errorMsg = `${res.data?.reason || "Please enter a clearer ESL theme."}${res.data?.suggestion ? ` Try: “${res.data.suggestion}”` : ""}`;
          soundEngine.playGentleMiss();
          this._render();
          shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
          return;
        }
        this.state.themeId = res.data.id;
        this.state.theme = res.data.name;
        this.state.errorMsg = "";
        if (res.data.billing?.finalBalanceUsd !== undefined) this.state.walletBalanceUsd = res.data.billing.finalBalanceUsd;
        soundEngine.playStepConfirm(2);
        this.state.step = 3;
        this._render();
      } catch (err) {
        this.state.busy = false;
        this.state.errorMsg = err.message || "Validation failed.";
        soundEngine.playGentleMiss();
        this._render();
        shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
      }
    };

    body.querySelector("#lbmThemeCustomBtn").onclick = submitCustom;
    input.onkeydown = (e) => { if (e.key === "Enter") submitCustom(); };
  }

  _renderStep3LearningPoint(body) {
    body.innerHTML = `
      <div class="lbm-card" id="lbmActiveCard">
        <p class="lbm-ai-prompt">What is the core Learning Point (LP)?</p>
        <p class="lbm-ai-sub">Pick a CEFR ${this._esc(this.state.cefrLevel)} Learning Point (LP), or type your own (e.g., pronunciation rules for "-ed" endings).</p>
        <div style="display:flex; gap:8px;">
          <input id="lbmLpInput" class="lbm-input" type="text" value="${this._esc(this.state.lpSearch)}" placeholder="Search or type a custom Learning Point (LP)…" />
          <button id="lbmLpCustomBtn" type="button" class="lbm-primary-btn" style="white-space:nowrap;">Validate &amp; Use</button>
        </div>
        <div class="lbm-chip-list" id="lbmLpChipList"></div>
        <div class="lbm-error-msg" id="lbmErr">${this._esc(this.state.errorMsg)}</div>
      </div>
    `;

    const input = body.querySelector("#lbmLpInput");
    const chipList = body.querySelector("#lbmLpChipList");
    const errEl = body.querySelector("#lbmErr");

    const renderLpChips = () => {
      const q = this.state.lpSearch.toLowerCase();
      const list = this.learningPoints
        .filter((l) => (!this.state.cefrLevel || !l.cefr || l.cefr === this.state.cefrLevel) && (!q || l.name.toLowerCase().includes(q)))
        .slice(0, 60);
      chipList.innerHTML = list.length
        ? list.map((l) => `<button type="button" class="lbm-chip ${this.state.learningPointName === l.name ? "active" : ""}" data-lid="${this._esc(l.id)}" data-lname="${this._esc(l.name)}" data-lcefr="${this._esc(l.cefr || this.state.cefrLevel)}" data-lprof="${this._esc(l.profile)}">${this._esc(l.name)}</button>`).join("")
        : `<span style="font-size:0.8rem; color:#94a3b8;">Type any grammar, pronunciation, or functional Learning Point (LP) above and click "Validate &amp; Use".</span>`;
      chipList.querySelectorAll("[data-lname]").forEach((btn) => {
        btn.onclick = () => {
          this.state.learningPointId = btn.dataset.lid;
          this.state.learningPointName = btn.dataset.lname;
          this.state.learningPointCefr = btn.dataset.lcefr || this.state.cefrLevel;
          this.state.learningPointProfile = btn.dataset.lprof || "";
          this.state.errorMsg = "";
          soundEngine.playStepConfirm(3);
          this.state.step = this.state.isClone ? 6 : 4;
          this._render();
        };
      });
    };

    renderLpChips();

    input.oninput = (e) => {
      this.state.lpSearch = e.target.value;
      this.state.errorMsg = "";
      if (errEl) errEl.textContent = "";
      renderLpChips();
    };

    const submitCustom = async () => {
      const val = input.value.trim();
      if (!val) {
        this.state.errorMsg = "Please enter or choose a Learning Point.";
        soundEngine.playGentleMiss();
        shakeErrorCard(body.querySelector("#lbmActiveCard"));
        body.querySelector("#lbmErr").textContent = this.state.errorMsg;
        return;
      }
      this.state.busy = true;
      this.state.busyText = `Validating & classifying “${val}”…`;
      this._render();
      try {
        const res = await this.validateCustomFn({ itemType: "learning_point", value: val, cefrLevel: this.state.cefrLevel });
        this.state.busy = false;
        if (!res.data?.valid) {
          this.state.errorMsg = `${res.data?.reason || "Please enter a valid ESL learning objective."}${res.data?.suggestion ? ` Try: “${res.data.suggestion}”` : ""}`;
          soundEngine.playGentleMiss();
          this._render();
          shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
          return;
        }
        this.state.learningPointId = res.data.id;
        this.state.learningPointName = res.data.name;
        this.state.learningPointCefr = this.state.cefrLevel;
        this.state.learningPointProfile = res.data.profile || "";
        this.state.errorMsg = "";
        if (res.data.billing?.finalBalanceUsd !== undefined) this.state.walletBalanceUsd = res.data.billing.finalBalanceUsd;
        soundEngine.playStepConfirm(3);
        this.state.step = this.state.isClone ? 6 : 4;
        this._render();
      } catch (err) {
        this.state.busy = false;
        this.state.errorMsg = err.message || "Validation failed.";
        soundEngine.playGentleMiss();
        this._render();
        shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
      }
    };

    body.querySelector("#lbmLpCustomBtn").onclick = submitCustom;
    input.onkeydown = (e) => { if (e.key === "Enter") submitCustom(); };
  }

  async _uploadFileToStudioStorage(file, mimeType) {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error("Please sign in before uploading files.");

    let uploadTarget = file;
    if (mimeType.startsWith("image/")) {
      uploadTarget = await compressImageIfNeeded(file);
    }

    const safeName = String(uploadTarget.name || "upload")
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .slice(0, 90);
    const path = `studio_uploads/${uid}/${Date.now()}_${safeName}`;
    const fileRef = storageRef(storage, path);

    await new Promise((resolve, reject) => {
      const task = uploadBytesResumable(fileRef, uploadTarget, {
        contentType: uploadTarget.type || mimeType || "application/octet-stream"
      });
      task.on(
        "state_changed",
        (snap) => {
          const pct = snap.totalBytes ? Math.round((snap.bytesTransferred / snap.totalBytes) * 100) : 0;
          if (pct !== this.state.uploadProgressPct) {
            this.state.uploadProgressPct = pct;
            const fill = this.overlay.querySelector(".lbm-upload-fill");
            if (fill) fill.style.width = `${pct}%`;
          }
        },
        (err) => reject(err),
        () => resolve()
      );
    });

    this.state.uploadProgressPct = 100;
    return {
      storagePath: path,
      mimeType: uploadTarget.type || mimeType,
      fileName: uploadTarget.name,
      fileSizeBytes: uploadTarget.size
    };
  }

  async _applyPreparedResult(data) {
    const s = this.state;
    if (data?.inferredBricks && s.materialFirst) {
      const ib = data.inferredBricks;
      if (ib.cefrLevel) s.cefrLevel = ib.cefrLevel;
      if (ib.theme) {
        s.theme = ib.theme;
        const matchT = this.themes.find((t) => t.name.toLowerCase() === ib.theme.toLowerCase());
        s.themeId = matchT ? matchT.id : null;
      }
      if (ib.learningPointName) {
        s.learningPointName = ib.learningPointName;
        s.learningPointCefr = ib.cefrLevel || s.cefrLevel || "";
        s.learningPointProfile = ib.learningPointProfile || "";
        const matchL = this.learningPoints.find((l) => l.name.toLowerCase() === ib.learningPointName.toLowerCase());
        s.learningPointId = matchL ? matchL.id : null;
      }
    }

    s.sourceMode = data.sourceMode || s.sourceMode;
    s.sourceTitle = data.titleSuggestion || "";
    s.citations = Array.isArray(data.citations) ? data.citations : [];
    s.mainText = data.mainText || "";
    s.paragraphs = data.paragraphs || [];
    s.videoClips = data.videoClips || [];
    s.transcriptSegments = data.transcriptSegments || [];
    s.captionGrounded = typeof data.captionGrounded === "boolean" ? data.captionGrounded : (s.videoClips.some((c) => c?.captionGrounded) || null);
    s.captionsMissing = Boolean(data.captionsMissing);
    s.captionNotice = String(data.captionNotice || "");
    s.youtubeVideoId = data.youtubeVideoId || null;
    s.lessonImageUrl = data.lessonImageUrl || null;
    s.lessonVideoUrl = data.lessonVideoUrl || null;
    s.teacherBlueprint = data.teacherBlueprint || null;
    s.linkedVideoNote = data.linkedVideoNote || "";
    s.privateGoogleFile = false;
    s.title = data.titleSuggestion || `${s.theme || "Lesson"} — ${s.learningPointName || "Practice"}`;
    if (data.billing?.finalBalanceUsd !== undefined) s.walletBalanceUsd = data.billing.finalBalanceUsd;

    soundEngine.playStepConfirm(4);
    const suggestedWords = Array.isArray(data?.inferredBricks?.suggestedVocab)
      ? data.inferredBricks.suggestedVocab
      : [];
    await this._goToVocabStep(suggestedWords);
  }

  _renderStep4Source(body) {
    const s = this.state;
    const activeTab =
      s.latestOnInternet ? "latest_news" :
      ["upload", "url", "paste"].includes(s.sourceMode) ? s.sourceMode :
      s.sourceMode === "youtube" || s.sourceMode === "webpage" || s.sourceMode === "google_slides" || s.sourceMode === "google_doc" ? "url" :
      "upload";

    const urlKind = detectUrlKind(s.sourceUrl);
    const urlBadgeText =
      urlKind === "google_slides" ? "✦ Google Slides Lesson Deck detected" :
      urlKind === "youtube" ? "▶ YouTube Video (6 Start/Stop Clips) detected" :
      urlKind === "google_doc" ? "📄 Google Doc detected" :
      urlKind === "webpage" ? "🌐 Webpage Article detected" : "";

    const isDeckLikeUrl = urlKind === "google_slides" || urlKind === "google_doc";
    const isDeckOrDocFile = s.selectedFileKind === "deck" || s.selectedFileKind === "doc";
    const isMediaFile = s.selectedFileKind === "video" || s.selectedFileKind === "audio";

    body.innerHTML = `
      <div class="lbm-card" id="lbmActiveCard">
        <p class="lbm-ai-prompt">${s.materialFirst ? "Drop your existing material — Genie will build the lesson" : "How should we create the Main Text?"}</p>
        <p class="lbm-ai-sub">
          ${s.materialFirst
            ? "Upload a PowerPoint (.pptx), PDF, Word doc, image, or video — or paste a Google Slides / YouTube / Web URL. Your material auto-fills CEFR, Theme, Learning Point &amp; exercises."
            : "Upload slides, PDFs, images, or videos, paste any Google Slides / YouTube / article URL, write your own text, or pull the latest from the web."}
        </p>

        <div style="display:flex; justify-content:center; gap:8px; margin-bottom:14px; flex-wrap:wrap;">
          <button type="button" class="lbm-chip ${activeTab === "upload" ? "active" : ""}" data-tab="upload">Upload File, Deck, Image or Video</button>
          <button type="button" class="lbm-chip ${activeTab === "url" ? "active" : ""}" data-tab="url">Google Slides / YouTube / Web URL</button>
          <button type="button" class="lbm-chip ${activeTab === "paste" ? "active" : ""}" data-tab="paste">Paste/Type Text</button>
          ${!s.materialFirst ? `<button type="button" class="lbm-chip lbm-latest-web-chip ${activeTab === "latest_news" ? "active" : ""}" data-tab="latest_news">✦ Latest from the Web <span class="lbm-special-badge">New Special Feature!</span></button>` : ""}
        </div>

        ${activeTab === "upload" ? `
          <input type="file" id="lbmFileInput" accept=".pptx,.docx,.pdf,.txt,.md,image/*,.mp4,.webm,.m4v,.mov,video/mp4,video/webm,audio/*" style="display:none;" />
          <div id="lbmDropzone" class="lbm-dropzone">
            ${s.selectedFile ? `
              <div class="lbm-file-pill">
                <span>${s.selectedFileKind === "image" ? "🖼️" : isMediaFile ? "🎬" : "📑"}</span>
                <strong>${this._esc(s.selectedFile.name)}</strong>
                <span style="opacity:0.75;">(${(s.selectedFile.size / (1024 * 1024)).toFixed(1)} MB${s.selectedFileDurationSec ? ` · ${formatDurationMMSS(s.selectedFileDurationSec)}` : ""})</span>
                <button type="button" id="lbmClearFileBtn" style="background:none; border:none; color:#fda4af; cursor:pointer; font-size:1rem; padding:0 2px;" title="Remove file">✕</button>
              </div>
              <div style="font-size:0.78rem; color:#bae6fd;">${this._esc(s.selectedFileLabel)} ready for Genie analysis</div>
            ` : `
              <div style="font-size:1.5rem; line-height:1;">✦</div>
              <div style="font-size:0.95rem; font-weight:400; color:#f8fafc;">Drop a file here or <span style="color:#7dd3fc; text-decoration:underline;">browse your computer</span></div>
              <div style="font-size:0.78rem; color:#94a3b8;">PowerPoint (.pptx) · PDF · Word (.docx) · Text · Photo/Scan (JPG/PNG) · Video (MP4/WebM) · Audio (up to 10 min / 100 MB)</div>
            `}
          </div>

          ${s.selectedFileKind === "image" ? `
            <div class="lbm-opt-bar">
              <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center;">
                <button type="button" class="lbm-chip ${s.imageIntent === "ocr" ? "active" : ""}" data-imgintent="ocr" style="padding:7px 14px; font-size:0.8rem;">📄 Read Text from Image (OCR)</button>
                <button type="button" class="lbm-chip ${s.imageIntent === "scene" ? "active" : ""}" data-imgintent="scene" style="padding:7px 14px; font-size:0.8rem;">🎨 Create Lesson from Scene</button>
              </div>
              <label style="display:inline-flex; align-items:center; gap:7px; cursor:pointer;">
                <input type="checkbox" id="lbmIncludeMediaChk" ${s.includeMediaInLesson ? "checked" : ""} style="accent-color:#38bdf8;" />
                <span>Show image to students</span>
              </label>
            </div>
          ` : isMediaFile ? `
            <div class="lbm-opt-bar">
              <label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" id="lbmIncludeMediaChk" ${s.includeMediaInLesson ? "checked" : ""} style="accent-color:#38bdf8;" />
                <span>Include 6 playable video clips in student lesson</span>
              </label>
            </div>
          ` : isDeckOrDocFile ? `
            <div class="lbm-opt-bar">
              <label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" id="lbmGenieWebRefreshChk" ${s.refreshWithLatestWeb ? "checked" : ""} style="accent-color:#fbbf24;" />
                <span><strong>✦ Refresh with “Latest from the Web”</strong> (keep deck syllabus &amp; rules, update story with live web news)</span>
              </label>
              ${!s.materialFirst ? `
                <label style="display:inline-flex; align-items:center; gap:7px; cursor:pointer; color:#e2e8f0;">
                  <input type="checkbox" id="lbmAdoptDeckChk" ${s.adoptDeckPedagogy ? "checked" : ""} style="accent-color:#38bdf8;" />
                  <span>Also adopt deck’s grammar rules &amp; quiz</span>
                </label>
              ` : ""}
            </div>
          ` : ""}

          <div style="margin-top:14px;">
            <button id="lbmPrepareBtn" type="button" class="lbm-primary-btn" ${!s.selectedFile ? "disabled" : ""}>
              ${s.materialFirst ? "✦ Analyze Material & Auto-Fill Lesson →" : "Prepare Main Text →"}
            </button>
          </div>
        ` : activeTab === "url" ? `
          <div style="max-width:760px; margin:0 auto;">
            <input id="lbmSourceUrl" class="lbm-input" type="url" value="${this._esc(s.sourceUrl)}" placeholder="Paste a Google Slides, Google Doc, YouTube, or Webpage URL…" />
            <div id="lbmUrlBadgeWrap">${urlBadgeText ? `<span class="lbm-url-badge">${urlBadgeText}</span>` : ""}</div>
          </div>

          ${isDeckLikeUrl ? `
            <div class="lbm-opt-bar">
              <label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" id="lbmGenieWebRefreshChk" ${s.refreshWithLatestWeb ? "checked" : ""} style="accent-color:#fbbf24;" />
                <span><strong>✦ Refresh with “Latest from the Web”</strong> (keep deck syllabus &amp; rules, update story with live web news)</span>
              </label>
              ${!s.materialFirst ? `
                <label style="display:inline-flex; align-items:center; gap:7px; cursor:pointer; color:#e2e8f0;">
                  <input type="checkbox" id="lbmAdoptDeckChk" ${s.adoptDeckPedagogy ? "checked" : ""} style="accent-color:#38bdf8;" />
                  <span>Also adopt deck’s grammar rules &amp; quiz</span>
                </label>
              ` : ""}
            </div>
          ` : ""}

          <div style="margin-top:14px; display:flex; justify-content:center; gap:10px; flex-wrap:wrap;">
            <button id="lbmPrepareBtn" type="button" class="lbm-primary-btn">
              ${s.materialFirst ? "✦ Import & Re-Invigorate →" : "Prepare Main Text →"}
            </button>
            ${s.privateGoogleFile ? `
              <button id="lbmConnectGoogleSlidesBtn" type="button" class="lbm-secondary-btn" style="border-color:rgba(251,191,36,0.55); color:#fef3c7;">
                🔑 Connect Google Slides &amp; Retry
              </button>
            ` : ""}
          </div>
        ` : activeTab === "paste" ? `
          <div style="max-width:760px; margin:0 auto;">
            <textarea id="lbmRawText" class="lbm-textarea" rows="4" spellcheck="true" lang="en" placeholder="Paste or type your reading text / story here (minimum 40 characters)…">${this._esc(s.mainText)}</textarea>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-top:6px;">
              ${(s.cefrLevel === "A0" || s.cefrLevel === "A1") ? `
                <label style="display:inline-flex; align-items:center; gap:7px; font-size:0.78rem; color:#bae6fd; cursor:pointer; text-align:left;" title="Turns pasted grammar notes or webpage tables into short, concrete beginner stories and everyday example sentences (no grammar lectures or icons)">
                  <input id="lbmAdaptPasteChk" type="checkbox" ${s.adaptPastedToCefr ? "checked" : ""} style="width:15px; height:15px; accent-color:#38bdf8; cursor:pointer;" />
                  <span>✦ Rewrite pasted notes as simple <strong>${this._esc(s.cefrLevel)}</strong> story &amp; examples (no grammar explanations)</span>
                </label>
              ` : `<span></span>`}
              <div id="lbmCharCount" style="font-size:0.74rem; color:#94a3b8; text-align:right;">${(s.mainText || "").trim().length} / 40+ characters</div>
            </div>
          </div>
          <div style="margin-top:14px;">
            <button id="lbmPrepareBtn" type="button" class="lbm-primary-btn">Use This Text →</button>
          </div>
        ` : `
          <div style="font-size:0.86rem; color:#bae6fd; margin-bottom:10px;">
            ${s.mainText ? `Fresh story loaded for “${this._esc(s.theme)}”! Review or continue to Vocabulary:` : `Fetching a fresh real-world story for “${this._esc(s.theme)}”…`}
          </div>
          ${s.mainText ? `
            <div style="max-width:760px; margin:0 auto;">
              <textarea id="lbmRawText" class="lbm-textarea" rows="5" spellcheck="true" lang="en">${this._esc(s.mainText)}</textarea>
            </div>
            <div style="margin-top:14px; display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:10px;">
              <label style="display:inline-flex; align-items:center; gap:6px; padding:7px 12px; border-radius:999px; background:rgba(15,23,42,0.75); border:1px solid rgba(148,163,184,0.32); font-size:0.8rem; color:#cbd5e1;">
                <span>Number of Vocabulary Words:</span>
                <select id="lbmStep4VocabCount" aria-label="Number of vocabulary words to auto-select" style="background:transparent; color:#f8fafc; font-weight:600; border:none; outline:none; cursor:pointer;">
                  ${Array.from({ length: 13 }, (_, i) => i + 3).map((n) => `<option value="${n}" style="background:#0f172a; color:#f8fafc;" ${Number(s.vocabCount) === n ? "selected" : ""}>${n}</option>`).join("")}
                </select>
              </label>
              <button id="lbmContinueVocabBtn" type="button" class="lbm-primary-btn">Continue to Vocabulary →</button>
            </div>
          ` : ""}
        `}

        <div class="lbm-error-msg" id="lbmErr">${this._esc(s.errorMsg)}</div>
      </div>
    `;

    const fetchLatest = async () => {
      s.busy = true;
      s.uploadProgressPct = 0;
      s.busyText = `Searching the latest on the internet for “${s.theme}”…`;
      this._render();
      try {
        const res = await this.prepareTextFn({
          sourceMode: "latest_news",
          cefrLevel: s.cefrLevel,
          theme: s.theme,
          learningPointName: s.learningPointName
        });
        s.busy = false;
        s.sourceMode = "latest_news";
        s.mainText = res.data.mainText || "";
        s.paragraphs = res.data.paragraphs || [];
        s.sourceTitle = res.data.titleSuggestion || "";
        s.citations = Array.isArray(res.data.citations) ? res.data.citations : [];
        s.sourceUrl = res.data.sourceUrl || s.sourceUrl || "";
        s.title = res.data.titleSuggestion || `${s.theme} — ${s.learningPointName}`;
        s.videoClips = [];
        s.transcriptSegments = [];
        s.youtubeVideoId = null;
        s.lessonImageUrl = null;
        s.lessonVideoUrl = null;
        if (res.data.billing?.finalBalanceUsd !== undefined) s.walletBalanceUsd = res.data.billing.finalBalanceUsd;
        soundEngine.playStepConfirm(4);
        this._render();
      } catch (err) {
        s.busy = false;
        s.latestOnInternet = false;
        s.sourceMode = "upload";
        s.errorMsg = err.message || "Could not fetch latest news.";
        soundEngine.playGentleMiss();
        this._render();
        shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
      }
    };

    body.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.onclick = () => {
        const tab = btn.dataset.tab;
        s.errorMsg = "";
        s.privateGoogleFile = false;
        soundEngine.playTap();
        if (tab === "latest_news") {
          s.latestOnInternet = true;
          s.sourceMode = "latest_news";
          fetchLatest();
        } else {
          s.latestOnInternet = false;
          s.sourceMode = tab;
          this._render();
        }
      };
    });

    // File selection & drag-and-drop
    const handlePickedFile = async (file) => {
      if (!file) return;
      s.errorMsg = "";
      if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
        s.errorMsg = `File exceeds the ${MAX_UPLOAD_MB} MB upload limit. Please trim or compress it first.`;
        soundEngine.playGentleMiss();
        this._render();
        shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
        return;
      }
      const info = classifyFile(file);
      if (info.kind === "unsupported_video") {
        s.errorMsg = "This video format cannot be played in web browsers (for example .mpg, .avi, .wmv, or .mkv). Please convert it to standard MP4 (H.264) or WebM before uploading.";
        soundEngine.playGentleMiss();
        this._render();
        shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
        return;
      }
      if (info.kind === "unsupported") {
        s.errorMsg = "Unsupported file type. Please choose PPTX, PDF, DOCX, TXT, Image (JPG/PNG/WebP), Video (MP4/WebM), or Audio (MP3/M4A).";
        soundEngine.playGentleMiss();
        this._render();
        shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
        return;
      }
      let durSec = 0;
      if (info.kind === "video" || info.kind === "audio") {
        const mediaCheck = await inspectMediaFile(file, info.kind === "video");
        if (!mediaCheck.playable) {
          s.errorMsg = info.kind === "video"
            ? "This video's codec cannot be played in web browsers (for example MPEG-2 or HEVC). Please convert it to standard MP4 (H.264) or WebM before uploading."
            : "This audio file could not be played in your browser. Please upload a standard MP3, M4A, or WAV file.";
          soundEngine.playGentleMiss();
          this._render();
          shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
          return;
        }
        durSec = mediaCheck.durationSec;
        if (durSec > MAX_MEDIA_DURATION_SEC) {
          s.errorMsg = `This ${info.kind} is ${formatDurationMMSS(durSec)} long — please keep video/audio clips under 10 minutes.`;
          soundEngine.playGentleMiss();
          this._render();
          shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
          return;
        }
      }
      s.selectedFile = file;
      s.selectedFileKind = info.kind;
      s.selectedFileLabel = info.label;
      s.selectedFileDurationSec = durSec;
      soundEngine.playTap();
      this._render();
    };

    const fileInput = body.querySelector("#lbmFileInput");
    const dropzone = body.querySelector("#lbmDropzone");
    if (dropzone && fileInput) {
      dropzone.onclick = (e) => {
        if (e.target.closest("#lbmClearFileBtn")) return;
        fileInput.click();
      };
      fileInput.onchange = (e) => handlePickedFile(e.target.files?.[0]);
      dropzone.ondragover = (e) => { e.preventDefault(); dropzone.classList.add("dragover"); };
      dropzone.ondragleave = () => dropzone.classList.remove("dragover");
      dropzone.ondrop = (e) => {
        e.preventDefault();
        dropzone.classList.remove("dragover");
        handlePickedFile(e.dataTransfer?.files?.[0]);
      };
    }

    const clearBtn = body.querySelector("#lbmClearFileBtn");
    if (clearBtn) {
      clearBtn.onclick = (e) => {
        e.stopPropagation();
        s.selectedFile = null;
        s.selectedFileKind = "";
        s.selectedFileLabel = "";
        s.selectedFileDurationSec = 0;
        soundEngine.playTap();
        this._render();
      };
    }

    body.querySelectorAll("[data-imgintent]").forEach((btn) => {
      btn.onclick = () => {
        s.imageIntent = btn.dataset.imgintent;
        soundEngine.playTap();
        this._render();
      };
    });

    const incMedia = body.querySelector("#lbmIncludeMediaChk");
    if (incMedia) incMedia.onchange = (e) => { s.includeMediaInLesson = e.target.checked; };

    const webRefChk = body.querySelector("#lbmGenieWebRefreshChk");
    if (webRefChk) webRefChk.onchange = (e) => { s.refreshWithLatestWeb = e.target.checked; };

    const adoptChk = body.querySelector("#lbmAdoptDeckChk");
    if (adoptChk) adoptChk.onchange = (e) => { s.adoptDeckPedagogy = e.target.checked; };

    const urlInput = body.querySelector("#lbmSourceUrl");
    if (urlInput) {
      urlInput.oninput = (e) => {
        const prevKind = detectUrlKind(s.sourceUrl);
        s.sourceUrl = e.target.value;
        s.privateGoogleFile = false;
        const nextKind = detectUrlKind(s.sourceUrl);
        if ((prevKind === "google_slides" || prevKind === "google_doc") !== (nextKind === "google_slides" || nextKind === "google_doc")) {
          this._render();
          const fresh = this.overlay.querySelector("#lbmSourceUrl");
          if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
        } else {
          const wrap = body.querySelector("#lbmUrlBadgeWrap");
          if (wrap) {
            const label =
              nextKind === "google_slides" ? "✦ Google Slides Lesson Deck detected" :
              nextKind === "youtube" ? "▶ YouTube Video (6 Start/Stop Clips) detected" :
              nextKind === "google_doc" ? "📄 Google Doc detected" :
              nextKind === "webpage" ? "🌐 Webpage Article detected" : "";
            wrap.innerHTML = label ? `<span class="lbm-url-badge">${label}</span>` : "";
          }
        }
      };
    }

    const contBtn = body.querySelector("#lbmContinueVocabBtn");
    if (contBtn) {
      contBtn.onclick = () => {
        const ta = body.querySelector("#lbmRawText");
        if (ta) s.mainText = ta.value.trim();
        this._goToVocabStep();
      };
    }

    const rawArea = body.querySelector("#lbmRawText");
    const charLbl = body.querySelector("#lbmCharCount");
    if (rawArea && charLbl) {
      rawArea.oninput = () => {
        const len = rawArea.value.trim().length;
        charLbl.textContent = `${len} / 40+ characters`;
        charLbl.style.color = len >= 40 ? "#6ee7b7" : "#94a3b8";
      };
    }

    const runPrepare = async (googleAccessToken = null) => {
      s.errorMsg = "";
      if (activeTab === "paste") {
        const rawText = body.querySelector("#lbmRawText")?.value.trim() || "";
        s.mainText = rawText;
        if (rawText.length < 40) {
          s.errorMsg = "Please enter or paste at least 40 characters of lesson text.";
          soundEngine.playGentleMiss();
          this._render();
          shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
          return;
        }
        if (s.materialFirst && !s.cefrLevel) {
          s.cefrLevel = "B1";
          s.theme = "Custom Reading";
          s.learningPointName = "Core English Structures";
        }
        const adaptChk = body.querySelector("#lbmAdaptPasteChk");
        const shouldAdaptPaste = Boolean(adaptChk ? adaptChk.checked : ((s.cefrLevel === "A0" || s.cefrLevel === "A1") && s.adaptPastedToCefr));
        s.adaptPastedToCefr = shouldAdaptPaste;
        s.busy = true;
        s.uploadProgressPct = 0;
        s.busyText = shouldAdaptPaste ? `Adapting pasted text into simple ${s.cefrLevel} examples…` : "Preparing your text…";
        this._render();
        try {
          const res = await this.prepareTextFn({
            sourceMode: "paste",
            cefrLevel: s.cefrLevel,
            theme: s.theme,
            learningPointName: s.learningPointName,
            adaptToCefr: shouldAdaptPaste,
            rawText
          });
          s.busy = false;
          await this._applyPreparedResult(res.data);
        } catch (err) {
          s.busy = false;
          s.errorMsg = err.message || "Could not prepare text.";
          soundEngine.playGentleMiss();
          this._render();
          shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
        }
        return;
      }

      if (activeTab === "url") {
        const sourceUrl = (body.querySelector("#lbmSourceUrl")?.value || s.sourceUrl || "").trim();
        s.sourceUrl = sourceUrl;
        const kind = detectUrlKind(sourceUrl);
        if (!kind) {
          s.errorMsg = "Please paste a valid Google Slides, Google Doc, YouTube, or webpage URL.";
          soundEngine.playGentleMiss();
          this._render();
          shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
          return;
        }
        s.busy = true;
        s.uploadProgressPct = 0;
        s.busyText =
          kind === "google_slides"
            ? s.refreshWithLatestWeb
              ? "Reading Google Slides deck & refreshing story with Latest on the Web…"
              : "Reading Google Slides deck, extracting pedagogy & checking linked videos…"
            : kind === "youtube"
            ? "Extracting YouTube transcript & selecting 6 Start/Stop clips…"
            : kind === "google_doc"
            ? "Reading Google Doc & adapting lesson content…"
            : "Reading webpage article…";
        this._render();
        try {
          const res = await this.prepareTextFn({
            sourceMode: "url",
            sourceUrl,
            cefrLevel: s.cefrLevel,
            theme: s.theme,
            learningPointName: s.learningPointName,
            materialFirst: s.materialFirst,
            refreshWithLatestWeb: s.refreshWithLatestWeb,
            adoptDeckPedagogy: s.materialFirst ? true : s.adoptDeckPedagogy,
            includeMediaInLesson: s.includeMediaInLesson,
            googleAccessToken
          });
          s.busy = false;
          if (res.data?.privateGoogleFile) {
            s.privateGoogleFile = true;
            s.errorMsg = res.data.message;
            soundEngine.playGentleMiss();
            this._render();
            shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
            return;
          }
          if (res.data?.gatedSocial || res.data?.captionsUnavailable) {
            s.errorMsg = res.data.message;
            s.sourceMode = "paste";
            soundEngine.playGentleMiss();
            this._render();
            shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
            return;
          }
          await this._applyPreparedResult(res.data);
        } catch (err) {
          s.busy = false;
          s.errorMsg = err.message || "Could not process that URL.";
          soundEngine.playGentleMiss();
          this._render();
          shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
        }
        return;
      }

      // activeTab === "upload"
      if (!s.selectedFile) {
        s.errorMsg = "Please drop or choose a file first.";
        soundEngine.playGentleMiss();
        this._render();
        shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
        return;
      }

      const info = classifyFile(s.selectedFile);
      s.busy = true;
      s.uploadProgressPct = 2;
      s.busyText = `Uploading ${s.selectedFile.name}…`;
      this._render();

      try {
        const uploaded = await this._uploadFileToStudioStorage(s.selectedFile, info.mime);
        s.busyText =
          info.kind === "video" || info.kind === "audio"
            ? "Watching/listening with Gemini & cutting 6 timestamped clips…"
            : info.kind === "image"
            ? s.imageIntent === "ocr"
              ? "Reading text from your image & adapting to CEFR…"
              : "Creating an engaging ESL story from your scene image…"
            : s.refreshWithLatestWeb
            ? "Extracting your deck’s syllabus & refreshing story with Latest on the Web…"
            : "Analyzing your lesson material & extracting teaching blueprint…";
        this._render();

        const res = await this.prepareTextFn({
          sourceMode: "upload",
          storagePath: uploaded.storagePath,
          mimeType: uploaded.mimeType,
          fileName: uploaded.fileName,
          fileSizeBytes: uploaded.fileSizeBytes,
          mediaDurationSec: s.selectedFileDurationSec,
          cefrLevel: s.cefrLevel,
          theme: s.theme,
          learningPointName: s.learningPointName,
          materialFirst: s.materialFirst,
          imageIntent: s.imageIntent,
          includeMediaInLesson: s.includeMediaInLesson,
          refreshWithLatestWeb: s.refreshWithLatestWeb,
          adoptDeckPedagogy: s.materialFirst ? true : s.adoptDeckPedagogy
        });
        s.busy = false;
        s.uploadProgressPct = 0;
        await this._applyPreparedResult(res.data);
      } catch (err) {
        s.busy = false;
        s.uploadProgressPct = 0;
        s.errorMsg = err.message || "Upload or analysis failed.";
        soundEngine.playGentleMiss();
        this._render();
        shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
      }
    };

    const prepBtn = body.querySelector("#lbmPrepareBtn");
    if (prepBtn) prepBtn.onclick = () => runPrepare(null);

    const connectSlidesBtn = body.querySelector("#lbmConnectGoogleSlidesBtn");
    if (connectSlidesBtn) {
      connectSlidesBtn.onclick = async () => {
        try {
          const token = await requestPrivateGoogleSlidesToken();
          await runPrepare(token);
        } catch (err) {
          s.errorMsg = err.message || "Could not connect Google Slides.";
          soundEngine.playGentleMiss();
          this._render();
          shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
        }
      };
    }
  }

  async _goToVocabStep(customWords = []) {
    const s = this.state;
    const countSel = this.overlay?.querySelector("#lbmStep4VocabCount") || this.overlay?.querySelector("#lbmVocabCountSelect");
    if (countSel) {
      const n = Math.min(15, Math.max(3, Number(countSel.value) || 6));
      s.vocabCount = n;
    }
    s.step = 5;
    s.errorMsg = "";
    s.busy = true;
    s.busyText = customWords.length
      ? `Checking your ${customWords.length} vocabulary word${customWords.length === 1 ? "" : "s"} against the global library…`
      : `Selecting ${s.vocabCount || 6} target lowercase words & checking global library…`;
    this._render();
    try {
      const res = await this.inspectVocabFn({
        cefrLevel: s.cefrLevel,
        theme: s.theme,
        themeId: s.themeId,
        learningPointName: s.learningPointName,
        mainText: s.mainText,
        words: customWords,
        targetCount: s.vocabCount || 6,
        compileMode: this._computeCompileMode()
      });
      s.busy = false;
      s.inspectedVocab = res.data.words || [];
      s.customVocabInput = s.inspectedVocab.map((w) => w.word).join(", ");
      if (s.inspectedVocab.length >= 3 && s.inspectedVocab.length <= 15) {
        s.vocabCount = s.inspectedVocab.length;
      }
      s.estimatedCompileUsd = res.data.estimatedCompileUsd || 0;
      s.maxHoldUsd = res.data.maxHoldUsd || 0;
      if (typeof res.data.currentBalanceUsd === "number") s.walletBalanceUsd = res.data.currentBalanceUsd;
      this._render();
    } catch (err) {
      s.busy = false;
      s.errorMsg = err.message || "Could not inspect vocabulary.";
      soundEngine.playGentleMiss();
      this._render();
    }
  }

  _renderStep5Vocab(body) {
    const s = this.state;
    const currentCount = Math.min(15, Math.max(3, Number(s.vocabCount) || 6));
    body.innerHTML = `
      <div class="lbm-card" id="lbmActiveCard">
        <p class="lbm-ai-prompt">Review Target Vocabulary (Up to 15 · Lowercase)</p>
        <p class="lbm-ai-sub">Choose how many words AI should auto-pick (3–15), or type/edit up to 15 words directly below.</p>

        <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:8px; margin-bottom:10px;">
          <label style="display:inline-flex; align-items:center; gap:6px; padding:6px 12px; border-radius:999px; background:rgba(15,23,42,0.75); border:1px solid rgba(148,163,184,0.32); font-size:0.8rem; color:#cbd5e1;">
            <span>Number of Vocabulary Words:</span>
            <select id="lbmVocabCountSelect" aria-label="Number of vocabulary words to auto-pick" style="background:transparent; color:#f8fafc; font-weight:600; border:none; outline:none; cursor:pointer;">
              ${Array.from({ length: 13 }, (_, i) => i + 3).map((n) => `<option value="${n}" style="background:#0f172a; color:#f8fafc;" ${currentCount === n ? "selected" : ""}>${n} words</option>`).join("")}
            </select>
          </label>
          <button id="lbmAutoPickVocabBtn" type="button" class="lbm-secondary-btn" style="white-space:nowrap;">✦ Auto-Pick</button>
        </div>

        <div style="display:flex; gap:8px; margin-bottom:10px;">
          <input id="lbmVocabInput" class="lbm-input" type="text" value="${this._esc(s.customVocabInput)}" placeholder="Comma-separated lowercase words (max 15)…" />
          <button id="lbmReinspectBtn" type="button" class="lbm-secondary-btn" style="white-space:nowrap;">Check Words</button>
        </div>

        <div class="lbm-vocab-grid">
          ${s.inspectedVocab.map((v) => `
            <div class="lbm-vocab-item" style="justify-content:center; padding:12px 10px;">
              <strong style="font-size:0.98rem; font-weight:500;">${this._esc(v.word)}</strong>
            </div>
          `).join("")}
        </div>

        <div style="margin-top:14px; display:flex; justify-content:center; gap:10px;">
          <button id="lbmConfirmVocabBtn" type="button" class="lbm-primary-btn">Lock ${s.inspectedVocab.length || currentCount} Words &amp; Review →</button>
        </div>
        ${s.captionNotice ? `
          <div style="margin-top:12px; padding:10px 14px; border-radius:14px; background:rgba(245,158,11,0.12); border:1px solid rgba(251,191,36,0.38); color:#fde68a; font-size:0.78rem; line-height:1.45; text-align:left;">
            <div style="font-weight:600; margin-bottom:4px;">ℹ No YouTube Captions ([CC] Off)</div>
            <div>${this._esc(s.captionNotice)}</div>
            <button id="lbmTryAnotherYtBtn" type="button" style="margin-top:8px; background:rgba(251,191,36,0.18); border:1px solid rgba(251,191,36,0.45); color:#fef3c7; border-radius:999px; padding:4px 12px; font-size:0.75rem; font-weight:600; cursor:pointer;">← Try a [CC]-Enabled YouTube Video</button>
          </div>
        ` : ""}
        <div class="lbm-error-msg">${this._esc(s.errorMsg)}</div>
      </div>
    `;

    const parseInputWords = () =>
      (body.querySelector("#lbmVocabInput")?.value || "")
        .split(/[\s,;]+/)
        .map((w) => w.trim().toLowerCase().replace(/^[^a-z]+|[^a-z-]+$/g, ""))
        .filter((w) => w.length >= 2)
        .filter((w, i, arr) => arr.indexOf(w) === i)
        .slice(0, 15);

    body.querySelector("#lbmVocabCountSelect").onchange = (e) => {
      s.vocabCount = Math.min(15, Math.max(3, Number(e.target.value) || 6));
    };

    body.querySelector("#lbmAutoPickVocabBtn").onclick = () => {
      const sel = body.querySelector("#lbmVocabCountSelect");
      s.vocabCount = Math.min(15, Math.max(3, Number(sel?.value) || 6));
      soundEngine.playTap();
      this._goToVocabStep([]);
    };

    body.querySelector("#lbmReinspectBtn").onclick = () => {
      const list = parseInputWords();
      soundEngine.playTap();
      this._goToVocabStep(list);
    };

    body.querySelector("#lbmTryAnotherYtBtn")?.addEventListener("click", () => {
      soundEngine.playTap();
      s.step = 4;
      s.sourceMode = "url";
      s.captionsMissing = false;
      s.captionNotice = "";
      this._render();
    });

    body.querySelector("#lbmConfirmVocabBtn").onclick = async () => {
      const typed = parseInputWords();
      const inspectedList = s.inspectedVocab.map((v) => v.word);
      // If teacher typed/edited words directly without clicking Check Words first, inspect them automatically so cost & list stay exact
      if (typed.length && typed.join(",") !== inspectedList.join(",")) {
        await this._goToVocabStep(typed);
        if (s.errorMsg) return;
      }
      soundEngine.playStepConfirm(5);
      s.errorMsg = "";
      s.step = 6;
      this._render();
    };
  }

  _renderStep6Confirm(body) {
    const s = this.state;
    const mode = this._computeCompileMode();
    const isFreeClone = mode === "clone_tabs_only";
    const displayEstUsd = isFreeClone
      ? 0
      : (s.estimatedCompileUsd > 0 ? s.estimatedCompileUsd : (mode === "clone_partial" ? 0.04 : 0.12));
    const displayHoldUsd = isFreeClone
      ? 0
      : (s.maxHoldUsd > 0 ? s.maxHoldUsd : Number((displayEstUsd * 1.25).toFixed(4)));
    const insufficient = !isFreeClone && s.walletBalanceUsd < displayHoldUsd;

    body.innerHTML = `
      <div class="lbm-card" id="lbmActiveCard">
        <p class="lbm-ai-prompt">${s.isClone ? "Customize Cloned Lesson & Tabs" : "Final Review & Launch"}</p>
        ${isFreeClone ? `<p class="lbm-ai-sub">Tab-only clone detected — reuses your compiled lesson content instantly.</p>` : mode === "clone_partial" ? `<p class="lbm-ai-sub">Smart Partial Clone — adapts grammar/practice tabs to your new Learning Point (LP) while reusing Main Text &amp; media.</p>` : ""}

        <div style="margin-bottom:14px;">
          <input id="lbmTitleInput" class="lbm-input" type="text" value="${this._esc(s.title)}" placeholder="Lesson Title" />
        </div>

        ${s.teacherBlueprint ? `
          <div class="lbm-blueprint-banner">
            <strong>✦ Lesson Deck Blueprint Active</strong> — Preserving
            ${s.teacherBlueprint.grammarRules?.length || 0} grammar rules,
            ${s.teacherBlueprint.quizQuestions?.length || 0} quiz items &amp;
            ${s.teacherBlueprint.discussionPrompts?.length || 0} speaking prompts from your uploaded material.
            ${s.linkedVideoNote ? `<div style="margin-top:4px; color:#cbd5e1; font-size:0.76rem;">Note: ${this._esc(s.linkedVideoNote)}</div>` : ""}
          </div>
        ` : s.linkedVideoNote ? `
          <div class="lbm-blueprint-banner" style="color:#cbd5e1;">Note: ${this._esc(s.linkedVideoNote)}</div>
        ` : ""}

        <div style="margin-bottom:14px;">
          <div style="font-size:0.75rem; text-transform:uppercase; letter-spacing:0.08em; color:#7dd3fc; margin-bottom:8px;">Layer 3 Activity Tabs Preset</div>
          <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:8px;">
            ${Object.entries(TAB_PRESETS).map(([k, p]) => `
              <button type="button" class="lbm-chip ${s.presetKey === k ? "active" : ""}" data-preset="${k}">${p.label}</button>
            `).join("")}
          </div>
        </div>

        <!-- Opt-In Advanced AI Add-On (Defaults OFF) -->
        <div style="padding:14px; border-radius:16px; background:rgba(234,179,8,0.08); border:1px solid rgba(250,204,21,0.28); margin-bottom:16px; text-align:center;">
          <label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-size:0.86rem;" title="Optional interactive AI suite: unlocks live Acoustic Voice Pronunciation Quiz, AI Conversation Partner, and AI sentence feedback inside Recursive Word-Clearing—strictly bounded by your Hard Lesson Spend Cap.">
            <input type="checkbox" id="lbmAdvAiToggle" ${s.advancedAiEnabled ? "checked" : ""} style="width:17px; height:17px; accent-color:#facc15;" />
            <span><strong>Experience Full AI Interactive Add-On — Extra Paid Service</strong></span>
            <span title="Optional: adds Acoustic Voice Quiz, AI Chatbot, and live AI Word-Clearing sentence evaluation, capped by your Hard Lesson Spend Cap. Leave unchecked for standard lessons with unlimited student visits." style="display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; border-radius:999px; background:rgba(250,204,21,0.20); border:1px solid rgba(250,204,21,0.55); color:#fef08a; font-size:0.72rem; font-weight:700;">?</span>
          </label>
          ${s.advancedAiEnabled ? `
            <div style="display:flex; justify-content:center; gap:14px; flex-wrap:wrap; margin-top:10px; font-size:0.8rem;">
              <label><input type="checkbox" id="lbmAcqToggle" ${s.acousticQuizEnabled ? "checked" : ""} /> Acoustic Voice Quiz (3 Qs ≤10s)</label>
              <label><input type="checkbox" id="lbmChatToggle" ${s.chatbotEnabled ? "checked" : ""} /> AI Chatbot (4 Turns)</label>
              <label><input type="checkbox" id="lbmWcAiToggle" ${s.wordClearingAiEnabled ? "checked" : ""} /> AI Word-Clearing Tutor</label>
            </div>
            <div style="margin-top:10px; font-size:0.78rem; color:#fde68a;">
              Hard Lesson Spend Cap: <strong id="lbmCapValue">${this._esc(formatMoneyFromUsd(s.maxBudgetUsd))}</strong>
              <input id="lbmCapSlider" type="range" min="0.25" max="5" step="0.25" value="${s.maxBudgetUsd}" style="width:200px; vertical-align:middle; margin-left:8px;" />
            </div>
          ` : ""}
        </div>

        ${insufficient ? `
          <div style="padding:12px 16px; border-radius:14px; background:rgba(244,63,94,0.14); border:1px solid rgba(251,113,133,0.45); color:#fecdd3; font-size:0.84rem; margin-bottom:14px; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
            <span>Insufficient credit (<strong>${this._esc(formatMoneyFromUsd(s.walletBalanceUsd))}</strong> available, ~<strong>${this._esc(formatMoneyFromUsd(displayHoldUsd))}</strong> needed). Top up now without losing your lesson draft.</span>
            <button id="lbmInlineTopUpBtn" type="button" style="padding:7px 16px; border-radius:999px; background:linear-gradient(135deg, rgba(37,99,235,0.88), rgba(29,78,216,0.92)); border:1px solid rgba(147,197,253,0.72); color:#eff6ff; font-weight:700; font-size:0.8rem; cursor:pointer; white-space:nowrap;">+ Top Up Wallet</button>
          </div>
        ` : ""}

        <button id="lbmCompileBtn" type="button" class="lbm-primary-btn" ${insufficient ? "disabled" : ""}>
          ${isFreeClone ? "✦ Create Tab-Only Clone" : "✦ Confirm &amp; Compile Lesson"}
        </button>

        <div class="lbm-error-msg">${this._esc(s.errorMsg)}</div>
      </div>
    `;

    body.querySelector("#lbmTitleInput").oninput = (e) => { s.title = e.target.value; };
    body.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.onclick = () => {
        s.presetKey = btn.dataset.preset;
        s.enabledTabs = [...TAB_PRESETS[s.presetKey].tabs];
        soundEngine.playTap();
        this._render();
      };
    });

    body.querySelector("#lbmAdvAiToggle").onchange = (e) => {
      s.advancedAiEnabled = e.target.checked;
      if (s.advancedAiEnabled && !s.acousticQuizEnabled && !s.chatbotEnabled && !s.wordClearingAiEnabled) {
        s.acousticQuizEnabled = true;
        s.chatbotEnabled = true;
        s.wordClearingAiEnabled = true;
      }
      this._render();
    };
    const acq = body.querySelector("#lbmAcqToggle");
    if (acq) acq.onchange = (e) => { s.acousticQuizEnabled = e.target.checked; };
    const chat = body.querySelector("#lbmChatToggle");
    if (chat) chat.onchange = (e) => { s.chatbotEnabled = e.target.checked; };
    const wcAi = body.querySelector("#lbmWcAiToggle");
    if (wcAi) wcAi.onchange = (e) => { s.wordClearingAiEnabled = e.target.checked; };
    const cap = body.querySelector("#lbmCapSlider");
    if (cap) cap.oninput = (e) => {
      s.maxBudgetUsd = Number(e.target.value);
      const valEl = body.querySelector("#lbmCapValue");
      if (valEl) valEl.textContent = formatMoneyFromUsd(s.maxBudgetUsd);
    };

    const inlineTopUpBtn = body.querySelector("#lbmInlineTopUpBtn");
    if (inlineTopUpBtn) {
      inlineTopUpBtn.onclick = () => {
        this.walletModal.open({ initialTab: "topup" });
      };
    }

    body.querySelector("#lbmCompileBtn").onclick = async () => {
      s.busy = true;
      s.busyText = isFreeClone
        ? "Publishing cloned lesson…"
        : "Generating your Lesson";
      this._render();

      try {
        const res = await this.compileLessonFn({
          mode,
          sourceLessonId: s.sourceLessonId,
          title: s.title || `${s.theme} — ${s.learningPointName}`,
          cefrLevel: s.cefrLevel || "B1",
          theme: s.theme,
          themeId: s.themeId,
          learningPointId: s.learningPointId,
          learningPointName: s.learningPointName,
          learningPointProfile: s.learningPointProfile,
          sourceMode: s.sourceMode,
          sourceUrl: s.sourceUrl,
          sourceTitle: s.sourceTitle,
          citations: s.citations,
          youtubeVideoId: s.youtubeVideoId,
          lessonVideoUrl: s.lessonVideoUrl,
          lessonImageUrl: s.lessonImageUrl,
          teacherBlueprint: s.teacherBlueprint,
          videoClips: s.videoClips,
          transcriptSegments: s.transcriptSegments || [],
          captionGrounded: s.captionGrounded,
          paragraphs: s.paragraphs,
          mainText: s.mainText,
          vocabularyWords: s.inspectedVocab.length ? s.inspectedVocab.map((v) => v.word) : s.customVocabInput.split(/[\s,;]+/).filter(Boolean).slice(0, 15),
          enabledTabs: s.enabledTabs,
          advancedAi: {
            enabled: s.advancedAiEnabled,
            acousticQuizEnabled: s.acousticQuizEnabled,
            chatbotEnabled: s.chatbotEnabled,
            wordClearingAiEnabled: s.wordClearingAiEnabled,
            maxBudgetUsd: s.maxBudgetUsd
          }
        });

        s.busy = false;
        s.showFinale = true;
        this._render();
        soundEngine.playRainbowBoom();
        setTimeout(() => {
          s.showFinale = false;
          this.close();
          if (typeof this.onSuccess === "function") {
            this.onSuccess(res.data);
          } else {
            window.location.href = `ModuleContent.html?lessonId=${encodeURIComponent(res.data.lessonId)}`;
          }
        }, 2150);
      } catch (err) {
        s.busy = false;
        s.errorMsg = err.message || "Compilation failed. Any pre-authorized hold was automatically refunded.";
        soundEngine.playGentleMiss();
        this._render();
        shakeErrorCard(this.overlay.querySelector("#lbmActiveCard"));
      }
    };
  }
}
