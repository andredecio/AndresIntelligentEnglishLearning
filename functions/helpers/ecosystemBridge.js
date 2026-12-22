// functions/helpers/ecosystemBridge.js
// Fail-open Server Ecosystem Bridge strictly conforming to events/v1 and ops/v1 contracts.
// Hard timeout <= 2500ms; defaults gracefully to true/ok when offline or unconfigured.

import crypto from "crypto";

export const DEFAULT_SERVER_FLAGS = {
  wordClearingEnabled: true,
  placementTestEnabled: true,
  starterLibraryEnabled: true,
  referralsEnabled: true,
  magazineExportsEnabled: true,
  classroomOfflineSyncEnabled: true
};

const BRIDGE_TIMEOUT_MS = 2200;

const VALID_EVENT_NAMES = new Set([
  "placement_completed",
  "teacher_signed_up",
  "showcase_or_clone_opened",
  "showcase_opened",
  "first_classroom_push",
  "first_wallet_topup",
  "referral_converted",
  "lesson_created",
  "unsubscribed"
]);

export function buildEventsV1Envelope({
  eventId = null,
  eventName = "lesson_created",
  occurredAt = new Date().toISOString(),
  actor = {},
  consent = {},
  attribution = null,
  payload = {}
} = {}) {
  const safeName = VALID_EVENT_NAMES.has(eventName) ? eventName : "lesson_created";
  const safeConsent = {
    emailMarketing: Boolean(consent.emailMarketing),
    messaging: Boolean(consent.messaging),
    adRetargeting: Boolean(consent.adRetargeting),
    ...(consent.consentedAt ? { consentedAt: String(consent.consentedAt) } : {}),
    ...(consent.source ? { source: String(consent.source).slice(0, 128) } : {})
  };
  const fallbackHash = crypto
    .createHash("sha256")
    .update(String(actor.emailHash || actor.uid || "anonymous@ai-learning.local"))
    .digest("hex");
  const emailHash = /^[a-f0-9]{64}$/.test(String(actor.emailHash || ""))
    ? String(actor.emailHash)
    : fallbackHash;

  const safeActor = {
    emailHash,
    ...(actor.uid ? { uid: String(actor.uid).slice(0, 128) } : {}),
    ...(actor.email && (safeConsent.emailMarketing || safeName === "unsubscribed")
      ? { email: String(actor.email).slice(0, 254) }
      : {}),
    ...(actor.displayName ? { displayName: String(actor.displayName).slice(0, 120) } : {}),
    ...(actor.country && String(actor.country).length >= 2 ? { country: String(actor.country).slice(0, 8) } : {}),
    ...(actor.uiLanguage && String(actor.uiLanguage).length >= 2 ? { uiLanguage: String(actor.uiLanguage).slice(0, 16) } : {}),
    ...(actor.role ? { role: actor.role } : {}),
    ...(actor.learnerGroup ? { learnerGroup: actor.learnerGroup } : {})
  };

  const envelope = {
    eventId: String(eventId || `ev_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`).replace(/[^a-zA-Z0-9._:-]/g, "_").slice(0, 128),
    schemaVersion: "events/v1",
    tenantId: "ai-learning",
    eventName: safeName,
    occurredAt: String(occurredAt || new Date().toISOString()),
    actor: safeActor,
    consent: safeConsent,
    payload: payload && typeof payload === "object" ? payload : {}
  };

  if (attribution && typeof attribution === "object") {
    envelope.attribution = {
      ...(attribution.utmSource ? { utmSource: String(attribution.utmSource).slice(0, 128) } : {}),
      ...(attribution.utmMedium ? { utmMedium: String(attribution.utmMedium).slice(0, 128) } : {}),
      ...(attribution.utmCampaign ? { utmCampaign: String(attribution.utmCampaign).slice(0, 128) } : {}),
      ...(attribution.refCode ? { refCode: String(attribution.refCode).slice(0, 64) } : {}),
      ...(attribution.creatorTier ? { creatorTier: attribution.creatorTier } : {})
    };
  }
  return envelope;
}

export function buildOpsV1IncidentPayload({
  appVersion = "v1.0.0",
  category = "backend_incident",
  route = "/functions/asia-east2",
  locale = "en-GB",
  message = "Operational event",
  severityHint = "P2",
  surface = "functions",
  stackFingerprint = null
} = {}) {
  return {
    schemaVersion: "ops/v1",
    tenantId: "ai-learning",
    appVersion: String(appVersion || "v1.0.0").slice(0, 64),
    category: String(category || "backend_incident").slice(0, 64),
    route: String(route || "/functions/asia-east2").slice(0, 256),
    deviceProfile: {
      platform: "cloud-functions",
      viewport: "server",
      coarsePointer: false,
      userAgentShort: `node-${process.version || "22"}`
    },
    locale: String(locale || "en-GB").slice(0, 32),
    message: String(message || "Operational event").slice(0, 2000),
    severityHint: ["P0", "P1", "P2", "P3"].includes(severityHint) ? severityHint : "P2",
    surface: String(surface || "functions").slice(0, 64),
    stackFingerprint: stackFingerprint ? String(stackFingerprint).slice(0, 128) : null
  };
}

async function postJsonFailOpen(url, body, fetchImpl = fetch) {
  if (!url || typeof fetchImpl !== "function") return { ok: false, skipped: true };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), BRIDGE_TIMEOUT_MS);
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    clearTimeout(timer);
    return { ok: Boolean(res?.ok), status: res?.status || 0 };
  } catch (_) {
    return { ok: false, failedOpen: true };
  }
}

export async function emitEcosystemEvent(eventName, details = {}, { fetchImpl = fetch } = {}) {
  const endpoint = String(process.env.ECOSYSTEM_EVENTS_URL || "").trim();
  const envelope = buildEventsV1Envelope({
    eventName,
    ...(details && typeof details === "object" && ("actor" in details || "consent" in details)
      ? details
      : { payload: details })
  });
  return postJsonFailOpen(endpoint, envelope, fetchImpl);
}

export async function reportEcosystemOps(category, details = {}, { fetchImpl = fetch } = {}) {
  const endpoint = String(process.env.ECOSYSTEM_OPS_URL || "").trim();
  const body = buildOpsV1IncidentPayload({
    category,
    message: typeof details === "string" ? details : (details?.message || JSON.stringify(details || {})),
    severityHint: details?.severityHint || "P2",
    route: details?.route || "/functions/asia-east2",
    surface: details?.surface || "functions"
  });
  return postJsonFailOpen(endpoint, body, fetchImpl);
}

export async function fetchServerRuntimeFlags({ fetchImpl = fetch } = {}) {
  const url = String(
    process.env.ECOSYSTEM_RUNTIME_FLAGS_URL ||
    "https://enduring-victor-460703-a2.web.app/assets/cdn/runtime-flags.json"
  ).trim();
  if (!url || typeof fetchImpl !== "function") return { ...DEFAULT_SERVER_FLAGS };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), BRIDGE_TIMEOUT_MS);
    const res = await fetchImpl(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res?.ok) return { ...DEFAULT_SERVER_FLAGS };
    const json = await res.json();
    return { ...DEFAULT_SERVER_FLAGS, ...(json?.flags || json || {}) };
  } catch (_) {
    return { ...DEFAULT_SERVER_FLAGS };
  }
}
