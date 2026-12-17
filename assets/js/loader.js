/* =========================================================
   MORI STUDIO — loading screen
   The bird walks and jumps on the grass from Point A to
   Point B. Near Point B it takes off, flies a circle back
   to Point A, lands, and walks and jumps again. On loop.
   The screen goes away when the page is ready.
   ========================================================= */

(() => {
  "use strict";

  const reduceMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion) return;
  if (!document.body) return;

  const SPRITE_URL = "assets/bird/bird-sprite.webp";
  const FRAME = 160;            // each source frame is 160 x 160
  const COLS = 10;              // the sheet is 10 frames wide
  const FOOT_X = 87 / 160;      // feet centre inside a frame
  const FOOT_Y = 109.5 / 160;   // feet line inside a frame

  const range = (a, b) => {
    const out = [];
    for (let i = a; i <= b; i++) out.push(i);
    return out;
  };
  const pingpong = (a, b) => {
    const out = [];
    for (let i = a; i <= b; i++) out.push(i);
    for (let i = b - 1; i > a; i--) out.push(i);
    return out;
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // Same frames as the site bird: rest, flap, takeoff and land.
  const SEQ = {
    rest: { frames: pingpong(49, 58), fps: 6, loop: true },
    flap: { frames: pingpong(10, 19), fps: 16, loop: true },
    takeoff: { frames: range(0, 9), fps: 20, loop: false },
    land: { frames: range(36, 49), fps: 23, loop: false },
  };

  /* ---------- screen ---------- */

  const el = document.createElement("div");
  el.className = "loader";
  el.id = "loader";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.setAttribute("aria-label", "Loading");
  el.innerHTML =
    '<div class="loader__inner">' +
      '<div class="loader__top">' +
        '<span class="loader__brand"><img src="assets/brand/logo-mark.png" width="24" height="19" alt="">Mori Studio</span>' +
        '<span class="loader__status">Loading</span>' +
      '</div>' +
      '<div class="loader__scene">' +
        '<div class="loader__ground"><span class="loader__grass"></span></div>' +
        '<span class="loader__point loader__point--a">Point A</span>' +
        '<span class="loader__point loader__point--b">Point B</span>' +
        '<canvas class="loader__bird" width="160" height="160" aria-hidden="true"></canvas>' +
      '</div>' +
    '</div>';
  document.body.appendChild(el);
  document.documentElement.classList.add("loader-is-on");

  const scene = el.querySelector(".loader__scene");
  const canvas = el.querySelector(".loader__bird");
  const ctx = canvas.getContext("2d");

  const sprite = new Image();
  let spriteReady = false;
  sprite.onload = () => {
    spriteReady = true;
  };
  sprite.src = SPRITE_URL;

  /* ---------- motion ---------- */

  const WALK = 2.5;       // walk from Point A to the middle
  const HOP = 1.05;       // one jump
  const PAUSE_B = 0.3;    // short pause near Point B
  const TAKEOFF = 0.5;
  const FLY = 2.4;        // circle back to Point A
  const LAND = 0.6;
  const LOOP = WALK + HOP * 2 + PAUSE_B + TAKEOFF + FLY + LAND;

  // Where the bird is along the grass, from Point A (0) to Point B (1).
  const WALK_END = 0.5;
  const HOP_END = 0.68;
  const B_X = 0.84;

  const HOP_FLAP = 0.58;  // part of a jump spent in the air

  const frameAt = (seq, t) => {
    const s = SEQ[seq];
    const i = Math.max(0, Math.floor(t * s.fps));
    return s.frames[s.loop ? i % s.frames.length : Math.min(i, s.frames.length - 1)];
  };

  function drawFrame(f) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!spriteReady) return;
    const sx = (f % COLS) * FRAME;
    const sy = Math.floor(f / COLS) * FRAME;
    ctx.drawImage(sprite, sx, sy, FRAME, FRAME, 0, 0, canvas.width, canvas.height);
  }

  let done = false;
  let rafId = 0;
  let startTime = 0;

  function animate(now) {
    if (done) return;
    rafId = requestAnimationFrame(animate);
    if (!startTime) startTime = now;
    const t = ((now - startTime) / 1000) % LOOP;

    const W = scene.clientWidth;
    const H = scene.clientHeight;
    const bw = canvas.offsetWidth || 60;
    const bh = canvas.offsetHeight || 60;
    const ground = H - 30;
    const ax = W * 0.14;
    const bx = W * 0.86;
    const span = bx - ax;
    const scale = clamp(H / 220, 0.7, 1.15);
    const uAt = (u) => ax + span * u;

    let x = ax;
    let y = ground;
    let dir = 1;
    let rot = 0;
    let seq = "rest";
    let st = 0;

    const t1 = WALK;
    const t2 = t1 + HOP;
    const t3 = t2 + HOP;
    const t4 = t3 + PAUSE_B;
    const t5 = t4 + TAKEOFF;
    const t6 = t5 + FLY;

    if (t < t1) {
      // Walk on the grass with a small step bounce.
      const p = t / WALK;
      x = uAt(WALK_END * p);
      y = ground - Math.abs(Math.sin(p * Math.PI * 2 * 3)) * 2.4 * scale;
      rot = Math.sin(p * Math.PI * 2 * 3) * 0.03;
      seq = "rest";
      st = t;
    } else if (t < t3) {
      // Two jumps toward Point B.
      const second = t >= t2;
      st = t - (second ? t2 : t1);
      const p = st / HOP;
      const from = second ? HOP_END : WALK_END;
      const to = second ? B_X : HOP_END;
      x = uAt(from + (to - from) * p);
      y = ground - 4 * p * (1 - p) * (second ? 38 : 34) * scale;
      if (p < HOP_FLAP) {
        seq = "flap";
      } else {
        seq = "land";
        st -= HOP * HOP_FLAP;
      }
      rot = -0.12 * Math.sin(Math.PI * p);
    } else if (t < t4) {
      // A short pause near Point B.
      st = t - t3;
      x = uAt(B_X);
      seq = "rest";
    } else if (t < t5) {
      // Take off.
      st = t - t4;
      const p = st / TAKEOFF;
      x = uAt(B_X);
      y = ground - 22 * scale * p * p * (3 - 2 * p);
      seq = "takeoff";
      rot = -0.1 * p;
    } else if (t < t6) {
      // Fly in a circle back to Point A.
      st = t - t5;
      const p = st / FLY;
      const xs = uAt(B_X);
      const xe = uAt(0);
      const mid = (xs + xe) / 2;
      const rx = (xs - xe) / 2;
      const lift = Math.min(H * 0.5, 150 * scale);
      const a = Math.PI * p;
      x = mid + rx * Math.cos(a);
      y = ground - 22 * scale - (lift - 22 * scale) * Math.sin(a);
      // Nose follows the path.
      const tx = -rx * Math.PI * Math.sin(a);
      const ty = -(lift - 22 * scale) * Math.PI * Math.cos(a);
      let r = Math.atan2(ty, tx) - Math.PI;
      while (r > Math.PI) r -= Math.PI * 2;
      while (r < -Math.PI) r += Math.PI * 2;
      rot = clamp(r, -0.6, 0.6);
      dir = -1;
      seq = "flap";
    } else {
      // Land at Point A.
      st = t - t6;
      const p = clamp(st / LAND, 0, 1);
      x = uAt(0);
      y = ground - 22 * scale * (1 - p);
      seq = "land";
      dir = 1;
    }

    drawFrame(frameAt(seq, st));
    const tx = x - bw * FOOT_X;
    const ty = y - bh * FOOT_Y;
    canvas.style.transform =
      "translate3d(" + tx.toFixed(2) + "px, " + ty.toFixed(2) + "px, 0) " +
      "rotate(" + rot.toFixed(4) + "rad) scaleX(" + dir + ")";
  }

  /* ---------- hide when the page is ready ---------- */

  const MIN_SHOW = 1700;  // the walk and the jumps are seen at least once
  const MAX_SHOW = 6000;  // never hold the page longer than this
  const startedAt = performance.now();
  let pageReady = document.readyState === "complete";

  function reveal() {
    if (done) return;
    done = true;
    cancelAnimationFrame(rafId);
    el.classList.add("is-done");
    el.setAttribute("aria-hidden", "true");
    document.documentElement.classList.remove("loader-is-on");
    window.setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 700);
  }

  function tryReveal() {
    if (done) return;
    if (pageReady && performance.now() - startedAt >= MIN_SHOW) {
      reveal();
      return;
    }
    window.setTimeout(tryReveal, 80);
  }

  window.addEventListener("load", () => {
    pageReady = true;
  }, { once: true });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) reveal();
  });
  window.setTimeout(reveal, MAX_SHOW);

  rafId = requestAnimationFrame(animate);
  tryReveal();
})();
