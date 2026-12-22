// public/js/session/welcomeStudioManifest.js
// Locale- & Culture-Aware Reusable Welcome Studio Video Manifest.
// One-time reusable CDN MP4 packs ($0.00 ongoing cost per lesson) with locked-16:9
// live HTML banner overlay coordinates (multi-script & RTL safe via dir="auto").
//
// Adding a new regional cast later (e.g., Thai "wai" greeting, Chinese, South American,
// Japanese, Arabic) is a drop-in entry below with zero changes to the Welcome player.

const STORAGE_KEY_LAST_CLIP = "aiLearning_lastWelcomeClipId";

export const STUDIO_CAST_MANIFEST = {
  // Default Native British English Hosts
  "en-GB": [
    {
      id: "gb-candid-banner-01",
      culture: "en-GB",
      label: "British Studio Hosts — Candid Banner Reveal",
      startPosterUrl: "/assets/studio/welcome_gb_banner_start.webp",
      endPosterUrl: "/assets/studio/welcome_gb_banner_end.webp",
      introVideoUrl: "/assets/studio/welcome_gb_banner_intro.mp4",
      loopVideoUrl: "/assets/studio/welcome_gb_banner_loop.mp4",
      introDurationSec: 6.0,
      revealAtSec: 3.9,
      // Safe inner rectangle inside the matte-gold trim of welcome_gb_banner_end.webp (16:9)
      bannerBox: {
        leftPct: 33.4,
        topPct: 58.2,
        widthPct: 33.2,
        heightPct: 22.4
      }
    }
  ],

  // Ready-to-populate cultural pack slots (automatically blend ~30% native en-GB guest hosts)
  "th-TH": [],
  "zh-CN": [],
  "es-419": [],
  "ja-JP": [],
  "ko-KR": [],
  "ar": []
};

function normalizeCultureTag(raw) {
  if (!raw || typeof raw !== "string") return null;
  const clean = raw.trim().replace("_", "-");
  if (STUDIO_CAST_MANIFEST[clean]) return clean;
  const base = clean.split("-")[0].toLowerCase();
  const match = Object.keys(STUDIO_CAST_MANIFEST).find((k) => k.toLowerCase().startsWith(base));
  return match || null;
}

/**
 * Selects the best studio clip for the student's cultural context while:
 * 1. Supporting optional regional packs (e.g., Thai wai greeting, South American, Chinese)
 * 2. Mixing in native British English hosts (~30% of sessions) when a regional pack is active
 * 3. Avoiding back-to-back repeats whenever multiple clips exist in the pool
 */
export function pickWelcomeStudioClip({ preferredCulture = null, allowNativeGuestMix = true } = {}) {
  const urlCulture = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("culture")
    : null;
  const browserCulture = typeof navigator !== "undefined" ? navigator.language : null;

  const targetCulture =
    normalizeCultureTag(urlCulture) ||
    normalizeCultureTag(preferredCulture) ||
    normalizeCultureTag(browserCulture) ||
    "en-GB";

  const regionalClips = STUDIO_CAST_MANIFEST[targetCulture] || [];
  const nativeClips = STUDIO_CAST_MANIFEST["en-GB"] || [];

  let pool = regionalClips.length ? regionalClips : nativeClips;

  // Occasionally rotate in native British English teachers even when a regional cast is active
  if (regionalClips.length && nativeClips.length && allowNativeGuestMix && targetCulture !== "en-GB") {
    if (Math.random() < 0.30) {
      pool = nativeClips;
    }
  }

  if (!pool.length) return null;
  if (pool.length === 1) return pool[0];

  let lastId = null;
  try {
    lastId = localStorage.getItem(STORAGE_KEY_LAST_CLIP);
  } catch (_) {}

  const candidates = pool.filter((c) => c.id !== lastId);
  const chosen = (candidates.length ? candidates : pool)[Math.floor(Math.random() * (candidates.length || pool.length))];
  try {
    localStorage.setItem(STORAGE_KEY_LAST_CLIP, chosen.id);
  } catch (_) {}
  return chosen;
}
