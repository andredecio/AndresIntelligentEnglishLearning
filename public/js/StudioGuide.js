// public/js/StudioGuide.js
// Option A: Top-Left Living Studio Medallion + Natural Chirp 3 HD Voice & Multi-Language Companion
// - Strictly lazy-loaded on demand via guideBridge.js (0 KB / 0 DOM / 0 CPU when closed)
// - Single active <video> decoder backed by matching WebP poster + blob: preloader (zero-flash idle <-> talking swap)
// - Female (Kore) & Male (Charon) Welcome Studio hosts with instant toggle
// - Smart Audio Queue: never cuts off custom AI speech mid-sentence when user navigates to a new step
// - Auto-detecting multi-language replies + SpeechRecognition mic ($0.00) + once-per-session transparency/forget notice
// - Full cleanup of timers, listeners, video decoder, and blob: URLs on close/unload

import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";
import { functions } from "../firebase-services.js";
import { getRecentGuideActions, recordGuideAction } from "./guideBridge.js?v=avatar13";
import {
  SUPPORTED_GUIDE_LANGS,
  TEACHER_STEP_PACKS,
  TEACHER_FAQ_PACKS,
  GUIDE_LINK_LABEL,
  normalizeGuideLang,
  localeForGuideLang,
  detectAutoGuideLang,
  adaptPoliteText,
  ensureGuideLocalePack,
  hasStudioAudioPack
} from "./guideLocalePacks.js?v=lang2";

const GUIDE_OPEN_KEY = "aiLearning_guideOpen";
const GUIDE_VOICE_KEY = "aiLearning_guideVoice";
const GUIDE_HOST_KEY = "aiLearning_guideHost";
const GUIDE_HISTORY_KEY = "aiLearning_guideHistory";
const GUIDE_NOTICED_KEY = "aiLearning_guideCostNoticed";
const GUIDE_LOCALE_KEY = "aiLearning_guideLocale";
const GUIDE_POS_KEY = "aiLearning_guidePos";

const STUDIO_MEDIA_BASE = "/assets/studio/guide";
const AUDIO_FEMALE_BASE = "/assets/audio/guide";
const AUDIO_MALE_BASE = "/assets/audio/guide/male";

const askGuideFn = httpsCallable(functions, "askStudioGuide", { timeout: 60000 });
const SpeechRecognitionCtor =
  typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition || null) : null;
const HAS_NATIVE_AUDIO_RECORDER =
  typeof window !== "undefined" &&
  typeof navigator !== "undefined" &&
  Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
  typeof MediaRecorder !== "undefined";
const HAS_MIC_SUPPORT = HAS_NATIVE_AUDIO_RECORDER || Boolean(SpeechRecognitionCtor);

function esc(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Verified on-screen CSS selectors for the animated red poking pointer arrow
// preferDir: "down" | "up" keeps arrows from overlapping neighbors in tight horizontal toolbars
const POINTER_TARGETS = {
  wallet: { sel: "#lbmWalletReadout, #studioWalletPill, #openWalletBtn", preferDir: "up" },
  hub_create: { sel: "#launchLessonBuilderBtn" },
  hub_manage: { sel: "#manageContentBtn" },
  studio_start_fresh: { sel: "#lbmStartFreshBtn", preferDir: "down" },
  studio_start_reinvigorate: { sel: "#lbmStartReinvigorateBtn", preferDir: "down" },
  studio_cefr: { sel: ".lbm-cefr-grid", preferDir: "down" },
  studio_theme: { sel: "#lbmThemeInput", preferDir: "down" },
  studio_lp: { sel: "#lbmLpInput", preferDir: "down" },
  studio_prepare: { sel: "#lbmPrepareBtn" },
  studio_vocab: { sel: "#lbmVocabInput", preferDir: "down" },
  studio_vocab_confirm: { sel: "#lbmConfirmVocabBtn" },
  studio_title: { sel: "#lbmTitleInput", preferDir: "down" },
  studio_adv_ai: { sel: "#lbmAdvAiToggle" },
  studio_compile: { sel: "#lbmCompileBtn" },
  ws_create: { sel: "#createNewLessonTopBtn", preferDir: "up" },
  ws_next_course: { sel: "#nextCourseBtn", preferDir: "down" },
  ws_prev_course: { sel: "#prevCourseBtn", preferDir: "down" },
  ws_new_course: { sel: "#newCourseBtn", preferDir: "down" },
  ws_course_title: { sel: "#courseTitleInput", preferDir: "down" },
  ws_course_cefr: { sel: "#courseCefrSelect", preferDir: "down" },
  ws_course_desc: { sel: "#courseDescInput", preferDir: "down" },
  ws_intake_groups: { sel: "#courseIntakeSection", preferDir: "right" },
  ws_intake_level_check: { sel: "#assignIntakeLevelCheckBtn", preferDir: "down" },
  ws_classroom_btn: { sel: "#courseClassroomBtn", preferDir: "left" },
  ws_copy_course: { sel: "#copyCourseBtn", preferDir: "up" },
  ws_delete_course: { sel: "#deleteCourseBtn", preferDir: "up" },
  ws_search: { sel: "#lessonSearchInput", preferDir: "down" },
  ws_filter_theme: { sel: "#lessonThemeFilter", preferDir: "down" },
  ws_filter_lp: { sel: "#lessonLpFilter", preferDir: "down" },
  ws_filter_cefr: { sel: "#lessonCefrFilter", preferDir: "down" },
  ws_sort: { sel: "#lessonSortSelect", preferDir: "down" },
  ws_expand: { sel: "#toggleStretchBtn", preferDir: "down" },
  ws_drawer_open: { sel: "#drawerOpenSessionLink", preferDir: "down" },
  ws_drawer_clone: { sel: "#drawerCloneBtn", preferDir: "down" },
  ws_drawer_diff_cefr: { sel: "#drawerDiffCefrBtn", preferDir: "down" },
  ws_drawer_copy: { sel: "#drawerCopyUrlBtn", preferDir: "down" },
  ws_drawer_attach: { sel: "#drawerAttachCourseBtn", preferDir: "down" },
  ws_drawer_export: { sel: "#drawerExportPptxBtn, #drawerExportPdfBtn", preferDir: "down" },
  ws_drawer_delete: { sel: "#drawerDeleteLessonBtn", preferDir: "up" },
  ws_drawer_back: { sel: "#closeDrawerBtn", preferDir: "down" }
};

// Built-in $0.00 quick-help answers paired with pre-recorded Chirp 3 HD CDN clips (EN / TH / ZH / AR)
const LOCAL_FAQ = {
  traffic_lights: {
    clipId: "faq_traffic_lights",
    target: null,
    q: "What do Red, Amber & Green mean?",
    a: "It's a quick traffic-light status for your Course:\n• Slightly Red: New or empty Course with no lessons attached yet.\n• Slightly Amber: Has attached lesson(s) saved here, not synced to Google Classroom yet (you can still remove lessons).\n• Slightly Green: Synced with Google Classroom — Title, CEFR & Description lock to stay aligned, and new lessons you attach auto-sync."
  },
  classroom_sync: {
    clipId: "faq_classroom_sync",
    target: "ws_classroom_btn",
    q: "How do I push to Google Classroom?",
    a: "Attach at least one lesson so your Course turns Amber. A slightly greyed-out Google Classroom chalkboard icon appears at the top right of the Course card — click it once to create the Google Class and post all attached lessons. Once Green, clicking that same icon opens your class directly!"
  },
  reinvigorate: {
    clipId: "faq_reinvigorate",
    target: "studio_start_reinvigorate",
    q: "What is Re-Invigorate Existing Lesson Material?",
    a: "Upload your existing Google Slides, PowerPoint, PDF, Word doc, photo, or video. AI reads your material and automatically fills in the CEFR level, Theme, Learning Point (LP), reading passage, vocabulary, and up to 20 interactive student activities."
  },
  cefr_levels: {
    clipId: "faq_cefr_levels",
    target: "studio_cefr",
    q: "How do CEFR levels work?",
    a: "CEFR sets the English difficulty from A0 (Absolute Beginner), A1 (Starter) and A2 (Elementary) through B1 (Intermediate), B2 (Upper-Intermediate), C1 (Advanced), and C2 (Mastery). It calibrates reading complexity, vocabulary selection, and the available Learning Points (LPs)."
  },
  student_grading: {
    clipId: "faq_student_grading",
    target: "ws_drawer_open",
    q: "How do student grades sync?",
    a: "When a student clicks the assignment link in Google Classroom and signs in with their Classroom Gmail at top-right, Submit unlocks once they complete at least 75% of activities (and auto-submits at 100%). Their 1st-attempt official score locks and updates straight into your Classroom Gradebook."
  },
  wallet_cost: {
    clipId: "faq_wallet_cost",
    target: "wallet",
    q: "How does Pay-As-You-Go work?",
    a: "There is no monthly subscription — you only pay small exact usage amounts from your blue Wallet when generating AI lessons or asking custom AI Guide questions. Student visits to standard lessons and Tab-Only Clones cost $0.00."
  },
  intake_cefr: {
    clipId: "faq_intake_cefr",
    target: "ws_intake_level_check",
    q: "How does CEFR Intake Grouping work?",
    a: "Set a Course's CEFR to All to use it as a whole-year intake container. Click “✦ Assign Level Check” to post the $0.00 A0–C2 diagnostic — students auto-sort into live CEFR groups as they finish (with 1-click teacher override). Then open any lesson, click “✦ Differentiate by CEFR”, and publish: each CEFR version goes privately only to students in its matching CEFR band!"
  }
};

function buildRunningGuidance(ctx) {
  const screen = ctx?.screen || "hub";
  const cefr = ctx?.cefrLevel ? ` (${ctx.cefrLevel})` : "";

  if (screen === "hub") {
    return {
      key: "hub",
      clipId: "hub",
      target: "hub_create",
      text: "You're on the AI Learning Launch Hub. Click “✦ Create New Lesson” to build or re-invigorate a lesson, or click “Manage Courses & Lessons” to organize courses and sync with Google Classroom.",
      chips: ["reinvigorate", "wallet_cost", "classroom_sync"]
    };
  }

  if (screen === "studio") {
    const step = Number(ctx?.step ?? 0);
    if (step === 0) {
      return {
        key: "studio:0",
        clipId: "studio_0",
        target: "studio_start_fresh",
        text: "You're at the start of AI Lesson Studio. Pick “✦ Create New Lesson” to build step by step from scratch, or “✦ Re-Invigorate Existing Lesson Material” if you already have slides, a PDF, a photo, or a video.",
        chips: ["reinvigorate", "cefr_levels", "wallet_cost"]
      };
    }
    if (step === 1) {
      return {
        key: "studio:1",
        clipId: "studio_1",
        target: "studio_cefr",
        text: "Step 1 of 6 — choose the English Level (CEFR). Click A0 through C2 to set reading difficulty, vocabulary, and grammar, and you'll move straight to Theme.",
        chips: ["cefr_levels", "wallet_cost"]
      };
    }
    if (step === 2) {
      return {
        key: `studio:2:${ctx?.cefrLevel || ""}`,
        clipId: "studio_2",
        target: "studio_theme",
        text: `Step 2 of 6 — choose a Theme for your${cefr} lesson. Click any Theme chip below, or type your own topic and press “Use Custom”.`,
        chips: ["cefr_levels", "wallet_cost"]
      };
    }
    if (step === 3) {
      const themePart = ctx?.theme ? ` on “${ctx.theme}”` : "";
      return {
        key: `studio:3:${ctx?.cefrLevel || ""}:${ctx?.theme || ""}`,
        clipId: "studio_3",
        target: "studio_lp",
        text: `Step 3 of 6 — pick the core Learning Point (LP) for your${cefr} lesson${themePart}. Click a matching chip, or type your own grammar or pronunciation Learning Point (LP) and click “Validate & Use”.`,
        chips: ["cefr_levels", "wallet_cost"]
      };
    }
    if (step === 4) {
      if (ctx?.materialFirst) {
        return {
          key: "studio:4:reinvigorate",
          clipId: "studio_4_reinvigorate",
          target: "studio_prepare",
          text: "Re-Invigorate Upload — drop a PowerPoint, PDF, Word doc, photo, or video, or paste a Google Slides / YouTube link, then click Import so AI auto-fills your lesson.",
          chips: ["reinvigorate", "wallet_cost"]
        };
      }
      return {
        key: `studio:4:${ctx?.cefrLevel || ""}:${ctx?.learningPoint || ""}`,
        clipId: "studio_4",
        target: "studio_prepare",
        text: "Step 4 of 6 — create your Main Text. Pick Upload, URL, Paste/Type Text, or Latest from the Web (New Special Feature!), then click “Prepare Main Text →”.",
        chips: ["reinvigorate", "wallet_cost"]
      };
    }
    if (step === 5) {
      return {
        key: "studio:5",
        clipId: "studio_5",
        target: "studio_vocab",
        text: "Step 5 of 6 — Vocabulary Review. Check or edit the target words (each gets clear natural pronunciation, syllables, phonemes & art automatically), then click Next.",
        chips: ["wallet_cost", "student_grading"]
      };
    }
    return {
      key: "studio:6",
      clipId: "studio_6",
      target: "studio_compile",
      text: "Step 6 of 6 — Final Review & Compile. Check the Lesson Title, pick your activity set (leave Experience Full AI Interactive Add-On unchecked for $0.00 student visits), and click “Confirm & Compile Lesson”.",
      chips: ["wallet_cost", "student_grading"]
    };
  }

  if (screen === "workspace") {
    if (ctx?.drawerOpen) {
      return {
        key: "workspace:drawer",
        clipId: "workspace_drawer",
        target: "ws_drawer_open",
        text: "Lesson Detail view — launch “Open Student Lesson”, clone & customize with AI, differentiate by CEFR for mixed-level classes, export PDF/PowerPoint/Slides, or inspect Course-scoped student grades.",
        chips: ["intake_cefr", "student_grading", "classroom_sync"]
      };
    }
    if (ctx?.isExpanded) {
      return {
        key: "workspace:expanded",
        clipId: "workspace_expanded",
        target: "ws_search",
        text: "Expanded Lessons View — active Search, Theme, Learning Point, or CEFR filters highlight red. Click “Back” anytime to return to your Course split view.",
        chips: ["traffic_lights", "classroom_sync"]
      };
    }
    const cs = ctx?.courseState || "none";
    if (cs === "red") {
      return {
        key: "workspace:red",
        clipId: "workspace_red",
        target: "ws_course_title",
        text: "Your Course card is slightly Red because no lessons are attached yet. Type a Title and pick a CEFR level (or leave it on All for a mixed-level Intake Class), then click “+ Add to Course” on the right.",
        chips: ["intake_cefr", "traffic_lights", "classroom_sync"]
      };
    }
    if (cs === "amber") {
      return {
        key: "workspace:amber",
        clipId: "workspace_amber",
        target: "ws_classroom_btn",
        text: "Your Course card is Amber — lessons are saved here, not synced to Google Classroom yet. Click the greyed-out Classroom icon at top-right of the Course card when ready to push it.",
        chips: ["classroom_sync", "intake_cefr", "traffic_lights"]
      };
    }
    if (cs === "green") {
      return {
        key: "workspace:green",
        clipId: "workspace_green",
        target: "ws_classroom_btn",
        text: "Your Course card is Green — synced with Google Classroom! Click the Classroom icon to open your class directly, or attach another matching lesson to auto-sync it.",
        chips: ["intake_cefr", "student_grading", "traffic_lights"]
      };
    }
    return {
      key: "workspace:none",
      clipId: "workspace_none",
      target: "ws_next_course",
      text: "Courses & Lessons Workspace (No Course Selected). Click “Next >” above the left box to browse Courses, “+ New” to start one, or open any Lesson on the right.",
      chips: ["traffic_lights", "classroom_sync", "student_grading"]
    };
  }

  return {
    key: "generic",
    clipId: "hub",
    target: null,
    text: "I'm your AI Learning Guide. Ask me anything by typing or tapping the microphone in any language!",
    chips: ["traffic_lights", "classroom_sync", "wallet_cost"]
  };
}

function injectGuideStyles() {
  if (document.getElementById("aiStudioGuideStyles")) return;
  const style = document.createElement("style");
  style.id = "aiStudioGuideStyles";
  style.textContent = `
    #aiStudioGuideRoot {
      position: fixed;
      left: 16px;
      top: 66px;
      z-index: 10040;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      width: min(252px, calc(100vw - 24px));
      pointer-events: none;
      font-family: 'Segoe UI Variable Display', 'Segoe UI', system-ui, -apple-system, sans-serif;
      color: #f8fafc;
    }
    #aiStudioGuideRoot.hidden { display: none !important; }
    .asg-medallion-wrap {
      position: relative;
      width: 140px;
      height: 140px;
      flex-shrink: 0;
      pointer-events: auto;
    }
    .asg-halo {
      position: absolute;
      inset: -6px;
      border-radius: 9999px;
      border: 2px solid rgba(56, 189, 248, 0.32);
      pointer-events: none;
      transition: border-color 0.25s ease, opacity 0.25s ease;
    }
    .asg-medallion-wrap[data-state="speaking"] .asg-halo {
      border-color: rgba(251, 191, 36, 0.85);
      animation: asgHaloPulse 1.3s ease-in-out infinite;
    }
    .asg-medallion-wrap[data-state="listening"] .asg-halo {
      border-color: rgba(251, 113, 133, 0.88);
      animation: asgListenPulse 1.1s ease-out infinite;
    }
    .asg-medallion-wrap[data-state="thinking"] .asg-halo {
      border-color: rgba(56, 189, 248, 0.78);
      border-top-color: #f8fafc;
      animation: asgOrbitSpin 1.35s linear infinite;
    }
    .asg-portrait-shell {
      position: relative;
      width: 100%;
      height: 100%;
      border-radius: 9999px;
      overflow: hidden;
      background: #0b1326;
      border: 2px solid rgba(186, 230, 253, 0.45);
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    .asg-portrait-shell:active,
    #aiStudioGuideRoot.is-dragging .asg-portrait-shell,
    #aiStudioGuideRoot.is-dragging .asg-ribbon-head {
      cursor: grabbing;
    }
    .asg-poster, .asg-video {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center;
      border-radius: 9999px;
      display: block;
    }
    .asg-video {
      opacity: 0;
      transition: opacity 0.22s ease;
    }
    .asg-video.is-ready {
      opacity: 1;
    }
    .asg-status-pill {
      position: absolute;
      left: 50%;
      bottom: -8px;
      transform: translateX(-50%);
      padding: 2px 9px;
      border-radius: 9999px;
      background: rgba(10, 17, 34, 0.94);
      border: 1px solid rgba(147, 197, 253, 0.45);
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.02em;
      color: #e0f2fe;
      white-space: nowrap;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
      pointer-events: none;
    }
    .asg-orbit-btn {
      position: absolute;
      width: 30px;
      height: 30px;
      border-radius: 9999px;
      background: rgba(10, 17, 34, 0.92);
      border: 1px solid rgba(203, 213, 225, 0.34);
      color: #f1f5f9;
      font-size: 13px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
      transition: transform 0.15s ease, background-color 0.15s ease, border-color 0.15s ease;
    }
    .asg-orbit-btn:hover {
      transform: scale(1.07);
      background: rgba(30, 58, 138, 0.92);
      border-color: rgba(147, 197, 253, 0.72);
    }
    .asg-orbit-close { top: -2px; right: -2px; }
    .asg-orbit-host { top: 44%; left: -12px; transform: translateY(-50%); }
    .asg-orbit-host:hover { transform: translateY(-50%) scale(1.07); }
    .asg-orbit-voice { bottom: 6px; left: -6px; }
    .asg-orbit-log { bottom: 6px; right: -6px; }
    .asg-orbit-btn[aria-pressed="true"] {
      background: rgba(37, 99, 235, 0.85);
      border-color: rgba(147, 197, 253, 0.82);
    }
    .asg-column {
      display: flex;
      flex-direction: column;
      gap: 7px;
      width: 100%;
      min-width: 0;
      pointer-events: none;
    }
    .asg-ribbon {
      pointer-events: auto;
      padding: 10px 12px;
      border-radius: 16px;
      background: rgba(10, 17, 34, 0.90);
      border: 1px solid rgba(125, 211, 252, 0.36);
      box-shadow: 0 14px 34px rgba(0, 0, 0, 0.52);
      backdrop-filter: blur(10px);
    }
    .asg-ribbon-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-bottom: 4px;
      font-size: 10.5px;
      color: #93c5fd;
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    .asg-ribbon-text {
      font-size: 12px;
      line-height: 1.45;
      color: #f1f5f9;
      white-space: pre-line;
      max-height: 142px;
      overflow-y: auto;
      scrollbar-width: thin;
      scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
    }
    .asg-notice {
      margin-top: 8px;
      padding: 7px 10px;
      border-radius: 11px;
      background: rgba(30, 58, 138, 0.38);
      border: 1px solid rgba(147, 197, 253, 0.35);
      font-size: 11px;
      line-height: 1.4;
      color: #dbeafe;
    }
    .asg-notice.hidden { display: none; }
    .asg-command {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 6px;
      border-radius: 9999px;
      background: rgba(10, 17, 34, 0.92);
      border: 1px solid rgba(147, 197, 253, 0.34);
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.48);
      backdrop-filter: blur(10px);
    }
    .asg-mic-btn {
      width: 34px;
      height: 34px;
      border-radius: 9999px;
      border: 1px solid rgba(148, 163, 184, 0.32);
      background: rgba(255, 255, 255, 0.08);
      color: #f1f5f9;
      font-size: 14px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .asg-mic-btn.is-listening {
      background: rgba(225, 29, 72, 0.72);
      border-color: rgba(253, 164, 175, 0.9);
      color: #fff1f2;
    }
    .asg-input {
      flex: 1;
      min-width: 0;
      padding: 6px 8px;
      border: none;
      background: transparent;
      color: #f8fafc;
      font-size: 12.5px;
      outline: none;
    }
    .asg-input::placeholder { color: #94a3b8; }
    .asg-send-btn {
      padding: 7px 14px;
      border-radius: 9999px;
      border: 1px solid rgba(147, 197, 253, 0.55);
      background: linear-gradient(135deg, rgba(37, 99, 235, 0.92), rgba(59, 130, 246, 0.92));
      color: #ffffff;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      flex-shrink: 0;
    }
    .asg-send-btn:disabled { opacity: 0.55; cursor: wait; }
    .asg-drawer {
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 7px;
      max-height: min(240px, calc(100dvh - 410px));
      padding: 9px 11px;
      border-radius: 16px;
      background: rgba(9, 15, 30, 0.94);
      border: 1px solid rgba(147, 197, 253, 0.30);
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.58);
      backdrop-filter: blur(10px);
      overflow: hidden;
    }
    .asg-drawer.hidden { display: none; }
    .asg-log-list {
      flex: 1;
      min-height: 80px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-right: 2px;
      scrollbar-width: thin;
      scrollbar-color: rgba(148, 163, 184, 0.3) transparent;
    }
    .asg-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      padding-top: 6px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }
    .asg-chip {
      padding: 4px 9px;
      border-radius: 9999px;
      background: rgba(56, 189, 248, 0.14);
      border: 1px solid rgba(125, 211, 252, 0.32);
      color: #bae6fd;
      font-size: 11px;
      cursor: pointer;
      text-align: left;
      line-height: 1.25;
    }
    .asg-chip:hover {
      background: rgba(56, 189, 248, 0.26);
    }
    .asg-wave {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      height: 12px;
      opacity: 0;
      transition: opacity 0.2s ease;
    }
    .asg-wave.is-active { opacity: 1; }
    .asg-wave span {
      display: inline-block;
      width: 2.5px;
      height: 100%;
      border-radius: 999px;
      background: #fbbf24;
      transform-origin: center;
      animation: asgWaveBar 0.72s ease-in-out infinite;
    }
    .asg-wave span:nth-child(2) { animation-delay: 0.14s; }
    .asg-wave span:nth-child(3) { animation-delay: 0.28s; }
    .asg-wave span:nth-child(4) { animation-delay: 0.42s; }
    @keyframes asgHaloPulse {
      0%, 100% { transform: scale(1); opacity: 0.65; }
      50% { transform: scale(1.06); opacity: 1; }
    }
    @keyframes asgListenPulse {
      0% { transform: scale(1); opacity: 0.9; }
      100% { transform: scale(1.14); opacity: 0.15; }
    }
    @keyframes asgOrbitSpin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes asgWaveBar {
      0%, 100% { transform: scaleY(0.28); }
      50% { transform: scaleY(1); }
    }
    @media (max-width: 640px) {
      #aiStudioGuideRoot {
        left: 10px;
        top: 56px;
        gap: 8px;
        width: min(232px, calc(100vw - 20px));
      }
      .asg-medallion-wrap {
        width: 88px;
        height: 88px;
      }
      .asg-orbit-btn {
        width: 26px;
        height: 26px;
        font-size: 11px;
      }
      .asg-ribbon { padding: 8px 10px; }
      .asg-ribbon-text { font-size: 11.5px; max-height: 112px; }
    }
    @media (max-height: 440px) and (orientation: landscape) {
      #aiStudioGuideRoot {
        top: 46px;
        width: min(228px, calc(100vw - 20px));
        gap: 6px;
      }
      .asg-medallion-wrap { width: 74px; height: 74px; }
      .asg-ribbon-text { max-height: 76px; }
    }
    #asgRedArrow {
      position: fixed;
      z-index: 10039;
      width: 46px;
      height: 46px;
      pointer-events: none;
      display: flex;
      align-items: center;
      justify-content: center;
      will-change: transform;
    }
    #asgRedArrow.hidden { display: none !important; }
    #asgRedArrow .asg-arrow-inner {
      width: 44px;
      height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    #asgRedArrow[data-dir="right"] .asg-arrow-inner { animation: asgPokeRight 0.95s ease-in-out infinite; }
    #asgRedArrow[data-dir="left"] .asg-arrow-inner { animation: asgPokeLeft 0.95s ease-in-out infinite; }
    #asgRedArrow[data-dir="down"] .asg-arrow-inner { animation: asgPokeDown 0.95s ease-in-out infinite; }
    #asgRedArrow[data-dir="up"] .asg-arrow-inner { animation: asgPokeUp 0.95s ease-in-out infinite; }
    @keyframes asgPokeRight {
      0%, 100% { transform: translateX(-8px); }
      45% { transform: translateX(4px); }
      65% { transform: translateX(-2px); }
      82% { transform: translateX(4px); }
    }
    @keyframes asgPokeLeft {
      0%, 100% { transform: translateX(8px); }
      45% { transform: translateX(-4px); }
      65% { transform: translateX(2px); }
      82% { transform: translateX(-4px); }
    }
    @keyframes asgPokeDown {
      0%, 100% { transform: translateY(-8px); }
      45% { transform: translateY(4px); }
      65% { transform: translateY(-2px); }
      82% { transform: translateY(4px); }
    }
    @keyframes asgPokeUp {
      0%, 100% { transform: translateY(8px); }
      45% { transform: translateY(-4px); }
      65% { transform: translateY(2px); }
      82% { transform: translateY(-4px); }
    }
    @media (prefers-reduced-motion: reduce) {
      .asg-halo, .asg-wave span, #asgRedArrow .asg-arrow-inner { animation: none !important; }
    }
  `;
  document.head.appendChild(style);
}

class StudioGuideMedallion {
  constructor() {
    this.isOpen = false;
    this.voiceOn = this._readVoicePref();
    this.hostGender = this._readHostPref(); // "female" | "male"
    this.drawerOpen = false;
    this.busy = false;
    this.listening = false;
    this.recognition = null;
    this.mediaRecorder = null;
    this.mediaStream = null;
    this.audioCtx = null;
    this.silenceTimer = null;
    this.recordStartMs = 0;
    this.recordHasSpeech = false;
    this.recordCancelled = false;
    this.lastReplyLocale = this._readLocalePref();

    // Web Audio RAM playback engine (eliminates hardware wake-up clipping on first syllables)
    // + fallback HTMLAudioElement if Web Audio is unavailable
    this.playCtx = null;
    this.activeBufferSource = null;
    this.lipSyncTimer = null;
    this.audioBufferCache = new Map(); // url -> AudioBuffer
    this.audioPlaySeq = 0;
    this.isAudioPlaying = false;
    this.audioEl = new Audio();
    this.audioEl.preload = "auto";
    this.playingKind = "none"; // "none" | "custom_ai" | "step_clip" | "faq"
    this.pendingStepGuidance = null;
    this.queueTimer = null;

    // Single video decoder + blob cache for active host (calm 20s 2-part idle + 20s 2-part seamless talking)
    this.videoBlobCache = new Map(); // key: "female_idle_1" etc. -> blobUrl
    this.currentVideoKey = "";
    this.idleVariant = 1; // Alternates 1 (up+right) <-> 2 (down+left) every 10s
    this.talkingVariant = 1; // Alternates 1 <-> 2 every 10s (20s non-repeating seamless talking cycle)
    this.preloadToken = 0;

    this.lastContext = { screen: "hub" };
    this.lastGuidanceKey = "";
    this.messages = this._readSessionHistory();
    this.currentChips = [];
    this.showNoticeInRibbon = false;

    this.el = null;
    this.videoEl = null;
    this.posterEl = null;
    this.arrowEl = null;
    this.activeTargetEl = null;
    this.activeTargetKey = null;
    this.arrowDismissTimer = null;
    this._onTargetInteracted = () => this._hidePointer();
    this._onPointerReposition = () => {
      if (this.isOpen && this.activeTargetEl) this._positionPointer();
    };

    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
    this._onResize = () => {
      if (this.isOpen) {
        this._clampPosition();
        if (this.activeTargetEl) this._positionPointer();
      }
    };
    this._onPageHide = () => {
      this._hidePointer();
      this._cleanupRecorder();
      this._cleanupPlayCtx();
      this._cleanupBlobs();
    };

    injectGuideStyles();
    this._mountDom();
    this._bindAudioEvents();
    document.addEventListener("visibilitychange", this._onVisibilityChange);
    window.addEventListener("resize", this._onResize);
    window.addEventListener("scroll", this._onPointerReposition, { passive: true, capture: true });
    window.addEventListener("pagehide", this._onPageHide);
  }

  _readVoicePref() {
    try {
      const val = localStorage.getItem(GUIDE_VOICE_KEY);
      return val === null ? true : val === "1"; // Default natural Voice ON for Avatar Mode
    } catch (_) {
      return true;
    }
  }

  _writeVoicePref(on) {
    try { localStorage.setItem(GUIDE_VOICE_KEY, on ? "1" : "0"); } catch (_) {}
  }

  _readHostPref() {
    try {
      return localStorage.getItem(GUIDE_HOST_KEY) === "male" ? "male" : "female";
    } catch (_) {
      return "female";
    }
  }

  _writeHostPref(gender) {
    try { localStorage.setItem(GUIDE_HOST_KEY, gender === "male" ? "male" : "female"); } catch (_) {}
  }

  _readLocalePref() {
    try {
      const saved = localStorage.getItem(GUIDE_LOCALE_KEY) || sessionStorage.getItem(GUIDE_LOCALE_KEY);
      if (saved) return saved;
    } catch (_) {}
    return localeForGuideLang(detectAutoGuideLang());
  }

  _langMode() {
    return normalizeGuideLang(this.lastReplyLocale || "en");
  }

  _writeLocalePref(loc, { broadcast = true } = {}) {
    if (!loc) return;
    const prevLang = this._langMode();
    this.lastReplyLocale = loc;
    const nextLang = this._langMode();
    try { localStorage.setItem(GUIDE_LOCALE_KEY, loc); } catch (_) {}
    try { sessionStorage.setItem(GUIDE_LOCALE_KEY, loc); } catch (_) {}
    const sel = this.el?.querySelector("#asgLangSelect");
    if (sel) sel.value = nextLang;
    if (nextLang !== prevLang && this.currentChips?.length) {
      ensureGuideLocalePack(nextLang).then(() => this._renderChips(this.currentChips));
    } else if (nextLang !== "en") {
      ensureGuideLocalePack(nextLang);
    }
    if (broadcast) {
      window.dispatchEvent(new CustomEvent("aiLearning:guideLocaleChanged", { detail: { lang: nextLang, locale: loc } }));
    }
  }

  _readSessionHistory() {
    try {
      const raw = sessionStorage.getItem(GUIDE_HISTORY_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      return arr
        .slice(-12)
        .filter((m) => m && (m.role === "user" || m.role === "guide") && typeof m.text === "string")
        .map((m) => ({ role: m.role, text: m.text, clipId: m.clipId || null }));
    } catch (_) {
      return [];
    }
  }

  _saveSessionHistory() {
    try {
      const compact = this.messages.slice(-12).map((m) => ({
        role: m.role,
        text: m.text,
        clipId: m.clipId || null
      }));
      sessionStorage.setItem(GUIDE_HISTORY_KEY, JSON.stringify(compact));
    } catch (_) {}
  }

  _writeOpenPref(open) {
    try { sessionStorage.setItem(GUIDE_OPEN_KEY, open ? "1" : "0"); } catch (_) {}
    window.dispatchEvent(new CustomEvent("aiLearning:guideStateChanged", { detail: { open: Boolean(open) } }));
  }

  _hasShownSessionNotice() {
    try { return sessionStorage.getItem(GUIDE_NOTICED_KEY) === "1"; } catch (_) { return false; }
  }

  _markSessionNoticeShown() {
    try { sessionStorage.setItem(GUIDE_NOTICED_KEY, "1"); } catch (_) {}
  }

  _hostMeta() {
    const lang = this._langMode();
    if (this.hostGender === "male") {
      return {
        label: "Oliver · Studio Guide",
        poster: `${STUDIO_MEDIA_BASE}/male_poster.webp`,
        idle1Url: `${STUDIO_MEDIA_BASE}/male_idle_1.mp4`,
        idle2Url: `${STUDIO_MEDIA_BASE}/male_idle_2.mp4`,
        talking1Url: `${STUDIO_MEDIA_BASE}/male_talking_1.mp4`,
        talking2Url: `${STUDIO_MEDIA_BASE}/male_talking_2.mp4`,
        audioBase: lang === "en" ? AUDIO_MALE_BASE : `${AUDIO_FEMALE_BASE}/${lang}/male`
      };
    }
    return {
      label: "Clara · Studio Guide",
      poster: `${STUDIO_MEDIA_BASE}/female_poster.webp`,
      idle1Url: `${STUDIO_MEDIA_BASE}/female_idle_1.mp4`,
      idle2Url: `${STUDIO_MEDIA_BASE}/female_idle_2.mp4`,
      talking1Url: `${STUDIO_MEDIA_BASE}/female_talking_1.mp4`,
      talking2Url: `${STUDIO_MEDIA_BASE}/female_talking_2.mp4`,
      audioBase: lang === "en" ? AUDIO_FEMALE_BASE : `${AUDIO_FEMALE_BASE}/${lang}/female`
    };
  }

  _setVisualState(state) {
    // state: "idle" | "speaking" | "listening" | "thinking"
    const wrap = this.el?.querySelector(".asg-medallion-wrap");
    const pill = this.el?.querySelector("#asgStatusPill");
    const wave = this.el?.querySelector("#asgWave");
    if (wrap) wrap.dataset.state = state;

    if (pill) {
      if (state === "speaking") pill.textContent = "Speaking";
      else if (state === "listening") pill.textContent = "Listening…";
      else if (state === "thinking") pill.textContent = "Thinking…";
      else pill.textContent = this.hostGender === "male" ? "Oliver" : "Clara";
    }
    if (wave) wave.classList.toggle("is-active", state === "speaking");

    // Swap single <video> seamlessly between talking.mp4 and idle.mp4
    this._switchVideoLoop(state === "speaking" ? "talking" : "idle");
  }

  async _preloadHostVideos(gender) {
    const token = ++this.preloadToken;
    const prefix = gender === "male" ? "male" : "female";
    const pairs = [
      [`${gender}_idle_1`, `${STUDIO_MEDIA_BASE}/${prefix}_idle_1.mp4`],
      [`${gender}_talking_1`, `${STUDIO_MEDIA_BASE}/${prefix}_talking_1.mp4`],
      [`${gender}_talking_2`, `${STUDIO_MEDIA_BASE}/${prefix}_talking_2.mp4`],
      [`${gender}_idle_2`, `${STUDIO_MEDIA_BASE}/${prefix}_idle_2.mp4`]
    ];

    for (const [key, url] of pairs) {
      if (token !== this.preloadToken || !this.isOpen) return;
      if (this.videoBlobCache.has(key)) continue;
      try {
        const res = await fetch(url, { cache: "force-cache" });
        if (!res.ok) continue;
        const blob = await res.blob();
        if (token !== this.preloadToken || !this.isOpen) return;
        const blobUrl = URL.createObjectURL(blob);
        this.videoBlobCache.set(key, blobUrl);
        if (key === `${this.hostGender}_idle_${this.idleVariant}` && this.playingKind === "none") {
          this._switchVideoLoop("idle");
        } else if (key === `${this.hostGender}_talking_${this.talkingVariant}` && this.playingKind !== "none" && !this.videoEl?.src?.startsWith("blob:")) {
          this._switchVideoLoop("talking");
        }
      } catch (_) {}
    }
  }

  _switchVideoLoop(mode, { forceSwap = false } = {}) {
    if (!this.videoEl || !this.isOpen) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.videoEl.pause();
      this.videoEl.classList.remove("is-ready");
      return;
    }

    const isTalking = mode === "talking";
    if (isTalking && !forceSwap && !this.currentVideoKey.includes("_talking_")) {
      this.talkingVariant = this.talkingVariant === 1 ? 2 : 1;
    }
    const key = isTalking
      ? `${this.hostGender}_talking_${this.talkingVariant}`
      : `${this.hostGender}_idle_${this.idleVariant}`;
    if (!forceSwap && this.currentVideoKey === key && !this.videoEl.paused) return;

    const meta = this._hostMeta();
    const fallbackUrl = isTalking
      ? (this.talkingVariant === 2 ? meta.talking2Url : meta.talking1Url)
      : (this.idleVariant === 2 ? meta.idle2Url : meta.idle1Url);
    const targetSrc = this.videoBlobCache.get(key) || fallbackUrl;

    this.currentVideoKey = key;
    this.videoEl.loop = false; // Seamless 20s 2-part cycle for both talking_1<->talking_2 and idle_1<->idle_2
    if (this.videoEl.src !== targetSrc) {
      this.videoEl.src = targetSrc;
      this.videoEl.load();
    }
    if (!document.hidden) {
      this.videoEl.play().catch(() => {});
    }
  }

  _handleVisibilityChange() {
    if (!this.videoEl || !this.isOpen) return;
    if (document.hidden) {
      try { this.videoEl.pause(); } catch (_) {}
    } else {
      this.videoEl.play().catch(() => {});
    }
  }

  _cleanupBlobs() {
    for (const blobUrl of this.videoBlobCache.values()) {
      try { URL.revokeObjectURL(blobUrl); } catch (_) {}
    }
    this.videoBlobCache.clear();
    this.currentVideoKey = "";
  }

  _ensurePlayCtx() {
    try {
      if (!this.playCtx) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return null;
        this.playCtx = new Ctor();
      }
      if (this.playCtx.state === "suspended") {
        this.playCtx.resume().catch(() => {});
      }
      return this.playCtx;
    } catch (_) {
      this.playCtx = null;
      return null;
    }
  }

  _stopLipSyncLoop() {
    clearTimeout(this.lipPreRollTimer);
    this.lipPreRollTimer = null;
    clearInterval(this.lipSyncTimer);
    this.lipSyncTimer = null;
    if (this.videoEl) {
      try { this.videoEl.playbackRate = 1.0; } catch (_) {}
    }
  }

  _findAudioOnsetSec(buffer) {
    try {
      const data = buffer.getChannelData(0);
      const step = Math.max(1, Math.floor(buffer.sampleRate * 0.002));
      for (let i = 0; i < data.length; i += step) {
        if (Math.abs(data[i]) > 0.015) return i / buffer.sampleRate;
      }
    } catch (_) {}
    return 0;
  }

  _startLipSyncLoop(analyser, seq, firstWordDelayMs = 180) {
    this._stopLipSyncLoop();
    if (!analyser || !this.videoEl) return;
    const buf = new Uint8Array(analyser.fftSize);
    const reducedMotion = () => Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const wave = this.el?.querySelector("#asgWave");

    const PRE_ROLL_MS = 155;
    const preRollWaitMs = Math.max(0, firstWordDelayMs - PRE_ROLL_MS);
    const activeGuardUntil = Date.now() + firstWordDelayMs + 110;
    let silentTicks = 0;

    if (preRollWaitMs > 20) {
      try {
        this.videoEl.pause();
        if (this.videoEl.readyState >= 1) this.videoEl.currentTime = 0;
      } catch (_) {}
      this.lipPreRollTimer = setTimeout(() => {
        if (seq !== this.audioPlaySeq || !this.isOpen || !this.isAudioPlaying || !this.videoEl || document.hidden || reducedMotion()) return;
        try {
          this.videoEl.playbackRate = 1.04;
          this.videoEl.play().catch(() => {});
        } catch (_) {}
      }, preRollWaitMs);
    } else if (!document.hidden && !reducedMotion()) {
      try {
        this.videoEl.playbackRate = 1.04;
        if (this.videoEl.paused) this.videoEl.play().catch(() => {});
      } catch (_) {}
    }

    this.lipSyncTimer = setInterval(() => {
      if (seq !== this.audioPlaySeq || !this.isOpen || !this.isAudioPlaying || !this.videoEl) {
        this._stopLipSyncLoop();
        return;
      }
      if (document.hidden || reducedMotion()) return;

      analyser.getByteTimeDomainData(buf);
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / buf.length);

      if (rms > 0.015) {
        silentTicks = 0;
        if (wave) wave.classList.add("is-active");
        try {
          this.videoEl.playbackRate = Math.min(1.14, Math.max(0.96, 0.96 + rms * 1.45));
        } catch (_) {}
        if (this.videoEl.paused) {
          this.videoEl.play().catch(() => {});
        }
      } else if (Date.now() >= activeGuardUntil) {
        silentTicks++;
        if (silentTicks <= 3) {
          try { this.videoEl.playbackRate = 0.84; } catch (_) {}
        } else if (silentTicks <= 7) {
          if (wave) wave.classList.remove("is-active");
          try { this.videoEl.playbackRate = 0.45; } catch (_) {}
        } else {
          if (wave) wave.classList.remove("is-active");
          if (!this.videoEl.paused) {
            try { this.videoEl.pause(); } catch (_) {}
          }
        }
      }
    }, 30);
  }

  _cleanupPlayCtx() {
    this._stopLipSyncLoop();
    if (this.activeBufferSource) {
      try {
        this.activeBufferSource.onended = null;
        this.activeBufferSource.stop();
        this.activeBufferSource.disconnect();
      } catch (_) {}
      this.activeBufferSource = null;
    }
    if (this.playCtx) {
      try { this.playCtx.close(); } catch (_) {}
      this.playCtx = null;
    }
    this.audioBufferCache.clear();
  }

  _handleAudioFinished() {
    const wasKind = this.playingKind;
    this.playingKind = "none";
    this.isAudioPlaying = false;
    if (!this.isOpen) return;

    // Smart Audio Queue: if a new screen/step arrived while AI was answering, speak it smoothly after a short breath
    if (this.pendingStepGuidance && wasKind === "custom_ai") {
      const queued = this.pendingStepGuidance;
      this.pendingStepGuidance = null;
      clearTimeout(this.queueTimer);
      this.queueTimer = setTimeout(() => {
        if (!this.isOpen || this.busy || this.listening) return;
        this._deliverStepGuidance(queued);
      }, 380);
      this._setVisualState("idle");
      return;
    }

    if (!this.busy && !this.listening) {
      this._setVisualState("idle");
    }
  }

  _bindAudioEvents() {
    this.audioEl.addEventListener("play", () => {
      this.isAudioPlaying = true;
      if (this.isOpen) this._setVisualState("speaking");
    });
    const onDone = () => this._handleAudioFinished();
    this.audioEl.addEventListener("ended", onDone);
    this.audioEl.addEventListener("error", onDone);
  }

  _stopAudio({ clearQueue = false } = {}) {
    this.audioPlaySeq++;
    this._stopLipSyncLoop();
    if (clearQueue) {
      this.pendingStepGuidance = null;
      clearTimeout(this.queueTimer);
    }
    if (this.activeBufferSource) {
      try {
        this.activeBufferSource.onended = null;
        this.activeBufferSource.stop();
        this.activeBufferSource.disconnect();
      } catch (_) {}
      this.activeBufferSource = null;
    }
    try {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
    } catch (_) {}
    this.playingKind = "none";
    this.isAudioPlaying = false;
    if (this.isOpen && !this.busy && !this.listening) {
      this._setVisualState("idle");
    }
  }

  async _decodeAudioSource(src) {
    const ctx = this._ensurePlayCtx();
    if (!ctx) return null;
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }
    if (!src.startsWith("data:") && this.audioBufferCache.has(src)) {
      return this.audioBufferCache.get(src);
    }
    let ab;
    if (src.startsWith("data:")) {
      const b64 = src.split(",")[1] || "";
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      ab = bytes.buffer;
    } else {
      const res = await fetch(src, { cache: "force-cache" });
      if (!res.ok) return null;
      ab = await res.arrayBuffer();
    }
    const decoded = await ctx.decodeAudioData(ab.slice(0));
    if (!src.startsWith("data:")) {
      if (this.audioBufferCache.size > 40) {
        const oldest = this.audioBufferCache.keys().next().value;
        this.audioBufferCache.delete(oldest);
      }
      this.audioBufferCache.set(src, decoded);
    }
    return decoded;
  }

  async _playAudioSrc(src, kind) {
    if (!this.voiceOn || !this.isOpen || !src) return;
    this._stopAudio();
    const seq = ++this.audioPlaySeq;
    this.playingKind = kind;
    this.isAudioPlaying = true;

    try {
      const ctx = this._ensurePlayCtx();
      const buffer = ctx ? await this._decodeAudioSource(src) : null;
      if (seq !== this.audioPlaySeq || !this.isOpen || !this.voiceOn) return;

      if (ctx && buffer) {
        // 180ms inaudible hardware wake-up lead-in prevents DAC first-syllable clipping
        // AND gives the pre-rolled talking video exact headroom to open its mouth flush with word #1
        const leadInSec = 0.18;
        const speechOnsetSec = this._findAudioOnsetSec(buffer);
        const firstWordDelayMs = Math.round((leadInSec + speechOnsetSec) * 1000);
        const now = ctx.currentTime;
        const wakeLen = Math.max(1, Math.floor(ctx.sampleRate * leadInSec));
        const wakeBuf = ctx.createBuffer(1, wakeLen, ctx.sampleRate);
        const wakeData = wakeBuf.getChannelData(0);
        for (let i = 0; i < wakeLen; i++) wakeData[i] = 0.00001;
        const wakeSrc = ctx.createBufferSource();
        wakeSrc.buffer = wakeBuf;
        wakeSrc.connect(ctx.destination);
        wakeSrc.start(now);

        const voiceSrc = ctx.createBufferSource();
        voiceSrc.buffer = buffer;
        const gain = ctx.createGain();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        const startAt = now + leadInSec;
        gain.gain.setValueAtTime(0.001, startAt);
        gain.gain.linearRampToValueAtTime(1.0, startAt + 0.006);
        voiceSrc.connect(gain);
        gain.connect(analyser);
        analyser.connect(ctx.destination);

        this.activeBufferSource = voiceSrc;
        this._setVisualState("speaking");
        this._startLipSyncLoop(analyser, seq, firstWordDelayMs);

        voiceSrc.onended = () => {
          this._stopLipSyncLoop();
          if (this.activeBufferSource === voiceSrc) {
            this.activeBufferSource = null;
          }
          if (seq === this.audioPlaySeq) {
            this._handleAudioFinished();
          }
        };
        voiceSrc.start(startAt);
        return;
      }
    } catch (_) {
      if (seq !== this.audioPlaySeq) return;
    }

    // Fallback to HTMLAudioElement if Web Audio decoding fails
    try {
      this.audioEl.src = src;
      this.audioEl.play().catch(() => {
        if (seq === this.audioPlaySeq) {
          this.playingKind = "none";
          this.isAudioPlaying = false;
          if (this.isOpen && !this.busy && !this.listening) this._setVisualState("idle");
        }
      });
    } catch (_) {
      this.playingKind = "none";
      this.isAudioPlaying = false;
    }
  }

  _speakNativeFallback(text, kind = "step_clip") {
    if (!text || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const loc = localeForGuideLang(this._langMode());
      utter.lang = loc;
      const voices = window.speechSynthesis.getVoices() || [];
      const prefix = loc.split("-")[0].toLowerCase();
      const match = voices.find((v) => (v.lang || "").toLowerCase().startsWith(prefix));
      if (match) utter.voice = match;
      utter.rate = 0.96;
      const seq = ++this.audioPlaySeq;
      this.playingKind = kind;
      this.isAudioPlaying = true;
      this._setVisualState("speaking");
      const done = () => {
        if (seq !== this.audioPlaySeq) return;
        this.playingKind = "none";
        this.isAudioPlaying = false;
        if (this.isOpen && !this.busy && !this.listening) this._setVisualState("idle");
      };
      utter.onend = done;
      utter.onerror = done;
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  }

  _playClip(clipId, kind = "step_clip", fallbackText = "") {
    if (!clipId) return;
    const lang = this._langMode();
    if (!hasStudioAudioPack(lang)) {
      if (fallbackText) this._speakNativeFallback(fallbackText, kind);
      return;
    }
    const meta = this._hostMeta();
    this._playAudioSrc(`${meta.audioBase}/${clipId}.mp3`, kind);
  }

  _cleanupRecorder() {
    clearInterval(this.silenceTimer);
    this.silenceTimer = null;
    if (this.audioCtx) {
      try { this.audioCtx.close(); } catch (_) {}
      this.audioCtx = null;
    }
    if (this.mediaStream) {
      try { this.mediaStream.getTracks().forEach((t) => t.stop()); } catch (_) {}
      this.mediaStream = null;
    }
    this.mediaRecorder = null;
  }

  _stopMic({ cancel = false } = {}) {
    if (this.mediaRecorder) {
      this.recordCancelled = Boolean(cancel);
      try {
        if (this.mediaRecorder.state !== "inactive") {
          this.mediaRecorder.stop();
        } else {
          this._cleanupRecorder();
        }
      } catch (_) {
        this._cleanupRecorder();
      }
    }
    if (this.recognition) {
      try { this.recognition.abort(); } catch (_) {}
      this.recognition = null;
    }
    this.listening = false;
    const input = this.el?.querySelector("#asgInput");
    if (input) input.placeholder = HAS_MIC_SUPPORT ? "Ask or speak in any language…" : "Ask in any language…";
    this._renderMicBtn();
    if (this.isOpen && !this.busy && this.playingKind === "none") {
      this._setVisualState("idle");
    }
  }

  _pickRecordingMime() {
    const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    for (const mime of candidates) {
      try {
        if (typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(mime)) {
          return mime;
        }
      } catch (_) {}
    }
    return "";
  }

  async _startNativeAudioRecording() {
    const input = this.el?.querySelector("#asgInput");
    this.recordCancelled = false;
    this.recordHasSpeech = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      if (!this.isOpen) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.mediaStream = stream;
      const chosenMime = this._pickRecordingMime();
      const recOpts = chosenMime ? { mimeType: chosenMime, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 };
      const recorder = new MediaRecorder(stream, recOpts);
      const chunks = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        const elapsedSec = Math.max(0.2, (Date.now() - this.recordStartMs) / 1000);
        const wasCancelled = this.recordCancelled;
        const heardSpeech = this.recordHasSpeech;
        const finalMime = (recorder.mimeType || chosenMime || "audio/webm").split(";")[0];
        this._cleanupRecorder();
        this.listening = false;
        if (input) input.placeholder = "Ask or speak in any language…";
        this._renderMicBtn();

        if (wasCancelled || !this.isOpen || chunks.length === 0 || elapsedSec < 0.35) {
          if (this.isOpen && !this.busy) this._setVisualState("idle");
          return;
        }
        // If auto-stopped with zero audible voice activity and very short, don't spend API call
        if (!heardSpeech && elapsedSec < 1.0) {
          if (this.isOpen && !this.busy) this._setVisualState("idle");
          return;
        }

        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size < 800 || blob.size > 500000) {
          if (blob.size > 500000) {
            this._appendMessage("guide", "That voice clip was a little long — try keeping spoken questions under 18 seconds.");
          }
          if (this.isOpen && !this.busy) this._setVisualState("idle");
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || "");
          const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : "";
          if (base64.length > 100) {
            this._handleUserAudioQuestion(base64, finalMime, Math.min(18, Math.ceil(elapsedSec)));
          } else if (this.isOpen && !this.busy) {
            this._setVisualState("idle");
          }
        };
        reader.readAsDataURL(blob);
      };

      this.mediaRecorder = recorder;
      this.recordStartMs = Date.now();
      this.listening = true;
      if (input) input.placeholder = "Listening in any language… tap ⏹ or pause";
      this._renderMicBtn();
      this._setVisualState("listening");
      recorder.start(250);

      // Lightweight silence detector so speaking feels completely hands-free
      try {
        const AudioCtxCtor = window.AudioContext || window.webkitAudioContext;
        if (AudioCtxCtor) {
          const actx = new AudioCtxCtor();
          this.audioCtx = actx;
          const src = actx.createMediaStreamSource(stream);
          const analyser = actx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          const dataBuf = new Uint8Array(analyser.fftSize);
          let lastVoiceMs = Date.now();

          this.silenceTimer = setInterval(() => {
            if (!this.mediaRecorder || this.mediaRecorder.state !== "recording") {
              clearInterval(this.silenceTimer);
              return;
            }
            const now = Date.now();
            const totalMs = now - this.recordStartMs;
            if (totalMs >= 18000) {
              this._stopMic({ cancel: false });
              return;
            }
            analyser.getByteTimeDomainData(dataBuf);
            let sumSq = 0;
            for (let i = 0; i < dataBuf.length; i++) {
              const v = (dataBuf[i] - 128) / 128;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / dataBuf.length);
            if (rms > 0.022) {
              this.recordHasSpeech = true;
              lastVoiceMs = now;
            } else if (this.recordHasSpeech && now - lastVoiceMs >= 1500 && totalMs >= 1200) {
              // Natural pause after speaking — send automatically!
              this._stopMic({ cancel: false });
            } else if (!this.recordHasSpeech && totalMs >= 7000) {
              // No speech detected after 7 seconds — stop cleanly
              this._stopMic({ cancel: true });
            }
          }, 120);
        }
      } catch (_) {
        // Fallback safety cap if AudioContext isn't allowed
        this.silenceTimer = setInterval(() => {
          if (Date.now() - this.recordStartMs >= 18000) this._stopMic({ cancel: false });
        }, 500);
      }
    } catch (err) {
      this._cleanupRecorder();
      this.listening = false;
      this._renderMicBtn();
      this._setVisualState("idle");
      const name = String(err?.name || "");
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        this._appendMessage("guide", "Microphone permission was blocked by your browser — allow microphone access for this site or type your question below.");
      } else if (SpeechRecognitionCtor) {
        this._startSpeechRecognitionFallback();
      } else {
        this._appendMessage("guide", "Could not access your microphone — please check your mic or type your question below.");
      }
    }
  }

  _startSpeechRecognitionFallback() {
    if (!SpeechRecognitionCtor) return;
    const input = this.el?.querySelector("#asgInput");
    let finalTranscript = "";
    try {
      const rec = new SpeechRecognitionCtor();
      rec.lang = this.lastReplyLocale || navigator.language || "en-GB";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        this.listening = true;
        if (input) input.placeholder = `Listening (${rec.lang})… speak now`;
        this._renderMicBtn();
        this._setVisualState("listening");
      };

      rec.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const t = event.results[i][0]?.transcript || "";
          if (event.results[i].isFinal) finalTranscript += t;
          else interim += t;
        }
        if (input) input.value = (finalTranscript + interim).trim();
      };

      rec.onerror = (event) => {
        this.listening = false;
        this.recognition = null;
        if (input) input.placeholder = "Ask or speak in any language…";
        this._renderMicBtn();
        this._setVisualState("idle");
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          this._appendMessage("guide", "Microphone permission was blocked by your browser — allow microphone access for this site or type your question below.");
        }
      };

      rec.onend = () => {
        const spoken = (finalTranscript || input?.value || "").trim();
        this.listening = false;
        this.recognition = null;
        if (input) input.placeholder = "Ask or speak in any language…";
        this._renderMicBtn();
        if (spoken.length >= 2) {
          if (input) input.value = "";
          this._handleUserQuestion(spoken);
        } else {
          this._setVisualState("idle");
        }
      };

      this.recognition = rec;
      rec.start();
    } catch (_) {
      this._stopMic({ cancel: true });
    }
  }

  _toggleMic() {
    if (!HAS_MIC_SUPPORT) return;
    if (this.listening) {
      this._stopMic({ cancel: false });
      return;
    }
    if (this.busy) return;

    this._stopAudio({ clearQueue: true });
    if (HAS_NATIVE_AUDIO_RECORDER) {
      this._startNativeAudioRecording();
    } else {
      this._startSpeechRecognitionFallback();
    }
  }

  _mountDom() {
    if (document.getElementById("aiStudioGuideRoot")) {
      this.el = document.getElementById("aiStudioGuideRoot");
      this.videoEl = this.el.querySelector("#asgVideo");
      this.posterEl = this.el.querySelector("#asgPoster");
      return;
    }

    const root = document.createElement("aside");
    root.id = "aiStudioGuideRoot";
    root.setAttribute("aria-label", "AI Learning Living Studio Guide");
    root.className = "hidden";

    const meta = this._hostMeta();
    const micBtnHtml = HAS_MIC_SUPPORT
      ? `<button id="asgMicBtn" class="asg-mic-btn" type="button" title="Speak naturally in Thai, English, or any language" aria-label="Speak via microphone">🎤</button>`
      : "";

    root.innerHTML = `
      <div class="asg-medallion-wrap" data-state="idle">
        <div class="asg-halo" aria-hidden="true"></div>
        <div id="asgPortraitShell" class="asg-portrait-shell" title="Drag to move anywhere · Click to toggle Transcript">
          <img id="asgPoster" class="asg-poster" src="${esc(meta.poster)}" alt="AI Learning Studio Guide" decoding="async" draggable="false" />
          <video id="asgVideo" class="asg-video" playsinline muted loop preload="auto" aria-hidden="true"></video>
        </div>
        <div id="asgStatusPill" class="asg-status-pill">Clara</div>

        <button id="asgCloseBtn" class="asg-orbit-btn asg-orbit-close" type="button" title="Close Help Guide" aria-label="Close Help Guide">✕</button>
        <button id="asgHostBtn" class="asg-orbit-btn asg-orbit-host" type="button" title="Switch between Female (Clara) &amp; Male (Oliver) Studio Host" aria-label="Switch Studio Host"><svg class="asg-yinyang" width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" style="display:block;transition:transform 0.35s ease;"><circle cx="12" cy="12" r="10.5" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/><path d="M12 1.5 A10.5 10.5 0 0 1 12 22.5 A5.25 5.25 0 0 1 12 12 A5.25 5.25 0 0 0 12 1.5 Z" fill="#0f172a"/><circle cx="12" cy="6.75" r="1.65" fill="#0f172a"/><circle cx="12" cy="17.25" r="1.65" fill="#f8fafc"/></svg></button>
        <button id="asgVoiceBtn" class="asg-orbit-btn asg-orbit-voice" type="button" title="Toggle Voice vs Text replies" aria-label="Toggle Voice replies">🔊</button>
        <button id="asgLogBtn" class="asg-orbit-btn asg-orbit-log" type="button" title="Show or hide Transcript &amp; Quick Help Topics" aria-label="Toggle Transcript">☰</button>
      </div>

      <div class="asg-column">
        <div class="asg-ribbon">
          <div id="asgRibbonHead" class="asg-ribbon-head" title="Drag to move anywhere">
            <span id="asgHostLabel" style="font-weight:600; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(meta.label)}</span>
            <span style="display:inline-flex; align-items:center; gap:5px; flex-shrink:0;">
              <label title="Switch guide &amp; page language" style="display:inline-flex; align-items:center; gap:4px; background:rgba(15,23,42,0.85); color:#bae6fd; border:1px solid rgba(125,211,252,0.35); border-radius:999px; font-size:10px; font-weight:600; padding:1px 6px 1px 4px; cursor:pointer;">
                <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="display:block;flex-shrink:0;">
                  <circle cx="12" cy="12" r="10.2" fill="#1d4ed8" stroke="#93c5fd" stroke-width="1.1"/>
                  <circle cx="10.5" cy="10.2" r="8.2" fill="#3b82f6" fill-opacity="0.62"/>
                  <path d="M6.4 7.2c1.1-.9 2.9-1.2 3.8-.4.6.6-.2 1.7.4 2.4.7.8 2.1.4 2.6 1.2.4.7-.6 1.8-.3 2.7.3.8 1.5 1.1 1.3 2.1-.2 1.2-1.8 2.4-2.8 2.1-.9-.3-.8-1.8-1.5-2.5-.8-.8-2.2-.8-2.7-1.8-.4-.8.1-2-.4-2.8-.6-.8-1.4-1.3-.4-3z" fill="#34d399"/>
                  <path d="M15.1 5.4c1.3.4 2.8 1.4 3.4 2.8.5 1.1-.2 2.4-1.1 2.7-.8.3-1.4-.6-2.1-.4-.8.2-1.3 1.4-2.1 1-.8-.4-.5-1.9.1-2.8.6-.9.8-2.2 1.8-3.3z" fill="#10b981"/>
                  <path d="M16.4 14.3c.9-.2 2 .4 2.2 1.3.2 1-.6 2.1-1.6 2.4-.9.2-1.7-.4-1.7-1.3 0-1 .3-2.2 1.1-2.4z" fill="#34d399"/>
                  <ellipse cx="9" cy="7.3" rx="3.4" ry="1.6" transform="rotate(-25 9 7.3)" fill="#ffffff" fill-opacity="0.25"/>
                </svg>
                <select id="asgLangSelect" aria-label="Guide language" style="background:transparent; color:#bae6fd; border:none; font-size:10px; font-weight:600; outline:none; cursor:pointer;">
                  ${SUPPORTED_GUIDE_LANGS.map((l) => `<option value="${l.code}" style="background:#0f172a;color:#f8fafc;" ${this._langMode() === l.code ? "selected" : ""}>${l.shortLabel}</option>`).join("")}
                </select>
              </label>
              <span id="asgWave" class="asg-wave" aria-hidden="true"><span></span><span></span><span></span><span></span></span>
            </span>
          </div>
          <div id="asgRibbonText" class="asg-ribbon-text" dir="auto"></div>
          <a id="asgGuideLink" class="hidden" href="/guide.html" target="_blank" rel="noopener" style="display:none; margin-top:7px; padding:4px 10px; border-radius:999px; background:rgba(56,189,248,0.16); border:1px solid rgba(125,211,252,0.4); color:#bae6fd; font-size:11px; font-weight:600; text-decoration:none;">📖 Read full guide →</a>
          <div id="asgSessionNotice" class="asg-notice hidden">
            Screen guidance is <strong>$0.00</strong>; custom AI answers use a tiny fraction of Wallet credit. Say <strong>“Forget what you remember about me”</strong> anytime to clear saved preferences.
          </div>
        </div>

        <form id="asgForm" class="asg-command">
          ${micBtnHtml}
          <input id="asgInput" class="asg-input" type="text" maxlength="360" dir="auto" placeholder="${HAS_MIC_SUPPORT ? "Ask or speak in any language…" : "Ask in any language…"}" />
          <button id="asgSendBtn" class="asg-send-btn" type="submit">Ask</button>
        </form>

        <div id="asgDrawer" class="asg-drawer hidden">
          <div style="display:flex; align-items:center; justify-content:space-between; font-size:11px; color:#93c5fd;">
            <span style="font-weight:600;">Conversation &amp; Quick Help ($0.00)</span>
            <button id="asgDrawerHideBtn" type="button" style="background:none; border:none; color:#94a3b8; font-size:11px; cursor:pointer;">Hide</button>
          </div>
          <div id="asgLogList" class="asg-log-list" dir="auto"></div>
          <div id="asgChips" class="asg-chips"></div>
        </div>
      </div>
    `;

    document.body.appendChild(root);
    this.el = root;
    this.videoEl = root.querySelector("#asgVideo");
    this.posterEl = root.querySelector("#asgPoster");

    // Standalone animated red poking pointer overlay (sits beneath Guide z-index, above app controls)
    let arrow = document.getElementById("asgRedArrow");
    if (!arrow) {
      arrow = document.createElement("div");
      arrow.id = "asgRedArrow";
      arrow.className = "hidden";
      arrow.setAttribute("aria-hidden", "true");
      arrow.innerHTML = `<div class="asg-arrow-inner"></div>`;
      document.body.appendChild(arrow);
    }
    this.arrowEl = arrow;

    this.videoEl.addEventListener("playing", () => {
      this.videoEl.classList.add("is-ready");
    });

    this.videoEl.addEventListener("ended", () => {
      if (!this.isOpen) return;
      if (this.playingKind !== "none") {
        // Seamlessly alternate 10s talking_1 <-> 10s talking_2 (20s non-repeating cycle, identical anchor frame)
        this.talkingVariant = this.talkingVariant === 1 ? 2 : 1;
        this._switchVideoLoop("talking", { forceSwap: true });
        return;
      }
      // Seamlessly alternate calm 10s idle_1 (up+right) <-> calm 10s idle_2 (down+left)
      this.idleVariant = this.idleVariant === 1 ? 2 : 1;
      this._switchVideoLoop("idle", { forceSwap: true });
    });

    root.querySelector("#asgCloseBtn").onclick = () => this.close();
    root.querySelector("#asgLogBtn").onclick = () => this._toggleDrawer();
    root.querySelector("#asgDrawerHideBtn").onclick = () => this._toggleDrawer(false);
    this._bindDragHandle(root.querySelector("#asgPortraitShell"), { toggleOnClick: true });
    this._bindDragHandle(root.querySelector("#asgRibbonHead"), { toggleOnClick: false });

    const langSelect = root.querySelector("#asgLangSelect");
    if (langSelect) {
      langSelect.addEventListener("pointerdown", (e) => e.stopPropagation());
      langSelect.addEventListener("change", () => {
        const nextCode = normalizeGuideLang(langSelect.value);
        this._writeLocalePref(localeForGuideLang(nextCode), { broadcast: true });
        this._stopAudio({ clearQueue: true });
        this.updateContext(this.lastContext, { forcePost: true });
      });
    }

    if (!this._teacherLangListenerBound) {
      this._teacherLangListenerBound = true;
      window.addEventListener("aiLearning:teacherLangChanged", (ev) => {
        const nextCode = normalizeGuideLang(ev?.detail?.lang || ev?.detail?.locale);
        if (nextCode === this._langMode()) return;
        this._writeLocalePref(localeForGuideLang(nextCode), { broadcast: false });
        if (this.isOpen) {
          this._stopAudio({ clearQueue: true });
          this.updateContext(this.lastContext, { forcePost: true });
        }
      });
    }

    root.querySelector("#asgHostBtn").onclick = () => {
      this.hostGender = this.hostGender === "female" ? "male" : "female";
      this._writeHostPref(this.hostGender);
      recordGuideAction(`Switched guide host to ${this.hostGender === "male" ? "Oliver (Male)" : "Clara (Female)"}`);
      this._applyHostUi();
      this._preloadHostVideos(this.hostGender);
      // Replay current clip in the newly chosen host voice if voice is ON and a static clip was last shown
      if (this.voiceOn && this.playingKind !== "custom_ai") {
        const lastGuide = [...this.messages].reverse().find((m) => m.role === "guide");
        if (lastGuide?.clipId) this._playClip(lastGuide.clipId, "step_clip", lastGuide.text);
      }
    };

    root.querySelector("#asgVoiceBtn").onclick = () => {
      this.voiceOn = !this.voiceOn;
      this._writeVoicePref(this.voiceOn);
      if (!this.voiceOn) {
        this._stopAudio({ clearQueue: false });
      } else {
        const lastGuide = [...this.messages].reverse().find((m) => m.role === "guide");
        if (lastGuide?.audioSrc) this._playAudioSrc(lastGuide.audioSrc, "custom_ai");
        else if (lastGuide?.clipId) this._playClip(lastGuide.clipId, "step_clip", lastGuide.text);
      }
      this._renderControls();
    };

    const micBtn = root.querySelector("#asgMicBtn");
    if (micBtn) micBtn.onclick = () => this._toggleMic();

    root.querySelector("#asgForm").onsubmit = (e) => {
      e.preventDefault();
      if (this.listening) this._stopMic();
      const input = root.querySelector("#asgInput");
      const q = (input.value || "").trim();
      if (!q || this.busy) return;
      input.value = "";
      this._handleUserQuestion(q);
    };

    this._applyHostUi();
    this._renderControls();
    this._renderMicBtn();
    this._renderTranscript();
  }

  _applyHostUi() {
    const meta = this._hostMeta();
    if (this.posterEl) this.posterEl.src = meta.poster;
    const labelEl = this.el?.querySelector("#asgHostLabel");
    if (labelEl) labelEl.textContent = meta.label;
    const yinYang = this.el?.querySelector(".asg-yinyang");
    if (yinYang) yinYang.style.transform = this.hostGender === "male" ? "rotate(180deg)" : "rotate(0deg)";
    this.currentVideoKey = "";
    if (this.videoEl) {
      this.videoEl.classList.remove("is-ready");
      if (this.isOpen) {
        this._switchVideoLoop(this.playingKind !== "none" ? "talking" : "idle");
      }
    }
    if (!this.busy && !this.listening && this.playingKind === "none") {
      const pill = this.el?.querySelector("#asgStatusPill");
      if (pill) pill.textContent = this.hostGender === "male" ? "Oliver" : "Clara";
    }
  }

  _renderControls() {
    const voiceBtn = this.el?.querySelector("#asgVoiceBtn");
    if (voiceBtn) {
      voiceBtn.textContent = this.voiceOn ? "🔊" : "💬";
      voiceBtn.setAttribute("aria-pressed", String(Boolean(this.voiceOn)));
      voiceBtn.title = this.voiceOn ? "Voice ON (click for Text only)" : "Text only (click for Voice ON)";
    }
    const logBtn = this.el?.querySelector("#asgLogBtn");
    if (logBtn) {
      logBtn.setAttribute("aria-pressed", String(Boolean(this.drawerOpen)));
    }
    const drawer = this.el?.querySelector("#asgDrawer");
    if (drawer) drawer.classList.toggle("hidden", !this.drawerOpen);
  }

  _renderMicBtn() {
    const btn = this.el?.querySelector("#asgMicBtn");
    if (!btn) return;
    btn.classList.toggle("is-listening", this.listening);
    btn.textContent = this.listening ? "⏹" : "🎤";
    btn.title = this.listening ? "Stop & send now" : "Speak naturally in Thai, English, or any language";
  }

  _toggleDrawer(forceState = null) {
    this.drawerOpen = forceState === null ? !this.drawerOpen : Boolean(forceState);
    this._renderControls();
    if (this.drawerOpen) {
      const box = this.el?.querySelector("#asgLogList");
      if (box) box.scrollTop = box.scrollHeight;
    }
  }

  _setRibbonText(text, { showNotice = false, guideAnchor = null } = {}) {
    const el = this.el?.querySelector("#asgRibbonText");
    if (el) {
      el.textContent = text;
      el.scrollTop = 0;
    }
    const link = this.el?.querySelector("#asgGuideLink");
    if (link) {
      if (guideAnchor && /^#[a-z0-9-]+$/i.test(guideAnchor)) {
        link.href = `/guide.html${guideAnchor}`;
        link.textContent = GUIDE_LINK_LABEL[this._langMode()] || GUIDE_LINK_LABEL.en;
        link.classList.remove("hidden");
        link.style.display = "inline-block";
      } else {
        link.classList.add("hidden");
        link.style.display = "none";
      }
    }
    const notice = this.el?.querySelector("#asgSessionNotice");
    if (notice) {
      notice.classList.toggle("hidden", !showNotice);
    }
  }

  _appendMessage(role, text, { clipId = null, audioSrc = null, playNow = false, kind = "step_clip", showNotice = false, guideAnchor = null } = {}) {
    this.messages.push({ role, text, clipId, audioSrc });
    if (this.messages.length > 24) this.messages.shift();
    this._saveSessionHistory();

    if (role === "guide") {
      this._setRibbonText(text, { showNotice, guideAnchor });
    }
    this._renderTranscript();

    if (playNow && role === "guide" && this.voiceOn) {
      if (audioSrc) this._playAudioSrc(audioSrc, kind);
      else if (clipId) this._playClip(clipId, kind, text);
    }
  }

  _renderTranscript() {
    const box = this.el?.querySelector("#asgLogList");
    if (!box) return;
    box.innerHTML = this.messages
      .map((m) => {
        const isUser = m.role === "user";
        const align = isUser ? "align-self:flex-end;" : "align-self:flex-start;";
        const bg = isUser
          ? "background:rgba(37,99,235,0.42); border:1px solid rgba(147,197,253,0.45); color:#eff6ff;"
          : "background:rgba(255,255,255,0.07); border:1px solid rgba(255,255,255,0.12); color:#e2e8f0;";
        return `<div style="${align} max-width:94%; padding:6px 10px; border-radius:12px; font-size:11.5px; line-height:1.42; white-space:pre-line; ${bg}">${esc(m.text)}</div>`;
      })
      .join("");
    if (this.busy) {
      box.innerHTML += `<div style="align-self:flex-start; padding:6px 10px; border-radius:12px; font-size:11px; color:#93c5fd; background:rgba(37,99,235,0.18); border:1px solid rgba(96,165,250,0.32);">Thinking…</div>`;
    }
    box.scrollTop = box.scrollHeight;
  }

  _renderChips(chipKeys = []) {
    this.currentChips = chipKeys;
    const tray = this.el?.querySelector("#asgChips");
    if (!tray) return;
    const valid = chipKeys.filter((k) => LOCAL_FAQ[k]);
    if (!valid.length) {
      tray.innerHTML = "";
      return;
    }
    const lang = this._langMode();
    const faqPack = TEACHER_FAQ_PACKS[lang] || null;
    tray.innerHTML = valid
      .map((k) => {
        const label = faqPack?.[k]?.q || LOCAL_FAQ[k].q;
        return `<button type="button" class="asg-chip" data-faq="${esc(k)}">${esc(label)}</button>`;
      })
      .join("");
    tray.querySelectorAll("[data-faq]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.faq;
        const faq = LOCAL_FAQ[key];
        if (!faq) return;
        const curLang = this._langMode();
        const curPack = TEACHER_FAQ_PACKS[curLang] || null;
        const qText = curPack?.[key]?.q || faq.q;
        const aText = curPack?.[key]?.a
          ? adaptPoliteText(curPack[key].a, curLang, this.hostGender === "male")
          : faq.a;
        this._stopAudio({ clearQueue: true });
        this._appendMessage("user", qText);
        this._appendMessage("guide", aText, { clipId: faq.clipId, playNow: true, kind: "faq" });
        if (faq.target) this._pointToTarget(faq.target);
        else this._hidePointer();
      };
    });
  }

  _matchLocalFaq(q) {
    const low = q.toLowerCase();
    if (/intake|auto-?group|differenti|level check|group/.test(low)) return LOCAL_FAQ.intake_cefr;
    if (/red|amber|green|traffic|colour|color/.test(low)) return LOCAL_FAQ.traffic_lights;
    if (/re-?invigorate|slides|powerpoint|pptx|pdf|upload/.test(low)) return LOCAL_FAQ.reinvigorate;
    if (/grade|submit|75%|student|mark/.test(low)) return LOCAL_FAQ.student_grading;
    if (/classroom|sync|push|chalkboard/.test(low)) return LOCAL_FAQ.classroom_sync;
    if (/wallet|cost|price|pay|top ?up|billing/.test(low)) return LOCAL_FAQ.wallet_cost;
    if (/cefr|a1|a2|b1|b2|c1|c2|level/.test(low) && /what|explain|mean/.test(low)) return LOCAL_FAQ.cefr_levels;
    return null;
  }

  async _deliverStepGuidance(guidance) {
    if (!guidance) return;
    const lang = this._langMode();
    if (lang !== "en" && !TEACHER_STEP_PACKS[lang]) {
      await ensureGuideLocalePack(lang);
    }
    const stepPack = TEACHER_STEP_PACKS[lang] || null;
    const localizedText =
      stepPack && stepPack[guidance.clipId]
        ? adaptPoliteText(stepPack[guidance.clipId], lang, this.hostGender === "male")
        : guidance.text;
    this.lastGuidanceKey = `${guidance.key}:${lang}`;
    this._appendMessage("guide", localizedText, {
      clipId: guidance.clipId,
      playNow: true,
      kind: "step_clip",
      showNotice: false
    });
    // Slight delay so modal/drawer DOM transitions settle before measuring target position
    if (guidance.target) {
      const expectedKey = this.lastGuidanceKey;
      setTimeout(() => {
        if (this.isOpen && this.lastGuidanceKey === expectedKey) {
          this._pointToTarget(guidance.target);
        }
      }, 120);
    } else {
      this._hidePointer();
    }
  }

  _arrowSvgForDir(dir) {
    const rot = dir === "right" ? 0 : dir === "down" ? 90 : dir === "left" ? 180 : 270;
    return `<svg viewBox="0 0 44 44" width="42" height="42" style="transform:rotate(${rot}deg); display:block;">
      <path d="M5 17 H23 V8 L40 22 L23 36 V27 H5 Z" fill="#ef4444" stroke="#ffffff" stroke-width="2.6" stroke-linejoin="round" />
    </svg>`;
  }

  _findVisibleTarget(targetKey) {
    const spec = POINTER_TARGETS[targetKey];
    const selector = typeof spec === "string" ? spec : spec?.sel;
    if (!selector) return null;
    const candidates = document.querySelectorAll(selector);
    for (const el of candidates) {
      if (!el || !el.isConnected) continue;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 4 && rect.height > 4) return el;
    }
    return null;
  }

  _hidePointer() {
    clearTimeout(this.arrowDismissTimer);
    this.arrowDismissTimer = null;
    if (this.activeTargetEl) {
      try {
        this.activeTargetEl.removeEventListener("pointerdown", this._onTargetInteracted);
        this.activeTargetEl.removeEventListener("focus", this._onTargetInteracted);
      } catch (_) {}
      this.activeTargetEl = null;
    }
    this.activeTargetKey = null;
    if (this.arrowEl) this.arrowEl.classList.add("hidden");
  }

  _positionPointer() {
    if (!this.arrowEl || !this.activeTargetEl || !this.activeTargetEl.isConnected) {
      this._hidePointer();
      return;
    }
    const rect = this.activeTargetEl.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) {
      this._hidePointer();
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const size = 46;
    const gap = 6;
    const spec = POINTER_TARGETS[this.activeTargetKey];
    const preferDir = typeof spec === "object" ? spec?.preferDir : null;

    const fits = {
      right: rect.left >= size + gap + 6,
      left: vw - rect.right >= size + gap + 6,
      down: rect.top >= size + gap + 6,
      up: vh - rect.bottom >= size + gap + 6
    };

    const order = preferDir
      ? [preferDir, preferDir === "down" ? "up" : "down", "right", "left"]
      : ["right", "left", "down", "up"];
    const dir = order.find((d) => fits[d]) || "down";

    let left = rect.left + rect.width / 2 - size / 2;
    let top = rect.top + rect.height / 2 - size / 2;
    if (dir === "right") {
      left = rect.left - size - gap;
    } else if (dir === "left") {
      left = rect.right + gap;
    } else if (dir === "down") {
      top = rect.top - size - gap;
    } else {
      top = rect.bottom + gap;
    }

    left = Math.min(vw - size - 4, Math.max(4, left));
    top = Math.min(vh - size - 4, Math.max(4, top));

    if (this.arrowEl.dataset.dir !== dir) {
      this.arrowEl.dataset.dir = dir;
      const inner = this.arrowEl.querySelector(".asg-arrow-inner");
      if (inner) inner.innerHTML = this._arrowSvgForDir(dir);
    }
    this.arrowEl.style.left = `${Math.round(left)}px`;
    this.arrowEl.style.top = `${Math.round(top)}px`;
    this.arrowEl.classList.remove("hidden");
  }

  _pointToTarget(targetKey) {
    this._hidePointer();
    if (!this.isOpen || !targetKey) return;
    const targetEl = this._findVisibleTarget(targetKey);
    if (!targetEl) return;

    this.activeTargetKey = targetKey;
    this.activeTargetEl = targetEl;
    targetEl.addEventListener("pointerdown", this._onTargetInteracted, { once: true });
    targetEl.addEventListener("focus", this._onTargetInteracted, { once: true });
    this._positionPointer();

    // Auto-dismiss politely after 12 seconds so it never lingers distractingly
    this.arrowDismissTimer = setTimeout(() => {
      this._hidePointer();
    }, 12000);
  }

  async _handleUserAudioQuestion(audioBase64, audioMimeType, audioSeconds) {
    this._stopAudio({ clearQueue: true });
    const placeholderMsg = { role: "user", text: "🎤 (Voice question…)", clipId: null, audioSrc: null };
    this.messages.push(placeholderMsg);
    if (this.messages.length > 24) this.messages.shift();
    this._renderTranscript();

    this.busy = true;
    this._setVisualState("thinking");
    this._setRibbonText("Listening & thinking…", { showNotice: false });
    const sendBtn = this.el?.querySelector("#asgSendBtn");
    if (sendBtn) sendBtn.disabled = true;

    try {
      const history = this.messages.slice(-7, -1).map((m) => ({ role: m.role, text: m.text }));
      const recentActions = getRecentGuideActions();
      const res = await askGuideFn({
        audioBase64,
        audioMimeType,
        audioSeconds,
        screenContext: this.lastContext,
        history,
        recentActions,
        wantVoice: Boolean(this.voiceOn),
        hostGender: this.hostGender
      });
      const data = res.data || {};
      this.busy = false;

      if (data.userTranscript) {
        placeholderMsg.text = data.userTranscript;
      } else {
        placeholderMsg.text = "🎤 Spoken question";
      }
      this._saveSessionHistory();

      if (data.replyLocale) this._writeLocalePref(data.replyLocale);

      const answer = String(data.answer || "I'm ready to help with your next step.");
      const audioSrc = data.audioBase64 ? `data:audio/mpeg;base64,${data.audioBase64}` : null;

      const showNoticeNow = !this._hasShownSessionNotice();
      if (showNoticeNow) this._markSessionNoticeShown();

      this._appendMessage("guide", answer, {
        audioSrc,
        playNow: Boolean(audioSrc),
        kind: "custom_ai",
        showNotice: showNoticeNow,
        guideAnchor: data.guideAnchor || null
      });

      if (data.highlightTarget) this._pointToTarget(data.highlightTarget);
      else this._hidePointer();

      if (!audioSrc) this._setVisualState("idle");

      if (typeof data.billing?.finalBalanceUsd === "number") {
        window.dispatchEvent(
          new CustomEvent("aiLearning:walletUpdated", {
            detail: { currentBalanceUsd: data.billing.finalBalanceUsd }
          })
        );
      }
    } catch (err) {
      this.busy = false;
      this._setVisualState("idle");
      const msg = String(err?.message || "");
      if (/insufficient|credit|balance|failed-precondition/i.test(msg)) {
        this._appendMessage(
          "guide",
          "All running guidance and quick-help topics are $0.00! To ask spoken or custom AI questions, top up your blue Wallet first."
        );
      } else {
        this._appendMessage(
          "guide",
          `I couldn't process that voice message just now (${msg || "connection issue"}). Try speaking again or typing below.`
        );
      }
    } finally {
      if (sendBtn) sendBtn.disabled = false;
    }
  }

  async _handleUserQuestion(question) {
    this._stopAudio({ clearQueue: true });
    this._appendMessage("user", question);

    this.busy = true;
    this._setVisualState("thinking");
    this._setRibbonText("Thinking…", { showNotice: false });
    this._renderTranscript();
    const sendBtn = this.el?.querySelector("#asgSendBtn");
    if (sendBtn) sendBtn.disabled = true;

    try {
      const history = this.messages.slice(-7, -1).map((m) => ({ role: m.role, text: m.text }));
      const recentActions = getRecentGuideActions();
      const res = await askGuideFn({
        question,
        screenContext: this.lastContext,
        history,
        recentActions,
        wantVoice: Boolean(this.voiceOn),
        hostGender: this.hostGender
      });
      const data = res.data || {};
      this.busy = false;

      if (data.replyLocale) this._writeLocalePref(data.replyLocale);

      const answer = String(data.answer || "I'm ready to help with your next step.");
      const audioSrc = data.audioBase64 ? `data:audio/mpeg;base64,${data.audioBase64}` : null;

      // Show the transparent cost + "Forget what you remember about me" notice ONCE per session on 1st custom AI reply
      const showNoticeNow = !this._hasShownSessionNotice();
      if (showNoticeNow) this._markSessionNoticeShown();

      this._appendMessage("guide", answer, {
        audioSrc,
        playNow: Boolean(audioSrc),
        kind: "custom_ai",
        showNotice: showNoticeNow,
        guideAnchor: data.guideAnchor || null
      });

      if (data.highlightTarget) this._pointToTarget(data.highlightTarget);
      else this._hidePointer();

      if (!audioSrc) this._setVisualState("idle");

      if (typeof data.billing?.finalBalanceUsd === "number") {
        window.dispatchEvent(
          new CustomEvent("aiLearning:walletUpdated", {
            detail: { currentBalanceUsd: data.billing.finalBalanceUsd }
          })
        );
      }
    } catch (err) {
      this.busy = false;
      this._setVisualState("idle");
      const msg = String(err?.message || "");
      const localFallback = this._matchLocalFaq(question);
      if (/insufficient|credit|balance|failed-precondition/i.test(msg)) {
        const reply = localFallback
          ? `${localFallback.a}\n\n(Top up your blue Wallet anytime for custom AI answers!)`
          : "All running guidance and quick-help topics are $0.00! To ask custom open-ended AI questions, top up your blue Wallet first.";
        this._appendMessage("guide", reply, {
          clipId: localFallback?.clipId || null,
          playNow: Boolean(localFallback),
          kind: "faq"
        });
      } else if (localFallback) {
        this._appendMessage("guide", localFallback.a, {
          clipId: localFallback.clipId,
          playNow: true,
          kind: "faq"
        });
      } else {
        this._appendMessage(
          "guide",
          `I couldn't reach the AI Guide just now (${msg || "connection issue"}). Try one of the quick-help topics in ☰ or try again in a moment.`
        );
      }
    } finally {
      if (sendBtn) sendBtn.disabled = false;
    }
  }

  _readSavedPos() {
    try {
      const raw = sessionStorage.getItem(GUIDE_POS_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (typeof p?.left === "number" && typeof p?.top === "number") return p;
    } catch (_) {}
    return null;
  }

  _savePos(left, top) {
    try {
      sessionStorage.setItem(GUIDE_POS_KEY, JSON.stringify({ left: Math.round(left), top: Math.round(top) }));
    } catch (_) {}
  }

  _applyClampedPos(left, top, { persist = false } = {}) {
    if (!this.el) return;
    const rect = this.el.getBoundingClientRect();
    const w = rect.width || 252;
    const h = Math.min(rect.height || 260, Math.max(180, window.innerHeight - 16));
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - w - margin);
    const maxTop = Math.max(margin, window.innerHeight - h - margin);
    const clampedLeft = Math.min(maxLeft, Math.max(margin, left));
    const clampedTop = Math.min(maxTop, Math.max(margin, top));
    this.el.style.left = `${Math.round(clampedLeft)}px`;
    this.el.style.top = `${Math.round(clampedTop)}px`;
    if (persist) this._savePos(clampedLeft, clampedTop);
  }

  _clampPosition() {
    if (!this.el) return;
    const saved = this._readSavedPos();
    if (saved) {
      this._applyClampedPos(saved.left, saved.top, { persist: false });
    } else {
      const rect = this.el.getBoundingClientRect();
      this._applyClampedPos(rect.left, rect.top, { persist: false });
    }
  }

  _bindDragHandle(handleEl, { toggleOnClick = false } = {}) {
    if (!handleEl) return;
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;
    let pointerId = null;

    handleEl.addEventListener("pointerdown", (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      dragging = true;
      moved = false;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      const rect = this.el.getBoundingClientRect();
      origLeft = rect.left;
      origTop = rect.top;
      try { handleEl.setPointerCapture(pointerId); } catch (_) {}
    });

    handleEl.addEventListener("pointermove", (e) => {
      if (!dragging || e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) >= 5) {
        moved = true;
        this.el.classList.add("is-dragging");
      }
      if (moved) {
        e.preventDefault();
        this._applyClampedPos(origLeft + dx, origTop + dy, { persist: false });
      }
    });

    const endDrag = (e) => {
      if (!dragging || (pointerId !== null && e.pointerId !== pointerId)) return;
      dragging = false;
      try { handleEl.releasePointerCapture(pointerId); } catch (_) {}
      pointerId = null;
      this.el.classList.remove("is-dragging");
      if (moved) {
        const rect = this.el.getBoundingClientRect();
        this._savePos(rect.left, rect.top);
      } else if (toggleOnClick) {
        this._toggleDrawer();
      }
    };

    handleEl.addEventListener("pointerup", endDrag);
    handleEl.addEventListener("pointercancel", endDrag);
  }

  open(ctx) {
    this.isOpen = true;
    this._ensurePlayCtx();
    this.el.classList.remove("hidden");
    this._clampPosition();
    this._writeOpenPref(true);
    this._applyHostUi();
    this._preloadHostVideos(this.hostGender);
    this._switchVideoLoop("idle");

    const lastGuide = [...this.messages].reverse().find((m) => m.role === "guide");
    if (lastGuide) this._setRibbonText(lastGuide.text, { showNotice: false });

    this.updateContext(ctx || this.lastContext, { forcePost: !lastGuide });
  }

  close() {
    this.isOpen = false;
    this._hidePointer();
    this._stopAudio({ clearQueue: true });
    this._stopMic({ cancel: true });
    this._cleanupRecorder();
    if (this.videoEl) {
      try {
        this.videoEl.pause();
        this.videoEl.removeAttribute("src");
        this.videoEl.load();
      } catch (_) {}
      this.videoEl.classList.remove("is-ready");
    }
    this._cleanupBlobs();
    this.el.classList.add("hidden");
    this._cleanupPlayCtx();
    this._writeOpenPref(false);
  }

  toggle(ctx) {
    if (this.isOpen) this.close();
    else this.open(ctx);
  }

  updateContext(ctx, { forcePost = false } = {}) {
    if (ctx) this.lastContext = { ...ctx };
    if (!this.isOpen) return;

    const guidance = buildRunningGuidance(this.lastContext);
    this._renderChips(guidance.chips);

    if (!forcePost && `${guidance.key}:${this._langMode()}` === this.lastGuidanceKey) return;

    // Smart Audio Queue: NEVER interrupt an active custom AI spoken answer mid-sentence!
    if (this.playingKind === "custom_ai" && this.isAudioPlaying) {
      this.pendingStepGuidance = guidance;
      return;
    }

    this._deliverStepGuidance(guidance);
  }
}

let singleton = null;
function getInstance() {
  if (!singleton) singleton = new StudioGuideMedallion();
  return singleton;
}

export function openGuide(ctx) {
  getInstance().open(ctx);
}

export function closeGuide() {
  if (singleton) singleton.close();
}

export function toggleGuide(ctx) {
  getInstance().toggle(ctx);
}

export function updateGuideContext(ctx) {
  getInstance().updateContext(ctx);
}
