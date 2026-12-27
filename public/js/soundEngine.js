// public/js/soundEngine.js
// Unified Calm Acoustic Web Audio + British Voice Engine shared by Layer 1 (LessonBuilderModal)
// and Layer 3 (Dynamic Student Web App). Zero harsh/geeky buzzers; warm harp/marimba resonance,
// rising step chords, gentle cello miss, auto-ducking ambient celesta pad, and cached MP3 priority.

const STORAGE_KEY_SFX = "aiStudio_sfxEnabled";
const STORAGE_KEY_AMBIENT = "aiStudio_ambientEnabled";

class StudioSoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.speechAnalyser = null;
    this.activeMediaSource = null;
    this.orchDryBus = null;
    this.orchWetBus = null;
    this._finaleBag = [];
    this._lastFinaleIdx = -1;
    this.ambientGain = null;
    this.ambientTimer = null;
    this.ambientStep = 0;
    this.ambientRunning = false;
    this.activeAudioEl = null;
    this.activeBufferSource = null;
    this._playSeq = 0;
    this._lastAudioPlayAt = 0;
    this._rawCache = new Map();
    this._bufferCache = new Map();
    this._blobUrlCache = new Map();
    this._inflightFetch = new Map();

    this.sfxEnabled = this._loadBool(STORAGE_KEY_SFX, true);
    this.ambientEnabled = this._loadBool(STORAGE_KEY_AMBIENT, false);
    this.speechRate = 0.94;
    this.voices = [];
    this.britishFemaleVoices = [];
    this.usFemaleVoices = [];
    this.accentMode = this._loadAccentMode();
    this.autoRotateFemale = true;
    this.lastRotatedUri = null;
    this._lockedVoice = null;
    this.selectedVoice = null;
    this.onVoicesReadyCallbacks = [];
    this._initSpeech();
  }

  _loadAccentMode() {
    try {
      const saved = localStorage.getItem("aiStudio_englishAccent");
      if (saved === "en-US" || saved === "en-GB" || saved === "auto") return saved;
    } catch (_) {}
    return "auto";
  }

  getEffectiveAccent() {
    if (this.accentMode === "en-US" || this.accentMode === "en-GB") return this.accentMode;
    try {
      const appLang = (localStorage.getItem("aiLearning_studentLang") || localStorage.getItem("aiLearning_guideLocale") || "").toLowerCase();
      if (/^(es|pt|ja|ko|en-us)/.test(appLang)) return "en-US";
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      if (/^America\//.test(tz)) return "en-US";
    } catch (_) {}
    return "en-GB";
  }

  setAccentMode(mode) {
    const next = mode === "en-US" || mode === "en-GB" ? mode : "auto";
    this.accentMode = next;
    try { localStorage.setItem("aiStudio_englishAccent", next); } catch (_) {}
    this.autoRotateFemale = true;
    this._refreshVoicePools?.();
  }

  _loadBool(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : v === "true";
    } catch (_) {
      return fallback;
    }
  }

  _saveBool(key, val) {
    try {
      localStorage.setItem(key, String(Boolean(val)));
    } catch (_) {}
  }

  ensureContext() {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.72;
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      if (this.ambientEnabled && !this.ambientRunning) {
        this.startAmbientPad();
      }
      return this.ctx;
    } catch (_) {
      this.ctx = null;
      return null;
    }
  }

  setSfxEnabled(enabled) {
    this.sfxEnabled = Boolean(enabled);
    this._saveBool(STORAGE_KEY_SFX, this.sfxEnabled);
    if (!this.sfxEnabled) this.stopSpeech();
    return this.sfxEnabled;
  }

  toggleSfx() {
    return this.setSfxEnabled(!this.sfxEnabled);
  }

  setAmbientEnabled(enabled) {
    this.ambientEnabled = Boolean(enabled);
    this._saveBool(STORAGE_KEY_AMBIENT, this.ambientEnabled);
    if (this.ambientEnabled) {
      this.ensureContext();
      this.startAmbientPad();
    } else {
      this.stopAmbientPad();
    }
  }

  getSpeechAnalyser() {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (!this.speechAnalyser) {
      try {
        this.speechAnalyser = ctx.createAnalyser();
        this.speechAnalyser.fftSize = 512;
        this.speechAnalyser.smoothingTimeConstant = 0.65;
        this.speechAnalyser.connect(ctx.destination);
      } catch (_) {
        this.speechAnalyser = null;
      }
    }
    return this.speechAnalyser;
  }

  _ensureOrchestra() {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (this.orchDryBus && this.orchWetBus) return ctx;
    try {
      const lowWarm = ctx.createBiquadFilter();
      lowWarm.type = "lowshelf";
      lowWarm.frequency.value = 210;
      lowWarm.gain.value = 3.2;

      const highSoft = ctx.createBiquadFilter();
      highSoft.type = "lowpass";
      highSoft.frequency.value = 3600;
      highSoft.Q.value = 0.65;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 3.0;
      comp.attack.value = 0.012;
      comp.release.value = 0.22;

      const rate = ctx.sampleRate;
      const len = Math.floor(rate * 2.0);
      const ir = ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const data = ir.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const t = i / len;
          const white = Math.random() * 2 - 1;
          lp = lp * 0.80 + white * 0.20;
          const env = Math.pow(1 - t, 2.6);
          const pre = i < rate * 0.018 ? (i / (rate * 0.018)) * 0.4 : 1.0;
          data[i] = lp * env * pre;
        }
      }
      const convolver = ctx.createConvolver();
      convolver.buffer = ir;

      this.orchDryBus = ctx.createGain();
      this.orchDryBus.gain.value = 0.72;
      this.orchWetBus = ctx.createGain();
      this.orchWetBus.gain.value = 0.50;

      this.orchDryBus.connect(lowWarm);
      this.orchWetBus.connect(convolver);
      convolver.connect(lowWarm);
      lowWarm.connect(highSoft);
      highSoft.connect(comp);
      comp.connect(this.masterGain);
    } catch (_) {
      this.orchDryBus = this.masterGain;
      this.orchWetBus = null;
    }
    return ctx;
  }

  _orchRoute(node, panVal = 0, wetMix = 0.95) {
    const ctx = this.ctx;
    if (!ctx || !this.orchDryBus) return;
    let out = node;
    if (typeof ctx.createStereoPanner === "function") {
      const pan = ctx.createStereoPanner();
      pan.pan.value = panVal;
      node.connect(pan);
      out = pan;
    }
    out.connect(this.orchDryBus);
    if (this.orchWetBus && wetMix > 0) {
      const send = ctx.createGain();
      send.gain.value = wetMix;
      out.connect(send);
      send.connect(this.orchWetBus);
    }
  }

  _orchString(freq, offset = 0, dur = 1.55, peak = 0.085, { pan = 0, cutoff = 1450, attack = 0.11 } = {}) {
    if (!this.sfxEnabled) return;
    const c = this._ensureOrchestra();
    if (!c) return;
    const t = c.currentTime + offset;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoff * 0.72, t);
    filter.frequency.linearRampToValueAtTime(cutoff * 1.22, t + attack * 1.1);
    filter.frequency.exponentialRampToValueAtTime(cutoff * 0.68, t + dur);
    filter.Q.value = 0.85;

    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + attack);
    env.gain.setValueAtTime(peak * 0.86, t + dur * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    [-5.5, 0, 5.5].forEach((cents, idx) => {
      const osc = c.createOscillator();
      osc.type = idx === 1 ? "triangle" : "sawtooth";
      osc.frequency.setValueAtTime(freq, t);
      osc.detune.setValueAtTime(cents, t);
      const g = c.createGain();
      g.gain.value = idx === 1 ? 0.54 : 0.23;
      osc.connect(g);
      g.connect(filter);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    });

    filter.connect(env);
    this._orchRoute(env, pan, 0.95);
  }

  _orchHorn(freq, offset = 0, dur = 1.35, peak = 0.095, pan = 0) {
    if (!this.sfxEnabled) return;
    const c = this._ensureOrchestra();
    if (!c) return;
    const t = c.currentTime + offset;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(480, t);
    lp.frequency.linearRampToValueAtTime(1180, t + 0.12);
    lp.frequency.exponentialRampToValueAtTime(580, t + dur);
    lp.Q.value = 1.35;

    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.09);
    env.gain.setValueAtTime(peak * 0.82, t + dur * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    [-3, 3].forEach((cents) => {
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(freq, t);
      o.detune.setValueAtTime(cents, t);
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.05);
    });

    lp.connect(env);
    this._orchRoute(env, pan, 1.05);
  }

  _orchFluteGlow(freq, offset = 0, dur = 1.15, peak = 0.065, pan = -0.18) {
    if (!this.sfxEnabled) return;
    const c = this._ensureOrchestra();
    if (!c) return;
    const t = c.currentTime + offset;
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, t);

    const lfo = c.createOscillator();
    lfo.frequency.value = 5.4;
    const lfoG = c.createGain();
    lfoG.gain.value = freq * 0.005;
    lfo.connect(lfoG);
    lfoG.connect(o.frequency);

    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.075);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    o.connect(env);
    this._orchRoute(env, pan, 1.15);
    o.start(t); lfo.start(t);
    o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  }

  _orchTimpani(freq = 98.0, offset = 0, dur = 0.95, peak = 0.25) {
    if (!this.sfxEnabled) return;
    const c = this._ensureOrchestra();
    if (!c) return;
    const t = c.currentTime + offset;
    [[1.0, 1.0, dur], [1.5, 0.25, dur * 0.45], [1.98, 0.1, dur * 0.3]].forEach(([mult, wt, md]) => {
      const osc = c.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq * mult * 1.04, t);
      osc.frequency.exponentialRampToValueAtTime(freq * mult, t + 0.08);
      const env = c.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(peak * wt, t + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, t + md);
      osc.connect(env);
      this._orchRoute(env, -0.12, 0.8);
      osc.start(t);
      osc.stop(t + md + 0.05);
    });
  }

  _orchHarp(freq, offset = 0, dur = 1.45, peak = 0.088, pan = 0.25) {
    if (!this.sfxEnabled) return;
    const c = this._ensureOrchestra();
    if (!c) return;
    const t = c.currentTime + offset;
    const o1 = c.createOscillator();
    const o2 = c.createOscillator();
    o1.type = "triangle";
    o2.type = "sine";
    o1.frequency.setValueAtTime(freq, t);
    o2.frequency.setValueAtTime(freq * 2, t);
    const o2g = c.createGain();
    o2g.gain.setValueAtTime(0.22, t);
    o2g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(2100, t);
    lp.frequency.exponentialRampToValueAtTime(560, t + dur);

    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    o1.connect(lp);
    o2.connect(o2g);
    o2g.connect(lp);
    lp.connect(env);
    this._orchRoute(env, pan, 1.1);
    o1.start(t); o2.start(t);
    o1.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }

  _playWarmNote(freq, startOffset = 0, duration = 0.85, peakGain = 0.13) {
    this._orchHarp(freq, startOffset, duration, peakGain * 0.78, 0);
  }

  playHover() { this._orchHarp(587.33, 0, 0.28, 0.028, 0.1); }
  playTap() { this._orchHarp(440, 0, 0.24, 0.042, 0); }
  playSoftTick() { this._orchHarp(523.25, 0, 0.14, 0.026, -0.05); }

  // Rising pitch concert-hall harp + warm string chords for LessonBuilderModal Steps 1..5
  playStepConfirm(stepIndex = 1) {
    const semitones = [0, 2, 4, 7, 9, 12][Math.min(Math.max(0, stepIndex - 1), 5)];
    const shift = Math.pow(1.059463, semitones);
    this._orchString(196.0 * shift, 0, 1.1, 0.06, { pan: 0.22, cutoff: 1200, attack: 0.09 });
    [261.63, 329.63, 392.0, 523.25].forEach((f, idx) => {
      this._orchHarp(f * shift, idx * 0.06, 1.2, 0.088 - idx * 0.008, -0.22 + idx * 0.15);
    });
  }

  // Joyful concert-hall harp + smiling string sparkle on correct answer
  playCorrect(streak = 1) {
    const shift = Math.pow(1.059463, Math.min(Math.max(0, streak - 1), 4));
    this._orchString(261.63 * shift, 0.02, 0.95, 0.058, { pan: -0.2, cutoff: 1450, attack: 0.07 });
    [392.0, 493.88, 587.33, 739.99].forEach((f, idx) => {
      this._orchHarp(f * shift, idx * 0.058, 1.05, 0.082 - idx * 0.008, -0.2 + idx * 0.14);
    });
  }

  // Velvet warm low-cello double-note on validation error or wrong answer
  playGentleMiss() {
    this._orchString(196.00, 0, 0.36, 0.078, { pan: 0.2, cutoff: 680, attack: 0.04 });
    this._orchString(164.81, 0.13, 0.52, 0.072, { pan: 0.25, cutoff: 620, attack: 0.04 });
  }

  // Playful water-splash sound for the Dunk Bucket Cipher finale
  playSplash() {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.75;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const env = Math.pow(1 - i / data.length, 1.4);
      data[i] = (Math.random() * 2 - 1) * env * 0.45;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.setValueAtTime(1400, now);
    band.frequency.exponentialRampToValueAtTime(380, now + dur);
    band.Q.value = 1.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(band);
    band.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    // Comedic descending drip plops
    this._playWarmNote(392.0, 0.04, 0.22, 0.09);
    this._playWarmNote(311.13, 0.16, 0.25, 0.08);
    this._playWarmNote(233.08, 0.30, 0.36, 0.075);
  }

  // Warm, sunny Abbey Road orchestral welcome chord (strings + horn + harp + gentle timpani cushion)
  playWelcomeChord() {
    this._orchTimpani(130.81, 0.0, 1.1, 0.18);
    this._orchString(261.63, 0.02, 1.85, 0.082, { pan: 0.3, cutoff: 1400, attack: 0.14 });
    this._orchString(329.63, 0.05, 1.85, 0.075, { pan: -0.25, cutoff: 1600, attack: 0.16 });
    this._orchHorn(196.00, 0.04, 1.65, 0.072, 0.05);
    this._orchFluteGlow(523.25, 0.14, 1.5, 0.055, -0.18);
    [261.63, 329.63, 392.0, 493.88, 587.33].forEach((f, idx) => {
      this._orchHarp(f, 0.02 + idx * 0.068, 1.65, 0.076, -0.26 + idx * 0.13);
    });
  }

  // True 5-item shuffle bag of joyful Concert-Hall Orchestral endings (hears all 5 before any repeats!)
  playActivityComplete(forcedIdx = null) {
    let opt = forcedIdx;
    if (!opt || opt < 1 || opt > 5) {
      if (!this._finaleBag.length) {
        const bag = [1, 2, 3, 4, 5];
        for (let i = bag.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [bag[i], bag[j]] = [bag[j], bag[i]];
        }
        if (bag[bag.length - 1] === this._lastFinaleIdx) {
          [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
        }
        this._finaleBag = bag;
      }
      opt = this._finaleBag.pop();
    }
    this._lastFinaleIdx = opt;

    if (opt === 1) {
      // 1. Morning Lift (Joyful G -> C Major fanfare + sunny harp gliss)
      this._orchHorn(196.00, 0.0, 0.26, 0.085, -0.05);
      this._orchHarp(392.00, 0.0, 0.65, 0.08, -0.2);
      this._orchTimpani(130.81, 0.16, 1.05, 0.25);
      this._orchString(261.63, 0.16, 1.65, 0.095, { pan: 0.3, cutoff: 1450, attack: 0.10 });
      this._orchString(329.63, 0.17, 1.65, 0.088, { pan: -0.25, cutoff: 1650, attack: 0.10 });
      this._orchHorn(392.00, 0.16, 1.45, 0.085, 0.05);
      this._orchFluteGlow(523.25, 0.20, 1.4, 0.068, -0.15);
      [261.63, 329.63, 392.00, 440.00, 523.25, 659.25].forEach((f, i) => {
        this._orchHarp(f, 0.16 + i * 0.048, 1.45, 0.082, -0.28 + i * 0.11);
      });
    } else if (opt === 2) {
      // 2. Sunlit Harp Celebration (Dancing G Major glissando -> warm smiling strings)
      [293.66, 369.99, 392.00, 440.00, 493.88, 587.33, 783.99].forEach((f, i) => {
        this._orchHarp(f, i * 0.045, 1.55, 0.085, -0.35 + i * 0.11);
      });
      this._orchTimpani(98.00, 0.24, 1.0, 0.22);
      this._orchString(196.00, 0.22, 1.65, 0.09, { pan: 0.32, cutoff: 1350, attack: 0.11 });
      this._orchString(246.94, 0.23, 1.65, 0.082, { pan: 0.08, cutoff: 1500, attack: 0.11 });
      this._orchString(293.66, 0.24, 1.65, 0.082, { pan: -0.22, cutoff: 1650, attack: 0.12 });
      this._orchFluteGlow(587.33, 0.28, 1.35, 0.062, -0.2);
      this._orchFluteGlow(783.99, 0.34, 1.3, 0.05, 0.2);
    } else if (opt === 3) {
      // 3. Triumph Hop (3-note rising pickup A->B->C# -> radiant Dmaj9 bloom)
      this._orchHarp(440.00, 0.0, 0.45, 0.085, -0.2);
      this._orchHarp(493.88, 0.08, 0.45, 0.085, 0.0);
      this._orchHarp(554.37, 0.16, 0.5, 0.09, 0.2);
      this._orchString(220.00, 0.0, 0.24, 0.065, { pan: -0.15, cutoff: 1400, attack: 0.04 });
      this._orchString(246.94, 0.08, 0.24, 0.068, { pan: 0.0, cutoff: 1450, attack: 0.04 });
      this._orchString(277.18, 0.16, 0.26, 0.072, { pan: 0.15, cutoff: 1550, attack: 0.04 });
      this._orchTimpani(146.83, 0.25, 1.05, 0.26);
      this._orchString(293.66, 0.25, 1.7, 0.095, { pan: 0.3, cutoff: 1500, attack: 0.09 });
      this._orchHorn(220.00, 0.25, 1.5, 0.085, 0.0);
      this._orchString(369.99, 0.26, 1.7, 0.088, { pan: -0.28, cutoff: 1700, attack: 0.10 });
      this._orchFluteGlow(587.33, 0.27, 1.45, 0.068, -0.18);
      this._orchHarp(659.25, 0.31, 1.5, 0.075, 0.25);
    } else if (opt === 4) {
      // 4. Meadow Smile (Bouncy F Major strings + sunlit flute & harp glow)
      this._orchString(261.63, 0.0, 0.3, 0.072, { pan: -0.2, cutoff: 1450, attack: 0.05 });
      this._orchString(329.63, 0.09, 0.3, 0.076, { pan: 0.0, cutoff: 1550, attack: 0.05 });
      this._orchTimpani(87.31, 0.19, 0.95, 0.20);
      this._orchString(174.61, 0.19, 1.65, 0.092, { pan: 0.32, cutoff: 1300, attack: 0.10 });
      this._orchString(261.63, 0.20, 1.65, 0.082, { pan: 0.1, cutoff: 1500, attack: 0.10 });
      this._orchString(349.23, 0.20, 1.65, 0.088, { pan: -0.25, cutoff: 1700, attack: 0.10 });
      this._orchString(440.00, 0.22, 1.6, 0.075, { pan: -0.4, cutoff: 1850, attack: 0.12 });
      this._orchFluteGlow(523.25, 0.24, 1.35, 0.065, 0.15);
      this._orchHarp(698.46, 0.28, 1.4, 0.072, -0.25);
    } else {
      // 5. Joyful Curtain Call (4-stage rising Bb Major climb -> full-orchestra boom)
      [233.08, 293.66, 349.23, 466.16].forEach((f, i) => {
        this._orchHarp(f, i * 0.068, 0.9, 0.085, -0.3 + i * 0.2);
        this._orchHorn(f * 0.5, i * 0.068, 0.28, 0.065, 0);
      });
      this._orchTimpani(116.54, 0.28, 1.2, 0.28);
      this._orchString(233.08, 0.28, 1.75, 0.10, { pan: 0.34, cutoff: 1450, attack: 0.09 });
      this._orchHorn(293.66, 0.29, 1.6, 0.088, 0.05);
      this._orchHorn(349.23, 0.30, 1.6, 0.084, -0.08);
      this._orchString(466.16, 0.30, 1.75, 0.085, { pan: -0.32, cutoff: 1750, attack: 0.10 });
      this._orchFluteGlow(587.33, 0.33, 1.5, 0.068, -0.15);
      [349.23, 466.16, 587.33, 698.46].forEach((f, i) => {
        this._orchHarp(f, 0.30 + i * 0.045, 1.45, 0.072, 0.3 - i * 0.18);
      });
    }
    return opt;
  }

  // Orchestral finale on lesson compile or game completion
  playCelebration() {
    this.playActivityComplete();
  }

  // Soft Concert-Hall orchestral rainbow boom for Lesson Generation Finale (A4 #17)
  playRainbowBoom() {
    this._orchTimpani(130.81, 0.0, 1.35, 0.24);
    this._orchString(261.63, 0.04, 2.0, 0.095, { pan: 0.35, cutoff: 1450, attack: 0.14 });
    this._orchString(329.63, 0.06, 2.0, 0.088, { pan: -0.32, cutoff: 1650, attack: 0.14 });
    this._orchHorn(392.00, 0.08, 1.75, 0.084, 0.04);
    this._orchFluteGlow(523.25, 0.14, 1.65, 0.072, -0.18);
    this._orchFluteGlow(659.25, 0.22, 1.55, 0.058, 0.22);
    [261.63, 329.63, 392.00, 493.88, 587.33, 783.99].forEach((f, idx) => {
      this._orchHarp(f, 0.06 + idx * 0.052, 1.7, 0.082, -0.32 + idx * 0.13);
    });
  }

  // 4 distinct Concert-Hall Orchestral signature motifs on AI Learning Sequence stage entry (A3)
  playStageMotif(stageId) {
    if (!this.sfxEnabled) return;
    if (stageId === "evocation") {
      // Stage 1 (Blue): Warm Welcome Lift (C5 -> E5 -> G5 soft harp + strings)
      this._orchString(261.63, 0.0, 1.15, 0.06, { pan: 0.2, cutoff: 1350, attack: 0.10 });
      [392.0, 523.25, 659.25].forEach((f, i) => this._orchHarp(f, i * 0.07, 1.0, 0.065, -0.2 + i * 0.2));
    } else if (stageId === "intake") {
      // Stage 2 (Turquoise): Discovery Harmonics (D5 -> F#5 -> A5 flute + harp)
      this._orchString(293.66, 0.0, 1.1, 0.058, { pan: -0.2, cutoff: 1500, attack: 0.09 });
      this._orchFluteGlow(587.33, 0.08, 1.05, 0.055, 0.15);
      [440.0, 587.33, 739.99].forEach((f, i) => this._orchHarp(f, i * 0.065, 1.0, 0.062, -0.15 + i * 0.15));
    } else if (stageId === "consolidation") {
      // Stage 3 (Orange): Practice Rhythm Pulse (G4 -> B4 -> D5 horn + gentle timpani + harp)
      this._orchTimpani(98.0, 0.0, 0.65, 0.14);
      this._orchHorn(196.0, 0.02, 0.95, 0.06, 0.0);
      [392.0, 493.88, 587.33].forEach((f, i) => this._orchHarp(f, 0.04 + i * 0.06, 0.95, 0.068, -0.2 + i * 0.2));
    } else if (stageId === "expansion") {
      // Stage 4 (Yellow): Expansion Fanfare Glow (F4 -> A4 -> C5 -> G5 bright strings + flute)
      this._orchString(349.23, 0.0, 1.25, 0.068, { pan: 0.25, cutoff: 1650, attack: 0.09 });
      this._orchFluteGlow(698.46, 0.1, 1.15, 0.06, -0.15);
      [349.23, 440.0, 523.25, 783.99].forEach((f, i) => this._orchHarp(f, i * 0.06, 1.1, 0.068, -0.24 + i * 0.16));
    }
  }

  startAmbientPad() {
    if (this.ambientRunning || !this.ambientEnabled) return;
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.ambientGain) {
      this.ambientGain = ctx.createGain();
      this.ambientGain.gain.setValueAtTime(0.85, ctx.currentTime);
      this.ambientGain.connect(this.masterGain);
    }
    this.ambientRunning = true;
    this.ambientStep = 0;

    const motif = [
      261.63, 329.63, 392.0, 493.88, 523.25, null, 392.0, null,
      220.0, 329.63, 392.0, 493.88, 440.0, null, 329.63, null,
      174.61, 261.63, 329.63, 392.0, 440.0, null, 329.63, null,
      196.0, 293.66, 329.63, 392.0, 493.88, null, 392.0, null
    ];

    const scheduleNext = () => {
      if (!this.ambientRunning || !this.ambientEnabled || !this.ctx) return;
      const freq = motif[this.ambientStep % motif.length];
      const stepInBar = this.ambientStep % 8;
      this.ambientStep += 1;
      if (freq) {
        this._playMusicBoxNote(freq, stepInBar === 0 ? 0.03 : 0.022, stepInBar === 0 ? 1.85 : 1.35);
      }
      const delayMs = freq === null ? 720 : stepInBar === 4 ? 980 : 620;
      this.ambientTimer = setTimeout(scheduleNext, delayMs);
    };
    scheduleNext();
  }

  _playMusicBoxNote(freq, peakGain = 0.024, duration = 1.4) {
    if (!this.ctx || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const shimmer = this.ctx.createOscillator();
    osc.type = "sine";
    shimmer.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    shimmer.frequency.setValueAtTime(freq * 2, now);

    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.18, now);
    sg.gain.exponentialRampToValueAtTime(0.0005, now + 0.35);

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1450, now);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(filter);
    shimmer.connect(sg);
    sg.connect(filter);
    filter.connect(env);
    env.connect(this.ambientGain);

    osc.start(now);
    shimmer.start(now);
    osc.stop(now + duration + 0.05);
    shimmer.stop(now + duration + 0.05);
  }

  _duckAmbient(duck) {
    if (!this.ctx || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(duck ? 0.28 : 0.85, now, 0.14);
  }

  stopAmbientPad() {
    this.ambientRunning = false;
    if (this.ambientTimer) {
      clearTimeout(this.ambientTimer);
      this.ambientTimer = null;
    }
  }

  _initSpeech() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const load = () => {
      const allVoices = window.speechSynthesis.getVoices();
      if (!allVoices.length) return;
      const english = allVoices.filter((v) => /^en/i.test(v.lang));
      const pool = english.length ? english : allVoices;
      this.voices = [...pool].sort((a, b) => this._scoreVoice(b) - this._scoreVoice(a));
      const maleHints = /\b(male|george|ryan|daniel|oliver|thomas|arthur|alfie|harry|james|david|mark|guy|christopher|eric|roger|steffan|andrew|brian|william)\b/i;
      const gbFemales = this.voices.filter((v) => {
        const lang = (v.lang || "").toLowerCase();
        const name = (v.name || "").toLowerCase();
        return (lang === "en-gb" || lang === "en_gb" || name.includes("uk english") || name.includes("united kingdom")) && !maleHints.test(name);
      });
      const usFemales = this.voices.filter((v) => {
        const lang = (v.lang || "").toLowerCase();
        const name = (v.name || "").toLowerCase();
        return (lang === "en-us" || lang === "en_us" || name.includes("us english") || name.includes("united states")) && !maleHints.test(name);
      });
      const naturalGb = gbFemales.filter((v) => /natural|neural|online|google uk english female|libby|sonia|maisie|serena|martha|kate|abbie|bella|hollie|olivia/i.test(v.name || ""));
      const naturalUs = usFemales.filter((v) => /natural|neural|online|google us english|aria|jenny|ava|emma|michelle|samantha|allison|nancy|sara/i.test(v.name || ""));
      this.britishFemaleVoices = naturalGb.length >= 1 ? naturalGb : (gbFemales.length ? gbFemales : this.voices.slice(0, 3));
      this.usFemaleVoices = naturalUs.length >= 1 ? naturalUs : (usFemales.length ? usFemales : this.voices.slice(0, 3));
      const activePool = this._getActiveAutoPool();
      if (!this.selectedVoice || !this.voices.some((v) => v.voiceURI === this.selectedVoice.voiceURI)) {
        this.selectedVoice = activePool[0] || this.voices[0] || null;
      }
      const autoToken = this.accentMode === "en-US" ? "__auto_en_us__" : this.accentMode === "en-GB" ? "__auto_en_gb__" : "__auto_natural__";
      this.onVoicesReadyCallbacks.forEach((cb) => cb(this.voices, this.autoRotateFemale ? autoToken : this.selectedVoice));
    };
    this._refreshVoicePools = load;
    load();
    window.speechSynthesis.onvoiceschanged = load;
  }

  _getActiveAutoPool() {
    const eff = this.getEffectiveAccent();
    if (eff === "en-US" && this.usFemaleVoices.length) return this.usFemaleVoices;
    if (this.britishFemaleVoices.length) return this.britishFemaleVoices;
    return this.voices.slice(0, 3);
  }

  _scoreVoice(voice) {
    const name = (voice.name || "").toLowerCase();
    const lang = (voice.lang || "").toLowerCase();
    const pref = this.getEffectiveAccent().toLowerCase();
    let score = 0;
    if (lang.replace("_", "-") === pref) score += 100;
    else if (lang === "en-gb" || lang === "en_gb" || lang === "en-us" || lang === "en_us") score += 75;
    else if (lang.startsWith("en-au") || lang.startsWith("en-ie") || lang.startsWith("en-ca")) score += 45;
    else if (lang.startsWith("en")) score += 30;
    if (name.includes("natural") || name.includes("neural") || name.includes("online")) score += 140;
    if (name.includes("google uk english female") || name.includes("google us english")) score += 135;
    if (name.includes("libby") || name.includes("sonia") || name.includes("maisie") || name.includes("aria") || name.includes("jenny") || name.includes("ava")) score += 110;
    if (name.includes("serena") || name.includes("martha") || name.includes("kate") || name.includes("samantha")) score += 80;
    if (name.includes("hazel") || name.includes("susan") || name.includes("zira")) score -= 25;
    if (name.includes("female")) score += 20;
    if (name.includes("espeak")) score -= 80;
    return score;
  }

  onVoicesReady(cb) {
    this.onVoicesReadyCallbacks.push(cb);
    const autoToken = this.accentMode === "en-US" ? "__auto_en_us__" : this.accentMode === "en-GB" ? "__auto_en_gb__" : "__auto_natural__";
    if (this.voices.length) cb(this.voices, this.autoRotateFemale ? autoToken : this.selectedVoice);
  }

  setVoiceByURI(uri) {
    if (uri === "__auto_natural__" || uri === "__auto_gb_female__") {
      this.setAccentMode("auto");
      return;
    }
    if (uri === "__auto_en_us__") {
      this.setAccentMode("en-US");
      return;
    }
    if (uri === "__auto_en_gb__") {
      this.setAccentMode("en-GB");
      return;
    }
    const found = this.voices.find((v) => v.voiceURI === uri);
    if (found) {
      this.autoRotateFemale = false;
      this.selectedVoice = found;
    }
  }

  lockSpeechVoice() {
    if (this._lockedVoice) return this._lockedVoice;
    const pool = this._getActiveAutoPool();
    const preferred =
      pool.find((v) => /google uk english female|libby|sonia/i.test(v.name || "")) ||
      pool[0] ||
      this.selectedVoice ||
      null;
    this._lockedVoice = preferred;
    return preferred;
  }

  unlockSpeechVoice() {
    this._lockedVoice = null;
  }

  _pickSpeechVoice() {
    if (this._lockedVoice) return this._lockedVoice;
    const pool = this._getActiveAutoPool();
    if (this.autoRotateFemale && pool.length) {
      const candidates = pool.length > 1
        ? pool.filter((v) => v.voiceURI !== this.lastRotatedUri)
        : pool;
      const pick = candidates[Math.floor(Math.random() * candidates.length)] || pool[0];
      this.lastRotatedUri = pick?.voiceURI || null;
      return pick;
    }
    return this.selectedVoice;
  }

  _normalizeUrl(url) {
    if (!url || typeof url !== "string") return null;
    return url.trim().replace(/phoneme_audio%2F/gi, "phoneme_audio/");
  }

  async _fetchArrayBuffer(rawUrl) {
    const url = this._normalizeUrl(rawUrl);
    if (!url) return null;
    if (this._rawCache.has(url)) return this._rawCache.get(url);
    if (this._inflightFetch.has(url)) return this._inflightFetch.get(url);

    const fetchUrl = url.includes("storage.googleapis.com") && !url.includes("?") ? `${url}?cb=1` : url;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = ctrl ? setTimeout(() => ctrl.abort(), 1400) : null;
    const p = fetch(fetchUrl, { mode: "cors", credentials: "omit", ...(ctrl ? { signal: ctrl.signal } : {}) })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((ab) => {
        if (this._rawCache.size > 260) {
          const oldest = this._rawCache.keys().next().value;
          this._rawCache.delete(oldest);
          this._bufferCache.delete(oldest);
        }
        this._rawCache.set(url, ab);
        return ab;
      })
      .catch(() => null)
      .finally(() => {
        if (timeoutId) clearTimeout(timeoutId);
        this._inflightFetch.delete(url);
      });

    this._inflightFetch.set(url, p);
    return p;
  }

  async _getDecodedBuffer(rawUrl) {
    const url = this._normalizeUrl(rawUrl);
    if (!url) return null;
    if (this._bufferCache.has(url)) return this._bufferCache.get(url);
    const ctx = this.ensureContext();
    if (!ctx) return null;
    const ab = await this._fetchArrayBuffer(url);
    if (!ab) return null;
    try {
      // slice(0) preserves the cached ArrayBuffer because decodeAudioData detaches its input buffer
      const decoded = await ctx.decodeAudioData(ab.slice(0));
      this._bufferCache.set(url, decoded);
      return decoded;
    } catch (_) {
      return null;
    }
  }

  async _getBlobUrl(rawUrl) {
    const url = this._normalizeUrl(rawUrl);
    if (!url) return null;
    if (this._blobUrlCache.has(url)) return this._blobUrlCache.get(url);
    const ab = await this._fetchArrayBuffer(url);
    if (!ab) return null;
    try {
      const blobUrl = URL.createObjectURL(new Blob([ab], { type: "audio/mpeg" }));
      this._blobUrlCache.set(url, blobUrl);
      return blobUrl;
    } catch (_) {
      return null;
    }
  }

  /**
   * Silently preloads a list of short MP3 URLs into RAM (and decodes into Web Audio buffers
   * if AudioContext is already unlocked) with gentle concurrency so first-tap latency is <5ms.
   */
  preloadUrls(urls = [], { decodeNow = false, concurrency = 6 } = {}) {
    const unique = [...new Set((urls || []).map((u) => this._normalizeUrl(u)).filter(Boolean))];
    if (!unique.length) return;
    if (decodeNow) this.ensureContext();
    let idx = 0;
    const worker = async () => {
      while (idx < unique.length) {
        const u = unique[idx++];
        if (decodeNow && this.ctx) {
          await this._getDecodedBuffer(u);
        } else if (!this._rawCache.has(u)) {
          await this._fetchArrayBuffer(u);
        }
      }
    };
    const count = Math.min(concurrency, unique.length);
    for (let i = 0; i < count; i++) worker();
  }

  /**
   * Preloads all vocabulary word, syllable, and phoneme MP3s for an entire lesson silently (~300 KB).
   */
  preloadLessonAudio(payload) {
    if (!payload || !Array.isArray(payload.vocabulary)) return;
    const urls = [];
    for (const v of payload.vocabulary) {
      if (v.audioUrl) urls.push(v.audioUrl);
      if (Array.isArray(v.syllableTree)) {
        for (const s of v.syllableTree) {
          if (s.audioUrl) urls.push(s.audioUrl);
          if (Array.isArray(s.phonemes)) {
            for (const ph of s.phonemes) {
              if (ph.audioUrl) urls.push(ph.audioUrl);
            }
          }
        }
      }
    }
    this.preloadUrls(urls, { decodeNow: false, concurrency: 6 });
  }

  /**
   * Decodes all syllables & phonemes of an opened word into Web Audio AudioBuffers immediately.
   */
  preloadWordTree(vocabItem) {
    if (!vocabItem) return;
    const urls = [];
    if (vocabItem.audioUrl) urls.push(vocabItem.audioUrl);
    if (Array.isArray(vocabItem.syllableTree)) {
      for (const s of vocabItem.syllableTree) {
        if (s.audioUrl) urls.push(s.audioUrl);
        if (Array.isArray(s.phonemes)) {
          for (const ph of s.phonemes) {
            if (ph.audioUrl) urls.push(ph.audioUrl);
          }
        }
      }
    }
    this.preloadUrls(urls, { decodeNow: true, concurrency: 6 });
  }

  /**
   * Prefers RAM-cached Web Audio playback for normal speed (<5ms latency, zero hardware-clip "thud")
   * and instant in-memory blob <audio> for pitch-preserved slow playback (0.58x).
   * Falls back seamlessly to direct <audio> and British Web Speech.
   */
  playAudioOrSpeak(audioUrl, fallbackText, { slow = false, rate = null, onEnd = null } = {}) {
    this.stopSpeech();
    const seq = ++this._playSeq;
    const normUrl = this._normalizeUrl(audioUrl);

    if (normUrl) {
      const targetRate = rate !== null ? rate : (slow ? 0.58 : 1.0);
      const useWebAudio = Math.abs(targetRate - 1.0) < 0.01;

      if (useWebAudio) {
        this._playViaWebAudio(normUrl, fallbackText, { slow, rate, onEnd, seq });
        return;
      }

      // Pitch-preserved slow/custom-rate playback using cached local blob URL when available
      this._playViaHtmlAudio(normUrl, fallbackText, { slow, rate: targetRate, onEnd, seq });
      return;
    }

    this.speak(fallbackText, { slow, rate, onEnd });
  }

  async _playViaWebAudio(normUrl, fallbackText, { slow, rate, onEnd, seq }) {
    try {
      const ctx = this.ensureContext();
      if (!ctx) {
        this._playViaHtmlAudio(normUrl, fallbackText, { slow, rate: 1.0, onEnd, seq });
        return;
      }
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }
      if (seq !== this._playSeq) return;

      const buffer = await this._getDecodedBuffer(normUrl);
      if (seq !== this._playSeq) return;
      if (!buffer) {
        this._playViaHtmlAudio(normUrl, fallbackText, { slow, rate: 1.0, onEnd, seq });
        return;
      }

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const gain = ctx.createGain();
      // Smart DAC wake-up: if hardware output has been idle > 3s, play a silent 180ms wake-up lead-in
      // so Bluetooth/laptop DACs never clip or blip the start of short phoneme clips.
      // When already warm (< 3s since last sound), start in 12ms for instantaneous tap response!
      const nowWall = Date.now();
      const dacCold = nowWall - (this._lastAudioPlayAt || 0) > 3000;
      const leadInSec = dacCold ? 0.18 : 0.012;
      if (dacCold) {
        try {
          const wake = ctx.createOscillator();
          const wakeGain = ctx.createGain();
          wakeGain.gain.setValueAtTime(0.00005, ctx.currentTime);
          wake.connect(wakeGain);
          wakeGain.connect(ctx.destination);
          wake.start(ctx.currentTime);
          wake.stop(ctx.currentTime + leadInSec);
        } catch (_) {}
      }
      this._lastAudioPlayAt = nowWall + Math.ceil((buffer.duration + leadInSec) * 1000);

      const startAt = ctx.currentTime + leadInSec;
      const dur = Math.max(0.02, buffer.duration || 0.25);
      // 6ms de-click fade-in & 6ms fade-out eliminates onset/offset clicks on short phonemes
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.linearRampToValueAtTime(1.0, startAt + Math.min(0.006, dur * 0.2));
      if (dur > 0.03) {
        gain.gain.setValueAtTime(1.0, startAt + dur - 0.006);
        gain.gain.linearRampToValueAtTime(0.0001, startAt + dur);
      }
      src.connect(gain);
      const analyser = this.getSpeechAnalyser();
      gain.connect(analyser || ctx.destination);

      this.activeBufferSource = src;
      this._duckAmbient(true);
      src.onended = () => {
        this._lastAudioPlayAt = Date.now();
        if (this.activeBufferSource === src) {
          this.activeBufferSource = null;
          this._duckAmbient(false);
        }
        if (seq === this._playSeq && onEnd) onEnd();
      };
      src.start(startAt);
    } catch (_) {
      if (seq === this._playSeq) {
        this._playViaHtmlAudio(normUrl, fallbackText, { slow, rate: 1.0, onEnd, seq });
      }
    }
  }

  async _playViaHtmlAudio(normUrl, fallbackText, { slow, rate, onEnd, seq }) {
    try {
      const localUrl = await this._getBlobUrl(normUrl);
      if (seq !== this._playSeq) return;

      const el = new Audio(localUrl || normUrl);
      el.preservesPitch = true;
      el.playbackRate = rate !== null ? rate : (slow ? 0.58 : 1.0);
      this.activeAudioEl = el;

      // Tap same-origin blob audio into the live speech AnalyserNode so Listening wave flickers to real voice!
      let mediaSrc = null;
      if (localUrl && localUrl.startsWith("blob:")) {
        try {
          const ctx = this.ensureContext();
          const analyser = this.getSpeechAnalyser();
          if (ctx && analyser) {
            if (ctx.state === "suspended") ctx.resume().catch(() => {});
            mediaSrc = ctx.createMediaElementSource(el);
            mediaSrc.connect(analyser);
            this.activeMediaSource = mediaSrc;
          }
        } catch (_) {
          mediaSrc = null;
        }
      }

      this._duckAmbient(true);
      const disconnectMedia = () => {
        if (mediaSrc) {
          try { mediaSrc.disconnect(); } catch (_) {}
          if (this.activeMediaSource === mediaSrc) this.activeMediaSource = null;
          mediaSrc = null;
        }
      };
      const done = () => {
        disconnectMedia();
        if (this.activeAudioEl === el) {
          this.activeAudioEl = null;
          this._duckAmbient(false);
        }
        if (seq === this._playSeq && onEnd) onEnd();
      };
      el.onended = done;
      el.onerror = () => {
        disconnectMedia();
        if (this.activeAudioEl === el) this.activeAudioEl = null;
        this._duckAmbient(false);
        if (seq === this._playSeq) this.speak(fallbackText, { slow, rate, onEnd });
      };
      el.play().catch(() => {
        disconnectMedia();
        if (this.activeAudioEl === el) this.activeAudioEl = null;
        this._duckAmbient(false);
        if (seq === this._playSeq) this.speak(fallbackText, { slow, rate, onEnd });
      });
    } catch (_) {
      if (seq === this._playSeq) {
        this.speak(fallbackText, { slow, rate, onEnd });
      }
    }
  }

  sanitizeForSpeech(raw) {
    let s = String(raw || "");
    if (!s) return "";
    s = s.replace(/\s*[\u2190-\u21FF\u2794-\u27BF\u2B00-\u2BFF]+\s*/g, ", ");
    s = s.replace(
      /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2500}-\u{25FF}\u{2B00}-\u{2BFF}\u{FE0E}\u{FE0F}\u{200D}\u{20E3}]/gu,
      " "
    );
    try {
      s = s.replace(/\p{Extended_Pictographic}/gu, " ");
    } catch (_) {}
    s = s.replace(/[•·▪▫◆◇●○✦✧★☆✓✔✕✖]/g, " ");
    return s
      .replace(/\s+([,.;:!?])/g, "$1")
      .replace(/,\s*,+/g, ", ")
      .replace(/^[\s,;]+/, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  speak(text, { slow = false, rate = null, onEnd = null, stopExternal = true } = {}) {
    const spokenText = this.sanitizeForSpeech(text);
    if (!("speechSynthesis" in window) || !spokenText) {
      if (onEnd) onEnd();
      return;
    }
    if (stopExternal && typeof window !== "undefined") {
      try { window.dispatchEvent(new CustomEvent("aiLearning:stopGuideVoice")); } catch (_) {}
    }
    try {
      const wasActive = window.speechSynthesis.speaking || window.speechSynthesis.pending;
      if (wasActive) {
        window.speechSynthesis.cancel();
      }
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      const utter = new SpeechSynthesisUtterance(spokenText);
      const chosenVoice = this._pickSpeechVoice();
      if (chosenVoice) {
        utter.voice = chosenVoice;
        utter.lang = chosenVoice.lang;
      } else {
        utter.lang = this.getEffectiveAccent();
      }
      utter.rate = rate !== null ? rate : (slow ? Math.max(0.55, this.speechRate - 0.36) : this.speechRate);
      utter.pitch = 1.01;
      utter.volume = 0.95;
      this._activeUtterance = utter;
      this._duckAmbient(true);
      const finish = (cancelled = false) => {
        const wasCurrent = this._activeUtterance === utter;
        if (wasCurrent) this._activeUtterance = null;
        this._duckAmbient(false);
        if (!cancelled && wasCurrent && onEnd) onEnd();
      };
      utter.onend = () => finish(false);
      utter.onerror = (ev) => {
        const errCode = String(ev?.error || "").toLowerCase();
        const wasCancelled = errCode === "interrupted" || errCode === "canceled" || this._activeUtterance !== utter;
        finish(wasCancelled);
      };
      const fire = () => {
        try {
          if (window.speechSynthesis.paused) window.speechSynthesis.resume();
          window.speechSynthesis.speak(utter);
        } catch (_) {
          finish();
        }
      };
      // Chrome bug workaround: calling speak() in the exact same tick as cancel() can silently drop the utterance
      if (wasActive) setTimeout(fire, 45);
      else fire();
    } catch (_) {
      this._duckAmbient(false);
      if (onEnd) onEnd();
    }
  }

  isSpeechActive() {
    if (this.activeBufferSource || this.activeAudioEl || this._activeUtterance) return true;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) return true;
      } catch (_) {}
    }
    return false;
  }

  waitUntilSpeechIdle(maxWaitMs = 4500) {
    if (!this.isSpeechActive()) return Promise.resolve();
    const start = Date.now();
    return new Promise((resolve) => {
      const check = () => {
        if (!this.isSpeechActive() || Date.now() - start >= maxWaitMs) {
          setTimeout(resolve, 220);
          return;
        }
        setTimeout(check, 90);
      };
      setTimeout(check, 90);
    });
  }

  stopSpeech({ notifyExternal = true } = {}) {
    this._playSeq++;
    this._activeUtterance = null;
    this._duckAmbient(false);
    if (notifyExternal && typeof window !== "undefined") {
      try { window.dispatchEvent(new CustomEvent("aiLearning:stopGuideVoice")); } catch (_) {}
    }
    if (this.activeBufferSource) {
      try {
        this.activeBufferSource.onended = null;
        this.activeBufferSource.stop();
        this.activeBufferSource.disconnect();
      } catch (_) {}
      this.activeBufferSource = null;
    }
    if (this.activeMediaSource) {
      try { this.activeMediaSource.disconnect(); } catch (_) {}
      this.activeMediaSource = null;
    }
    if (this.activeAudioEl) {
      try {
        this.activeAudioEl.onended = null;
        this.activeAudioEl.onerror = null;
        this.activeAudioEl.pause();
        this.activeAudioEl.currentTime = 0;
      } catch (_) {}
      this.activeAudioEl = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch (_) {}
    }
  }
}

export const soundEngine = new StudioSoundEngine();
