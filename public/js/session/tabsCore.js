// public/js/session/tabsCore.js
// Stage 1 (Evocation), Stage 2 (Adaptive Intake), and Stage 3A (Structured Practice, Reading+6-Clips, Listening, Quizzes)

import { soundEngine } from "../soundEngine.js?v=perf16";
import { pickWelcomeStudioClip } from "./welcomeStudioManifest.js?v=studio1";

export function esc(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/**
 * Normalizes a { before, after } blank-fill split so inline underscore/blank markers
 * (e.g. before: "___ are students.", after: "") always move the interactive slot
 * to the exact position of the blank rather than appending it at the end.
 */
export function normalizeBlankSplit(rawBefore, rawAfter) {
  let before = String(rawBefore ?? "");
  let after = String(rawAfter ?? "");
  const BLANK_RE = /_{2,}|\[blank\]/i;

  if (BLANK_RE.test(before)) {
    const idx = before.search(BLANK_RE);
    const matchLen = before.match(BLANK_RE)[0].length;
    const left = before.slice(0, idx);
    const right = before.slice(idx + matchLen);
    const cleanAfter = after.replace(BLANK_RE, "").trim();
    before = left;
    if (right.trim() && cleanAfter) {
      after = `${right.replace(/\s+$/, "")} ${cleanAfter}`;
    } else if (right.trim()) {
      after = right;
    } else {
      after = after.replace(BLANK_RE, "");
    }
  } else if (BLANK_RE.test(after)) {
    const idx = after.search(BLANK_RE);
    const matchLen = after.match(BLANK_RE)[0].length;
    const left = after.slice(0, idx);
    const right = after.slice(idx + matchLen);
    if (before.trim() && left.trim()) {
      before = `${before.replace(/\s+$/, "")} ${left.replace(/^\s+/, "")}`;
    } else if (left.trim()) {
      before = left;
    }
    after = right;
  }

  before = before.replace(/_{2,}/g, "").replace(/^\s+/, "");
  if (before.length && !/\s$/.test(before) && !/["'([{-]$/.test(before)) {
    before = `${before} `;
  }
  after = after.replace(/_{2,}/g, "").replace(/\s+$/, "");
  if (after.length && !/^\s/.test(after) && !/^[.,!?;:'")\]}-]/.test(after)) {
    after = ` ${after}`;
  }
  return { before, after };
}

function shuffleArray(arr) {
  const out = [...(arr || [])];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function formatTransformCue(rawCue) {
  const clean = String(rawCue || "").trim().replace(/[.:\s]+$/, "");
  if (!clean) return "Click the button below to see this sentence transformed";
  if (/^click\b/i.test(clean)) return clean;
  const m = clean.match(/^(?:change|convert|transform|rewrite|turn|make)\s+(?:this\s+sentence\s+|the\s+sentence\s+|it\s+)?(.+)$/i);
  if (m && m[1]) {
    let tail = m[1].trim();
    if (/^(from|to|into|in|as|for)\b/i.test(tail)) {
      return `Click the button below to see this sentence transformed ${tail}`;
    }
    if (/\bto\b/i.test(tail)) {
      return `Click the button below to see this sentence transformed from ${tail}`;
    }
    if (/^(a|an|the)\b/i.test(tail)) {
      return `Click the button below to see this sentence transformed into ${tail}`;
    }
    return `Click the button below to see this sentence transformed to ${tail}`;
  }
  return `Click the button below to see this sentence transformed (${clean})`;
}

const NON_INFLECTING_FUNCTION_WORDS = new Set([
  "a", "an", "the",
  "i", "me", "my", "mine", "myself",
  "you", "your", "yours", "yourself", "yourselves",
  "he", "him", "his", "himself",
  "she", "her", "hers", "herself",
  "it", "its", "itself",
  "we", "us", "our", "ours", "ourselves",
  "they", "them", "their", "theirs", "themselves",
  "this", "that", "these", "those",
  "who", "whom", "whose", "which", "what", "where", "when", "why", "how",
  "here", "there", "now", "then", "today", "tomorrow", "yesterday",
  "in", "on", "at", "to", "for", "of", "with", "by", "from", "up", "down",
  "out", "off", "over", "under", "into", "onto", "about", "after", "before",
  "and", "or", "but", "nor", "so", "yet", "as", "if", "because", "while", "until",
  "not", "no", "yes", "all", "any", "both", "each", "every", "few", "many",
  "much", "more", "most", "some", "such", "own", "same", "than", "too", "very",
  "just", "only", "also", "even", "still", "already", "never", "always", "often",
  "am", "is", "are", "was", "were", "be", "been", "being",
  "do", "does", "did", "have", "has", "had",
  "can", "could", "will", "would", "shall", "should", "may", "might", "must"
]);

export function buildInflectedForms(rawWord) {
  const w = String(rawWord || "").trim().toLowerCase();
  if (!w) return [];
  // Multi-word phrases, short <=2-letter words, or closed-class function words (e.g. "her", "us", "me", "them"):
  // match EXACTLY so "her" never matches "here" and "us" never matches "uses".
  if (w.includes(" ") || w.length <= 2 || NON_INFLECTING_FUNCTION_WORDS.has(w)) {
    return [w];
  }
  const forms = new Set([w]);
  // Plural / 3rd-person singular
  if (/[bcdfghjklmnpqrstvwxyz]y$/.test(w)) {
    const stem = w.slice(0, -1);
    forms.add(stem + "ies");
    forms.add(stem + "ied");
    forms.add(stem + "ier");
    forms.add(stem + "iest");
    forms.add(w + "ing");
  } else {
    if (/(?:s|x|z|ch|sh|o)$/.test(w)) forms.add(w + "es");
    else forms.add(w + "s");

    if (w.endsWith("e") && w.length >= 3) {
      forms.add(w + "d");
      if (!w.endsWith("ee")) forms.add(w.slice(0, -1) + "ing");
      else forms.add(w + "ing");
      if (w.length >= 4) {
        forms.add(w + "r");
        forms.add(w + "st");
      }
    } else {
      forms.add(w + "ed");
      forms.add(w + "ing");
      // Short CVC doubling (e.g. stop -> stopped/stopping, patrol -> patrolled/patrolling)
      if (/^[a-z]*[bcdfghjklmnpqrstvwxyz][aeiou][bcdfgklmnprstz]$/.test(w)) {
        const dbl = w + w[w.length - 1];
        forms.add(dbl + "ed");
        forms.add(dbl + "ing");
        forms.add(dbl + "er");
        forms.add(dbl + "est");
      }
    }
  }
  return Array.from(forms);
}

export function highlightVocabClientSide(text, vocabList) {
  const escaped = esc(text);
  const words = (vocabList || [])
    .map((v) => String(v?.word || "").trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!words.length) return escaped;

  // Map every genuine inflected form strictly to its exact vocabulary base word
  // (exact matches take precedence over inflected forms so overlapping words never collide).
  const formToBase = new Map();
  for (const w of words) {
    formToBase.set(w.toLowerCase(), w);
  }
  for (const w of words) {
    for (const form of buildInflectedForms(w)) {
      if (!formToBase.has(form)) {
        formToBase.set(form, w);
      }
    }
  }

  const allForms = Array.from(formToBase.keys()).sort((a, b) => b.length - a.length);
  const pattern = allForms.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const re = new RegExp(`\\b(${pattern})\\b`, "gi");
  return escaped.replace(re, (match) => {
    const lower = match.toLowerCase();
    const base = formToBase.get(lower);
    if (!base) return match;
    return `<span class="pre-highlighted-vocab" data-vocab="${esc(base)}">${match}</span>`;
  });
}

export function createCoreRenderers(ctx) {
  const { payload, stageEl, bgFx, recordScore, registerCleanup, registerNavInterceptor, refreshNav, celebrateActivityComplete, markDiscoverCompleted, markActivityCompleted, finishExerciseWithReplay } = ctx;
  const vocab = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
  const paragraphs = Array.isArray(payload.Main_Text)
    ? payload.Main_Text
    : String(payload.Main_Text || "").split(/\n{2,}/).filter(Boolean);
  const videoClips = (Array.isArray(payload.videoClips) && payload.captionGrounded !== false)
    ? payload.videoClips
    : [];

  return {
    // -------------------------------------------------------------------------
    // STAGE 1 · FIRST — LIVING STUDIO WELCOME WITH LIVE MULTI-LANGUAGE BANNER
    // -------------------------------------------------------------------------
    first() {
      let playing = false;
      let progress = 0;
      let rafId = null;
      let bannerShown = false;
      let videoFailed = false;
      const ev = payload.evocation || {};
      const studioClip = pickWelcomeStudioClip({ preferredCulture: ev.studioCulture || payload.studioCulture || null });
      const fallbackBackdropUrl = ev.studioBackdropUrl || "/assets/evocation-teachers-default.webp";
      const welcomeScript =
        ev.welcomeScript ||
        `Welcome! Today's theme is ${payload.THEME || "English Discovery"}, and our learning point is ${payload.learningPointName || "Core Expression"}. Let's begin.`;

      const themeText = payload.THEME || payload.TITLE || "English Discovery";
      const focusText = payload.learningPointName || "Core English";

      if (studioClip) {
        const b = studioClip.bannerBox;
        stageEl.innerHTML = `
          <div class="glide-in w-full flex flex-col items-center justify-start sm:justify-center gap-2">
            <!-- Locked 16:9 Studio Stage: fits cleanly in both Portrait (390x844) & Landscape (844x390) with zero dead void -->
            <div id="evocStudioStage" class="relative w-full max-w-[min(1120px,calc((100dvh-160px)*16/9))] aspect-video rounded-2xl sm:rounded-3xl bg-slate-950 overflow-hidden shadow-2xl border border-amber-300/20">
              <img id="evocStartPoster" src="${esc(studioClip.startPosterUrl)}" alt="AI Learning Studio" class="absolute inset-0 w-full h-full object-cover" />
              <video id="evocVid" poster="${esc(studioClip.startPosterUrl)}" muted playsinline preload="none" class="absolute inset-0 w-full h-full object-cover opacity-0 transition-opacity duration-200"></video>

              <div class="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-transparent to-slate-950/25 pointer-events-none"></div>
              <canvas id="evocBokehCanvas" class="absolute inset-0 w-full h-full pointer-events-none"></canvas>

              <!-- Dynamic Multi-Language / RTL-Safe Lesson Banner projected onto the teachers' blank obsidian placard -->
              <div id="evocBannerOverlay"
                   dir="auto"
                   style="left:${b.leftPct}%; top:${b.topPct}%; width:${b.widthPct}%; height:${b.heightPct}%;"
                   class="absolute z-10 flex flex-col items-center justify-center text-center px-2 sm:px-3 py-1 opacity-0 scale-[0.97] transition-all duration-700 ease-out pointer-events-none select-none overflow-hidden">
                <div class="w-full flex flex-col items-center justify-center gap-0.5">
                  <div class="text-[7px] sm:text-[10px] uppercase tracking-[0.2em] text-amber-300/90 font-bold leading-none">Theme</div>
                  <div class="text-[9px] sm:text-sm md:text-base font-bold text-white leading-tight line-clamp-2 drop-shadow" dir="auto">${esc(themeText)}</div>
                  <div class="w-10 sm:w-12 h-px bg-gradient-to-r from-transparent via-amber-300/65 to-transparent my-0.5"></div>
                  <div class="text-[7px] sm:text-[10px] uppercase tracking-[0.2em] text-sky-300/90 font-bold leading-none">Learning Point</div>
                  <div class="text-[8px] sm:text-xs md:text-sm font-semibold text-sky-100 leading-tight line-clamp-2 drop-shadow" dir="auto">${esc(focusText)}</div>
                </div>
              </div>

              <!-- Luminous Play Medallion -->
              <button id="evocPlayBtn" type="button" class="medallion-orb absolute top-[38%] left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 w-16 h-16 sm:w-24 sm:h-24 lg:w-28 lg:h-28 rounded-full flex items-center justify-center transition duration-300 hover:scale-105 cursor-pointer" aria-label="Play Welcome">
                <span class="text-2xl sm:text-3xl lg:text-4xl text-white pl-1 drop-shadow-lg">▶</span>
              </button>

              <!-- Floating Caption Bar cleanly anchored at the very bottom below the banner (wraps cleanly on phones) -->
              <div class="absolute bottom-2 left-2.5 right-2.5 sm:left-4 sm:right-4 z-20 flex justify-center pointer-events-none">
                <div id="evocCaption" dir="auto" class="glass-panel rounded-2xl sm:rounded-full px-3.5 sm:px-5 py-1 sm:py-1.5 border border-white/15 text-center text-[11px] sm:text-sm font-medium text-sky-100 shadow-lg max-w-3xl line-clamp-2 leading-snug">
                  Press Play to welcome your teachers and begin today's lesson
                </div>
              </div>
            </div>

            <!-- Slim Studio Transport Bar -->
            <div class="w-full max-w-[min(1120px,calc((100dvh-160px)*16/9))] flex items-center gap-3 px-2">
              <button id="evocToggleBtn" type="button" class="text-xs font-semibold text-sky-300 hover:text-white transition shrink-0 text-center cursor-pointer">▶ Play</button>
              <div class="flex-1 h-1 rounded-full bg-white/15 overflow-hidden">
                <div id="evocProgFill" class="h-full rounded-full bg-gradient-to-r from-sky-400 via-amber-300 to-violet-400 transition-all duration-150" style="width: 0%;"></div>
              </div>
              <span id="evocTime" class="text-xs text-slate-300 font-mono shrink-0">0:00 / 0:12</span>
            </div>
          </div>
        `;
      } else {
        stageEl.innerHTML = `
          <div class="glide-in relative w-full h-[calc(100vh-195px)] min-h-[430px] max-h-[760px] rounded-3xl bg-slate-950 overflow-hidden">
            <img id="evocImg" src="${esc(fallbackBackdropUrl)}" onerror="this.onerror=null;this.src='/assets/evocation-teachers-default.webp';" alt="Lesson Evocation Studio" class="w-full h-full object-cover object-top sm:object-center ken-burns opacity-95" />
            <div class="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/18 to-slate-950/42 pointer-events-none"></div>
            <canvas id="evocBokehCanvas" class="absolute inset-0 w-full h-full pointer-events-none"></canvas>

            <button id="evocPlayBtn" type="button" class="medallion-orb absolute top-[26%] sm:top-[28%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-24 h-24 sm:w-28 sm:h-28 rounded-full flex items-center justify-center transition duration-300 hover:scale-105 cursor-pointer" aria-label="Play Welcome">
              <span class="text-3xl sm:text-4xl text-white pl-1.5 drop-shadow-lg">▶</span>
            </button>

            <div class="absolute bottom-5 sm:bottom-7 left-4 right-4 sm:left-8 sm:right-8 max-w-4xl mx-auto space-y-2.5">
              <div class="flex justify-center">
                <div id="evocCaption" dir="auto" class="glass-panel rounded-full px-6 py-2 border border-white/15 text-center text-sm sm:text-base font-medium text-sky-100 shadow-lg max-w-full min-h-[24px]">
                  Press Play to hear your teachers introduce today's lesson
                </div>
              </div>

              <div class="glass-panel rounded-2xl px-5 py-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 border border-white/15 text-center">
                <div class="flex flex-col items-center justify-center text-center">
                  <div class="text-xs uppercase tracking-widest text-sky-300 font-bold">Theme</div>
                  <div class="text-base sm:text-lg font-bold text-white leading-tight mt-0.5" dir="auto">${esc(themeText)}</div>
                </div>
                <div class="flex flex-col items-center justify-center text-center sm:border-l sm:border-white/15 sm:pl-4">
                  <div class="text-xs uppercase tracking-widest text-violet-300 font-bold">Learning Point</div>
                  <div class="text-base sm:text-lg font-bold text-sky-100 leading-tight mt-0.5" dir="auto">${esc(focusText)}</div>
                </div>
              </div>

              <div class="flex items-center gap-3 px-2">
                <button id="evocToggleBtn" type="button" class="text-xs font-semibold text-sky-300 hover:text-white transition shrink-0 text-center">▶ Play</button>
                <div class="flex-1 h-1 rounded-full bg-white/15 overflow-hidden">
                  <div id="evocProgFill" class="h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-400 transition-all duration-150" style="width: 0%;"></div>
                </div>
                <span id="evocTime" class="text-xs text-slate-300 font-mono shrink-0">0:00 / 0:10</span>
              </div>
            </div>
          </div>
        `;
      }

      const bCan = document.getElementById("evocBokehCanvas");
      const bCtx = bCan.getContext("2d");
      const isCoarseMobile = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
      const syncBokehSize = () => {
        bCan.width = bCan.clientWidth || 720;
        bCan.height = bCan.clientHeight || 405;
      };
      syncBokehSize();
      window.addEventListener("resize", syncBokehSize);

      const evocVid = document.getElementById("evocVid");
      const startPoster = document.getElementById("evocStartPoster");
      const bannerOv = document.getElementById("evocBannerOverlay");

      // Sequential priority blob preloader (1 download at a time -> intro first, then loop -> zero bandwidth clash on phones!)
      let disposed = false;
      let vidMode = "idle"; // "idle" | "intro" | "loop"
      const blobUrls = {};
      const preloadSequentially = async () => {
        if (!studioClip) return;
        const endImg = new Image();
        endImg.src = studioClip.endPosterUrl;
        for (const [k, url] of [["intro", studioClip.introVideoUrl], ["loop", studioClip.loopVideoUrl]]) {
          if (disposed || !url) return;
          try {
            const res = await fetch(url, { credentials: "omit" });
            if (!res.ok || disposed) continue;
            const blob = await res.blob();
            if (disposed) return;
            blobUrls[k] = URL.createObjectURL(blob);
          } catch (_) {}
        }
      };
      preloadSequentially();

      const revealBanner = () => {
        if (bannerShown || !bannerOv) return;
        bannerShown = true;
        bannerOv.style.opacity = "1";
        bannerOv.style.transform = "scale(1)";
      };

      const hideBanner = () => {
        bannerShown = false;
        if (!bannerOv) return;
        bannerOv.style.opacity = "0";
        bannerOv.style.transform = "scale(0.97)";
      };

      const startSingleVideo = (mode) => {
        if (!evocVid || !studioClip || disposed) return;
        vidMode = mode;
        const isLoop = mode === "loop";
        const srcUrl = blobUrls[mode] || (isLoop ? studioClip.loopVideoUrl : studioClip.introVideoUrl);
        // Set matching poster underneath so swapping src on the single mobile-safe decoder has zero black flash
        if (startPoster) startPoster.src = isLoop ? studioClip.endPosterUrl : studioClip.startPosterUrl;
        evocVid.poster = isLoop ? studioClip.endPosterUrl : studioClip.startPosterUrl;
        evocVid.loop = isLoop;
        evocVid.muted = true;
        evocVid.ontimeupdate = isLoop
          ? null
          : () => {
              if (playing && evocVid.currentTime >= (studioClip.revealAtSec || 3.9)) {
                revealBanner();
              }
            };
        evocVid.onended = isLoop
          ? null
          : () => {
              revealBanner();
              if (!disposed) startSingleVideo("loop");
            };
        evocVid.onerror = () => {
          videoFailed = true;
          if (startPoster) startPoster.src = studioClip.endPosterUrl;
          evocVid.style.opacity = "0";
          revealBanner();
        };
        if (evocVid.src !== srcUrl) {
          evocVid.src = srcUrl;
        }
        try { evocVid.currentTime = 0; } catch (_) {}
        evocVid.style.opacity = "1";
        evocVid.play().catch(() => {
          if (startPoster) startPoster.src = studioClip.endPosterUrl;
          revealBanner();
        });
      };

      const motes = Array.from({ length: isCoarseMobile ? 6 : 14 }, () => ({
        x: Math.random(), y: Math.random(), r: 1.5 + Math.random() * 3,
        sp: 0.008 + Math.random() * 0.015, ph: Math.random() * Math.PI * 2
      }));
      let lastT = performance.now();
      let lastDraw = lastT;
      const estTotalSec = studioClip ? 12 : 10;
      const loop = (now) => {
        rafId = requestAnimationFrame(loop);
        if (document.hidden || now - lastDraw < (isCoarseMobile ? 66 : 33)) return;
        const dt = Math.min((now - lastT) / 1000, 0.1);
        lastT = now;
        lastDraw = now;
        // On phones/tablets, skip decorative bokeh canvas work during active video playback to keep GPU 100% free
        if (!(isCoarseMobile && playing && studioClip)) {
          bCtx.clearRect(0, 0, bCan.width, bCan.height);
          for (const m of motes) {
            m.ph += dt * 1.4;
            m.y -= m.sp * dt;
            if (m.y < -0.05) { m.y = 1.05; m.x = Math.random(); }
            const a = 0.14 + 0.24 * (0.5 + 0.5 * Math.sin(m.ph));
            bCtx.fillStyle = `rgba(253, 230, 138, ${a.toFixed(2)})`;
            bCtx.beginPath(); bCtx.arc(m.x * bCan.width, m.y * bCan.height, m.r, 0, Math.PI * 2); bCtx.fill();
          }
        } else if (bCan.width) {
          bCtx.clearRect(0, 0, bCan.width, bCan.height);
        }
        if (playing) {
          progress = Math.min(1, progress + dt / estTotalSec);
          const fill = document.getElementById("evocProgFill");
          const tm = document.getElementById("evocTime");
          if (fill) fill.style.width = `${(progress * 100).toFixed(1)}%`;
          if (tm) tm.textContent = `0:${String(Math.floor(progress * estTotalSec)).padStart(2, "0")} / 0:${String(estTotalSec).padStart(2, "0")}`;
        }
      };
      rafId = requestAnimationFrame(loop);

      const stopVideos = () => {
        if (evocVid) { try { evocVid.pause(); } catch (_) {} }
      };

      let nextBoomTimer = null;
      const triggerNextPillColourBoom = () => {
        const wrap = document.getElementById("nextTabBtnWrap");
        if (!wrap || disposed) return;
        wrap.classList.remove("boom-active");
        void wrap.offsetWidth; // Force reflow so re-triggers always fire cleanly
        wrap.classList.add("boom-active");
        try { window.triggerBrandEyeBlink?.({ count: 1 }); } catch (_) {}
        if (nextBoomTimer) clearTimeout(nextBoomTimer);
        nextBoomTimer = setTimeout(() => {
          wrap.classList.remove("boom-active");
          nextBoomTimer = null;
        }, 2650);
      };

      const togglePlay = () => {
        soundEngine.ensureContext();
        const ov = document.getElementById("evocPlayBtn");
        const tb = document.getElementById("evocToggleBtn");
        const cap = document.getElementById("evocCaption");
        if (playing) {
          playing = false;
          soundEngine.stopSpeech();
          stopVideos();
          ov.style.opacity = "1"; ov.style.pointerEvents = "auto";
          tb.textContent = "▶ Replay";
          return;
        }
        playing = true;
        progress = 0;
        ov.style.opacity = "0"; ov.style.pointerEvents = "none";
        tb.textContent = "⏹ Stop";
        cap.textContent = `“${welcomeScript}”`;
        soundEngine.playWelcomeChord();

        if (evocVid && studioClip && !videoFailed) {
          hideBanner();
          startSingleVideo("intro");
        } else if (studioClip) {
          if (startPoster) startPoster.src = studioClip.endPosterUrl;
          revealBanner();
        }

        soundEngine.playAudioOrSpeak(ev.welcomeAudioUrl || null, welcomeScript, {
          onEnd: () => {
            playing = false; progress = 1;
            const f = document.getElementById("evocProgFill");
            if (f) f.style.width = "100%";
            if (ov) { ov.style.opacity = "1"; ov.style.pointerEvents = "auto"; }
            if (tb) tb.textContent = "↺ Replay";
            triggerNextPillColourBoom();
          }
        });
      };

      document.getElementById("evocPlayBtn").onclick = togglePlay;
      document.getElementById("evocToggleBtn").onclick = togglePlay;
      registerCleanup(() => {
        disposed = true;
        playing = false;
        stopVideos();
        if (evocVid) {
          evocVid.onended = null;
          evocVid.ontimeupdate = null;
          evocVid.removeAttribute("src");
          try { evocVid.load(); } catch (_) {}
        }
        Object.values(blobUrls).forEach((u) => { try { URL.revokeObjectURL(u); } catch (_) {} });
        if (nextBoomTimer) {
          clearTimeout(nextBoomTimer);
          nextBoomTimer = null;
        }
        document.getElementById("nextTabBtnWrap")?.classList.remove("boom-active");
        if (rafId) cancelAnimationFrame(rafId);
        window.removeEventListener("resize", syncBokehSize);
      });
    },

    // -------------------------------------------------------------------------
    // STAGE 2 · (a) FORM — ADAPTIVE BLUEPRINT MAGNET BOARD / IPA PHONOLOGY
    // -------------------------------------------------------------------------
    a_form() {
      const formSec = payload.formSection || {};
      const profile = formSec.profile || payload.learningPointProfile || "grammar_tense";
      const views = Array.isArray(formSec.views) && formSec.views.length
        ? formSec.views
        : [{ key: "base", label: "Core Pattern", formula: payload.learningPointName || "Structure", chips: [{ text: "Subject", role: "Actor" }, { text: "Verb", role: "Action" }], examples: [] }];
      let activeIdx = 0;
      const listenedViews = new Set();
      let formCompleted = false;
      const chipPalettes = [
        "bg-sky-500/20 border-sky-400/55 text-sky-100",
        "bg-violet-500/25 border-violet-400/60 text-violet-100",
        "bg-emerald-500/20 border-emerald-400/55 text-emerald-100",
        "bg-white/10 border-white/20 text-white",
        "bg-amber-400/15 border-amber-300/45 text-amber-100"
      ];

      const markFormViewHeard = () => {
        listenedViews.add(activeIdx);
        draw();
        if (!formCompleted && listenedViews.size >= views.length) {
          formCompleted = true;
          markActivityCompleted?.("a_form", { celebrate: true });
        }
      };

      const draw = () => {
        const cur = views[activeIdx] || views[0];
        const isPhonology = profile === "pronunciation_phonology" && Array.isArray(cur.examples) && cur.examples.length > 0;
        const curHeard = listenedViews.has(activeIdx);
        stageEl.innerHTML = `
          <div class="glide-in max-w-4xl mx-auto space-y-4 text-center">
            <div class="text-xs text-slate-300 text-center">${esc(payload.learningPointName)}</div>

            <div class="flex flex-wrap justify-center gap-2.5">
              ${views.map((v, i) => {
                const heard = listenedViews.has(i);
                return `
                <button type="button" data-vidx="${i}" class="px-4 py-2 rounded-full text-xs font-bold border text-center transition ${i === activeIdx ? "bg-gradient-to-r from-teal-300 to-sky-400 text-slate-950 border-teal-200" : heard ? "bg-slate-700/45 border-slate-500/50 text-slate-300" : "glass-pill text-slate-200"}">
                  ${heard ? "✓ " : ""}${esc(v.label || v.key)}
                </button>
              `;
              }).join("")}
            </div>

            <div class="glass-card rounded-3xl p-6 sm:p-7 space-y-5" dir="ltr">
              <div class="ipa-font text-xs font-mono tracking-wide text-teal-300">${esc(cur.formula || cur.label)}</div>

              ${isPhonology ? `
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  ${cur.examples.map((ex) => `
                    <button type="button" data-speak-word="${esc(ex.word)}" class="glass-soft p-4 rounded-2xl hover:border-teal-300 text-center space-y-1">
                      <div class="text-lg font-bold text-white">${esc(ex.word)}</div>
                      <div class="ipa-font text-xs font-semibold text-emerald-300">${esc(ex.ipa || "")}</div>
                      <div class="text-xs text-slate-400">${esc(ex.cue || "")}</div>
                    </button>
                  `).join("")}
                </div>
              ` : `
                <div class="flex flex-wrap justify-center gap-3.5 items-end">
                  ${(cur.chips || []).map((c, ci) => `
                    <div class="flex flex-col items-center gap-1.5 glide-in" style="animation-delay:${ci * 50}ms">
                      <span class="text-xs text-slate-400 font-semibold">${esc(c.role || "")}</span>
                      <div class="px-4 py-3 rounded-2xl border text-base sm:text-lg font-bold ${chipPalettes[ci % chipPalettes.length]}">${esc(c.text)}</div>
                    </div>
                  `).join("")}
                </div>
              `}

              <div class="pt-4 border-t border-white/10 flex justify-center">
                <button id="speakFormBtn" type="button" class="glass-pill px-4 py-1.5 rounded-full text-xs font-semibold ${curHeard ? "text-emerald-200 border-emerald-400/50" : "text-sky-200"}">${curHeard ? "✓ Heard · Replay Audio" : "🔊 Hear Natural Audio"}</button>
              </div>
            </div>
          </div>
        `;
        stageEl.querySelectorAll("[data-vidx]").forEach((b) => {
          b.onclick = () => { activeIdx = Number(b.dataset.vidx); soundEngine.ensureContext(); soundEngine.playCorrect(1); bgFx.sparkle("#2dd4bf"); draw(); refreshNav?.(); };
        });
        stageEl.querySelectorAll("[data-speak-word]").forEach((b) => {
          b.onclick = () => { soundEngine.ensureContext(); soundEngine.speak(b.dataset.speakWord); markFormViewHeard(); };
        });
        document.getElementById("speakFormBtn").onclick = () => {
          soundEngine.ensureContext();
          const phrase = isPhonology ? cur.examples.map((e) => e.word).join(". ") : (cur.chips || []).map((c) => c.text).join(" ");
          soundEngine.speak(phrase);
          markFormViewHeard();
        };
      };
      if (views.length > 1 && registerNavInterceptor) {
        registerNavInterceptor({
          canNext: () => activeIdx < views.length - 1,
          next: () => {
            activeIdx = Math.min(views.length - 1, activeIdx + 1);
            soundEngine.ensureContext();
            soundEngine.playCorrect(1);
            bgFx.sparkle("#2dd4bf");
            draw();
          },
          canPrev: () => activeIdx > 0,
          prev: () => {
            activeIdx = Math.max(0, activeIdx - 1);
            soundEngine.ensureContext();
            soundEngine.playTap();
            draw();
          }
        });
      }
      draw();
    },

    // -------------------------------------------------------------------------
    // STAGE 2 · (b) MEANING — TAP-TO-HEAR STATEMENTS & REGISTER CARDS (ZERO SLIDERS/RAF)
    // -------------------------------------------------------------------------
    b_meaning() {
      const isA0 = String(payload.CEFR_LEVEL || "").toUpperCase() === "A0";
      const mSec = payload.meaningSection || {};
      const stops = Array.isArray(mSec.stops) && mSec.stops.length
        ? mSec.stops
        : [
            { label: isA0 ? "Example 1" : "Past", tense: isA0 ? "" : "Past Reference", sentence: paragraphs[0] || payload.TITLE, note: isA0 ? "" : "Completed context." },
            { label: isA0 ? "Example 2" : "Present", tense: isA0 ? "" : payload.learningPointName, sentence: paragraphs[1] || paragraphs[0] || "", note: isA0 ? "" : "Core lesson usage." },
            { label: isA0 ? "Example 3" : "General", tense: isA0 ? "" : "Broad Use", sentence: paragraphs[2] || paragraphs[0] || "", note: isA0 ? "" : "Ongoing pattern." }
          ];
      const rawRegs = Array.isArray(mSec.registerVariants) && mSec.registerVariants.length >= 3
        ? mSec.registerVariants
        : ["Casual: Everyday friendly phrasing.", "Neutral: Clear standard English.", "Formal: Polite professional expression."];
      const cleanRegText = (s) => String(s || "").replace(/^\s*(casual|informal|neutral|standard|formal|polite)\s*:\s*/i, "").replace(/^['"“”]+|['"“”]+$/g, "").trim();
      const findReg = (re, fallbackIdx) => {
        const hit = rawRegs.find((r) => re.test(String(r || "")));
        return cleanRegText(hit || rawRegs[fallbackIdx] || "");
      };
      const regs = [
        { tag: "Casual", cls: "border-teal-400/40 text-teal-200", text: findReg(/^\s*(casual|informal)\b/i, 0) },
        { tag: "Neutral", cls: "border-sky-400/40 text-sky-200", text: findReg(/^\s*(neutral|standard)\b/i, 1) },
        { tag: "Formal", cls: "border-amber-400/40 text-amber-200", text: findReg(/^\s*(formal|polite)\b/i, 2) }
      ];

      const playedStops = new Set();
      let meaningCompleted = false;

      stageEl.innerHTML = `
        <div class="glide-in max-w-4xl mx-auto space-y-4 text-center">
          <div class="glass-card rounded-3xl p-5 sm:p-6 space-y-3.5">
            <div class="flex items-center justify-between flex-wrap gap-2">
              <h2 class="text-sm sm:text-base font-bold text-teal-300 uppercase tracking-wider">${isA0 ? "Listen &amp; Repeat · Simple Examples" : "When &amp; How We Use It · Tap Any Statement to Hear"}</h2>
              <span id="meaningPlayedCount" class="text-xs text-slate-400">0 / ${stops.length} heard</span>
            </div>
            <div class="grid grid-cols-1 gap-3 text-left">
              ${stops.map((s, i) => `
                <div class="p-4 rounded-2xl bg-white/5 border border-white/10 hover:border-teal-300/50 transition flex items-start justify-between gap-3">
                  <div class="space-y-1 flex-1 min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                      <span class="px-3 py-0.5 rounded-full text-xs font-bold bg-teal-500/20 border border-teal-300/45 text-teal-100">${esc(isA0 ? `Example ${i + 1}` : (s.label || `Example ${i + 1}`))}</span>
                      ${!isA0 && s.tense ? `<span class="text-xs font-semibold text-sky-300">${esc(s.tense)}</span>` : ""}
                    </div>
                    <p class="text-lg sm:text-xl font-bold text-white leading-snug pt-1" dir="ltr">${highlightVocabClientSide(s.sentence || "", vocab)}</p>
                    ${!isA0 && s.note ? `<p class="text-xs sm:text-sm text-slate-300">${esc(s.note)}</p>` : ""}
                  </div>
                  <button type="button" data-meaning-idx="${i}" data-meaning-play="${esc(s.sentence || "")}" class="glass-pill px-3.5 py-2 rounded-full text-xs font-bold text-teal-100 shrink-0 cursor-pointer" aria-label="Play audio">🔊 Play</button>
                </div>
              `).join("")}
            </div>
          </div>

          ${!isA0 ? `
            <div class="glass-card rounded-2xl p-5 space-y-3">
              <div class="text-xs font-bold uppercase tracking-wider text-sky-300">Tone &amp; Register · Tap to Compare</div>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                ${regs.map((r) => `
                  <div class="glass-soft rounded-2xl p-3.5 border ${r.cls} flex flex-col justify-between gap-2.5">
                    <div class="space-y-1">
                      <span class="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/10 ${r.cls}">${esc(r.tag)}</span>
                      <p class="text-sm sm:text-base font-semibold text-white leading-snug pt-1" dir="ltr">“${esc(r.text)}”</p>
                    </div>
                    <button type="button" data-meaning-play="${esc(r.text)}" class="glass-pill self-start px-3 py-1 rounded-full text-xs font-semibold text-sky-100 cursor-pointer">🔊 Hear ${esc(r.tag)}</button>
                  </div>
                `).join("")}
              </div>
            </div>
          ` : ""}
        </div>
      `;

      stageEl.querySelectorAll("[data-meaning-play]").forEach((btn) => {
        btn.onclick = () => {
          soundEngine.ensureContext();
          soundEngine.playTap();
          soundEngine.speak(btn.dataset.meaningPlay || "");
          if (btn.dataset.meaningIdx !== undefined) {
            playedStops.add(Number(btn.dataset.meaningIdx));
            btn.classList.add("border-emerald-400/60", "text-emerald-200");
            btn.textContent = "✓ Played";
            const cnt = document.getElementById("meaningPlayedCount");
            if (cnt) cnt.textContent = `${playedStops.size} / ${stops.length} heard`;
            if (!meaningCompleted && playedStops.size >= stops.length) {
              meaningCompleted = true;
              markActivityCompleted?.("b_meaning", { celebrate: true });
            }
          }
        };
      });
    },

    // -------------------------------------------------------------------------
    // (c) PRACTICE FORM
    // -------------------------------------------------------------------------
    c_prac_form() {
      const items = Array.isArray(payload.practiceFormItems) && payload.practiceFormItems.length
        ? payload.practiceFormItems
        : [{ before: "Let's practice ", answer: payload.learningPointName, after: " in context.", choices: [payload.learningPointName], why: "Target form." }];
      let idx = 0, streak = 0, solved = false, msg = "", nextTimer = null;
      let cachedForIdx = -1, cachedChoices = [];
      const draw = () => {
        const item = items[idx % items.length];
        const pfSplit = normalizeBlankSplit(item.before, item.after);
        if (cachedForIdx !== idx) {
          cachedForIdx = idx;
          cachedChoices = shuffleArray(item.choices || []);
        }
        stageEl.innerHTML = `
          <div class="glide-in max-w-2xl mx-auto space-y-4 text-center">
            <div class="flex items-center justify-end">
              <span class="text-xs font-bold text-sky-300">Streak ${streak} &middot; ${(idx % items.length) + 1}/${items.length}</span>
            </div>
            <div id="pfCard" class="glass-card rounded-3xl p-7 space-y-5">
              <p class="text-xl sm:text-2xl font-bold leading-relaxed" dir="ltr">
                ${esc(pfSplit.before)}<span class="inline-block min-w-[110px] px-3 py-0.5 ${pfSplit.before ? "mx-1" : "me-1"} rounded-xl border-b-2 ${solved ? "border-emerald-400 bg-emerald-500/20 text-emerald-200" : "border-sky-400 bg-sky-500/10 text-sky-300"}">${solved ? esc(item.answer) : "…"}</span>${esc(pfSplit.after)}
              </p>
              <div class="flex flex-wrap justify-center gap-3">
                ${cachedChoices.map((ch) => `<button type="button" data-pf="${esc(ch)}" class="glass-pill px-5 py-2.5 rounded-2xl text-sm font-bold text-white text-center">${esc(ch)}</button>`).join("")}
              </div>
              <div id="pfMsg" class="text-xs min-h-[24px] text-slate-300">${msg}</div>
            </div>
          </div>
        `;
        stageEl.querySelectorAll("[data-pf]").forEach((b) => {
          b.onclick = () => {
            if (solved) return;
            soundEngine.ensureContext();
            if (b.dataset.pf === item.answer) {
              const isSetEnd = (idx % items.length) === items.length - 1;
              solved = true; streak++;
              recordScore("c_prac_form", idx % items.length, true, items.length);
              msg = `<span class="text-emerald-300 font-bold">✦ Spot on!</span> ${esc(item.why || "")}`;
              draw();
              if (isSetEnd && finishExerciseWithReplay) {
                finishExerciseWithReplay();
              } else {
                soundEngine.playCorrect(streak); bgFx.sparkle("#38bdf8");
                nextTimer = setTimeout(() => { idx++; solved = false; msg = ""; draw(); }, 1400);
              }
            } else {
              streak = 0;
              recordScore("c_prac_form", idx % items.length, false, items.length);
              soundEngine.playGentleMiss(); bgFx.coolDown();
              document.getElementById("pfCard").classList.add("gentle-sway");
              document.getElementById("pfMsg").innerHTML = `<span class="text-rose-300 font-semibold">Clue:</span> ${esc(item.why || "Try another form.")}`;
            }
          };
        });
      };
      draw();
      registerCleanup(() => { if (nextTimer) clearTimeout(nextTimer); });
    },

    // -------------------------------------------------------------------------
    // (d) PRACTICE MEANING
    // -------------------------------------------------------------------------
    d_prac_meaning() {
      const cards = Array.isArray(payload.practiceMeaningCards) && payload.practiceMeaningCards.length
        ? payload.practiceMeaningCards
        : [{ sentence: paragraphs[0] || "Practice sentence.", zoneA: "Category A", zoneB: "Category B", answer: "A", why: "Matches core pattern." }];
      let idx = 0, streak = 0, fb = "", completedSet = false;
      let cachedForIdx = -1, swapSides = false;
      const draw = () => {
        const card = cards[idx % cards.length];
        if (cachedForIdx !== idx) {
          cachedForIdx = idx;
          swapSides = Math.random() < 0.5;
        }
        const zoneA = card.zoneA || "Happening Now / Specific";
        const zoneB = card.zoneB || "General / Repeated";
        const leftZone = swapSides ? { key: "B", label: zoneB } : { key: "A", label: zoneA };
        const rightZone = swapSides ? { key: "A", label: zoneA } : { key: "B", label: zoneB };
        stageEl.innerHTML = `
          <div class="glide-in max-w-2xl mx-auto space-y-4 text-center">
            <div class="flex items-center justify-end">
              <span class="text-xs font-bold text-sky-300">Streak ${streak} &middot; ${(idx % cards.length) + 1}/${cards.length}</span>
            </div>
            <div id="sortCard" class="glass-card rounded-3xl p-7 space-y-3">
              <p class="text-xl sm:text-2xl font-bold leading-snug" dir="ltr">${highlightVocabClientSide(card.sentence || "", vocab)}</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button id="sortABtn" type="button" class="glass-card p-5 rounded-2xl border-sky-400/40 hover:border-sky-300 text-sky-100 font-bold text-sm text-center">✦ ${esc(leftZone.label)}</button>
              <button id="sortBBtn" type="button" class="glass-card p-5 rounded-2xl border-emerald-400/40 hover:border-emerald-300 text-emerald-100 font-bold text-sm text-center">◈ ${esc(rightZone.label)}</button>
            </div>
            <div id="sortFb" class="min-h-[30px] text-xs text-slate-300">${fb}</div>
          </div>
        `;
        const pick = (choice) => {
          if (completedSet) return;
          soundEngine.ensureContext();
          const expected = String(card.answer || "A").toUpperCase();
          if (choice === expected) {
            const isSetEnd = (idx % cards.length) === cards.length - 1;
            streak++;
            recordScore("d_prac_meaning", idx % cards.length, true, cards.length);
            fb = `<span class="text-emerald-300 font-bold">✦ Luminous!</span> ${esc(card.why || "")}`;
            if (isSetEnd && finishExerciseWithReplay) {
              completedSet = true;
              const fbEl = document.getElementById("sortFb");
              if (fbEl) fbEl.innerHTML = fb;
              finishExerciseWithReplay();
            } else {
              soundEngine.playCorrect(streak); bgFx.sparkle("#34d399");
              idx++; draw();
            }
          } else {
            streak = 0;
            recordScore("d_prac_meaning", idx % cards.length, false, cards.length);
            soundEngine.playGentleMiss(); bgFx.coolDown();
            document.getElementById("sortCard").classList.add("gentle-sway");
            document.getElementById("sortFb").innerHTML = `<span class="text-rose-300 font-semibold">Hint:</span> ${esc(card.why || "Look at the context clue.")}`;
          }
        };
        document.getElementById("sortABtn").onclick = () => pick(leftZone.key);
        document.getElementById("sortBBtn").onclick = () => pick(rightZone.key);
      };
      draw();
    },

    // -------------------------------------------------------------------------
    // TRANSFORM — KINETIC MORPH WORKSHOP (LARGER TILES ALL LEVELS + SIMPLE A0)
    // -------------------------------------------------------------------------
    transform() {
      const isA0 = String(payload.CEFR_LEVEL || "").toUpperCase() === "A0";
      const rawList = Array.isArray(payload.transforms) && payload.transforms.length
        ? payload.transforms
        : [{ cue: "Transform the sentence", before: isA0 ? ["I", "play."] : ["We", "study", "English."], after: isA0 ? ["I", "play", "now."] : ["We", "are", "studying", "English."], changed: isA0 ? [2] : [1, 2] }];
      const list = isA0
        ? rawList.slice(0, 2).map((item) => ({
            ...item,
            before: Array.isArray(item.before) ? item.before.slice(0, 5) : ["I", "see."],
            after: Array.isArray(item.after) ? item.after.slice(0, 5) : ["I", "see", "it."]
          }))
        : rawList;
      let idx = 0, morphed = false;
      const transformedItems = new Set();
      let transformCompleted = false;
      const draw = () => {
        const t = list[idx];
        const words = morphed ? (t.after || []) : (t.before || []);
        stageEl.innerHTML = `
          <div class="glide-in max-w-3xl mx-auto space-y-4 text-center">
            <div class="flex items-center justify-end">
              <span class="text-xs text-slate-400">${idx + 1} / ${list.length}${transformedItems.has(idx) ? " · ✓" : ""}</span>
            </div>
            <div class="p-4 rounded-2xl bg-sky-500/12 border border-sky-400/30 text-base sm:text-lg font-semibold text-sky-100">◈ ${esc(formatTransformCue(t.cue))}</div>
            ${isA0 && morphed ? `
              <div class="text-xs font-semibold text-slate-400" dir="ltr">Before: ${(t.before || []).map((w) => esc(w)).join(" ")} → After:</div>
            ` : ""}
            <div class="glass-card rounded-3xl p-7 flex flex-wrap justify-center gap-3 min-h-[128px] items-center" dir="ltr">
              ${words.map((w, i) => {
                const isDiff = morphed && (t.changed || []).includes(i);
                return `<span class="px-4 py-2.5 rounded-xl text-xl sm:text-2xl font-bold border transition-all duration-500 ${isDiff ? "bg-emerald-400/25 border-emerald-300 text-emerald-100 scale-105" : "bg-white/5 border-white/15 text-slate-100"}">${esc(w)}</span>`;
              }).join("")}
            </div>
            <div class="flex justify-center gap-3 flex-wrap">
              <button id="morphBtn" type="button" class="luminous-btn px-6 py-2.5 rounded-full text-xs sm:text-sm">${morphed ? "↺ Original" : "✦ Show Transformation"}</button>
            </div>
          </div>
        `;
        document.getElementById("morphBtn").onclick = () => {
          soundEngine.ensureContext();
          morphed = !morphed;
          if (morphed) {
            transformedItems.add(idx);
            const allTransformed = !transformCompleted && transformedItems.size >= list.length;
            if (allTransformed) {
              transformCompleted = true;
              draw();
              soundEngine.speak((t.after || []).join(" "));
              markActivityCompleted?.("transform", { celebrate: true });
              return;
            }
            soundEngine.playCorrect(2);
            bgFx.sparkle("#34d399");
            soundEngine.speak((t.after || []).join(" "));
          } else soundEngine.playTap();
          draw();
        };
      };
      if (list.length > 1 && registerNavInterceptor) {
        registerNavInterceptor({
          canNext: () => idx < list.length - 1,
          next: () => {
            idx = Math.min(list.length - 1, idx + 1);
            morphed = false;
            soundEngine.ensureContext();
            soundEngine.playTap();
            draw();
          },
          canPrev: () => idx > 0,
          prev: () => {
            idx = Math.max(0, idx - 1);
            morphed = false;
            soundEngine.ensureContext();
            soundEngine.playTap();
            draw();
          }
        });
      }
      draw();
    },

    // -------------------------------------------------------------------------
    // (e) READING / VIEWING — IMMERSIVE READER + YOUTUBE IFRAME API (NATURAL PAUSE)
    //     + ESLFLIX-STYLE LIVE MOVING TRANSCRIPT + INLINE CLIP COMPREHENSION CHECKS
    // -------------------------------------------------------------------------
    e_reading() {
      let focusOn = false;
      let activeClipIdx = 0;
      let allowPlayBeyondClip = false;
      const ytId = payload.youtubeVideoId || null;
      const localVideoUrl = !ytId ? (payload.lessonVideoUrl || null) : null;
      const lessonImageUrl = !ytId && !localVideoUrl ? (payload.lessonImageUrl || null) : null;
      const hasVideo = Boolean(ytId || localVideoUrl);
      const transcriptSegments = Array.isArray(payload.transcriptSegments) ? payload.transcriptSegments : [];

      const normalizeClipTimedLines = (rawLines) => {
        if (!Array.isArray(rawLines) || !rawLines.length) return [];
        const cleaned = rawLines
          .map((l) => {
            const s = Math.max(0, Number(l?.s || 0));
            const t = String(l?.t || "").replace(/\s+/g, " ").trim();
            const words = t.split(/\s+/).filter(Boolean).length;
            const maxNaturalDur = Math.max(3.5, Math.min(12, words / 2.1 + 1.8));
            const e = Number(Math.max(s + 0.5, Math.min(Number(l?.e || s + 2.5), s + maxNaturalDur)).toFixed(1));
            return { s: Number(s.toFixed(1)), e, t };
          })
          .filter((l) => l.t.length > 0 && l.e > l.s + 0.2)
          .sort((a, b) => a.s - b.s);
        if (cleaned.length <= 1) return cleaned;
        const clusters = [[cleaned[0]]];
        for (let i = 1; i < cleaned.length; i++) {
          const prev = clusters[clusters.length - 1][clusters[clusters.length - 1].length - 1];
          if (cleaned[i].s - prev.e > 4.5) clusters.push([cleaned[i]]);
          else clusters[clusters.length - 1].push(cleaned[i]);
        }
        clusters.sort((a, b) => b.length - a.length || a[0].s - b[0].s);
        return clusters[0];
      };

      const hasExactTiming = (clip) =>
        Boolean(clip?.snappedToSentence || (Array.isArray(clip?.timedLines) && clip.timedLines.length > 0));
      const getClipPreRoll = (clip) => (hasExactTiming(clip) ? 0.3 : 2.0);
      const getEffectiveClipStart = (clip) => {
        if (!clip) return 0;
        const normLines = normalizeClipTimedLines(clip.timedLines);
        const baseStart = normLines.length ? normLines[0].s : Number(clip.startSec || 0);
        return Math.max(0, Number((baseStart - getClipPreRoll(clip)).toFixed(1)));
      };

      const getActiveClip = () => videoClips[activeClipIdx] || null;
      const getEffectiveClipEnd = (clip) => {
        if (!clip) return 0;
        const normLines = normalizeClipTimedLines(clip.timedLines);
        const clipPos = videoClips.findIndex((o) => o === clip || o.id === clip.id);
        const nextClip = clipPos >= 0 && clipPos < videoClips.length - 1
          ? videoClips[clipPos + 1]
          : videoClips.find((o) => Number(o.startSec || 0) > Number(clip.startSec || 0) + 4);
        const nextClipStart = nextClip ? Number(nextClip.startSec || 0) : 0;

        if (normLines.length) {
          const lastEnd = normLines[normLines.length - 1].e;
          let targetEnd = lastEnd + 0.5;
          if (nextClip && nextClipStart > normLines[0].s + 2.5) {
            targetEnd = Math.min(targetEnd, nextClipStart - 0.15);
          }
          return Number(Math.max(normLines[0].s + 1.5, targetEnd).toFixed(1));
        }
        const cStart = Math.max(0, Number(clip.startSec || 0));
        const effStart = getEffectiveClipStart(clip);
        const rawEnd = Number(clip.endSec || 0);
        if (!rawEnd) return 0;
        const exact = hasExactTiming(clip);
        const cushionEnd = rawEnd + (exact ? 0.5 : 1.5);
        const transcriptWords = String(clip.transcript || "").trim().split(/\s+/).filter(Boolean).length;
        const wordFloorEnd = (!exact && transcriptWords >= 8)
          ? effStart + Math.ceil(transcriptWords / 3.1) + 0.6
          : cushionEnd;
        let targetEnd = Math.max(cushionEnd, wordFloorEnd);
        if (nextClip && nextClipStart > cStart + 2.5) {
          targetEnd = Math.min(targetEnd, nextClipStart - 0.15);
        }
        return Number(targetEnd.toFixed(1));
      };

      // Build timed transcript lines anchored strictly to the clip's ACTUAL played window [effStart, effEnd]
      // so the transcript never displays lines spoken in the next clip!
      const buildLiveTranscriptLines = (clip) => {
        if (!clip) return [];
        const cStart = getEffectiveClipStart(clip);
        const rawEffEnd = getEffectiveClipEnd(clip) || Number(clip.endSec || cStart + 10);
        const cEnd = Math.max(cStart + 2.5, rawEffEnd);
        const normLines = normalizeClipTimedLines(clip.timedLines);
        if (normLines.length) {
          const playedLines = normLines.filter((l) => l.s < rawEffEnd - 0.15);
          return playedLines.length ? playedLines : [normLines[0]];
        }
        if (transcriptSegments.length) {
          const overlapping = transcriptSegments.filter((seg) => seg.e > cStart && seg.s < rawEffEnd - 0.15);
          if (overlapping.length) return overlapping;
        }
        // Keep each full sentence (>= 4 words) on its own speaker-turn row; only merge tiny 1-3 word
        // micro-fragments (e.g., "I see." or "Didn't. Yes, I did.") so turns highlight one by one!
        const sourceText = String(clip.transcript || paragraphs[clip.paraIdx ?? 0] || "").trim();
        if (!sourceText) return [];
        const sentences = sourceText
          .split(/(?<=[.!?])\s+/)
          .map((x) => x.trim())
          .filter(Boolean);
        const chunks = [];
        let buf = "";
        let bufWords = 0;
        for (const sent of sentences) {
          const w = sent.split(/\s+/).filter(Boolean).length;
          if (!buf) {
            buf = sent;
            bufWords = w;
          } else if (bufWords <= 2) {
            // Short acknowledgement ("I see.", "Didn't.") pairs forward with the next phrase
            buf = `${buf} ${sent}`;
            bufWords += w;
          } else if (bufWords <= 3 && w <= 3 && bufWords + w <= 7) {
            // Rapid-fire micro-exchanges ("Yes, I did. Didn't.") stay compact instead of 1 word per line
            buf = `${buf} ${sent}`;
            bufWords += w;
          } else {
            chunks.push(buf);
            buf = sent;
            bufWords = w;
          }
        }
        if (buf) chunks.push(buf);

        const totalWords = chunks.reduce((acc, s) => acc + Math.max(1, s.split(/\s+/).length), 0);
        const dur = Math.max(3.5, cEnd - cStart);
        let cursor = cStart;
        return chunks.map((txt, i) => {
          const wCount = Math.max(1, txt.split(/\s+/).length);
          const span = i === chunks.length - 1 ? Math.max(1.0, cEnd - cursor) : (wCount / totalWords) * dur;
          const seg = { s: Number(cursor.toFixed(1)), e: Number((cursor + span).toFixed(1)), t: txt };
          cursor += span;
          return seg;
        });
      };

      // Map inline comprehension checks to EVERY caption-grounded clip (1..N): use existing payload.comprehensionItems first,
      // and for legacy 4-question video lessons, synthesize a clean $0.00 clip check strictly from lines ACTUALLY PLAYED in that clip!
      const rawCompItems = Array.isArray(payload.comprehensionItems) ? payload.comprehensionItems : [];
      const clipQuestionsByClipId = new Map();
      if (hasVideo && videoClips.length) {
        const playedTextByClipId = new Map(
          videoClips.map((c) => {
            const lines = buildLiveTranscriptLines(c);
            const txt = lines.length ? lines.map((l) => l.t).join(" ") : String(c.transcript || "");
            return [c.id, txt.replace(/\s+/g, " ").trim()];
          })
        );
        rawCompItems.forEach((q, qIdx) => {
          const targetClipId = Number(q?.clip) || videoClips[qIdx % videoClips.length]?.id || 1;
          if (!clipQuestionsByClipId.has(targetClipId)) {
            clipQuestionsByClipId.set(targetClipId, {
              ...q,
              _qIdx: qIdx,
              _shuffledOpts: shuffleArray((q.options || []).map((opt, origIdx) => ({ text: opt, isCorrect: origIdx === q.correct })))
            });
          }
        });
        let nextFallbackIdx = rawCompItems.length;
        const normSnippet = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
        const pickUniqueQuote = (clipObj) => {
          const myText = playedTextByClipId.get(clipObj.id) || String(clipObj?.transcript || "");
          const otherTextsNorm = videoClips
            .filter((o) => o.id !== clipObj.id)
            .map((o) => normSnippet(playedTextByClipId.get(o.id) || ""));
          const rawSents = myText
            .split(/(?<=[.!?])\s+/)
            .map((s) => s.trim())
            .filter((s) => s.length >= 12);
          const uniqueSents = rawSents.filter((sent) => {
            const n = normSnippet(sent);
            return n.length >= 10 && !otherTextsNorm.some((ot) => ot.includes(n));
          });
          const pool = uniqueSents.length ? uniqueSents : rawSents;
          const best = pool.sort((a, b) => Math.abs(a.length - 52) - Math.abs(b.length - 52))[0] || myText;
          return best.length > 92 ? `${best.slice(0, 89).trim()}…` : best;
        };
        for (const c of videoClips) {
          if (clipQuestionsByClipId.has(c.id)) continue;
          const correctQuote = pickUniqueQuote(c) || c.title || `Key moment in Clip ${c.id}`;
          const correctNorm = normSnippet(correctQuote);
          const otherQuotes = shuffleArray(
            videoClips
              .filter((o) => o.id !== c.id)
              .map((o) => pickUniqueQuote(o))
              .filter((q) => q && normSnippet(q) !== correctNorm && !normSnippet(playedTextByClipId.get(c.id) || "").includes(normSnippet(q)))
          ).slice(0, 3);
          while (otherQuotes.length < 3) {
            otherQuotes.push(`A line from another part of the video (${otherQuotes.length + 1})`);
          }
          const options = [correctQuote, ...otherQuotes];
          clipQuestionsByClipId.set(c.id, {
            clip: c.id,
            question: `Listen closely — which line is actually spoken in Clip ${c.id}?`,
            options,
            correct: 0,
            _qIdx: nextFallbackIdx++,
            _shuffledOpts: shuffleArray(options.map((opt, origIdx) => ({ text: opt, isCorrect: origIdx === 0 })))
          });
        }
      }
      const totalClipChecks = clipQuestionsByClipId.size;
      const solvedClipIds = new Set();
      const visitedClipIds = new Set();
      let readingCompleted = false;

      const checkReadingClipsCompleted = () => {
        if (readingCompleted || !hasVideo || !videoClips.length) return false;
        const allClipsClicked = videoClips.every((c) => visitedClipIds.has(c.id));
        const allChecksDone = totalClipChecks === 0 || solvedClipIds.size >= totalClipChecks;
        if (allClipsClicked && allChecksDone) {
          readingCompleted = true;
          markActivityCompleted?.("e_reading", { celebrate: true });
          return true;
        }
        return false;
      };

      const markClipVisited = (clipObj) => {
        if (!clipObj) return;
        const added = !visitedClipIds.has(clipObj.id);
        visitedClipIds.add(clipObj.id);
        if (added) checkReadingClipsCompleted();
      };

      const fmtClock = (sec) => {
        const s = Math.max(0, Math.floor(Number(sec || 0)));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      };

      let ytPlayer = null;
      let ytReady = false;
      let ytPollTimer = null;
      let stopTimeHandler = null;
      let disposed = false;
      let activeLineIdx = -1;
      let currentLines = [];

      const stopYtPoll = () => {
        if (ytPollTimer) { clearInterval(ytPollTimer); ytPollTimer = null; }
      };

      const ensureYouTubeApi = () =>
        new Promise((resolve) => {
          if (window.YT && typeof window.YT.Player === "function") { resolve(window.YT); return; }
          const prev = window.onYouTubeIframeAPIReady;
          window.onYouTubeIframeAPIReady = () => {
            try { if (typeof prev === "function") prev(); } catch (_) {}
            resolve(window.YT);
          };
          if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
            const tag = document.createElement("script");
            tag.src = "https://www.youtube.com/iframe_api";
            tag.async = true;
            document.head.appendChild(tag);
          }
        });

      const highlightLiveTranscriptAt = (nowSec) => {
        if (!currentLines.length) return;
        let matchIdx = -1;
        for (let i = 0; i < currentLines.length; i++) {
          if (nowSec >= currentLines[i].s - 0.2 && nowSec < currentLines[i].e) {
            matchIdx = i;
            break;
          }
        }
        if (matchIdx < 0 && nowSec < currentLines[0].s && nowSec >= currentLines[0].s - 1.5) {
          matchIdx = 0;
        } else if (matchIdx < 0 && nowSec >= currentLines[currentLines.length - 1].s) {
          matchIdx = currentLines.length - 1;
        }
        if (matchIdx === activeLineIdx) return;
        activeLineIdx = matchIdx;
        const container = document.getElementById("liveTranscriptList");
        if (!container) return;
        container.querySelectorAll("[data-tx-idx]").forEach((row) => {
          const isAct = Number(row.dataset.txIdx) === activeLineIdx;
          row.classList.toggle("active", isAct);
          if (isAct) {
            try { row.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_) {}
          }
        });
      };

      const startYtPoll = () => {
        stopYtPoll();
        ytPollTimer = setInterval(() => {
          if (disposed || document.hidden || !ytPlayer || !ytReady) return;
          try {
            const st = ytPlayer.getPlayerState?.();
            if (st !== 1) return; // Only track while actively PLAYING (0% idle drain!)
            const now = Number(ytPlayer.getCurrentTime?.() || 0);
            highlightLiveTranscriptAt(now);
            const clip = getActiveClip();
            const clipEnd = getEffectiveClipEnd(clip);
            if (!allowPlayBeyondClip && clipEnd > 0) {
              const remain = clipEnd - now;
              if (remain <= 0) {
                ytPlayer.pauseVideo?.();
                ytPlayer.setVolume?.(100);
                stopYtPoll();
                const statusEl = document.getElementById("clipPauseStatus");
                if (statusEl) statusEl.classList.remove("hidden");
              } else if (remain < 0.65) {
                ytPlayer.setVolume?.(Math.max(12, Math.round((remain / 0.65) * 100)));
              } else {
                ytPlayer.setVolume?.(100);
              }
            }
          } catch (_) {}
        }, 140);
      };

      const seekActivePlayerTo = (sec, { beyondClip = false, preRoll = 0 } = {}) => {
        allowPlayBeyondClip = beyondClip;
        const statusEl = document.getElementById("clipPauseStatus");
        if (statusEl) {
          statusEl.classList.add("hidden");
          statusEl.textContent = "✦ Clip finished cleanly at natural break — answer the Clip Check below, replay, or click Keep Watching.";
        }
        const safeSec = Math.max(0, Number(sec || 0) - Number(preRoll || 0));
        if (ytId && ytPlayer && ytReady) {
          try {
            const realDur = Number(ytPlayer.getDuration?.() || 0);
            // Prevent YouTube wrapping back to 0:00 if a legacy clip timestamp exceeds the video's true duration!
            if (realDur > 5 && safeSec >= realDur - 3) {
              ytPlayer.pauseVideo?.();
              stopYtPoll();
              if (statusEl) {
                statusEl.textContent = `This clip's timestamp (${fmtClock(safeSec)}) is past the YouTube video's ${fmtClock(realDur)} end — read the transcript on the right and answer the Clip Check below.`;
                statusEl.classList.remove("hidden");
              }
              return;
            }
            ytPlayer.setVolume?.(100);
            ytPlayer.seekTo?.(safeSec, true);
            ytPlayer.playVideo?.();
            startYtPoll();
          } catch (_) {}
        } else {
          const v = document.getElementById("localClipVideo");
          if (v) {
            try { v.volume = 1; v.currentTime = safeSec; v.play().catch(() => {}); } catch (_) {}
          }
        }
      };

      const renderClipSelectorAndPanels = () => {
        const clip = getActiveClip();
        currentLines = buildLiveTranscriptLines(clip);
        activeLineIdx = -1;

        // Update Clip buttons strip
        const stripEl = document.getElementById("readingClipStrip");
        if (stripEl) {
          stripEl.innerHTML = videoClips.map((c, i) => {
            const hasQ = clipQuestionsByClipId.has(c.id);
            const qDone = solvedClipIds.has(c.id);
            const playedLines = buildLiveTranscriptLines(c);
            const dispStart = playedLines.length ? fmtClock(Math.floor(playedLines[0].s)) : c.startLabel;
            const dispStop = playedLines.length ? fmtClock(Math.ceil(playedLines[playedLines.length - 1].e)) : c.stopLabel;
            return `
              <button type="button" data-cidx="${i}" class="p-2.5 rounded-2xl text-center border transition ${activeClipIdx === i ? "bg-sky-500/22 border-sky-400 text-white" : "glass-soft text-slate-300 hover:border-white/25"}">
                <div class="text-xs font-bold ${qDone ? "text-emerald-300" : "text-sky-300"}">${qDone ? "✓ " : "▶ "}Clip ${c.id}</div>
                <div class="text-[11px] text-slate-400">${esc(dispStart)}–${esc(dispStop)}</div>
                <div class="text-xs font-medium truncate mt-0.5">${esc(c.title)}</div>
                ${hasQ && !qDone ? `<div class="text-[10px] text-amber-300/90 mt-0.5">● Clip Check</div>` : ""}
              </button>
            `;
          }).join("");

          stripEl.querySelectorAll("[data-cidx]").forEach((b) => {
            b.onclick = () => {
              activeClipIdx = Number(b.dataset.cidx);
              allowPlayBeyondClip = false;
              focusOn = true;
              soundEngine.playTap();
              const nextClip = getActiveClip();
              markClipVisited(nextClip);
              renderClipSelectorAndPanels();
              refreshNav?.();
              if (nextClip) {
                seekActivePlayerTo(getEffectiveClipStart(nextClip), { beyondClip: false });
              }
            };
          });
        }

        // Update Live Synchronized Moving Transcript panel
        const txWrap = document.getElementById("liveTranscriptWrap");
        if (txWrap && clip && currentLines.length) {
          txWrap.classList.remove("hidden");
          txWrap.innerHTML = `
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="text-xs font-bold uppercase tracking-wider text-teal-300">✦ Live Synced Transcript · Clip ${clip.id}</div>
              <div class="flex items-center gap-2">
                <button id="replayClipBtn" type="button" class="glass-pill px-3 py-1 rounded-full text-[11px] font-semibold text-sky-200">↺ Replay Clip</button>
                <button id="continueWatchBtn" type="button" class="glass-pill px-3 py-1 rounded-full text-[11px] font-semibold text-amber-200">▶ Keep Watching</button>
              </div>
            </div>
            <div id="clipPauseStatus" class="hidden text-[11px] text-teal-200 bg-teal-500/12 border border-teal-400/35 rounded-xl px-3 py-1.5">
              ✦ Clip finished cleanly at natural break — answer the Clip Check below, replay, or click Keep Watching.
            </div>
            <div id="liveTranscriptList" class="flex-1 space-y-1.5 max-h-[260px] lg:max-h-[340px] overflow-y-auto pr-1" dir="ltr">
              ${currentLines.map((line, i) => `
                <div data-tx-idx="${i}" data-seek="${line.s}" class="live-tx-line px-3 py-2 rounded-xl border border-white/10 bg-white/5 hover:border-sky-400/45 cursor-pointer flex items-start gap-2.5 text-left text-xs sm:text-sm text-slate-200 leading-relaxed">
                  <span class="font-mono text-[10px] text-sky-300/90 pt-0.5 shrink-0">${fmtClock(line.s)}</span>
                  <span class="flex-1">${highlightVocabClientSide(line.t, vocab)}</span>
                </div>
              `).join("")}
            </div>
          `;
          document.getElementById("replayClipBtn").onclick = () => {
            soundEngine.playTap();
            markClipVisited(clip);
            seekActivePlayerTo(getEffectiveClipStart(clip), { beyondClip: false });
          };
          document.getElementById("continueWatchBtn").onclick = () => {
            soundEngine.playTap();
            markClipVisited(clip);
            allowPlayBeyondClip = true;
            const statusEl = document.getElementById("clipPauseStatus");
            if (statusEl) statusEl.classList.add("hidden");
            if (ytId && ytPlayer && ytReady) {
              try { ytPlayer.setVolume?.(100); ytPlayer.playVideo?.(); startYtPoll(); } catch (_) {}
            } else {
              const v = document.getElementById("localClipVideo");
              if (v) { v.volume = 1; v.play().catch(() => {}); }
            }
          };
          txWrap.querySelectorAll("[data-tx-idx]").forEach((row) => {
            row.onclick = (ev) => {
              if (ev.target?.closest?.(".pre-highlighted-vocab")) return; // Preserve instant Word-Clearing Inspector!
              soundEngine.playTap();
              seekActivePlayerTo(Number(row.dataset.seek || 0), { beyondClip: false });
            };
          });
        } else if (txWrap) {
          txWrap.classList.add("hidden");
        }

        // Update Inline Clip Comprehension Check panel
        const qcWrap = document.getElementById("inlineClipCheckWrap");
        const qObj = clip ? clipQuestionsByClipId.get(clip.id) : null;
        if (qcWrap && clip && qObj) {
          const isSolved = solvedClipIds.has(clip.id);
          qcWrap.classList.remove("hidden");
          qcWrap.innerHTML = `
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="text-xs font-bold uppercase tracking-wider text-amber-300">◈ Clip ${clip.id} Check (${solvedClipIds.size} / ${totalClipChecks} complete)</div>
              ${isSolved ? `<span class="text-xs font-bold text-emerald-300">✓ Completed</span>` : `<span class="text-[11px] text-slate-400">Watch Clip ${clip.id}, then answer</span>`}
            </div>
            <p class="text-sm sm:text-base font-bold text-white text-left" dir="ltr">${esc(qObj.question)}</p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2" dir="ltr">
              ${qObj._shuffledOpts.map((opt, oi) => `
                <button type="button" data-clip-opt="${oi}" ${isSolved ? "disabled" : ""} class="px-3.5 py-2.5 rounded-xl border text-left text-xs sm:text-sm font-semibold transition ${isSolved && opt.isCorrect ? "bg-emerald-500/25 border-emerald-400 text-emerald-100" : isSolved ? "opacity-35 border-white/10 text-slate-400" : "glass-soft hover:border-sky-400/70 hover:bg-sky-500/12 text-slate-100"}">
                  <span class="text-sky-300 font-bold mr-1">${oi + 1}.</span> ${esc(opt.text)}
                </button>
              `).join("")}
            </div>
            <div id="inlineClipFb" class="text-xs min-h-[18px] text-left">${isSolved ? `<span class="text-emerald-300 font-bold">✦ Spot on!</span>` : ""}</div>
          `;
          if (!isSolved) {
            qcWrap.querySelectorAll("[data-clip-opt]").forEach((btn) => {
              btn.onclick = () => {
                soundEngine.ensureContext();
                const picked = qObj._shuffledOpts[Number(btn.dataset.clipOpt)];
                if (picked?.isCorrect) {
                  solvedClipIds.add(clip.id);
                  visitedClipIds.add(clip.id);
                  recordScore("e_reading", qObj._qIdx, true, totalClipChecks);
                  const justCompleted = checkReadingClipsCompleted();
                  if (!justCompleted) {
                    soundEngine.playCorrect(solvedClipIds.size);
                    bgFx.sparkle("#34d399");
                  }
                  renderClipSelectorAndPanels();
                } else {
                  recordScore("e_reading", qObj._qIdx, false, totalClipChecks);
                  soundEngine.playGentleMiss();
                  bgFx.coolDown();
                  btn.classList.add("gentle-sway", "opacity-45", "border-rose-400/50");
                  const fb = document.getElementById("inlineClipFb");
                  if (fb) fb.innerHTML = `<span class="text-rose-300">Not quite — replay Clip ${clip.id} and listen closely!</span>`;
                }
              };
            });
          }
        } else if (qcWrap) {
          qcWrap.classList.add("hidden");
        }

        // Sync reading passage focus highlight to active clip paragraph
        const paraWrap = document.getElementById("readingParaWrap");
        if (paraWrap) {
          paraWrap.classList.toggle("focus-ruler-on", focusOn);
          paraWrap.querySelectorAll("[data-para]").forEach((p) => {
            const pIdx = Number(p.dataset.para);
            const isClipPara = Boolean(clip && clip.paraIdx === pIdx);
            p.classList.toggle("focused", isClipPara);
            p.classList.toggle("bg-sky-500/12", isClipPara);
            p.classList.toggle("border-l-2", isClipPara);
            p.classList.toggle("border-sky-400", isClipPara);
            p.classList.toggle("pl-4", isClipPara);
            p.classList.toggle("py-2", isClipPara);
            p.classList.toggle("rounded-r-2xl", isClipPara);
          });
        }
      };

      const renderShell = () => {
        const clip = getActiveClip();
        stageEl.innerHTML = `
          <div class="glide-in max-w-6xl mx-auto space-y-3">
            ${hasVideo ? `
              <div class="${videoClips.length ? "reading-video-transcript-grid grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-stretch" : "max-w-4xl mx-auto"}">
                <div class="${videoClips.length ? "lg:col-span-7 flex flex-col justify-center" : ""}">
                  ${ytId ? `
                    <div class="aspect-video w-full rounded-3xl overflow-hidden border border-sky-400/30 bg-slate-950 shadow-2xl">
                      <div id="ytClipPlayer" class="w-full h-full"></div>
                    </div>
                  ` : `
                    <div class="relative aspect-video w-full rounded-3xl overflow-hidden border border-sky-400/30 bg-slate-950 shadow-2xl">
                      <video id="localClipVideo" src="${esc(localVideoUrl)}" controls playsinline class="w-full h-full object-contain bg-black"></video>
                      <div id="localClipErr" class="hidden absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-950/90 space-y-2">
                        <div class="text-sm font-bold text-amber-200">This browser cannot decode this video format directly</div>
                        <p class="text-xs text-slate-300 max-w-md">Older formats like <code>.mpg</code>/<code>.avi</code> or HEVC require converting to standard <strong>MP4 (H.264)</strong> or <strong>WebM</strong> for inline browser playback. All AI reading text &amp; clips remain ready below.</p>
                      </div>
                    </div>
                  `}
                </div>
                ${videoClips.length ? `
                  <div id="liveTranscriptWrap" class="hidden lg:col-span-5 glass-card rounded-3xl p-3.5 sm:p-4 flex flex-col space-y-2.5 min-h-0"></div>
                ` : ""}
              </div>
            ` : lessonImageUrl ? `
              <div class="w-full max-w-3xl mx-auto rounded-3xl overflow-hidden border border-white/15 bg-slate-950/60 shadow-2xl">
                <img src="${esc(lessonImageUrl)}" alt="Lesson visual scene" class="w-full max-h-[340px] object-cover" />
              </div>
            ` : ""}

            ${hasVideo && videoClips.length ? `<div id="readingClipStrip" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2"></div>` : ""}

            ${hasVideo && totalClipChecks > 0 ? `<div id="inlineClipCheckWrap" class="hidden glass-card rounded-2xl p-4 sm:p-5 space-y-3 border-amber-400/30"></div>` : ""}

            <div id="readingParaWrap" class="${focusOn ? "focus-ruler-on" : ""} py-2 px-2 sm:px-4 space-y-4 leading-relaxed text-base sm:text-[1.06rem] font-light text-slate-100" dir="ltr">
              ${paragraphs.map((p, i) => `
                <p data-para="${i}" class="reading-para ${clip && clip.paraIdx === i ? "focused bg-sky-500/12 border-l-2 border-sky-400 pl-4 py-2 rounded-r-2xl" : "py-0.5"} cursor-pointer">
                  ${highlightVocabClientSide(p, vocab)}
                </p>
              `).join("")}
            </div>
            <div class="text-xs text-slate-400 text-center pt-1">Tap any <span class="vocab-hit text-xs">highlighted word</span> (or double-click any word) to master its meaning, syllables &amp; origin.</div>
            ${(() => {
              const citeList = Array.isArray(payload.citations) ? payload.citations : [];
              const sUrl = payload.sourceUrl && /^https?:\/\//i.test(payload.sourceUrl) ? payload.sourceUrl : null;
              const sTitle = payload.sourceTitle || (citeList[0]?.title) || (sUrl ? sUrl : "");
              if (!sTitle && !sUrl && !citeList.length) return "";
              return `
                <footer id="readingSourceCitation" class="mt-3 pt-3 border-t border-white/10 text-xs text-slate-300 flex flex-wrap items-center justify-center gap-2 text-center">
                  <span class="uppercase tracking-wider text-amber-300/90 font-semibold">Source:</span>
                  ${sUrl
                    ? `<a href="${esc(sUrl)}" target="_blank" rel="noopener noreferrer" class="text-sky-300 hover:text-sky-200 underline underline-offset-2">${esc(sTitle || sUrl)}</a>`
                    : `<span>${esc(sTitle)}</span>`}
                  ${citeList.slice(0, 3).map((c) => c?.uri && /^https?:\/\//i.test(c.uri) && c.uri !== sUrl
                    ? `<a href="${esc(c.uri)}" target="_blank" rel="noopener noreferrer" class="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-sky-300 hover:text-white">${esc(c.title || c.uri)}</a>`
                    : "").join("")}
                </footer>
              `;
            })()}
          </div>
        `;

        // Initialize official YouTube IFrame Player API once for smooth natural-pause playback + live transcript sync
        if (ytId) {
          ensureYouTubeApi().then((YT) => {
            if (disposed || !document.getElementById("ytClipPlayer")) return;
            const startClip = getActiveClip();
            ytPlayer = new YT.Player("ytClipPlayer", {
              videoId: ytId,
              playerVars: {
                rel: 0,
                modestbranding: 1,
                playsinline: 1,
                start: Math.max(0, Math.floor(getEffectiveClipStart(startClip)))
              },
              events: {
                onReady: () => {
                  if (disposed) return;
                  ytReady = true;
                },
                onStateChange: (ev) => {
                  if (disposed) return;
                  ytReady = true;
                  if (ev.data === 1) {
                    markClipVisited(getActiveClip());
                    try { highlightLiveTranscriptAt(Number(ytPlayer?.getCurrentTime?.() || 0)); } catch (_) {}
                    startYtPoll();
                  } else {
                    stopYtPoll();
                  }
                }
              }
            });
          });
        }

        // Wire HTML5 local video clip start/end auto-seek with natural sentence-finish buffer + live transcript sync
        const vidEl = document.getElementById("localClipVideo");
        const vidErr = document.getElementById("localClipErr");
        if (vidEl) {
          const showCodecErr = () => { if (vidErr) vidErr.classList.remove("hidden"); };
          vidEl.addEventListener("error", showCodecErr, { once: true });
          const checkVideoTrack = () => {
            if (vidEl.readyState >= 1 && vidEl.videoWidth === 0) showCodecErr();
          };
          vidEl.addEventListener("loadedmetadata", checkVideoTrack, { once: true });

          const seekToClip = () => {
            const c = getActiveClip();
            if (!c) return;
            try { vidEl.volume = 1; vidEl.currentTime = Math.max(0, Number(c.startSec || 0)); } catch (_) {}
          };
          if (vidEl.readyState >= 1) seekToClip();
          else vidEl.addEventListener("loadedmetadata", seekToClip, { once: true });

          stopTimeHandler = () => {
            highlightLiveTranscriptAt(vidEl.currentTime);
            const c = getActiveClip();
            const clipEnd = getEffectiveClipEnd(c);
            if (allowPlayBeyondClip || !clipEnd) return;
            const remain = clipEnd - vidEl.currentTime;
            if (remain <= 0) {
              vidEl.pause();
              vidEl.volume = 1;
              const statusEl = document.getElementById("clipPauseStatus");
              if (statusEl) statusEl.classList.remove("hidden");
            } else if (remain < 0.65) {
              vidEl.volume = Math.max(0.05, remain / 0.65);
            } else if (vidEl.volume < 0.99) {
              vidEl.volume = 1;
            }
          };
          vidEl.addEventListener("timeupdate", stopTimeHandler);
        }

        const rulerBtn = document.getElementById("rulerToggleBtn");
        if (rulerBtn) {
          rulerBtn.onclick = () => {
            focusOn = !focusOn;
            soundEngine.playTap();
            rulerBtn.textContent = focusOn ? "✦ Focus Ruler: ON" : "Focus Ruler: OFF";
            rulerBtn.className = `px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${focusOn ? "bg-sky-400 text-slate-950 border-sky-300" : "glass-pill text-slate-200"}`;
            const wrap = document.getElementById("readingParaWrap");
            if (wrap) wrap.classList.toggle("focus-ruler-on", focusOn);
          };
        }
        stageEl.querySelectorAll("[data-para]").forEach((p) => {
          p.onclick = () => {
            if (!focusOn) return;
            stageEl.querySelectorAll(".reading-para").forEach((el) => el.classList.remove("focused"));
            p.classList.add("focused");
          };
        });

        renderClipSelectorAndPanels();
      };

      const selectClipAt = (nextIdx, { autoPlay = true } = {}) => {
        if (!videoClips.length) return;
        activeClipIdx = Math.max(0, Math.min(videoClips.length - 1, nextIdx));
        allowPlayBeyondClip = false;
        focusOn = true;
        const nextClip = getActiveClip();
        markClipVisited(nextClip);
        renderClipSelectorAndPanels();
        refreshNav?.();
        if (autoPlay && nextClip) {
          seekActivePlayerTo(getEffectiveClipStart(nextClip), { beyondClip: false });
        }
      };

      if (hasVideo && videoClips.length > 1 && registerNavInterceptor) {
        registerNavInterceptor({
          canNext: () => activeClipIdx < videoClips.length - 1,
          next: () => {
            soundEngine.playTap();
            selectClipAt(activeClipIdx + 1, { autoPlay: true });
          },
          canPrev: () => activeClipIdx > 0,
          prev: () => {
            soundEngine.playTap();
            selectClipAt(activeClipIdx - 1, { autoPlay: true });
          }
        });
      }

      renderShell();
      registerCleanup(() => {
        disposed = true;
        stopYtPoll();
        if (ytPlayer) {
          try { ytPlayer.destroy(); } catch (_) {}
          ytPlayer = null;
        }
        const v = document.getElementById("localClipVideo");
        if (v) {
          v.pause();
          if (stopTimeHandler) v.removeEventListener("timeupdate", stopTimeHandler);
        }
      });
    },

    // -------------------------------------------------------------------------
    // (f) LISTENING / SPEAKING — COMPACT VOICE-REACTIVE WAVEFORM STUDIO
    // -------------------------------------------------------------------------
    f_listening() {
      let speed = 0.94, playing = false, rafId = null, fallbackPhase = 0, manualStop = false, disposed = false, listeningCompleted = false;
      const hasMp3 = Boolean(payload.listeningAudioUrl);
      stageEl.innerHTML = `
        <div class="glide-in max-w-5xl mx-auto space-y-2.5">
          <!-- Slim single-strip Listening controls + compact live voice-reactive wave flicker -->
          <div class="glass-card rounded-2xl px-3 py-2 flex flex-wrap items-center gap-2 sm:gap-2.5">
            <button id="playAudioBtn" type="button" class="luminous-btn px-4 py-1.5 rounded-full text-xs shrink-0">▶ Play Audio</button>
            <div class="flex-1 min-w-[150px] h-[36px] rounded-xl bg-slate-950/75 border border-white/10 overflow-hidden flex items-center">
              <canvas id="waveCanvas" height="36" class="w-full h-full block"></canvas>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              ${[0.75, 0.94, 1.05].map((r) => `<button type="button" data-spd="${r}" class="spd-btn px-2.5 py-1 rounded-full text-[11px] font-bold border text-center transition ${r === speed ? "bg-sky-400 text-slate-950 border-sky-300" : "glass-pill text-slate-300"}">${r}×</button>`).join("")}
            </div>
            <button id="revealAllBtn" type="button" class="glass-pill px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold text-slate-200 shrink-0">Reveal / Frost</button>
          </div>
          <div class="glass-card rounded-2xl p-4 sm:p-5 space-y-2" dir="ltr">
            <div class="text-xs font-semibold text-sky-300 text-center">Frosted Karaoke Transcript — listen first, then tap any line to unblur:</div>
            ${paragraphs.map((line, i) => `<p data-bline="${i}" class="blur-line text-sm sm:text-[0.95rem] leading-relaxed text-slate-100 p-2.5 rounded-xl bg-white/5">${highlightVocabClientSide(line, vocab)}</p>`).join("")}
          </div>
        </div>
      `;

      const wc = document.getElementById("waveCanvas");
      const wctx = wc.getContext("2d");
      let timeBuf = null;

      const drawRestingLine = () => {
        if (!wc || !wctx) return;
        const W = wc.clientWidth || 320;
        const H = wc.clientHeight || 36;
        if (wc.width !== W) wc.width = W;
        if (wc.height !== H) wc.height = H;
        wctx.clearRect(0, 0, W, H);
        const mid = H / 2;
        const grad = wctx.createLinearGradient(0, 0, W, 0);
        grad.addColorStop(0, "rgba(125,211,252,0.08)");
        grad.addColorStop(0.5, "rgba(125,211,252,0.38)");
        grad.addColorStop(1, "rgba(52,211,153,0.08)");
        wctx.strokeStyle = grad;
        wctx.lineWidth = 1.4;
        wctx.beginPath();
        wctx.moveTo(6, mid);
        wctx.lineTo(W - 6, mid);
        wctx.stroke();
      };

      const stopWaveLoop = () => {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        drawRestingLine();
      };

      const drawLiveWave = () => {
        if (!playing || !wc || !wctx) {
          stopWaveLoop();
          return;
        }
        rafId = requestAnimationFrame(drawLiveWave);
        if (document.hidden) return;

        const W = wc.clientWidth || 320;
        const H = wc.clientHeight || 36;
        if (wc.width !== W) wc.width = W;
        if (wc.height !== H) wc.height = H;
        wctx.clearRect(0, 0, W, H);

        const mid = H / 2;
        const analyser = hasMp3 ? soundEngine.getSpeechAnalyser() : null;
        let hasLiveSignal = false;
        let rms = 0;

        if (analyser) {
          if (!timeBuf || timeBuf.length !== analyser.fftSize) {
            timeBuf = new Uint8Array(analyser.fftSize);
          }
          analyser.getByteTimeDomainData(timeBuf);
          let sumSq = 0;
          for (let i = 0; i < timeBuf.length; i++) {
            const v = (timeBuf[i] - 128) / 128;
            sumSq += v * v;
          }
          rms = Math.sqrt(sumSq / timeBuf.length);
          hasLiveSignal = true;
        }

        const grad = wctx.createLinearGradient(0, 0, W, 0);
        grad.addColorStop(0, "rgba(56,189,248,0.18)");
        grad.addColorStop(0.28, "#7dd3fc");
        grad.addColorStop(0.55, "#2dd4bf");
        grad.addColorStop(0.8, "#fbbf24");
        grad.addColorStop(1, "rgba(250,204,21,0.18)");

        const drawRibbon = (ampScale, lineWidth, alpha) => {
          wctx.save();
          wctx.globalAlpha = alpha;
          wctx.strokeStyle = grad;
          wctx.lineWidth = lineWidth;
          wctx.lineCap = "round";
          wctx.lineJoin = "round";
          wctx.beginPath();

          const points = 72;
          const maxSwing = H * 0.44;
          for (let i = 0; i <= points; i++) {
            const frac = i / points;
            const x = 6 + frac * (W - 12);
            // Smooth Hann window tapers cleanly to 0 at both left/right edges
            const win = Math.sin(Math.PI * frac);
            const env = win * win;
            let sample = 0;
            if (hasLiveSignal && timeBuf) {
              const idx = Math.min(timeBuf.length - 1, Math.floor(frac * timeBuf.length));
              const raw = (timeBuf[idx] - 128) / 128;
              // Gently amplify quiet speech so syllables flicker clearly while pauses sit flat
              const boost = rms > 0.008 ? Math.min(2.8, 1.35 + rms * 5.5) : 0.35;
              sample = Math.max(-1, Math.min(1, raw * boost));
            } else {
              // Subtle voice-cadence fallback only when browser speechSynthesis is used (no MP3)
              const cadence = Math.max(0, Math.sin(fallbackPhase * 0.45) * 0.65 + 0.35);
              sample = (
                Math.sin(frac * 24 + fallbackPhase * 3.1) * 0.55 +
                Math.sin(frac * 42 - fallbackPhase * 4.7) * 0.3
              ) * cadence * 0.6;
            }
            const y = mid + sample * maxSwing * env * ampScale;
            if (i === 0) wctx.moveTo(x, y);
            else wctx.lineTo(x, y);
          }
          wctx.stroke();
          wctx.restore();
        };

        // Soft outer halo flicker + crisp core oscilloscope filament
        drawRibbon(1.12, 3.2, rms > 0.01 ? 0.28 : 0.12);
        drawRibbon(1.0, 1.75, rms > 0.01 || !hasLiveSignal ? 0.96 : 0.48);
        fallbackPhase += 0.09;
      };

      drawRestingLine();
      const onResize = () => { if (!playing) drawRestingLine(); };
      window.addEventListener("resize", onResize);

      document.getElementById("playAudioBtn").onclick = (e) => {
        soundEngine.ensureContext();
        if (playing) {
          manualStop = true;
          playing = false;
          soundEngine.stopSpeech();
          e.target.textContent = "▶ Play Audio";
          stopWaveLoop();
        } else {
          manualStop = false;
          playing = true;
          e.target.textContent = "⏹ Stop Audio";
          if (!rafId) rafId = requestAnimationFrame(drawLiveWave);
          soundEngine.playAudioOrSpeak(payload.listeningAudioUrl || null, paragraphs.join(" "), {
            rate: speed,
            onEnd: () => {
              playing = false;
              stopWaveLoop();
              const b = document.getElementById("playAudioBtn");
              if (b) b.textContent = "▶ Play Audio";
              if (!manualStop && !disposed && !listeningCompleted) {
                listeningCompleted = true;
                markActivityCompleted?.("f_listening", { celebrate: true });
              }
            }
          });
        }
      };
      stageEl.querySelectorAll(".spd-btn").forEach((b) => {
        b.onclick = () => {
          speed = Number(b.dataset.spd); soundEngine.playTap();
          stageEl.querySelectorAll(".spd-btn").forEach((x) => {
            const active = Number(x.dataset.spd) === speed;
            x.className = `spd-btn px-2.5 py-1 rounded-full text-[11px] font-bold border text-center transition ${active ? "bg-sky-400 text-slate-950 border-sky-300" : "glass-pill text-slate-300"}`;
          });
        };
      });
      stageEl.querySelectorAll("[data-bline]").forEach((p) => { p.onclick = () => { p.classList.toggle("revealed"); soundEngine.playTap(); }; });
      document.getElementById("revealAllBtn").onclick = () => {
        const all = [...stageEl.querySelectorAll("[data-bline]")];
        const show = all.some((p) => !p.classList.contains("revealed"));
        all.forEach((p) => p.classList.toggle("revealed", show));
        soundEngine.playTap();
      };
      registerCleanup(() => {
        disposed = true;
        manualStop = true;
        playing = false;
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
        window.removeEventListener("resize", onResize);
      });
    },

    // -------------------------------------------------------------------------
    // (g) COMPREHENSION — CLIP-LINKED STUDIO DECK + INLINE VIDEO REPLAY + 50/50 LANTERN
    // -------------------------------------------------------------------------
    g_comp() {
      const items = Array.isArray(payload.comprehensionItems) && payload.comprehensionItems.length
        ? payload.comprehensionItems
        : [{ clip: 1, question: `What is the main topic of "${payload.TITLE}"?`, options: [payload.THEME, "Unrelated topic A", "Unrelated topic B", "Unrelated topic C"], correct: 0 }];
      const ytId = payload.youtubeVideoId || null;
      const localVideoUrl = !ytId ? (payload.lessonVideoUrl || null) : null;
      const hasVideo = Boolean((ytId || localVideoUrl) && videoClips.length);
      let idx = 0, score = 0, hintUsed = false, locked = false, showVideo = false, nextTimer = null;
      let cachedForIdx = -1, cachedOpts = [];
      let compStopHandler = null;

      const clearCompVideo = () => {
        const v = document.getElementById("compLocalVideo");
        if (v) {
          v.pause();
          if (compStopHandler) v.removeEventListener("timeupdate", compStopHandler);
        }
        compStopHandler = null;
      };

      const draw = () => {
        clearCompVideo();
        const q = items[idx % items.length];
        if (cachedForIdx !== idx) {
          cachedForIdx = idx;
          cachedOpts = shuffleArray((q.options || []).map((opt, origIdx) => ({ text: opt, isCorrect: origIdx === q.correct })));
        }
        const clipObj = videoClips.find((c) => c.id === q.clip) || videoClips[0] || null;
        const wrongPositions = cachedOpts.map((o, i) => (!o.isCorrect ? i : -1)).filter((i) => i >= 0);
        const hiddenIdx = hintUsed ? wrongPositions.slice(0, 2) : [];
        const ytEmbed = ytId && clipObj
          ? `https://www.youtube.com/embed/${encodeURIComponent(ytId)}?rel=0&modestbranding=1&start=${clipObj.startSec || 0}&end=${(clipObj.endSec || 0) + 2}&autoplay=1`
          : null;

        stageEl.innerHTML = `
          <div class="glide-in max-w-3xl mx-auto space-y-3 text-center">
            <div class="flex items-center justify-between flex-wrap gap-2">
              <span class="text-xs text-sky-300 font-semibold">${clipObj ? `Linked to Clip ${clipObj.id}: ${esc(clipObj.title)} (${esc(clipObj.startLabel)}–${esc(clipObj.stopLabel)})` : "Passage Comprehension"}</span>
              <span class="text-xs font-bold text-emerald-300">Score ${score} &middot; Q${(idx % items.length) + 1}/${items.length}</span>
            </div>
            <div class="glass-card rounded-3xl p-5 sm:p-6 space-y-4">
              <div class="flex items-center justify-center sm:justify-between flex-wrap gap-2">
                <button id="compClipBtn" type="button" class="px-4 py-1.5 rounded-full text-xs font-bold bg-sky-500/25 hover:bg-sky-500/40 text-sky-100 border border-sky-400/50 transition">
                  ${hasVideo ? (showVideo ? `✕ Hide Clip ${clipObj?.id || 1}` : `▶ Watch Clip ${clipObj?.id || 1} (${esc(clipObj?.startLabel || "0:00")})`) : "🔊 Replay Passage Clue"}
                </button>
                <button id="compHintBtn" type="button" class="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-amber-400/15 text-amber-200 border border-amber-400/35">◈ 50/50 Hint Lantern</button>
              </div>

              ${showVideo && hasVideo ? (
                ytEmbed ? `
                  <div class="aspect-video w-full max-w-xl mx-auto rounded-2xl overflow-hidden border border-sky-400/35 bg-black">
                    <iframe src="${ytEmbed}" class="w-full h-full" allow="autoplay; encrypted-media" allowfullscreen title="Question Clip"></iframe>
                  </div>
                ` : `
                  <div class="aspect-video w-full max-w-xl mx-auto rounded-2xl overflow-hidden border border-sky-400/35 bg-black">
                    <video id="compLocalVideo" src="${esc(localVideoUrl)}" controls playsinline class="w-full h-full object-contain"></video>
                  </div>
                `
              ) : ""}

              <h2 class="text-lg sm:text-xl font-bold leading-snug">${esc(q.question)}</h2>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                ${cachedOpts.map((opt, i) => `
                  <button type="button" data-copt="${i}" ${hiddenIdx.includes(i) ? "disabled" : ""}
                    class="p-3.5 rounded-2xl border text-center text-sm font-semibold transition ${hiddenIdx.includes(i) ? "opacity-20 border-white/5" : "glass-soft hover:border-sky-400/70 hover:bg-sky-500/12"}">
                    <span class="text-sky-300 font-bold mr-1">${i + 1}.</span> ${esc(opt.text)}
                  </button>
                `).join("")}
              </div>
              <div id="compFb" class="text-xs min-h-[20px]"></div>
            </div>
          </div>
        `;

        if (showVideo && localVideoUrl && clipObj) {
          const v = document.getElementById("compLocalVideo");
          if (v) {
            const cStart = Math.max(0, Number(clipObj.startSec || 0));
            const cEnd = clipObj.endSec ? Number(clipObj.endSec) + 1.8 : 0;
            const startPlay = () => {
              v.volume = 1;
              v.currentTime = cStart;
              v.play().catch(() => {});
            };
            if (v.readyState >= 1) startPlay();
            else v.addEventListener("loadedmetadata", startPlay, { once: true });
            compStopHandler = () => {
              if (!cEnd) return;
              const rem = cEnd - v.currentTime;
              if (rem <= 0) { v.pause(); v.volume = 1; }
              else if (rem < 0.65) { v.volume = Math.max(0.05, rem / 0.65); }
            };
            v.addEventListener("timeupdate", compStopHandler);
          }
        }

        document.getElementById("compClipBtn").onclick = () => {
          soundEngine.ensureContext();
          if (hasVideo) {
            showVideo = !showVideo;
            soundEngine.playTap();
            draw();
          } else {
            const text = clipObj?.transcript || paragraphs[clipObj?.paraIdx ?? 0] || paragraphs[0] || "";
            soundEngine.speak(text);
          }
        };
        document.getElementById("compHintBtn").onclick = () => {
          hintUsed = true;
          recordScore("g_comp", idx % items.length, false, items.length, null, { hintUsed: true });
          soundEngine.playTap();
          draw();
        };
        stageEl.querySelectorAll("[data-copt]").forEach((b) => {
          b.onclick = () => {
            if (locked) return;
            soundEngine.ensureContext();
            const picked = cachedOpts[Number(b.dataset.copt)];
            if (picked && picked.isCorrect) {
              const isSetEnd = (idx % items.length) === items.length - 1;
              locked = true; score += 100;
              recordScore("g_comp", idx % items.length, true, items.length);
              b.className = "p-3.5 rounded-2xl border text-center text-sm font-bold bg-emerald-500/25 border-emerald-400 text-emerald-100";
              document.getElementById("compFb").innerHTML = `<span class="text-emerald-300 font-bold">✦ Spot on!</span>`;
              if (isSetEnd && finishExerciseWithReplay) {
                finishExerciseWithReplay();
              } else {
                soundEngine.playCorrect(2); bgFx.sparkle("#34d399");
                nextTimer = setTimeout(() => { idx++; hintUsed = false; locked = false; showVideo = false; draw(); }, 1100);
              }
            } else {
              recordScore("g_comp", idx % items.length, false, items.length);
              soundEngine.playGentleMiss(); bgFx.coolDown();
              b.classList.add("gentle-sway", "opacity-45", "border-rose-400/50");
              document.getElementById("compFb").innerHTML = `<span class="text-rose-300">Try watching the linked clip clue!</span>`;
            }
          };
        });
      };
      draw();
      registerCleanup(() => { clearCompVideo(); if (nextTimer) clearTimeout(nextTimer); });
    },

    // -------------------------------------------------------------------------
    // (h) MIXED QUIZ (MCQ + INLINE DROPDOWN)
    // -------------------------------------------------------------------------
    h_quiz() {
      const items = Array.isArray(payload.quizItems) && payload.quizItems.length ? payload.quizItems : [];
      if (!items.length) {
        stageEl.innerHTML = `<div class="p-10 text-center text-sm text-slate-400">No quiz items in this lesson.</div>`;
        return;
      }
      let idx = 0, score = 0, locked = false, nextTimer = null;
      let cachedForIdx = -1, cachedQuizOpts = [];
      const draw = () => {
        const q = items[idx % items.length];
        const qSplit = q.kind === "mcq" ? null : normalizeBlankSplit(q.before, q.after);
        if (cachedForIdx !== idx) {
          cachedForIdx = idx;
          cachedQuizOpts = q.kind === "mcq"
            ? shuffleArray((q.options || []).map((o, origIdx) => ({ text: o, isCorrect: origIdx === q.correct })))
            : shuffleArray(q.options || []);
        }
        stageEl.innerHTML = `
          <div class="glide-in max-w-2xl mx-auto space-y-4 text-center">
            <div class="flex items-center justify-end">
              <span class="text-xs font-bold text-sky-300">Score ${score} &middot; Q${(idx % items.length) + 1}/${items.length}</span>
            </div>
            <div class="glass-card rounded-3xl p-6 space-y-5">
              ${q.kind === "mcq" ? `
                <h2 class="text-lg sm:text-xl font-bold">${esc(q.prompt)}</h2>
                <div class="space-y-2.5">
                  ${cachedQuizOpts.map((o, i) => `<button type="button" data-qopt="${i}" class="w-full p-4 rounded-2xl glass-soft hover:border-sky-400/70 text-center text-sm font-semibold transition">${esc(o.text)}</button>`).join("")}
                </div>
              ` : `
                <div class="text-xs uppercase tracking-wider text-sky-300 font-bold">Complete the Sentence</div>
                <div class="text-lg sm:text-xl font-bold leading-loose" dir="ltr">
                  ${esc(qSplit.before)}<select id="quizSel" class="${qSplit.before ? "mx-1" : "me-1"} px-3 py-1.5 rounded-xl bg-slate-900 border border-sky-400/60 text-sky-200 text-base font-bold outline-none">
                    <option value="">Choose…</option>
                    ${cachedQuizOpts.map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join("")}
                  </select>${esc(qSplit.after)}
                </div>
                <button id="checkDropBtn" type="button" class="luminous-btn px-5 py-2 rounded-full text-xs">Check Answer</button>
              `}
              <div id="hqFb" class="text-xs min-h-[20px]"></div>
            </div>
          </div>
        `;
        if (q.kind === "mcq") {
          stageEl.querySelectorAll("[data-qopt]").forEach((b) => {
            b.onclick = () => {
              if (locked) return;
              soundEngine.ensureContext();
              const picked = cachedQuizOpts[Number(b.dataset.qopt)];
              if (picked && picked.isCorrect) {
                const isSetEnd = (idx % items.length) === items.length - 1;
                locked = true; score += 100;
                recordScore("h_quiz", idx % items.length, true, items.length);
                b.classList.add("bg-emerald-500/25", "border-emerald-400", "text-emerald-100");
                if (isSetEnd && finishExerciseWithReplay) {
                  finishExerciseWithReplay();
                } else {
                  soundEngine.playCorrect(2); bgFx.sparkle("#7dd3fc");
                  nextTimer = setTimeout(() => { idx++; locked = false; draw(); }, 1050);
                }
              } else {
                recordScore("h_quiz", idx % items.length, false, items.length);
                soundEngine.playGentleMiss(); b.classList.add("gentle-sway", "opacity-45");
              }
            };
          });
        } else {
          document.getElementById("checkDropBtn").onclick = () => {
            if (locked) return;
            soundEngine.ensureContext();
            if (document.getElementById("quizSel").value === q.answer) {
              const isSetEnd = (idx % items.length) === items.length - 1;
              locked = true; score += 100;
              recordScore("h_quiz", idx % items.length, true, items.length);
              if (isSetEnd && finishExerciseWithReplay) {
                finishExerciseWithReplay();
              } else {
                soundEngine.playCorrect(2); bgFx.sparkle("#34d399");
                nextTimer = setTimeout(() => { idx++; locked = false; draw(); }, 1050);
              }
            } else {
              recordScore("h_quiz", idx % items.length, false, items.length);
              soundEngine.playGentleMiss();
              document.getElementById("hqFb").innerHTML = `<span class="text-rose-300">Try another choice.</span>`;
            }
          };
        }
      };
      draw();
      registerCleanup(() => { if (nextTimer) clearTimeout(nextTimer); });
    },

    // -------------------------------------------------------------------------
    // (l) TRUE / FALSE — LUMINOUS DUAL-ORB DECK
    // -------------------------------------------------------------------------
    l_true_false() {
      const items = Array.isArray(payload.trueFalseItems) && payload.trueFalseItems.length ? payload.trueFalseItems : [];
      if (!items.length) {
        stageEl.innerHTML = `<div class="p-10 text-center text-sm text-slate-400">No True/False items in this lesson.</div>`;
        return;
      }
      let idx = 0, streak = 0, fb = "", completedSet = false;
      const draw = () => {
        const cur = items[idx % items.length];
        stageEl.innerHTML = `
          <div class="glide-in max-w-2xl mx-auto space-y-4 text-center">
            <div class="flex items-center justify-end">
              <span class="text-xs font-bold text-sky-300">Streak ${streak} &middot; ${(idx % items.length) + 1}/${items.length}</span>
            </div>
            <div id="tfCard" class="glass-card rounded-3xl p-8"><p class="text-xl sm:text-2xl font-bold leading-snug">“${esc(cur.statement)}”</p></div>
            <div class="grid grid-cols-2 gap-4">
              <button id="tfTrue" type="button" class="glass-card py-6 rounded-3xl border-emerald-400/45 hover:border-emerald-300 text-lg font-bold text-emerald-200 text-center">✦ True</button>
              <button id="tfFalse" type="button" class="glass-card py-6 rounded-3xl border-rose-400/45 hover:border-rose-300 text-lg font-bold text-rose-200 text-center">◈ False</button>
            </div>
            <div id="tfFb" class="text-xs text-slate-300 min-h-[26px]">${fb}</div>
          </div>
        `;
        const judge = (val) => {
          if (completedSet) return;
          soundEngine.ensureContext();
          if (val === Boolean(cur.answer)) {
            const isSetEnd = (idx % items.length) === items.length - 1;
            streak++;
            recordScore("l_true_false", idx % items.length, true, items.length);
            fb = `<span class="text-emerald-300 font-bold">✦ Spot on!</span> ${esc(cur.explain || "")}`;
            if (isSetEnd && finishExerciseWithReplay) {
              completedSet = true;
              const fbEl = document.getElementById("tfFb");
              if (fbEl) fbEl.innerHTML = fb;
              finishExerciseWithReplay();
            } else {
              soundEngine.playCorrect(streak); bgFx.sparkle("#34d399");
              idx++; draw();
            }
          } else {
            streak = 0;
            recordScore("l_true_false", idx % items.length, false, items.length);
            soundEngine.playGentleMiss(); bgFx.coolDown();
            document.getElementById("tfCard").classList.add("gentle-sway");
            document.getElementById("tfFb").innerHTML = `<span class="text-rose-300 font-semibold">Look closer:</span> ${esc(cur.explain || "")}`;
          }
        };
        document.getElementById("tfTrue").onclick = () => judge(true);
        document.getElementById("tfFalse").onclick = () => judge(false);
      };
      draw();
    }
  };
}
