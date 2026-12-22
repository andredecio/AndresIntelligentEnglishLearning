// public/js/telemetryBridge.js
// Fail-open Client Telemetry, PME Ops SDK & Runtime Flag Bridge strictly conforming to events/v1 & ops/v1 contracts.

import { initPmeClient } from "./pme-client.js";

export const DEFAULT_RUNTIME_FLAGS = {
  wordClearingEnabled: true,
  placementTestEnabled: true,
  starterLibraryEnabled: true,
  referralsEnabled: true,
  magazineExportsEnabled: true,
  classroomOfflineSyncEnabled: true
};

const TELEMETRY_TIMEOUT_MS = 2200;
const ANON_ZERO_HASH = "0".repeat(64);
const VALID_CLIENT_EVENTS = new Set([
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

export function resolveRuntimeFlagState(flagsObj, key, defaultVal = true) {
  if (!flagsObj || typeof flagsObj !== "object") return defaultVal;
  if (typeof flagsObj[key] === "boolean") return flagsObj[key];
  return defaultVal;
}

export async function getRuntimeFlags({
  endpoint = "/assets/cdn/runtime-flags.json",
  timeoutMs = TELEMETRY_TIMEOUT_MS,
  fetchImpl = typeof fetch === "function" ? fetch : null
} = {}) {
  if (!fetchImpl) return { ...DEFAULT_RUNTIME_FLAGS };
  try {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), Math.min(2500, timeoutMs)) : null;
    const res = await fetchImpl(endpoint, ctrl ? { signal: ctrl.signal, cache: "no-cache" } : undefined);
    if (timer) clearTimeout(timer);
    if (!res?.ok) return { ...DEFAULT_RUNTIME_FLAGS };
    const json = await res.json();
    return { ...DEFAULT_RUNTIME_FLAGS, ...(json?.flags || json || {}) };
  } catch (_) {
    return { ...DEFAULT_RUNTIME_FLAGS };
  }
}

export function applyFlagDrivenVisibility(flags = DEFAULT_RUNTIME_FLAGS, doc = typeof document !== "undefined" ? document : null) {
  if (!doc) return;
  doc.querySelectorAll("[data-feature-flag]").forEach((el) => {
    const flagKey = el.getAttribute("data-feature-flag");
    const enabled = resolveRuntimeFlagState(flags, flagKey, true);
    if (!enabled) el.classList.add("hidden");
    else el.classList.remove("hidden");
  });
}

export function buildClientEventsV1Envelope(eventName, payload = {}, opts = {}) {
  const safeName = VALID_CLIENT_EVENTS.has(eventName) ? eventName : "showcase_or_clone_opened";
  const emailMarketing = Boolean(opts.consent?.emailMarketing);
  const emailHash = /^[a-f0-9]{64}$/.test(String(opts.actor?.emailHash || ""))
    ? String(opts.actor.emailHash)
    : ANON_ZERO_HASH;

  return {
    eventId: String(opts.eventId || `ev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`).replace(/[^a-zA-Z0-9._:-]/g, "_").slice(0, 128),
    schemaVersion: "events/v1",
    tenantId: "ai-learning",
    eventName: safeName,
    occurredAt: new Date().toISOString(),
    actor: {
      emailHash,
      ...(opts.actor?.uid ? { uid: String(opts.actor.uid).slice(0, 128) } : {}),
      ...(opts.actor?.email && (emailMarketing || safeName === "unsubscribed") ? { email: String(opts.actor.email).slice(0, 254) } : {})
    },
    consent: {
      emailMarketing,
      messaging: Boolean(opts.consent?.messaging),
      adRetargeting: Boolean(opts.consent?.adRetargeting)
    },
    payload: payload && typeof payload === "object" ? payload : {}
  };
}

export function buildClientOpsV1Incident({ category = "client_error", message = "", severityHint = "P2" } = {}) {
  const route = typeof window !== "undefined" ? String(window.location.pathname || "/") : "/";
  const locale = typeof navigator !== "undefined" ? String(navigator.language || "en-GB") : "en-GB";
  const coarsePointer = typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? Boolean(window.matchMedia("(pointer: coarse)").matches)
    : false;
  const viewport = typeof window !== "undefined" ? `${window.innerWidth || 0}x${window.innerHeight || 0}` : "0x0";
  return {
    schemaVersion: "ops/v1",
    tenantId: "ai-learning",
    appVersion: "v1.0.0",
    category: String(category || "client_error").slice(0, 64),
    route: route.slice(0, 256) || "/",
    deviceProfile: {
      platform: typeof navigator !== "undefined" ? String(navigator.platform || "web").slice(0, 64) : "web",
      viewport,
      coarsePointer,
      userAgentShort: typeof navigator !== "undefined" ? String(navigator.userAgent || "").slice(0, 160) : "web"
    },
    locale: locale.length >= 2 ? locale.slice(0, 32) : "en-GB",
    message: String(message || "Client notice").slice(0, 2000),
    severityHint: ["P0", "P1", "P2", "P3"].includes(severityHint) ? severityHint : "P2",
    surface: "layer3"
  };
}

export async function emitTelemetryEvent(eventName, payload = {}, {
  endpoint = (typeof window !== "undefined" && window.AI_LEARNING_EVENTS_URL) || "",
  timeoutMs = TELEMETRY_TIMEOUT_MS,
  fetchImpl = typeof fetch === "function" ? fetch : null,
  actor = {},
  consent = {}
} = {}) {
  if (!endpoint || !fetchImpl) return { sent: false, skipped: true };
  try {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), Math.min(2500, timeoutMs)) : null;
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildClientEventsV1Envelope(eventName, payload, { actor, consent })),
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
    if (timer) clearTimeout(timer);
    return { sent: Boolean(res?.ok) };
  } catch (_) {
    return { sent: false, failedOpen: true };
  }
}

export async function reportClientOpsIncident(category, message, {
  endpoint = (typeof window !== "undefined" && window.AI_LEARNING_OPS_URL) || "",
  timeoutMs = TELEMETRY_TIMEOUT_MS,
  fetchImpl = typeof fetch === "function" ? fetch : null,
  severityHint = "P2"
} = {}) {
  if (!endpoint || !fetchImpl) return { sent: false, skipped: true };
  try {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), Math.min(2500, timeoutMs)) : null;
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildClientOpsV1Incident({ category, message, severityHint })),
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
    if (timer) clearTimeout(timer);
    return { sent: Boolean(res?.ok) };
  } catch (_) {
    return { sent: false, failedOpen: true };
  }
}

let _pmeClientSingleton = null;

/**
 * W5-V1 Border Contract 2 Wiring: Initialize fail-safe PME client SDK (<= 15 KB)
 * Guarantees zero uncaught errors and 100% uptime even when PME endpoints are unset or offline.
 */
export function initAiLearningOpsBridge({
  endpoint = (typeof window !== "undefined" && window.AI_LEARNING_OPS_URL) || "",
  reportEndpoint = (typeof window !== "undefined" && window.AI_LEARNING_OPS_REPORT_URL) || "",
  flagsUrl = "/assets/cdn/runtime-flags.json",
  appVersion = "v1.0.0",
  autoHook = true
} = {}) {
  if (_pmeClientSingleton) return _pmeClientSingleton;
  try {
    _pmeClientSingleton = initPmeClient({
      tenantId: "ai-learning",
      appVersion,
      endpoint,
      reportEndpoint,
      flagsUrl,
      autoHook
    });
    if (typeof window !== "undefined") {
      window.__aiLearningPme = _pmeClientSingleton;
    }
    return _pmeClientSingleton;
  } catch (_) {
    return null;
  }
}
