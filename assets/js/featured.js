/* =========================================================
   MORI STUDIO — featured post
   A landscape board pinned above the hero on the home page.
   It is built on the canvas board (featured.html) and saved
   to the Content sheet, next to the site words.

   Storage in the Content sheet:
     featured.meta       schedule, background, chunk count
     featured.post.0..n  the design, in chunks under the
                         4000 character limit of the sheet
   ========================================================= */

(() => {
  "use strict";

  const CONFIG = window.MORI_CONFIG || {};
  const endpoint = String(CONFIG.endpoint || "");
  const live = Boolean(endpoint);
  const CHUNK = 3600;

  // Logical board sizes. The whole design lives in these pixels and is
  // scaled to fit the page (or the editor) with one transform.
  const STAGES = {
    desktop: { w: 1440, h: 720 },
    mobile: { w: 390, h: 488 }
  };

  const FONTS = {
    inter: '"Inter", "Helvetica Neue", Helvetica, Arial, sans-serif',
    serif: '"Instrument Serif", Georgia, "Times New Roman", serif',
    mono: '"Space Mono", "Courier New", monospace',
    hand: '"Caveat", "Segoe Print", cursive'
  };

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  const newId = () =>
    "e" + Math.random().toString(36).slice(2, 7) + Date.now().toString(36).slice(-3);

  /* -------------------------------------------------------
     Small API client (read only)
     ------------------------------------------------------- */

  const get = async (params) => {
    if (!live) return null;
    const url = new URL(endpoint);
    Object.keys(params || {}).forEach((key) => url.searchParams.set(key, params[key]));
    const response = await fetch(url.toString(), { redirect: "follow", cache: "no-store" });
    if (!response.ok) throw new Error(`The sheet answered ${response.status}.`);
    return response.json();
  };

  /* -------------------------------------------------------
     Video from Drive
     The browser blocks Drive download links for <video>, so the
     clip is fetched through the sheet and played from a blob.
     ------------------------------------------------------- */

  const driveId = (src) => {
    const match = /[?&]id=([A-Za-z0-9_-]{10,})|\/d\/([A-Za-z0-9_-]{10,})/.exec(String(src || ""));
    return match ? match[1] || match[2] || "" : "";
  };

  const blobCache = new Map();
  const videoUrl = (src) => {
    const id = driveId(src);
    if (!live || !id) return Promise.resolve(src);
    if (!blobCache.has(id)) {
      blobCache.set(
        id,
        get({ action: "media", id }).then((data) => {
          if (!data || data.ok === false) throw new Error("The video did not come through.");
          const binary = atob(data.data || "");
          const bytes = new Uint8Array(binary.length);
          for (let index = 0; index < binary.length; index += 1) {
            bytes[index] = binary.charCodeAt(index);
          }
          return URL.createObjectURL(new Blob([bytes], { type: data.mime || "video/mp4" }));
        })
      );
    }
    return blobCache.get(id).catch(() => "");
  };

  /* -------------------------------------------------------
     Save format
     ------------------------------------------------------- */

  const parseStore = (content) => {
    if (!content) return null;
    const metaRaw = content["featured.meta"];
    if (!metaRaw) return null;
    let meta;
    try {
      meta = JSON.parse(metaRaw);
    } catch (error) {
      return null;
    }
    if (!meta || meta.off) return null;

    const count = clamp(Number(meta.chunks) || 0, 0, 200);
    let json = "";
    for (let index = 0; index < count; index += 1) {
      const chunk = content["featured.post." + index];
      if (typeof chunk !== "string") return null;
      json += chunk;
    }

    let body;
    try {
      body = JSON.parse(json || "{}");
    } catch (error) {
      return null;
    }
    if (!body || !Array.isArray(body.els)) return null;

    return {
      v: 1,
      bg: meta.bg || "#0a0a0a",
      start: meta.start || "",
      end: meta.end || "",
      updated: meta.updated || "",
      els: body.els
    };
  };

  const serialize = (post) => {
    const body = JSON.stringify({ els: post.els || [] });
    const chunks = [];
    for (let index = 0; index < body.length; index += CHUNK) {
      chunks.push(body.slice(index, index + CHUNK));
    }
    if (!chunks.length) chunks.push('{"els":[]}');

    const meta = {
      v: 1,
      bg: post.bg || "#0a0a0a",
      start: post.start || "",
      end: post.end || "",
      chunks: chunks.length,
      updated: new Date().toISOString()
    };

    const items = [{ key: "featured.meta", value: JSON.stringify(meta) }];
    chunks.forEach((chunk, index) => {
      items.push({ key: "featured.post." + index, value: chunk });
    });
    return items;
  };

  const isLive = (post, now = new Date()) => {
    if (!post || !Array.isArray(post.els) || !post.els.length) return false;
    const time = now.getTime();
    if (post.start) {
      const start = new Date(post.start).getTime();
      if (!Number.isNaN(start) && time < start) return false;
    }
    if (post.end) {
      const end = new Date(post.end).getTime();
      if (!Number.isNaN(end) && time >= end) return false;
    }
    return true;
  };

  /* -------------------------------------------------------
     Element positions
     Desktop values live on the element. Mobile values live in
     el.m and start as a copy of the desktop design mapped onto
     the smaller board, so the mobile view matches until edited.
     ------------------------------------------------------- */

  const rectOf = (el, mode) => {
    const d = STAGES.desktop;
    const m = STAGES.mobile;
    const sx = m.w / d.w;
    const sy = m.h / d.h;

    if (mode === "desktop") {
      return { x: el.x, y: el.y, w: el.w, h: el.h, size: el.size };
    }
    if (el.m) {
      return { x: el.m.x, y: el.m.y, w: el.m.w, h: el.m.h, size: el.m.size };
    }
    return {
      x: (Number(el.x) || 0) * sx,
      y: (Number(el.y) || 0) * sy,
      w: (Number(el.w) || 0) * sx,
      h: el.h != null ? Number(el.h) * sy : undefined,
      size: el.size != null ? Number(el.size) * sx : undefined
    };
  };

  const seedMobile = (el) => {
    if (el.m) return el.m;
    const rect = rectOf(el, "mobile");
    el.m = { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w) };
    if (rect.h != null) el.m.h = Math.round(rect.h);
    if (rect.size != null) el.m.size = Math.round(rect.size);
    return el.m;
  };

  const applyNode = (node, el, mode) => {
    const rect = rectOf(el, mode);
    const style = node.style;
    style.left = rect.x + "px";
    style.top = rect.y + "px";
    style.width = rect.w + "px";

    if (el.type === "text") {
      style.fontFamily = FONTS[el.font] || FONTS.inter;
      style.fontSize = rect.size + "px";
      style.fontWeight = el.bold ? "700" : "400";
      style.fontStyle = el.italic ? "italic" : "normal";
      style.textAlign = el.align || "left";
      style.color = el.color || "#0a0a0a";
      if (node.textContent !== (el.text || "")) node.textContent = el.text || "";
    } else {
      style.height = rect.h + "px";
    }
  };

  /* -------------------------------------------------------
     Board
     ------------------------------------------------------- */

  const buildBoard = (post, mode, options = {}) => {
    const stage = STAGES[mode] || STAGES.desktop;
    const editing = Boolean(options.editor);

    const board = document.createElement("div");
    board.className = "fp-board is-" + mode;
    board.style.backgroundColor = post.bg || "#0a0a0a";

    const canvas = document.createElement("div");
    canvas.className = "fp-canvas";

    const stageEl = document.createElement("div");
    stageEl.className = "fp-stage";
    stageEl.style.width = stage.w + "px";
    stageEl.style.height = stage.h + "px";

    (post.els || []).forEach((el) => {
      if (!el || !el.type) return;
      let node;

      if (el.type === "text") {
        node = document.createElement("div");
        node.className = "fp-el fp-el--text";
      } else if (el.type === "image") {
        node = document.createElement("div");
        node.className = "fp-el fp-el--image";
        const image = document.createElement("img");
        image.alt = "";
        image.draggable = false;
        image.src = el.src || "";
        image.addEventListener("dragstart", (event) => event.preventDefault());
        node.appendChild(image);
      } else {
        node = document.createElement("div");
        node.className = "fp-el fp-el--video";
        const video = document.createElement("video");
        video.muted = true;
        video.loop = true;
        video.autoplay = true;
        video.preload = "auto";
        video.setAttribute("playsinline", "");
        video.setAttribute("muted", "");
        if (!editing) {
          video.addEventListener("click", () => {
            if (video.paused) video.play().catch(() => {});
            else video.pause();
          });
        }
        node.appendChild(video);
        const src = el.src || "";
        if (src) {
          videoUrl(src).then((url) => {
            if (!url) return;
            video.src = url;
            video.play().catch(() => {});
          });
        }
      }

      node.dataset.fpId = el.id;
      applyNode(node, el, mode);
      stageEl.appendChild(node);
    });

    canvas.appendChild(stageEl);
    board.appendChild(canvas);

    const fit = () => {
      const width = canvas.clientWidth;
      if (!width) return;
      stageEl.style.transform = "scale(" + width / stage.w + ")";
    };

    if ("ResizeObserver" in window) {
      new ResizeObserver(fit).observe(canvas);
    }
    window.requestAnimationFrame(fit);

    return board;
  };

  /* -------------------------------------------------------
     Small starter board (used when there is no saved post)
     ------------------------------------------------------- */

  const template = () => ({
    bg: "#0a0a0a",
    start: "",
    end: "",
    els: [
      {
        id: newId(),
        type: "text",
        x: 120,
        y: 170,
        w: 1200,
        m: { x: 30, y: 132, w: 330, size: 46 },
        text: "A note from the studio",
        font: "serif",
        size: 132,
        color: "#ece8e4",
        bold: false,
        italic: true,
        align: "left"
      },
      {
        id: newId(),
        type: "text",
        x: 126,
        y: 408,
        w: 900,
        m: { x: 32, y: 252, w: 326, size: 16 },
        text: "Double-click to write. Add a photo or a video from the toolbar.",
        font: "inter",
        size: 40,
        color: "#b9b2aa",
        bold: false,
        italic: false,
        align: "left"
      }
    ]
  });

  /* -------------------------------------------------------
     Live page: insert the post above the hero
     ------------------------------------------------------- */

  const bootLive = () => {
    const mount = document.querySelector("[data-featured-mount]");
    if (!mount || !live) return;

    const media = window.matchMedia("(max-width: 760px)");
    let post = null;
    let shownKey = "";

    const render = () => {
      const now = new Date();
      if (!post || !isLive(post, now)) {
        if (shownKey) {
          mount.innerHTML = "";
          mount.classList.remove("has-post");
          shownKey = "";
        }
        return;
      }

      const mode = media.matches ? "mobile" : "desktop";
      const key = (post.updated || "") + ":" + mode;
      if (key === shownKey) return;

      const section = document.createElement("section");
      section.className = "featured";
      section.id = "featuredPost";
      section.setAttribute("aria-label", "Featured post");
      section.appendChild(buildBoard(post, mode));

      mount.innerHTML = "";
      mount.appendChild(section);
      mount.classList.add("has-post");
      shownKey = key;
    };

    const load = async () => {
      try {
        const data = await get({ action: "content" });
        if (data && data.ok !== false) post = parseStore(data.content || {});
      } catch (error) {
        /* Keep what is on screen. */
      }
      render();
    };

    media.addEventListener("change", render);
    load();
    window.setInterval(render, 20000);
    window.setInterval(load, 120000);
  };

  window.MoriFeatured = {
    STAGES,
    FONTS,
    driveId,
    rectOf,
    seedMobile,
    applyNode,
    buildBoard,
    parseStore,
    serialize,
    isLive,
    template,
    newId,
    clamp
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootLive);
  } else {
    bootLive();
  }
})();
