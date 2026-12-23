import { getApps, initializeApp } from "firebase-admin/app";
import { REGION } from "../config.js"; 
import { getFirestore } from "firebase-admin/firestore";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";

// ONLY initialize the app if it hasn't been initialized by another file
if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

// Helper function to round to 10 decimal places in pure JavaScript
const roundTo10Decimals = (num) => {
  return Number(num.toFixed(10));
};

/**
 * Triggered whenever the 'Pricing/CostAndProfit' document is updated.
 */
export const recalculateCustomerPrices = onDocumentUpdated({
  document: "Pricing/CostAndProfit",
  region: REGION
}, async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();

  if (!after) return;

  // 1. Check if any base prices (including cached, thinking, lite, image, audio, TTS, search), or calculation factors changed
  const basePriceFields = [
    ["applicationGoogleTokenPrice", "applicationTokenPriceToCustomer"],
    ["inputGoogleTokenPrice", "inputTokenPriceToCustomer"],
    ["cachedInputGoogleTokenPrice", "cachedInputTokenPriceToCustomer"],
    ["outputGoogleTokenPrice", "outputTokenPriceToCustomer"],
    ["thinkingOutputGoogleTokenPrice", "thinkingOutputTokenPriceToCustomer"],
    ["flashLiteInputGoogleTokenPrice", "flashLiteInputTokenPriceToCustomer"],
    ["flashLiteOutputGoogleTokenPrice", "flashLiteOutputTokenPriceToCustomer"],
    ["imageOutputGoogleTokenPrice", "imageOutputTokenPriceToCustomer"],
    ["imageFixedGooglePrice", "imageFixedPriceToCustomer"],
    ["audioInputGoogleTokenPrice", "audioInputTokenPriceToCustomer"],
    ["ttsCharGooglePrice", "ttsCharPriceToCustomer"],
    ["searchGroundingGooglePrice", "searchGroundingPriceToCustomer"],
    ["transcriptLookupGooglePrice", "transcriptLookupPriceToCustomer"]
  ];

  const hasChanged =
    before?.TopUpCostFactor !== after.TopUpCostFactor ||
    before?.MarkUpFactor !== after.MarkUpFactor ||
    before?.currency !== after.currency ||
    basePriceFields.some(([baseKey]) => before?.[baseKey] !== after?.[baseKey]);

  if (!hasChanged) return;

  // 2. Perform USD calculations
  const topUp = Number(after.TopUpCostFactor ?? 1.15);
  const markup = Number(after.MarkUpFactor ?? 1.5);
  const multiplier = topUp * markup;

  const updates = {
    currency: after.currency || "USD"
  };

  for (const [baseKey, customerKey] of basePriceFields) {
    if (after[baseKey] !== undefined && after[baseKey] !== null) {
      updates[customerKey] = roundTo10Decimals(Number(after[baseKey]) * multiplier);
    }
  }

  // 3. Update the calculated customer fields
  await event.data?.after.ref.update(updates);

  console.log("Successfully recalculated and updated USD customer prices in Pricing/CostAndProfit.", Object.keys(updates));
});
