// public/js/WalletModal.js
// Prestige AI Learning Multi-Currency Wallet, 3-Mode Top-Up Rules & Activity Modal
// Shared across Layer 1 (AdminSystem.html), Layer 2 (ModuleContent.html), and Step 6 insufficient-funds banner.

import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";
import { functions } from "../firebase-services.js";
import { soundEngine } from "./soundEngine.js?v=perf7";
import {
  CURRENCY_META,
  formatMoneyFromUsd,
  formatLocalAmount,
  roundUpWholesomeLocal,
  usdToDisplay,
  displayToUsd,
  hydrateFxCache,
  setDisplayCurrencyLocal,
  getDisplayCurrency
} from "./currencyHelper.js?v=wallet2";

function esc(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const OPERATION_LABELS = {
  stripe_topup: "Wallet Top-Up",
  wallet_topup: "Wallet Top-Up",
  topup: "Wallet Top-Up",
  auto_topup: "Automatic Wallet Top-Up",
  scheduled_topup: "Scheduled Wallet Top-Up",
  welcome_bonus: "Welcome Credit Bonus",
  referral_bonus: "Referral Credit Bonus",
  give_get_bonus: "Give-$3 / Get-$3 Bonus",
  earnings_conversion: "Profit-Share Credit Swap",
  convert_earnings: "Profit-Share Credit Swap",
  admin_credit: "Account Credit Adjustment",
  lesson_compile: "Full Lesson Generation",
  compile_lesson: "Full Lesson Generation",
  compile_lesson_payload: "Full Lesson Generation",
  prepare_main_text: "Lesson Source & Text Preparation",
  prepare_main_text_paste_adapt: "Beginner Text Adaptation",
  prepare_main_text_latest_news: "Latest Web Lesson Search",
  word_clearing_lookup: "Word Lookup & Pronunciation",
  word_clearing_sentence: "Word Practice Feedback",
  inspect_vocabulary: "Vocabulary Preview",
  validate_custom_curriculum: "Custom Curriculum Validation",
  studio_guide_ask: "Studio AI Guide Question",
  student_guide_ask: "Student AI Guide Question",
  acoustic_quiz: "AI Voice Pronunciation Quiz",
  lesson_chat: "AI Conversation Partner"
};

function formatOperationLabel(rawOp) {
  const key = String(rawOp || "").trim().toLowerCase();
  if (!key) return "Wallet Activity";
  if (OPERATION_LABELS[key]) return OPERATION_LABELS[key];
  return key
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export class WalletModal {
  constructor({ onWalletUpdated = null } = {}) {
    this.onWalletUpdated = onWalletUpdated;
    this.getOverviewFn = httpsCallable(functions, "getWalletOverview", { timeout: 60000 });
    this.updatePrefsFn = httpsCallable(functions, "updateWalletPreferences", { timeout: 60000 });
    this.createCheckoutFn = httpsCallable(functions, "createTopUpCheckoutSession", { timeout: 60000 });
    this.confirmCheckoutFn = httpsCallable(functions, "confirmTopUpCheckoutSession", { timeout: 60000 });
    this.createCardSetupFn = httpsCallable(functions, "createCardSetupSession", { timeout: 60000 });
    this.convertEarningsFn = httpsCallable(functions, "convertEarningsToWallet", { timeout: 60000 });
    this.requestPayoutFn = httpsCallable(functions, "requestReferralPayout", { timeout: 60000 });
    this.connectOnboardingFn = httpsCallable(functions, "createConnectOnboardingLink", { timeout: 60000 });
    this.requestClosureFn = httpsCallable(functions, "requestAccountClosure", { timeout: 60000 });

    this.state = {
      open: false,
      loading: false,
      saving: false,
      redirecting: false,
      tab: "topup", // "topup" | "rules" | "referrals" | "history"
      uid: "",
      currentBalanceUsd: 0,
      earningsBalanceUsd: 0,
      pendingPayoutUsd: 0,
      maturingEarningsUsd: 0,
      advocateTier: "standard_10_1",
      stripeConnectChargesEnabled: false,
      displayCurrency: getDisplayCurrency(),
      minTopUpUsd: 1,
      fullStudioMinUsd: 3,
      fullStudioUnlocked: true,
      clonePassActive: false,
      welcomeBonusAvailable: false,
      hasReferrer: false,
      selectedTopUpUsd: 10,
      selectedLocalAmount: null,
      saveCardForAutoTopUp: false,
      stripeReady: false,
      savedCardSummary: null,
      autoTopUp: {
        mode: "manual",
        thresholdUsd: 5,
        topUpAmountUsd: 15,
        monthlyCapCount: 2,
        dayOfMonth: 1,
        requireApprovalBeforeCharge: true
      },
      recentActivity: [],
      showDetailedUsage: false,
      statusMsg: "",
      errorMsg: ""
    };

    this._mountDom();
  }

  _mountDom() {
    if (document.getElementById("aiWalletModalOverlay")) {
      this.overlay = document.getElementById("aiWalletModalOverlay");
      return;
    }
    const el = document.createElement("div");
    el.id = "aiWalletModalOverlay";
    el.className = "fixed inset-0 z-[10050] hidden items-center justify-center p-3 sm:p-4 bg-slate-950/75 ";
    el.innerHTML = `<div id="aiWalletModalBox" class="w-full max-w-2xl max-h-[94dvh] overflow-y-auto subtle-scroll rounded-3xl border border-sky-300/35 shadow-[0_28px_70px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.22)] p-5 sm:p-6 text-slate-100 space-y-4 relative" style="background-image:linear-gradient(150deg, rgba(6,13,34,0.72), rgba(10,22,52,0.64) 50%, rgba(5,10,26,0.78)), url('/assets/marble-electric-cobalt-veins.webp'); background-size:cover; background-position:center; scrollbar-width:thin; scrollbar-color:rgba(148,163,184,0.32) transparent;"></div>`;
    el.addEventListener("click", (e) => {
      if (e.target === el) this.close();
    });
    document.body.appendChild(el);
    this.overlay = el;
  }

  async open({ initialTab = "topup", bannerMsg = "", bannerIsError = false, confirmSessionId = "" } = {}) {
    soundEngine.ensureContext();
    soundEngine.playTap();
    this.state.open = true;
    this.state.tab = initialTab;
    this.state.showDetailedUsage = false;
    this.state.statusMsg = bannerIsError ? "" : bannerMsg;
    this.state.errorMsg = bannerIsError ? bannerMsg : "";
    this.state.loading = true;
    this.state.redirecting = false;
    this.overlay.classList.remove("hidden");
    this.overlay.classList.add("flex");
    this._render();

    try {
      if (confirmSessionId && String(confirmSessionId).startsWith("cs_")) {
        try {
          await this.confirmCheckoutFn({ sessionId: String(confirmSessionId).trim() });
        } catch (confirmErr) {
          console.warn("[WalletModal] Return-sync check:", confirmErr?.message || confirmErr);
        }
      }
      const res = await this.getOverviewFn({});
      const d = res.data || {};
      hydrateFxCache(d.exchangeRates);
      this.state.uid = d.uid || "";
      this.state.currentBalanceUsd = Number(d.currentBalanceUsd ?? 0);
      this.state.earningsBalanceUsd = Number(d.earningsBalanceUsd ?? 0);
      this.state.pendingPayoutUsd = Number(d.pendingPayoutUsd ?? 0);
      this.state.maturingEarningsUsd = Number(d.maturingEarningsUsd ?? 0);
      this.state.advocateTier = d.advocateTier === "high_master_50" || d.advocateTier === "high_master" ? "high_master_50" : "standard_10_1";
      this.state.stripeConnectChargesEnabled = Boolean(d.stripeConnectChargesEnabled);
      this.state.displayCurrency = d.displayCurrency || getDisplayCurrency();
      setDisplayCurrencyLocal(this.state.displayCurrency);
      this.state.minTopUpUsd = Number(d.minTopUpUsd ?? 1);
      this.state.fullStudioMinUsd = Number(d.fullStudioMinUsd ?? 3);
      this.state.fullStudioUnlocked = d.fullStudioUnlocked !== false;
      this.state.clonePassActive = Boolean(d.clonePassActive);
      this.state.welcomeBonusAvailable = Boolean(d.welcomeBonusAvailable);
      this.state.hasReferrer = Boolean(d.hasReferrer);
      this.state.stripeReady = Boolean(d.stripeReady);
      this.state.savedCardSummary = d.savedCardSummary || null;
      this.state.autoTopUp = { ...this.state.autoTopUp, ...(d.autoTopUp || {}) };
      this.state.recentActivity = Array.isArray(d.recentActivity) ? d.recentActivity : [];
      this.state.loading = false;
      this._notifyParent();
    } catch (err) {
      this.state.loading = false;
      this.state.errorMsg = err.message || "Could not load wallet details.";
    }
    this._render();
  }

  close() {
    this.state.open = false;
    this.overlay.classList.add("hidden");
    this.overlay.classList.remove("flex");
  }

  _notifyParent() {
    const detail = {
      currentBalanceUsd: this.state.currentBalanceUsd,
      displayCurrency: this.state.displayCurrency,
      autoTopUp: this.state.autoTopUp
    };
    window.dispatchEvent(new CustomEvent("aiLearning:walletUpdated", { detail }));
    if (typeof this.onWalletUpdated === "function") {
      this.onWalletUpdated(detail);
    }
  }

  _render() {
    const box = this.overlay.querySelector("#aiWalletModalBox");
    const s = this.state;
    const cur = s.displayCurrency || "USD";
    const formattedBal = formatMoneyFromUsd(s.currentBalanceUsd, cur);
    const minLocal = formatMoneyFromUsd(s.minTopUpUsd, cur, { showCodeIfUsd: false });

    box.innerHTML = `
      <button id="wmCloseBtn" type="button" class="absolute top-5 right-5 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-sm flex items-center justify-center transition">✕</button>

      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-10">
        <div>
          <div class="text-xs uppercase tracking-widest text-sky-300 font-semibold">Pay-As-You-Go Wallet</div>
          <div class="flex items-baseline gap-2.5 mt-0.5 flex-wrap">
            <h2 class="text-2xl sm:text-3xl font-light text-white tracking-tight">${esc(formattedBal)}</h2>
            ${cur !== "USD" ? `<span class="text-xs text-slate-400">(Ledger: $${s.currentBalanceUsd.toFixed(2)} <abbr title="United States Dollars — the base accounting currency used for your wallet ledger" class="underline decoration-dotted underline-offset-2 cursor-help">USD</abbr>)</span>` : ""}
          </div>
        </div>
        <div class="flex items-center gap-2">
          <label for="wmCurrencySel" class="text-xs text-slate-400">Currency:</label>
          <select id="wmCurrencySel" class="px-3 py-1.5 rounded-xl bg-slate-900 border border-white/15 text-xs font-semibold text-white outline-none focus:border-sky-400">
            ${CURRENCY_META.map((c) => `<option value="${c.code}" ${c.code === cur ? "selected" : ""}>${esc(c.label)}</option>`).join("")}
          </select>
        </div>
      </div>

      <!-- Modal Tabs -->
      <div class="flex items-center gap-2 border-b border-white/10 pb-3 flex-wrap">
        ${[
          { id: "topup", label: "✦ Top Up Now" },
          { id: "rules", label: "↻ Auto-Top-Up Options" },
          { id: "referrals", label: "★ Profit-Share" },
          { id: "history", label: "≡ Activity History" }
        ].map((t) => `
          <button type="button" data-wmtab="${t.id}" class="px-4 py-2 rounded-full text-xs font-semibold border transition ${s.tab === t.id ? "bg-sky-500/25 border-sky-400 text-white" : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"}">
            ${t.label}
          </button>
        `).join("")}
      </div>

      ${s.statusMsg ? `<div class="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-xs sm:text-sm text-emerald-200 text-center font-medium">${esc(s.statusMsg)}</div>` : ""}
      ${s.errorMsg ? `<div class="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/40 text-xs sm:text-sm text-rose-200 text-center">${esc(s.errorMsg)}</div>` : ""}

      ${s.loading ? `
        <div class="py-12 text-center text-sm text-slate-400">Loading your wallet &amp; live exchange rates…</div>
      ` : s.tab === "topup"
        ? this._renderTopUpTab(cur, minLocal)
        : s.tab === "rules"
          ? this._renderRulesTab(cur)
          : s.tab === "referrals"
            ? this._renderReferralsTab(cur)
            : this._renderHistoryTab(cur)}
    `;

    box.querySelector("#wmCloseBtn").onclick = () => this.close();
    box.querySelectorAll("[data-wmtab]").forEach((b) => {
      b.onclick = () => {
        soundEngine.playTap();
        s.tab = b.dataset.wmtab;
        s.statusMsg = "";
        s.errorMsg = "";
        this._render();
      };
    });

    box.querySelector("#wmCurrencySel").onchange = async (e) => {
      const nextCur = e.target.value;
      s.displayCurrency = nextCur;
      s.selectedLocalAmount = null;
      setDisplayCurrencyLocal(nextCur);
      this._render();
      try {
        await this.updatePrefsFn({ displayCurrency: nextCur });
        s.statusMsg = `Display currency saved as ${nextCur}.`;
        this._notifyParent();
      } catch (err) {
        s.errorMsg = err.message || "Could not save currency preference.";
      }
      this._render();
    };

    if (!s.loading) {
      if (s.tab === "topup") this._bindTopUpEvents(box, cur);
      if (s.tab === "rules") this._bindRulesEvents(box, cur);
      if (s.tab === "referrals") this._bindReferralEvents(box);
      if (s.tab === "history") this._bindHistoryEvents(box);
    }
  }

  _renderTopUpTab(cur, minLocal) {
    const s = this.state;
    const isFirstTenPromo = s.welcomeBonusAvailable;
    const tierDefs = [
      {
        usd: 1,
        name: "Clone Pass",
        tag: "4 Library Clones",
        accent: "border-teal-400/50",
        bonusUsd: 0,
        note: "Library clones + PDF/PPTX/Slides"
      },
      {
        usd: 3,
        name: "Try-It Studio",
        tag: "Unrestricted",
        accent: "border-sky-400/50",
        bonusUsd: 0,
        note: "Full Studio — custom & clones"
      },
      {
        usd: 5,
        name: "Starter",
        tag: "+5% Credit",
        accent: "border-sky-400/50",
        bonusUsd: 0.25,
        note: "$5.25 credit · Full Studio"
      },
      {
        usd: 10,
        name: "Popular ★",
        tag: isFirstTenPromo ? "+$3 FREE 1st" : "+15% Credit",
        accent: "border-amber-400/70",
        bonusUsd: isFirstTenPromo ? 3.0 : 1.5,
        note: isFirstTenPromo ? "$13.00 credit (one-off!)" : "$11.50 credit · Best seller"
      },
      {
        usd: 25,
        name: "Power Studio",
        tag: "+25% Best Value",
        accent: "border-emerald-400/60",
        bonusUsd: 6.25,
        note: "$31.25 credit · Lowest rate"
      }
    ];

    const amt = Number(s.selectedTopUpUsd || 10);
    const isClonePassSel = amt >= 1 && amt <= 1.49;
    let bonusUsd = 0;
    if (!isClonePassSel) {
      if (amt >= 25) bonusUsd = Number(Math.min(125, amt * 0.25).toFixed(2));
      else if (amt >= 10) bonusUsd = isFirstTenPromo ? 3.0 : Number((amt * 0.15).toFixed(2));
      else if (amt >= 5) bonusUsd = Number((amt * 0.05).toFixed(2));
    }
    const totalCreditUsd = Number((amt + bonusUsd).toFixed(2));
    const customLocalVal = s.selectedLocalAmount != null ? s.selectedLocalAmount : roundUpWholesomeLocal(usdToDisplay(amt, cur), cur);
    const roundedCustom = ["JPY", "KRW"].includes(cur) ? Math.round(customLocalVal) : Number(Number(customLocalVal).toFixed(2));
    const estFlagships = isClonePassSel ? 0 : Math.max(1, Math.floor(totalCreditUsd / 0.85));
    const estClones = isClonePassSel ? Math.max(4, Math.floor(totalCreditUsd / 0.25)) : Math.max(4, Math.floor(totalCreditUsd / 0.15));

    return `
      <div class="space-y-3.5">
        <p class="text-xs sm:text-sm text-slate-300 leading-relaxed">
          Pay strictly for what you build — zero monthly subscriptions, unlimited free student visits. Larger top-ups automatically unlock bonus credits for lower per-lesson rates, and <strong><abbr title="Common European Framework of Reference for Languages (A0–C2)" class="underline decoration-dotted underline-offset-2 cursor-help">CEFR</abbr> cloning costs ~80% less</strong> than building from scratch!
        </p>

        ${s.clonePassActive ? `
          <div class="p-3 rounded-2xl bg-teal-500/12 border border-teal-400/35 text-xs text-teal-100 leading-relaxed">
            <strong>$1 Clone Pass Active:</strong> Clone &amp; customize lessons from the Free Library anytime. Top up <strong>$3+</strong> whenever you're ready to unlock brand-new custom articles, PDFs &amp; YouTube lessons — your balance carries straight over.
          </div>
        ` : ""}

        <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
          ${tierDefs.map((t) => {
            const presetLocal = cur === "USD" ? t.usd : roundUpWholesomeLocal(usdToDisplay(t.usd, cur), cur);
            const presetExactUsd = cur === "USD" ? t.usd : Number(displayToUsd(presetLocal, cur).toFixed(2));
            const active = Math.abs(amt - presetExactUsd) < 0.06 || Math.abs(amt - t.usd) < 0.04;
            const localLbl = formatLocalAmount(presetLocal, cur);
            return `
              <button type="button" data-preset="${t.usd}" data-preset-local="${presetLocal}" data-preset-usd="${presetExactUsd}" class="p-3 rounded-2xl border text-center transition flex flex-col justify-between gap-1 ${active ? `bg-sky-500/25 ${t.accent} text-white shadow-lg ring-1 ring-sky-300/40` : "bg-white/5 border-white/12 text-slate-200 hover:border-white/30"}">
                <div class="text-[10px] font-bold uppercase tracking-wider ${t.usd === 10 ? "text-amber-300" : t.usd === 25 ? "text-emerald-300" : "text-sky-300"}">${esc(t.tag)}</div>
                <div class="text-lg font-bold">${esc(localLbl)}</div>
                <div class="text-[11px] font-semibold text-white/95">${esc(t.name)}</div>
                <div class="text-[10px] text-slate-400 leading-tight">${esc(t.note)}</div>
              </button>
            `;
          }).join("")}
        </div>

        <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-3.5 rounded-2xl bg-white/5 border border-white/10">
          <div class="flex-1">
            <label for="wmCustomAmount" class="block text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1">Custom Studio Amount (${esc(cur)} · Clone Pass or $3+ equiv.)</label>
            <input id="wmCustomAmount" type="number" step="any" min="1" value="${roundedCustom}" class="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/15 text-sm font-bold text-white outline-none focus:border-sky-400" />
          </div>
          <div id="wmLiveCalcBox" class="text-xs text-slate-300 sm:text-right space-y-0.5">
            ${isClonePassSel
              ? `<div>Unlocks <strong class="text-teal-300">${estClones} tailored Free Library clones</strong> + free <strong class="text-sky-300">PDF, Eco PDF, PPTX &amp; Slides</strong></div>
                 <div class="text-[11px] text-slate-400">Exact wallet credit: <strong class="text-amber-200">$${totalCreditUsd.toFixed(2)} USD</strong> (vocab locked to cached library words)</div>`
              : `<div>Builds approx. <strong class="text-emerald-300">${estFlagships} new lessons</strong> or <strong class="text-sky-300">${estClones} CEFR clones</strong></div>
                 <div class="text-[11px] text-slate-300">Total wallet credit: <strong class="text-amber-200">$${totalCreditUsd.toFixed(2)} USD</strong>${bonusUsd > 0 ? ` <span class="text-emerald-300">(includes +$${bonusUsd.toFixed(2)} bonus!)</span>` : ""}</div>`}
          </div>
        </div>

        <label class="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer px-1">
          <input id="wmSaveCardChk" type="checkbox" ${s.saveCardForAutoTopUp ? "checked" : ""} class="w-4 h-4 accent-sky-400 cursor-pointer" />
          <span>Save this payment method securely with Stripe for faster checkout or Auto-Top-Up</span>
        </label>

        <button id="wmProceedStripeBtn" type="button" ${s.redirecting ? "disabled" : ""} class="w-full py-3.5 rounded-full text-sm font-bold text-white bg-gradient-to-r from-sky-500 via-indigo-500 to-violet-500 hover:brightness-110 border border-sky-300/40 shadow-lg transition disabled:opacity-60">
          ${s.redirecting
            ? "Opening Secure Stripe Checkout…"
            : isClonePassSel
              ? `Get $1 Library Clone Pass (${esc(formatLocalAmount(roundedCustom, cur))}) →`
              : `Continue to Secure Stripe Checkout (${esc(formatLocalAmount(roundedCustom, cur))}) →`}
        </button>

        <p class="text-[11px] text-slate-400 text-center">
          Processed securely by Stripe &middot;
          <a href="/terms.html" target="_blank" rel="noopener" class="text-sky-300 hover:text-sky-200 underline underline-offset-2">Terms of Service</a>
          &amp;
          <a href="/privacy.html" target="_blank" rel="noopener" class="text-sky-300 hover:text-sky-200 underline underline-offset-2">Privacy Policy</a>
        </p>

        ${!s.stripeReady ? `
          <div class="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-100/90 leading-relaxed">
            <strong>Stripe Keys Needed to Activate Checkout:</strong> All Stripe checkout &amp; webhook functions are deployed! Add <code>STRIPE_SECRET_KEY</code> and <code>STRIPE_WEBHOOK_SECRET</code> to your Firebase Functions environment to switch on live Test Mode cards.
          </div>
        ` : ""}
      </div>
    `;
  }

  _renderRulesTab(cur) {
    const a = this.state.autoTopUp;
    const thrLocal = Number(usdToDisplay(a.thresholdUsd, cur).toFixed(["JPY", "KRW"].includes(cur) ? 0 : 2));
    const amtLocal = Number(usdToDisplay(a.topUpAmountUsd, cur).toFixed(["JPY", "KRW"].includes(cur) ? 0 : 2));

    const modes = [
      {
        id: "manual",
        title: "1. Manual One-Off Top-Ups Only",
        desc: "You decide every time. No automatic charges will ever be initiated."
      },
      {
        id: "threshold",
        title: "2. Auto-Top-Up When Balance Hits Threshold",
        desc: "Automatically tops up your chosen amount whenever your wallet drops below your floor (with a monthly safety cap)."
      },
      {
        id: "monthly_threshold",
        title: "3. Monthly Threshold Check Auto-Top-Up",
        desc: "Once a month on your chosen day, checks if you are below your threshold. If yes, emails a 48h advance notice with a 1-click Skip/Pause link before topping up. If above threshold, $0 is charged."
      }
    ];

    return `
      <div class="space-y-4">
        <div class="space-y-2.5">
          ${modes.map((m) => `
            <label class="flex items-start gap-3 p-3.5 rounded-2xl border cursor-pointer transition ${a.mode === m.id ? "bg-sky-500/18 border-sky-400/70" : "bg-white/5 border-white/10 hover:border-white/25"}">
              <input type="radio" name="wmAutoMode" value="${m.id}" ${a.mode === m.id ? "checked" : ""} class="mt-1 accent-sky-400" />
              <div class="space-y-0.5">
                <div class="text-sm font-semibold text-white">${m.title}</div>
                <div class="text-xs text-slate-300 leading-relaxed">${m.desc}</div>
              </div>
            </label>
          `).join("")}
        </div>

        ${a.mode !== "manual" ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-950/60 border border-white/10">
            <div>
              <label class="block text-xs text-slate-400 mb-1">Low-Balance Threshold (${esc(cur)})</label>
              <input id="wmThresholdInput" type="number" step="any" min="1" value="${thrLocal}" class="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/15 text-sm text-white outline-none focus:border-sky-400" />
            </div>
            <div>
              <label class="block text-xs text-slate-400 mb-1">Agreed Top-Up Amount (${esc(cur)}, min ${esc(formatMoneyFromUsd(10, cur, { showCodeIfUsd: false }))})</label>
              <input id="wmTopUpAmtInput" type="number" step="any" min="1" value="${amtLocal}" class="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/15 text-sm text-white outline-none focus:border-sky-400" />
            </div>
            ${a.mode === "threshold" ? `
              <div>
                <label class="block text-xs text-slate-400 mb-1">Monthly Safety Cap (Max Top-Ups / Mo)</label>
                <input id="wmCapInput" type="number" min="1" max="10" value="${a.monthlyCapCount}" class="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/15 text-sm text-white outline-none" />
              </div>
            ` : `
              <div>
                <label class="block text-xs text-slate-400 mb-1">Monthly Check Day (1–28)</label>
                <input id="wmDayInput" type="number" min="1" max="28" value="${a.dayOfMonth}" class="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/15 text-sm text-white outline-none" />
              </div>
            `}
            <div class="flex items-center gap-2.5 pt-2 sm:pt-5">
              <input id="wmApprovalCheck" type="checkbox" ${a.requireApprovalBeforeCharge ? "checked" : ""} class="w-4 h-4 accent-sky-400 cursor-pointer" />
              <label for="wmApprovalCheck" class="text-xs text-slate-200 cursor-pointer">Always email me for confirmation / 1-click skip before charging</label>
            </div>
          </div>
        ` : ""}

        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3.5 rounded-2xl bg-white/5 border border-white/10">
          <div class="text-xs">
            <div class="uppercase tracking-wider text-slate-400 font-semibold text-[10px]">Saved Payment Card (for Auto-Top-Up)</div>
            <div class="text-slate-100 font-semibold mt-0.5">
              ${this.state.savedCardSummary?.last4
                ? `${esc(String(this.state.savedCardSummary.brand || "Card").toUpperCase())} •••• ${esc(this.state.savedCardSummary.last4)}${this.state.savedCardSummary.expMonth ? ` (exp ${this.state.savedCardSummary.expMonth}/${this.state.savedCardSummary.expYear})` : ""}`
                : "No card saved yet (required only for Mode 2 or Mode 3)"}
            </div>
          </div>
          <button id="wmSetupCardBtn" type="button" ${s.redirecting ? "disabled" : ""} class="shrink-0 px-4 py-2 rounded-full text-xs font-semibold bg-white/10 hover:bg-white/20 border border-white/20 text-white transition">
            ${s.redirecting ? "Opening Stripe…" : this.state.savedCardSummary?.last4 ? "Update Card" : "+ Save Card (No Charge)"}
          </button>
        </div>

        <button id="wmSaveRulesBtn" type="button" ${s.saving ? "disabled" : ""} class="w-full py-3 rounded-full text-sm font-bold text-white bg-gradient-to-r from-teal-500 to-sky-500 hover:brightness-110 transition">
          ${s.saving ? "Saving Preferences…" : "Save Top-Up Preferences"}
        </button>
      </div>
    `;
  }

  _renderReferralsTab(cur) {
    const s = this.state;
    const isHmc = s.advocateTier === "high_master_50" || s.advocateTier === "high_master";
    const shareUrl = `${window.location.origin}/level-test?ref=${encodeURIComponent(s.uid || "creator")}`;
    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-2xl bg-slate-950/65 border border-white/15">
          <div>
            <div class="text-[11px] uppercase tracking-wider text-amber-300 font-semibold">
              ${isHmc ? "High Master Creator (50% Tier 1 + 1% Tier 2)" : "Creator Profit-Share (10% Tier 1 + 1% Tier 2 + Give-$3/Get-$3)"}
            </div>
            <div class="text-xs text-slate-300 mt-1">
              Matured: <strong class="text-emerald-300">${esc(formatMoneyFromUsd(s.earningsBalanceUsd, cur))}</strong>
              · 14-Day Maturing: <strong class="text-sky-300">${esc(formatMoneyFromUsd(s.maturingEarningsUsd, cur))}</strong>
            </div>
          </div>
          <span class="px-3 py-1 rounded-full text-[11px] font-bold border ${isHmc ? "border-amber-300/60 bg-amber-400/15 text-amber-200" : "border-sky-300/40 bg-sky-500/15 text-sky-200"}">
            ${isHmc ? `★ 50% <abbr title="High Master Creator — invitation-only 50% net-profit share tier" class="underline decoration-dotted underline-offset-2 cursor-help">HMC</abbr>` : "Standard 10%"}
          </span>
        </div>

        <div class="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
          <div class="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Your Universal Placement &amp; Lesson Referral Link</div>
          <div class="flex items-center gap-2">
            <input id="wmRefLinkInput" type="text" readonly value="${esc(shareUrl)}" class="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-white/15 text-xs text-slate-200" />
            <button id="wmCopyRefBtn" type="button" class="px-4 py-2 rounded-xl bg-sky-500/25 border border-sky-400/50 text-xs font-semibold text-white hover:bg-sky-500/35">Copy</button>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button id="wmConvertWalletBtn" type="button" ${s.saving || s.earningsBalanceUsd < 1 ? "disabled" : ""}
            class="px-4 py-3 rounded-2xl border border-teal-400/40 bg-teal-500/15 text-xs font-bold text-teal-100 disabled:opacity-40 hover:bg-teal-500/25">
            Swap ≥ $1.00 to Lesson Credit ($0 Fee)
          </button>
          <button id="wmRequestPayoutBtn" type="button" ${s.saving || s.earningsBalanceUsd < 25 ? "disabled" : ""}
            class="px-4 py-3 rounded-2xl border border-amber-300/45 bg-amber-400/15 text-xs font-bold text-amber-100 disabled:opacity-40 hover:bg-amber-400/25">
            ${s.stripeConnectChargesEnabled ? "Withdraw ≥ $25 (Stripe Connect)" : "Withdraw Payout (Connect $25 / Wise $50)"}
          </button>
        </div>

        ${!s.stripeConnectChargesEnabled ? `
          <div class="flex items-center justify-between gap-2 p-3 rounded-2xl bg-white/5 border border-white/10 text-xs">
            <span class="text-slate-300">Connect Stripe Express for automated $25+ payouts (Wise fallback works at $50+).</span>
            <button id="wmConnectSetupBtn" type="button" class="shrink-0 px-3 py-1.5 rounded-full bg-white/10 border border-white/20 text-white font-semibold hover:bg-white/20">
              Setup Stripe Connect
            </button>
          </div>
        ` : ""}

        <div class="p-3 rounded-2xl bg-slate-950/60 border border-white/10 text-[11px] text-slate-300 leading-relaxed">
          <strong class="text-sky-300">Transparent Payout &amp; Currency Conversion Note:</strong>
          Swapping earnings to lesson credits (&ge; $1) carries <strong>$0 fee (0% <abbr title="Foreign Exchange currency conversion" class="underline decoration-dotted underline-offset-2 cursor-help">FX</abbr> loss)</strong>. When withdrawing cash to a non-USD local bank via Stripe Connect (&ge; $25) or Wise (&ge; $50), your payout provider converts USD into your local currency and deducts its standard FX/transfer fee (typically <strong>~0.5%–2%</strong>), so the net local amount arriving in your bank will be slightly lower than the USD figure shown.
        </div>
      </div>
    `;
  }

  _bindReferralEvents(box) {
    const s = this.state;
    const copyBtn = box.querySelector("#wmCopyRefBtn");
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const val = box.querySelector("#wmRefLinkInput")?.value || "";
        try {
          await navigator.clipboard.writeText(val);
          s.statusMsg = "Referral placement link copied!";
          this._render();
        } catch (_) {}
      };
    }
    const convBtn = box.querySelector("#wmConvertWalletBtn");
    if (convBtn) {
      convBtn.onclick = async () => {
        s.saving = true; s.errorMsg = ""; s.statusMsg = ""; this._render();
        try {
          const res = await this.convertEarningsFn({});
          s.earningsBalanceUsd = Number(res.data?.earningsBalanceUsd ?? 0);
          s.currentBalanceUsd = Number(res.data?.currentBalanceUsd ?? s.currentBalanceUsd);
          s.statusMsg = `Converted $${Number(res.data?.convertedUsd || 0).toFixed(2)} into spendable lesson credit ($0 fee)!`;
          soundEngine.playCorrect(1);
          this._notifyParent();
        } catch (err) {
          s.errorMsg = err.message || "Conversion failed.";
          soundEngine.playGentleMiss();
        }
        s.saving = false;
        this._render();
      };
    }
    const payBtn = box.querySelector("#wmRequestPayoutBtn");
    if (payBtn) {
      payBtn.onclick = async () => {
        const method = s.stripeConnectChargesEnabled ? "stripe_connect" : "wise";
        let wiseEmail = "";
        if (method === "wise") {
          if (s.earningsBalanceUsd < 50) {
            s.errorMsg = "Stripe Connect is not active yet; Wise fallback requires $50.00+ matured earnings.";
            this._render();
            return;
          }
          wiseEmail = window.prompt("Enter your Wise payout email address:", "") || "";
          if (!wiseEmail) return;
        }
        s.saving = true; s.errorMsg = ""; s.statusMsg = ""; this._render();
        try {
          const res = await this.requestPayoutFn({ method, wiseEmail });
          s.earningsBalanceUsd = Number(res.data?.earningsBalanceUsd ?? 0);
          s.statusMsg = `Payout submitted (${res.data?.status || "queued"}) for $${Number(res.data?.amountUsd || 0).toFixed(2)}.`;
          soundEngine.playCorrect(1);
        } catch (err) {
          s.errorMsg = err.message || "Payout request failed.";
          soundEngine.playGentleMiss();
        }
        s.saving = false;
        this._render();
      };
    }
    const connBtn = box.querySelector("#wmConnectSetupBtn");
    if (connBtn) {
      connBtn.onclick = async () => {
        s.saving = true; s.errorMsg = ""; this._render();
        try {
          const res = await this.connectOnboardingFn({ origin: window.location.origin });
          if (res.data?.onboardingUrl) window.location.href = res.data.onboardingUrl;
        } catch (err) {
          s.errorMsg = err.message || "Connect setup unavailable.";
        }
        s.saving = false;
        this._render();
      };
    }
  }

  _bindHistoryEvents(box) {
    const toggleBtn = box.querySelector("#wmToggleDetailedUsageBtn");
    if (toggleBtn) {
      toggleBtn.onclick = () => {
        soundEngine.playTap();
        this.state.showDetailedUsage = !this.state.showDetailedUsage;
        this._render();
      };
    }
    const closeBtn = box.querySelector("#wmRequestClosureBtn");
    if (closeBtn) {
      closeBtn.onclick = async () => {
        if (!window.confirm("Schedule account closure with a 30-day grace period? Classroom tokens are revoked immediately; eternalised community lessons remain anonymously attributed.")) return;
        const s = this.state;
        s.saving = true; s.errorMsg = ""; this._render();
        try {
          const res = await this.requestClosureFn({ reason: "user_requested" });
          s.statusMsg = `Closure scheduled (${res.data?.graceDays || 30}-day grace window). You can cancel before final purge.`;
        } catch (err) {
          s.errorMsg = err.message || "Could not schedule account closure.";
        }
        s.saving = false;
        this._render();
      };
    }
  }

  _renderHistoryTab(cur) {
    const allRows = this.state.recentActivity || [];
    const creditRows = allRows.filter((r) => Number(r.amountUsd || 0) >= 0);
    const usageCount = allRows.length - creditRows.length;
    const rows = this.state.showDetailedUsage ? allRows : creditRows;

    const listHtml = !rows.length
      ? `<div class="py-6 text-center text-sm text-slate-300">
           ${usageCount > 0
             ? "No recent top-ups recorded in this window. Use the button below if you'd like to inspect itemized lesson &amp; usage expenses."
             : "No wallet transactions recorded yet."}
         </div>`
      : `<div class="space-y-2 max-h-[260px] overflow-y-auto pr-1">
          ${rows.map((r) => {
            const isCredit = Number(r.amountUsd || 0) >= 0;
            const dateStr = r.createdMs ? new Date(r.createdMs).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
            const amtText = `${isCredit ? "+" : "-"}${formatMoneyFromUsd(Math.abs(r.amountUsd), cur, { showCodeIfUsd: false })}`;
            const friendlyLabel = formatOperationLabel(r.operation);
            return `
              <div class="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-slate-950/55 border border-white/15 text-xs">
                <div class="min-w-0">
                  <div class="font-semibold text-white truncate">${esc(friendlyLabel)}</div>
                  <div class="text-[11px] text-slate-400">${esc(dateStr)} · ${esc(r.status || "settled")}</div>
                </div>
                <div class="font-bold shrink-0 ${isCredit ? "text-emerald-300" : "text-slate-200"}">${esc(amtText)}</div>
              </div>
            `;
          }).join("")}
        </div>`;

    const breakdownToggleHtml = usageCount > 0
      ? `<div class="flex justify-center">
           <button id="wmToggleDetailedUsageBtn" type="button" class="px-4 py-1.5 rounded-full text-xs font-semibold bg-white/5 hover:bg-white/10 border border-white/15 text-sky-200 transition">
             ${this.state.showDetailedUsage ? "Hide itemized usage breakdown" : `Show itemized usage breakdown (${usageCount})`}
           </button>
         </div>`
      : "";

    return `
      <div class="space-y-3">
        ${listHtml}
        ${breakdownToggleHtml}
        <details class="rounded-2xl border border-rose-400/20 bg-rose-950/20 p-3 text-xs">
          <summary class="cursor-pointer font-semibold text-rose-200/90">Account Closure &amp; <abbr title="General Data Protection Regulation — EU/UK data privacy law giving you the right to have your personal data permanently erased" class="underline decoration-dotted underline-offset-2 cursor-help">GDPR</abbr> Data Lifecycle</summary>
          <p class="mt-2 text-slate-300 leading-relaxed">
            Closing your account revokes Classroom tokens immediately and starts a 30-day grace window before permanent <abbr title="General Data Protection Regulation — permanent removal of your personal profile and private lessons" class="underline decoration-dotted underline-offset-2 cursor-help">GDPR</abbr> erasure (tax ledgers are retained anonymously for 6 years; eternalised community lessons remain credited to Community Educator).
          </p>
          <button id="wmRequestClosureBtn" type="button" class="mt-3 px-4 py-1.5 rounded-full border border-rose-400/45 bg-rose-500/20 text-rose-100 font-semibold hover:bg-rose-500/30">
            Schedule 30-Day Account Closure
          </button>
        </details>
      </div>
    `;
  }

  _bindTopUpEvents(box, cur) {
    const s = this.state;
    box.querySelectorAll("[data-preset]").forEach((b) => {
      b.onclick = () => {
        soundEngine.playTap();
        const exactUsd = Number(b.dataset.presetUsd || b.dataset.preset);
        const exactLocal = Number(b.dataset.presetLocal || exactUsd);
        s.selectedTopUpUsd = exactUsd;
        s.selectedLocalAmount = exactLocal;
        s.errorMsg = "";
        this._render();
      };
    });
    const customInput = box.querySelector("#wmCustomAmount");
    if (customInput) {
      const syncLivePreview = (commitRerender = false) => {
        const localVal = Number(customInput.value);
        if (!Number.isFinite(localVal) || localVal <= 0) return;
        const asUsd = Number(displayToUsd(localVal, cur).toFixed(2));
        const liveBox = box.querySelector("#wmLiveCalcBox");
        const payBtn = box.querySelector("#wmProceedStripeBtn");
        if (asUsd >= 1 && asUsd <= 1.49) {
          s.errorMsg = "";
          s.selectedTopUpUsd = asUsd;
          s.selectedLocalAmount = localVal;
          const clones = Math.max(4, Math.floor(asUsd / 0.25));
          if (liveBox) {
            liveBox.innerHTML = `<div>Unlocks <strong class="text-teal-300">${clones} tailored Free Library clones</strong> + free <strong class="text-sky-300">PDF, Eco PDF, PPTX &amp; Slides</strong></div><div class="text-[11px] text-slate-400">Exact wallet credit: <strong class="text-amber-200">$${asUsd.toFixed(2)} USD</strong> (vocab locked to cached library words)</div>`;
          }
          if (payBtn) payBtn.textContent = `Get $1 Library Clone Pass (${formatLocalAmount(localVal, cur)}) →`;
        } else if (asUsd < 3) {
          if (commitRerender) {
            s.errorMsg = "Choose the $1.00 Clone Pass or $3.00+ for unrestricted Full Studio access.";
            s.selectedTopUpUsd = 3;
            s.selectedLocalAmount = cur === "USD" ? 3 : roundUpWholesomeLocal(usdToDisplay(3, cur), cur);
          } else if (liveBox) {
            liveBox.innerHTML = `<div class="text-rose-300">Choose Clone Pass (~$1) or $3+ equiv. for Full Studio.</div>`;
          }
        } else {
          s.errorMsg = "";
          s.selectedTopUpUsd = asUsd;
          s.selectedLocalAmount = localVal;
          let bonus = 0;
          if (asUsd >= 25) bonus = Number(Math.min(125, asUsd * 0.25).toFixed(2));
          else if (asUsd >= 10) bonus = s.welcomeBonusAvailable ? 3.0 : Number((asUsd * 0.15).toFixed(2));
          else if (asUsd >= 5) bonus = Number((asUsd * 0.05).toFixed(2));
          const tot = Number((asUsd + bonus).toFixed(2));
          const estF = Math.max(1, Math.floor(tot / 0.85));
          const estC = Math.max(4, Math.floor(tot / 0.15));
          if (liveBox) {
            liveBox.innerHTML = `<div>Builds approx. <strong class="text-emerald-300">${estF} new lessons</strong> or <strong class="text-sky-300">${estC} CEFR clones</strong></div><div class="text-[11px] text-slate-300">Total wallet credit: <strong class="text-amber-200">$${tot.toFixed(2)} USD</strong>${bonus > 0 ? ` <span class="text-emerald-300">(includes +$${bonus.toFixed(2)} bonus!)</span>` : ""}</div>`;
          }
          if (payBtn) payBtn.textContent = `Continue to Secure Stripe Checkout (${formatLocalAmount(localVal, cur)}) →`;
        }
        if (commitRerender) this._render();
      };
      customInput.oninput = () => syncLivePreview(false);
      customInput.onchange = () => syncLivePreview(true);
    }
    const saveCardChk = box.querySelector("#wmSaveCardChk");
    if (saveCardChk) {
      saveCardChk.onchange = () => {
        s.saveCardForAutoTopUp = Boolean(saveCardChk.checked);
      };
    }
    const btn = box.querySelector("#wmProceedStripeBtn");
    if (btn) {
      btn.onclick = async () => {
        soundEngine.ensureContext();
        soundEngine.playTap();
        if (s.selectedTopUpUsd < s.minTopUpUsd) {
          s.errorMsg = `Minimum top-up is ${formatMoneyFromUsd(s.minTopUpUsd, cur)}.`;
          this._render();
          return;
        }
        s.redirecting = true;
        s.errorMsg = "";
        s.statusMsg = "";
        this._render();
        try {
          const res = await this.createCheckoutFn({
            amountUsd: s.selectedTopUpUsd,
            chargeAmountLocal: cur !== "USD" && s.selectedLocalAmount ? s.selectedLocalAmount : undefined,
            displayCurrency: cur,
            saveCardForAutoTopUp: s.saveCardForAutoTopUp,
            origin: window.location.origin,
            returnPath: window.location.pathname
          });
          if (res.data?.checkoutUrl) {
            window.location.href = res.data.checkoutUrl;
          } else {
            throw new Error("Stripe Checkout URL was not returned.");
          }
        } catch (err) {
          s.redirecting = false;
          s.errorMsg = err.message || "Could not start Stripe Checkout.";
          soundEngine.playGentleMiss();
          this._render();
        }
      };
    }
  }

  _bindRulesEvents(box, cur) {
    const s = this.state;
    box.querySelectorAll('input[name="wmAutoMode"]').forEach((r) => {
      r.onchange = () => {
        soundEngine.playTap();
        s.autoTopUp.mode = r.value;
        this._render();
      };
    });
    const setupCardBtn = box.querySelector("#wmSetupCardBtn");
    if (setupCardBtn) {
      setupCardBtn.onclick = async () => {
        soundEngine.ensureContext();
        soundEngine.playTap();
        s.redirecting = true;
        s.errorMsg = "";
        s.statusMsg = "";
        this._render();
        try {
          const res = await this.createCardSetupFn({
            displayCurrency: cur,
            origin: window.location.origin,
            returnPath: window.location.pathname
          });
          if (res.data?.setupUrl) {
            window.location.href = res.data.setupUrl;
          } else {
            throw new Error("Stripe Card Setup URL was not returned.");
          }
        } catch (err) {
          s.redirecting = false;
          s.errorMsg = err.message || "Could not open Stripe card setup.";
          soundEngine.playGentleMiss();
          this._render();
        }
      };
    }
    const saveBtn = box.querySelector("#wmSaveRulesBtn");
    if (saveBtn) {
      saveBtn.onclick = async () => {
        soundEngine.ensureContext();
        const a = { ...s.autoTopUp };
        if (a.mode !== "manual") {
          const thrLocal = Number(box.querySelector("#wmThresholdInput")?.value);
          const amtLocal = Number(box.querySelector("#wmTopUpAmtInput")?.value);
          a.thresholdUsd = Math.max(1, Number(displayToUsd(thrLocal, cur).toFixed(2)));
          a.topUpAmountUsd = Math.max(10, Number(displayToUsd(amtLocal, cur).toFixed(2)));
          const capEl = box.querySelector("#wmCapInput");
          if (capEl) a.monthlyCapCount = Math.max(1, Math.min(10, Number(capEl.value) || 2));
          const dayEl = box.querySelector("#wmDayInput");
          if (dayEl) a.dayOfMonth = Math.max(1, Math.min(28, Number(dayEl.value) || 1));
          a.requireApprovalBeforeCharge = Boolean(box.querySelector("#wmApprovalCheck")?.checked);
        }
        s.saving = true;
        s.errorMsg = "";
        s.statusMsg = "";
        this._render();
        try {
          await this.updatePrefsFn({ displayCurrency: cur, autoTopUp: a });
          s.autoTopUp = a;
          s.saving = false;
          s.statusMsg = "Top-Up preferences saved cleanly!";
          soundEngine.playCorrect(1);
          this._notifyParent();
        } catch (err) {
          s.saving = false;
          s.errorMsg = err.message || "Could not save preferences.";
          soundEngine.playGentleMiss();
        }
        this._render();
      };
    }
  }
}
