// public/js/currencyHelper.js
// Lightweight multi-currency formatter & converter backed by Firestore Pricing/ExchangeRates.
// Internal ledger is strictly canonical USD; UI renders in each teacher's preferred currency.

import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-firestore.js";
import { db } from "../firebase-services.js";

export const CURRENCY_META = [
  { code: "USD", label: "USD ($) — US Dollar" },
  { code: "GBP", label: "GBP (£) — British Pound" },
  { code: "EUR", label: "EUR (€) — Euro" },
  { code: "AUD", label: "AUD (A$) — Australian Dollar" },
  { code: "CAD", label: "CAD (C$) — Canadian Dollar" },
  { code: "NZD", label: "NZD (NZ$) — New Zealand Dollar" },
  { code: "SGD", label: "SGD (S$) — Singapore Dollar" },
  { code: "HKD", label: "HKD (HK$) — Hong Kong Dollar" },
  { code: "THB", label: "THB (฿) — Thai Baht" },
  { code: "JPY", label: "JPY (¥) — Japanese Yen" },
  { code: "KRW", label: "KRW (₩) — South Korean Won" },
  { code: "AED", label: "AED — UAE Dirham" },
  { code: "SAR", label: "SAR — Saudi Riyal" },
  { code: "BRL", label: "BRL (R$) — Brazilian Real" },
  { code: "MXN", label: "MXN ($) — Mexican Peso" },
  { code: "INR", label: "INR (₹) — Indian Rupee" }
];

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW"]);

const FALLBACK_RATES = {
  USD: 1.0, GBP: 0.79, EUR: 0.92, AUD: 1.54, CAD: 1.38, NZD: 1.68,
  SGD: 1.35, HKD: 7.82, JPY: 152.0, KRW: 1380.0, THB: 35.0,
  AED: 3.67, SAR: 3.75, BRL: 5.5, MXN: 19.5, INR: 84.0
};

let fxCache = { rates: { ...FALLBACK_RATES }, fxSpreadFactor: 1.015, loaded: false };
let activeDisplayCurrency = (() => {
  try {
    return localStorage.getItem("aiLearning_displayCurrency") || "USD";
  } catch (_) {
    return "USD";
  }
})();

export function getDisplayCurrency() {
  return activeDisplayCurrency || "USD";
}

export function setDisplayCurrencyLocal(code) {
  const clean = String(code || "USD").toUpperCase();
  activeDisplayCurrency = clean;
  try {
    localStorage.setItem("aiLearning_displayCurrency", clean);
  } catch (_) {}
  window.dispatchEvent(new CustomEvent("aiLearning:currencyChanged", { detail: { currency: clean } }));
}

export function hydrateFxCache(fxObj) {
  if (fxObj && fxObj.rates) {
    fxCache = {
      rates: { ...FALLBACK_RATES, ...fxObj.rates },
      fxSpreadFactor: Number(fxObj.fxSpreadFactor ?? 1.015),
      loaded: true
    };
  }
}

export async function ensureFxRatesLoaded() {
  if (fxCache.loaded) return fxCache;
  try {
    const snap = await getDoc(doc(db, "Pricing", "ExchangeRates"));
    if (snap.exists()) {
      hydrateFxCache(snap.data());
    }
  } catch (_) {
    // Keep fallback rates silently
  }
  fxCache.loaded = true;
  return fxCache;
}

export function usdToDisplay(amountUsd, currency = activeDisplayCurrency) {
  const code = String(currency || "USD").toUpperCase();
  const rate = Number(fxCache.rates[code] ?? 1);
  return Number(amountUsd || 0) * rate;
}

export function displayToUsd(amountLocal, currency = activeDisplayCurrency) {
  const code = String(currency || "USD").toUpperCase();
  const rate = Number(fxCache.rates[code] ?? 1);
  return rate > 0 ? Number(amountLocal || 0) / rate : Number(amountLocal || 0);
}

/**
 * Formats a canonical USD amount cleanly in the user's chosen display currency via Intl.NumberFormat.
 */
export function formatMoneyFromUsd(amountUsd, currency = activeDisplayCurrency, { showCodeIfUsd = true } = {}) {
  const code = String(currency || "USD").toUpperCase();
  const localVal = usdToDisplay(amountUsd, code);
  const digits = ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2;
  try {
    const formatted = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    }).format(localVal);
    if (code === "USD" && showCodeIfUsd && !formatted.includes("USD")) {
      return `${formatted} USD`;
    }
    return formatted;
  } catch (_) {
    return `${code} ${localVal.toFixed(digits)}`;
  }
}

/**
 * Snaps a raw converted local preset upward to a clean, wholesome native price point
 * (e.g. THB 35.45 -> 40, THB 106.35 -> 110, JPY 152 -> 160, GBP 0.79 -> 1.00, USD 1 -> 1.00).
 * Under Option B (100% honest crediting), the exact converted USD value of the rounded local
 * figure is credited straight into the user's wallet.
 */
export function roundUpWholesomeLocal(rawLocal, currency = activeDisplayCurrency) {
  const code = String(currency || "USD").toUpperCase();
  const val = Number(rawLocal || 0);
  if (!Number.isFinite(val) || val <= 0) return 1;
  if (code === "USD") return Number(val.toFixed(2));
  if (code === "KRW") return Math.ceil(val / 500) * 500;
  if (code === "JPY") return Math.ceil(val / 50) * 50;
  if (code === "THB" || code === "INR") return Math.ceil(val / 10) * 10;
  if (code === "MXN" || code === "HKD") return Math.ceil(val / 5) * 5;
  if (code === "AED" || code === "SAR" || code === "BRL") return Math.ceil(val);
  // GBP, EUR, AUD, CAD, NZD, SGD -> clean whole currency unit
  return Math.ceil(val);
}

/**
 * Formats an exact already-converted local currency amount (e.g. top-up presets).
 */
export function formatLocalAmount(amountLocal, currency = activeDisplayCurrency) {
  const code = String(currency || "USD").toUpperCase();
  const digits = ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    }).format(Number(amountLocal || 0));
  } catch (_) {
    return `${code} ${Number(amountLocal || 0).toFixed(digits)}`;
  }
}
