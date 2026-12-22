// public/js/levelTestApp.js
// Static $0.00 AI-cost CEFR A0-C2 Placement Diagnostic

import { soundEngine } from "./soundEngine.js?v=perf9";
import {
  CEFR_ORDER,
  shouldBypassEmailGate,
  extractReferrerFromSearch,
  scorePlacementAnswers
} from "./placementScoring.js";
import {
  storePendingPlacement,
  savePlacementProfileToServer
} from "./profileOnboarding.js";
import { initAiLearningOpsBridge, emitTelemetryEvent } from "./telemetryBridge.js";
import { auth, observeAuthState } from "../firebase-services.js";

initAiLearningOpsBridge();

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
  currentIndex: 0,
  answers: {},
  email: "",
  marketingConsent: false,
  referrerId: null,
  bypassEmail: false,
  currentUser: null
};

function esc(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function hydrateParams() {
  const qs = window.location.search || "";
  state.bypassEmail = shouldBypassEmailGate(qs);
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

function renderEmailGate() {
  const root = document.getElementById("ltStage");
  const refBanner = state.referrerId
    ? `<div class="mb-5 rounded-2xl border border-emerald-400/30 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-100">
         Invited by an <strong>AI Learning</strong> partner — finish your placement check to unlock your <strong>$3 Welcome Bonus</strong>!
       </div>`
    : "";

  root.innerHTML = `
    <div class="max-w-xl mx-auto">
      ${refBanner}
      <div class="rounded-3xl border border-white/15 bg-slate-900/95 p-6 sm:p-8 shadow-2xl">
        <div class="inline-flex items-center gap-2 rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-200 mb-3">
          <span>A0 – C2 Diagnostic</span>
          <span>·</span>
          <span>~4 Minutes</span>
        </div>
        <h1 class="text-2xl sm:text-3xl font-light text-white tracking-tight">What's My English Level?</h1>
        <p class="mt-2 text-sm text-slate-300 leading-relaxed">
          Receive an instant, calibrated CEFR profile across Vocabulary, Grammar, and Reading Comprehension, plus a personalised starter lesson.
        </p>

        <form id="ltEmailForm" class="mt-6 space-y-4">
          <div>
            <label for="ltEmailInput" class="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">Email Address (for your CEFR report & welcome bonus)</label>
            <input id="ltEmailInput" type="email" required autocomplete="email" placeholder="you@example.com"
              class="w-full rounded-2xl border border-white/20 bg-slate-950 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none" />
          </div>
          <label class="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
            <input id="ltConsentChk" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-white/25 bg-slate-950 text-teal-400" />
            <span>Send me personalised CEFR study tips and starter lesson recommendations (optional; you can unsubscribe anytime).</span>
          </label>
          <button type="submit"
            class="w-full rounded-2xl bg-gradient-to-r from-sky-400 via-teal-400 to-amber-300 px-5 py-3.5 text-sm font-bold text-slate-950 shadow-lg hover:opacity-95 transition-opacity">
            Begin Placement Check →
          </button>
        </form>
      </div>
    </div>
  `;

  document.getElementById("ltEmailForm").onsubmit = (e) => {
    e.preventDefault();
    const emailVal = (document.getElementById("ltEmailInput").value || "").trim();
    if (!emailVal || !emailVal.includes("@")) return;
    state.email = emailVal;
    state.marketingConsent = !!document.getElementById("ltConsentChk").checked;
    soundEngine.playTap();
    renderQuestion();
  };
}

function renderQuestion() {
  const qs = state.pack?.questions || [];
  const total = qs.length;
  if (!total || state.currentIndex >= total) {
    renderResult();
    return;
  }

  const q = qs[state.currentIndex];
  const pct = Math.round(((state.currentIndex) / total) * 100);
  const selectedIdx = state.answers[q.id];
  const root = document.getElementById("ltStage");

  root.innerHTML = `
    <div class="max-w-2xl mx-auto rounded-3xl border border-white/15 bg-slate-900/95 p-6 sm:p-8 shadow-2xl">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
        <span class="rounded-full border border-teal-400/35 bg-teal-500/15 px-3 py-1 text-xs font-semibold text-teal-200">
          Question ${state.currentIndex + 1} of ${total} · ${esc(q.skill === "readingListening" ? "Reading" : q.skill === "grammar" ? "Grammar" : "Vocabulary")}
        </span>
        <span class="text-xs font-medium text-slate-400">Target Band ${esc(q.level)}</span>
      </div>

      <div class="w-full h-2 rounded-full bg-slate-800 overflow-hidden mb-6">
        <div class="h-full bg-gradient-to-r from-sky-400 via-teal-400 to-amber-300 transition-all duration-300" style="width:${Math.max(4, pct)}%"></div>
      </div>

      ${q.passage ? `
        <div dir="ltr" class="mb-5 rounded-2xl border border-white/10 bg-slate-950/90 p-4 text-sm sm:text-base text-slate-100 leading-relaxed flex items-start justify-between gap-3">
          <span>${esc(q.passage)}</span>
          <button type="button" id="ltSpeakPassageBtn" aria-label="Listen to passage"
            class="shrink-0 rounded-full border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25">
            🔊 Listen
          </button>
        </div>
      ` : ""}

      <div dir="ltr" class="flex items-start justify-between gap-3 mb-5">
        <h2 class="text-lg sm:text-xl font-medium text-white leading-snug">${esc(q.prompt)}</h2>
        <button type="button" id="ltSpeakPromptBtn" aria-label="Listen to question"
          class="shrink-0 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10">
          🔊
        </button>
      </div>

      <div dir="ltr" class="grid grid-cols-1 gap-3" id="ltOptionsGrid">
        ${(q.options || []).map((opt, idx) => {
          const isPicked = Number(selectedIdx) === idx;
          return `
            <button type="button" data-opt-idx="${idx}"
              class="lt-opt-btn text-left rounded-2xl border px-4 py-3.5 text-sm sm:text-base transition-colors ${
                isPicked
                  ? "border-teal-400 bg-teal-500/20 text-white font-semibold"
                  : "border-white/15 bg-slate-950/80 text-slate-200 hover:border-sky-400/50 hover:bg-slate-800/80"
              }">
              <span class="inline-block w-6 text-slate-400 font-semibold">${String.fromCharCode(65 + idx)}.</span> ${esc(opt)}
            </button>
          `;
        }).join("")}
      </div>

      <div class="mt-6 flex items-center justify-between gap-3">
        <button type="button" id="ltPrevBtn" ${state.currentIndex === 0 ? "disabled" : ""}
          class="rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-slate-300 disabled:opacity-35 hover:bg-white/5">
          ← Back
        </button>
        <button type="button" id="ltNextBtn" ${selectedIdx === undefined ? "disabled" : ""}
          class="rounded-full bg-gradient-to-r from-sky-400 to-teal-400 px-6 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-40 hover:opacity-95">
          ${state.currentIndex === total - 1 ? "See My CEFR Level →" : "Next →"}
        </button>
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
      state.answers[q.id] = Number(btn.getAttribute("data-opt-idx"));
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

async function renderResult() {
  const qs = state.pack?.questions || [];
  const profile = scorePlacementAnswers(qs, state.answers);
  soundEngine.playRainbowBoom();

  const starterSlug = `starter_${profile.overall.toLowerCase()}`;
  storePendingPlacement({
    cefrProfile: {
      overall: profile.overall,
      vocab: profile.vocab,
      grammar: profile.grammar,
      readingListening: profile.readingListening
    },
    referredBy: state.referrerId,
    marketingConsent: state.marketingConsent,
    email: state.email || null
  });

  emitTelemetryEvent("placement_completed", {
    overall: profile.overall,
    vocab: profile.vocab,
    grammar: profile.grammar,
    readingListening: profile.readingListening,
    referredBy: state.referrerId || null
  }, {
    actor: { email: state.email || undefined, uid: state.currentUser?.uid || undefined },
    consent: { emailMarketing: Boolean(state.marketingConsent) }
  }).catch(() => {});

  if (state.currentUser) {
    try {
      await savePlacementProfileToServer({
        cefrProfile: {
          overall: profile.overall,
          vocab: profile.vocab,
          grammar: profile.grammar,
          readingListening: profile.readingListening
        },
        referredBy: state.referrerId,
        marketingConsent: state.marketingConsent
      });
    } catch (_) {}
  }

  const root = document.getElementById("ltStage");
  root.innerHTML = `
    <div class="max-w-2xl mx-auto space-y-5">
      <div class="rounded-3xl border border-amber-300/35 bg-slate-900/95 p-6 sm:p-8 shadow-2xl text-center">
        <div class="text-xs font-bold uppercase tracking-[0.2em] text-amber-300 mb-2">Your Calibrated Profile</div>
        <div class="inline-flex items-center justify-center rounded-full bg-gradient-to-r from-sky-400 via-teal-400 to-amber-300 px-8 py-3 text-4xl font-extrabold text-slate-950 shadow-xl">
          CEFR ${esc(profile.overall)}
        </div>
        <p class="mt-4 text-sm sm:text-base text-slate-200 max-w-lg mx-auto">${esc(LEVEL_DESCRIPTIONS[profile.overall] || "")}</p>

        <div class="mt-6 grid grid-cols-3 gap-3 text-center">
          <div class="rounded-2xl border border-sky-400/25 bg-slate-950/90 p-3">
            <div class="text-[11px] text-sky-300 uppercase font-semibold">Vocabulary</div>
            <div class="mt-1 text-xl font-bold text-white">${esc(profile.vocab)}</div>
          </div>
          <div class="rounded-2xl border border-teal-400/25 bg-slate-950/90 p-3">
            <div class="text-[11px] text-teal-300 uppercase font-semibold">Grammar</div>
            <div class="mt-1 text-xl font-bold text-white">${esc(profile.grammar)}</div>
          </div>
          <div class="rounded-2xl border border-orange-400/25 bg-slate-950/90 p-3">
            <div class="text-[11px] text-orange-300 uppercase font-semibold">Reading</div>
            <div class="mt-1 text-xl font-bold text-white">${esc(profile.readingListening)}</div>
          </div>
        </div>
      </div>

      <div class="rounded-3xl border border-emerald-400/35 bg-gradient-to-br from-emerald-950/80 to-slate-900/95 p-6 shadow-2xl">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div class="text-xs font-bold uppercase tracking-wider text-emerald-300">Welcome Bonus Ready</div>
            <h3 class="text-lg font-semibold text-white mt-0.5">
              ${state.referrerId ? "Claim Your $3 Referral Welcome Credit" : "Start Your Recommended Lesson Free"}
            </h3>
            <p class="text-xs text-slate-300 mt-1">
              Jump straight into your calibrated <strong>CEFR ${esc(profile.overall)}</strong> lesson or explore all 7 levels in the Starter Library.
            </p>
          </div>
          <div class="flex flex-wrap gap-2.5 shrink-0">
            <a href="/session/${esc(starterSlug)}"
              class="rounded-full bg-gradient-to-r from-sky-400 to-teal-400 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg hover:opacity-95">
              Play My ${esc(profile.overall)} Lesson →
            </a>
            <a href="/starter-library"
              class="rounded-full border border-white/20 bg-slate-950 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800">
              Browse All 7 Levels
            </a>
          </div>
        </div>
        ${!state.currentUser ? `
          <div class="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <span class="text-xs text-slate-300">Save your ${esc(profile.overall)} profile & claim free credits by creating or opening your account:</span>
            <a href="/AdminSystem.html${state.referrerId ? `?ref=${encodeURIComponent(state.referrerId)}` : ""}"
              class="rounded-full border border-amber-300/45 bg-amber-400/15 px-4 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/25">
              Save Profile & Sign In →
            </a>
          </div>
        ` : ""}
      </div>
    </div>
  `;
}

async function boot() {
  window.initBrandEyeBlink?.();
  hydrateParams();
  observeAuthState((user) => {
    state.currentUser = user || null;
  });

  try {
    const res = await fetch("/assets/cdn/placement_a0_c2.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.pack = await res.json();
    if (state.bypassEmail || (auth.currentUser && auth.currentUser.email)) {
      state.email = auth.currentUser?.email || "";
      renderQuestion();
    } else {
      renderEmailGate();
    }
  } catch (err) {
    document.getElementById("ltStage").innerHTML = `
      <div class="max-w-lg mx-auto rounded-3xl border border-rose-400/35 bg-slate-900/95 p-6 text-center text-sm text-rose-200">
        Unable to load the placement assessment (${esc(err.message)}). Please refresh and try again.
      </div>
    `;
  }
}

boot();
