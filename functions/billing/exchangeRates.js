// functions/billing/exchangeRates.js
// Daily lightweight FX rate cache (USD -> major teacher/learner currencies) in Pricing/ExchangeRates
// Costs 1 Firestore write/day ($0.00) and powers multi-currency UI display + Stripe Checkout quotes.

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import fetch from "node-fetch";
import { REGION } from "../config.js";

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

export const SUPPORTED_CURRENCIES = [
  "USD", "GBP", "EUR", "AUD", "CAD", "NZD",
  "SGD", "HKD", "JPY", "KRW", "THB", "AED",
  "SAR", "BRL", "MXN", "INR"
];

export const FALLBACK_USD_RATES = {
  USD: 1.0,
  GBP: 0.79,
  EUR: 0.92,
  AUD: 1.54,
  CAD: 1.38,
  NZD: 1.68,
  SGD: 1.35,
  HKD: 7.82,
  JPY: 152.0,
  KRW: 1380.0,
  THB: 35.0,
  AED: 3.67,
  SAR: 3.75,
  BRL: 5.50,
  MXN: 19.5,
  INR: 84.0
};

export async function fetchAndStoreExchangeRates() {
  const rates = { ...FALLBACK_USD_RATES };
  let source = "fallback";
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", { timeout: 10000 });
    if (res.ok) {
      const json = await res.json();
      if (json?.result === "success" && json?.rates) {
        for (const code of SUPPORTED_CURRENCIES) {
          const val = Number(json.rates[code]);
          if (Number.isFinite(val) && val > 0) {
            rates[code] = Number(val.toFixed(6));
          }
        }
        source = "open.er-api.com";
      }
    }
  } catch (err) {
    console.warn("FX fetch failed, using fallback rates:", err.message);
  }

  const payload = {
    baseCurrency: "USD",
    fxSpreadFactor: 1.015, // 1.5% FX conversion safety spread
    supportedCurrencies: SUPPORTED_CURRENCIES,
    rates,
    source,
    updatedAt: FieldValue.serverTimestamp()
  };

  await db.collection("Pricing").doc("ExchangeRates").set(payload, { merge: true });
  return payload;
}

export const refreshExchangeRates = onSchedule(
  {
    schedule: "0 3 * * *",
    timeZone: "UTC",
    region: REGION,
    memory: "256MiB"
  },
  async () => {
    const out = await fetchAndStoreExchangeRates();
    console.log("Refreshed Pricing/ExchangeRates from", out.source);
  }
);
