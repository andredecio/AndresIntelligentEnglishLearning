// public/js/session/StudentGuide.js
// Student Living Medallion Guide:
// - Strictly lazy-loaded on demand via studentGuideBridge.js (0 KB / 0 DOM / 0 CPU when unused)
// - Tier 1 ($0.00 Always-On): Pre-recorded British Female (Kore) & Male (Charon) guidance for all 22 lesson tabs + Quick-Help FAQs
// - Tier 2 (Opt-In AI Tutor): Shown ONLY when ctx.advancedAiEnabled === true; supports typed or native spoken questions in any language
// - Mobile Single Active Video Decoder Guard: pauses medallion <video> and shows crisp static WebP poster on video tabs (first, r_cipher, video e_reading)
// - Web Audio RAM playback with 160ms inaudible hardware wake-up lead-in (zero first-syllable clipping)
// - Draggable top-left 140px desktop / 84px mobile medallion + animated red poking pointer arrow
// - Strict Non-Classroom rule: never mentions Google Classroom or points at #studentAuthBtn / #submitGradeBtn when !ctx.isClassroomAssignment

import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";
import { functions, signInWithGoogle } from "../../firebase-services.js";
import { soundEngine } from "../soundEngine.js?v=perf16";
import {
  STUDENT_TAB_PACKS,
  STUDENT_FAQ_PACKS,
  GUIDE_LINK_LABEL,
  normalizeGuideLang,
  localeForGuideLang,
  detectAutoGuideLang,
  adaptPoliteText,
  ensureGuideLocalePack,
  hasStudioAudioPack,
  pickBestGuideVoice
} from "../guideLocalePacks.js?v=lang3";

const STU_VOICE_KEY = "aiLearning_stuGuideVoice";
const STU_HOST_KEY = "aiLearning_stuGuideHost";
const STU_LOCALE_KEY = "aiLearning_stuGuideLocale";
const STU_LANG_KEY = "aiLearning_studentLang";
const STU_POS_KEY = "aiLearning_stuGuidePos";
const STU_TURNS_PREFIX = "aiLearning_stuGuideTurns_";
const MAX_STUDENT_TUTOR_TURNS = 8;

const STUDIO_MEDIA_BASE = "/assets/studio/guide";
const AUDIO_STUDENT_BASE = "/assets/audio/student_guide";

const askStudentGuideFn = httpsCallable(functions, "askStudentGuide", { timeout: 60000 });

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
const POINTER_TARGETS = {
  stu_auth: { sel: "#studentAuthBtn", preferDir: "up" },
  stu_submit: { sel: "#submitGradeBtn", preferDir: "up" },
  stu_room: { sel: "#roomModeBtn", preferDir: "up" },
  stu_audio: { sel: "#audioDrawerBtn", preferDir: "up" },
  stu_stage_bar: { sel: "#stageBar", preferDir: "up" },
  stu_subtab_bar: { sel: "#subtabBar", preferDir: "up" },
  stu_welcome_play: { sel: "#evocPlayBtn, #evocToggleBtn", preferDir: "right" },
  stu_listen_play: { sel: "#playAudioBtn", preferDir: "right" },
  stu_vocab_word: { sel: ".vocab-trigger, .pre-highlighted-vocab, [data-vocab]", preferDir: "down" },
  stu_discover_form: { sel: "#speakFormBtn, [data-vidx]", preferDir: "down" },
  stu_discover_meaning: { sel: "[data-meaning-play]", preferDir: "down" },
  stu_wc_sentences: { sel: "#popSentencePractice", preferDir: "left" },
  stu_discover_transform: { sel: "#morphBtn", preferDir: "down" }
};

// Built-in $0.00 Quick-Help FAQs paired with pre-recorded Chirp 3 HD MP3 clips (EN / TH / ZH / AR)
const STUDENT_FAQ = {
  faq_word_inspector: {
    clipId: "faq_word_inspector",
    target: "stu_vocab_word",
    q: "How do I hear & clear any word?",
    a: "Tap any highlighted vocabulary word — or double-click (or right-click) literally any English word anywhere on the screen — to open the Word Inspector with plain meanings, studio English audio, syllables, sounds, and optional 3-sentence practice."
  },
  faq_classroom_submit: {
    clipId: "faq_classroom_submit",
    target: "stu_submit",
    fallbackTarget: "stu_auth",
    q: "How is my work saved?",
    a: "Tap Sign in with Google at the top right using your Classroom email. As you interact with Discover screens and complete each activity, the completion percentage counts up to 100 percent and saves automatically to Google Classroom in the background."
  }
};

// Pre-recorded $0.00 activity guide text matching the 22 generated audio clips
const TAB_GUIDANCE = {
  first: {
    clipId: "first",
    target: "stu_welcome_play",
    text: "Welcome to your interactive English lesson! Watch the studio introduction, then tap any stage above to explore the grammar, story, vocabulary, and games."
  },
  a_form: {
    clipId: "a_form",
    target: "stu_discover_form",
    text: "Here is the Form board. Explore the tabs to see how this English pattern is built, and tap any word chip to hear clear natural pronunciation."
  },
  b_meaning: {
    clipId: "b_meaning",
    target: "stu_discover_meaning",
    text: "This is the Meaning board. Tap any statement card or speaker button to hear how native speakers use this pattern in real life."
  },
  transform: {
    clipId: "transform",
    target: "stu_discover_transform",
    text: "Welcome to the Transform workshop! Watch how sentences change step by step, and notice the highlighted words that shift."
  },
  c_prac_form: {
    clipId: "c_prac_form",
    target: null,
    text: "Time to practice Form! Read each sentence carefully and tap the matching word chip to snap it into the blank."
  },
  d_prac_meaning: {
    clipId: "d_prac_meaning",
    target: null,
    text: "In Practice Meaning, read each sentence card and sort it into the zone that best matches its meaning."
  },
  e_reading: {
    clipId: "e_reading",
    target: "stu_vocab_word",
    text: "Here is your main story. Tap any highlighted vocabulary word to open the Word Inspector, where you can hear the whole word, syllables, and individual sounds."
  },
  f_listening: {
    clipId: "f_listening",
    target: "stu_listen_play",
    text: "Press play to listen to the clear natural English narration. You can replay any part as many times as you like."
  },
  g_comp: {
    clipId: "g_comp",
    target: null,
    text: "Test your understanding! Read each comprehension question carefully and choose the best answer from the options."
  },
  h_quiz: {
    clipId: "h_quiz",
    target: null,
    text: "Here is the Quiz. Answer each multiple-choice and dropdown question carefully—your best careful first try counts."
  },
  i_gap_sent: {
    clipId: "i_gap_sent",
    target: null,
    text: "Welcome to Bridge Builder! Choose the missing vocabulary word that completes each sentence naturally."
  },
  j_unscramble: {
    clipId: "j_unscramble",
    target: null,
    text: "Tap the scrambled word tiles in the right order to rebuild each English sentence."
  },
  k_gap_text: {
    clipId: "k_gap_text",
    target: null,
    text: "Fill in the missing words in the passage by picking the right word for each gap in context."
  },
  l_true_false: {
    clipId: "l_true_false",
    target: null,
    text: "Read each statement carefully and choose True or False based on what you learned in the story."
  },
  n_flashcards: {
    clipId: "n_flashcards",
    target: "stu_vocab_word",
    text: "Flip each vocabulary card to check its meaning, or tap any word to drill down into its syllables, sounds, and slow English audio."
  },
  o_img_match: {
    clipId: "o_img_match",
    target: null,
    text: "Welcome to Lantern Lexicon! Look at the picture clue and tap the matching floating lantern word."
  },
  p_wordsearch: {
    clipId: "p_wordsearch",
    target: null,
    text: "Welcome to Constellation Wordsearch! Drag across the letters horizontally, vertically, or diagonally to highlight each hidden vocabulary word."
  },
  q_crossword: {
    clipId: "q_crossword",
    target: null,
    text: "Tap a clue or grid square in the Crossword, then type the letters of the matching vocabulary word."
  },
  r_cipher: {
    clipId: "r_cipher",
    target: null,
    text: "Rescue time in Splash Cipher! Guess the letters of the secret vocabulary word before the bucket tips."
  },
  m_wheel: {
    clipId: "m_wheel",
    target: null,
    text: "Spin the Question Wheel for a speaking prompt, and use the starter phrases below to kick off your answer."
  },
  ai_chat: {
    clipId: "ai_chat",
    target: null,
    text: "Chat in English with your lesson partner! Try using your target vocabulary words naturally in your replies."
  },
  acoustic_quiz: {
    clipId: "acoustic_quiz",
    target: null,
    text: "Tap the microphone to record a short spoken answer to each question, then submit to hear friendly pronunciation feedback."
  }
};

const A0_SIMPLE_GUIDANCE = {
  first: "Tap Play to start your lesson!",
  b_meaning: "Tap Play to hear each sentence.",
  transform: "Tap the button to change words.",
  c_prac_form: "Tap the best word to fit.",
  e_reading: "Tap any blue word for help.",
  f_listening: "Tap Play to listen slowly.",
  g_comp: "Tap the best answer.",
  k_gap_text: "Tap a word to fill the gap.",
  l_true_false: "Tap True or False.",
  h_quiz: "Pick the best answer.",
  i_gap_sent: "Pick the missing word.",
  j_unscramble: "Tap words in order.",
  n_flashcards: "Tap a card to flip and hear.",
  o_img_match: "Look at the picture. Tap the word.",
  p_wordsearch: "Find each hidden word.",
  q_crossword: "Tap a square and type.",
  r_cipher: "Pick letters to save the bucket.",
  m_wheel: "Spin the wheel and speak!",
  ai_chat: "Write a short English reply!",
  acoustic_quiz: "Tap the mic and speak!"
};

function buildTabGuidance(ctx, langMode = "en", isMale = false) {
  const tabId = ctx?.tabId || "first";
  const base = TAB_GUIDANCE[tabId] || TAB_GUIDANCE.first;
  const cefr = String(ctx?.cefrLevel || "").toUpperCase();
  const chips = ["faq_word_inspector"];
  if (ctx?.isClassroomAssignment === true) {
    chips.push("faq_classroom_submit");
  }
  const localizedPack = STUDENT_TAB_PACKS[langMode];
  let text =
    localizedPack && localizedPack[base.clipId]
      ? adaptPoliteText(localizedPack[base.clipId], langMode, isMale)
      : base.text;
  if (langMode === "en" && cefr === "A0" && A0_SIMPLE_GUIDANCE[tabId]) {
    text = A0_SIMPLE_GUIDANCE[tabId];
  }
  return {
    key: `tab:${tabId}:${langMode}:${cefr === "A0" ? "A0" : "std"}`,
    clipId: base.clipId,
    target: base.target || null,
    text,
    chips
  };
}

function injectStudentGuideStyles() {
  if (document.getElementById("aiStudentGuideStyles")) return;
  const style = document.createElement("style");
  style.id = "aiStudentGuideStyles";
  style.textContent = `
    #aiStudentGuideRoot {
      position: fixed;
      right: 16px;
      bottom: 16px;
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
    #aiStudentGuideRoot.hidden { display: none !important; }
    .stg-medallion-wrap {
      position: relative;
      width: 140px;
      height: 140px;
      flex-shrink: 0;
      pointer-events: auto;
    }
    .stg-halo {
      position: absolute;
      inset: -6px;
      border-radius: 9999px;
      border: 2px solid rgba(56, 189, 248, 0.34);
      pointer-events: none;
      transition: border-color 0.25s ease, opacity 0.25s ease;
    }
    .stg-medallion-wrap[data-state="speaking"] .stg-halo {
      border-color: rgba(251, 191, 36, 0.85);
      animation: stgHaloPulse 1.3s ease-in-out infinite;
    }
    .stg-medallion-wrap[data-state="listening"] .stg-halo {
      border-color: rgba(251, 113, 133, 0.88);
      animation: stgListenPulse 1.1s ease-out infinite;
    }
    .stg-medallion-wrap[data-state="thinking"] .stg-halo {
      border-color: rgba(56, 189, 248, 0.78);
      border-top-color: #f8fafc;
      animation: stgOrbitSpin 1.35s linear infinite;
    }
    .stg-portrait-shell {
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
    .stg-portrait-shell:active,
    #aiStudentGuideRoot.is-dragging .stg-portrait-shell,
    #aiStudentGuideRoot.is-dragging .stg-ribbon-head {
      cursor: grabbing;
    }
    .stg-poster, .stg-video {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center;
      border-radius: 9999px;
      display: block;
    }
    .stg-video {
      opacity: 0;
      transition: opacity 0.22s ease;
    }
    .stg-video.is-ready {
      opacity: 1;
    }
    .stg-status-pill {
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
    .stg-orbit-btn {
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
    .stg-orbit-btn:hover {
      transform: scale(1.07);
      background: rgba(30, 58, 138, 0.92);
      border-color: rgba(147, 197, 253, 0.72);
    }
    .stg-orbit-close { top: -2px; right: -2px; }
    .stg-orbit-host { top: 44%; left: -12px; transform: translateY(-50%); }
    .stg-orbit-host:hover { transform: translateY(-50%) scale(1.07); }
    .stg-orbit-voice { bottom: 6px; left: -6px; }
    .stg-orbit-log { bottom: 6px; right: -6px; }
    .stg-orbit-btn[aria-pressed="true"] {
      background: rgba(37, 99, 235, 0.85);
      border-color: rgba(147, 197, 253, 0.82);
    }
    .stg-column {
      display: flex;
      flex-direction: column;
      gap: 7px;
      width: 100%;
      min-width: 0;
      pointer-events: none;
    }
    .stg-ribbon {
      pointer-events: auto;
      padding: 10px 12px;
      border-radius: 16px;
      background: rgba(10, 17, 34, 0.96);
      border: 1px solid rgba(125, 211, 252, 0.36);
      box-shadow: 0 14px 34px rgba(0, 0, 0, 0.56);
    }
    .stg-ribbon-head {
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
    .stg-turns-badge {
      padding: 1px 7px;
      border-radius: 9999px;
      background: rgba(56, 189, 248, 0.16);
      border: 1px solid rgba(125, 211, 252, 0.36);
      color: #bae6fd;
      font-size: 10px;
      font-weight: 600;
      white-space: nowrap;
    }
    .stg-turns-badge.hidden { display: none; }
    .stg-ribbon-text {
      font-size: 12px;
      line-height: 1.45;
      color: #f1f5f9;
      white-space: pre-line;
      max-height: 142px;
      overflow-y: auto;
      scrollbar-width: thin;
      scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
    }
    .stg-command {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 6px;
      border-radius: 9999px;
      background: rgba(10, 17, 34, 0.96);
      border: 1px solid rgba(147, 197, 253, 0.34);
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.52);
    }
    .stg-command.hidden { display: none !important; }
    .stg-signin-bar {
      pointer-events: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 6px 10px;
      border-radius: 9999px;
      background: rgba(10, 17, 34, 0.96);
      border: 1px solid rgba(251, 191, 36, 0.45);
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.52);
    }
    .stg-signin-bar.hidden { display: none !important; }
    .stg-signin-btn {
      width: 100%;
      padding: 6px 12px;
      border-radius: 9999px;
      border: 1px solid rgba(147, 197, 253, 0.48);
      background: linear-gradient(135deg, rgba(37, 99, 235, 0.88), rgba(59, 130, 246, 0.88));
      color: #ffffff;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .stg-signin-btn:hover { filter: brightness(1.08); }
    .stg-mic-btn {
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
    .stg-mic-btn.is-listening {
      background: rgba(225, 29, 72, 0.72);
      border-color: rgba(253, 164, 175, 0.9);
      color: #fff1f2;
    }
    .stg-mic-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .stg-input {
      flex: 1;
      min-width: 0;
      padding: 6px 8px;
      border: none;
      background: transparent;
      color: #f8fafc;
      font-size: 12px;
      outline: none;
    }
    .stg-input::placeholder { color: #94a3b8; }
    .stg-send-btn {
      padding: 7px 13px;
      border-radius: 9999px;
      border: 1px solid rgba(147, 197, 253, 0.55);
      background: linear-gradient(135deg, rgba(37, 99, 235, 0.92), rgba(59, 130, 246, 0.92));
      color: #ffffff;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      flex-shrink: 0;
    }
    .stg-send-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .stg-drawer {
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 7px;
      max-height: min(240px, calc(100dvh - 410px));
      padding: 9px 11px;
      border-radius: 16px;
      background: rgba(9, 15, 30, 0.96);
      border: 1px solid rgba(147, 197, 253, 0.30);
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.58);
      overflow: hidden;
    }
    .stg-drawer.hidden { display: none !important; }
    .stg-log-list {
      flex: 1;
      min-height: 70px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-right: 2px;
      scrollbar-width: thin;
      scrollbar-color: rgba(148, 163, 184, 0.3) transparent;
    }
    .stg-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      padding-top: 6px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }
    .stg-chip {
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
    .stg-chip:hover { background: rgba(56, 189, 248, 0.26); }
    .stg-wave {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      height: 12px;
      opacity: 0;
      transition: opacity 0.2s ease;
    }
    .stg-wave.is-active { opacity: 1; }
    .stg-wave span {
      display: inline-block;
      width: 2.5px;
      height: 100%;
      border-radius: 999px;
      background: #fbbf24;
      transform-origin: center;
      animation: stgWaveBar 0.72s ease-in-out infinite;
    }
    .stg-wave span:nth-child(2) { animation-delay: 0.14s; }
    .stg-wave span:nth-child(3) { animation-delay: 0.28s; }
    .stg-wave span:nth-child(4) { animation-delay: 0.42s; }
    @keyframes stgHaloPulse {
      0%, 100% { transform: scale(1); opacity: 0.65; }
      50% { transform: scale(1.06); opacity: 1; }
    }
    @keyframes stgListenPulse {
      0% { transform: scale(1); opacity: 0.9; }
      100% { transform: scale(1.14); opacity: 0.15; }
    }
    @keyframes stgOrbitSpin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes stgWaveBar {
      0%, 100% { transform: scaleY(0.28); }
      50% { transform: scaleY(1); }
    }
    @media (max-width: 640px) {
      #aiStudentGuideRoot {
        left: 10px;
        top: 56px;
        gap: 8px;
        width: min(232px, calc(100vw - 20px));
      }
      .stg-medallion-wrap {
        width: 84px;
        height: 84px;
      }
      .stg-orbit-btn {
        width: 26px;
        height: 26px;
        font-size: 11px;
      }
      .stg-ribbon { padding: 8px 10px; }
      .stg-ribbon-text { font-size: 11.5px; max-height: 112px; }
    }
    @media (max-height: 440px) and (orientation: landscape) {
      #aiStudentGuideRoot {
        top: 46px;
        width: min(228px, calc(100vw - 20px));
        gap: 6px;
      }
      .stg-medallion-wrap { width: 74px; height: 74px; }
      .stg-ribbon-text { max-height: 76px; }
    }
    #stgRedArrow {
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
    #stgRedArrow.hidden { display: none !important; }
    #stgRedArrow .stg-arrow-inner {
      width: 44px;
      height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    #stgRedArrow[data-dir="right"] .stg-arrow-inner { animation: stgPokeRight 0.95s ease-in-out infinite; }
    #stgRedArrow[data-dir="left"] .stg-arrow-inner { animation: stgPokeLeft 0.95s ease-in-out infinite; }
    #stgRedArrow[data-dir="down"] .stg-arrow-inner { animation: stgPokeDown 0.95s ease-in-out infinite; }
    #stgRedArrow[data-dir="up"] .stg-arrow-inner { animation: stgPokeUp 0.95s ease-in-out infinite; }
    @keyframes stgPokeRight {
      0%, 100% { transform: translateX(-8px); }
      45% { transform: translateX(4px); }
      65% { transform: translateX(-2px); }
      82% { transform: translateX(4px); }
    }
    @keyframes stgPokeLeft {
      0%, 100% { transform: translateX(8px); }
      45% { transform: translateX(-4px); }
      65% { transform: translateX(2px); }
      82% { transform: translateX(-4px); }
    }
    @keyframes stgPokeDown {
      0%, 100% { transform: translateY(-8px); }
      45% { transform: translateY(4px); }
      65% { transform: translateY(-2px); }
      82% { transform: translateY(4px); }
    }
    @keyframes stgPokeUp {
      0%, 100% { transform: translateY(8px); }
      45% { transform: translateY(-4px); }
      65% { transform: translateY(2px); }
      82% { transform: translateY(-4px); }
    }
    @media (prefers-reduced-motion: reduce) {
      .stg-halo, .stg-wave span, #stgRedArrow .stg-arrow-inner { animation: none !important; }
    }
  `;
  document.head.appendChild(style);
}

class StudentGuideMedallion {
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

    // Web Audio RAM playback engine with 160ms inaudible hardware wake-up lead-in
    this.playCtx = null;
    this.activeBufferSource = null;
    this.lipSyncTimer = null;
    this.audioBufferCache = new Map();
    this.audioPlaySeq = 0;
    this.isAudioPlaying = false;
    this.audioEl = new Audio();
    this.audioEl.preload = "auto";
    this.playingKind = "none"; // "none" | "custom_ai" | "step_clip" | "faq"
    this.pendingStepGuidance = null;
    this.queueTimer = null;

    // Single video decoder + blob cache (20s calm 2-part idle + 20s 2-part seamless talking)
    this.videoBlobCache = new Map();
    this.currentVideoKey = "";
    this.idleVariant = 1;
    this.talkingVariant = 1;
    this.preloadToken = 0;

    this.lastContext = {
      lessonId: null,
      tabId: "first",
      cefrLevel: "B1",
      isClassroomAssignment: false,
      advancedAiEnabled: false,
      isVideoTab: true,
      isSignedIn: false
    };
    this.turnsRemaining = MAX_STUDENT_TUTOR_TURNS;
    this.lastGuidanceKey = "";
    this.messages = [];
    this.currentChips = [];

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

    injectStudentGuideStyles();
    this._mountDom();
    this._bindAudioEvents();
    document.addEventListener("visibilitychange", this._onVisibilityChange);
    window.addEventListener("resize", this._onResize);
    window.addEventListener("scroll", this._onPointerReposition, { passive: true, capture: true });
    window.addEventListener("pagehide", this._onPageHide);
    window.addEventListener("aiLearning:avatarNudge", (ev) => {
      this.showNudge(ev?.detail, this.lastContext);
    });
    // Global Single-Voice Audio Arbiter: whenever lesson/word audio starts or Word Panel closes, immediately yield Guide voice
    window.addEventListener("aiLearning:stopGuideVoice", (ev) => {
      this._stopAudio({ clearQueue: true });
      clearTimeout(this._nudgeIdleTimer);
      if (this.isOpen && !this.busy && !this.listening) this._setVisualState("idle");
      if (ev?.detail?.hidePointer) this._hidePointer();
    });
  }

  showNudge(detail, ctx) {
    const text = String(detail?.text || "").trim();
    const targetKey = detail?.target === null ? null : (detail?.target || "stu_subtab_bar");
    const isSilent = Boolean(detail?.silent);
    if (!text) return;
    this._nudgeActiveUntil = Date.now() + 5000;
    if (!this.isOpen) this.open(ctx || this.lastContext, { suppressIntro: true });
    this._stopAudio({ clearQueue: true });
    this._setRibbonText(text);
    if (targetKey && this._canPointTo(targetKey)) {
      requestAnimationFrame(() => this._pointToTarget(targetKey));
    } else if (targetKey === null) {
      this._hidePointer();
    }
    if (isSilent) {
      if (this.isOpen && !this.busy && !this.listening) this._setVisualState("idle");
      return;
    }
    if (this.voiceOn) {
      const nudgeSeq = ++this.audioPlaySeq;
      const runSpeak = () => {
        if (nudgeSeq !== this.audioPlaySeq || !this.isOpen || !this.voiceOn) return;
        this._setVisualState("speaking");
        if (!detail?.alreadySpoken) {
          const lang = String(detail?.lang || this._langMode() || "en").toLowerCase().split("-")[0];
          if (lang && lang !== "en") {
            this._speakNativeFallback(text, "nudge", lang);
          } else if (typeof soundEngine?.speak === "function") {
            try {
              soundEngine.speak(text, {
                stopExternal: false,
                onEnd: () => {
                  if (this.isOpen && !this.isAudioPlaying && !this.busy && !this.listening) {
                    this._setVisualState("idle");
                  }
                }
              });
            } catch (_) {}
          }
        }
        clearTimeout(this._nudgeIdleTimer);
        this._nudgeIdleTimer = setTimeout(() => {
          if (this.isOpen && !this.isAudioPlaying && !this.busy && !this.listening) {
            this._setVisualState("idle");
          }
        }, Math.min(6500, Math.max(2600, text.length * 65)));
      };
      if (!detail?.alreadySpoken && typeof soundEngine?.waitUntilSpeechIdle === "function" && soundEngine.isSpeechActive?.()) {
        soundEngine.waitUntilSpeechIdle(4000).then(runSpeak);
      } else {
        runSpeak();
      }
    }
  }

  _readVoicePref() {
    try {
      const val = localStorage.getItem(STU_VOICE_KEY);
      return val === null ? true : val === "1";
    } catch (_) {
      return true;
    }
  }

  _writeVoicePref(on) {
    try { localStorage.setItem(STU_VOICE_KEY, on ? "1" : "0"); } catch (_) {}
  }

  _readHostPref() {
    try {
      return localStorage.getItem(STU_HOST_KEY) === "male" ? "male" : "female";
    } catch (_) {
      return "female";
    }
  }

  _writeHostPref(gender) {
    try { localStorage.setItem(STU_HOST_KEY, gender === "male" ? "male" : "female"); } catch (_) {}
  }

  _readLocalePref() {
    try {
      const explicitLang = localStorage.getItem(STU_LANG_KEY);
      if (explicitLang) return localeForGuideLang(normalizeGuideLang(explicitLang));
      const savedLoc = localStorage.getItem(STU_LOCALE_KEY);
      if (savedLoc) return savedLoc;
    } catch (_) {}
    return localeForGuideLang(detectAutoGuideLang());
  }

  _langMode() {
    return normalizeGuideLang(this.lastContext?.lang || this.lastReplyLocale || "en");
  }

  _writeLocalePref(loc, { broadcast = true } = {}) {
    if (!loc) return;
    const prevLang = this._langMode();
    const nextLang = normalizeGuideLang(loc);
    this.lastReplyLocale = loc;
    this.lastContext.lang = nextLang;
    try {
      localStorage.setItem(STU_LOCALE_KEY, loc);
      localStorage.setItem(STU_LANG_KEY, nextLang);
    } catch (_) {}
    if (broadcast) {
      window.dispatchEvent(new CustomEvent("aiLearning:studentLangChanged", { detail: { lang: nextLang } }));
    }
    if (nextLang !== prevLang && this.currentChips?.length) {
      ensureGuideLocalePack(nextLang).then(() => this._renderChips(this.currentChips));
    } else if (nextLang !== "en") {
      ensureGuideLocalePack(nextLang);
    }
  }

  _readTurnsRemaining(lessonId) {
    if (!lessonId) return MAX_STUDENT_TUTOR_TURNS;
    try {
      const raw = sessionStorage.getItem(`${STU_TURNS_PREFIX}${lessonId}`);
      if (raw === null) return MAX_STUDENT_TUTOR_TURNS;
      const n = Number(raw);
      return Number.isFinite(n) ? Math.max(0, Math.min(MAX_STUDENT_TUTOR_TURNS, n)) : MAX_STUDENT_TUTOR_TURNS;
    } catch (_) {
      return MAX_STUDENT_TUTOR_TURNS;
    }
  }

  _writeTurnsRemaining(lessonId, n) {
    const clamped = Math.max(0, Math.min(MAX_STUDENT_TUTOR_TURNS, Number(n)));
    this.turnsRemaining = clamped;
    if (!lessonId) return;
    try { sessionStorage.setItem(`${STU_TURNS_PREFIX}${lessonId}`, String(clamped)); } catch (_) {}
  }

  _notifyState(open) {
    window.dispatchEvent(new CustomEvent("aiLearning:studentGuideStateChanged", { detail: { open: Boolean(open) } }));
  }

  _hostMeta() {
    const isMale = this.hostGender === "male";
    const prefix = isMale ? "male" : "female";
    const lang = this._langMode();
    const audioBase = lang === "en" ? `${AUDIO_STUDENT_BASE}/${prefix}` : `${AUDIO_STUDENT_BASE}/${lang}/${prefix}`;
    return {
      label: isMale ? "Oliver · Lesson Guide" : "Clara · Lesson Guide",
      shortName: isMale ? "Oliver" : "Clara",
      poster: `${STUDIO_MEDIA_BASE}/${prefix}_poster.webp`,
      idle1Url: `${STUDIO_MEDIA_BASE}/${prefix}_idle_1.mp4`,
      idle2Url: `${STUDIO_MEDIA_BASE}/${prefix}_idle_2.mp4`,
      talking1Url: `${STUDIO_MEDIA_BASE}/${prefix}_talking_1.mp4`,
      talking2Url: `${STUDIO_MEDIA_BASE}/${prefix}_talking_2.mp4`,
      audioBase
    };
  }

  _setVisualState(state) {
    const wrap = this.el?.querySelector(".stg-medallion-wrap");
    const pill = this.el?.querySelector("#stgStatusPill");
    const wave = this.el?.querySelector("#stgWave");
    if (wrap) wrap.dataset.state = state;

    if (pill) {
      if (state === "speaking") pill.textContent = "Speaking";
      else if (state === "listening") pill.textContent = "Listening…";
      else if (state === "thinking") pill.textContent = "Thinking…";
      else pill.textContent = this._hostMeta().shortName;
    }
    if (wave) wave.classList.toggle("is-active", state === "speaking");

    this._switchVideoLoop(state === "speaking" ? "talking" : "idle");
  }

  // Mobile Single Active Video Decoder Guard: release decoder completely on video tabs
  _pauseMedallionVideoForPoster() {
    if (!this.videoEl) return;
    try {
      this.videoEl.pause();
      if (this.videoEl.hasAttribute("src")) {
        this.videoEl.removeAttribute("src");
        this.videoEl.load();
      }
    } catch (_) {}
    this.currentVideoKey = "";
    this.videoEl.classList.remove("is-ready");
  }

  async _preloadHostVideos(gender) {
    if (this.lastContext.isVideoTab) return;
    const token = ++this.preloadToken;
    const prefix = gender === "male" ? "male" : "female";
    const pairs = [
      [`${gender}_idle_1`, `${STUDIO_MEDIA_BASE}/${prefix}_idle_1.mp4`],
      [`${gender}_talking_1`, `${STUDIO_MEDIA_BASE}/${prefix}_talking_1.mp4`],
      [`${gender}_talking_2`, `${STUDIO_MEDIA_BASE}/${prefix}_talking_2.mp4`],
      [`${gender}_idle_2`, `${STUDIO_MEDIA_BASE}/${prefix}_idle_2.mp4`]
    ];

    for (const [key, url] of pairs) {
      if (token !== this.preloadToken || !this.isOpen || this.lastContext.isVideoTab) return;
      if (this.videoBlobCache.has(key)) continue;
      try {
        const res = await fetch(url, { cache: "force-cache" });
        if (!res.ok) continue;
        const blob = await res.blob();
        if (token !== this.preloadToken || !this.isOpen) return;
        const blobUrl = URL.createObjectURL(blob);
        this.videoBlobCache.set(key, blobUrl);
        if (!this.lastContext.isVideoTab) {
          if (key === `${this.hostGender}_idle_${this.idleVariant}` && this.playingKind === "none") {
            this._switchVideoLoop("idle");
          } else if (key === `${this.hostGender}_talking_${this.talkingVariant}` && this.playingKind !== "none" && !this.videoEl?.src?.startsWith("blob:")) {
            this._switchVideoLoop("talking");
          }
        }
      } catch (_) {}
    }
  }

  _switchVideoLoop(mode, { forceSwap = false } = {}) {
    if (!this.videoEl || !this.isOpen) return;

    // Mobile Single Active Video Decoder Guard: static WebP poster only on video tabs
    if (this.lastContext.isVideoTab) {
      this._pauseMedallionVideoForPoster();
      return;
    }

    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this._pauseMedallionVideoForPoster();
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
    if (document.hidden || this.lastContext.isVideoTab) {
      try { this.videoEl.pause(); } catch (_) {}
    } else if (this.videoEl.src) {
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
    if (!analyser) return;
    const buf = new Uint8Array(analyser.fftSize);
    const reducedMotion = () => Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const canAnimateNow = () => Boolean(this.videoEl && !this.lastContext.isVideoTab && !reducedMotion());
    const wave = this.el?.querySelector("#stgWave");

    // Pre-roll the talking clip ~155ms ahead of the first loud audio sample so decoder spin-up
    // and the 180ms DAC lead-in land FLUSH with syllable #1.
    const PRE_ROLL_MS = 155;
    const preRollWaitMs = Math.max(0, firstWordDelayMs - PRE_ROLL_MS);
    const activeGuardUntil = Date.now() + firstWordDelayMs + 110;
    let silentTicks = 0;

    if (canAnimateNow()) {
      if (preRollWaitMs > 20) {
        try {
          this.videoEl.pause();
          if (this.videoEl.readyState >= 1) this.videoEl.currentTime = 0;
        } catch (_) {}
        this.lipPreRollTimer = setTimeout(() => {
          if (seq !== this.audioPlaySeq || !this.isOpen || !this.isAudioPlaying || document.hidden || !canAnimateNow()) return;
          try {
            this.videoEl.playbackRate = 1.04;
            this.videoEl.play().catch(() => {});
          } catch (_) {}
        }, preRollWaitMs);
      } else if (!document.hidden) {
        try {
          this.videoEl.playbackRate = 1.04;
          if (this.videoEl.paused) this.videoEl.play().catch(() => {});
        } catch (_) {}
      }
    }

    this.lipSyncTimer = setInterval(() => {
      if (seq !== this.audioPlaySeq || !this.isOpen || !this.isAudioPlaying) {
        this._stopLipSyncLoop();
        return;
      }
      if (document.hidden) return;

      analyser.getByteTimeDomainData(buf);
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / buf.length);
      const animateNow = canAnimateNow();

      if (rms > 0.015) {
        silentTicks = 0;
        if (wave) wave.classList.add("is-active");
        if (animateNow) {
          try {
            this.videoEl.playbackRate = Math.min(1.14, Math.max(0.96, 0.96 + rms * 1.45));
          } catch (_) {}
          if (this.videoEl.paused) {
            this.videoEl.play().catch(() => {});
          }
        }
      } else if (Date.now() >= activeGuardUntil) {
        silentTicks++;
        if (silentTicks <= 3) {
          if (animateNow) {
            try { this.videoEl.playbackRate = 0.84; } catch (_) {}
          }
        } else if (silentTicks <= 7) {
          if (wave) wave.classList.remove("is-active");
          if (animateNow) {
            try { this.videoEl.playbackRate = 0.45; } catch (_) {}
          }
        } else {
          if (wave) wave.classList.remove("is-active");
          if (animateNow && !this.videoEl.paused) {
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
    // Global Single-Voice Audio Arbiter:
    // - Auto step_clip waits politely if word/lesson speech is currently speaking
    // - Explicit user-clicked FAQ / AI Tutor reply yields lesson speech cleanly
    if (kind === "step_clip" && typeof soundEngine?.waitUntilSpeechIdle === "function" && soundEngine.isSpeechActive?.()) {
      await soundEngine.waitUntilSpeechIdle(4500);
      if (seq !== this.audioPlaySeq || !this.isOpen || !this.voiceOn) return;
    } else if (typeof soundEngine?.stopSpeech === "function") {
      soundEngine.stopSpeech({ notifyExternal: false });
    }
    this.playingKind = kind;
    this.isAudioPlaying = true;

    try {
      const ctx = this._ensurePlayCtx();
      const buffer = ctx ? await this._decodeAudioSource(src) : null;
      if (seq !== this.audioPlaySeq || !this.isOpen || !this.voiceOn) return;

      if (ctx && buffer) {
        // 180ms inaudible hardware wake-up lead-in prevents Bluetooth/OS DAC first-syllable clipping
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

  _speakNativeFallback(text, kind = "step_clip", overrideLang = null) {
    const cleanSpoken = typeof soundEngine?.sanitizeForSpeech === "function"
      ? soundEngine.sanitizeForSpeech(text)
      : String(text || "").trim();
    if (!cleanSpoken || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(cleanSpoken);
      const lang = String(overrideLang || this._langMode() || "en").toLowerCase().split("-")[0];
      const loc = localeForGuideLang(lang);
      utter.lang = loc;
      const voices = window.speechSynthesis.getVoices() || [];
      const isMale = this.hostGender === "male";
      const match = pickBestGuideVoice(voices, lang, isMale);
      if (match) {
        utter.voice = match;
        utter.lang = match.lang || loc;
      }
      utter.rate = 0.96;
      utter.pitch = isMale ? 0.96 : 1.04;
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
    this._syncInputPlaceholder();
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
    const input = this.el?.querySelector("#stgInput");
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

      recorder.onstop = () => {
        const elapsedSec = Math.max(0.2, (Date.now() - this.recordStartMs) / 1000);
        const wasCancelled = this.recordCancelled;
        const heardSpeech = this.recordHasSpeech;
        const finalMime = (recorder.mimeType || chosenMime || "audio/webm").split(";")[0];
        this._cleanupRecorder();
        this.listening = false;
        this._syncInputPlaceholder();
        this._renderMicBtn();

        if (wasCancelled || !this.isOpen || chunks.length === 0 || elapsedSec < 0.35) {
          if (this.isOpen && !this.busy) this._setVisualState("idle");
          return;
        }
        if (!heardSpeech && elapsedSec < 1.0) {
          if (this.isOpen && !this.busy) this._setVisualState("idle");
          return;
        }

        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size < 800 || blob.size > 430000) {
          if (blob.size > 430000) {
            this._appendMessage("guide", "That voice clip was a little long — please keep spoken questions under 15 seconds.");
          }
          if (this.isOpen && !this.busy) this._setVisualState("idle");
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || "");
          const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : "";
          if (base64.length > 100 && base64.length <= 600000) {
            this._handleUserAudioQuestion(base64, finalMime, Math.min(15, Math.ceil(elapsedSec)));
          } else if (this.isOpen && !this.busy) {
            this._setVisualState("idle");
          }
        };
        reader.readAsDataURL(blob);
      };

      this.mediaRecorder = recorder;
      this.recordStartMs = Date.now();
      this.listening = true;
      if (input) input.placeholder = "Listening… tap ⏹ or pause";
      this._renderMicBtn();
      this._setVisualState("listening");
      recorder.start(250);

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
            if (totalMs >= 15000) {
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
              this._stopMic({ cancel: false });
            } else if (!this.recordHasSpeech && totalMs >= 7000) {
              this._stopMic({ cancel: true });
            }
          }, 120);
        }
      } catch (_) {
        this.silenceTimer = setInterval(() => {
          if (Date.now() - this.recordStartMs >= 15000) this._stopMic({ cancel: false });
        }, 500);
      }
    } catch (err) {
      this._cleanupRecorder();
      this.listening = false;
      this._renderMicBtn();
      this._setVisualState("idle");
      const name = String(err?.name || "");
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        this._appendMessage("guide", "Microphone permission was blocked — allow microphone access in your browser or type your question below.");
      } else if (SpeechRecognitionCtor) {
        this._startSpeechRecognitionFallback();
      } else {
        this._appendMessage("guide", "Could not access your microphone — please check your mic or type your question below.");
      }
    }
  }

  _startSpeechRecognitionFallback() {
    if (!SpeechRecognitionCtor) return;
    const input = this.el?.querySelector("#stgInput");
    let finalTranscript = "";
    try {
      const rec = new SpeechRecognitionCtor();
      rec.lang = this.lastReplyLocale || navigator.language || "en-GB";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        this.listening = true;
        if (input) input.placeholder = "Listening… speak now";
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
        this._syncInputPlaceholder();
        this._renderMicBtn();
        this._setVisualState("idle");
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          this._appendMessage("guide", "Microphone permission was blocked — allow microphone access or type your question below.");
        }
      };

      rec.onend = () => {
        const spoken = (finalTranscript || input?.value || "").trim().slice(0, 300);
        this.listening = false;
        this.recognition = null;
        this._syncInputPlaceholder();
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
    if (!HAS_MIC_SUPPORT || !this.lastContext.advancedAiEnabled || !this.lastContext.isSignedIn) return;
    if (this.turnsRemaining <= 0) return;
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
    if (document.getElementById("aiStudentGuideRoot")) {
      this.el = document.getElementById("aiStudentGuideRoot");
      this.videoEl = this.el.querySelector("#stgVideo");
      this.posterEl = this.el.querySelector("#stgPoster");
      return;
    }

    const root = document.createElement("aside");
    root.id = "aiStudentGuideRoot";
    root.setAttribute("aria-label", "Student Lesson Guide");
    root.className = "hidden";

    const meta = this._hostMeta();
    const micBtnHtml = HAS_MIC_SUPPORT
      ? `<button id="stgMicBtn" class="stg-mic-btn" type="button" title="Speak in English or your language" aria-label="Speak via microphone">🎤</button>`
      : "";

    root.innerHTML = `
      <div class="stg-medallion-wrap" data-state="idle">
        <div class="stg-halo" aria-hidden="true"></div>
        <div id="stgPortraitShell" class="stg-portrait-shell" title="Drag to move anywhere · Tap for Quick Help">
          <img id="stgPoster" class="stg-poster" src="${esc(meta.poster)}" alt="Student Lesson Guide" decoding="async" draggable="false" />
          <video id="stgVideo" class="stg-video" playsinline muted loop preload="none" aria-hidden="true"></video>
        </div>
        <div id="stgStatusPill" class="stg-status-pill">${esc(meta.shortName)}</div>

        <button id="stgCloseBtn" class="stg-orbit-btn stg-orbit-close" type="button" title="Close Help Guide" aria-label="Close Help Guide">✕</button>
        <button id="stgHostBtn" class="stg-orbit-btn stg-orbit-host" type="button" title="Switch between Clara (Female) &amp; Oliver (Male)" aria-label="Switch Guide Voice"><svg class="stg-yinyang" width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" style="display:block;transition:transform 0.35s ease;"><circle cx="12" cy="12" r="10.5" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/><path d="M12 1.5 A10.5 10.5 0 0 1 12 22.5 A5.25 5.25 0 0 1 12 12 A5.25 5.25 0 0 0 12 1.5 Z" fill="#0f172a"/><circle cx="12" cy="6.75" r="1.65" fill="#0f172a"/><circle cx="12" cy="17.25" r="1.65" fill="#f8fafc"/></svg></button>
        <button id="stgVoiceBtn" class="stg-orbit-btn stg-orbit-voice" type="button" title="Toggle Voice vs Text" aria-label="Toggle Voice">🔊</button>
        <button id="stgLogBtn" class="stg-orbit-btn stg-orbit-log" type="button" title="Quick Help &amp; Transcript" aria-label="Toggle Quick Help">☰</button>
      </div>

      <div class="stg-column">
        <div class="stg-ribbon">
          <div id="stgRibbonHead" class="stg-ribbon-head" title="Drag to move anywhere">
            <span id="stgHostLabel" style="font-weight:600;">${esc(meta.label)}</span>
            <span style="display:inline-flex; align-items:center; gap:5px;">
              <span id="stgTurnsBadge" class="stg-turns-badge hidden">8 left</span>
              <span id="stgWave" class="stg-wave" aria-hidden="true"><span></span><span></span><span></span><span></span></span>
            </span>
          </div>
          <div id="stgRibbonText" class="stg-ribbon-text" dir="auto"></div>
          <a id="stgGuideLink" class="hidden" href="/guide.html#student-overview" target="_blank" rel="noopener" style="display:none; margin-top:7px; padding:4px 10px; border-radius:999px; background:rgba(56,189,248,0.16); border:1px solid rgba(125,211,252,0.4); color:#bae6fd; font-size:11px; font-weight:600; text-decoration:none;">📖 Full Guide →</a>
        </div>

        <div id="stgSignInBar" class="stg-signin-bar hidden">
          <button id="stgSignInBtn" class="stg-signin-btn" type="button">Sign in with Google to ask AI Tutor</button>
        </div>

        <form id="stgForm" class="stg-command hidden">
          ${micBtnHtml}
          <input id="stgInput" class="stg-input" type="text" maxlength="300" dir="auto" placeholder="Ask in English or your language…" />
          <button id="stgSendBtn" class="stg-send-btn" type="submit">Ask</button>
        </form>

        <div id="stgDrawer" class="stg-drawer hidden">
          <div style="display:flex; align-items:center; justify-content:space-between; font-size:11px; color:#93c5fd;">
            <span style="font-weight:600;">Quick Help &amp; History</span>
            <button id="stgDrawerHideBtn" type="button" style="background:none; border:none; color:#94a3b8; font-size:11px; cursor:pointer;">Hide</button>
          </div>
          <div id="stgLogList" class="stg-log-list" dir="auto"></div>
          <div id="stgChips" class="stg-chips"></div>
        </div>
      </div>
    `;

    document.body.appendChild(root);
    this.el = root;
    this.videoEl = root.querySelector("#stgVideo");
    this.posterEl = root.querySelector("#stgPoster");

    let arrow = document.getElementById("stgRedArrow");
    if (!arrow) {
      arrow = document.createElement("div");
      arrow.id = "stgRedArrow";
      arrow.className = "hidden";
      arrow.setAttribute("aria-hidden", "true");
      arrow.innerHTML = `<div class="stg-arrow-inner"></div>`;
      document.body.appendChild(arrow);
    }
    this.arrowEl = arrow;

    this.videoEl.addEventListener("playing", () => {
      if (!this.lastContext.isVideoTab) {
        this.videoEl.classList.add("is-ready");
      }
    });

    this.videoEl.addEventListener("ended", () => {
      if (!this.isOpen || this.lastContext.isVideoTab) return;
      if (this.playingKind !== "none") {
        // Seamlessly alternate 10s talking_1 <-> 10s talking_2 (20s non-repeating cycle, identical anchor frame)
        this.talkingVariant = this.talkingVariant === 1 ? 2 : 1;
        this._switchVideoLoop("talking", { forceSwap: true });
        return;
      }
      this.idleVariant = this.idleVariant === 1 ? 2 : 1;
      this._switchVideoLoop("idle", { forceSwap: true });
    });

    root.querySelector("#stgCloseBtn").onclick = () => this.close();
    root.querySelector("#stgLogBtn").onclick = () => this._toggleDrawer();
    root.querySelector("#stgDrawerHideBtn").onclick = () => this._toggleDrawer(false);
    this._bindDragHandle(root.querySelector("#stgPortraitShell"), { toggleOnClick: true });
    this._bindDragHandle(root.querySelector("#stgRibbonHead"), { toggleOnClick: false });

    root.querySelector("#stgHostBtn").onclick = () => {
      this.hostGender = this.hostGender === "female" ? "male" : "female";
      this._writeHostPref(this.hostGender);
      this._applyHostUi();
      if (!this.lastContext.isVideoTab) this._preloadHostVideos(this.hostGender);
      if (this.voiceOn && this.playingKind !== "custom_ai") {
        const lastGuide = [...this.messages].reverse().find((m) => m.role === "guide");
        if (lastGuide?.clipId) this._playClip(lastGuide.clipId, "step_clip", lastGuide.text);
      }
    };

    root.querySelector("#stgVoiceBtn").onclick = () => {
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

    const signInBtn = root.querySelector("#stgSignInBtn");
    if (signInBtn) {
      signInBtn.onclick = async () => {
        signInBtn.disabled = true;
        signInBtn.textContent = "Signing in…";
        try {
          await signInWithGoogle();
        } catch (err) {
          this._appendMessage("guide", `Sign-in was cancelled or blocked (${err?.message || "try again"}).`);
        } finally {
          signInBtn.disabled = false;
          signInBtn.textContent = "Sign in with Google to ask AI Tutor";
        }
      };
    }

    const micBtn = root.querySelector("#stgMicBtn");
    if (micBtn) micBtn.onclick = () => this._toggleMic();

    root.querySelector("#stgForm").onsubmit = (e) => {
      e.preventDefault();
      if (this.listening) this._stopMic({ cancel: false });
      if (!this.lastContext.advancedAiEnabled || !this.lastContext.isSignedIn || this.turnsRemaining <= 0) return;
      const input = root.querySelector("#stgInput");
      const q = (input.value || "").trim().slice(0, 300);
      if (!q || this.busy) return;
      input.value = "";
      this._handleUserQuestion(q);
    };

    this._applyHostUi();
    this._renderControls();
    this._renderTier2Controls();
    this._renderMicBtn();
    this._renderTranscript();
  }

  _applyHostUi() {
    const meta = this._hostMeta();
    if (this.posterEl) this.posterEl.src = meta.poster;
    const labelEl = this.el?.querySelector("#stgHostLabel");
    if (labelEl) labelEl.textContent = meta.label;
    const yinYang = this.el?.querySelector(".stg-yinyang");
    if (yinYang) yinYang.style.transform = this.hostGender === "male" ? "rotate(180deg)" : "rotate(0deg)";
    this.currentVideoKey = "";
    if (this.videoEl) {
      this.videoEl.classList.remove("is-ready");
      if (this.isOpen) {
        if (this.lastContext.isVideoTab) this._pauseMedallionVideoForPoster();
        else this._switchVideoLoop(this.playingKind !== "none" ? "talking" : "idle");
      }
    }
    if (!this.busy && !this.listening && this.playingKind === "none") {
      const pill = this.el?.querySelector("#stgStatusPill");
      if (pill) pill.textContent = meta.shortName;
    }
  }

  _syncInputPlaceholder() {
    const input = this.el?.querySelector("#stgInput");
    if (!input) return;
    if (this.turnsRemaining <= 0) {
      input.placeholder = "8/8 AI Tutor questions used";
    } else {
      input.placeholder = "Ask in English or your language…";
    }
  }

  _renderTier2Controls() {
    const form = this.el?.querySelector("#stgForm");
    const signInBar = this.el?.querySelector("#stgSignInBar");
    const badge = this.el?.querySelector("#stgTurnsBadge");
    const input = this.el?.querySelector("#stgInput");
    const sendBtn = this.el?.querySelector("#stgSendBtn");
    const micBtn = this.el?.querySelector("#stgMicBtn");

    const aiOn = Boolean(this.lastContext.advancedAiEnabled);
    const signedIn = Boolean(this.lastContext.isSignedIn);
    const exhausted = this.turnsRemaining <= 0;

    if (!aiOn) {
      if (form) form.classList.add("hidden");
      if (signInBar) signInBar.classList.add("hidden");
      if (badge) badge.classList.add("hidden");
      return;
    }

    if (!signedIn) {
      if (form) form.classList.add("hidden");
      if (signInBar) signInBar.classList.remove("hidden");
      if (badge) badge.classList.add("hidden");
      return;
    }

    if (signInBar) signInBar.classList.add("hidden");

    // Never show the bottom mic / Ask bar when unusable (0 turns remaining)
    if (exhausted) {
      if (form) form.classList.add("hidden");
      if (badge) badge.classList.add("hidden");
      return;
    }

    if (form) form.classList.remove("hidden");
    if (badge) {
      badge.textContent = `${this.turnsRemaining} left`;
      badge.classList.remove("hidden");
    }

    if (input) input.disabled = this.busy;
    if (sendBtn) sendBtn.disabled = this.busy;
    if (micBtn) micBtn.disabled = this.busy;
    this._syncInputPlaceholder();
  }

  _renderControls() {
    const voiceBtn = this.el?.querySelector("#stgVoiceBtn");
    if (voiceBtn) {
      voiceBtn.textContent = this.voiceOn ? "🔊" : "💬";
      voiceBtn.setAttribute("aria-pressed", String(Boolean(this.voiceOn)));
      voiceBtn.title = this.voiceOn ? "Voice ON (tap for Text only)" : "Text only (tap for Voice ON)";
    }
    const logBtn = this.el?.querySelector("#stgLogBtn");
    if (logBtn) {
      logBtn.setAttribute("aria-pressed", String(Boolean(this.drawerOpen)));
    }
    const drawer = this.el?.querySelector("#stgDrawer");
    if (drawer) drawer.classList.toggle("hidden", !this.drawerOpen);
  }

  _renderMicBtn() {
    const btn = this.el?.querySelector("#stgMicBtn");
    if (!btn) return;
    btn.classList.toggle("is-listening", this.listening);
    btn.textContent = this.listening ? "⏹" : "🎤";
    btn.title = this.listening ? "Stop & send now" : "Speak in English or your language";
  }

  _toggleDrawer(forceState = null) {
    this.drawerOpen = forceState === null ? !this.drawerOpen : Boolean(forceState);
    this._renderControls();
    if (this.drawerOpen) {
      const box = this.el?.querySelector("#stgLogList");
      if (box) box.scrollTop = box.scrollHeight;
    }
  }

  _setRibbonText(text, { guideAnchor = null } = {}) {
    const el = this.el?.querySelector("#stgRibbonText");
    if (el) {
      el.textContent = text;
      el.scrollTop = 0;
    }
    const link = this.el?.querySelector("#stgGuideLink");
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
  }

  _appendMessage(role, text, { clipId = null, audioSrc = null, playNow = false, kind = "step_clip", guideAnchor = null } = {}) {
    this.messages.push({ role, text, clipId, audioSrc });
    if (this.messages.length > 24) this.messages.shift();

    if (role === "guide") {
      this._setRibbonText(text, { guideAnchor });
    }
    this._renderTranscript();

    if (playNow && role === "guide" && this.voiceOn) {
      if (audioSrc) this._playAudioSrc(audioSrc, kind);
      else if (clipId) this._playClip(clipId, kind, text);
    }
  }

  _renderTranscript() {
    const box = this.el?.querySelector("#stgLogList");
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
    const filtered = chipKeys.filter((k) => {
      if (!STUDENT_FAQ[k]) return false;
      if (k === "faq_classroom_submit" && !this.lastContext.isClassroomAssignment) return false;
      return true;
    });
    this.currentChips = filtered;
    const tray = this.el?.querySelector("#stgChips");
    if (!tray) return;
    if (!filtered.length) {
      tray.innerHTML = "";
      return;
    }
    const lang = this._langMode();
    const faqPack = STUDENT_FAQ_PACKS[lang] || null;
    tray.innerHTML = filtered
      .map((k) => {
        const label = faqPack?.[k]?.q || STUDENT_FAQ[k].q;
        return `<button type="button" class="stg-chip" data-faq="${esc(k)}">${esc(label)}</button>`;
      })
      .join("");
    tray.querySelectorAll("[data-faq]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.faq;
        if (key === "faq_classroom_submit" && !this.lastContext.isClassroomAssignment) return;
        const faq = STUDENT_FAQ[key];
        if (!faq) return;
        const curLang = this._langMode();
        const curPack = STUDENT_FAQ_PACKS[curLang] || null;
        const qText = curPack?.[key]?.q || faq.q;
        const aText = curPack?.[key]?.a
          ? adaptPoliteText(curPack[key].a, curLang, this.hostGender === "male")
          : faq.a;
        this._stopAudio({ clearQueue: true });
        this._appendMessage("user", qText);
        this._appendMessage("guide", aText, { clipId: faq.clipId, playNow: true, kind: "faq" });
        if (faq.target && this._canPointTo(faq.target)) {
          this._pointToTarget(faq.target);
        } else if (faq.fallbackTarget && this._canPointTo(faq.fallbackTarget)) {
          this._pointToTarget(faq.fallbackTarget);
        } else {
          this._hidePointer();
        }
      };
    });
  }

  async _deliverStepGuidance(guidance) {
    if (!guidance) return;
    const lang = this._langMode();
    if (lang !== "en" && !STUDENT_TAB_PACKS[lang]) {
      await ensureGuideLocalePack(lang);
    }
    const tabPack = STUDENT_TAB_PACKS[lang] || null;
    const localizedText =
      tabPack && tabPack[guidance.clipId]
        ? adaptPoliteText(tabPack[guidance.clipId], lang, this.hostGender === "male")
        : guidance.text;
    this.lastGuidanceKey = guidance.key;
    this._appendMessage("guide", localizedText, {
      clipId: guidance.clipId,
      playNow: true,
      kind: "step_clip"
    });
    if (guidance.target) {
      requestAnimationFrame(() => {
        setTimeout(() => {
          if (this.isOpen && this.lastGuidanceKey === guidance.key) {
            this._pointToTarget(guidance.target);
          }
        }, 160);
      });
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

  _isTargetAllowed(targetKey) {
    if (!targetKey || !POINTER_TARGETS[targetKey]) return false;
    // STRICT NON-CLASSROOM RULE: never point at #studentAuthBtn or #submitGradeBtn unless Classroom assignment
    if ((targetKey === "stu_auth" || targetKey === "stu_submit") && !this.lastContext.isClassroomAssignment) {
      return false;
    }
    return true;
  }

  _findVisibleTarget(targetKey) {
    if (!this._isTargetAllowed(targetKey)) return null;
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

  _canPointTo(targetKey) {
    return Boolean(this._findVisibleTarget(targetKey));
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
    if (dir === "right") left = rect.left - size - gap;
    else if (dir === "left") left = rect.right + gap;
    else if (dir === "down") top = rect.top - size - gap;
    else top = rect.bottom + gap;

    left = Math.min(vw - size - 4, Math.max(4, left));
    top = Math.min(vh - size - 4, Math.max(4, top));

    if (this.arrowEl.dataset.dir !== dir) {
      this.arrowEl.dataset.dir = dir;
      const inner = this.arrowEl.querySelector(".stg-arrow-inner");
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

    this.arrowDismissTimer = setTimeout(() => {
      this._hidePointer();
    }, 12000);
  }

  _recentTutorHistory() {
    // Up to last 4 turns (8 messages max before current user prompt)
    return this.messages.slice(-5, -1).map((m) => ({ role: m.role, text: m.text }));
  }

  _handleTutorSuccess(data, placeholderMsg = null) {
    if (placeholderMsg) {
      placeholderMsg.text = data.userTranscript || "🎤 Spoken question";
    }
    if (data.replyLocale) this._writeLocalePref(data.replyLocale);
    if (typeof data.turnsRemaining === "number") {
      this._writeTurnsRemaining(this.lastContext.lessonId, data.turnsRemaining);
    }

    const answer = String(data.answer || "Great question! Let's look at the activity together.");
    const audioSrc = data.audioBase64 ? `data:audio/mpeg;base64,${data.audioBase64}` : null;

    this._appendMessage("guide", answer, {
      audioSrc,
      playNow: Boolean(audioSrc),
      kind: "custom_ai",
      guideAnchor: data.guideAnchor || null
    });

    if (data.highlightTarget) this._pointToTarget(data.highlightTarget);
    else this._hidePointer();

    if (!audioSrc) this._setVisualState("idle");
    this._renderTier2Controls();
  }

  _handleTutorError(err) {
    const code = String(err?.code || "");
    const msg = String(err?.message || "");
    if (code.includes("resource-exhausted") || /8\/8|all 8|maximum.*turns|turn limit/i.test(msg)) {
      this._writeTurnsRemaining(this.lastContext.lessonId, 0);
      this._appendMessage(
        "guide",
        msg || "You've used all 8 AI Tutor questions for this lesson! Tap any highlighted word or explore the activity tips anytime."
      );
    } else if (code.includes("unauthenticated")) {
      this._appendMessage("guide", "Please sign in with Google to ask the AI Tutor a question.");
    } else if (code.includes("failed-precondition")) {
      this._appendMessage("guide", msg || "The AI Tutor is currently paused for this lesson, but all activity guides still work!");
    } else {
      this._appendMessage("guide", "I couldn't connect to the AI Tutor just now. Please try again in a moment!");
    }
    this._setVisualState("idle");
    this._renderTier2Controls();
  }

  async _handleUserAudioQuestion(audioBase64, audioMimeType, audioSeconds) {
    if (!this.lastContext.advancedAiEnabled || !this.lastContext.isSignedIn || !this.lastContext.lessonId) return;
    this._stopAudio({ clearQueue: true });
    const placeholderMsg = { role: "user", text: "🎤 (Voice question…)", clipId: null, audioSrc: null };
    this.messages.push(placeholderMsg);
    if (this.messages.length > 24) this.messages.shift();
    this._renderTranscript();

    this.busy = true;
    this._setVisualState("thinking");
    this._setRibbonText("Listening & thinking…");
    this._renderTier2Controls();

    try {
      const res = await askStudentGuideFn({
        lessonId: this.lastContext.lessonId,
        audioBase64,
        audioMimeType,
        audioSeconds,
        currentTab: this.lastContext.tabId,
        cefrLevel: this.lastContext.cefrLevel || "B1",
        isClassroomAssignment: Boolean(this.lastContext.isClassroomAssignment),
        history: this._recentTutorHistory(),
        wantVoice: Boolean(this.voiceOn),
        hostGender: this.hostGender
      });
      this.busy = false;
      this._handleTutorSuccess(res.data || {}, placeholderMsg);
    } catch (err) {
      this.busy = false;
      this._handleTutorError(err);
    }
  }

  async _handleUserQuestion(question) {
    if (!this.lastContext.advancedAiEnabled || !this.lastContext.isSignedIn || !this.lastContext.lessonId) return;
    this._stopAudio({ clearQueue: true });
    this._appendMessage("user", question);

    this.busy = true;
    this._setVisualState("thinking");
    this._setRibbonText("Thinking…");
    this._renderTranscript();
    this._renderTier2Controls();

    try {
      const res = await askStudentGuideFn({
        lessonId: this.lastContext.lessonId,
        question,
        currentTab: this.lastContext.tabId,
        cefrLevel: this.lastContext.cefrLevel || "B1",
        isClassroomAssignment: Boolean(this.lastContext.isClassroomAssignment),
        history: this._recentTutorHistory(),
        wantVoice: Boolean(this.voiceOn),
        hostGender: this.hostGender
      });
      this.busy = false;
      this._handleTutorSuccess(res.data || {});
    } catch (err) {
      this.busy = false;
      this._handleTutorError(err);
    }
  }

  _readSavedPos() {
    try {
      const raw = sessionStorage.getItem(STU_POS_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (typeof p?.left === "number" && typeof p?.top === "number") return p;
    } catch (_) {}
    return null;
  }

  _savePos(left, top) {
    try {
      sessionStorage.setItem(STU_POS_KEY, JSON.stringify({ left: Math.round(left), top: Math.round(top) }));
    } catch (_) {}
  }

  _applyClampedPos(left, top, { persist = false } = {}) {
    if (!this.el) return;
    const rect = this.el.getBoundingClientRect();
    const w = rect.width || 252;
    const h = Math.min(rect.height || 240, Math.max(180, window.innerHeight - 16));
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - w - margin);
    const maxTop = Math.max(margin, window.innerHeight - h - margin);
    const clampedLeft = Math.min(maxLeft, Math.max(margin, left));
    const clampedTop = Math.min(maxTop, Math.max(margin, top));
    this.el.style.left = `${Math.round(clampedLeft)}px`;
    this.el.style.top = `${Math.round(clampedTop)}px`;
    if (persist) this._savePos(clampedLeft, clampedTop);
  }

  _findUnobstructedPos(w, h) {
    const margin = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const maxL = Math.max(margin, vw - w - margin);
    const maxT = Math.max(margin, vh - h - margin);

    // Collect currently visible focal / input rects that the Avatar should never cover
    const obstacles = [];
    const wordPop = document.getElementById("wordPopover");
    const modalOpen = Boolean(wordPop && !wordPop.classList.contains("hidden"));
    const selectors = modalOpen
      ? ["#wordPopoverCard"]
      : [
          "header.session-top-header",
          "#stageBar",
          "#subtabBar",
          ".session-footer-bar",
          "#ytClipPlayer",
          "#liveTranscriptWrap",
          "#inlineClipCheckWrap",
          "#tabStage input",
          "#tabStage textarea",
          "#tabStage .glass-card"
        ];
    for (const sel of selectors) {
      document.querySelectorAll(sel).forEach((node) => {
        const r = node.getBoundingClientRect();
        if (r.width > 12 && r.height > 12 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw) {
          obstacles.push(r);
        }
      });
    }

    const candidates = [
      { left: maxL, top: maxT },                                // Bottom-Right (default open gutter)
      { left: maxL, top: Math.min(maxT, 124) },                 // Top-Right below header/stages
      { left: maxL, top: Math.max(margin, Math.round((vh - h) / 2)) }, // Middle-Right
      { left: margin, top: Math.max(margin, vh - h - 72) },     // Bottom-Left above Prev/Next bar
      { left: margin, top: Math.max(margin, Math.round((vh - h) / 2)) }, // Middle-Left
      { left: margin, top: Math.min(maxT, 124) }                // Top-Left below header/stages
    ];

    const overlapArea = (c) => {
      let area = 0;
      for (const o of obstacles) {
        const ox = Math.max(0, Math.min(c.left + w, o.right) - Math.max(c.left, o.left));
        const oy = Math.max(0, Math.min(c.top + h, o.bottom) - Math.max(c.top, o.top));
        area += ox * oy;
      }
      return area;
    };

    let best = candidates[0];
    let bestScore = overlapArea(best);
    for (let i = 1; i < candidates.length; i++) {
      const score = overlapArea(candidates[i]);
      if (score < bestScore) {
        bestScore = score;
        best = candidates[i];
      }
    }
    return best;
  }

  _clampPosition() {
    if (!this.el) return;
    const saved = this._readSavedPos();
    if (saved) {
      this._applyClampedPos(saved.left, saved.top, { persist: false });
    } else {
      const rect = this.el.getBoundingClientRect();
      const w = rect.width || 252;
      const h = Math.min(rect.height || 240, Math.max(180, window.innerHeight - 16));
      const best = this._findUnobstructedPos(w, h);
      this.el.style.right = "auto";
      this.el.style.bottom = "auto";
      this._applyClampedPos(best.left, best.top, { persist: false });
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

  open(ctx, { suppressIntro = false } = {}) {
    if (ctx) {
      this.lastContext = { ...this.lastContext, ...ctx };
      this.turnsRemaining = this._readTurnsRemaining(this.lastContext.lessonId);
    }
    this.isOpen = true;
    this._ensurePlayCtx();
    this.el.classList.remove("hidden");
    this._clampPosition();
    this._notifyState(true);
    this._applyHostUi();
    this._renderTier2Controls();

    if (this.lastContext.isVideoTab) {
      this._pauseMedallionVideoForPoster();
    } else {
      this._preloadHostVideos(this.hostGender);
      this._switchVideoLoop("idle");
    }

    if (!suppressIntro) {
      this.updateContext(this.lastContext, { forcePost: true });
    }
  }

  close() {
    this.isOpen = false;
    this._hidePointer();
    this._stopAudio({ clearQueue: true });
    this._stopMic({ cancel: true });
    this._cleanupRecorder();
    this._pauseMedallionVideoForPoster();
    this._cleanupBlobs();
    this.el.classList.add("hidden");
    this._cleanupPlayCtx();
    this._notifyState(false);
  }

  toggle(ctx) {
    if (this.isOpen) this.close();
    else this.open(ctx);
  }

  updateContext(ctx, { forcePost = false } = {}) {
    const prevVideoTab = this.lastContext.isVideoTab;
    const prevLessonId = this.lastContext.lessonId;
    const prevLang = this._langMode();
    if (ctx) this.lastContext = { ...this.lastContext, ...ctx };
    if (ctx?.lang) {
      this.lastReplyLocale = localeForGuideLang(normalizeGuideLang(ctx.lang));
    }

    if (this.lastContext.lessonId && this.lastContext.lessonId !== prevLessonId) {
      this.turnsRemaining = this._readTurnsRemaining(this.lastContext.lessonId);
    }

    this._renderTier2Controls();
    if (!this.isOpen) return;

    // Enforce Mobile Single Active Video Decoder Guard on tab changes
    if (this.lastContext.isVideoTab) {
      this._pauseMedallionVideoForPoster();
    } else if (prevVideoTab && !this.lastContext.isVideoTab) {
      this._preloadHostVideos(this.hostGender);
      this._switchVideoLoop(this.playingKind !== "none" ? "talking" : "idle");
    }

    const langChanged = this._langMode() !== prevLang;
    const guidance = buildTabGuidance(this.lastContext, this._langMode(), this.hostGender === "male");
    this._renderChips(guidance.chips);

    if (!forcePost && !langChanged && guidance.key === this.lastGuidanceKey) return;

    // Never play an automatic tab intro over an active sequence-jump nudge!
    if (ctx?.suppressAutoSpeak || (Date.now() < (this._nudgeActiveUntil || 0) && !langChanged)) {
      this.lastGuidanceKey = guidance.key;
      return;
    }

    // If the student explicitly switched the 🌐 dropdown, immediately re-speak in the new language
    if (langChanged) {
      this._stopAudio({ clearQueue: true });
      this._deliverStepGuidance(guidance);
      return;
    }

    // Smart Audio Queue: never interrupt active AI Tutor speech mid-sentence
    if (this.playingKind === "custom_ai" && this.isAudioPlaying) {
      this.pendingStepGuidance = guidance;
      return;
    }

    this._deliverStepGuidance(guidance);
  }
}

let singleton = null;
function getInstance() {
  if (!singleton) singleton = new StudentGuideMedallion();
  return singleton;
}

export function openStudentGuide(ctx) {
  getInstance().open(ctx);
}

export function closeStudentGuide() {
  if (singleton) singleton.close();
}

export function toggleStudentGuide(ctx) {
  getInstance().toggle(ctx);
}

export function updateStudentGuideContext(ctx) {
  getInstance().updateContext(ctx);
}

export function triggerStudentGuideNudge(detail, ctx) {
  getInstance().showNudge(detail, ctx);
}
