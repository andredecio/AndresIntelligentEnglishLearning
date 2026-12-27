// public/js/session/tabsGames.js
// Stage 3B Signature Games (Bridge Builder, Unscramble, Gap Text, 3D Flashcards,
// Lantern Lexicon Canvas, Constellation Wordsearch, Illuminated Crossword, Starlight Cipher)
// & Stage 4 Expansion (Luminous Question Wheel, Opt-In AI Chat, Opt-In Acoustic Voice Quiz)

import { soundEngine } from "../soundEngine.js?v=perf16";
import { seededShuffle, hashSeed } from "./roomSync.js";
import { esc, normalizeBlankSplit, buildInflectedForms } from "./tabsCore.js?v=vocab43";
import { functions, storage } from "../../firebase-services.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-functions.js";
import { ref, uploadBytes } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-storage.js";

function buildProceduralWordsearch(words, seed = null) {
  // Mulberry32 PRNG (deterministic in Room mode via hashSeed, fresh random in Solo mode)
  let a = (seed != null ? (typeof seed === "number" ? seed : hashSeed(String(seed))) : (Date.now() ^ Math.floor(Math.random() * 0xffffffff))) >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const shuffleArr = (arr) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const unique = [...new Set(words.map((w) => String(w || "").toUpperCase().replace(/[^A-Z]/g, "")))]
    .filter((w) => w.length >= 3 && w.length <= 14)
    .slice(0, 15);
  const longest = unique.reduce((m, w) => Math.max(m, w.length), 8);
  const baseMin = unique.length > 10 ? 14 : unique.length > 6 ? 12 : 10;
  const baseMax = unique.length > 10 ? 16 : unique.length > 6 ? 14 : 13;
  const size = Math.max(baseMin, Math.min(baseMax, longest + (unique.length > 10 ? 3 : 2)));
  const grid = Array.from({ length: size }, () => Array(size).fill(""));

  // All 8 directions: horizontal, vertical, diagonal (forward & reversed!)
  const DIRS = [
    { dr: 0, dc: 1, kind: "H" },
    { dr: 1, dc: 0, kind: "V" },
    { dr: 1, dc: 1, kind: "D" },
    { dr: -1, dc: 1, kind: "D" },
    { dr: 0, dc: -1, kind: "HR" },
    { dr: -1, dc: 0, kind: "VR" },
    { dr: -1, dc: -1, kind: "DR" },
    { dr: 1, dc: -1, kind: "DR" }
  ];

  // Place longest words first (with randomized tie-breaks) so vertical/diagonal placements succeed easily
  const toPlace = shuffleArr(unique).sort((x, y) => y.length - x.length);
  // Cycle preferred orientation buckets so every grid mixes Horizontal, Vertical, Diagonal & Reversed!
  const kindBuckets = shuffleArr([["V", "VR"], ["D", "DR"], ["H", "HR"], ["VR", "DR", "HR"], ["D", "V"], ["H", "D", "V"]]);
  const placed = [];

  toPlace.forEach((word, wIdx) => {
    const preferredKinds = new Set(kindBuckets[wIdx % kindBuckets.length]);
    const dirOrder = [
      ...shuffleArr(DIRS.filter((d) => preferredKinds.has(d.kind))),
      ...shuffleArr(DIRS.filter((d) => !preferredKinds.has(d.kind)))
    ];

    let bestCandidate = null;
    for (const dir of dirOrder) {
      const candidates = [];
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          const endR = r + dir.dr * (word.length - 1);
          const endC = c + dir.dc * (word.length - 1);
          if (endR < 0 || endR >= size || endC < 0 || endC >= size) continue;
          let ok = true;
          let overlaps = 0;
          const coords = [];
          for (let i = 0; i < word.length; i++) {
            const nr = r + dir.dr * i;
            const nc = c + dir.dc * i;
            const cur = grid[nr][nc];
            if (cur && cur !== word[i]) {
              ok = false;
              break;
            }
            if (cur === word[i]) overlaps++;
            coords.push(`${nr}-${nc}`);
          }
          if (ok) candidates.push({ r, c, dir, coords, overlaps, tie: rand() });
        }
      }
      if (candidates.length) {
        // Prefer crossings/intersections slightly while keeping starting positions unpredictable
        candidates.sort((x, y) => (y.overlaps > 0 ? 1 : 0) - (x.overlaps > 0 ? 1 : 0) || x.tie - y.tie);
        bestCandidate = candidates[0];
        break;
      }
    }

    if (bestCandidate) {
      for (let i = 0; i < word.length; i++) {
        const nr = bestCandidate.r + bestCandidate.dir.dr * i;
        const nc = bestCandidate.c + bestCandidate.dir.dc * i;
        grid[nr][nc] = word[i];
      }
      placed.push({ word, coords: bestCandidate.coords });
    }
  });

  // Shuffle pill order independently so word pills never mirror grid layout
  const displayPlaced = shuffleArr(placed);

  // Fill remaining cells with natural randomized English letters (never periodic!)
  const weightedAlpha = "EEEEAAAARRRRIIIIOOOOTTTTNNNNSSSSLLLLCCCCUUUDDDPPPMMMHHHGGGBBFFYYWWKKVVXZJQ";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!grid[r][c]) {
        grid[r][c] = weightedAlpha[Math.floor(rand() * weightedAlpha.length)];
      }
    }
  }
  return { size, grid, placed: displayPlaced };
}

/**
 * Classic intersecting Across + Down crossword layout engine.
 * Guarantees strict crossword adjacency rules (no unintended touching letters)
 * and trims tightly to a minimal black-and-white grid with classic clue numbering.
 */
function buildClassicCrossword(vocabList) {
  const entries = (vocabList || [])
    .map((v, idx) => ({
      word: String(v?.word || "").toUpperCase().replace(/[^A-Z]/g, ""),
      rawWord: String(v?.word || ""),
      clue: String(v?.definition || `Vocabulary term ${idx + 1}`),
      audioUrl: v?.audioUrl || null
    }))
    .filter((e) => e.word.length >= 3 && e.word.length <= 14)
    .filter((e, i, arr) => arr.findIndex((x) => x.word === e.word) === i)
    .slice(0, 15);

  if (!entries.length) return null;

  const sorted = [...entries].sort((a, b) => b.word.length - a.word.length);
  const BOARD = entries.length > 8 ? 35 : 27;
  const mid = Math.floor(BOARD / 2);
  const grid = Array.from({ length: BOARD }, () => Array(BOARD).fill(null));
  const placed = [];

  const canPlace = (word, r, c, dir) => {
    const dr = dir === "down" ? 1 : 0;
    const dc = dir === "across" ? 1 : 0;
    const endR = r + dr * (word.length - 1);
    const endC = c + dc * (word.length - 1);
    if (r < 1 || c < 1 || endR >= BOARD - 1 || endC >= BOARD - 1) return -1;
    // Cell immediately before start and after end MUST be empty
    if (grid[r - dr][c - dc] !== null) return -1;
    if (grid[endR + dr][endC + dc] !== null) return -1;

    let crossings = 0;
    for (let i = 0; i < word.length; i++) {
      const nr = r + dr * i;
      const nc = c + dc * i;
      const cur = grid[nr][nc];
      if (cur !== null) {
        if (cur !== word[i]) return -1;
        crossings++;
      } else {
        // Non-crossing cell must NOT touch perpendicular neighbors
        if (dir === "across") {
          if (grid[nr - 1][nc] !== null || grid[nr + 1][nc] !== null) return -1;
        } else {
          if (grid[nr][nc - 1] !== null || grid[nr][nc + 1] !== null) return -1;
        }
      }
    }
    return crossings;
  };

  const placeEntry = (entry, r, c, dir) => {
    const dr = dir === "down" ? 1 : 0;
    const dc = dir === "across" ? 1 : 0;
    for (let i = 0; i < entry.word.length; i++) {
      grid[r + dr * i][c + dc * i] = entry.word[i];
    }
    placed.push({ ...entry, r, c, dir });
  };

  // Place longest word horizontally in the center
  const first = sorted[0];
  placeEntry(first, mid, Math.max(1, mid - Math.floor(first.word.length / 2)), "across");

  // Three passes to maximize true intersections for up to 15 words
  let remaining = sorted.slice(1);
  for (let pass = 0; pass < 3; pass++) {
    const stillUnplaced = [];
    for (const entry of remaining) {
      let best = null;
      for (const existing of placed) {
        const tryDir = existing.dir === "across" ? "down" : "across";
        for (let ei = 0; ei < existing.word.length; ei++) {
          for (let wi = 0; wi < entry.word.length; wi++) {
            if (existing.word[ei] !== entry.word[wi]) continue;
            const cr = existing.r + (existing.dir === "down" ? ei : 0);
            const cc = existing.c + (existing.dir === "across" ? ei : 0);
            const sr = tryDir === "down" ? cr - wi : cr;
            const sc = tryDir === "across" ? cc - wi : cc;
            const crossings = canPlace(entry.word, sr, sc, tryDir);
            if (crossings > 0) {
              // Score: prefer more crossings + compact distance from center
              const dist = Math.abs(sr - mid) + Math.abs(sc - mid);
              const score = crossings * 25 - dist;
              if (!best || score > best.score) best = { r: sr, c: sc, dir: tryDir, score };
            }
          }
        }
      }
      if (best) placeEntry(entry, best.r, best.c, best.dir);
      else stillUnplaced.push(entry);
    }
    remaining = stillUnplaced;
  }

  // Fallback for any rare word sharing zero letters with placed words: place cleanly below
  for (const entry of remaining) {
    let maxR = 0;
    for (let r = 0; r < BOARD; r++) for (let c = 0; c < BOARD; c++) if (grid[r][c]) maxR = Math.max(maxR, r);
    const tryR = Math.min(BOARD - 2, maxR + 2);
    const tryC = Math.max(1, mid - Math.floor(entry.word.length / 2));
    if (canPlace(entry.word, tryR, tryC, "across") >= 0) {
      placeEntry(entry, tryR, tryC, "across");
    }
  }

  // Trim to tight bounding box
  let minR = BOARD, maxR = 0, minC = BOARD, maxC = 0;
  for (let r = 0; r < BOARD; r++) {
    for (let c = 0; c < BOARD; c++) {
      if (grid[r][c] !== null) {
        minR = Math.min(minR, r); maxR = Math.max(maxR, r);
        minC = Math.min(minC, c); maxC = Math.max(maxC, c);
      }
    }
  }
  const rows = maxR - minR + 1;
  const cols = maxC - minC + 1;
  const cells = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => grid[minR + r][minC + c])
  );

  // Normalize placed coordinates & assign classic top-to-bottom, left-to-right clue numbers
  const normPlaced = placed.map((p) => ({
    ...p,
    r: p.r - minR,
    c: p.c - minC,
    cells: Array.from({ length: p.word.length }, (_, i) =>
      p.dir === "across" ? `${p.r - minR},${p.c - minC + i}` : `${p.r - minR + i},${p.c - minC}`
    )
  }));

  const cellNumMap = {};
  let nextNum = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const startsHere = normPlaced.filter((p) => p.r === r && p.c === c);
      if (startsHere.length) {
        cellNumMap[`${r},${c}`] = nextNum;
        startsHere.forEach((p) => { p.num = nextNum; });
        nextNum++;
      }
    }
  }

  const across = normPlaced.filter((p) => p.dir === "across").sort((a, b) => a.num - b.num);
  const down = normPlaced.filter((p) => p.dir === "down").sort((a, b) => a.num - b.num);
  return { rows, cols, cells, cellNumMap, words: normPlaced, across, down };
}

export function createGameRenderers(ctx) {
  const { payload, stageEl, bgFx, recordScore, registerCleanup, getRoomSeed, getStudentUser, onRoomScore, celebrateActivityComplete, finishExerciseWithReplay } = ctx;
  const vocab = Array.isArray(payload.vocabulary) ? payload.vocabulary : [];
  const paragraphs = Array.isArray(payload.Main_Text)
    ? payload.Main_Text
    : String(payload.Main_Text || "").split(/\n{2,}/).filter(Boolean);

  return {
    // -------------------------------------------------------------------------
    // (i) GAP-FILL SENTENCES — BRIDGE BUILDER
    // -------------------------------------------------------------------------
    i_gap_sent() {
      const steps = Array.isArray(payload.bridgeSteps) && payload.bridgeSteps.length
        ? payload.bridgeSteps
        : vocab.slice(0, 4).map((v) => ({
            before: (v.sentence || "We learned the word _____ today.").split("_____")[0],
            answer: v.word,
            after: (v.sentence || "We learned the word _____ today.").split("_____")[1] || ".",
            choices: seededShuffle([v.word, ...vocab.filter((x) => x.word !== v.word).slice(0, 2).map((x) => x.word)], getRoomSeed("bridge_" + v.word))
          }));

      let step = 0, boatX = 0.08, targetBoatX = 0.08, rafId = null, t = 0;
      stageEl.innerHTML = `
        <div class="glide-in max-w-3xl mx-auto space-y-3 text-center">
          <div class="flex items-center justify-end">
            <span id="bridgeProg" class="text-xs font-bold text-sky-300">Span 1 / ${steps.length}</span>
          </div>
          <canvas id="bridgeCanvas" height="185" class="w-full rounded-3xl border border-sky-400/25 bg-slate-950/70"></canvas>
          <div class="glass-card rounded-2xl p-6 space-y-4" dir="ltr">
            <p id="bridgeSentence" class="text-lg sm:text-xl font-bold"></p>
            <div id="bridgeChoices" class="flex flex-wrap justify-center gap-3"></div>
          </div>
        </div>
      `;
      const bc = document.getElementById("bridgeCanvas");
      const bctx = bc.getContext("2d");
      const reducedMotion = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
      let bridgeActive = true;
      const drawCanvasFrame = () => {
        bc.width = bc.clientWidth || 640;
        const W = bc.width, H = bc.height; t += 0.035;
        boatX += (targetBoatX - boatX) * (reducedMotion ? 1 : 0.065);
        bctx.clearRect(0, 0, W, H);
        const waterY = H * 0.68;
        const g = bctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, "rgba(11,18,40,0.85)"); g.addColorStop(1, "rgba(10,15,34,0.95)");
        bctx.fillStyle = g; bctx.fillRect(0, 0, W, H);
        const spanW = (W - 90) / Math.max(1, steps.length);
        for (let i = 0; i < steps.length; i++) {
          const x = 45 + i * spanW, lit = i < step;
          bctx.fillStyle = lit ? "rgba(56,189,248,0.45)" : "rgba(255,255,255,0.08)";
          bctx.strokeStyle = lit ? "#7dd3fc" : "rgba(255,255,255,0.18)";
          bctx.lineWidth = 2;
          bctx.beginPath(); bctx.roundRect(x + 5, waterY - 14, spanW - 10, 12, 6); bctx.fill(); bctx.stroke();
        }
        const bx = 45 + boatX * (W - 90), by = waterY - 26 + (reducedMotion ? 0 : Math.sin(t * 2) * 2.5);
        const glow = bctx.createRadialGradient(bx, by, 2, bx, by, 30);
        glow.addColorStop(0, "rgba(125,211,252,0.95)"); glow.addColorStop(1, "rgba(56,189,248,0)");
        bctx.fillStyle = glow; bctx.beginPath(); bctx.arc(bx, by, 30, 0, Math.PI * 2); bctx.fill();
        bctx.fillStyle = "#e0f2fe";
        bctx.beginPath(); bctx.moveTo(bx, by - 9); bctx.lineTo(bx + 8, by); bctx.lineTo(bx, by + 9); bctx.lineTo(bx - 8, by); bctx.closePath(); bctx.fill();
      };
      const drawCanvas = () => {
        if (!bridgeActive || document.hidden || reducedMotion) {
          rafId = null;
          drawCanvasFrame();
          return;
        }
        drawCanvasFrame();
        rafId = requestAnimationFrame(drawCanvas);
      };
      const onBridgeVis = () => {
        if (!bridgeActive || reducedMotion) return;
        if (document.hidden && rafId) { cancelAnimationFrame(rafId); rafId = null; }
        else if (!document.hidden && !rafId) { rafId = requestAnimationFrame(drawCanvas); }
      };
      document.addEventListener("visibilitychange", onBridgeVis);
      drawCanvas();

      const renderStep = () => {
        if (step >= steps.length) {
          document.getElementById("bridgeProg").textContent = "Bridge Complete ✦";
          document.getElementById("bridgeSentence").innerHTML = `<span class="text-emerald-300">✦ You illuminated every bridge span!</span>`;
          document.getElementById("bridgeChoices").innerHTML = "";
          if (finishExerciseWithReplay) finishExerciseWithReplay();
          else if (celebrateActivityComplete) celebrateActivityComplete();
          else { soundEngine.playCelebration(); bgFx.sparkle("#34d399"); }
          return;
        }
        const cur = steps[step];
        const bSplit = normalizeBlankSplit(cur.before, cur.after);
        const shuffledBridgeChoices = seededShuffle([...(cur.choices || [])], getRoomSeed(`bridge_c_${step}`));
        document.getElementById("bridgeProg").textContent = `Span ${step + 1} / ${steps.length}`;
        document.getElementById("bridgeSentence").innerHTML = `${esc(bSplit.before)}<span class="inline-block min-w-[96px] px-3 py-0.5 ${bSplit.before ? "mx-1" : "me-1"} rounded-xl border-b-2 border-sky-400 bg-sky-500/10 text-sky-300">…</span>${esc(bSplit.after)}`;
        document.getElementById("bridgeChoices").innerHTML = shuffledBridgeChoices.map((w) => `<button type="button" data-bw="${esc(w)}" class="glass-pill px-5 py-2.5 rounded-2xl font-bold text-sm text-white text-center">${esc(w)}</button>`).join("");
        stageEl.querySelectorAll("[data-bw]").forEach((b) => {
          b.onclick = () => {
            soundEngine.ensureContext();
            if (b.dataset.bw.toLowerCase() === String(cur.answer).toLowerCase()) {
              recordScore("i_gap_sent", step, true, steps.length);
              if (step + 1 < steps.length) {
                soundEngine.playCorrect(step + 1); bgFx.sparkle("#7dd3fc");
              }
              const vObj = vocab.find((v) => v.word === cur.answer);
              soundEngine.playAudioOrSpeak(vObj?.audioUrl || null, cur.answer);
              step++; targetBoatX = Math.min(0.96, step / steps.length);
              if (reducedMotion) drawCanvasFrame();
              onRoomScore(step * 100);
              renderStep();
            } else {
              recordScore("i_gap_sent", step, false, steps.length);
              soundEngine.playGentleMiss(); b.classList.add("gentle-sway", "opacity-40");
            }
          };
        });
      };
      renderStep();
      registerCleanup(() => { bridgeActive = false; document.removeEventListener("visibilitychange", onBridgeVis); if (rafId) cancelAnimationFrame(rafId); });
    },

    // -------------------------------------------------------------------------
    // (j) UNSCRAMBLE — KINETIC FLOATING WORD TILES
    // -------------------------------------------------------------------------
    j_unscramble() {
      const items = Array.isArray(payload.unscrambleItems) && payload.unscrambleItems.length
        ? payload.unscrambleItems
        : [{ target: (paragraphs[0] || "English learning is rewarding.").split(/\s+/).slice(0, 7), hint: "Build the natural sentence order." }];
      let idx = 0, placed = [], pool = [], cleanTarget = [];
      const stripUnscramblePeriods = (tokens) => (tokens || [])
        .map((t) => String(t || "").trim().replace(/^\.+|\.+$/g, "").trim())
        .filter((t) => t.length > 0 && t !== ".");
      const initItem = () => {
        const rawTarget = items[idx % items.length].target || [];
        cleanTarget = stripUnscramblePeriods(rawTarget);
        placed = [];
        pool = seededShuffle(cleanTarget.map((w, i) => ({ id: i, w })), getRoomSeed(`unscr_${idx}`));
      };
      initItem();

      const draw = () => {
        const cur = items[idx % items.length];
        const solved = cleanTarget.length > 0 && placed.length === cleanTarget.length && placed.every((p, i) => p.w === cleanTarget[i]);
        stageEl.innerHTML = `
          <div class="glide-in max-w-3xl mx-auto space-y-4 text-center">
            <div class="flex items-center justify-end">
              <span class="text-xs text-slate-400">${(idx % items.length) + 1} / ${items.length}</span>
            </div>
            <div class="text-xs text-sky-300">${esc(cur.hint || "")}</div>
            <div class="glass-card rounded-3xl p-6 min-h-[100px] flex flex-wrap items-center justify-center gap-2.5 ${solved ? "border-emerald-400/70" : ""}" dir="ltr">
              ${placed.length ? placed.map((p, i) => `<button type="button" data-unplace="${i}" class="px-4 py-2 rounded-2xl text-sm font-bold border ${solved ? "bg-emerald-500/25 border-emerald-400 text-emerald-100" : "bg-sky-500/20 border-sky-400/55 text-white"}">${esc(p.w)}</button>`).join("") : `<span class="text-xs text-slate-500">Tap word tiles below in order…</span>`}
              ${placed.length ? `<span id="unFixedPeriod" class="text-2xl font-extrabold text-slate-200 select-none self-end pb-0.5" aria-hidden="true">.</span>` : ""}
            </div>
            <div class="flex flex-wrap justify-center gap-2.5" dir="ltr">
              ${pool.map((p, i) => `<button type="button" data-place="${i}" class="glass-pill px-4 py-2.5 rounded-2xl text-sm font-bold text-slate-100 text-center">${esc(p.w)}</button>`).join("")}
            </div>
            <div class="flex justify-center gap-3 flex-wrap">
              <button id="unResetBtn" type="button" class="glass-pill px-4 py-2 rounded-full text-xs text-slate-300">↺ Reset</button>
              ${!solved ? `<button id="unRevealBtn" type="button" class="glass-pill px-4 py-2 rounded-full text-xs text-amber-200 border border-amber-300/35">◈ Show Answer</button>` : ""}
              ${solved ? `<button id="unNextBtn" type="button" class="luminous-btn px-5 py-2 rounded-full text-xs">Next →</button>` : ""}
            </div>
          </div>
        `;
        stageEl.querySelectorAll("[data-place]").forEach((b) => {
          b.onclick = () => {
            soundEngine.ensureContext();
            placed.push(pool.splice(Number(b.dataset.place), 1)[0]);
            const done = cleanTarget.length > 0 && placed.length === cleanTarget.length && placed.every((p, i) => p.w === cleanTarget[i]);
            if (done) {
              const isSetEnd = (idx % items.length) === items.length - 1;
              recordScore("j_unscramble", idx % items.length, true, items.length);
              soundEngine.speak(`${cleanTarget.join(" ")}.`);
              draw();
              if (isSetEnd && finishExerciseWithReplay) {
                const nb = document.getElementById("unNextBtn");
                if (nb) nb.remove();
                finishExerciseWithReplay();
              } else {
                soundEngine.playCorrect(3); bgFx.sparkle("#34d399");
              }
              return;
            } else if (placed.length === cleanTarget.length) {
              recordScore("j_unscramble", idx % items.length, false, items.length);
              soundEngine.playGentleMiss();
            } else soundEngine.playTap();
            draw();
          };
        });
        stageEl.querySelectorAll("[data-unplace]").forEach((b) => {
          b.onclick = () => { pool.push(placed.splice(Number(b.dataset.unplace), 1)[0]); soundEngine.playTap(); draw(); };
        });
        document.getElementById("unResetBtn").onclick = () => { soundEngine.playTap(); initItem(); draw(); };
        const rv = document.getElementById("unRevealBtn");
        if (rv) rv.onclick = () => {
          soundEngine.ensureContext();
          placed = cleanTarget.map((w, i) => ({ id: i, w }));
          pool = [];
          const isSetEnd = (idx % items.length) === items.length - 1;
          recordScore("j_unscramble", idx % items.length, false, items.length, null, { revealed: true });
          soundEngine.playTap();
          soundEngine.speak(`${cleanTarget.join(" ")}.`);
          draw();
          if (isSetEnd && finishExerciseWithReplay) {
            const nb = document.getElementById("unNextBtn");
            if (nb) nb.remove();
            finishExerciseWithReplay();
          }
        };
        const nb = document.getElementById("unNextBtn");
        if (nb) nb.onclick = () => { soundEngine.playTap(); idx++; initItem(); draw(); };
      };
      draw();
    },

    // -------------------------------------------------------------------------
    // (k) GAP-FILL TEXT — ILLUMINATED PASSAGE
    // -------------------------------------------------------------------------
    k_gap_text() {
      const fullText = paragraphs.join(" ");
      const answers = [];
      let templateHtml = esc(fullText);
      vocab.forEach((v) => {
        if (!v?.word) return;
        const wLower = String(v.word).trim().toLowerCase();
        const safe = wLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const exactRe = new RegExp(`\\b(${safe})\\b`, "i");
        // Only allow standard English inflections for content words (>= 4 chars, non-pronouns)
        const forms = buildInflectedForms(wLower).filter((f) => f !== wLower);
        const inflectRe = forms.length
          ? new RegExp(`\\b(${forms.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "i")
          : null;
        const match = templateHtml.match(exactRe) || (inflectRe ? templateHtml.match(inflectRe) : null);
        if (match) {
          const slotIdx = answers.length;
          answers.push(match[1].toLowerCase());
          templateHtml = templateHtml.replace(match[0], `__SLOT_${slotIdx}__`);
        }
      });
      if (!answers.length) {
        stageEl.innerHTML = `<div class="p-10 text-center text-sm text-slate-400">Add target words found in the reading text to activate Gap-fill Text.</div>`;
        return;
      }
      const filled = Array(answers.length).fill(null);
      let activeSlot = 0;
      const bank = seededShuffle([...answers], getRoomSeed("gaptext"));

      const draw = () => {
        let rendered = templateHtml;
        answers.forEach((_, i) => {
          const val = filled[i];
          const isAct = activeSlot === i && !val;
          const btn = `<button type="button" data-slot="${i}" class="inline-block min-w-[88px] mx-1 px-2.5 py-0.5 rounded-xl border text-sm font-bold text-center transition ${val ? "bg-emerald-500/22 border-emerald-400 text-emerald-100" : isAct ? "bg-sky-500/25 border-sky-300 text-sky-200" : "bg-white/5 border-white/25 text-slate-400"}">${val ? esc(val) : `(${i + 1})`}</button>`;
          rendered = rendered.replace(`__SLOT_${i}__`, btn);
        });
        const usedSet = new Set(filled.filter(Boolean));
        stageEl.innerHTML = `
          <div class="glide-in max-w-6xl mx-auto space-y-5 text-center">
            <div class="flex items-center justify-end">
              <span class="text-xs font-bold text-emerald-300">${usedSet.size} / ${answers.length} illuminated</span>
            </div>
            <div class="py-2 px-2 sm:px-4 text-base sm:text-[1.06rem] font-light leading-loose text-slate-100 text-left" dir="ltr">${rendered}</div>
            <div class="flex flex-wrap justify-center gap-2.5" dir="ltr">
              ${bank.map((w) => `<button type="button" data-bank="${esc(w)}" ${usedSet.has(w) ? "disabled" : ""} class="px-4 py-2 rounded-full text-xs font-bold border text-center transition ${usedSet.has(w) ? "opacity-25 border-white/10" : "glass-pill text-sky-100"}">${esc(w)}</button>`).join("")}
            </div>
          </div>
        `;
        stageEl.querySelectorAll("[data-slot]").forEach((b) => { b.onclick = () => { activeSlot = Number(b.dataset.slot); soundEngine.playTap(); draw(); }; });
        stageEl.querySelectorAll("[data-bank]").forEach((b) => {
          b.onclick = () => {
            soundEngine.ensureContext();
            if (b.dataset.bank === answers[activeSlot]) {
              filled[activeSlot] = b.dataset.bank;
              recordScore("k_gap_text", activeSlot, true, answers.length);
              const next = filled.findIndex((x) => !x);
              activeSlot = next >= 0 ? next : activeSlot;
              if (filled.every(Boolean)) {
                draw();
                if (finishExerciseWithReplay) finishExerciseWithReplay();
                else if (celebrateActivityComplete) celebrateActivityComplete();
                else soundEngine.playCelebration();
                return;
              } else {
                soundEngine.playCorrect(filled.filter(Boolean).length); bgFx.sparkle("#7dd3fc");
              }
              draw();
            } else {
              recordScore("k_gap_text", activeSlot, false, answers.length);
              soundEngine.playGentleMiss(); b.classList.add("gentle-sway");
            }
          };
        });
      };
      draw();
    },

    // -------------------------------------------------------------------------
    // VOCABULARY — FULL-BLEED 3D ART CARDS + SYLLABLE/PHONEME DRILL-DOWN
    // -------------------------------------------------------------------------
    n_flashcards() {
      stageEl.innerHTML = `
        <div class="glide-in max-w-5xl mx-auto space-y-5 text-center">
          <p class="text-sm sm:text-base font-light text-slate-200 tracking-wide text-center">
            Tap any card to flip and hear the word
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            ${vocab.map((v, i) => {
              const offsets = ["10% 15%", "85% 20%", "50% 50%", "15% 85%", "80% 80%", "35% 30%"];
              const bgPos = offsets[i % offsets.length];
              const hasTree = Array.isArray(v.syllableTree) && v.syllableTree.length > 0;
              return `
              <div class="flip-wrap group h-60 sm:h-64" data-flip="${i}">
                <div class="flip-inner">
                  <div class="flip-face rounded-3xl p-2.5 sm:p-3 border border-amber-300/35 shadow-2xl" style="background-image:url('/assets/marble-black-gold-prestige.webp'); background-size:cover; background-position:${bgPos};">
                    <div class="relative w-full h-full rounded-2xl overflow-hidden bg-slate-950 border border-amber-200/35 shadow-inner">
                      ${v.imageUrl
                        ? `<img src="${esc(v.imageUrl)}" alt="${esc(v.word)}" class="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />`
                        : `<div class="absolute inset-0 bg-gradient-to-br from-sky-900/60 via-slate-900 to-indigo-950 flex items-center justify-center text-4xl text-sky-300/60">◈</div>`}
                      <div class="absolute inset-x-0 bottom-0 pt-10 pb-2 px-4 bg-gradient-to-t from-slate-950/95 via-slate-950/70 to-transparent flex flex-col items-center justify-end">
                        <div class="text-xl sm:text-2xl font-bold text-white tracking-tight drop-shadow-md">${esc(v.word)}</div>
                      </div>
                    </div>
                  </div>
                  <div class="flip-face flip-back stone-tile-card rounded-3xl p-5 flex flex-col justify-between text-center" style="background-position:${bgPos};">
                    <div>
                      <div class="flex items-center justify-center gap-2 flex-wrap">
                        <span class="text-sm font-bold uppercase tracking-wider text-amber-200">${esc(v.word)}</span>
                        ${v.pos ? `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-medium italic tracking-wide bg-white/12 text-sky-200 border border-white/15">${esc(v.pos)}</span>` : ""}
                      </div>
                      <p class="text-[15px] sm:text-base text-white mt-2.5 leading-relaxed">${esc(v.definition || "")}</p>
                    </div>
                    <div class="space-y-2">
                      <p class="text-xs text-sky-200/90 italic">${esc(v.tip || v.sentence || "")}</p>
                      <button type="button" data-vocab="${esc(v.word)}" class="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-teal-500/25 hover:bg-teal-500/40 border border-teal-300/50 text-teal-100 transition">
                        🔊 ${hasTree ? "Syllables &amp; Phonemes" : "Word Inspector"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            `;
            }).join("")}
          </div>
        </div>
      `;
      stageEl.querySelectorAll("[data-flip]").forEach((card) => {
        card.onclick = (e) => {
          if (e.target.closest("[data-vocab]")) return;
          soundEngine.ensureContext();
          card.classList.toggle("flipped");
          const v = vocab[Number(card.dataset.flip)];
          soundEngine.playTap();
          if (v) soundEngine.playAudioOrSpeak(v.audioUrl || null, v.word);
        };
      });
    },

    // -------------------------------------------------------------------------
    // (o) IMAGE MATCHING — LANTERN LEXICON CANVAS EDITION (HIGH-RES ART + AUDIO!)
    // -------------------------------------------------------------------------
    o_img_match() {
      if (vocab.length < 2) {
        stageEl.innerHTML = `<div class="p-10 text-center text-sm text-slate-400">At least 2 vocabulary words are needed for Lantern Lexicon.</div>`;
        return;
      }
      const order = seededShuffle(vocab, getRoomSeed("lantern_lexicon"));
      const palettes = [
        { top: "#7dd3fc", rim: "#38bdf8", glow: "rgba(56, 189, 248, 0.34)" },
        { top: "#c4b5fd", rim: "#a78bfa", glow: "rgba(167, 139, 250, 0.34)" },
        { top: "#6ee7b7", rim: "#34d399", glow: "rgba(52, 211, 153, 0.34)" }
      ];
      let roundIdx = 0, score = 0, streak = 0, locked = false, rafId = null, roundTimer = null, hovered = -1;
      let lanterns = [], beams = [], particles = [], ripples = [];
      let boatX = 240, targetBoatX = 240, t = 0;

      stageEl.innerHTML = `
        <div class="glide-in max-w-6xl mx-auto px-1 sm:px-2 pt-2 sm:pt-3">
          <div class="flex flex-col lg:flex-row items-center gap-6 lg:gap-8">
            <div class="p-4 sm:p-5 rounded-3xl shadow-2xl border border-amber-300/35 shrink-0 inline-flex items-center justify-center" style="background-image:url('/assets/marble-black-gold-prestige.webp'); background-size:cover; background-position:center;">
              <div id="llCueArt" class="rounded-2xl overflow-hidden bg-slate-950/80 border border-amber-200/35 shadow-inner flex items-center justify-center"></div>
            </div>

            <div class="flex-1 min-w-0 w-full space-y-1.5">
              <div class="flex items-center justify-end gap-3 text-xs font-bold">
                <span id="llRound" class="text-slate-300">Round 1 / ${order.length}</span>
                <span id="llScore" class="text-sky-300">Score 0</span>
                <span id="llStreak" class="text-emerald-300">Streak 0</span>
              </div>

              <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
                <div class="text-left space-y-0.5">
                  <div class="text-[11px] uppercase tracking-wider text-sky-300 font-bold">Guide the Matching Lantern Home</div>
                  <div id="llPrompt" class="text-base sm:text-lg font-semibold text-white leading-snug"></div>
                </div>
                <div class="flex gap-2 shrink-0">
                  <button id="llSpeak" type="button" class="glass-pill px-3.5 py-1.5 rounded-full text-xs font-semibold text-sky-200">🔊 Listen</button>
                  <button id="llSlow" type="button" class="glass-pill px-3.5 py-1.5 rounded-full text-xs font-semibold text-slate-300">🐢 Slow</button>
                </div>
              </div>

              <div class="relative rounded-3xl overflow-hidden">
                <canvas id="llCanvas" height="245" class="w-full block cursor-pointer"></canvas>
                <div id="llBanner" class="hidden absolute bottom-2 left-1/2 -translate-x-1/2 px-5 py-1.5 rounded-full glass-panel text-xs font-semibold text-center whitespace-nowrap"></div>
              </div>
            </div>
          </div>
        </div>
      `;

      const canvas = document.getElementById("llCanvas");
      const ctx2d = canvas.getContext("2d");

      const loadRound = (ri) => {
        roundIdx = ri % order.length;
        locked = false;
        const target = order[roundIdx];
        const distractors = seededShuffle(vocab.filter((v) => v.word !== target.word), getRoomSeed(`ll_d_${roundIdx}`)).slice(0, 2);
        const opts = seededShuffle([target, ...distractors], getRoomSeed(`ll_o_${roundIdx}`));

        document.getElementById("llRound").textContent = `Round ${roundIdx + 1} / ${order.length}`;
        document.getElementById("llCueArt").innerHTML = target.imageUrl
          ? `<img src="${esc(target.imageUrl)}" alt="Vocabulary Clue" class="block max-w-[272px] max-h-[272px] sm:max-w-[300px] sm:max-h-[300px] lg:max-w-[380px] lg:max-h-[380px] w-auto h-auto object-contain" />`
          : `<div class="w-64 h-64 sm:w-72 sm:h-72 lg:w-[360px] lg:h-[360px] flex items-center justify-center"><span class="text-3xl text-amber-200">◈</span></div>`;
        document.getElementById("llPrompt").textContent = target.definition || `Match the word for this image`;
        document.getElementById("llBanner").classList.add("hidden");

        const W = canvas.clientWidth || 620, H = canvas.height;
        const spread = Math.min(W * 0.28, 165);
        const cx = W * 0.48;
        lanterns = opts.map((item, i) => ({
          index: i, item, pal: palettes[i % 3],
          baseX: cx + (i - 1) * spread, baseY: H * 0.50 + (i === 1 ? -10 : 10),
          x: cx + (i - 1) * spread, y: H * 0.68,
          rx: Math.min(58, W * 0.125), ry: 64,
          phase: i * 2.1, alpha: 0, scale: 0.85, dimmed: false, ascended: false, wobble: 0
        }));
      };

      const choose = (i) => {
        if (locked) return;
        const l = lanterns[i];
        if (!l || l.dimmed) return;
        soundEngine.ensureContext();
        const target = order[roundIdx];
        const ok = l.item.word === target.word;
        targetBoatX = l.x;
        beams.push({ fx: boatX, fy: canvas.height * 0.82, tx: l.x, ty: l.y + 24, p: 0, col: ok ? "#7dd3fc" : "#fb7185" });
        const banner = document.getElementById("llBanner");
        if (ok) {
          locked = true; l.ascended = true; streak++; score += 100 + Math.min(streak - 1, 4) * 20;
          recordScore("o_img_match", roundIdx, true, order.length);
          onRoomScore(score);
          const isSetEnd = roundIdx === order.length - 1;
          soundEngine.playAudioOrSpeak(target.audioUrl || null, target.word);
          bgFx.sparkle(l.pal.top);
          ripples.push({ x: l.x, y: l.y, r: 40, a: 0.9, col: l.pal.rim });
          for (let k = 0; k < 28; k++) {
            const a = (Math.PI * 2 * k) / 28, sp = 50 + Math.random() * 120;
            particles.push({ x: l.x, y: l.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 25, r: 2 + Math.random() * 2.5, life: 1.1, col: k % 3 === 0 ? "#fff" : l.pal.top });
          }
          banner.innerHTML = `<span class="text-emerald-300 font-bold">✦ ${esc(target.word)}</span> <span class="text-sky-300">${esc(target.ipa || "")}</span>`;
          banner.classList.remove("hidden");
          document.getElementById("llScore").textContent = `Score ${score}`;
          document.getElementById("llStreak").textContent = `Streak ${streak}`;
          if (isSetEnd && finishExerciseWithReplay) {
            finishExerciseWithReplay();
          } else {
            soundEngine.playCorrect(streak);
            roundTimer = setTimeout(() => { if (document.getElementById("llRound")) loadRound(roundIdx + 1); }, 1500);
          }
        } else {
          streak = 0; l.dimmed = true; l.wobble = 1;
          recordScore("o_img_match", roundIdx, false, order.length);
          soundEngine.playGentleMiss(); bgFx.coolDown();
          document.getElementById("llStreak").textContent = "Streak 0";
          banner.innerHTML = `<span class="text-rose-300 font-semibold">${esc(l.item.word)}</span> — try another glowing lantern.`;
          banner.classList.remove("hidden");
        }
      };

      loadRound(0);
      let last = performance.now();
      let llActive = true;
      const reducedMotionLl = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
      const tick = (now) => {
        if (!llActive) { rafId = null; return; }
        if (document.hidden) { rafId = null; return; }
        const dt = Math.min((now - last) / 1000, 0.05); last = now; t += dt;
        const W = canvas.clientWidth || 620, H = canvas.height;
        if (canvas.width !== W) canvas.width = W;
        // Dynamically keep all 3 lanterns centered, slightly left-shifted, & never truncated
        const liveSpread = Math.min(W * 0.28, 165);
        const liveCx = W * 0.48;
        const liveRx = Math.min(58, W * 0.125);
        lanterns.forEach((l, i) => {
          l.baseX = liveCx + (i - 1) * liveSpread;
          l.baseY = H * 0.50 + (i === 1 ? -10 : 10);
          l.rx = liveRx;
        });
        ctx2d.clearRect(0, 0, W, H);
        const waterY = H * 0.84;
        const lake = ctx2d.createLinearGradient(0, waterY, 0, H);
        lake.addColorStop(0, "rgba(56,189,248,0.12)"); lake.addColorStop(0.4, "rgba(15,23,48,0.35)"); lake.addColorStop(1, "rgba(7,10,20,0)");
        ctx2d.fillStyle = lake; ctx2d.fillRect(0, waterY, W, H - waterY);
        boatX += (targetBoatX - boatX) * Math.min(1, dt * 4.2);

        for (const l of lanterns) {
          l.phase += dt * 1.3;
          l.scale += ((l.index === hovered && !l.dimmed ? 1.08 : 1) - l.scale) * Math.min(1, dt * 7);
          if (l.ascended) { l.y -= 150 * dt; l.alpha = Math.max(0, l.alpha - dt * 0.9); }
          else {
            l.x += (l.baseX + Math.cos(l.phase * 0.7) * 5 - l.x) * Math.min(1, dt * 5);
            l.y += (l.baseY + Math.sin(l.phase) * 8 - l.y) * Math.min(1, dt * 4.5);
            l.alpha = Math.min(l.dimmed ? 0.35 : 1, l.alpha + dt * 2.2);
          }
          if (l.wobble > 0) l.wobble = Math.max(0, l.wobble - dt * 2.8);
        }

        // Boat
        const by = waterY + 8 + Math.sin(t * 2.1) * 2.4;
        ctx2d.save(); ctx2d.translate(boatX, by);
        ctx2d.fillStyle = "#111936"; ctx2d.strokeStyle = "rgba(125,211,252,0.75)"; ctx2d.lineWidth = 1.5;
        ctx2d.beginPath(); ctx2d.moveTo(-30, -2); ctx2d.quadraticCurveTo(0, 10, 30, -2); ctx2d.lineTo(22, -6); ctx2d.lineTo(-22, -6); ctx2d.closePath(); ctx2d.fill(); ctx2d.stroke();
        ctx2d.fillStyle = "#e0f2fe"; ctx2d.beginPath(); ctx2d.moveTo(0, -18); ctx2d.lineTo(5, -12); ctx2d.lineTo(0, -6); ctx2d.lineTo(-5, -12); ctx2d.closePath(); ctx2d.fill();
        ctx2d.restore();

        for (let i = beams.length - 1; i >= 0; i--) {
          const b = beams[i]; b.p += dt * 3;
          if (b.p >= 1.15) { beams.splice(i, 1); continue; }
          const p = Math.min(1, b.p);
          const bx = b.fx + (b.tx - b.fx) * p, by2 = b.fy + (b.ty - b.fy) * p - Math.sin(p * Math.PI) * 45;
          const bg = ctx2d.createRadialGradient(bx, by2, 1, bx, by2, 20);
          bg.addColorStop(0, "#fff"); bg.addColorStop(0.45, b.col); bg.addColorStop(1, "rgba(255,255,255,0)");
          ctx2d.fillStyle = bg; ctx2d.beginPath(); ctx2d.arc(bx, by2, 20, 0, Math.PI * 2); ctx2d.fill();
        }

        for (const l of lanterns) {
          if (l.alpha <= 0.02) continue;
          const wob = l.wobble > 0 ? Math.sin(l.wobble * Math.PI * 5) * 8 * l.wobble : 0;
          const isHov = l.index === hovered && !l.dimmed;
          ctx2d.save(); ctx2d.globalAlpha = l.alpha; ctx2d.translate(l.x + wob, l.y); ctx2d.scale(l.scale, l.scale);
          const hw = l.rx * 1.9, hh = l.ry * 1.45;
          const halo = ctx2d.createRadialGradient(0, 0, 12, 0, 0, l.rx * 1.9);
          halo.addColorStop(0, l.pal.glow); halo.addColorStop(1, "rgba(0,0,0,0)");
          ctx2d.fillStyle = halo; ctx2d.beginPath(); ctx2d.arc(0, 0, l.rx * 1.9, 0, Math.PI * 2); ctx2d.fill();
          ctx2d.fillStyle = "rgba(18, 27, 54, 0.88)"; ctx2d.strokeStyle = isHov ? "#ffffff" : l.pal.rim; ctx2d.lineWidth = isHov ? 2.2 : 1.5;
          ctx2d.beginPath(); ctx2d.roundRect(-hw * 0.5, -hh * 0.5, hw, hh, 24); ctx2d.fill(); ctx2d.stroke();
          ctx2d.fillStyle = l.pal.rim; ctx2d.beginPath(); ctx2d.roundRect(-12, -hh * 0.5 - 10, 24, 20, 999); ctx2d.fill();
          ctx2d.fillStyle = "#060913"; ctx2d.font = "800 11px system-ui"; ctx2d.textAlign = "center"; ctx2d.textBaseline = "middle";
          ctx2d.fillText(String(l.index + 1), 0, -hh * 0.5);
          ctx2d.fillStyle = "#f8fafc"; ctx2d.font = "700 16px 'Segoe UI Variable Display', system-ui";
          ctx2d.fillText(l.item.word, 0, 6);
          ctx2d.restore();
        }
        for (let i = ripples.length - 1; i >= 0; i--) {
          const rp = ripples[i]; rp.r += 210 * dt; rp.a -= 1.3 * dt;
          if (rp.a <= 0) { ripples.splice(i, 1); continue; }
          ctx2d.save(); ctx2d.globalAlpha = rp.a; ctx2d.strokeStyle = rp.col; ctx2d.lineWidth = 2;
          ctx2d.beginPath(); ctx2d.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2); ctx2d.stroke(); ctx2d.restore();
        }
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
          if (p.life <= 0) { particles.splice(i, 1); continue; }
          ctx2d.save(); ctx2d.globalAlpha = Math.max(0, p.life); ctx2d.fillStyle = p.col;
          ctx2d.beginPath(); ctx2d.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx2d.fill(); ctx2d.restore();
        }
        if (reducedMotionLl) { rafId = null; return; }
        rafId = requestAnimationFrame(tick);
      };
      const onLlVis = () => {
        if (!llActive || reducedMotionLl) return;
        if (document.hidden && rafId) { cancelAnimationFrame(rafId); rafId = null; }
        else if (!document.hidden && !rafId) { last = performance.now(); rafId = requestAnimationFrame(tick); }
      };
      document.addEventListener("visibilitychange", onLlVis);
      rafId = requestAnimationFrame(tick);

      const hitTest = (cx, cy) => {
        const rect = canvas.getBoundingClientRect();
        const x = cx - rect.left, y = cy - rect.top;
        for (let i = lanterns.length - 1; i >= 0; i--) {
          const l = lanterns[i];
          if (!l.dimmed && !l.ascended && Math.abs(x - l.x) < l.rx && Math.abs(y - l.y) < l.ry * 0.85) return i;
        }
        return -1;
      };
      canvas.onpointermove = (e) => { const h = hitTest(e.clientX, e.clientY); if (h !== hovered) { hovered = h; if (h >= 0) { targetBoatX = lanterns[h].x; soundEngine.playHover(); } } };
      canvas.onpointerdown = (e) => { const h = hitTest(e.clientX, e.clientY); if (h >= 0) { choose(h); if (reducedMotionLl) tick(performance.now()); } };
      const onKey = (e) => {
        if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
        if (e.key === "1") choose(0); else if (e.key === "2") choose(1); else if (e.key === "3") choose(2);
      };
      window.addEventListener("keydown", onKey);
      document.getElementById("llSpeak").onclick = () => soundEngine.playAudioOrSpeak(order[roundIdx]?.audioUrl || null, order[roundIdx]?.word || "");
      document.getElementById("llSlow").onclick = () => soundEngine.playAudioOrSpeak(order[roundIdx]?.audioUrl || null, order[roundIdx]?.word || "", { slow: true });
      registerCleanup(() => { llActive = false; document.removeEventListener("visibilitychange", onLlVis); if (rafId) cancelAnimationFrame(rafId); if (roundTimer) clearTimeout(roundTimer); window.removeEventListener("keydown", onKey); });
    },

    // -------------------------------------------------------------------------
    // (p) WORDSEARCH — 8-DIRECTION CONSTELLATION FINDER (DRAG, 2-CLICK, OR TAP)
    // -------------------------------------------------------------------------
    p_wordsearch() {
      let gridNonce = 0;
      let ws = buildProceduralWordsearch(vocab.map((v) => v.word), getRoomSeed("ws_0"));
      let selected = [];
      let found = new Set();
      let foundCoords = new Set();
      let dragAnchor = null;
      let dragged = false;
      let hintActive = false;
      let hintTargetWord = null;
      let hintTargetCoords = null;
      let pendingToggleDeselect = false;

      const finishDrag = () => {
        if (!dragAnchor) return;
        dragAnchor = null;
        if (pendingToggleDeselect && !dragged) {
          pendingToggleDeselect = false;
          selected = [];
          hintActive = false;
          hintTargetWord = null;
          hintTargetCoords = null;
          soundEngine.playTap();
          syncHighlights();
          return;
        }
        pendingToggleDeselect = false;
        if (dragged) {
          if (checkSelectedMatch()) {
            draw();
          } else {
            syncHighlights();
          }
        }
      };
      window.addEventListener("pointerup", finishDrag);
      registerCleanup(() => window.removeEventListener("pointerup", finishDrag));

      // Builds an exact straight 8-direction line of cells from (r0,c0) to (r1,c1)
      const buildRayCells = (r0, c0, r1, c1) => {
        const dr = r1 - r0;
        const dc = c1 - c0;
        if (dr === 0 && dc === 0) return [{ r: r0, c: c0, k: `${r0}-${c0}`, ch: ws.grid[r0][c0] }];
        const absR = Math.abs(dr), absC = Math.abs(dc);
        let stepR = 0, stepC = 0, steps = 0;
        if (absR === 0) { stepC = Math.sign(dc); steps = absC; }
        else if (absC === 0) { stepR = Math.sign(dr); steps = absR; }
        else if (absR === absC) { stepR = Math.sign(dr); stepC = Math.sign(dc); steps = absR; }
        else return null; // Not a valid 8-direction straight line

        const cells = [];
        for (let i = 0; i <= steps; i++) {
          const r = r0 + stepR * i;
          const c = c0 + stepC * i;
          cells.push({ r, c, k: `${r}-${c}`, ch: ws.grid[r][c] });
        }
        return cells;
      };

      const checkSelectedMatch = () => {
        if (selected.length < 2) return false;
        const selKeys = selected.map((s) => s.k).join("|");
        const revKeys = [...selected].reverse().map((s) => s.k).join("|");
        const str = selected.map((s) => s.ch).join("");
        const revStr = [...selected].reverse().map((s) => s.ch).join("");

        const hit = ws.placed.find((p) => {
          if (found.has(p.word)) return false;
          const pKeys = p.coords.join("|");
          return pKeys === selKeys || pKeys === revKeys || p.word === str || p.word === revStr;
        });

        if (hit) {
          found.add(hit.word);
          hit.coords.forEach((ck) => foundCoords.add(ck));
          selected = [];
          hintActive = false;
          hintTargetWord = null;
          hintTargetCoords = null;
          pendingToggleDeselect = false;
          const placedIdx = ws.placed.indexOf(hit);
          recordScore("p_wordsearch", placedIdx >= 0 ? placedIdx : found.size - 1, true, ws.placed.length);
          if (found.size === ws.placed.length) {
            if (finishExerciseWithReplay) finishExerciseWithReplay();
            else if (celebrateActivityComplete) celebrateActivityComplete();
            else { soundEngine.playCelebration(); bgFx.sparkle("#fde047"); }
          } else {
            soundEngine.playCorrect(found.size);
            bgFx.sparkle("#34d399");
          }
          const vObj = vocab.find((v) => v.word.toUpperCase().replace(/[^A-Z]/g, "") === hit.word);
          soundEngine.playAudioOrSpeak(vObj?.audioUrl || null, vObj?.word || hit.word.toLowerCase());
          return true;
        }
        return false;
      };

      const syncHighlights = () => {
        const selSet = new Set(selected.map((s) => s.k));
        stageEl.querySelectorAll("[data-rc]").forEach((el) => {
          const k = el.dataset.k;
          el.classList.toggle("selected", selSet.has(k));
        });
        const traceEl = document.getElementById("wsTraceText");
        if (traceEl) traceEl.textContent = selected.map((s) => s.ch).join("") || "—";
        const clrBtn = document.getElementById("wsClearBtn");
        if (clrBtn) clrBtn.textContent = selected.length ? "Clear Trace" : "Clear Board";
      };

      const draw = () => {
        const cellPx = ws.size >= 12 ? "minmax(25px, 31px)" : "minmax(28px, 34px)";
        const cellH = ws.size >= 12 ? "h-[28px]" : "h-8";
        stageEl.innerHTML = `
          <div class="glide-in max-w-3xl mx-auto space-y-2 text-center">
            <div class="flex items-center justify-center gap-1.5 flex-wrap">
              ${ws.placed.map((p) => `<span class="px-3 py-0.5 rounded-full text-xs font-bold border ${found.has(p.word) ? "bg-emerald-500/25 border-emerald-400 text-emerald-200 line-through" : "glass-soft text-slate-200"}">${p.word}</span>`).join("")}
              <span class="px-2.5 py-0.5 rounded-full text-xs font-bold text-emerald-300 bg-emerald-500/12 border border-emerald-400/30">${found.size} / ${ws.placed.length} lit</span>
            </div>

            <div id="wsGridWrap" class="inline-block p-2.5 rounded-3xl glass-card overflow-x-auto max-w-full" dir="ltr">
              <div class="grid gap-1 select-none" style="grid-template-columns: repeat(${ws.size}, ${cellPx}); touch-action: none;">
                ${ws.grid.map((row, r) => row.map((ch, c) => {
                  const k = `${r}-${c}`;
                  const isSel = selected.some((s) => s.k === k);
                  const isFnd = foundCoords.has(k);
                  return `<button type="button" data-rc="${r},${c}" data-k="${k}" class="ws-cell ${cellH} rounded-md border text-[11px] sm:text-xs font-bold ${isFnd ? "found" : "bg-white/5 border-white/10 text-slate-200"} ${isSel ? "selected" : ""}">${ch}</button>`;
                }).join("")).join("")}
              </div>
            </div>

            <div class="flex items-center justify-center gap-3 flex-wrap">
              <span class="text-xs text-slate-400">Tracing: <strong id="wsTraceText" class="text-sky-300 tracking-widest">${selected.map((s) => s.ch).join("") || "—"}</strong></span>
              <button id="wsClearBtn" type="button" class="glass-pill px-3.5 py-1 rounded-full text-xs text-slate-200">${selected.length ? "Clear Trace" : "Clear Board"}</button>
              <button id="wsHintBtn" type="button" class="glass-pill px-3.5 py-1 rounded-full text-xs text-amber-200">◈ Hint</button>
              <button id="wsShuffleBtn" type="button" class="glass-pill px-3.5 py-1 rounded-full text-xs text-sky-200">↻ New Grid</button>
              <span class="text-[11px] text-slate-400 hidden sm:inline">Drag across a word, click letter by letter, or click start → end</span>
            </div>
          </div>
        `;

        const gridWrap = document.getElementById("wsGridWrap");

        stageEl.querySelectorAll("[data-rc]").forEach((b) => {
          b.onpointerdown = (e) => {
            e.preventDefault();
            soundEngine.ensureContext();
            const [r, c] = b.dataset.rc.split(",").map(Number);
            const cellKey = `${r}-${c}`;
            dragged = false;
            pendingToggleDeselect = false;

            if (selected.length >= 1) {
              const first = selected[0];
              // Clicking or starting a drag on the single selected cell:
              // - If it was pre-selected by Hint, keep it locked as the start anchor so BOTH dragging S->H and tapping S->K->E->T->C->H work!
              // - Otherwise allow drag from it, and only toggle-deselect on stationary pointerup.
              if (first.r === r && first.c === c && selected.length === 1) {
                dragAnchor = { r, c };
                if (hintActive) {
                  hintActive = false;
                  soundEngine.playSoftTick();
                  syncHighlights();
                } else {
                  pendingToggleDeselect = true;
                }
                return;
              }

              // If Hint pre-selected a different word's start letter, don't let an unrelated click get snared by a stray ray
              const offHintedWord = hintActive && hintTargetCoords && !hintTargetCoords.has(cellKey);
              if (!offHintedWord) {
                const ray = buildRayCells(first.r, first.c, r, c);
                if (ray && ray.length >= 2) {
                  // When already tracing 2+ letters, only extend if continuing along the same ray direction
                  const sameRay = selected.length < 2 || (
                    Math.sign(ray[1].r - first.r) === Math.sign(selected[1].r - first.r) &&
                    Math.sign(ray[1].c - first.c) === Math.sign(selected[1].c - first.c)
                  );
                  if (sameRay) {
                    selected = ray;
                    hintActive = false;
                    dragAnchor = { r: first.r, c: first.c };
                    soundEngine.playSoftTick();
                    if (checkSelectedMatch()) { dragAnchor = null; draw(); return; }
                    syncHighlights();
                    return;
                  }
                }
              }
            }

            // Start a fresh selection from this cell (never gets stuck concatenating unrelated letters!)
            hintActive = false;
            hintTargetWord = null;
            hintTargetCoords = null;
            dragAnchor = { r, c };
            selected = [{ r, c, k: cellKey, ch: ws.grid[r][c] }];
            soundEngine.playSoftTick();
            syncHighlights();
          };
        });

        gridWrap.onpointermove = (e) => {
          if (!dragAnchor) return;
          const target = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-rc]");
          if (!target) return;
          const [r, c] = target.dataset.rc.split(",").map(Number);
          if (r === dragAnchor.r && c === dragAnchor.c) return;
          const ray = buildRayCells(dragAnchor.r, dragAnchor.c, r, c);
          if (ray) {
            dragged = true;
            selected = ray;
            syncHighlights();
          }
        };

        document.getElementById("wsClearBtn").onclick = () => {
          soundEngine.ensureContext();
          if (selected.length > 0) {
            selected = [];
          } else {
            found = new Set();
            foundCoords = new Set();
          }
          soundEngine.playTap();
          draw();
        };
        document.getElementById("wsHintBtn").onclick = () => {
          soundEngine.ensureContext();
          const remaining = ws.placed.find((p) => !found.has(p.word));
          if (!remaining) return;
          const rIdx = ws.placed.indexOf(remaining);
          if (rIdx >= 0) {
            recordScore("p_wordsearch", rIdx, false, ws.placed.length, null, { hintUsed: true });
          }
          const startKey = remaining.coords[0];
          const [r, c] = startKey.split("-").map(Number);
          selected = [{ r, c, k: startKey, ch: ws.grid[r][c] }];
          hintActive = true;
          hintTargetWord = remaining.word;
          hintTargetCoords = new Set(remaining.coords);
          dragAnchor = null;
          pendingToggleDeselect = false;
          soundEngine.playTap();
          syncHighlights();
          const el = stageEl.querySelector(`[data-k="${startKey}"]`);
          if (el) {
            el.classList.add("ring-2", "ring-amber-300");
            setTimeout(() => el.classList.remove("ring-2", "ring-amber-300"), 1400);
          }
        };
        document.getElementById("wsShuffleBtn").onclick = () => {
          soundEngine.ensureContext();
          gridNonce++;
          ws = buildProceduralWordsearch(vocab.map((v) => v.word), (Date.now() ^ (gridNonce * 2654435761)) >>> 0);
          selected = [];
          found = new Set();
          foundCoords = new Set();
          soundEngine.playTap();
          draw();
        };
      };
      draw();
    },

    // -------------------------------------------------------------------------
    // (q) CROSSWORD — CLASSIC INTERSECTING BLACK & WHITE GRID
    // -------------------------------------------------------------------------
    q_crossword() {
      const cw = buildClassicCrossword(vocab);
      if (!cw || !cw.words.length) {
        stageEl.innerHTML = `<div class="p-10 text-center text-sm text-slate-400">No vocabulary words for Crossword.</div>`;
        return;
      }

      const entered = {};
      const solvedWords = new Set();
      let activeWord = cw.across[0] || cw.down[0];
      let activeKey = activeWord.cells[0];
      const trayLetters = [...new Set(cw.words.map((w) => w.word).join("").split(""))].sort();

      const wordsAtCell = (key) => cw.words.filter((w) => w.cells.includes(key));
      const expectedAt = (key) => {
        const [r, c] = key.split(",").map(Number);
        return cw.cells[r]?.[c] || "";
      };

      const checkCompletedWords = () => {
        for (const w of cw.words) {
          if (solvedWords.has(`${w.num}-${w.dir}`)) continue;
          const allOk = w.cells.every((k) => entered[k] === expectedAt(k));
          if (allOk) {
            solvedWords.add(`${w.num}-${w.dir}`);
            const wIdx = cw.words.indexOf(w);
            recordScore("q_crossword", wIdx >= 0 ? wIdx : solvedWords.size - 1, true, cw.words.length);
            soundEngine.playAudioOrSpeak(w.audioUrl || null, w.rawWord || w.word.toLowerCase());
          }
        }
        if (solvedWords.size === cw.words.length) {
          if (finishExerciseWithReplay) finishExerciseWithReplay();
          else if (celebrateActivityComplete) celebrateActivityComplete();
          else { soundEngine.playCelebration(); bgFx.sparkle("#34d399"); }
        }
      };

      const advanceCursor = () => {
        const idx = activeWord.cells.indexOf(activeKey);
        for (let i = idx + 1; i < activeWord.cells.length; i++) {
          const k = activeWord.cells[i];
          if (entered[k] !== expectedAt(k)) { activeKey = k; return; }
        }
        // Jump to next unsolved word if current word is complete
        const nextWord = cw.words.find((w) => w.cells.some((k) => entered[k] !== expectedAt(k)));
        if (nextWord) {
          activeWord = nextWord;
          activeKey = nextWord.cells.find((k) => entered[k] !== expectedAt(k)) || nextWord.cells[0];
        }
      };

      const applyLetter = (letter) => {
        soundEngine.ensureContext();
        entered[activeKey] = letter;
        if (letter === expectedAt(activeKey)) {
          soundEngine.playCorrect(1);
          checkCompletedWords();
          advanceCursor();
        } else {
          soundEngine.playGentleMiss();
        }
        draw();
      };

      const draw = () => {
        const activeWordSet = new Set(activeWord.cells);
        const maxDim = Math.max(cw.rows, cw.cols);
        const sqPx = maxDim >= 13 ? 28 : maxDim >= 11 ? 32 : 36;

        stageEl.innerHTML = `
          <div class="glide-in max-w-6xl mx-auto space-y-2 text-center">
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              <!-- Classic Black & White Intersecting Grid -->
              <div class="lg:col-span-7 flex flex-col items-center justify-center">
                <div class="inline-block p-2.5 rounded-2xl bg-slate-950 border-2 border-slate-600/80 shadow-2xl overflow-x-auto max-w-full" dir="ltr">
                  <div class="grid" style="grid-template-columns: repeat(${cw.cols}, ${sqPx}px); gap: 2px; background: #090d16;">
                    ${cw.cells.map((row, r) => row.map((ch, c) => {
                      if (ch === null) {
                        return `<div style="width:${sqPx}px;height:${sqPx}px;" class="bg-[#090d16]"></div>`;
                      }
                      const k = `${r},${c}`;
                      const num = cw.cellNumMap[k];
                      const val = entered[k] || "";
                      const ok = val === ch;
                      const wrong = val && val !== ch;
                      const isAct = activeKey === k;
                      const inWord = activeWordSet.has(k);
                      return `
                        <button type="button" data-cw="${k}" style="width:${sqPx}px;height:${sqPx}px;"
                          class="cw-cell relative border font-extrabold text-sm flex items-center justify-center leading-none ${ok ? "solved" : wrong ? "wrong" : inWord ? "in-word" : ""} ${isAct ? "active" : ""}">
                          ${num ? `<span class="absolute top-[1px] left-[2px] text-[9px] font-bold text-slate-600 leading-none pointer-events-none">${num}</span>` : ""}
                          <span class="mt-0.5">${val}</span>
                        </button>
                      `;
                    }).join("")).join("")}
                  </div>
                </div>
              </div>

              <!-- Classic Across & Down Clues + Letter Tray -->
              <div class="lg:col-span-5 space-y-2.5 text-left">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-bold text-emerald-300">${solvedWords.size} / ${cw.words.length} words solved</span>
                  <button id="cwRevBtn" type="button" class="glass-pill px-3.5 py-1 rounded-full text-xs text-amber-200">◈ Reveal Letter</button>
                </div>

                <div class="glass-card rounded-2xl p-3.5 space-y-2.5 text-xs max-h-[250px] overflow-y-auto">
                  ${cw.across.length ? `
                    <div class="space-y-1">
                      <div class="text-[11px] font-bold uppercase tracking-widest text-sky-300">Across</div>
                      ${cw.across.map((w) => {
                        const isCur = activeWord.num === w.num && activeWord.dir === "across";
                        const isDone = solvedWords.has(`${w.num}-across`);
                        return `<button type="button" data-clue="${w.num}-across" class="block w-full text-left px-2 py-1 rounded-lg transition ${isCur ? "bg-sky-500/25 text-white" : "hover:bg-white/5 text-slate-300"} ${isDone ? "line-through opacity-60" : ""}">
                          <strong class="text-sky-300">${w.num}.</strong> ${esc(w.clue)} <span class="text-slate-400">(${w.word.length})</span>
                        </button>`;
                      }).join("")}
                    </div>
                  ` : ""}
                  ${cw.down.length ? `
                    <div class="space-y-1 pt-1 border-t border-white/10">
                      <div class="text-[11px] font-bold uppercase tracking-widest text-amber-300">Down</div>
                      ${cw.down.map((w) => {
                        const isCur = activeWord.num === w.num && activeWord.dir === "down";
                        const isDone = solvedWords.has(`${w.num}-down`);
                        return `<button type="button" data-clue="${w.num}-down" class="block w-full text-left px-2 py-1 rounded-lg transition ${isCur ? "bg-amber-500/25 text-white" : "hover:bg-white/5 text-slate-300"} ${isDone ? "line-through opacity-60" : ""}">
                          <strong class="text-amber-300">${w.num}.</strong> ${esc(w.clue)} <span class="text-slate-400">(${w.word.length})</span>
                        </button>`;
                      }).join("")}
                    </div>
                  ` : ""}
                </div>

                <div class="flex flex-wrap justify-center gap-1.5" dir="ltr">
                  ${trayLetters.map((l) => `<button type="button" data-cwl="${l}" class="glass-pill w-8 h-8 rounded-lg text-xs font-bold text-white">${l}</button>`).join("")}
                </div>
                <div class="text-[11px] text-slate-400 text-center">Click a clue or square (click an intersection twice to switch Across/Down), then type.</div>
              </div>
            </div>
          </div>
        `;

        stageEl.querySelectorAll("[data-cw]").forEach((b) => {
          b.onclick = () => {
            const k = b.dataset.cw;
            const matches = wordsAtCell(k);
            if (k === activeKey && matches.length > 1) {
              // Toggle Across <-> Down on intersection!
              activeWord = matches.find((w) => w !== activeWord) || matches[0];
            } else if (matches.length && !matches.includes(activeWord)) {
              activeWord = matches[0];
            }
            activeKey = k;
            soundEngine.playTap();
            draw();
          };
        });
        stageEl.querySelectorAll("[data-clue]").forEach((b) => {
          b.onclick = () => {
            const [numStr, dir] = b.dataset.clue.split("-");
            const target = cw.words.find((w) => w.num === Number(numStr) && w.dir === dir);
            if (target) {
              activeWord = target;
              activeKey = target.cells.find((k) => entered[k] !== expectedAt(k)) || target.cells[0];
              soundEngine.playTap();
              draw();
            }
          };
        });
        stageEl.querySelectorAll("[data-cwl]").forEach((b) => { b.onclick = () => applyLetter(b.dataset.cwl); });
        document.getElementById("cwRevBtn").onclick = () => {
          entered[activeKey] = expectedAt(activeKey);
          const wIdx = cw.words.indexOf(activeWord);
          if (wIdx >= 0) recordScore("q_crossword", wIdx, false, cw.words.length, null, { hintUsed: true });
          soundEngine.playCorrect(1);
          checkCompletedWords();
          advanceCursor();
          draw();
        };
      };

      const onCwKey = (e) => {
        if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
        if (/^[a-zA-Z]$/.test(e.key)) {
          applyLetter(e.key.toUpperCase());
        } else if (e.key === "Backspace") {
          e.preventDefault();
          if (entered[activeKey]) {
            entered[activeKey] = "";
          } else {
            const idx = activeWord.cells.indexOf(activeKey);
            if (idx > 0) {
              activeKey = activeWord.cells[idx - 1];
              entered[activeKey] = "";
            }
          }
          soundEngine.playTap();
          draw();
        }
      };
      window.addEventListener("keydown", onCwKey);
      draw();
      registerCleanup(() => window.removeEventListener("keydown", onCwKey));
    },

    // -------------------------------------------------------------------------
    // (r) SPLASH CIPHER — 2x PHOTOREALISTIC DUNK BUCKET RESCUE STAGE
    // -------------------------------------------------------------------------
    r_cipher() {
      const pool = seededShuffle(vocab, getRoomSeed("cipher"));
      if (!pool.length) return;
      const STAGES = {
        calm: { poster: "/assets/splash-cipher-calm.webp", video: "/assets/studio/splash_cipher_calm.mp4", loop: true, audioVol: 0, rate: 1.0, audioOnce: false },
        worried: { poster: "/assets/splash-cipher-nervous.webp", video: "/assets/studio/splash_cipher_worried.mp4", loop: true, audioVol: 0.42, rate: 1.05, audioOnce: true },
        splash: { poster: "/assets/splash-cipher-soaked.webp", video: "/assets/studio/splash_cipher_splash.mp4", loop: false, audioVol: 0.88, rate: 1.55, audioOnce: false, nextStage: "drenched" },
        drenched: { poster: "/assets/splash-cipher-soaked.webp", video: "/assets/studio/splash_cipher_drenched.mp4", loop: false, audioVol: 0.55, rate: 1.0, audioOnce: false },
        saved: { poster: "/assets/splash-cipher-saved.webp", video: "/assets/studio/splash_cipher_saved.mp4", loop: false, audioVol: 0.65, rate: 1.25, audioOnce: false }
      };

      let wordIdx = 0, guessed = new Set(), misses = 0, activePhase = null, disposed = false;
      const wordBankOrder = [...vocab].map((v) => String(v?.word || "").trim()).filter(Boolean);
      const solvedCipherWords = new Set();
      const missedCipherWords = new Set();
      const maxMisses = 6;
      const blobUrls = {};

      // Preload still posters for zero-flash phase transitions on mobile & PC
      Object.values(STAGES).forEach((cfg) => { const im = new Image(); im.src = cfg.poster; });

      // Single mobile-safe <video> element (1 hardware H.264 decoder max) backed by matching still poster
      // md:grid-cols-12 (768px+) puts video & keyboard side-by-side on Landscape Phones (844x390) too!
      stageEl.innerHTML = `
        <div class="glide-in max-w-6xl mx-auto px-1 sm:px-2 space-y-1.5 sm:space-y-2">
          <div class="grid grid-cols-1 md:grid-cols-12 gap-3 sm:gap-4 lg:gap-5 items-center">
            <!-- Photorealistic Living Studio Dunk Stage (single mobile-optimized decoder, zero cartoony drips) -->
            <div class="md:col-span-6 lg:col-span-7">
              <div class="relative w-full aspect-video max-h-[min(420px,calc(100dvh-165px))] mx-auto rounded-2xl sm:rounded-3xl overflow-hidden border border-sky-300/30 shadow-2xl bg-slate-950">
                <img id="cipherPoster" src="${STAGES.calm.poster}" alt="Splash Cipher Studio Stage" class="absolute inset-0 w-full h-full object-cover" />
                <video id="cipherVid" poster="${STAGES.calm.poster}" muted playsinline preload="none"
                  class="absolute inset-0 w-full h-full object-cover opacity-0 transition-opacity duration-200"></video>
                <div id="cipherWordBadge" class="absolute top-2.5 left-2.5 z-10 px-2.5 py-0.5 sm:py-1 rounded-full bg-slate-950/90 border border-white/15 text-[11px] sm:text-xs font-bold text-slate-200"></div>
                <div id="cipherDangerBadge" class="absolute top-2.5 right-2.5 z-10 px-3 py-0.5 sm:py-1 rounded-full bg-slate-950/90 border text-[11px] sm:text-xs font-bold"></div>
                <div class="absolute bottom-2.5 left-3 right-3 z-10 h-1.5 rounded-full bg-slate-950/70 overflow-hidden border border-white/10">
                  <div id="cipherMeterFill" class="h-full transition-all duration-300 bg-sky-400" style="width:0%;"></div>
                </div>
              </div>
            </div>

            <!-- Right Control Panel: Clue, Word Slots & Letter Keyboard -->
            <div id="cipherControls" class="md:col-span-6 lg:col-span-5 space-y-2 sm:space-y-3 text-center"></div>
          </div>
        </div>
      `;

      const cipherVid = document.getElementById("cipherVid");
      const cipherPoster = document.getElementById("cipherPoster");

      // Sequential priority blob preloader (one clip at a time -> zero bandwidth contention on phones!)
      const preloadSequentially = async () => {
        for (const key of ["calm", "worried", "splash", "drenched", "saved"]) {
          if (disposed) return;
          try {
            const res = await fetch(STAGES[key].video, { credentials: "omit" });
            if (!res.ok || disposed) continue;
            const blob = await res.blob();
            if (disposed) return;
            blobUrls[key] = URL.createObjectURL(blob);
          } catch (_) {}
        }
      };
      preloadSequentially();

      const switchPhase = (nextPhase) => {
        if (nextPhase === activePhase || !cipherVid || disposed) return;
        activePhase = nextPhase;
        const cfg = STAGES[nextPhase];
        if (!cfg) return;

        // Swap matching still poster behind video so switching src on the single decoder has zero black flash
        if (cipherPoster) cipherPoster.src = cfg.poster;
        cipherVid.poster = cfg.poster;
        cipherVid.loop = cfg.loop;

        const wantAudio = soundEngine.sfxEnabled && cfg.audioVol > 0;
        cipherVid.muted = !wantAudio;
        if (wantAudio) cipherVid.volume = cfg.audioVol;

        // For looping clips with audioOnce, mute cleanly after the first pass
        cipherVid.ontimeupdate = (wantAudio && cfg.audioOnce)
          ? () => { if (cipherVid.duration && cipherVid.currentTime >= cipherVid.duration - 0.35) { cipherVid.muted = true; cipherVid.ontimeupdate = null; } }
          : null;
        cipherVid.onended = cfg.nextStage
          ? () => { if (!disposed && activePhase === nextPhase) switchPhase(cfg.nextStage); }
          : null;

        const srcUrl = blobUrls[nextPhase] || cfg.video;
        if (cipherVid.src !== srcUrl) {
          cipherVid.classList.add("opacity-0");
          cipherVid.src = srcUrl;
        }
        cipherVid.onplaying = () => { if (!disposed) cipherVid.classList.remove("opacity-0"); };
        cipherVid.onloadeddata = () => { if (!disposed && !cipherVid.paused) cipherVid.classList.remove("opacity-0"); };
        try { cipherVid.currentTime = 0; } catch (_) {}
        cipherVid.preservesPitch = true;
        cipherVid.playbackRate = cfg.rate || 1.0;
        cipherVid.play().catch(() => {
          cipherVid.muted = true;
          cipherVid.play().catch(() => {});
        });
      };

      const submitGuess = (rawLetter) => {
        const letter = String(rawLetter || "").trim().toUpperCase();
        if (!/^[A-Z]$/.test(letter)) return;
        const item = pool[wordIdx % pool.length];
        if (!item?.word) return;
        const letters = item.word.toUpperCase().replace(/[^A-Z]/g, "").split("");
        if (!letters.length) return;
        if (guessed.has(letter) || misses >= maxMisses || letters.every((ch) => guessed.has(ch))) return;

        try { soundEngine.ensureContext(); } catch (_) {}
        guessed.add(letter);

        const isHit = letters.includes(letter);
        const justWon = isHit && letters.every((ch) => guessed.has(ch));
        let justLost = false;

        if (justWon) {
          solvedCipherWords.add(String(item.word || "").toLowerCase());
        } else if (!isHit) {
          misses++;
          if (misses >= maxMisses) {
            justLost = true;
            missedCipherWords.add(String(item.word || "").toLowerCase());
          }
        }

        // Always update the UI FIRST so a downstream audio/animation/grading error can NEVER freeze the keyboard or slots!
        renderControls();

        try {
          if (justWon) {
            const allWordsDone = solvedCipherWords.size + missedCipherWords.size >= pool.length;
            recordScore("r_cipher", wordIdx % pool.length, true, pool.length);
            if (allWordsDone && finishExerciseWithReplay) {
              const nb = document.getElementById("nextCipherBtn");
              if (nb) nb.remove();
              finishExerciseWithReplay();
            } else if (allWordsDone && celebrateActivityComplete) {
              celebrateActivityComplete();
            } else {
              soundEngine.playCelebration();
              bgFx.sparkle("#34d399");
            }
            soundEngine.playAudioOrSpeak(item.audioUrl || null, item.word);
          } else if (isHit) {
            soundEngine.playCorrect(1);
          } else if (justLost) {
            const allWordsDone = solvedCipherWords.size + missedCipherWords.size >= pool.length;
            recordScore("r_cipher", wordIdx % pool.length, false, pool.length, null, { revealed: true });
            bgFx.coolDown();
            if (allWordsDone && finishExerciseWithReplay) {
              const nb = document.getElementById("nextCipherBtn");
              if (nb) nb.remove();
              finishExerciseWithReplay();
            }
          } else {
            recordScore("r_cipher", wordIdx % pool.length, false, pool.length);
            soundEngine.playGentleMiss();
          }
        } catch (err) {
          console.error("[r_cipher] post-guess feedback error:", err);
        }
      };

      const renderControls = () => {
        const item = pool[wordIdx % pool.length];
        const letters = item.word.toUpperCase().replace(/[^A-Z]/g, "").split("");
        const won = letters.every((ch) => guessed.has(ch));
        const lost = misses >= maxMisses;
        const nextPhase = won ? "saved" : lost ? "splash" : misses >= 2 ? "worried" : "calm";
        const meterPct = Math.round((misses / maxMisses) * 100);

        switchPhase(nextPhase);

        const wordBadge = document.getElementById("cipherWordBadge");
        const dangerBadge = document.getElementById("cipherDangerBadge");
        const meterFill = document.getElementById("cipherMeterFill");
        const controls = document.getElementById("cipherControls");

        if (wordBadge) wordBadge.textContent = `Word ${(wordIdx % pool.length) + 1} / ${pool.length}`;
        if (dangerBadge) {
          dangerBadge.className = `absolute top-3 right-3 z-10 px-3.5 py-1 rounded-full bg-slate-950/90 border text-xs font-bold ${lost ? "border-sky-400/60 text-sky-200" : won ? "border-emerald-400/60 text-emerald-200" : misses >= 4 ? "border-rose-400/60 text-rose-200" : "border-amber-300/40 text-amber-200"}`;
          dangerBadge.textContent = lost ? "💦 SPLASH! Soaked!" : won ? "✦ Dry & Safe!" : `Danger: ${misses} / ${maxMisses}`;
        }
        if (meterFill) {
          meterFill.className = `h-full transition-all duration-300 ${won ? "bg-emerald-400" : misses >= 4 ? "bg-rose-400" : "bg-sky-400"}`;
          meterFill.style.width = `${won ? 100 : meterPct}%`;
        }

        if (controls) {
          const wLen = letters.length;
          const wrongLetters = [...guessed].filter((l) => !letters.includes(l));
          const tileMaxW = wLen <= 8 ? 42 : wLen <= 11 ? 36 : wLen <= 14 ? 30 : 24;
          const tileH = wLen <= 8 ? 44 : wLen <= 11 ? 40 : wLen <= 14 ? 36 : 32;
          const tileFont = wLen <= 8
            ? "clamp(15px, 2.8vw, 20px)"
            : wLen <= 11
              ? "clamp(13px, 2.3vw, 18px)"
              : wLen <= 14
                ? "clamp(11px, 1.9vw, 15px)"
                : "clamp(10px, 1.5vw, 13px)";
          const tileGapCls = wLen <= 10 ? "gap-1.5" : wLen <= 14 ? "gap-1" : "gap-0.5";

          controls.innerHTML = `
            ${wordBankOrder.length ? `
              <div id="cipherWordBank" class="flex flex-wrap items-center justify-center gap-1.5 pb-1" dir="ltr" aria-label="Target Word Bank">
                ${wordBankOrder.map((w) => {
                  const low = w.toLowerCase();
                  const isSolved = solvedCipherWords.has(low);
                  const isMissed = missedCipherWords.has(low);
                  return `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${isSolved ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-200" : isMissed ? "bg-rose-500/20 border-rose-400/55 text-rose-200" : "bg-white/5 border-white/15 text-slate-300"}">${isSolved ? "✓ " : isMissed ? "✕ " : ""}${esc(w)}</span>`;
                }).join("")}
              </div>
            ` : ""}
            <div class="p-2.5 sm:p-3.5 rounded-2xl glass-soft text-xs sm:text-sm md:text-base text-slate-100 leading-snug">
              <strong class="text-sky-300">Clue (${esc(item.pos || "word")}):</strong> ${esc(item.definition)}
            </div>
            <div class="flex justify-center flex-nowrap w-full max-w-full ${tileGapCls} px-0.5" dir="ltr">
              ${letters.map((ch) => `<div style="flex:0 1 ${tileMaxW}px;min-width:0;height:${tileH}px;font-size:${tileFont};" class="rounded-lg sm:rounded-xl border-b-2 flex items-center justify-center font-extrabold leading-none ${guessed.has(ch) ? "border-emerald-400 bg-emerald-500/20 text-white" : lost ? "border-rose-400 bg-rose-500/20 text-rose-200" : "border-sky-400/50 bg-white/5 text-transparent"}">${guessed.has(ch) || lost ? ch : "_"}</div>`).join("")}
            </div>
            ${won || lost ? `
              <div class="p-2.5 sm:p-3.5 rounded-2xl border text-xs sm:text-sm font-bold ${won ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200" : "bg-sky-500/20 border-sky-400/50 text-sky-100"}">
                ${won
                  ? `✦ Bucket Hoisted! Saved “${esc(item.word)}” ${esc(item.ipa || "")}`
                  : `💦 Soaked! The word was “${esc(item.word)}”${wrongLetters.length ? `<div class="mt-1 text-[11px] font-medium text-rose-200/90">Missed letters: ${esc(wrongLetters.join(" · "))}</div>` : ""}`}
              </div>
              <button id="nextCipherBtn" type="button" class="luminous-btn px-6 py-2 rounded-full text-xs sm:text-sm">Next Word →</button>
            ` : `
              <div class="flex flex-wrap justify-center gap-1 sm:gap-1.5" dir="ltr">
                ${"ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((l) => {
                  const used = guessed.has(l), ok = used && letters.includes(l);
                  return `<button type="button" data-let="${l}" ${used ? "disabled" : ""} class="w-8 h-8 sm:w-9 sm:h-9 rounded-lg text-xs font-bold border transition ${ok ? "bg-emerald-500/30 border-emerald-400 text-emerald-200" : used ? "bg-rose-500/15 border-rose-400/30 text-slate-500" : "glass-soft hover:border-sky-400 text-slate-100"}">${l}</button>`;
                }).join("")}
              </div>
              <div class="hidden sm:block text-[11px] text-slate-400">Guess the letters before the overhead bucket tips!</div>
            `}
          `;

        }
      };

      // Delegated click handler on #cipherControls (never loses bindings across re-renders)
      const cipherControlsEl = document.getElementById("cipherControls");
      if (cipherControlsEl) {
        cipherControlsEl.onclick = (ev) => {
          const letBtn = ev.target?.closest?.("[data-let]");
          if (letBtn && !letBtn.disabled) {
            submitGuess(letBtn.dataset.let);
            return;
          }
          const nextBtn = ev.target?.closest?.("#nextCipherBtn");
          if (nextBtn) {
            wordIdx++;
            guessed = new Set();
            misses = 0;
            activePhase = null;
            try { soundEngine.playTap(); } catch (_) {}
            renderControls();
          }
        };
      }

      const onCipherKey = (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
        if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
        const pop = document.getElementById("wordPopover");
        if (pop && !pop.classList.contains("hidden")) return;
        let ch = "";
        if (/^[a-zA-Z]$/.test(e.key)) {
          ch = e.key.toUpperCase();
        } else if (/^Key([A-Z])$/.test(String(e.code || ""))) {
          // Physical key fallback so typing A-Z still works even when OS keyboard is set to Thai/Arabic/Chinese!
          ch = String(e.code).slice(3);
        }
        if (ch) submitGuess(ch);
      };
      window.addEventListener("keydown", onCipherKey);
      renderControls();
      registerCleanup(() => {
        disposed = true;
        if (cipherVid) {
          cipherVid.onended = null;
          cipherVid.ontimeupdate = null;
          try { cipherVid.pause(); } catch (_) {}
          cipherVid.removeAttribute("src");
          try { cipherVid.load(); } catch (_) {}
        }
        Object.values(blobUrls).forEach((u) => { try { URL.revokeObjectURL(u); } catch (_) {} });
        window.removeEventListener("keydown", onCipherKey);
      });
    },

    // -------------------------------------------------------------------------
    // STAGE 4 · (m) LUMINOUS QUESTION WHEEL + STARTER PHRASE CHIPS
    // -------------------------------------------------------------------------
    m_wheel() {
      const qs = Array.isArray(payload.discussionQuestions) && payload.discussionQuestions.length
        ? payload.discussionQuestions
        : [`What did you find most interesting about ${payload.THEME}?`];
      const starters = Array.isArray(payload.starterPhrases) && payload.starterPhrases.length
        ? payload.starterPhrases
        : ["From my perspective, …", "One example is …", "What matters most is …"];
      let angle = 0, vel = 0, rafId = null, lastSeg = -1, selectedQ = qs[0];

      stageEl.innerHTML = `
        <div class="glide-in max-w-4xl mx-auto space-y-4 text-center">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div class="flex flex-col items-center gap-3.5">
              <canvas id="wheelCanvas" width="280" height="280" class="max-w-full cursor-pointer"></canvas>
              <button id="spinBtn" type="button" class="px-6 py-2.5 rounded-full text-xs font-bold bg-gradient-to-r from-amber-300 to-yellow-400 text-slate-950">✦ Spin the Lantern Wheel</button>
            </div>
            <div class="space-y-4">
              <div class="glass-card rounded-3xl p-5 border-yellow-400/30 space-y-2.5">
                <div class="text-xs font-bold uppercase tracking-wider text-yellow-300">Spotlight Prompt</div>
                <p id="wheelQuestion" class="text-lg font-bold text-white leading-snug">${esc(selectedQ)}</p>
                <button id="wheelSpeakBtn" type="button" class="glass-pill px-3.5 py-1.5 rounded-full text-xs font-semibold text-sky-200">🔊 Read Aloud</button>
              </div>
              <div class="space-y-2">
                <div class="text-xs font-bold text-slate-400 uppercase tracking-wider">CEFR ${esc(payload.CEFR_LEVEL)} Starter Phrase Chips:</div>
                <div class="flex flex-wrap justify-center gap-2">
                  ${starters.map((p) => `<button type="button" data-sp="${esc(p)}" class="glass-pill px-3.5 py-1.5 rounded-full text-xs font-semibold text-slate-200">${esc(p)}</button>`).join("")}
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      const wc = document.getElementById("wheelCanvas"), wx = wc.getContext("2d");
      const colors = ["#38bdf8", "#818cf8", "#34d399", "#fb7185", "#fbbf24", "#a78bfa"];
      const slice = (Math.PI * 2) / qs.length;
      const reducedMotionWheel = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
      let wheelActive = true;
      const paintWheel = () => {
        wx.clearRect(0, 0, 280, 280);
        wx.save(); wx.translate(140, 140);
        for (let i = 0; i < qs.length; i++) {
          wx.beginPath(); wx.moveTo(0, 0); wx.arc(0, 0, 122, angle + i * slice, angle + (i + 1) * slice); wx.closePath();
          wx.fillStyle = colors[i % colors.length] + "38"; wx.strokeStyle = colors[i % colors.length]; wx.lineWidth = 2; wx.fill(); wx.stroke();
          wx.save(); wx.rotate(angle + (i + 0.5) * slice);
          wx.fillStyle = "#f8fafc"; wx.font = "700 14px system-ui"; wx.textAlign = "right"; wx.fillText(`Q${i + 1}`, 98, 5); wx.restore();
        }
        wx.fillStyle = "#0b1124"; wx.beginPath(); wx.arc(0, 0, 24, 0, Math.PI * 2); wx.fill(); wx.strokeStyle = "#fde68a"; wx.stroke();
        wx.restore();
        wx.fillStyle = "#fde68a"; wx.beginPath(); wx.moveTo(140, 22); wx.lineTo(131, 4); wx.lineTo(149, 4); wx.closePath(); wx.fill();
      };
      const drawWheel = () => {
        if (!wheelActive || document.hidden) { rafId = null; return; }
        if (vel > 0.002) {
          angle += vel; vel *= 0.978;
          const seg = Math.floor((((Math.PI * 1.5 - angle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / slice);
          if (seg !== lastSeg) { lastSeg = seg; soundEngine.playSoftTick(); }
          if (vel <= 0.002) {
            vel = 0; selectedQ = qs[seg];
            document.getElementById("wheelQuestion").textContent = selectedQ;
            soundEngine.playCorrect(2); bgFx.sparkle("#fde68a");
            soundEngine.speak(selectedQ);
          }
        }
        paintWheel();
        if (vel > 0) {
          rafId = requestAnimationFrame(drawWheel);
        } else {
          rafId = null;
        }
      };
      const onWheelVis = () => {
        if (!wheelActive) return;
        if (document.hidden && rafId) { cancelAnimationFrame(rafId); rafId = null; }
        else if (!document.hidden && vel > 0 && !rafId) { rafId = requestAnimationFrame(drawWheel); }
      };
      document.addEventListener("visibilitychange", onWheelVis);
      paintWheel();
      const spin = () => {
        soundEngine.ensureContext();
        soundEngine.playTap();
        if (reducedMotionWheel) {
          angle += 1.4 + Math.random() * 4.2;
          const seg = Math.floor((((Math.PI * 1.5 - angle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / slice);
          selectedQ = qs[seg];
          document.getElementById("wheelQuestion").textContent = selectedQ;
          paintWheel();
          soundEngine.playCorrect(2);
          soundEngine.speak(selectedQ);
          return;
        }
        vel = 0.28 + Math.random() * 0.16;
        if (!rafId) rafId = requestAnimationFrame(drawWheel);
      };
      document.getElementById("spinBtn").onclick = spin; wc.onclick = spin;
      document.getElementById("wheelSpeakBtn").onclick = () => soundEngine.speak(selectedQ);
      stageEl.querySelectorAll("[data-sp]").forEach((b) => { b.onclick = () => soundEngine.speak(b.dataset.sp.replace("…", "")); });
      registerCleanup(() => { wheelActive = false; document.removeEventListener("visibilitychange", onWheelVis); if (rafId) cancelAnimationFrame(rafId); });
    },

    // -------------------------------------------------------------------------
    // STAGE 4 · OPT-IN AI DISCUSSION CHATBOT (LIVE VOCAB PILL TRACKER)
    // -------------------------------------------------------------------------
    ai_chat() {
      const chatFn = httpsCallable(functions, "lessonChatTurn");
      const usedVocab = new Set();
      const history = [];
      let turns = 0;

      stageEl.innerHTML = `
        <div class="glide-in max-w-3xl mx-auto space-y-3">
          <div class="flex items-center justify-end">
            <span id="chatTurnTag" class="text-xs text-slate-400">Turn 0 / 4</span>
          </div>
          <div class="glass-card rounded-3xl p-5 space-y-4">
            <div class="flex flex-wrap justify-center gap-2">
              ${vocab.map((v) => `<span data-cv="${esc(v.word)}" class="px-3 py-1 rounded-full text-xs font-semibold border border-white/15 bg-white/5 text-slate-300">${esc(v.word)}</span>`).join("")}
            </div>
            <div id="chatLog" class="space-y-2.5 max-h-60 overflow-y-auto text-sm pr-1">
              <div class="p-3.5 rounded-2xl bg-sky-500/15 border border-sky-400/25 text-slate-100">
                <strong class="text-sky-300">Tutor AI:</strong> Let's talk about <em>${esc(payload.THEME)}</em>! Try weaving in one of the target words above.
              </div>
            </div>
            <div class="flex gap-2">
              <input id="chatInput" type="text" placeholder="Type your reply…" class="flex-1 px-4 py-2.5 rounded-2xl bg-slate-950/75 border border-white/15 text-sm text-white outline-none focus:border-sky-400" />
              <button id="chatSendBtn" type="button" class="luminous-btn px-5 py-2.5 rounded-2xl text-xs">Send</button>
            </div>
            <div id="chatStatus" class="text-xs text-rose-300 min-h-[18px] text-center"></div>
          </div>
        </div>
      `;

      const send = async () => {
        const input = document.getElementById("chatInput");
        const txt = input.value.trim();
        if (!txt || turns >= 4) return;
        if (!getStudentUser()) {
          document.getElementById("chatStatus").textContent = "Please click Sign in (Google) in the top bar first to use the AI Chatbot.";
          return;
        }
        document.getElementById("chatStatus").textContent = "";
        const log = document.getElementById("chatLog");
        log.innerHTML += `<div class="p-3.5 rounded-2xl bg-white/10 text-slate-100 text-right">${esc(txt)}</div>`;
        input.value = "";

        let hits = 0;
        const cvPills = Array.from(stageEl.querySelectorAll("[data-cv]"));
        vocab.forEach((v) => {
          const safe = String(v.word || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          if (safe && new RegExp(`\\b${safe}\\b`, "i").test(txt)) {
            usedVocab.add(v.word); hits++;
            const p = cvPills.find((el) => el.dataset.cv === v.word);
            if (p) p.className = "px-3 py-1 rounded-full text-xs font-bold border border-emerald-400 bg-emerald-500/25 text-emerald-200";
          }
        });
        if (hits) { soundEngine.playCorrect(usedVocab.size); bgFx.sparkle("#34d399"); }

        try {
          turns++;
          document.getElementById("chatTurnTag").textContent = `Turn ${turns} / 4`;
          const res = await chatFn({ lessonId: payload.lessonId, message: txt, history });
          const reply = res.data?.reply || "Lovely point! Keep practicing those new words.";
          history.push({ role: "user", text: txt }, { role: "model", text: reply });
          log.innerHTML += `<div class="p-3.5 rounded-2xl bg-sky-500/15 border border-sky-400/25 text-slate-100"><strong class="text-sky-300">Tutor AI:</strong> ${esc(reply)}</div>`;
          log.scrollTop = log.scrollHeight;
        } catch (err) {
          turns--;
          document.getElementById("chatTurnTag").textContent = `Turn ${turns} / 4`;
          document.getElementById("chatStatus").textContent = err.message || "Chat turn could not complete.";
          soundEngine.playGentleMiss();
        }
      };
      document.getElementById("chatSendBtn").onclick = send;
      document.getElementById("chatInput").onkeydown = (e) => { if (e.key === "Enter") send(); };
    },

    // -------------------------------------------------------------------------
    // STAGE 4 · OPT-IN ACOUSTIC VOICE QUIZ (3 Qs <=10s · SINGLE BATCHED CALL)
    // -------------------------------------------------------------------------
    acoustic_quiz() {
      const gradeFn = httpsCallable(functions, "gradeAcousticQuiz", { timeout: 180000 });
      const qs = Array.isArray(payload.acousticQuizItems) && payload.acousticQuizItems.length
        ? payload.acousticQuizItems.slice(0, 3)
        : [{ id: 1, question: `Describe what you learned about ${payload.THEME}.`, audioUrl: null }];
      let curQ = 0, recording = false, recTimer = 10, recInterval = null, mediaRec = null, chunks = [];
      const recordedClips = [];

      const draw = () => {
        const q = qs[curQ];
        const allRecorded = recordedClips.length >= qs.length;

        stageEl.innerHTML = `
          <div class="glide-in max-w-3xl mx-auto space-y-4 text-center">
            <div class="flex items-center justify-end">
              <span class="text-xs text-slate-400">Recorded ${recordedClips.length} / ${qs.length} &middot; Max 10s each</span>
            </div>

            <div class="glass-card rounded-3xl p-7 space-y-5 flex flex-col items-center">
              ${!allRecorded ? `
                <div class="text-xs uppercase tracking-wider text-sky-300 font-bold">Question ${curQ + 1} of ${qs.length}</div>
                <p class="text-lg sm:text-xl font-bold text-white max-w-xl">“${esc(q.question)}”</p>
                <button id="playQAudioBtn" type="button" class="glass-pill px-4 py-1.5 rounded-full text-xs text-sky-200">🔊 Hear Question</button>

                <button id="micRingBtn" type="button" class="medallion-orb w-32 h-32 rounded-full ${recording ? "!border-rose-400 animate-pulse" : ""} flex flex-col items-center justify-center hover:scale-105 transition cursor-pointer">
                  <span class="text-3xl drop-shadow">🎙️</span>
                  <span id="micLabel" class="text-xs font-bold text-white mt-1 drop-shadow">${recording ? `${recTimer}s… Tap Stop` : "Tap to Record"}</span>
                </button>
              ` : `
                <div class="text-emerald-300 font-bold text-base">✦ All ${qs.length} voice answers recorded!</div>
                <button id="submitAcousticBtn" type="button" class="luminous-btn px-7 py-3 rounded-full text-sm">Grade My Speaking &amp; Pronunciation</button>
              `}

              <div id="acousticResultBox" class="w-full text-xs text-slate-300"></div>
            </div>
          </div>
        `;

        const pq = document.getElementById("playQAudioBtn");
        if (pq) pq.onclick = () => soundEngine.playAudioOrSpeak(q.audioUrl || null, q.question);

        const micBtn = document.getElementById("micRingBtn");
        if (micBtn) {
          micBtn.onclick = async () => {
            if (!getStudentUser()) {
              document.getElementById("acousticResultBox").innerHTML = `<span class="text-rose-300">Please click Sign in (Google) in the top bar before recording.</span>`;
              return;
            }
            if (recording && mediaRec) {
              clearInterval(recInterval);
              mediaRec.stop();
              return;
            }
            try {
              const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
              const mimeCandidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
              const supported = typeof MediaRecorder !== "undefined" ? mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) : null;
              const mimeType = supported || "audio/webm";
              mediaRec = supported ? new MediaRecorder(stream, { mimeType: supported }) : new MediaRecorder(stream);
              chunks = [];
              mediaRec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
              mediaRec.onstop = () => {
                recording = false;
                stream.getTracks().forEach((tr) => tr.stop());
                const blob = new Blob(chunks, { type: mimeType });
                recordedClips.push({ questionId: q.id, question: q.question, blob, mimeType, durationSec: Math.max(1, 10 - recTimer) });
                soundEngine.playCorrect(recordedClips.length);
                if (curQ + 1 < qs.length) curQ++;
                draw();
              };
              recording = true;
              recTimer = 10;
              mediaRec.start();
              draw();
              recInterval = setInterval(() => {
                recTimer--;
                const lbl = document.getElementById("micLabel");
                if (lbl) lbl.textContent = `${recTimer}s… Tap Stop`;
                if (recTimer <= 0 && mediaRec && mediaRec.state === "recording") {
                  clearInterval(recInterval);
                  mediaRec.stop();
                }
              }, 1000);
            } catch (err) {
              document.getElementById("acousticResultBox").innerHTML = `<span class="text-rose-300">Microphone access error: ${esc(err.message)}</span>`;
            }
          };
        }

        const subBtn = document.getElementById("submitAcousticBtn");
        if (subBtn) {
          subBtn.onclick = async () => {
            const user = getStudentUser();
            if (!user) return;
            subBtn.disabled = true;
            const resBox = document.getElementById("acousticResultBox");
            resBox.textContent = "Uploading audio & grading pronunciation with Gemini…";
            try {
              const uploaded = [];
              for (const clip of recordedClips) {
                const ext = clip.mimeType.includes("mp4") ? "m4a" : "webm";
                const storagePath = `lesson_submissions/${payload.lessonId}/${user.uid}/q${clip.questionId}_${Date.now()}.${ext}`;
                const sRef = ref(storage, storagePath);
                await uploadBytes(sRef, clip.blob, { contentType: clip.mimeType });
                uploaded.push({
                  questionId: clip.questionId,
                  question: clip.question,
                  storagePath,
                  mimeType: clip.mimeType,
                  durationSec: clip.durationSec
                });
              }

              const res = await gradeFn({ lessonId: payload.lessonId, clips: uploaded });
              const g = res.data || {};
              soundEngine.playCelebration(); bgFx.sparkle("#34d399");
              recordScore("acoustic_quiz", 0, (g.overallScore || 0) >= 60, 1, Number(g.overallScore || 0));
              resBox.innerHTML = `
                <div class="p-4 rounded-2xl bg-white/5 border border-emerald-400/35 text-left space-y-2">
                  <div class="flex justify-between font-bold text-emerald-300">
                    <span>Speaking &amp; Pronunciation Report</span>
                    <span>${Math.round(g.overallScore || 0)}% (Correctness ${Math.round(g.correctnessScore || 0)}% · Pronunciation ${Math.round(g.pronunciationScore || 0)}%)</span>
                  </div>
                  <p class="text-slate-200">${esc(g.feedback || "")}</p>
                  ${Array.isArray(g.mispronouncedWords) && g.mispronouncedWords.length ? `
                    <div class="flex flex-wrap gap-1.5 pt-1">
                      <span class="text-slate-400">Practice pronouncing:</span>
                      ${g.mispronouncedWords.map((w) => `<button type="button" data-vocab="${esc(w)}" class="px-2 py-0.5 rounded bg-amber-500/25 text-amber-200 font-semibold">${esc(w)} 🔊</button>`).join("")}
                    </div>
                  ` : ""}
                </div>
              `;
            } catch (err) {
              subBtn.disabled = false;
              soundEngine.playGentleMiss();
              resBox.innerHTML = `<span class="text-rose-300">Grading failed: ${esc(err.message)}</span>`;
            }
          };
        }
      };
      draw();
      registerCleanup(() => { clearInterval(recInterval); if (mediaRec && mediaRec.state === "recording") mediaRec.stop(); });
    }
  };
}
