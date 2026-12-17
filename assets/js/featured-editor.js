/* =========================================================
   MORI STUDIO — featured post canvas editor
   Builds the landscape board that sits above the hero on the
   home page. Desktop and mobile layouts are edited separately.
   Saved to the Content sheet with the same desk key as the site.
   ========================================================= */

(() => {
  "use strict";

  const MF = window.MoriFeatured;
  const CONFIG = window.MORI_CONFIG || {};
  const endpoint = String(CONFIG.endpoint || "");
  const KEY_STORE = "mori.deskKey.v1";

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));

  /* -------------------------------------------------------
     Desk key (kept for this browser tab, shared with the site editor)
     ------------------------------------------------------- */

  const keyStore = {
    get() {
      try {
        return window.sessionStorage.getItem(KEY_STORE) || "";
      } catch (error) {
        return "";
      }
    },
    set(value) {
      try {
        window.sessionStorage.setItem(KEY_STORE, value);
      } catch (error) {
        /* private mode */
      }
    },
    clear() {
      try {
        window.sessionStorage.removeItem(KEY_STORE);
      } catch (error) {
        /* nothing to clear */
      }
    }
  };

  const api = async (params, payload) => {
    if (!endpoint) return null;
    if (payload) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
        redirect: "follow"
      });
      if (!response.ok) throw new Error(`The sheet answered ${response.status}.`);
      return response.json();
    }
    const url = new URL(endpoint);
    Object.keys(params || {}).forEach((key) => url.searchParams.set(key, params[key]));
    const response = await fetch(url.toString(), { redirect: "follow", cache: "no-store" });
    if (!response.ok) throw new Error(`The sheet answered ${response.status}.`);
    return response.json();
  };

  const checkKey = async (key) => {
    if (!endpoint) return false;
    try {
      const data = await api({ action: "check", key });
      return Boolean(data && data.ok);
    } catch (error) {
      return false;
    }
  };

  /* -------------------------------------------------------
     Elements
     ------------------------------------------------------- */

  const admin = $("#fpAdmin");
  const lock = $("#fpLock");
  const lockForm = $("#fpKeyForm");
  const keyInput = $("#fpKeyInput");
  const lockMsg = $("#fpLockMsg");
  const body = $("#fpBody");

  const modeButtons = $$("[data-fp-mode]");
  const startInput = $("#fpStart");
  const endInput = $("#fpEnd");
  const stateChip = $("#fpState");
  const dirtyFlag = $("#fpDirty");
  const removeBtn = $("#fpRemove");
  const saveBtn = $("#fpSave");
  const message = $("#fpMessage");

  const addTextBtn = $("#fpAddText");
  const addImageBtn = $("#fpAddImage");
  const addVideoBtn = $("#fpAddVideo");
  const bgInput = $("#fpBg");
  const backBtn = $("#fpBack");
  const frontBtn = $("#fpFront");
  const deleteBtn = $("#fpDelete");

  const stageArea = $("#fpStageArea");
  const frame = $("#fpFrame");
  const hint = $(".fp-hint");

  const panelEmpty = $("#fpPanelEmpty");
  const panelBody = $("#fpPanelBody");
  const textFields = $("#fpTextFields");
  const mediaFields = $("#fpMediaFields");

  const textInput = $("#fpText");
  const fontInput = $("#fpFont");
  const sizeInput = $("#fpSize");
  const boldBtn = $("#fpBold");
  const italicBtn = $("#fpItalic");
  const colorInput = $("#fpColor");
  const alignButtons = $$("[data-fp-align]");
  const replaceBtn = $("#fpReplace");
  const mediaNote = $("#fpMediaNote");

  const fileInput = $("#fpFile");

  /* -------------------------------------------------------
     State
     ------------------------------------------------------- */

  let post = null;
  let mode = "desktop";
  let selectedId = null;
  let editingId = null;
  let published = false;
  let dirty = false;
  let saving = false;
  let scale = 1;
  let board = null;
  let handleEl = null;
  let uploadTarget = "";
  let savedIds = [];
  let savedChunks = 0;

  /* Files and sheet rows from the last saved post, so replaced or
     ended posts can be removed and Drive does not fill up. */

  const mediaIdsOf = (els) => {
    const ids = [];
    (els || []).forEach((el) => {
      if (!el || el.type === "text" || !el.src) return;
      const id = MF.driveId(el.src);
      if (id && ids.indexOf(id) === -1) ids.push(id);
    });
    return ids;
  };

  const blankChunks = (from, count) => {
    const items = [];
    for (let index = from; index < count; index += 1) {
      items.push({ key: "featured.post." + index, value: "" });
    }
    return items;
  };

  const deleteFiles = async (ids) => {
    if (!ids.length) return;
    try {
      await api(null, { action: "deleteMedia", key: keyStore.get(), ids });
    } catch (error) {
      /* The post is saved. A leftover file is not worth an error. */
    }
  };

  const findEl = (id) => (post ? post.els.find((el) => el.id === id) : null);
  const nodeOf = (id) =>
    board ? board.querySelector('[data-fp-id="' + String(id).replace(/"/g, '\\"') + '"]') : null;
  const selectedEl = () => (selectedId ? findEl(selectedId) : null);
  const selectedText = () => {
    const el = selectedEl();
    return el && el.type === "text" ? el : null;
  };

  const setMessage = (text, tone = "") => {
    message.textContent = text || "";
    message.dataset.tone = tone;
  };

  const markDirty = () => {
    if (dirty) return;
    dirty = true;
    dirtyFlag.hidden = false;
  };

  const isLightColor = (hex) => {
    const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!match) return false;
    const number = parseInt(match[1], 16);
    const r = (number >> 16) & 255;
    const g = (number >> 8) & 255;
    const b = number & 255;
    return 0.299 * r + 0.587 * g + 0.114 * b > 150;
  };

  const fmtWhen = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
  };

  /* -------------------------------------------------------
     Layout
     ------------------------------------------------------- */

  const layout = () => {
    if (!board) return;
    const styles = getComputedStyle(stageArea);
    const padX = parseFloat(styles.paddingLeft) + parseFloat(styles.paddingRight);
    const padY = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
    const hintSpace = (hint ? hint.offsetHeight : 16) + 10;
    const frameX = mode === "mobile" ? 20 : 0;
    const frameY = mode === "mobile" ? 24 : 0;
    const availW = Math.max(180, stageArea.clientWidth - padX - frameX);
    const availH = Math.max(150, stageArea.clientHeight - padY - hintSpace - frameY);
    const stage = MF.STAGES[mode];
    const maxScale = mode === "mobile" ? 1.5 : 1;
    scale = Math.max(0.08, Math.min(availW / stage.w, availH / stage.h, maxScale));
    board.style.width = Math.round(stage.w * scale) + "px";
    board.style.height = Math.round(stage.h * scale) + "px";
  };

  if ("ResizeObserver" in window) {
    new ResizeObserver(() => layout()).observe(stageArea);
  }
  window.addEventListener("resize", layout);

  /* -------------------------------------------------------
     Selection
     ------------------------------------------------------- */

  const placeHandle = (node) => {
    if (!handleEl || !node) return;
    handleEl.style.left = node.offsetLeft + node.offsetWidth + "px";
    handleEl.style.top = node.offsetTop + node.offsetHeight + "px";
  };

  const drawSelection = () => {
    if (!board) return;
    board.querySelectorAll(".fp-el.is-selected").forEach((node) => node.classList.remove("is-selected"));
    if (handleEl && handleEl.parentNode) handleEl.remove();
    handleEl = null;

    const el = selectedEl();
    const node = el ? nodeOf(el.id) : null;
    if (!el || !node) {
      selectedId = null;
      updatePanel();
      return;
    }

    node.classList.add("is-selected");
    const stageEl = board.querySelector(".fp-stage");
    if (stageEl) {
      handleEl = document.createElement("span");
      handleEl.className = "fp-handle";
      handleEl.dataset.fpHandle = "1";
      handleEl.setAttribute("aria-hidden", "true");
      stageEl.appendChild(handleEl);
      placeHandle(node);
    }
    updatePanel();
  };

  const select = (id) => {
    if (selectedId === id) {
      drawSelection();
      return;
    }
    selectedId = id;
    drawSelection();
  };

  const updatePanel = () => {
    const el = selectedEl();
    panelEmpty.hidden = Boolean(el);
    panelBody.hidden = !el;

    const index = el ? post.els.indexOf(el) : -1;
    deleteBtn.disabled = !el;
    backBtn.disabled = !el || index <= 0;
    frontBtn.disabled = !el || index >= post.els.length - 1;

    if (!el) return;

    const isText = el.type === "text";
    textFields.hidden = !isText;
    mediaFields.hidden = isText;

    if (isText) {
      if (document.activeElement !== textInput) textInput.value = el.text || "";
      fontInput.value = el.font || "inter";
      const rect = MF.rectOf(el, mode);
      if (document.activeElement !== sizeInput) sizeInput.value = Math.round(rect.size || 16);
      boldBtn.classList.toggle("is-active", Boolean(el.bold));
      boldBtn.setAttribute("aria-pressed", String(Boolean(el.bold)));
      italicBtn.classList.toggle("is-active", Boolean(el.italic));
      italicBtn.setAttribute("aria-pressed", String(Boolean(el.italic)));
      colorInput.value = el.color || "#0a0a0a";
      alignButtons.forEach((button) => {
        const active = (el.align || "left") === button.dataset.fpAlign;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      });
    } else {
      replaceBtn.textContent = el.type === "video" ? "replace video" : "replace photo";
      mediaNote.textContent =
        el.type === "video"
          ? "The clip plays muted and loops. Drag the blue corner to change the frame."
          : "The photo fills its frame and crops to fit. Drag the blue corner to change the frame.";
    }
  };

  /* -------------------------------------------------------
     Render
     ------------------------------------------------------- */

  const render = () => {
    if (!post) return;
    frame.classList.toggle("is-mobile", mode === "mobile");
    board = MF.buildBoard({ bg: post.bg, els: post.els }, mode, { editor: true });
    frame.innerHTML = "";
    frame.appendChild(board);

    board.addEventListener("pointerdown", onBoardPointerDown);
    board.addEventListener("dblclick", onBoardDoubleClick);
    board.addEventListener("input", onBoardInput);
    board.addEventListener("focusout", onBoardFocusOut);
    board.addEventListener("keydown", onBoardKeyDown);

    layout();
    drawSelection();
  };

  /* -------------------------------------------------------
     Drag, resize, text editing on the board
     ------------------------------------------------------- */

  const writeRect = (el, targetMode, patch) => {
    const round = (value) => Math.round(value);
    const target = targetMode === "desktop" ? el : MF.seedMobile(el);
    if (patch.x != null) target.x = round(patch.x);
    if (patch.y != null) target.y = round(patch.y);
    if (patch.w != null) target.w = round(patch.w);
    if (patch.h != null) target.h = round(patch.h);
  };

  function onBoardPointerDown(event) {
    if (!board) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    if (editingId) {
      const editingNode = nodeOf(editingId);
      if (editingNode && editingNode.contains(event.target)) return;
      endEditing();
      return;
    }

    const handleTarget = event.target.closest("[data-fp-handle]");
    const node = event.target.closest(".fp-el");
    if (!handleTarget && !node) {
      select(null);
      return;
    }

    const id = handleTarget ? selectedId : node.dataset.fpId;
    const el = findEl(id);
    if (!el) return;

    if (selectedId !== id) select(id);
    const target = nodeOf(id);
    if (!target) return;

    const resizing = Boolean(handleTarget);
    const startRect = Object.assign({}, MF.rectOf(el, mode));
    const stage = MF.STAGES[mode];
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;

    const onMove = (ev) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 0.6) return;
      moved = true;

      if (resizing) {
        let width = Math.max(el.type === "text" ? 40 : 30, startRect.w + dx);
        width = Math.min(width, stage.w - startRect.x);
        let height;
        if (el.type !== "text") {
          height = Math.max(24, (startRect.h || 24) + dy);
          height = Math.min(height, stage.h - startRect.y);
        }
        writeRect(el, mode, { w: width, h: height });
        target.style.width = width + "px";
        if (height != null) target.style.height = height + "px";
      } else {
        let x = startRect.x + dx;
        let y = startRect.y + dy;
        x = MF.clamp(x, -startRect.w * 0.4, stage.w - 24);
        y = MF.clamp(y, 0, stage.h - 12);
        writeRect(el, mode, { x, y });
        target.style.left = x + "px";
        target.style.top = y + "px";
      }
      placeHandle(target);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (moved) {
        markDirty();
        updatePanel();
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  const startEditing = (id) => {
    if (editingId && editingId !== id) endEditing();
    const el = findEl(id);
    const node = nodeOf(id);
    if (!el || el.type !== "text" || !node) return;

    editingId = id;
    if (selectedId !== id) {
      selectedId = id;
      drawSelection();
    }
    const editNode = nodeOf(id);
    if (!editNode) return;

    editNode.setAttribute("contenteditable", "true");
    editNode.setAttribute("spellcheck", "false");
    editNode.classList.add("is-editing");
    editNode.focus();
    const range = document.createRange();
    range.selectNodeContents(editNode);
    range.collapse(false);
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    placeHandle(editNode);
    updatePanel();
  };

  const endEditing = () => {
    if (!editingId) return;
    const id = editingId;
    editingId = null;
    const el = findEl(id);
    const node = nodeOf(id);
    if (el && node) {
      el.text = (node.innerText || "").replace(/\u00a0/g, " ").replace(/\n+$/, "");
      markDirty();
    }
    render();
  };

  function onBoardDoubleClick(event) {
    const node = event.target.closest(".fp-el");
    if (!node) return;
    const el = findEl(node.dataset.fpId);
    if (!el || el.type !== "text") return;
    event.preventDefault();
    startEditing(el.id);
  }

  function onBoardInput(event) {
    if (!editingId) return;
    const node = event.target.closest && event.target.closest(".fp-el");
    if (!node || node.dataset.fpId !== editingId) return;
    const el = findEl(editingId);
    if (!el) return;
    el.text = (node.innerText || "").replace(/\u00a0/g, " ").replace(/\n+$/, "");
    if (document.activeElement !== textInput) textInput.value = el.text;
    placeHandle(node);
    markDirty();
  }

  function onBoardFocusOut(event) {
    if (!editingId) return;
    const node = event.target.closest && event.target.closest(".fp-el");
    if (node && node.dataset.fpId === editingId) endEditing();
  }

  function onBoardKeyDown(event) {
    if (event.key === "Escape" && editingId) {
      event.preventDefault();
      endEditing();
    }
  }

  /* -------------------------------------------------------
     Panel fields
     ------------------------------------------------------- */

  textInput.addEventListener("input", () => {
    const el = selectedText();
    if (!el || editingId === el.id) return;
    el.text = textInput.value;
    const node = nodeOf(el.id);
    if (node) {
      node.textContent = el.text;
      placeHandle(node);
    }
    markDirty();
  });

  fontInput.addEventListener("change", () => {
    const el = selectedText();
    if (!el) return;
    el.font = fontInput.value;
    const node = nodeOf(el.id);
    if (node) {
      node.style.fontFamily = MF.FONTS[el.font] || MF.FONTS.inter;
      placeHandle(node);
    }
    markDirty();
  });

  sizeInput.addEventListener("input", () => {
    const el = selectedText();
    if (!el) return;
    const value = Number(sizeInput.value);
    if (!Number.isFinite(value)) return;
    const size = MF.clamp(value, 6, 420);
    if (mode === "desktop") el.size = size;
    else MF.seedMobile(el).size = size;
    const node = nodeOf(el.id);
    if (node) {
      node.style.fontSize = size + "px";
      placeHandle(node);
    }
    markDirty();
  });

  boldBtn.addEventListener("click", () => {
    const el = selectedText();
    if (!el) return;
    el.bold = !el.bold;
    const node = nodeOf(el.id);
    if (node) {
      node.style.fontWeight = el.bold ? "700" : "400";
      placeHandle(node);
    }
    updatePanel();
    markDirty();
  });

  italicBtn.addEventListener("click", () => {
    const el = selectedText();
    if (!el) return;
    el.italic = !el.italic;
    const node = nodeOf(el.id);
    if (node) {
      node.style.fontStyle = el.italic ? "italic" : "normal";
      placeHandle(node);
    }
    updatePanel();
    markDirty();
  });

  alignButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const el = selectedText();
      if (!el) return;
      el.align = button.dataset.fpAlign;
      const node = nodeOf(el.id);
      if (node) node.style.textAlign = el.align;
      updatePanel();
      markDirty();
    });
  });

  colorInput.addEventListener("input", () => {
    const el = selectedText();
    if (!el) return;
    el.color = colorInput.value;
    const node = nodeOf(el.id);
    if (node) node.style.color = el.color;
    markDirty();
  });

  replaceBtn.addEventListener("click", () => {
    const el = selectedEl();
    if (!el || el.type === "text") return;
    requestUpload(el.type, el.id);
  });

  /* -------------------------------------------------------
     Schedule and background
     ------------------------------------------------------- */

  const syncSchedule = () => {
    if (!post) return;
    post.start = startInput.value || "";
    post.end = endInput.value || "";
    post.bg = bgInput.value || "#0a0a0a";
  };

  const refreshState = () => {
    if (!post) return;
    syncSchedule();
    let text = "not on site yet";
    let tone = "off";
    if (published) {
      if (MF.isLive({ start: post.start, end: post.end, els: [{}] }, new Date())) {
        text = "live now";
        tone = "live";
      } else if (post.start && new Date(post.start).getTime() > Date.now()) {
        text = "scheduled";
        tone = "wait";
      } else {
        text = "ended";
        tone = "off";
      }
    }
    stateChip.textContent = text;
    stateChip.dataset.tone = tone;
    removeBtn.disabled = !published || saving;
  };

  const onScheduleChange = () => {
    if (!post) return;
    syncSchedule();
    refreshState();
    markDirty();
  };

  startInput.addEventListener("input", onScheduleChange);
  endInput.addEventListener("input", onScheduleChange);

  bgInput.addEventListener("input", () => {
    if (!post) return;
    post.bg = bgInput.value;
    if (board) board.style.backgroundColor = post.bg;
    markDirty();
  });

  /* -------------------------------------------------------
     Toolbar
     ------------------------------------------------------- */

  const addText = () => {
    const color = isLightColor(post.bg) ? "#0a0a0a" : "#ece8e4";
    const id = MF.newId();
    const el = {
      id: id,
      type: "text",
      x: 150,
      y: 250,
      w: 1100,
      text: "Double-click to write",
      font: "inter",
      size: 72,
      color: color,
      bold: false,
      italic: false,
      align: "left"
    };
    if (mode === "mobile") el.m = { x: 34, y: 170, w: 322, size: 26 };
    post.els.push(el);
    selectedId = id;
    markDirty();
    render();
    if (window.matchMedia("(min-width: 981px)").matches) {
      textInput.focus();
      textInput.select();
    }
  };

  const addMedia = (kind, src, naturalWidth, naturalHeight) => {
    const aspect = naturalWidth && naturalHeight ? naturalHeight / naturalWidth : kind === "video" ? 9 / 16 : 1;
    const id = MF.newId();
    const el = { id: id, type: kind, src: src, x: 0, y: 0, w: 0, h: 0 };

    if (mode === "desktop") {
      const width = 760;
      const height = Math.min(Math.round(width * aspect), 640);
      el.w = width;
      el.h = Math.max(height, 120);
      el.x = Math.round((MF.STAGES.desktop.w - el.w) / 2);
      el.y = Math.round((MF.STAGES.desktop.h - el.h) / 2);
    } else {
      el.w = 820;
      el.h = Math.max(Math.min(Math.round(820 * aspect), 620), 180);
      el.x = 310;
      el.y = 50;
      const mw = 318;
      const mh = Math.max(Math.min(Math.round(mw * aspect), 400), 120);
      el.m = { x: Math.round((MF.STAGES.mobile.w - mw) / 2), y: Math.round((MF.STAGES.mobile.h - mh) / 2), w: mw, h: mh };
    }

    post.els.push(el);
    selectedId = id;
    markDirty();
    render();
    setMessage((kind === "video" ? "Video" : "Photo") + " added. Save & publish to put it on the site.", "ok");
  };

  addTextBtn.addEventListener("click", () => {
    if (post) addText();
  });

  const requestUpload = (kind, targetId) => {
    uploadTarget = targetId || "";
    fileInput.accept = kind === "video" ? "video/*" : "image/*";
    fileInput.value = "";
    fileInput.click();
  };

  addImageBtn.addEventListener("click", () => {
    if (post) requestUpload("image");
  });

  addVideoBtn.addEventListener("click", () => {
    if (post) requestUpload("video");
  });

  backBtn.addEventListener("click", () => {
    const el = selectedEl();
    if (!el) return;
    const index = post.els.indexOf(el);
    if (index <= 0) return;
    post.els.splice(index, 1);
    post.els.splice(index - 1, 0, el);
    markDirty();
    render();
  });

  frontBtn.addEventListener("click", () => {
    const el = selectedEl();
    if (!el) return;
    const index = post.els.indexOf(el);
    if (index < 0 || index >= post.els.length - 1) return;
    post.els.splice(index, 1);
    post.els.splice(index + 1, 0, el);
    markDirty();
    render();
  });

  deleteBtn.addEventListener("click", () => {
    const el = selectedEl();
    if (!el) return;
    post.els = post.els.filter((item) => item !== el);
    selectedId = null;
    markDirty();
    render();
  });

  modeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const next = button.dataset.fpMode;
      if (next === mode) return;
      if (editingId) {
        endEditing();
        editingId = null;
      }
      mode = next;
      modeButtons.forEach((item) => {
        const active = item.dataset.fpMode === mode;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-pressed", String(active));
      });
      render();
    });
  });

  /* -------------------------------------------------------
     File uploads
     ------------------------------------------------------- */

  const shrink = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const image = new Image();
        image.onload = () => {
          const max = 1280;
          const ratio = Math.min(1, max / Math.max(image.width, image.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(image.width * ratio);
          canvas.height = Math.round(image.height * ratio);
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
          resolve({
            data: data,
            name: base + "." + ext,
            mime: mime,
            width: canvas.width,
            height: canvas.height
          });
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
    if (!file) return;

    const kind = /^video\//.test(file.type) ? "video" : /^image\//.test(file.type) ? "image" : "";
    if (!kind) {
      setMessage("Please choose a photo or a video file.", "error");
      return;
    }
    if (kind === "video" && file.size > 11 * 1024 * 1024) {
      setMessage("That video is larger than 11 MB. Please use a shorter clip.", "error");
      return;
    }

    const targetId = uploadTarget;
    const baseName = (file.name || "media").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
    setMessage(kind === "video" ? "Sending the video to the sheet…" : "Sending the photo to the sheet…", "");
    admin.classList.add("is-busy");

    try {
      let upload;
      if (kind === "video") {
        upload = {
          name: baseName + ".mp4",
          mime: file.type || "video/mp4",
          data: await readFile(file),
          width: 0,
          height: 0
        };
      } else {
        upload = await shrink(file);
      }

      const data = await api(null, {
        action: "upload",
        key: keyStore.get(),
        name: upload.name,
        mime: upload.mime,
        data: upload.data
      });
      if (!data || data.ok === false) throw new Error((data && data.error) || "The sheet did not answer.");

      if (targetId) {
        const el = findEl(targetId);
        if (el && el.type === kind) {
          el.src = data.src;
          markDirty();
          render();
          setMessage(
            (kind === "video" ? "Video" : "Photo") + " replaced. Save & publish to update the site.",
            "ok"
          );
        }
      } else {
        addMedia(kind, data.src, upload.width, upload.height);
      }
    } catch (error) {
      setMessage(error.message || "That file did not go through. Try again.", "error");
    } finally {
      admin.classList.remove("is-busy");
      uploadTarget = "";
      fileInput.value = "";
    }
  });

  /* -------------------------------------------------------
     Save and remove
     ------------------------------------------------------- */

  const savedMessage = () => {
    const now = Date.now();
    const startAt = post.start ? new Date(post.start).getTime() : NaN;
    const endAt = post.end ? new Date(post.end).getTime() : NaN;
    if (!Number.isNaN(startAt) && startAt > now) {
      return "Saved. The post starts on " + fmtWhen(post.start) + (post.end ? " and ends on " + fmtWhen(post.end) + "." : ".");
    }
    if (!Number.isNaN(endAt)) {
      return "Saved. The post is live now and vanishes after " + fmtWhen(post.end) + ".";
    }
    return "Saved. The post is live now. It stays until you remove it.";
  };

  const save = async () => {
    if (saving || !post) return;
    syncSchedule();

    if (!post.els.length) {
      setMessage("Add at least one text, photo or video first.", "error");
      return;
    }
    if (post.start && post.end && new Date(post.end) <= new Date(post.start)) {
      setMessage("The end date must be after the start date.", "error");
      return;
    }
    if (post.els.some((el) => el.type !== "text" && !el.src)) {
      setMessage("Wait for the media to finish uploading first.", "error");
      return;
    }

    saving = true;
    saveBtn.disabled = true;
    setMessage("Saving the post…", "");

    try {
      const items = MF.serialize(post);
      const nextChunks = items.length - 1;
      if (savedChunks > nextChunks) {
        blankChunks(nextChunks, savedChunks).forEach((item) => items.push(item));
      }
      const data = await api(null, { action: "saveContent", key: keyStore.get(), items });
      if (!data || data.ok === false) throw new Error((data && data.error) || "The sheet did not answer.");
      const nextIds = mediaIdsOf(post.els);
      const oldIds = savedIds.filter((id) => nextIds.indexOf(id) === -1);
      savedIds = nextIds;
      savedChunks = nextChunks;
      await deleteFiles(oldIds);
      published = true;
      dirty = false;
      dirtyFlag.hidden = true;
      refreshState();
      setMessage(savedMessage(), "ok");
    } catch (error) {
      setMessage(error.message || "Could not save. Try again.", "error");
    } finally {
      saving = false;
      saveBtn.disabled = false;
      refreshState();
    }
  };

  const remove = async () => {
    if (!published || saving) return;
    if (!window.confirm("Remove the featured post from the site?")) return;

    saving = true;
    removeBtn.disabled = true;
    setMessage("Removing the post…", "");

    try {
      const items = [
        {
          key: "featured.meta",
          value: JSON.stringify({ v: 1, off: true, updated: new Date().toISOString() })
        }
      ].concat(blankChunks(0, savedChunks));
      const data = await api(null, { action: "saveContent", key: keyStore.get(), items });
      if (!data || data.ok === false) throw new Error((data && data.error) || "The sheet did not answer.");
      await deleteFiles(savedIds);
      savedIds = [];
      savedChunks = 0;
      published = false;
      dirty = false;
      dirtyFlag.hidden = true;
      setMessage("The post was removed from the site. Its photos and videos were deleted to save Drive space.", "ok");
    } catch (error) {
      setMessage(error.message || "Could not remove the post. Try again.", "error");
    } finally {
      saving = false;
      refreshState();
    }
  };

  saveBtn.addEventListener("click", save);
  removeBtn.addEventListener("click", remove);

  window.addEventListener("beforeunload", (event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  });

  /* -------------------------------------------------------
     Open the board (with the desk key)
     ------------------------------------------------------- */

  let expiredNote = false;

  const loadPost = async () => {
    let content = {};
    try {
      const data = await api({ action: "content" });
      if (data && data.ok !== false) content = data.content || {};
    } catch (error) {
      /* Start from the template if the sheet does not answer. */
    }

    let meta = null;
    try {
      meta = JSON.parse(content["featured.meta"] || "null");
    } catch (error) {
      meta = null;
    }
    savedChunks = meta && !meta.off ? Math.max(0, Number(meta.chunks) || 0) : 0;

    const saved = MF.parseStore(content);
    if (saved) {
      savedIds = mediaIdsOf(saved.els);
      /* An ended post is deleted now: files and sheet rows. */
      const endAt = saved.end ? new Date(saved.end).getTime() : NaN;
      if (!Number.isNaN(endAt) && Date.now() >= endAt) {
        const items = [
          {
            key: "featured.meta",
            value: JSON.stringify({ v: 1, off: true, updated: new Date().toISOString() })
          }
        ].concat(blankChunks(0, savedChunks));
        try {
          await api(null, { action: "saveContent", key: keyStore.get(), items });
          await deleteFiles(savedIds);
          expiredNote = true;
        } catch (error) {
          /* Try again on the next save or remove. */
        }
        savedIds = [];
        savedChunks = 0;
        post = MF.template();
        published = false;
        return;
      }
      post = { bg: saved.bg, start: saved.start, end: saved.end, updated: saved.updated, els: saved.els };
      published = true;
    } else {
      savedIds = [];
      post = MF.template();
      published = false;
    }
  };

  const openEditor = async () => {
    lock.hidden = true;
    body.hidden = false;
    await loadPost();

    bgInput.value = post.bg || "#0a0a0a";
    startInput.value = post.start || "";
    endInput.value = post.end || "";
    dirty = false;
    dirtyFlag.hidden = true;
    selectedId = null;

    refreshState();
    setMessage(
      expiredNote
        ? "The last post has ended. It was removed from the site, and its photos and videos were deleted to save Drive space."
        : published
        ? "This post is saved. Edit the board and press save & publish to update it."
        : "New board. Add text, a photo or a video, then press save & publish.",
      expiredNote ? "ok" : ""
    );
    expiredNote = false;
    render();
  };

  lockForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = (keyInput.value || "").trim();
    if (!value) return;
    lockMsg.textContent = "Checking the key…";
    keyStore.set(value);
    if (await checkKey(value)) {
      keyInput.value = "";
      lockMsg.textContent = "";
      openEditor();
    } else {
      keyStore.clear();
      lockMsg.textContent = "That key was not accepted. Try again.";
    }
  });

  const gate = async () => {
    if (!endpoint) {
      lock.hidden = false;
      body.hidden = true;
      lockMsg.textContent = "Add the sheet endpoint in assets/js/config.js first.";
      return;
    }
    const key = keyStore.get();
    if (key && (await checkKey(key))) {
      openEditor();
      return;
    }
    lock.hidden = false;
    body.hidden = true;
  };

  window.setInterval(() => {
    if (post && body.hidden === false) refreshState();
  }, 30000);

  gate();
})();
