/* =========================================================
   MORI STUDIO — the bird
   The bird lives in the page, not on the screen. Headings,
   paragraphs and photo frames are solid objects. The bird
   rests on their top edges and rides them while the page
   scrolls. When a solid object is about to leave the view,
   the bird takes off and flies to the next solid object in
   page order. It never lands over text or over a photo.
   ========================================================= */

(() => {
  "use strict";

  const canvas = document.getElementById("bird");
  if (!canvas || typeof canvas.getContext !== "function") return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  /* ---------- sprite ---------- */

  const SPRITE_URL = "assets/bird/bird-sprite.webp";
  const FRAME = 160;         // each source frame is 160 x 160
  const COLS = 10;           // the sheet is 10 frames wide
  const FOOT = 109.5 / 160;  // feet line inside a resting frame

  // Frame lists use 0-based sheet numbers (row by row, 10 per row).
  // Flap, glide and rest go there and back, so every loop has no jump.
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

  const SEQ = {
    takeoff: { frames: range(0, 9), fps: 15, once: true },         // crouch, spring, lift
    flap:    { frames: pingpong(10, 19), fps: 16, once: false },   // wing beat: 11..20 and back
    glide:   { frames: pingpong(23, 28), fps: 10, once: false },   // flat glide: 24..29 and back
    land:    { frames: range(36, 49), fps: 12, once: true },       // descend, brake, perch
    rest:    { frames: pingpong(49, 58), fps: 4.5, once: false },  // idle: 50..59 and back
  };

  // Soft cuts inside the sheet where two frames are very different.
  const FADES = {
    "takeoff:6>7": 0.08,
    "takeoff:8>9": 0.08,
    "land:44>45": 0.11,
    "land:47>48": 0.08,
  };

  const sprite = new Image();
  let spriteReady = false;

  /* ---------- metrics ---------- */

  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let sizeW = 100;
  let sizeH = 100;
  let feetBelow = 0;   // canvas centre to feet line (CSS px)
  let headerBottom = 0;

  const scrollOffset = () => window.scrollY || window.pageYOffset || 0;

  function refreshMetrics() {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    sizeW = canvas.offsetWidth || 100;
    sizeH = canvas.offsetHeight || Math.round(sizeW * (canvas.height / canvas.width));
    const sq = Math.min(canvas.width, canvas.height);
    const feetInternal = (canvas.height - sq) / 2 + sq * FOOT;
    feetBelow = (feetInternal / canvas.height - 0.5) * sizeH;
    const header = document.querySelector(".site-header");
    headerBottom = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
    // The archive toolbar sticks under the header; it is part of the top edge.
    const bar = document.querySelector(".archive-toolbar");
    if (bar) {
      const br = bar.getBoundingClientRect();
      if (br.height > 0 && br.top <= headerBottom + 6) {
        headerBottom = Math.max(headerBottom, br.bottom);
      }
    }
  }

  /* ---------- state ---------- */

  const bird = {
    mode: "rest",        // rest | takeoff | fly | land
    docX: 0, docY: 0,    // canvas centre, document px
    vx: 0, vy: 0,
    dir: 1,              // 1 faces right, -1 faces left
    tilt: 0,             // smoothed rotation (rad)
    tiltTarget: 0,
    bob: 0,              // smoothed wing-beat bob (px)
    perch: null,         // solid object it rests on
    target: null,        // solid object it flies to
    lastPerchEl: null,
    cursorY: -Infinity,  // top of the last solid object it stood on (document px)
    goalX: 0, goalY: 0,  // canvas centre for the landing spot (document px)
    landT: 0,
    landDur: 1,
    landFromX: 0, landFromY: 0,
    landFlare: 0,
    takeoffX: 0, takeoffY: 0,
    turnRate: 0,
    lastScrollY: scrollOffset(),
    scrollDir: 1,        // 1 down, -1 up
    lastScrollAt: -1e4,
    chooseAt: -1e4,
    targetCheckAt: -1e4,
    restCheckAt: -1e4,
    darkAt: -1e4,
    overDark: false,
    scale: 1,            // smoothed canvas scale (small in the logo)
    logoAir: false,      // flying to or from the header logo
    takeoffFromLogo: false, // the current takeoff starts in the logo
    logoDone: false,     // left the logo on a page that is not home
    logoLeaveAt: 0,      // time to fly out of the logo (other pages)
    lastTickSy: scrollOffset(),
    lastSide: 0,         // -1 left, 1 right, 0 centre: side of the last landing
    flapBoost: 1,        // wing beat speed follows the flight speed
    scrollVel: 0,        // smoothed scroll speed (px per second)
    carry: 1,            // how much of the scroll motion the bird takes while in the air
  };

  // Fast scroll: the bird leaves its perch at once and flies along with the page.
  const FAST_SCROLL = 1400;   // px per second
  const FAST_WINDOW = 90;     // ms after the last scroll event
  const isFastScroll = (now) => now - bird.lastScrollAt < FAST_WINDOW && bird.scrollVel > FAST_SCROLL;

  const anim = {
    name: "rest",
    frames: SEQ.rest.frames,
    fps: SEQ.rest.fps,
    once: SEQ.rest.once,
    index: 0,
    clock: 0,
  };
  const fade = { frame: -1, t: 0, dur: 0 };
  let flapCycles = 2;
  let glideCycles = 0;

  function currentFrame() {
    return anim.frames[anim.index];
  }

  function setAnim(name, opts) {
    const o = opts || {};
    const s = SEQ[name];
    if (o.blend) {
      fade.frame = currentFrame();
      fade.t = 0;
      fade.dur = o.dur || 0.14;
    }
    anim.name = name;
    anim.frames = s.frames;
    anim.fps = o.fps || s.fps;
    anim.once = s.once;
    anim.index = 0;
    anim.clock = 0;
  }

  /* ---------- solid objects ---------- */

  // Text the bird may stand on: headings, paragraphs, quotes and big links.
  const TEXT_SELECTOR =
    "h1, h2, h3, h4, p, blockquote, .print__cap, .service-row__name, .visit__big-link, .space__cta-link, .site-footer__wordmark";
  // Solid boxes the bird may stand on, at their top edge: photo frames,
  // the booking panels, the day and time cells, and the reserve button.
  const BOX_SELECTOR = ".print__frame, .booking__panel, .booking__day, .booking__slot, .booking__submit";
  // Never use anything in these places as a perch.
  const SKIP_ROOTS = ".mobile-menu, .site-header, .lightbox, .archive-toolbar, [hidden]";
  // Things that are solid: the bird must never cover them. Only real content
  // is listed here: text boxes, media, controls, frames and fixed bars.
  // Empty padding of layout wrappers is not solid.
  const SOLID_SELECTOR =
    "img, video, picture, svg, canvas, iframe, h1, h2, h3, h4, h5, h6, p, blockquote, a, " +
    "button, input, select, textarea, label, .label, .lede, .body-copy, .print__frame, " +
    ".print__cap, .ticker, .site-header, .mobile-menu, .lightbox, .booking__panel, " +
    ".archive-toolbar, .note-link, .text-link";

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function isShown(el) {
    if (!el.getClientRects().length) return false;
    if (el.closest && el.closest(".reveal:not(.is-in)")) return false;
    if (typeof el.checkVisibility === "function") {
      return el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    }
    let n = el;
    while (n && n.nodeType === 1) {
      const cs = getComputedStyle(n);
      if (cs.visibility === "hidden" || cs.display === "none") return false;
      if (parseFloat(cs.opacity) < 0.6) return false;
      n = n.parentElement;
    }
    return true;
  }

  /* ---------- logo home ---------- */

  // On the home page the bird itself is the logo in the header. It rests
  // there at the very top of the page, leaves when the page scrolls down,
  // and comes back when the page is back at the top.
  const logoLink = document.querySelector(".site-header [data-bird-logo]");
  const logoMark = logoLink ? logoLink.querySelector("img") : null;
  // On the home page the bird stays in the logo at the very top. On other
  // pages it starts in the logo, flies out into the page, and comes back
  // to the logo when the page is back at the very top.
  const HOME = !!(logoLink && logoLink.getAttribute("href") === "#top");
  const LOGO_LEAVE_MS = 700;      // pause in the logo before it flies out
  const LOGO_TOP = 4;             // scrollY at or below this is "the very top"
  const LOGO_FEET_X = 0.4245;     // feet centre inside logo-mark.png
  const SPRITE_INK_W = 83 / 160;  // resting bird ink width inside a frame
  const SPRITE_FEET_X = 87 / 160; // feet centre inside a frame
  let logoPerch = null;

  function getLogoPerch() {
    if (!logoMark) return null;
    if (!logoPerch) {
      logoPerch = {
        kind: "logo",
        el: logoMark,
        frac: 0.5,
        fracs: [0.5],
        topOffset: 0,
        inkRef: null,
        docTop: 0,
        docLeft: 0,
      };
    }
    return logoPerch;
  }

  function logoVisible() {
    if (!logoMark || !logoMark.isConnected) return false;
    if (scrollOffset() > LOGO_TOP) return false;
    const r = logoMark.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  }

  // The logo is a place to go only while the bird has not left it yet
  // (home page: always at the top; other pages: until it flies out).
  function logoUsable() {
    if (!logoVisible()) return false;
    return HOME || !bird.logoDone;
  }

  // Scale the bird so its ink is as wide as the printed logo mark.
  function logoScale() {
    if (!logoMark) return 1;
    const r = logoMark.getBoundingClientRect();
    if (r.width < 4) return 1;
    return clamp(r.width / (sizeH * SPRITE_INK_W), 0.15, 1);
  }

  // Standing point in the header logo (viewport px): feet on the bottom
  // edge of the mark, the way the printed logo sits.
  function logoSpot() {
    const r = logoMark.getBoundingClientRect();
    const k = logoScale();
    const dx = (SPRITE_FEET_X - 0.5) * sizeH * k;
    return { x: r.left + r.width * LOGO_FEET_X - dx, y: r.bottom };
  }

  const footDrop = () => feetBelow * bird.scale;

  /* ---------- letter tops ---------- */

  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");

  function canvasFont(cs) {
    const style = cs.fontStyle && cs.fontStyle !== "normal" ? cs.fontStyle + " " : "";
    return style + (cs.fontWeight || "400") + " " + (cs.fontSize || "16px") + " " + (cs.fontFamily || "sans-serif");
  }

  // Ink shape of one letter: for each pixel column, how far its ink rises
  // above the baseline. The bird stands on the ink that is really under its
  // feet, so a curved letter (S, o, R) does not leave a gap on its shoulder.
  const glyphCache = new Map();
  const glyphCanvas = document.createElement("canvas");
  const glyphCtx = glyphCanvas.getContext("2d", { willReadFrequently: true });

  function glyphShape(font, ch, fs) {
    const key = font + "|" + ch;
    let g = glyphCache.get(key);
    if (g !== undefined) return g;
    g = null;
    if (glyphCtx) {
      const padX = Math.ceil(fs * 0.35) + 2;
      const base = Math.ceil(fs * 1.1) + 2;
      const w = padX + Math.ceil(fs * 1.35) + 4;
      const h = base + Math.ceil(fs * 0.35) + 2;
      glyphCanvas.width = w;
      glyphCanvas.height = h;
      glyphCtx.font = font;
      glyphCtx.textBaseline = "alphabetic";
      glyphCtx.fillStyle = "#000";
      glyphCtx.fillText(ch, padX, base);
      const data = glyphCtx.getImageData(0, 0, w, h).data;
      const cols = new Float32Array(w);
      for (let x = 0; x < w; x++) {
        for (let y = 0; y < h; y++) {
          if (data[(y * w + x) * 4 + 3] > 60) {
            cols[x] = base - y;
            break;
          }
        }
      }
      g = { padX, cols };
    }
    glyphCache.set(key, g);
    return g;
  }

  // Highest ink above the baseline between dx0 and dx1 (px right of the
  // letter's left edge); 0 when there is no ink there.
  function glyphRise(font, ch, fs, dx0, dx1) {
    const g = glyphShape(font, ch, fs);
    if (!g) return 0;
    const c0 = Math.max(0, Math.round(g.padX + dx0));
    const c1 = Math.min(g.cols.length - 1, Math.round(g.padX + dx1));
    let best = 0;
    for (let c = c0; c <= c1; c++) if (g.cols[c] > best) best = g.cols[c];
    return best;
  }

  // The first line of a text box: its baseline and its letters, each with
  // its real ink height (a capital is tall, "o" and "u" are short).
  // Positions are relative to the box rect. Measured fresh every time, so
  // a font swap or a layout change can never leave an old shape behind.
  // The scan stops at the first letter that wrapped to the next line, so a
  // long paragraph costs only its first line.
  function lineInfo(el, rect, cs) {
    const fs = parseFloat(cs.fontSize) || 16;
    const font = canvasFont(cs);
    const chars = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    // Letters on one line sit within half a line height of each other
    // (inline-block words in an entrance animation can be a few px apart);
    // the next line is a full line height lower.
    let lh = parseFloat(cs.lineHeight);
    if (!isFinite(lh)) lh = fs * 1.2;
    const sameLine = lh * 0.5;
    let firstTop = null;
    scan: for (let tn = walker.nextNode(); tn; tn = walker.nextNode()) {
      const text = tn.nodeValue || "";
      for (let i = 0; i < text.length; i++) {
        if (/\s/.test(text[i])) continue;
        range.setStart(tn, i);
        range.setEnd(tn, i + 1);
        const r = range.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (firstTop === null) firstTop = r.top;
        else if (r.top > firstTop + sameLine) break scan; // next line
        let ch = text[i];
        if (cs.textTransform === "uppercase") ch = ch.toUpperCase();
        else if (cs.textTransform === "lowercase") ch = ch.toLowerCase();
        chars.push({ x0: r.left - rect.left, x1: r.right - rect.left, tn, i, ch, top: r.top });
      }
    }
    if (!chars.length) return null;

    let fbAsc = NaN;
    if (measureCtx) {
      measureCtx.font = font;
      fbAsc = measureCtx.measureText("H").fontBoundingBoxAscent;
    }
    if (!isFinite(fbAsc) || fbAsc <= 0) fbAsc = fs * 0.969;
    return { fbAsc, fs, font, chars };
  }

  // Standing ink under a fraction of the text box width: the highest real
  // ink within the feet span. Also returns the letter that gives it and how
  // far its ink sits below its line top, so the bird can follow that letter
  // while the text moves. The reach widens only when the feet touch no ink.
  function inkSpotAt(info, rect, frac) {
    if (!info || !info.chars.length) return null;
    const x = rect.width * frac; // px from the left edge of the text box
    const foot = Math.max(2, sizeW * 0.06);
    for (const reach of [foot, foot + sizeW * 0.08, foot + sizeW * 0.2]) {
      let best = null;
      for (const c of info.chars) {
        const dx0 = Math.max(0, x - reach - c.x0);
        const dx1 = Math.min(c.x1 - c.x0, x + reach - c.x0);
        if (dx1 < dx0) continue;
        const rise = glyphRise(info.font, c.ch, info.fs, dx0, dx1);
        if (rise <= 0) continue;
        const top = c.top + info.fbAsc - rise;
        if (!best || top < best.top) {
          best = { top, ref: { tn: c.tn, i: c.i, delta: info.fbAsc - rise } };
        }
      }
      if (best) {
        // The bird's body must not sit on ink. No letter in the body width
        // may rise above the feet line (for example the arms of a V, or the
        // tall strokes of a big title). If one does, this spot is not good.
        const bodyHalf = sizeW * 0.29;
        const tol = Math.max(2, sizeH * 0.06);
        let bodyTop = Infinity;
        for (const c of info.chars) {
          if (c.x1 < x - bodyHalf || c.x0 > x + bodyHalf) continue;
          const dx0 = Math.max(0, x - bodyHalf - c.x0);
          const dx1 = Math.min(c.x1 - c.x0, x + bodyHalf - c.x0);
          if (dx1 < dx0) continue;
          const rise = glyphRise(info.font, c.ch, info.fs, dx0, dx1);
          if (rise <= 0) continue;
          const top = c.top + info.fbAsc - rise;
          if (top < bodyTop) bodyTop = top;
        }
        if (bodyTop < best.top - tol) return null;
        return best;
      }
    }
    return null;
  }

  // Safe screen area for a landing spot (below the header, inside the sides).
  function safeBox() {
    const side = Math.min(viewW * 0.46, sizeW * 0.62);
    return {
      left: side,
      right: viewW - side,
      top: headerBottom + sizeW * 0.40 + 8,
      bottom: viewH - 4,
    };
  }

  // Eye view: the band of the screen where the bird should rest and fly.
  // The page scrolls under it; the bird stays near the middle of the view.
  function eyeBox() {
    const side = Math.min(viewW * 0.46, sizeW * 0.62);
    const h = Math.max(120, viewH - headerBottom);
    return {
      left: side,
      right: viewW - side,
      top: headerBottom + h * 0.18,
      bottom: headerBottom + h * 0.72,
    };
  }

  // Wider fallback band for spots outside the eye view. It still keeps the
  // bird away from the very top and the very bottom of the screen.
  function restBox() {
    const side = Math.min(viewW * 0.46, sizeW * 0.62);
    const h = Math.max(120, viewH - headerBottom);
    return {
      left: side,
      right: viewW - side,
      top: headerBottom + h * 0.08,
      bottom: headerBottom + h * 0.86,
    };
  }

  // Whole visible area: the last-resort landing band on small screens, where a
  // clear spot can sit a little above or below the eye view.
  function viewBox() {
    const side = Math.min(viewW * 0.46, sizeW * 0.62);
    return {
      left: side,
      right: viewW - side,
      top: headerBottom + 10,
      bottom: viewH - 10,
    };
  }

  // Area the bird may fly in (a little wider than the landing area).
  function flightBox() {
    // Keep the whole bird on screen: the pad is at least half its width.
    const padX = Math.max(20, sizeW * 0.52);
    return {
      left: padX,
      right: viewW - padX,
      top: headerBottom + sizeW * 0.30 + 4,
      bottom: viewH - sizeW * 0.22,
    };
  }

  function isSolid(el, owner) {
    if (!el || el.nodeType !== 1) return false;
    if (owner && (el === owner || owner.contains(el))) return false;
    if (el.closest && el.closest(".site-header, .mobile-menu, .ticker, .lightbox")) return true;
    if (el.matches && el.matches(SOLID_SELECTOR)) return true;
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.nodeValue.trim()) return true;
    }
    return false;
  }

  // Count how many sample points of the bird body sit over text or a photo.
  function blockCount(px, py, owner) {
    const w = sizeW * 0.58;
    const h = sizeW * 0.385;
    const x0 = px - w / 2;
    const x1 = px + w / 2;
    const y0 = py - h - 2;
    const y1 = py - 4;
    if (x0 < 2 || x1 > viewW - 2 || y0 < headerBottom || y1 > viewH - 3) return 999;
    let blocked = 0;
    for (let i = 0; i <= 4; i++) {
      for (let j = 0; j <= 3; j++) {
        const x = x0 + ((x1 - x0) * i) / 4;
        const y = y0 + ((y1 - y0) * j) / 3;
        const stack = document.elementsFromPoint(x, y);
        for (const el of stack) {
          if (el === canvas) continue;
          if (isSolid(el, owner)) blocked++;
          break;
        }
      }
    }
    return blocked;
  }

  /* ---------- route: every solid object in page order ---------- */

  const routeCache = { list: [], at: -1e9 };

  function buildRoute() {
    const sy = scrollOffset();
    const seen = new Set();
    const out = [];
    const add = (el, kind, fracs) => {
      if (seen.has(el)) return;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.width < 16 || r.height < 6) return;
      if (!isShown(el)) return;
      out.push({
        kind,
        el,
        fracs,
        frac: fracs[0],
        topOffset: 0,
        inkRef: null,
        docTop: r.top + sy,
        docLeft: r.left,
      });
    };

    for (const el of document.querySelectorAll(TEXT_SELECTOR)) {
      if (el.closest(SKIP_ROOTS)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize) || 0;
      // On phones there is less room, so small labels and captions can hold the bird.
      if (fs < (viewW < 720 ? 8.5 : 12)) continue;
      const w = el.getBoundingClientRect().width;
      const fracs = w > sizeW * 4
        ? [0.36, 0.64, 0.5, 0.2, 0.8]
        : [0.5, 0.34, 0.66, 0.18, 0.82];
      add(el, "text", fracs);
    }

    for (const el of document.querySelectorAll(BOX_SELECTOR)) {
      if (el.closest(SKIP_ROOTS)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < sizeW * 0.8 || r.height < 20) continue;
      add(el, "box", [0.5, 0.3, 0.7, 0.16, 0.84]);
    }

    out.sort((a, b) => (a.docTop - b.docTop) || (a.docLeft - b.docLeft));
    return out;
  }

  function getRoute(force) {
    const now = performance.now();
    if (force || now - routeCache.at > 320) {
      routeCache.list = buildRoute();
      routeCache.at = now;
    }
    return routeCache.list;
  }

  // A letter box for the one letter the bird follows while it rests on text.
  const inkRange = document.createRange();

  // Where the bird stands on a solid object (viewport px).
  function nodePoint(node) {
    if (!node) return null;
    if (node.kind === "edge") return { x: node.x, y: viewH - 5 };
    if (node.kind === "logo") return logoUsable() ? logoSpot() : null;
    const el = node.el;
    if (!el || !el.isConnected) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 1) return null;
    const x = r.left + r.width * node.frac;
    let y = r.top + (node.topOffset || 0);
    // Follow the letter itself, so moving text (entrance animation, reveal)
    // carries the bird with it every frame.
    const ref = node.inkRef;
    if (ref && ref.tn.isConnected && ref.i < (ref.tn.nodeValue || "").length) {
      inkRange.setStart(ref.tn, ref.i);
      inkRange.setEnd(ref.tn, ref.i + 1);
      const rr = inkRange.getBoundingClientRect();
      if (rr.height > 0) y = rr.top + ref.delta;
    }
    return { x, y };
  }

  // Live rect and letter shapes of a solid object, or null when it is gone,
  // hidden or has no letters.
  function measurePerch(node) {
    const el = node.el;
    if (node.kind === "edge" || !el || !el.isConnected || !isShown(el)) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 1) return null;
    const info = node.kind === "text" ? lineInfo(el, r, getComputedStyle(el)) : null;
    return { r, info };
  }

  // Clear standing spot at one fraction of a solid object's width, or null.
  // Solid boxes (photo frames, booking panels) are flat on top.
  function spotOn(node, frac, box, m) {
    const r = m.r;
    if (r.right < box.left || r.left > box.right) return null;
    const x = r.left + r.width * frac;
    if (x < box.left || x > box.right) return null;
    let top = r.top;
    let ref = null;
    if (node.kind === "text") {
      const hit = inkSpotAt(m.info, r, frac);
      if (!hit) return null;
      top = hit.top;
      ref = hit.ref;
    }
    if (top < box.top + 8 || top > box.bottom) return null;
    if (blockCount(x, top, node.el) > 0) return null;
    return { x, y: top, topOffset: top - r.top, ref };
  }

  // Left, right or centre side of a spot along an object.
  const sideOfFrac = (f) => (f < 0.42 ? -1 : f > 0.58 ? 1 : 0);

  // Try spots on the other side first: left, right, left, right...
  function orderedFracs(fracs) {
    const last = bird.lastSide || 0;
    const want = last === 0 ? -1 : -last;
    const rank = (f) => {
      const s = sideOfFrac(f);
      return s === want ? 0 : s === 0 ? 1 : 2;
    };
    return fracs.slice().sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      return Math.abs(a - 0.5) - Math.abs(b - 0.5);
    });
  }

  // Find a clear spot on one solid object. Stores the chosen spot in node.frac.
  // box is the area the spot must be in (the eye view by default).
  function clearPointFor(node, box) {
    if (node.kind === "logo") return logoUsable() ? logoSpot() : null;
    if (!box) box = eyeBox();
    if (node.kind === "edge") {
      const y = viewH - 5;
      if (y < box.top + 8 || y > box.bottom || box.right <= box.left) return null;
      for (const f of node.fracs) {
        const x = box.left + (box.right - box.left) * f;
        if (blockCount(x, y, null) === 0) {
          node.x = x;
          return { x, y };
        }
      }
      return null;
    }
    const m = measurePerch(node);
    if (!m) return null;
    for (const f of orderedFracs(node.fracs)) {
      const spot = spotOn(node, f, box, m);
      if (spot) {
        node.frac = f;
        node.topOffset = spot.topOffset;
        node.inkRef = spot.ref;
        return { x: spot.x, y: spot.y };
      }
    }
    return null;
  }

  // Clear spot in the eye view, then in the wider band, then anywhere on the
  // screen. Sets node.band: true when the spot is in the eye view.
  function pickSpot(node) {
    let spot = clearPointFor(node, eyeBox());
    if (spot) {
      node.band = true;
      return spot;
    }
    node.band = false;
    spot = clearPointFor(node, restBox());
    if (spot) return spot;
    return clearPointFor(node, viewBox());
  }

  // Measure the spot under a resting bird again, on the same object and at
  // the same fraction, so the bird never slides sideways. Updates the letter
  // height and returns false when the spot is gone.
  function recheckPerch(node) {
    if (node.kind === "logo") return logoUsable();
    if (node.kind === "edge") {
      const p = nodePoint(node);
      return !!p && blockCount(p.x, p.y, null) === 0;
    }
    const m = measurePerch(node);
    const spot = m && spotOn(node, node.frac, safeBox(), m);
    if (!spot) return false;
    node.topOffset = spot.topOffset;
    node.inkRef = spot.ref;
    return true;
  }

  // Check a resting bird's spot again. If the spot is gone (letters moved,
  // layout changed), hop to another clear spot on the same object, or move on.
  function checkRestPerch(node) {
    if (recheckPerch(node)) return true;
    if (node.kind !== "edge" && clearPointFor(node, eyeBox())) {
      node.band = true;
      startTakeoff(node);
    } else {
      startTakeoff();
    }
    return false;
  }

  // Choose the next solid object in page order, in the scroll direction.
  // The bird moves down the page from one object to the next, never to a
  // random nearby spot.
  function choose(force, allowEdge) {
    // At the very top of the home page the bird belongs in the logo.
    const logo = getLogoPerch();
    if (logo && logoUsable()) return logo;
    const list = getRoute(force);
    const sy = scrollOffset();
    const down = bird.scrollDir >= 0;
    const feetDoc = bird.docY + footDrop();
    const cursor = bird.cursorY;
    const box = safeBox();

    const primary = [];
    const nearDir = [];
    const other = [];
    for (const n of list) {
      if (n.el && n.el === bird.lastPerchEl) continue;
      const ahead = down ? n.docTop > cursor + 8 : n.docTop < cursor - 8;
      const inDir = down ? n.docTop > feetDoc - 8 : n.docTop < feetDoc + 8;
      if (inDir) {
        if (ahead) primary.push(n);
        else nearDir.push(n);
      } else {
        other.push(n);
      }
    }
    if (!down) {
      primary.reverse();
      nearDir.reverse();
    }
    nearDir.sort((a, b) => Math.abs(a.docTop - feetDoc) - Math.abs(b.docTop - feetDoc));
    other.sort((a, b) => Math.abs(a.docTop - feetDoc) - Math.abs(b.docTop - feetDoc));

    const groups = [primary, nearDir, other];
    const band = eyeBox();
    const tryIn = (area, inBand) => {
      let best = null;
      let bestD = Infinity;
      for (const arr of groups) {
        let tried = 0;
        for (const node of arr) {
          if (node.docTop < sy + area.top - sizeW * 1.5 || node.docTop > sy + viewH + 8) continue;
          if (!node.el || !node.el.isConnected || !isShown(node.el)) continue;
          if (++tried > 10) break;
          const spot = clearPointFor(node, area);
          if (!spot) continue;
          if (inBand) {
            node.band = true;
            return node;
          }
          // Fallback: the spot nearest to the eye view.
          const d = spot.y < band.top ? band.top - spot.y : spot.y > band.bottom ? spot.y - band.bottom : 0;
          if (d < bestD) {
            bestD = d;
            best = node;
            node.band = false;
          }
        }
      }
      return best;
    };

    // The eye view first, in page order. Only if nothing is free there, take
    // the clear solid nearest to the eye view in the wider band. The bird
    // always lands on a solid object.
    let pick = tryIn(band, true);
    if (!pick && allowEdge !== true) pick = tryIn(restBox(), false);
    if (!pick && allowEdge !== true) pick = tryIn(viewBox(), false);
    return pick;
  }

  /* ---------- state transitions ---------- */

  function placeOn(node) {
    const p = nodePoint(node);
    if (!p) return false;
    const sy = scrollOffset();
    bird.perch = node;
    bird.target = node;
    bird.lastPerchEl = node.el || null;
    bird.cursorY = node.docTop;
    bird.docX = p.x;
    bird.docY = sy + p.y - footDrop();
    bird.vx = 0;
    bird.vy = 0;
    bird.goalX = bird.docX;
    bird.goalY = bird.docY;
    bird.tiltTarget = 0;
    bird.lastSide = node.kind === "logo" ? -1 : sideOfFrac(node.frac);
    if (node.kind === "logo") {
      bird.dir = -1; // the printed logo bird faces left
      bird.logoAir = true;
      bird.logoLeaveAt = 0;
    }
    bird.mode = "rest";
    bird.restCheckAt = -1e4;
    if (anim.name !== "rest") setAnim("rest");
    return true;
  }

  function pickTarget(force) {
    bird.target = choose(force, false);
    bird.chooseAt = performance.now();
    return bird.target;
  }

  function startTakeoff(forced) {
    if (bird.mode === "takeoff" || bird.mode === "fly") return;
    if (bird.perch) bird.cursorY = bird.perch.docTop;
    const fromLogo = !!(bird.perch && bird.perch.kind === "logo");
    bird.logoAir = fromLogo;
    bird.takeoffFromLogo = fromLogo;
    if (fromLogo && !HOME) {
      // Left the logo on a page that is not home: do not go straight back.
      bird.logoDone = true;
      bird.logoLeaveAt = 0;
    }
    bird.mode = "takeoff";
    bird.perch = null;
    bird.takeoffX = bird.docX;
    bird.takeoffY = bird.docY;
    bird.vx = 0;
    bird.vy = 0;
    bird.landT = 0;
    bird.target = null;
    bird.chooseAt = -1e9;
    let t = forced || null;
    if (t) {
      bird.target = t;
      bird.chooseAt = performance.now();
    } else {
      t = pickTarget(true);
    }
    if (t) {
      const pt = nodePoint(t);
      if (pt && Math.abs(pt.x - bird.docX) > 12) bird.dir = pt.x > bird.docX ? 1 : -1;
    }
    // Leaving the logo uses a quick spring, so the bird dives into the page.
    // A fast scroll also gets a quick spring: the bird leaves the perch at once.
    const fast = isFastScroll(performance.now());
    setAnim("takeoff", {
      blend: true,
      dur: fast ? 0.09 : 0.16,
      fps: fast ? 34 : bird.logoAir ? 28 : undefined,
    });
  }

  function startLanding(t, pt) {
    const sy = scrollOffset();
    bird.mode = "land";
    bird.target = t;
    bird.perch = null;
    bird.goalX = pt.x;
    bird.goalY = sy + pt.y - footDrop();
    bird.landFromX = bird.docX;
    bird.landFromY = bird.docY;
    bird.landT = 0;
    const d = Math.hypot(bird.goalX - bird.docX, bird.goalY - bird.docY);
    const s = Math.hypot(bird.vx, bird.vy);
    // Ease-out starts at 3 * d / D, so pick D to match the speed it has now.
    bird.landDur = clamp((3 * d) / Math.max(s, 90), 0.7, 1.45);
    bird.landFlare = bird.landFromY < bird.goalY - 24 ? Math.min(10, sizeW * 0.13) : 0;
    if (t.kind === "logo") bird.dir = -1; // the printed logo bird faces left
    else if (Math.abs(bird.goalX - bird.docX) > 10) bird.dir = bird.goalX > bird.docX ? 1 : -1;
    setAnim("land", {
      blend: true,
      dur: 0.14,
      fps: SEQ.land.frames.length / bird.landDur,
    });
  }

  function abortLanding() {
    bird.mode = "fly";
    bird.perch = null;
    bird.target = null;
    bird.chooseAt = -1e9;
    bird.vx = 0;
    bird.vy = 0;
    bird.landT = 0;
    flapCycles = 2;
    glideCycles = 0;
    setAnim("flap", { blend: true, dur: 0.14 });
  }

  // Letters, boxes or the page size changed (resize, font load).
  function remeasurePerch() {
    glyphCache.clear();
    routeCache.at = -1e9;
    if (bird.mode === "land") {
      abortLanding();
    } else if (bird.mode === "fly") {
      bird.target = null;
      bird.chooseAt = -1e9;
    } else if (bird.mode === "rest" && bird.perch) {
      checkRestPerch(bird.perch);
    }
  }

  /* ---------- update ---------- */

  const REST_CHECK_MS = 160;

  function updateRest(now, sy) {
    const perch = bird.perch;
    if (!perch) return;

    if (perch.kind === "logo") {
      // At the very top of the page the bird sits in the logo. When the page
      // leaves the top, it leaves the logo and flies into the page. On other
      // pages it also leaves the logo after a short pause, once the loading
      // screen is gone, so the visitor sees it come from the logo.
      if (!logoUsable()) {
        startTakeoff();
        return;
      }
      if (!HOME) {
        const loading = document.documentElement.classList.contains("loader-is-on");
        if (!bird.logoLeaveAt) {
          if (!loading) bird.logoLeaveAt = now + LOGO_LEAVE_MS;
        } else if (now >= bird.logoLeaveAt) {
          startTakeoff();
          return;
        }
      }
      const lp = logoSpot();
      bird.dir = -1;
      bird.docX = lp.x;
      bird.docY = sy + lp.y - footDrop();
      bird.vx = 0;
      bird.vy = 0;
      bird.tiltTarget = 0;
      return;
    }

    // Back at the very top of the home page: go home to the logo.
    if (getLogoPerch() && logoUsable()) {
      startTakeoff(getLogoPerch());
      return;
    }

    // Fast scroll: do not ride the perch across the screen like a sticker.
    // Leave it at once and fly along with the page.
    if (isFastScroll(now)) {
      startTakeoff();
      return;
    }

    let p = nodePoint(perch);
    if (!p) {
      startTakeoff();
      return;
    }

    // Ride the solid object while the page scrolls. Stay in the eye view:
    // leave when the spot moves out of the eye band. A spot outside the eye
    // band (a fallback) stays until it leaves the wider band.
    const band = eyeBox();
    const rest = restBox();
    const limit = perch.band === false ? rest : band;
    const outside = p.y < limit.top - 6 || p.y > limit.bottom + 6;
    if (p.x < rest.left - 1 || p.x > rest.right + 1 || outside) {
      startTakeoff();
      return;
    }

    if (now - bird.restCheckAt > REST_CHECK_MS) {
      bird.restCheckAt = now;
      if (perch.kind === "edge" || perch.band === false) {
        // Move into the eye view as soon as a solid object is free there.
        const solid = choose(true, true);
        if (solid) {
          startTakeoff(solid);
          return;
        }
      }
      // Letter shapes can move (page animation, font swap) and the page
      // under the bird can change: measure the spot again.
      if (!checkRestPerch(perch)) return;
      p = nodePoint(perch) || p;
    }

    bird.docX = p.x;
    bird.docY = sy + p.y - footDrop();
    bird.vx = 0;
    bird.vy = 0;
    bird.tiltTarget = 0;
  }

  // Keep the bird inside the visible room. If the page scrolls faster than
  // the bird flies, the bird is carried to the edge of the view and keeps
  // going toward the next solid object in the page.
  function keepInRoom(sy) {
    const fb = flightBox();
    const minY = sy + fb.top;
    const maxY = sy + fb.bottom;
    // The logo is in the header, above the normal flight room. While the
    // bird goes to the logo or comes back from it, the top limit is the
    // page top; the flag clears once the bird is back in the flight room.
    if (bird.target && bird.target.kind === "logo") bird.logoAir = true;
    const top = bird.logoAir ? sy + 2 : minY;
    const nx = clamp(bird.docX, fb.left, Math.max(fb.left, fb.right));
    const ny = clamp(bird.docY, top, Math.max(top, maxY));
    if (bird.logoAir && bird.docY >= minY) bird.logoAir = false;
    if (nx !== bird.docX) bird.vx = 0;
    if (ny !== bird.docY) bird.vy = 0;
    bird.docX = nx;
    bird.docY = ny;
  }

  function updateTakeoff(sy) {
    const total = anim.frames.length;
    const p = Math.min(1, (anim.index + anim.clock) / total);
    const e = p * p * p;
    const s = bird.scale;
    bird.docX = bird.takeoffX + bird.dir * sizeW * 0.26 * e * s;
    // Leaving the logo, the bird is already at the top of the page: go out
    // to the side, not up over the edge of the view.
    const lift = bird.takeoffFromLogo ? 0.02 : 0.2;
    bird.docY = bird.takeoffY - sizeW * lift * e * s;
    keepInRoom(sy);
    bird.tiltTarget = -bird.dir * 0.12 * e;
    if (bird.target) {
      const pt = nodePoint(bird.target);
      if (pt) {
        bird.goalX = pt.x;
        bird.goalY = sy + pt.y - footDrop();
      }
    }
  }

  function updateFlight(dt, now, sy) {
    const band = eyeBox();

    // Keep the current solid object while it is still good. Pick a new one
    // only when it leaves the eye view or hides.
    if (!bird.target) {
      if (now - bird.chooseAt > 160) pickTarget(false);
    } else if (now - bird.targetCheckAt > 140) {
      bird.targetCheckAt = now;
      const t = bird.target;
        const pt = nodePoint(t);
        const view = viewBox();
        let ok;
        if (t.kind === "logo") ok = logoUsable();
        else if (!pt || !t.el || !t.el.isConnected || !isShown(t.el)) ok = false;
        else {
          const inBand = pt.x >= band.left && pt.x <= band.right &&
            pt.y >= band.top - 8 && pt.y <= band.bottom + 8;
          const inView = pt.x >= view.left && pt.x <= view.right &&
            pt.y >= view.top - 2 && pt.y <= view.bottom + 2;
          // A target in the eye view is good. A fallback target stays while it
          // is anywhere on the screen.
          ok = inBand || (inView && !t.band);
        if (inBand) t.band = true;
      }
      if (!ok) pickTarget(true);
    }

    // Back at the very top of the home page: go home to the logo.
    if (bird.target && bird.target.kind !== "logo" && getLogoPerch() && logoUsable()) {
      pickTarget(true);
    }

    const t = bird.target;
    let hasTarget = false;
    if (t) {
      const pt = nodePoint(t);
      if (pt) {
        bird.goalX = pt.x;
        bird.goalY = sy + pt.y - footDrop();
        hasTarget = true;
      }
    }

    // No free solid object: drift to the middle of the eye view and wait.
    if (!hasTarget) {
      const margin = Math.min(sizeW * 0.4, (band.right - band.left) * 0.25);
      bird.goalX = clamp(bird.docX, band.left + margin, band.right - margin);
      bird.goalY = sy + (band.top + band.bottom) / 2 - footDrop();
    }

    const dx = bird.goalX - bird.docX;
    const dy = bird.goalY - bird.docY;
    const dist = Math.hypot(dx, dy);

    // When the page is still, come in to land on the chosen solid object.
    const landDist = clamp(sizeW * 1.7, 120, 200);
    if (hasTarget && now - bird.lastScrollAt > 200 && dist < landDist) {
      // Measure the perch again: letters may have moved since it was chosen
      // (page entrance animation, font swap, layout change).
      const spot = pickSpot(t);
      if (!spot) {
        // The layout moved text or a photo under this spot. Look again.
        bird.target = null;
        routeCache.at = -1e9;
        bird.chooseAt = -1e9;
        return;
      }
      startLanding(t, spot);
      return;
    }

    // Smooth steering with a turn limit: the path bends, it never snaps.
    // When the bird is outside the eye view it speeds up to get back in.
    const feetView = bird.docY - sy + footDrop();
    const outOfBand = feetView < band.top || feetView > band.bottom;
    const toLogo = t && t.kind === "logo";
    const maxSpeed = toLogo
      ? clamp(viewW * 0.9, 420, 700)
      : clamp(viewW * 0.5, 250, 600) * (outOfBand ? 1.9 : 1);
    const desired = Math.min(maxSpeed, dist * 1.9) * (hasTarget ? 1 : 0.45);
    let speed = Math.hypot(bird.vx, bird.vy);
    let angle;
    if (speed > 10) angle = Math.atan2(bird.vy, bird.vx);
    else if (dist > 0.5) angle = Math.atan2(dy, dx);
    else angle = bird.dir > 0 ? 0 : Math.PI;
    if (dist > 0.5) {
      const desiredAngle = Math.atan2(dy, dx);
      let da = desiredAngle - angle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const maxTurn = 4.2 * dt;
      const turn = clamp(da, -maxTurn, maxTurn);
      angle += turn;
      bird.turnRate = dt > 0 ? turn / dt : 0;
    } else {
      bird.turnRate = 0;
    }
    const accel = desired > speed ? (outOfBand || toLogo ? 2800 : 1250) : 2000;
    speed += clamp(desired - speed, -accel * dt, accel * dt);
    if (speed < 4 && desired < 4) speed = 0;
    // Wing beat follows the flight speed and the scroll speed.
    const scrollBeat = bird.scrollVel > 900 ? Math.min(1.2, bird.scrollVel / 3200) : 0;
    bird.flapBoost = clamp(0.9 + speed / 380 + scrollBeat, 0.9, 3);
    bird.vx = Math.cos(angle) * speed;
    bird.vy = Math.sin(angle) * speed;
    bird.docX += bird.vx * dt;
    bird.docY += bird.vy * dt;

    keepInRoom(sy);

    // Face the way it flies, with a little hysteresis so it does not flip
    // back and forth near a turn.
    if (bird.vx > 18) bird.dir = 1;
    else if (bird.vx < -18) bird.dir = -1;

    // Nose follows the climb or dive; body leans into the turn.
    const pitch = bird.dir * (bird.vy / Math.max(speed, 120)) * 0.3;
    const lean = bird.turnRate * 0.045;
    bird.tiltTarget = clamp(pitch + lean, -0.32, 0.32);
  }

  function updateLanding(dt, now, sy) {
    // A landing runs in page space. If the page moves while the bird is
    // coming down, the bird would be dragged along with the page (it slides).
    // Fly again instead, and land when the page is still.
    if (now - bird.lastScrollAt < 140) {
      abortLanding();
      return;
    }
    const t = bird.target;
    // Back at the very top of the home page: go home to the logo.
    if (t && t.kind !== "logo" && getLogoPerch() && logoUsable()) {
      abortLanding();
      return;
    }
    if (t) {
      const pt = nodePoint(t);
      const view = viewBox();
      const alive = t.kind === "logo" ? logoUsable() :
        pt &&
        pt.x >= view.left && pt.x <= view.right &&
        pt.y >= view.top - 2 && pt.y <= view.bottom + 2;
      if (!alive) {
        // The page moved the landing spot away. Keep flying.
        abortLanding();
        return;
      }
      bird.goalX = pt.x;
      bird.goalY = sy + pt.y - footDrop();
    }
    bird.landT += dt / bird.landDur;
    const p = Math.min(1, bird.landT);
    const e = 1 - Math.pow(1 - p, 3);
    // Small flare: rise a touch, then settle on the solid object.
    const flare = bird.landFlare * Math.sin(Math.PI * p) * (1 - p);
    bird.docX = bird.landFromX + (bird.goalX - bird.landFromX) * e;
    bird.docY = bird.landFromY + (bird.goalY - bird.landFromY) * e - flare;
    keepInRoom(sy);
    bird.vx = 0;
    bird.vy = 0;
    bird.turnRate = 0;
    bird.tiltTarget = -bird.dir * 0.22 * Math.sin(Math.PI * p) * (1 - p * p);
  }

  function onLoopWrap() {
    if (anim.name === "flap") {
      flapCycles -= 1;
      if (flapCycles <= 0) {
        setAnim("glide", { blend: true, dur: 0.16 });
        glideCycles = 1;
        return true;
      }
    } else if (anim.name === "glide") {
      glideCycles -= 1;
      if (glideCycles <= 0) {
        setAnim("flap", { blend: true, dur: 0.16 });
        flapCycles = 2;
        return true;
      }
    }
    return false;
  }

  function finishOnce() {
    anim.index = anim.frames.length - 1;
    anim.clock = 0;
    if (anim.name === "takeoff") {
      bird.mode = "fly";
      bird.vx = bird.dir * 150;
      bird.vy = -80;
      bird.turnRate = 0;
      flapCycles = 2;
      glideCycles = 0;
      setAnim("flap", { blend: true, dur: 0.14 });
    } else if (anim.name === "land") {
      const t = bird.target;
      // The page may have moved things during the landing: check the spot once more.
      if (t && t.kind !== "logo" && t.kind !== "edge" && !pickSpot(t)) {
        abortLanding();
        return;
      }
      const sy = scrollOffset();
      bird.mode = "rest";
      bird.perch = t;
      bird.target = t;
      bird.lastPerchEl = t && t.el ? t.el : null;
      if (t) bird.cursorY = t.docTop;
      bird.vx = 0;
      bird.vy = 0;
      bird.restCheckAt = -1e4;
      const pt = t ? nodePoint(t) : null;
      if (pt) {
        bird.docX = pt.x;
        bird.docY = sy + pt.y - footDrop();
      }
      if (t && t.kind === "logo") {
        bird.dir = -1;
        bird.lastSide = -1;
      } else if (t) {
        bird.lastSide = sideOfFrac(t.frac);
      }
      bird.goalX = bird.docX;
      bird.goalY = bird.docY;
      bird.tiltTarget = 0;
      setAnim("rest");
    }
  }

  function advanceAnim(dt) {
    if (fade.frame >= 0) {
      fade.t += dt;
      if (fade.t >= fade.dur) fade.frame = -1;
    }
    const beat = anim.name === "flap" || anim.name === "glide" ? bird.flapBoost : 1;
    anim.clock += dt * anim.fps * beat;
    let guard = 0;
    while (anim.clock >= 1 && guard++ < 4) {
      anim.clock -= 1;
      if (anim.index + 1 >= anim.frames.length) {
        if (anim.once) {
          finishOnce();
          return;
        }
        if (onLoopWrap()) return;
        anim.index = 0;
      } else {
        anim.index += 1;
      }
      const from = anim.frames[anim.index - 1 < 0 ? anim.frames.length - 1 : anim.index - 1];
      const to = anim.frames[anim.index];
      const d = FADES[anim.name + ":" + from + ">" + to];
      if (d) {
        fade.frame = from;
        fade.t = 0;
        fade.dur = d;
      }
    }
  }

  /* ---------- drawing ---------- */

  function drawFrame(f, alpha) {
    const sx = (f % COLS) * FRAME;
    const sy = Math.floor(f / COLS) * FRAME;
    const cw = canvas.width;
    const ch = canvas.height;
    const sq = Math.min(cw, ch);
    const dx = (cw - sq) / 2;
    const dy = (ch - sq) / 2;
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, sx, sy, FRAME, FRAME, dx, dy, sq, sq);
    ctx.globalAlpha = 1;
  }

  function drawSprite() {
    if (!spriteReady) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (fade.frame >= 0) {
      drawFrame(fade.frame, 1);
      const k = clamp(fade.t / fade.dur, 0, 1);
      drawFrame(currentFrame(), k);
    } else {
      drawFrame(currentFrame(), 1);
    }
  }

  function smoothVisuals(dt) {
    bird.tilt += (bird.tiltTarget - bird.tilt) * (1 - Math.exp(-dt * 9));
    // The bird is small in the header logo and full size in the page.
    const inLogo = (bird.perch && bird.perch.kind === "logo") ||
      (bird.target && bird.target.kind === "logo");
    const scaleTarget = inLogo ? logoScale() : 1;
    bird.scale += (scaleTarget - bird.scale) * (1 - Math.exp(-dt * 7));
    let targetBob = 0;
    if (bird.mode === "fly" && anim.name === "flap") {
      const ph = (anim.index + anim.clock) / anim.frames.length;
      targetBob = Math.sin(ph * Math.PI * 2) * 1.6;
    }
    bird.bob += (targetBob - bird.bob) * (1 - Math.exp(-dt * 10));
  }

  function render(sy) {
    const tx = bird.docX - sizeW / 2;
    const ty = bird.docY - sy - sizeH / 2 + bird.bob;
    canvas.style.transform =
      "translate3d(" + tx.toFixed(2) + "px, " + ty.toFixed(2) + "px, 0) " +
      "rotate(" + bird.tilt.toFixed(4) + "rad) scaleX(" + bird.dir + ") " +
      "scale(" + bird.scale.toFixed(4) + ")";
    drawSprite();
  }

  function updateDark(now, sy) {
    if (now - bird.darkAt < 140) return;
    bird.darkAt = now;
    let dark = false;
    const stack = document.elementsFromPoint(bird.docX, bird.docY - sy);
    for (const el of stack) {
      if (el === canvas) continue;
      if (el.nodeType === 1 && el.closest) {
        dark = !!el.closest(".is-dark, .section--dark, .site-footer, .ticker");
      }
      break;
    }
    if (dark !== bird.overDark) {
      bird.overDark = dark;
      canvas.classList.toggle("is-on-dark", dark);
    }
  }

  /* ---------- loop ---------- */

  let lastTime = 0;

  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const sy = scrollOffset();
    // Keep the bird's place in the view while the page moves: it flies with
    // the page instead of being left at the top or bottom edge of the view.
    const dsy = sy - bird.lastTickSy;
    bird.lastTickSy = sy;
    const scrollVel = Math.abs(dsy) / dt;
    bird.scrollVel += (scrollVel - bird.scrollVel) * Math.min(1, dt * 14);
    // While the page moves fast, the bird takes only part of the scroll with
    // it: it drifts with the page flow and flaps harder, like flying along
    // with the scroll instead of sliding in place.
    const fast = isFastScroll(now);
    bird.carry = fast ? 0.78 : 1;
    if (dsy) {
      if (bird.mode === "takeoff") bird.takeoffY += dsy * bird.carry;
      else bird.docY += dsy * bird.carry;
    }

    if (bird.mode === "rest") updateRest(now, sy);
    else if (bird.mode === "takeoff") updateTakeoff(sy);
    else if (bird.mode === "fly") updateFlight(dt, now, sy);
    else if (bird.mode === "land") updateLanding(dt, now, sy);

    advanceAnim(dt);
    smoothVisuals(dt);
    updateDark(now, sy);
    render(sy);
  }

  /* ---------- events ---------- */

  window.addEventListener("scroll", () => {
    const y = scrollOffset();
    const dy = y - bird.lastScrollY;
    if (Math.abs(dy) < 0.5) return;
    bird.lastScrollY = y;
    bird.lastScrollAt = performance.now();
    if (Math.abs(dy) >= 1) bird.scrollDir = dy > 0 ? 1 : -1;
    // After the page leaves the top, the logo is free again: coming back to
    // the top brings the bird home to the logo.
    if (!HOME && y > LOGO_TOP + 40) bird.logoDone = false;
  }, { passive: true });

  let resizeRaf = 0;
  window.addEventListener("resize", () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      refreshMetrics();
      remeasurePerch();
    });
  });

  // If the web font arrives late, letter measurements change.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(remeasurePerch);
    if (document.fonts.addEventListener) {
      document.fonts.addEventListener("loadingdone", remeasurePerch);
    }
  }

  /* ---------- start ---------- */

  refreshMetrics();

  sprite.onload = () => {
    spriteReady = true;
    refreshMetrics();
    if (logoMark) document.documentElement.classList.add("has-bird-logo");
    const sy = scrollOffset();
    bird.lastScrollY = sy;
    bird.lastTickSy = sy;
    // Start on the first solid object at the top of the page.
    bird.docX = viewW * 0.62;
    bird.docY = sy - 1e4;
    const first = choose(true, false) || choose(true);
    if (!first || !placeOn(first)) {
      bird.docX = viewW * 0.62;
      bird.docY = sy + viewH * 0.3;
      bird.mode = "fly";
      bird.target = null;
      bird.chooseAt = -1e9;
      flapCycles = 2;
      glideCycles = 0;
      setAnim("flap");
    } else if (first.kind === "logo") {
      bird.scale = logoScale();
    }
    bird.lastScrollAt = -1e4;
    lastTime = performance.now();
    render(sy);
    updateDark(lastTime, sy);
    canvas.classList.add("is-ready");
    requestAnimationFrame(tick);
  };
  sprite.onerror = () => {
    // Fallback: show the resting image if the sheet cannot load.
    canvas.style.background = "url(assets/bird/bird-rest.webp) center / contain no-repeat";
    canvas.classList.add("is-ready");
  };
  sprite.src = SPRITE_URL;
})();
