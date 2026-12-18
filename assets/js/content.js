/* =========================================================
   MORI STUDIO — site content
   The words and photos live in the Content tab of the sheet.
   This file puts them on the page.

   To edit: open index.html?edit=1 (or press "edit the site"
   on studio-admin.html), type the desk key, then click any
   text or photo on the page.
   ========================================================= */

(() => {
  "use strict";

  const CONFIG = window.MORI_CONFIG || {};
  const endpoint = String(CONFIG.endpoint || "");
  const live = Boolean(endpoint);
  const Auth = window.MoriAuth || null;
  const EDIT_FLAG = new URLSearchParams(window.location.search).has("edit");

  const $ = (selector, context = document) => context.querySelector(selector);
  const $$ = (selector, context = document) => Array.from(context.querySelectorAll(selector));

  const escapeHtml = (value) =>
    String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[character]));

  const api = async (params, payload) => {
    if (!live) return null;
    if (payload) {
      // Signed-in writes carry the short-lived session token and a client id.
      const body = Object.assign(
        { cid: Auth ? Auth.cid() : "", token: Auth ? Auth.token() : "" },
        payload
      );
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(body),
        redirect: "follow"
      });
      if (!response.ok) throw new Error(`The sheet answered ${response.status}.`);
      return response.json();
    }
    if (params && params.action === "content") { params = Object.assign({}, params); params.v = "site"; }
    const url = new URL(endpoint);
    Object.keys(params || {}).forEach((key) => url.searchParams.set(key, params[key]));
    const response = await fetch(url.toString(), { redirect: "follow", cache: "no-store" });
    if (!response.ok) throw new Error(`The sheet answered ${response.status}.`);
    return response.json();
  };

  /* -------------------------------------------------------
     Put saved content on the page
     ------------------------------------------------------- */

  const applied = {};
  const save = (key, value) => {
    applied[key] = String(value == null ? "" : value);
  };

  const setText = (element, value) => {
    if (!value) return;
    element.innerHTML = escapeHtml(value).replace(/\n/g, "<br>");
  };

  // A saved value is a photo URL, or a video URL with a "video:" prefix so the
  // page builds a video player instead of an image.
  const VIDEO_PREFIX = "video:";
  const splitValue = (value) => {
    const text = String(value || "");
    return text.indexOf(VIDEO_PREFIX) === 0
      ? { src: text.slice(VIDEO_PREFIX.length), video: true }
      : { src: text, video: false };
  };

  // The browser blocks Drive download links for video (ORB), so a Drive clip
  // is fetched through the sheet and played from a blob link.
  const driveId = (src) => {
    const match = /[?&]id=([A-Za-z0-9_-]{10,})/.exec(String(src || ""));
    return match ? match[1] : "";
  };

  const blobLinks = new Map();
  const blobLink = (id) => {
    if (!blobLinks.has(id)) {
      blobLinks.set(
        id,
        api({ action: "media", id }).then((data) => {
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
    return blobLinks.get(id);
  };

  const setVideoSrc = (video, src) => {
    const id = driveId(src);
    if (!live || !id) {
      video.src = src;
      return Promise.resolve();
    }
    video.dataset.stream = id;
    return blobLink(id)
      .then((link) => {
        if (video.dataset.stream === id) video.src = link;
      })
      .catch(() => {
        /* Leave the frame empty if the clip does not load. */
      });
  };

  // A Drive clip is a large download, so it waits for a click or Enter.
  const armVideo = (video, src) => {
    video.removeAttribute("src");
    video.preload = "none";
    video.controls = false;
    video.tabIndex = 0;
    video.setAttribute("role", "button");
    if (!video.getAttribute("aria-label")) video.setAttribute("aria-label", "Play video");
    video.dataset.pendingSrc = src;
    const play = () => {
      if (!video.dataset.pendingSrc) return;
      const pending = video.dataset.pendingSrc;
      delete video.dataset.pendingSrc;
      video.removeAttribute("role");
      video.removeAttribute("tabindex");
      setVideoSrc(video, pending).then(() => {
        video.controls = true;
        const attempt = video.play();
        if (attempt && typeof attempt.catch === "function") attempt.catch(() => {});
      });
    };
    video.addEventListener("click", play);
    video.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        play();
      }
    });
  };

  const mediaOf = (holder) =>
    holder.tagName === "IMG" || holder.tagName === "VIDEO"
      ? holder
      : $("img, video", holder);

  const buildVideo = (src, className, photoKey) => {
    const video = document.createElement("video");
    video.className = [className || "", "archive-video"].join(" ").trim();
    video.muted = true;
    video.loop = true;
    video.preload = "none";
    video.setAttribute("playsinline", "");
    if (photoKey) video.dataset.photo = photoKey;
    if (live && driveId(src)) armVideo(video, src);
    else {
      video.src = src;
      video.controls = true;
    }
    return video;
  };

  const buildImage = (src, className, photoKey) => {
    const image = document.createElement("img");
    image.className = String(className || "").replace(/\s*archive-video\b/g, "").trim();
    image.src = src;
    if (photoKey) image.dataset.photo = photoKey;
    return image;
  };

  const applyMedia = (holder, value) => {
    const media = mediaOf(holder);
    if (!media || !value) return;

    const { src, video } = splitValue(value);
    const isVideo = media.tagName === "VIDEO";

    // A photo built from <picture> sources must lose them when the studio
    // swaps in a Drive upload (the Drive URL has no 480/960 variants).
    const picture = media.parentElement && media.parentElement.tagName === "PICTURE" ? media.parentElement : null;

    if (video !== isVideo) {
      const next = video
        ? buildVideo(src, media.className, media.dataset.photo)
        : buildImage(src, media.className, media.dataset.photo);
      (picture || media).replaceWith(next);
      // A video plays in place, so its frame must not open the photo viewer.
      const frame = video ? next.closest("[data-lightbox]") : null;
      if (frame) {
        frame.removeAttribute("data-lightbox");
        frame.classList.remove("is-zoomable");
      }
      return;
    }

    if (isVideo) {
      if (live && driveId(src)) armVideo(media, src);
      else {
        media.preload = "none";
        media.controls = true;
        setVideoSrc(media, src);
      }
    } else media.src = src;
    if (!isVideo) {
      if (picture) $$("source", picture).forEach((source) => source.remove());
      media.removeAttribute("srcset");
      media.removeAttribute("data-full");
    }
    const frame = media.closest("[data-lightbox]");
    if (frame) frame.dataset.full = src;
  };

  const applyContent = (content) => {
    let changed = 0;

    $$("[data-edit]").forEach((element) => {
      const key = element.dataset.edit;
      if (!key || !content[key]) return;
      setText(element, content[key]);
      save(key, content[key]);
      changed += 1;
    });

    $$("[data-photo]").forEach((element) => {
      const key = element.dataset.photo;
      if (!key || !content[key] || !mediaOf(element)) return;
      applyMedia(element, content[key]);
      save(key, content[key]);
      changed += 1;
    });

    if (changed) {
      // The bird measures the headings, so measure again after the new words.
      window.dispatchEvent(new Event("resize"));
      window.setTimeout(() => window.dispatchEvent(new Event("resize")), 320);
    }
  };

  /* -------------------------------------------------------
     Photos the studio added, shown in the archive
     ------------------------------------------------------- */

  const addArchiveItems = (items) => {
    const grid = document.getElementById("archiveGrid");
    if (!grid || !items || !items.length) return;

    // The sheet sends the newest item first; insert from the last one so the
    // newest stays on top.
    items
      .slice()
      .reverse()
      .forEach((item, index) => {
      if (!item.src) return;

      const { src, video } = splitValue(item.src);
      const label = item.caption || "Mori Studio";
      const figure = document.createElement("figure");
      figure.className = "archive-item print";
      figure.dataset.group = "new";
      figure.innerHTML =
        (video
          ? `<div class="print__frame">` +
            `<video class="archive-video" muted loop playsinline` +
            ` preload="none" aria-label="Video: ${escapeHtml(label)}"></video></div>`
          : `<button class="print__frame is-zoomable" type="button" data-lightbox aria-haspopup="dialog"` +
            ` data-full="${escapeHtml(src)}" data-caption="${escapeHtml(label)}"` +
            ` data-meta="Recently added / ${String(index + 1).padStart(3, "0")}"` +
            ` aria-label="Open photograph, ${escapeHtml(label)}, full size">` +
            `<img src="${escapeHtml(src)}" alt="${escapeHtml(label)}"` +
            ` loading="lazy" decoding="async" class="is-loaded"></button>`) +
        `<figcaption class="print__cap"><span>${escapeHtml(label)}</span>` +
        `<span class="cap-right">${escapeHtml(item.created || "")}</span></figcaption>`;

      const clip = figure.querySelector("video");
      if (clip) {
        if (live && driveId(src)) armVideo(clip, src);
        else {
          clip.controls = true;
          clip.src = src;
        }
      }

      grid.insertBefore(figure, grid.firstChild);
    });

    const all = $('[data-filter="all"] .filter__count');
    if (all) {
      const total = $$(".archive-item").length;
      all.textContent = String(total);
      const counter = document.getElementById("archiveCount");
      if (counter) counter.textContent = `${total} photograph${total === 1 ? "" : "s"} and video${total === 1 ? "" : "s"}`;
    }

    // Let the archive page show the new items (with its page limit).
    if (window.MoriArchive && typeof window.MoriArchive.reload === "function") {
      window.MoriArchive.reload();
    }
  };

  const loadContent = async () => {
    if (!live) return;
    try {
      const data = await api({ action: "content" });
      if (!data || data.ok === false) return;
      applyContent(data.content || {});
      addArchiveItems(data.archive);
    } catch (error) {
      /* The site keeps the words and photos in the files. */
    }
  };

  /* -------------------------------------------------------
     Edit mode
     ------------------------------------------------------- */

  const startEditor = () => {
    const body = document.body;
    const pending = new Map();
    let editing = false;
    let currentMedia = null;

    const bar = document.createElement("div");
    bar.className = "edit-bar";
    bar.innerHTML =
      `<div class="edit-bar__text">` +
      `<span class="edit-bar__dot" aria-hidden="true"></span>` +
      `<p class="edit-bar__label">Editing the site</p>` +
      `<p class="edit-bar__hint">Click any text to change it. Click a photo or a video to replace it.</p>` +
      `</div>` +
      `<div class="edit-bar__actions">` +
      `<a class="edit-btn" href="featured.html">featured post</a>` +
      `<button type="button" class="edit-btn" id="editSave">save changes</button>` +
      `<button type="button" class="edit-btn" id="editUndo">discard</button>` +
      `<button type="button" class="edit-btn edit-btn--quiet" id="editExit">done</button>` +
      `</div>` +
      `<p class="edit-bar__status" id="editStatus" role="status" aria-live="polite"></p>`;

    const lock = document.createElement("div");
    lock.className = "edit-lock";
    lock.hidden = true;
    lock.innerHTML =
      `<p class="label">This page is locked</p>` +
      `<p class="edit-lock__copy">Type your desk key to edit the site.</p>` +
      `<form class="edit-lock__form" id="editKeyForm">` +
      `<input id="editKeyInput" type="password" autocomplete="current-password" placeholder="desk key" aria-label="Desk key">` +
      `<button type="submit" class="edit-btn">open</button>` +
      `</form>` +
      `<p class="edit-lock__msg" id="editLockMsg"></p>`;

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "image/*,video/*";
    fileInput.hidden = true;

    body.append(bar, lock, fileInput);
    body.classList.add("edit-is-on");

    const statusBox = document.getElementById("editStatus");
    const lockBox = document.getElementById("editLockMsg");
    const saveButton = document.getElementById("editSave");
    const undoButton = document.getElementById("editUndo");
    const exitButton = document.getElementById("editExit");
    const keyForm = document.getElementById("editKeyForm");
    const keyInput = document.getElementById("editKeyInput");

    const setStatus = (text, tone = "") => {
      if (!statusBox) return;
      statusBox.textContent = text;
      statusBox.dataset.tone = tone;
    };

    const markDirty = (key, value) => {
      pending.set(key, value);
      const count = pending.size;
      setStatus(`${count} change${count === 1 ? "" : "s"} not saved yet.`);
    };

    const enable = () => {
      editing = true;
      body.classList.add("edit-is-on", "edit-is-open");
      body.classList.remove("edit-is-locked");
      $$("[data-edit]").forEach((element) => {
        element.setAttribute("contenteditable", "true");
        element.setAttribute("spellcheck", "false");
        element.setAttribute("role", "textbox");
        element.setAttribute("aria-label", `Edit: ${element.dataset.edit}`);
      });
      $$("[data-photo]").forEach((element) => {
        mediaOf(element)?.classList.add("edit-photo");
      });
      setStatus("Click a text, a photo or a video to change it.", "ok");
    };

    const lockAgain = (message) => {
      editing = false;
      body.classList.remove("edit-is-open");
      body.classList.add("edit-is-locked");
      $$("[data-edit]").forEach((element) => element.removeAttribute("contenteditable"));
      lock.hidden = false;
      if (lockBox) lockBox.textContent = message || "";
      if (keyInput) {
        keyInput.value = "";
        keyInput.focus();
      }
    };

    const open = async () => {
      if (!live) {
        lock.hidden = true;
        enable();
        setStatus("Preview only: add the sheet endpoint in config.js to save.", "error");
        return;
      }

      // The session token is checked by the server on the first save.
      if (Auth && Auth.token()) {
        lock.hidden = true;
        enable();
        return;
      }
      lockAgain();
    };

    const handleLocked = (data) => {
      if (Auth && Auth.isUnauthorized(data)) {
        Auth.clear();
        lockAgain("Your session ended. Enter the desk key to open it again.");
        return true;
      }
      return false;
    };

    /* Text */
    document.addEventListener("input", (event) => {
      if (!editing) return;
      const element = event.target.closest("[data-edit]");
      if (!element) return;
      markDirty(element.dataset.edit, element.innerText.replace(/\n{3,}/g, "\n\n").trim());
    });

    /* Photos */
    document.addEventListener(
      "click",
      (event) => {
        if (!editing) return;
        const holder = event.target.closest("[data-photo]");
        if (!holder) return;
        const media = mediaOf(holder);
        if (!media) return;
        event.preventDefault();
        event.stopPropagation();
        currentMedia = media;
        fileInput.value = "";
        fileInput.click();
      },
      true
    );

    const shrink = (file) =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const image = new Image();
          image.onload = () => {
            const max = 1280;
            const scale = Math.min(1, max / Math.max(image.width, image.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(image.width * scale);
            canvas.height = Math.round(image.height * scale);
            canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
            const base = (file.name || "photo").replace(/\.[^.]+$/, "");
            // WebP is smaller than JPEG at the same look. Old browsers
            // answer with a PNG, so use JPEG there instead.
            let data = canvas.toDataURL("image/webp", 0.82);
            let ext = "webp";
            let mime = "image/webp";
            if (data.indexOf("data:image/webp") !== 0) {
              data = canvas.toDataURL("image/jpeg", 0.86);
              ext = "jpg";
              mime = "image/jpeg";
            }
            resolve({ data: data, name: base + "." + ext, mime: mime });
          };
          image.onerror = () => reject(new Error("That file is not a photo."));
          image.src = reader.result;
        };
        reader.onerror = () => reject(new Error("That file did not read."));
        reader.readAsDataURL(file);
      });

    const readFile = (file) =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("That file did not read."));
        reader.readAsDataURL(file);
      });

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      const media = currentMedia;
      if (!file || !media) return;

      const video = /^video\//.test(file.type);
      if (!video && !/^image\//.test(file.type)) {
        return setStatus("Please choose a photo or a video file.", "error");
      }
      if (video && file.size > 11 * 1024 * 1024) {
        return setStatus("That video is larger than 11 MB. Please use a shorter clip.", "error");
      }

      const holder = media.closest("[data-photo]") || media;
      const key = holder.dataset.photo;
      const before = media.tagName === "VIDEO" ? VIDEO_PREFIX + media.src : media.src;
      const baseName = (file.name || "media").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();

      setStatus(video ? "Sending the video to the sheet…" : "Sending the photo to the sheet…");
      body.classList.add("edit-is-busy");

      try {
        let upload;
        if (video) {
          upload = { name: baseName + ".mp4", mime: file.type || "video/mp4", data: await readFile(file) };
        } else {
          const shrunk = await shrink(file);
          upload = { name: shrunk.name, mime: shrunk.mime, data: shrunk.data };
        }

        const data = await api(null, {
          action: "upload",
          name: upload.name,
          mime: upload.mime,
          data: upload.data,
          archive: true,
          caption: baseName || "Mori Studio"
        });
        if (handleLocked(data)) {
          applyMedia(holder, before);
          return;
        }
        if (!data || data.ok === false) throw new Error((data && data.error) || "The sheet did not answer.");

        const value = video ? VIDEO_PREFIX + data.src : data.src;
        applyMedia(holder, value);

        if (key) pending.set(key, value);
        save(key, value);
        setStatus(
          `${video ? "Video" : "Photo"} added. Press save changes to keep it on the site.`,
          "ok"
        );
      } catch (error) {
        applyMedia(holder, before);
        setStatus(error.message || "That file did not go through. Try again.", "error");
      } finally {
        body.classList.remove("edit-is-busy");
      }
    });

    /* Save */
    saveButton.addEventListener("click", async () => {
      if (!pending.size) return setStatus("Nothing to save yet.");
      if (!live) return setStatus("No sheet endpoint. Nothing can be saved.", "error");

      saveButton.disabled = true;
      setStatus("Saving…");

      try {
        const items = Array.from(pending.entries()).map(([key, value]) => ({ key, value }));
        const data = await api(null, { action: "saveContent", items });
        if (handleLocked(data)) return;
        if (!data || data.ok === false) throw new Error((data && data.error) || "The sheet did not answer.");
        pending.clear();
        setStatus(
          data.saved
            ? `Saved ${data.saved} change${data.saved === 1 ? "" : "s"}. The site is updated.`
            : "Nothing was saved. Try again.",
          data.saved ? "ok" : "error"
        );
      } catch (error) {
        setStatus(error.message || "Could not save. Try again.", "error");
      } finally {
        saveButton.disabled = false;
      }
    });

    undoButton.addEventListener("click", () => {
      if (pending.size && !window.confirm("Discard the changes you have not saved?")) return;
      window.location.reload();
    });

    exitButton.addEventListener("click", () => {
      if (pending.size && !window.confirm("You have changes not saved. Leave without saving?")) return;
      const url = new URL(window.location.href);
      url.searchParams.delete("edit");
      window.location.href = url.toString();
    });

    keyForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = (keyInput.value || "").trim();
      if (!value || !Auth) return;
      if (lockBox) lockBox.textContent = "Checking the desk key…";
      const result = await Auth.login(value);
      if (!result.ok) {
        lockAgain(result.code === "network" ? result.error : "Not allowed.");
        return;
      }
      keyInput.value = "";
      open();
    });

    open();
  };

  loadContent().then(() => {
    if (EDIT_FLAG) startEditor();
  });
})();
