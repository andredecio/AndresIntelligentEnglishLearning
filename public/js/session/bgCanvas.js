// public/js/session/bgCanvas.js
// GPU-friendly Twilight Ambient Backdrop Engine shared across Layer 3 tabs.
// - Transparent sky overlay so CEFR Marble + Stage Aura shine cleanly underneath
// - Adaptive frame rate: silky 24 FPS ambient drift (60 FPS bursts on correct answers), pauses when tab is hidden
// - DPR capped at 1 for soft ambient particles (~4x less GPU fill work on 8 GB laptops & Chromebooks)

export function createTwilightBackdrop(canvas) {
  const ctx = canvas.getContext("2d", { alpha: true });
  let w = window.innerWidth;
  let h = window.innerHeight;
  let t = 0;
  let warmth = 0.15;
  let targetWarmth = 0.15;

  const isCoarseMobile = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  const stars = Array.from({ length: isCoarseMobile ? 22 : 48 }, () => ({
    x: Math.random(),
    y: Math.random() * 0.65,
    r: 0.7 + Math.random() * 1.3,
    speed: 0.6 + Math.random() * 1.4,
    phase: Math.random() * Math.PI * 2
  }));
  const fireflies = Array.from({ length: isCoarseMobile ? 7 : 16 }, () => ({
    x: Math.random(),
    y: 0.25 + Math.random() * 0.6,
    size: 1.5 + Math.random() * 1.8,
    phase: Math.random() * Math.PI * 2,
    dx: (Math.random() - 0.5) * 0.011,
    dy: (Math.random() - 0.5) * 0.007
  }));
  const bursts = [];

  const resize = () => {
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
  };
  resize();
  window.addEventListener("resize", resize);

  let lastDraw = performance.now();
  let lastTick = lastDraw;

  const tick = (now) => {
    requestAnimationFrame(tick);
    if (document.hidden) {
      lastTick = now;
      return;
    }

    // 60 FPS during active celebration bursts; calm 24 FPS (~42ms) on PC, 18 FPS (~56ms) on mobile to save battery/GPU
    const minIntervalMs = bursts.length > 0 ? 16 : (isCoarseMobile ? 56 : 42);
    if (now - lastDraw < minIntervalMs) return;

    const dt = Math.min((now - lastTick) / 1000, 0.1);
    lastTick = now;
    lastDraw = now;
    t += dt;
    warmth += (targetWarmth - warmth) * Math.min(1, dt * 1.4);

    ctx.clearRect(0, 0, w, h);

    // Subtle translucent aurora ribbon
    ctx.beginPath();
    const baseY = h * 0.18;
    ctx.moveTo(0, baseY);
    for (let x = 0; x <= w; x += 96) {
      ctx.lineTo(
        x,
        baseY +
          Math.sin(x * 0.004 + t * 0.38) * 24 +
          Math.cos(x * 0.002 + t * 0.22) * 12
      );
    }
    ctx.lineTo(w, baseY + 130);
    ctx.lineTo(0, baseY + 130);
    ctx.closePath();
    const ag = ctx.createLinearGradient(0, baseY - 20, 0, baseY + 130);
    ag.addColorStop(0, "rgba(56, 189, 248, 0)");
    ag.addColorStop(0.5, `rgba(56, 189, 248, ${(0.065 + warmth * 0.04).toFixed(3)})`);
    ag.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = ag;
    ctx.fill();

    // Twinkling ambient stars
    for (const s of stars) {
      const a = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.fillStyle = `rgba(255, 246, 225, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drifting luminous fireflies
    for (const f of fireflies) {
      f.phase += dt * 1.4;
      f.x += f.dx * dt;
      f.y += (f.dy + Math.sin(f.phase) * 0.005) * dt;
      if (f.x < -0.04) f.x = 1.04;
      if (f.x > 1.04) f.x = -0.04;
      if (f.y < 0.2) f.y = 0.85;
      if (f.y > 0.88) f.y = 0.25;
      const glow = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(f.phase * 1.5));
      ctx.fillStyle = `rgba(125, 211, 252, ${(glow * 0.5).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(f.x * w, f.y * h, f.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // Celebratory bursts on correct answers
    for (let i = bursts.length - 1; i >= 0; i--) {
      const p = bursts[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.97;
      p.vy *= 0.97;
      p.vy -= 10 * dt;
      p.life -= dt;
      if (p.life <= 0) {
        bursts.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };
  requestAnimationFrame(tick);

  return {
    sparkle(color = "#7dd3fc") {
      targetWarmth = Math.min(1, targetWarmth + 0.14);
      const cx = w * 0.5;
      const cy = h * 0.36;
      for (let i = 0; i < 20; i++) {
        const ang = (Math.PI * 2 * i) / 20 + Math.random() * 0.25;
        const spd = 65 + Math.random() * 140;
        bursts.push({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 20,
          r: 1.8 + Math.random() * 2.8,
          life: 0.9 + Math.random() * 0.5,
          maxLife: 1.4,
          color: i % 3 === 0 ? "#ffffff" : color
        });
      }
    },
    coolDown() {
      targetWarmth = Math.max(0.1, targetWarmth - 0.18);
    }
  };
}
