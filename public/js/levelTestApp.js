// public/js/levelTestApp.js
// True Computer-Adaptive $0.00 AI-cost CEFR A0-C2 Placement Diagnostic

import { soundEngine } from "./soundEngine.js?v=perf10";
import {
  ADAPTIVE_MAX_QUESTIONS,
  shouldBypassEmailGate,
  extractReferrerFromSearch,
  pickNextAdaptiveQuestion,
  scoreAdaptivePlacement
} from "./placementScoring.js?v=cat1";
import {
  storePendingPlacement,
  savePlacementProfileToServer
} from "./profileOnboarding.js";
import { initAiLearningOpsBridge, emitTelemetryEvent } from "./telemetryBridge.js";
import { functions, observeAuthState, signInWithGoogle, signOutCurrentUser } from "../firebase-services.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";
import {
  CEFR_CERTIFICATE_META,
  buildCertificateData,
  buildCertificateHtml,
  downloadCertificatePng,
  printOfficialCertificate
} from "./cefrCertificate.js?v=cert4";

initAiLearningOpsBridge();

const CEFR_ABBR = `<abbr title="Common European Framework of Reference for Languages (A0 Absolute Beginner to C2 Mastery)" class="underline decoration-dotted underline-offset-2 cursor-help">CEFR</abbr>`;
const PDF_ABBR = `<abbr title="Portable Document Format — crisp print-ready A4 landscape document" class="underline decoration-dotted underline-offset-2 cursor-help">PDF</abbr>`;
const PNG_ABBR = `<abbr title="Portable Network Graphics — high-resolution 300 DPI shareable image" class="underline decoration-dotted underline-offset-2 cursor-help">PNG</abbr>`;
const QR_ABBR = `<abbr title="Quick Response scannable verification &amp; placement link code" class="underline decoration-dotted underline-offset-2 cursor-help">QR</abbr>`;

const LEVEL_DESCRIPTIONS = {
  A0: "Pre-Beginner Foundation — Start with everyday concrete words, pictures, and short step-by-step phrases.",
  A1: "Elementary Foundation — Ready for everyday routines, clear dialogue, and core present/past patterns.",
  A2: "Pre-Intermediate — Comfortable with practical situations, comparisons, and short stories.",
  B1: "Intermediate — Able to connect viewpoints, conditional ideas, and everyday news clearly.",
  B2: "Upper-Intermediate — Confident with nuance, abstract essays, and persuasive rhetorical structures.",
  C1: "Advanced — Equipped for academic analysis, formal inversions, and subtle idiomatic precision.",
  C2: "Mastery — Near-native fluency across literary rhetoric, epistemic nuance, and complex synthesis."
};

const state = {
  pack: null,
  askedQuestions: [], // Ordered adaptive sequence presented to the student
  currentIndex: 0,
  answers: {}, // { [questionId]: originalOptionIndex }
  optionOrders: {}, // { [questionId]: number[] } Fisher-Yates shuffled display order (stable on Back)
  email: "",
  marketingConsent: false,
  referrerId: null,
  bypassEmail: false,
  intakeCt: null,
  intakeStarted: false,
  intakeResult: null,
  currentUser: null,
  previewCertBand: null,
  recipientName: "",
  certEmailSent: false,
  certEmailSentTo: ""
};

function esc(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function getShuffledOptionOrder(q) {
  if (state.optionOrders[q.id]) return state.optionOrders[q.id];
  const n = Array.isArray(q.options) ? q.options.length : 0;
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  state.optionOrders[q.id] = order;
  return order;
}

function buildAdaptiveHistory(upToExclusive) {
  const limit = typeof upToExclusive === "number" ? upToExclusive : state.askedQuestions.length;
  const hist = [];
  for (let i = 0; i < limit; i++) {
    const q = state.askedQuestions[i];
    if (!q || state.answers[q.id] === undefined) continue;
    hist.push({
      id: q.id,
      level: q.level,
      skill: q.skill,
      correct: Number(state.answers[q.id]) === Number(q.answerIndex)
    });
  }
  return hist;
}

function ensureQuestionAt(index) {
  if (state.askedQuestions[index]) return state.askedQuestions[index];
  const allQs = state.pack?.questions || [];
  const hist = buildAdaptiveHistory(index);
  const nextQ = pickNextAdaptiveQuestion(allQs, hist);
  if (!nextQ) return null;
  state.askedQuestions[index] = nextQ;
  return nextQ;
}

function startAdaptiveTest() {
  state.askedQuestions = [];
  state.answers = {};
  state.optionOrders = {};
  state.currentIndex = 0;
  renderQuestion();
}

function hydrateParams() {
  const qs = window.location.search || "";
  const params = new URLSearchParams(qs);
  state.intakeCt = (params.get("ct") || "").trim() || null;
  state.bypassEmail = shouldBypassEmailGate(qs) || Boolean(state.intakeCt);
  const previewBand = (params.get("previewCert") || "").trim().toUpperCase();
  state.previewCertBand = CEFR_CERTIFICATE_META[previewBand] ? previewBand : null;
  const previewName = (params.get("name") || "").trim();
  if (previewName) state.recipientName = previewName;
  const ref = extractReferrerFromSearch(qs);
  if (ref) {
    state.referrerId = ref;
    try { localStorage.setItem("aiLearning_referrerId", ref); } catch (_) {}
  } else {
    try {
      const saved = localStorage.getItem("aiLearning_referrerId");
      if (saved) state.referrerId = saved;
    } catch (_) {}
  }
}

function renderIntakeSignInGate() {
  const root = document.getElementById("ltStage");
  const u = state.currentUser && !state.currentUser.isAnonymous ? state.currentUser : null;

  root.innerHTML = `
    <div class="max-w-xl mx-auto">
      <div class="glass-panel rounded-3xl overflow-hidden shadow-2xl text-center">
        <div class="drawer-stone-banner px-6 pt-7 pb-6">
          <img src="/assets/brand/eye-open.webp?v=eye5" alt="AI Learning" class="w-16 h-16 mx-auto rounded-2xl object-cover brand-eye-hero mb-4" />
          <div class="inline-flex items-center gap-2 rounded-full border border-teal-300/40 bg-slate-950/60 px-3.5 py-1 text-xs font-semibold text-teal-200">
            <span>Adaptive Class ${CEFR_ABBR} Check</span>
            <span>·</span>
            <span>A0 – C2</span>
            <span>·</span>
            <span>~2 Minutes</span>
          </div>
          <h1 class="mt-3 text-2xl sm:text-3xl font-light text-white tracking-tight">Ready for Your English Level Check?</h1>
        </div>

        <div class="p-6 sm:p-8 space-y-5">
          <p class="text-sm text-slate-200 leading-relaxed">
            Questions adjust smoothly to your answers — stepping gently down if anything feels tricky and moving up when you're confident — so your teacher can tailor every lesson to your exact ${CEFR_ABBR} level.
          </p>

          ${u ? `
            <div class="rounded-2xl border border-emerald-400/35 bg-emerald-950/55 px-4 py-3 text-xs text-emerald-100 flex items-center justify-between gap-3 flex-wrap">
              <span class="truncate">Signed in as <strong>${esc(u.email || u.displayName || "Student")}</strong></span>
              <button type="button" id="ltSwitchAcctBtn" class="text-sky-300 hover:text-white underline font-semibold shrink-0">Switch account</button>
            </div>
            <button type="button" id="ltStartIntakeBtn"
              class="luminous-btn w-full rounded-full px-6 py-3.5 text-sm font-semibold tracking-wide">
              Start Adaptive Level Check →
            </button>
          ` : `
            <button type="button" id="ltGoogleSignInBtn"
              class="luminous-btn w-full rounded-full px-6 py-3.5 text-sm font-semibold tracking-wide">
              Sign in with Google to Start →
            </button>
          `}
          <div id="ltIntakeAuthErr" class="hidden text-xs text-rose-300"></div>
        </div>
      </div>
    </div>
  `;

  window.initBrandEyeBlink?.();

  document.getElementById("ltGoogleSignInBtn")?.addEventListener("click", async () => {
    const errEl = document.getElementById("ltIntakeAuthErr");
    const btn = document.getElementById("ltGoogleSignInBtn");
    if (errEl) errEl.classList.add("hidden");
    if (btn) btn.disabled = true;
    try {
      const user = await signInWithGoogle();
      state.currentUser = user;
      state.email = user?.email || "";
      state.intakeStarted = true;
      soundEngine.playTap();
      startAdaptiveTest();
    } catch (err) {
      if (btn) btn.disabled = false;
      if (errEl) {
        errEl.textContent = err?.message || "Google sign-in was cancelled. Please try again.";
        errEl.classList.remove("hidden");
      }
    }
  });

  document.getElementById("ltStartIntakeBtn")?.addEventListener("click", () => {
    state.email = state.currentUser?.email || "";
    state.intakeStarted = true;
    soundEngine.playTap();
    startAdaptiveTest();
  });

  document.getElementById("ltSwitchAcctBtn")?.addEventListener("click", async () => {
    try { await signOutCurrentUser(); } catch (_) {}
    state.currentUser = null;
    renderIntakeSignInGate();
  });
}

function renderWelcomeStartCard() {
  const root = document.getElementById("ltStage");
  const refBanner = state.referrerId
    ? `<div class="mb-5 rounded-2xl border border-emerald-400/35 bg-emerald-950/75 px-4 py-3 text-sm text-emerald-100">
         Invited by an <strong>AI Learning</strong> partner — finish your free level check to claim your official ${CEFR_ABBR} certificate &amp; unlock your <strong>+$3 Welcome Bonus</strong> on your first $10 top-up!
       </div>`
    : "";

  root.innerHTML = `
    <div class="max-w-xl mx-auto">
      ${refBanner}
      <div class="glass-panel rounded-3xl overflow-hidden shadow-2xl text-center">
        <div class="drawer-stone-banner px-6 pt-7 pb-6">
          <img src="/assets/brand/eye-open.webp?v=eye5" alt="AI Learning" class="w-16 h-16 mx-auto rounded-2xl object-cover brand-eye-hero mb-4" />
          <div class="inline-flex items-center gap-2 rounded-full border border-sky-300/40 bg-slate-950/60 px-3.5 py-1 text-xs font-semibold text-sky-200 mb-3">
            <span>Adaptive A0 – C2 Diagnostic</span>
            <span>·</span>
            <span>~2 Minutes</span>
            <span>·</span>
            <span>100% Free</span>
          </div>
          <h1 class="text-2xl sm:text-3xl font-light text-white tracking-tight">What's My English Level?</h1>
          <p class="mt-2 text-sm text-slate-200/90 leading-relaxed max-w-md mx-auto">
            Smart questions adapt to every answer so you discover your exact ${CEFR_ABBR} profile across Vocabulary, Grammar, and Reading — and preview your official 24K gold-leaf certificate at the end.
          </p>
        </div>

        <div class="p-6 sm:p-8 space-y-4">
          <button type="button" id="ltStartFreeCheckBtn"
            class="luminous-btn w-full rounded-full px-6 py-3.5 text-sm font-semibold tracking-wide cursor-pointer">
            Begin Free Adaptive Level Check →
          </button>
          <p class="text-xs text-slate-400">
            No sign-up needed to start — enter your email at the end only if you'd like your official certificate sent to your inbox.
          </p>
        </div>
      </div>
    </div>
  `;

  window.initBrandEyeBlink?.();

  document.getElementById("ltStartFreeCheckBtn")?.addEventListener("click", () => {
    soundEngine.playTap();
    startAdaptiveTest();
  });
}

function renderQuestion() {
  const q = ensureQuestionAt(state.currentIndex);
  if (!q) {
    renderResult();
    return;
  }

  const pct = Math.min(94, Math.max(8, Math.round(((state.currentIndex + 1) / ADAPTIVE_MAX_QUESTIONS) * 100)));
  const selectedOrigIdx = state.answers[q.id];
  const displayOrder = getShuffledOptionOrder(q);
  const skillLabel = q.skill === "readingListening" ? "Reading" : q.skill === "grammar" ? "Grammar" : "Vocabulary";
  const root = document.getElementById("ltStage");

  root.innerHTML = `
    <div class="max-w-2xl mx-auto glass-panel rounded-3xl overflow-hidden shadow-2xl">
      <div class="drawer-stone-banner px-6 py-4 flex flex-wrap items-center justify-between gap-2">
        <div class="inline-flex items-center gap-2">
          <span class="rounded-full border border-teal-300/45 bg-slate-950/65 px-3 py-1 text-xs font-semibold text-teal-200">
            Question ${state.currentIndex + 1} · ${esc(skillLabel)}
          </span>
        </div>
        <span class="text-[11px] font-medium text-amber-200/90 tracking-wide">✦ Adapting to your level</span>
      </div>

      <div class="w-full h-1.5 bg-slate-900/90 overflow-hidden">
        <div class="h-full bg-gradient-to-r from-sky-400 via-teal-400 to-amber-300 transition-all duration-300" style="width:${pct}%"></div>
      </div>

      <div class="p-6 sm:p-8">
        ${q.passage ? `
          <div dir="ltr" class="mb-5 rounded-2xl border border-sky-300/20 bg-slate-950/80 p-4 text-sm sm:text-base text-slate-100 leading-relaxed flex items-start justify-between gap-3">
            <span>${esc(q.passage)}</span>
            <button type="button" id="ltSpeakPassageBtn" aria-label="Listen to passage"
              class="frosted-pill shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold text-sky-200">
              🔊 Listen
            </button>
          </div>
        ` : ""}

        <div dir="ltr" class="flex items-start justify-between gap-3 mb-5">
          <h2 class="text-lg sm:text-xl font-medium text-white leading-snug">${esc(q.prompt)}</h2>
          <button type="button" id="ltSpeakPromptBtn" aria-label="Listen to question"
            class="frosted-pill shrink-0 rounded-full px-3 py-1.5 text-xs text-slate-200">
            🔊
          </button>
        </div>

        <div dir="ltr" class="grid grid-cols-1 gap-3" id="ltOptionsGrid">
          ${displayOrder.map((origIdx, dispIdx) => {
            const opt = q.options[origIdx];
            const isPicked = selectedOrigIdx !== undefined && Number(selectedOrigIdx) === origIdx;
            return `
              <button type="button" data-orig-idx="${origIdx}"
                class="lt-opt-btn text-left rounded-2xl border px-4 py-3.5 text-sm sm:text-base transition-colors ${
                  isPicked
                    ? "border-teal-300 bg-teal-500/25 text-white font-semibold shadow-[0_0_18px_rgba(45,212,191,0.22)]"
                    : "border-slate-300/20 bg-slate-950/75 text-slate-200 hover:border-sky-400/55 hover:bg-slate-800/80"
                }">
                <span class="inline-block w-6 text-sky-300/85 font-semibold">${String.fromCharCode(65 + dispIdx)}.</span> ${esc(opt)}
              </button>
            `;
          }).join("")}
        </div>

        <div class="mt-6 flex items-center justify-between gap-3">
          <button type="button" id="ltPrevBtn" ${state.currentIndex === 0 ? "disabled" : ""}
            class="frosted-pill rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-35">
            ← Back
          </button>
          <button type="button" id="ltNextBtn" ${selectedOrigIdx === undefined ? "disabled" : ""}
            class="luminous-btn rounded-full px-6 py-2.5 text-xs font-semibold disabled:opacity-40">
            Continue →
          </button>
        </div>
      </div>
    </div>
  `;

  document.getElementById("ltSpeakPromptBtn")?.addEventListener("click", () => {
    soundEngine.speak(q.prompt);
  });
  document.getElementById("ltSpeakPassageBtn")?.addEventListener("click", () => {
    if (q.passage) soundEngine.speak(q.passage);
  });

  document.querySelectorAll(".lt-opt-btn").forEach((btn) => {
    btn.onclick = () => {
      const chosenOrigIdx = Number(btn.getAttribute("data-orig-idx"));
      const prevAnswer = state.answers[q.id];
      state.answers[q.id] = chosenOrigIdx;

      // If student went Back and changed an answer, discard any later branched questions so the adaptive path recalculates cleanly
      if (prevAnswer !== undefined && prevAnswer !== chosenOrigIdx && state.askedQuestions.length > state.currentIndex + 1) {
        const trimmed = state.askedQuestions.slice(state.currentIndex + 1);
        for (const oldQ of trimmed) delete state.answers[oldQ.id];
        state.askedQuestions = state.askedQuestions.slice(0, state.currentIndex + 1);
      }

      soundEngine.playTap();
      renderQuestion();
    };
  });

  document.getElementById("ltPrevBtn")?.addEventListener("click", () => {
    if (state.currentIndex > 0) {
      state.currentIndex -= 1;
      renderQuestion();
    }
  });
  document.getElementById("ltNextBtn")?.addEventListener("click", () => {
    if (state.answers[q.id] === undefined) return;
    state.currentIndex += 1;
    renderQuestion();
  });
}

async function renderResult(overrideProfile = null) {
  const answeredQs = state.askedQuestions.filter((q) => q && state.answers[q.id] !== undefined);
  const profile = overrideProfile || scoreAdaptivePlacement(answeredQs, state.answers);
  const pctScore = profile.accuracyPct;
  if (!overrideProfile) soundEngine.playRainbowBoom();

  const starterSlug = `starter_${profile.overall.toLowerCase()}`;
  const cleanProfile = {
    overall: profile.overall,
    vocab: profile.vocab,
    grammar: profile.grammar,
    readingListening: profile.readingListening
  };
  storePendingPlacement({
    cefrProfile: cleanProfile,
    referredBy: state.referrerId,
    marketingConsent: state.marketingConsent,
    email: state.email || null
  });

  emitTelemetryEvent("placement_completed", {
    ...cleanProfile,
    questionsAnswered: answeredQs.length,
    adaptiveMode: true,
    referredBy: state.referrerId || null,
    isClassIntake: Boolean(state.intakeCt)
  }, {
    actor: { email: state.email || undefined, uid: state.currentUser?.uid || undefined },
    consent: { emailMarketing: Boolean(state.marketingConsent) }
  }).catch(() => {});

  let intakeSyncStatus = null;
  let intakeSyncError = null;
  if (state.intakeCt && state.currentUser && !state.currentUser.isAnonymous) {
    try {
      const submitFn = httpsCallable(functions, "submitIntakePlacementResult", { timeout: 60000 });
      const res = await submitFn({
        ct: state.intakeCt,
        cefrProfile: cleanProfile,
        pctScore
      });
      intakeSyncStatus = res.data || { success: true, cefrGroup: profile.overall };
    } catch (err) {
      intakeSyncError = err?.message || "Could not record placement with your class.";
    }
  } else if (state.currentUser) {
    try {
      await savePlacementProfileToServer({
        cefrProfile: cleanProfile,
        referredBy: state.referrerId,
        marketingConsent: state.marketingConsent
      });
    } catch (_) {}
  }

  const root = document.getElementById("ltStage");
  const bottomCardHtml = state.intakeCt
    ? `
      <div class="glass-panel rounded-3xl border ${intakeSyncError ? "border-rose-400/45" : "border-emerald-400/45"} p-6 shadow-2xl text-center space-y-3">
        ${intakeSyncError ? `
          <div class="text-xs font-bold uppercase tracking-wider text-rose-300">Sync Attention Needed</div>
          <p class="text-sm text-rose-100">${esc(intakeSyncError)}</p>
          <button type="button" id="ltRetryIntakeSyncBtn" class="rounded-full bg-amber-400 px-5 py-2 text-xs font-bold text-slate-950 hover:opacity-95">Retry Recording Result</button>
        ` : `
          <div class="text-xs font-bold uppercase tracking-wider text-emerald-300">✓ Placed in Your Class ${CEFR_ABBR} Group</div>
          <h3 class="text-lg font-semibold text-white">
            Recorded for ${esc(intakeSyncStatus?.courseTitle || "your class")} — <strong>${CEFR_ABBR} ${esc(profile.overall)} Group</strong>
          </h3>
          <p class="text-xs text-slate-200 max-w-lg mx-auto">
            ${intakeSyncStatus?.classroomSynced ? "Your completion has been synced to Google Classroom. " : ""}
            ${intakeSyncStatus?.latecomerAssignmentsAdded ? `${intakeSyncStatus.latecomerAssignmentsAdded} tailored ${esc(profile.overall)} assignment${intakeSyncStatus.latecomerAssignmentsAdded === 1 ? "" : "s"} ${intakeSyncStatus.latecomerAssignmentsAdded === 1 ? "has" : "have"} already been unlocked in your Classroom feed.` : "Watch your Google Classroom feed for lessons tailored to your exact level."}
          </p>
          <p class="pt-2 border-t border-white/10 text-[11px] text-sky-200/90">
            Want to build your own custom AI English lessons? Tap <strong>Wallet + Top Up</strong> in the top bar anytime (starting from $1).
          </p>
        `}
      </div>
    `
    : `
      <div class="glass-panel rounded-3xl border border-emerald-400/35 p-6 shadow-2xl">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div class="text-xs font-bold uppercase tracking-wider text-emerald-300">${state.referrerId ? "One-Off Referral Bonus on First $10+ Top-Up" : "Free Library Unlocked · One-Off +$3 Welcome Credit"}</div>
            <h3 class="text-lg font-semibold text-white mt-0.5">
              ${state.referrerId ? "Get +$3 Free Credit With Your First $10 Top-Up" : "Play Free Lessons Now — Or Start Cloning from Just $1"}
            </h3>
            <p class="text-xs text-slate-300 mt-1">
              Play your calibrated <strong>${CEFR_ABBR} ${esc(profile.overall)}</strong> lesson completely free (no subscription ever), explore our open Free Library, or tap <strong>Wallet + Top Up</strong> to try the <strong>$1 Clone Pass</strong> or claim your one-off <strong>+$3 Welcome Credit</strong> on your first $10 top-up!
            </p>
          </div>
          <div class="flex flex-wrap gap-2 shrink-0">
            <a href="/session/${esc(starterSlug)}"
              class="luminous-btn rounded-full px-5 py-2.5 text-xs font-semibold">
              Play My ${esc(profile.overall)} Lesson →
            </a>
            <a href="/starter-library"
              class="frosted-pill rounded-full px-4 py-2.5 text-xs font-semibold text-sky-200">
              Browse Free Library →
            </a>
          </div>
        </div>
        ${!state.currentUser ? `
          <div class="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <span class="text-xs text-slate-300">Create your free account to save your ${esc(profile.overall)} profile &amp; manage your wallet:</span>
            <a href="/AdminSystem.html${state.referrerId ? `?ref=${encodeURIComponent(state.referrerId)}` : ""}"
              class="rounded-full border border-amber-300/45 bg-amber-400/15 px-4 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/25">
              Save Profile &amp; Sign Up Free →
            </a>
          </div>
        ` : ""}
      </div>
    `;

  const defaultRecipient =
    state.recipientName ||
    state.currentUser?.displayName ||
    (state.email ? state.email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()) : "");

  const certData = buildCertificateData({
    recipientName: defaultRecipient,
    profile: cleanProfile,
    questionsAnswered: answeredQs.length || 12,
    accuracyPct: pctScore,
    referrerId: state.referrerId,
    isPreview: Boolean(state.previewCertBand)
  });

  root.innerHTML = `
    <div class="max-w-4xl mx-auto space-y-6">
      <div class="lt-no-print glass-panel rounded-3xl overflow-hidden shadow-2xl text-center">
        <div class="drawer-stone-banner px-6 pt-7 pb-6">
          <img src="/assets/brand/eye-open.webp?v=eye5" alt="AI Learning" class="w-14 h-14 mx-auto rounded-2xl object-cover brand-eye-hero mb-3" />
          <div class="text-xs font-bold uppercase tracking-[0.2em] text-amber-200 mb-2">Your Calibrated Profile · ${answeredQs.length || 12} Adaptive Steps</div>
          <div class="inline-flex items-center justify-center rounded-full bg-gradient-to-r from-sky-400 via-teal-400 to-amber-300 px-8 py-3 text-4xl font-extrabold text-slate-950 shadow-xl">
            CEFR ${esc(profile.overall)}
          </div>
          <p class="mt-4 text-sm sm:text-base text-slate-100 max-w-lg mx-auto">${esc(LEVEL_DESCRIPTIONS[profile.overall] || "")}</p>
        </div>

        <div class="p-6 sm:p-7">
          <div class="grid grid-cols-3 gap-3 text-center">
            <div class="rounded-2xl border border-sky-400/30 bg-slate-950/75 p-3.5">
              <div class="text-[11px] text-sky-300 uppercase font-semibold">Vocabulary</div>
              <div class="mt-1 text-xl font-bold text-white">${esc(profile.vocab)}</div>
            </div>
            <div class="rounded-2xl border border-teal-400/30 bg-slate-950/75 p-3.5">
              <div class="text-[11px] text-teal-300 uppercase font-semibold">Grammar</div>
              <div class="mt-1 text-xl font-bold text-white">${esc(profile.grammar)}</div>
            </div>
            <div class="rounded-2xl border border-orange-400/30 bg-slate-950/75 p-3.5">
              <div class="text-[11px] text-orange-300 uppercase font-semibold">Reading</div>
              <div class="mt-1 text-xl font-bold text-white">${esc(profile.readingListening)}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- Official Printable CEFR Certificate Studio ($0.00 AI cost, embossed AI Learning verification seal + QR) -->
      <section class="glass-panel rounded-3xl border border-amber-300/35 p-5 sm:p-7 shadow-2xl space-y-5">
        <div class="lt-no-print flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div class="inline-flex items-center gap-2 rounded-full border border-amber-300/45 bg-amber-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-200">
              <span>✦ Official ${CEFR_ABBR} Certificate · Free</span>
            </div>
            <h2 class="mt-2 text-lg sm:text-xl font-semibold text-white">Your Official AI Learning Education Certificate</h2>
            <p class="mt-1 text-xs text-slate-300">
              Preview your embossed certificate below. Would you like to receive your official copy by email, unlock A4 ${PDF_ABBR} &amp; ${PNG_ABBR} download, and learn more about our Free Library, $1–$3 top-ups, +$3 first-time bonus &amp; Master Content Creator profit-sharing? Enter your name &amp; email below — or sign up free anytime.
            </p>
          </div>
          <div id="ltCertUnlockedActions" class="${state.certEmailSent ? "flex" : "hidden"} flex-wrap items-center gap-2.5 shrink-0">
            <button type="button" id="ltPrintCertBtn"
              class="luminous-btn rounded-full px-5 py-2.5 text-xs font-semibold cursor-pointer">
              🖨️ Print / Save Official ${PDF_ABBR}
            </button>
            <button type="button" id="ltDownloadCertPngBtn"
              class="frosted-pill rounded-full px-4 py-2.5 text-xs font-semibold text-amber-200 cursor-pointer">
              ⬇️ Download ${PNG_ABBR}
            </button>
          </div>
        </div>

        <form id="ltCertEmailUnlockForm" class="lt-no-print rounded-2xl border border-amber-300/25 bg-slate-950/70 p-4 space-y-3.5">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label for="ltCertNameInput" class="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1">Full Name on Certificate</label>
              <input id="ltCertNameInput" type="text" required maxlength="64" value="${esc(defaultRecipient)}" placeholder="Enter your full name for the certificate…"
                class="w-full rounded-xl border border-slate-300/25 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-300 focus:outline-none" />
            </div>
            <div>
              <label for="ltCertEmailInput" class="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1">Email Address (to receive your certificate &amp; unlock download)</label>
              <input id="ltCertEmailInput" type="email" required autocomplete="email" maxlength="160" value="${esc(state.email || state.currentUser?.email || "")}" placeholder="you@example.com"
                class="w-full rounded-xl border border-slate-300/25 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-teal-300 focus:outline-none" />
            </div>
          </div>

          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label class="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
              <input id="ltCertMarketingChk" type="checkbox" ${state.marketingConsent ? "checked" : ""} class="mt-0.5 h-4 w-4 rounded border-white/25 bg-slate-950 text-teal-400" />
              <span>Send me free ${CEFR_ABBR} study tips, Free Library highlights &amp; welcome bonus offers (optional; unsubscribe anytime).</span>
            </label>
            <div class="flex items-center gap-3 shrink-0">
              <span class="text-[11px] text-slate-400">ID: <code id="ltCertIdReadout" class="text-amber-200 font-semibold">${esc(certData.certId)}</code></span>
              <button type="submit" id="ltSendCertEmailBtn"
                class="luminous-btn rounded-full px-5 py-2.5 text-xs font-semibold tracking-wide cursor-pointer whitespace-nowrap">
                ${state.certEmailSent ? "✉️ Resend Certificate Email" : "✉️ Email Certificate &amp; Unlock Download →"}
              </button>
            </div>
          </div>

          <div id="ltCertEmailStatus" class="${state.certEmailSent ? "" : "hidden"} rounded-xl border border-emerald-400/35 bg-emerald-950/60 px-3.5 py-2 text-xs text-emerald-100">
            ${state.certEmailSent ? `✓ Official certificate emailed to <strong>${esc(state.certEmailSentTo)}</strong> — Print ${PDF_ABBR} &amp; Download ${PNG_ABBR} are now unlocked!` : ""}
          </div>
          <div id="ltCertEmailError" class="hidden rounded-xl border border-rose-400/40 bg-rose-950/60 px-3.5 py-2 text-xs text-rose-200"></div>
        </form>

        <div id="ltCertPreviewFrame" class="overflow-x-auto pb-1">
          ${buildCertificateHtml(certData)}
        </div>
      </section>

      <div class="lt-no-print">
        ${bottomCardHtml}
      </div>
    </div>
  `;

  let activeCertData = certData;
  const certNameInput = document.getElementById("ltCertNameInput");
  const certEmailInput = document.getElementById("ltCertEmailInput");
  const certMarketingChk = document.getElementById("ltCertMarketingChk");
  const certPreviewFrame = document.getElementById("ltCertPreviewFrame");
  const certIdReadout = document.getElementById("ltCertIdReadout");
  const certEmailForm = document.getElementById("ltCertEmailUnlockForm");
  const sendCertBtn = document.getElementById("ltSendCertEmailBtn");
  const unlockedActions = document.getElementById("ltCertUnlockedActions");
  const emailStatusEl = document.getElementById("ltCertEmailStatus");
  const emailErrEl = document.getElementById("ltCertEmailError");

  certNameInput?.addEventListener("input", () => {
    state.recipientName = certNameInput.value;
    activeCertData = buildCertificateData({
      recipientName: state.recipientName,
      profile: cleanProfile,
      questionsAnswered: answeredQs.length || 12,
      accuracyPct: pctScore,
      referrerId: state.referrerId,
      isPreview: Boolean(state.previewCertBand)
    });
    if (certIdReadout) certIdReadout.textContent = activeCertData.certId;
    if (certPreviewFrame) certPreviewFrame.innerHTML = buildCertificateHtml(activeCertData);
  });

  certEmailForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (emailErrEl) emailErrEl.classList.add("hidden");
    const nameVal = (certNameInput?.value || "").trim();
    const emailVal = (certEmailInput?.value || "").trim().toLowerCase();
    const consentVal = Boolean(certMarketingChk?.checked);

    if (!nameVal) {
      if (emailErrEl) {
        emailErrEl.textContent = "Please enter the full name you would like printed on your certificate.";
        emailErrEl.classList.remove("hidden");
      }
      certNameInput?.focus();
      return;
    }
    if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailVal)) {
      if (emailErrEl) {
        emailErrEl.textContent = "Please enter a valid email address so we can send your official certificate.";
        emailErrEl.classList.remove("hidden");
      }
      certEmailInput?.focus();
      return;
    }

    state.recipientName = nameVal;
    state.email = emailVal;
    state.marketingConsent = consentVal;
    storePendingPlacement({
      cefrProfile: cleanProfile,
      referredBy: state.referrerId,
      marketingConsent: consentVal,
      email: emailVal
    });

    if (sendCertBtn) {
      sendCertBtn.disabled = true;
      sendCertBtn.textContent = "Sending Certificate…";
    }

    try {
      const sendCertFn = httpsCallable(functions, "sendCefrCertificateEmail", { timeout: 30000 });
      const res = await sendCertFn({
        email: emailVal,
        recipientName: nameVal,
        cefrProfile: cleanProfile,
        certId: activeCertData.certId,
        referredBy: state.referrerId || null,
        marketingConsent: consentVal,
        origin: window.location.origin
      });
      const payload = res?.data || {};
      state.certEmailSent = true;
      state.certEmailSentTo = emailVal;

      soundEngine.playRainbowBoom();
      if (unlockedActions) {
        unlockedActions.classList.remove("hidden");
        unlockedActions.classList.add("flex");
      }
      if (emailStatusEl) {
        emailStatusEl.innerHTML = payload.emailSent
          ? `✓ Official certificate emailed to <strong>${esc(emailVal)}</strong> — Print ${PDF_ABBR} &amp; Download ${PNG_ABBR} are now unlocked!`
          : `✓ Your certificate has been registered for <strong>${esc(emailVal)}</strong> — Print ${PDF_ABBR} &amp; Download ${PNG_ABBR} are now unlocked!`;
        emailStatusEl.classList.remove("hidden");
      }
      if (sendCertBtn) {
        sendCertBtn.disabled = false;
        sendCertBtn.textContent = "✉️ Resend Certificate Email";
      }
    } catch (err) {
      if (sendCertBtn) {
        sendCertBtn.disabled = false;
        sendCertBtn.textContent = state.certEmailSent ? "✉️ Resend Certificate Email" : "✉️ Email Certificate & Unlock Download →";
      }
      if (emailErrEl) {
        emailErrEl.textContent = err?.message || "Could not send your certificate right now. Please check your connection and try again.";
        emailErrEl.classList.remove("hidden");
      }
    }
  });

  document.getElementById("ltPrintCertBtn")?.addEventListener("click", () => {
    soundEngine.playTap();
    printOfficialCertificate(activeCertData);
  });

  document.getElementById("ltDownloadCertPngBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("ltDownloadCertPngBtn");
    if (btn) btn.disabled = true;
    try {
      soundEngine.playTap();
      await downloadCertificatePng(activeCertData);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  window.initBrandEyeBlink?.();

  // One-shot 4-colour AI Learning boom on the top-bar Wallet + Top Up pill + synced double Eye blink!
  const headerWrap = document.getElementById("ltHeaderTopUpWrap");
  setTimeout(() => {
    if (headerWrap) {
      headerWrap.classList.remove("boom-active");
      void headerWrap.offsetWidth;
      headerWrap.classList.add("boom-active");
    }
    window.triggerBrandEyeBlink?.({ count: 2 });
  }, 550);

  document.getElementById("ltRetryIntakeSyncBtn")?.addEventListener("click", () => {
    renderResult();
  });
}

function wireHeaderTopUpButton() {
  const btn = document.getElementById("ltHeaderTopUpBtn");
  if (!btn || btn.dataset.wired === "1") return;
  btn.dataset.wired = "1";
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      soundEngine.playTap();
      if (!state.currentUser || state.currentUser.isAnonymous) {
        const user = await signInWithGoogle();
        state.currentUser = user;
        state.email = user?.email || state.email;
      }
      const { WalletModal } = await import("./WalletModal.js?v=tiers7");
      if (!window.__sharedWalletModal) {
        window.__sharedWalletModal = new WalletModal();
      }
      window.__sharedWalletModal.open("topup");
    } catch (err) {
      console.warn("[levelTest] Top-up launch cancelled/failed:", err?.message || err);
    } finally {
      btn.disabled = false;
    }
  });
}

async function boot() {
  window.initBrandEyeBlink?.();
  wireHeaderTopUpButton();
  hydrateParams();
  observeAuthState((user) => {
    state.currentUser = user || null;
    if (state.intakeCt && state.pack && !state.intakeStarted) {
      renderIntakeSignInGate();
    }
  });

  try {
    const res = await fetch("/assets/cdn/placement_a0_c2.json?v=cat1");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.pack = await res.json();
    if (state.previewCertBand) {
      const band = state.previewCertBand;
      const sampleIdx = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"].indexOf(band);
      const nextBand = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"][Math.min(6, sampleIdx + 1)];
      const sampleProfile = { overall: band, vocab: band, grammar: nextBand, readingListening: band, accuracyPct: 86 };
      state.askedQuestions = [];
      state.answers = {};
      await renderResult(sampleProfile);
    } else if (state.intakeCt) {
      renderIntakeSignInGate();
    } else if (state.bypassEmail) {
      startAdaptiveTest();
    } else {
      renderWelcomeStartCard();
    }
  } catch (err) {
    document.getElementById("ltStage").innerHTML = `
      <div class="max-w-lg mx-auto glass-panel rounded-3xl border border-rose-400/40 p-6 text-center text-sm text-rose-200">
        Unable to load the placement check right now (${esc(err.message)}). Please refresh and try again.
      </div>
    `;
  }
}

boot();
