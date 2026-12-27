// public/js/brandEyeBlink.js
// True photorealistic 20-frame macro eye blink (GPU-composited WebP sprite strip + 3-stage browser favicon).
// - Zero idle CPU (no continuous CSS animations, no rAF loops, zero <video> decoders)
// - Composite-only transform steps(19, end) runs solely during the ~580ms blink
// - Honors prefers-reduced-motion and pauses automatically while tab is hidden
// - Blinks on click, once ~7s after load, and 1-2 times naturally every ~9-11 minutes
(function initBrandEyeBlink() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.__aiLearningEyeBlinkInit) return;
  window.__aiLearningEyeBlinkInit = true;

  const OPEN_EYE_URL = "/assets/brand/eye-open.webp?v=eye5";
  const STRIP_EYE_URL = "/assets/brand/eye-blink-strip.webp?v=eye5";
  const FAVICON_OPEN_URL = "/assets/brand/favicon-open-32.png?v=eye5";
  const FAVICON_HALF_URL = "/assets/brand/favicon-half-32.png?v=eye5";
  const FAVICON_CLOSED_URL = "/assets/brand/favicon-closed-32.png?v=eye5";
  const FRAME_COUNT = 20;
  const BLINK_DURATION_MS = 580;

  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  const isReducedMotion = () => Boolean(reducedMotionQuery && reducedMotionQuery.matches);

  const timers = new Set();
  function schedule(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  }
  function clearAllTimers() {
    for (const id of timers) clearTimeout(id);
    timers.clear();
  }

  function ensureFaviconLink() {
    let link = document.querySelector('link[rel="icon"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      link.type = "image/png";
      document.head.appendChild(link);
    }
    return link;
  }

  let assetsPreloaded = false;
  let stripReady = false;
  function preloadBlinkAssets() {
    if (assetsPreloaded) return;
    assetsPreloaded = true;
    const stripIm = new Image();
    stripIm.decoding = "async";
    stripIm.onload = () => { stripReady = true; };
    stripIm.src = STRIP_EYE_URL;
    if (typeof stripIm.decode === "function") {
      stripIm.decode().then(() => { stripReady = true; }).catch(() => {});
    }
    [FAVICON_OPEN_URL, FAVICON_HALF_URL, FAVICON_CLOSED_URL].forEach((u) => {
      const im = new Image();
      im.decoding = "async";
      im.src = u;
    });
  }

  const eyeRigList = [];

  function upgradeEyeElement(img) {
    if (!img || img.dataset.eyeRigged === "1") return;
    img.dataset.eyeRigged = "1";

    const parent = img.parentNode;
    if (!parent) return;

    const origClasses = (img.className || "").trim();
    const isInsideLink = Boolean(img.closest("a"));
    const isCenteredBlock = /\bmx-auto\b/.test(origClasses);

    const wrap = document.createElement("span");
    wrap.className = origClasses
      ? `${origClasses} ai-eye-blink-wrap`
      : "ai-eye-blink-wrap";
    wrap.style.position = "relative";
    wrap.style.overflow = "hidden";
    wrap.style.display = isCenteredBlock ? "block" : "inline-block";
    wrap.style.verticalAlign = "middle";
    wrap.style.userSelect = "none";
    wrap.style.webkitUserSelect = "none";

    if (!origClasses) {
      wrap.style.width = "40px";
      wrap.style.height = "40px";
      wrap.style.borderRadius = "11px";
      wrap.style.border = "1px solid rgba(125, 211, 252, 0.35)";
      wrap.style.flexShrink = "0";
    }

    if (!isInsideLink) {
      wrap.style.cursor = "pointer";
      if (!img.title) wrap.title = "AI Learning";
    }

    // Layer 1: Crisp static resting open eye (11KB WebP)
    img.className = "";
    img.src = OPEN_EYE_URL;
    img.style.width = "100%";
    img.style.height = "100%";
    img.style.objectFit = "cover";
    img.style.display = "block";
    img.style.border = "none";
    img.style.borderRadius = "0";
    img.style.boxShadow = "none";

    // Layer 2: 20-frame horizontal photorealistic blink sprite strip (GPU-composited translateX)
    const stripImg = document.createElement("img");
    stripImg.src = STRIP_EYE_URL;
    stripImg.alt = "";
    stripImg.setAttribute("aria-hidden", "true");
    stripImg.decoding = "async";
    stripImg.draggable = false;
    stripImg.style.position = "absolute";
    stripImg.style.top = "0";
    stripImg.style.left = "0";
    stripImg.style.width = `${FRAME_COUNT * 100}%`;
    stripImg.style.maxWidth = "none";
    stripImg.style.height = "100%";
    stripImg.style.display = "block";
    stripImg.style.pointerEvents = "none";
    stripImg.style.border = "none";
    stripImg.style.borderRadius = "0";
    stripImg.style.opacity = "0";
    stripImg.style.transform = "translateX(0%)";
    stripImg.style.willChange = "transform";

    parent.insertBefore(wrap, img);
    wrap.appendChild(img);
    wrap.appendChild(stripImg);

    const rig = { wrap, baseImg: img, stripImg };
    eyeRigList.push(rig);

    wrap.addEventListener("click", () => {
      if (isReducedMotion()) return;
      preloadBlinkAssets();
      animateSingleBlink();
    });
  }

  function upgradeAllEyes() {
    const imgs = Array.from(
      document.querySelectorAll('img[src*="android-chrome-"], img[src*="eye-open.webp"]')
    );
    imgs.forEach(upgradeEyeElement);
  }

  function resetAllEyesOpen() {
    for (const rig of eyeRigList) {
      rig.stripImg.style.opacity = "0";
      rig.stripImg.style.transform = "translateX(0%)";
    }
    try {
      ensureFaviconLink().href = FAVICON_OPEN_URL;
    } catch (_) {}
  }

  let isBlinking = false;
  function animateSingleBlink(onDone) {
    if (document.hidden || isReducedMotion()) {
      resetAllEyesOpen();
      isBlinking = false;
      if (onDone) onDone();
      return;
    }
    if (isBlinking) {
      if (onDone) onDone();
      return;
    }
    if (!stripReady && !eyeRigList.some((r) => r.stripImg.complete && r.stripImg.naturalWidth > 0)) {
      preloadBlinkAssets();
      if (onDone) onDone();
      return;
    }

    isBlinking = true;
    const endShiftPct = -((FRAME_COUNT - 1) / FRAME_COUNT) * 100; // -95% for 20 frames

    // 1. Play real 20-frame photorealistic blink on every brand eye via GPU steps()
    for (const rig of eyeRigList) {
      rig.stripImg.style.opacity = "1";
      if (typeof rig.stripImg.animate === "function") {
        const anim = rig.stripImg.animate(
          [
            { transform: "translateX(0%)" },
            { transform: `translateX(${endShiftPct}%)` }
          ],
          {
            duration: BLINK_DURATION_MS,
            easing: `steps(${FRAME_COUNT - 1}, end)`,
            fill: "forwards"
          }
        );
        anim.onfinish = () => {
          rig.stripImg.style.opacity = "0";
          rig.stripImg.style.transform = "translateX(0%)";
          try { anim.cancel(); } catch (_) {}
        };
      } else {
        // Fallback for older browsers without Web Animations API
        let frame = 0;
        const stepMs = Math.round(BLINK_DURATION_MS / FRAME_COUNT);
        const tick = () => {
          if (frame >= FRAME_COUNT) {
            rig.stripImg.style.opacity = "0";
            rig.stripImg.style.transform = "translateX(0%)";
            return;
          }
          rig.stripImg.style.transform = `translateX(${-(frame / FRAME_COUNT) * 100}%)`;
          frame++;
          schedule(tick, stepMs);
        };
        tick();
      }
    }

    // 2. Sync photorealistic 3-stage browser tab favicon (open -> half -> closed -> half -> open)
    try {
      const fav = ensureFaviconLink();
      fav.href = FAVICON_HALF_URL;
      schedule(() => { if (!document.hidden) fav.href = FAVICON_CLOSED_URL; }, 125);
      schedule(() => { if (!document.hidden) fav.href = FAVICON_HALF_URL; }, 340);
      schedule(() => { fav.href = FAVICON_OPEN_URL; }, 480);
    } catch (_) {}

    schedule(() => {
      resetAllEyesOpen();
      isBlinking = false;
      if (onDone) onDone();
    }, BLINK_DURATION_MS + 35);
  }

  function triggerBlinkSequence({ allowDouble = true } = {}) {
    if (document.hidden || isReducedMotion()) {
      scheduleNextRegularBlink();
      return;
    }
    const doDouble = allowDouble && Math.random() < 0.5;
    animateSingleBlink(() => {
      if (doDouble && !document.hidden && !isReducedMotion()) {
        schedule(() => {
          animateSingleBlink(() => scheduleNextRegularBlink());
        }, 240);
      } else {
        scheduleNextRegularBlink();
      }
    });
  }

  function scheduleNextRegularBlink() {
    clearAllTimers();
    if (isReducedMotion()) return;
    // Naturally randomized around 10 minutes (9 to 11 minutes)
    const delayMs = 540000 + Math.floor(Math.random() * 120000);
    schedule(() => triggerBlinkSequence({ allowDouble: true }), delayMs);
  }

  function boot() {
    try {
      ensureFaviconLink().href = FAVICON_OPEN_URL;
    } catch (_) {}
    upgradeAllEyes();

    if (isReducedMotion()) return;
    preloadBlinkAssets();

    // Gentle hello blink ~7s after load, then 1 or 2 natural blinks every ~9-11 minutes
    schedule(() => triggerBlinkSequence({ allowDouble: false }), 7000);

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        isBlinking = false;
        resetAllEyesOpen();
        clearAllTimers();
      } else if (!isReducedMotion()) {
        scheduleNextRegularBlink();
      }
    });

    window.addEventListener("pagehide", () => {
      clearAllTimers();
      isBlinking = false;
      resetAllEyesOpen();
    });
  }

  function triggerBrandEyeBlink({ count = 2 } = {}) {
    upgradeAllEyes();
    if (document.hidden || isReducedMotion()) return;
    preloadBlinkAssets();
    const total = Math.max(1, Math.min(3, Number(count) || 1));
    const runNext = (remaining) => {
      if (remaining <= 0 || document.hidden || isReducedMotion()) return;
      animateSingleBlink(() => {
        if (remaining > 1) {
          schedule(() => runNext(remaining - 1), 240);
        }
      });
    };
    if (stripReady) {
      runNext(total);
    } else {
      schedule(() => runNext(total), 180);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
  window.initBrandEyeBlink = boot;
  window.triggerBrandEyeBlink = triggerBrandEyeBlink;
})();
