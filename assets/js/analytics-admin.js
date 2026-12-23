/* =========================================================
   MORI STUDIO — analytics desk
   Reads the numbers from the Events tab (through Code.gs)
   and draws simple charts. No libraries.
   ========================================================= */

(() => {
  "use strict";

  const CONFIG = window.MORI_CONFIG || {};
  const endpoint = String(CONFIG.endpoint || "");
  const live = Boolean(endpoint);
  const Auth = window.MoriAuth || null;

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

  const request = async (payload) => {
    if (!live || !Auth) return null;
    return Auth.post(payload);
  };

  const clearPanels = () => {
    view.data = null;
    [statsBox, chartBox, funnelBox, insightBox, sourcesBox, campaignsBox, pagesBox, devicesBox, hoursBox, abandonsBox]
      .forEach((box) => {
        if (box) box.innerHTML = "";
      });
  };

  const relock = (message) => {
    if (Auth) Auth.clear();
    clearPanels();
    askForKey(message);
  };

  const source = document.getElementById("anSource");
  const keyForm = document.getElementById("anKeyForm");
  const keyInput = document.getElementById("anKeyInput");
  const lockButton = document.getElementById("anLock");
  const lockScreen = document.getElementById("anLockScreen");
  const panel = document.getElementById("anPanel");
  const lockMsg = document.getElementById("anLockMsg");
  const refreshButton = document.getElementById("anRefresh");
  const statsBox = document.getElementById("anStats");
  const chartBox = document.getElementById("anChart");
  const chartNote = document.getElementById("anChartNote");
  const funnelBox = document.getElementById("anFunnel");
  const insightBox = document.getElementById("anInsights");
  const sourcesBox = document.getElementById("anSources");
  const campaignsBox = document.getElementById("anCampaigns");
  const pagesBox = document.getElementById("anPages");
  const devicesBox = document.getElementById("anDevices");
  const hoursBox = document.getElementById("anHours");
  const abandonsBox = document.getElementById("anAbandons");
  const abandonNote = document.getElementById("anAbandonNote");
  const statusBox = document.getElementById("anStatus");
  const rangeButtons = $$("[data-days]");

  const view = { days: 30, data: null, busy: false };

  const setSource = (text, tone = "") => {
    if (!source) return;
    source.textContent = text;
    source.dataset.tone = tone;
  };
  const setStatus = (text, tone = "") => {
    if (!statusBox) return;
    statusBox.textContent = text;
    statusBox.dataset.tone = tone;
  };

  const prettySource = (name) => {
    const map = {
      direct: "direct / no tag",
      facebook: "Facebook",
      instagram: "Instagram",
      tiktok: "TikTok",
      threads: "Threads",
      google: "Google",
      linktree: "Linktree",
      bing: "Bing"
    };
    return map[name] || name;
  };

  const prettyWhen = (iso) => {
    if (!iso) return "";
    const date = new Date(iso);
    if (isNaN(date.getTime())) return String(iso).slice(0, 16);
    const pad = (v) => String(v).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  /* -------------------------------------------------------
     Render
     ------------------------------------------------------- */

  const renderStats = (data) => {
    if (!statsBox) return;
    const t = data.totals;
    const rows = [
      ["Visitors", t.visitors],
      ["Sessions", t.sessions],
      ["Page views", t.views],
      ["Booked", t.booked],
      ["Conversion", `${t.conversion}%`],
      ["Cancelled", data.bookings.cancelled]
    ];
    statsBox.innerHTML = rows
      .map(
        ([label, value]) =>
          `<div class="admin-stat"><span class="label label--muted">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
      )
      .join("");
  };

  const renderChart = (data) => {
    if (!chartBox) return;
    const daily = data.daily || [];
    if (!daily.length) {
      chartBox.innerHTML = '<p class="an-empty">No visits in this range yet.</p>';
      return;
    }
    if (chartNote) {
      chartNote.textContent = `${data.range.from} to ${data.range.to}`;
    }

    const W = 720;
    const H = 220;
    const padL = 34;
    const padR = 12;
    const padT = 14;
    const padB = 26;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const maxV = Math.max(1, ...daily.map((d) => d.visitors));
    const maxB = Math.max(1, ...daily.map((d) => d.bookings));
    const step = innerW / daily.length;
    const barW = Math.max(2, Math.min(18, step * 0.62));

    let grid = "";
    [0, 0.5, 1].forEach((f) => {
      const y = padT + innerH - f * innerH;
      grid +=
        `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" class="an-grid-line"/>` +
        `<text x="${padL - 6}" y="${(y + 3).toFixed(1)}" class="an-axis" text-anchor="end">${Math.round(maxV * f)}</text>`;
    });

    let bars = "";
    let dots = "";
    const points = [];
    daily.forEach((d, i) => {
      const x = padL + i * step + (step - barW) / 2;
      const h = (d.visitors / maxV) * innerH;
      const y = padT + innerH - h;
      bars +=
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" rx="1.5" class="an-bar">` +
        `<title>${escapeHtml(d.day)}: ${d.visitors} visitors, ${d.bookings} bookings</title></rect>`;

      const cx = padL + i * step + step / 2;
      const cy = padT + innerH - (d.bookings / maxB) * innerH;
      points.push(`${cx.toFixed(1)},${cy.toFixed(1)}`);
      if (d.bookings > 0) {
        dots += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3" class="an-dot"><title>${escapeHtml(d.day)}: ${d.bookings} bookings</title></circle>`;
      }
    });

    const line = `<polyline points="${points.join(" ")}" class="an-line" fill="none"/>`;

    const labelIdx = [0, Math.floor((daily.length - 1) / 2), daily.length - 1];
    let labels = "";
    labelIdx.forEach((index, k) => {
      const d = daily[index];
      if (!d) return;
      const x = padL + index * step + step / 2;
      const anchor = k === 0 ? "start" : k === 2 ? "end" : "middle";
      labels += `<text x="${x.toFixed(1)}" y="${H - 8}" class="an-axis" text-anchor="${anchor}">${escapeHtml(d.day.slice(5))}</text>`;
    });

    chartBox.innerHTML =
      `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Visitors and bookings by day">` +
      grid +
      bars +
      line +
      dots +
      labels +
      `</svg>`;
  };

  const renderFunnel = (data) => {
    if (!funnelBox) return;
    const funnel = data.funnel || [];
    const first = (funnel[0] && funnel[0].count) || 0;
    if (!first) {
      funnelBox.innerHTML = '<p class="an-empty">No visitors in this range yet.</p>';
      return;
    }
    funnelBox.innerHTML = funnel
      .map((step) => {
        const share = first ? Math.round((step.count / first) * 100) : 0;
        const width = Math.max(step.count ? 2 : 0, share);
        return (
          `<div class="an-funnel__row">` +
          `<span class="an-funnel__label">${escapeHtml(step.label)}</span>` +
          `<span class="an-funnel__track"><span class="an-funnel__fill" style="width:${width}%"></span></span>` +
          `<span class="an-funnel__num">${step.count}<em>${share}%</em></span>` +
          `</div>`
        );
      })
      .join("");
  };

  const renderInsights = (data) => {
    if (!insightBox) return;
    const t = data.totals;
    const notes = [];

    if (!t.visitors) {
      notes.push(
        "No visits in this range yet. Share the site with a tag like ?utm_source=facebook so you can see which post brings people."
      );
    } else {
      const top = (data.sources || [])[0];
      if (top) {
        if (top.source === "direct") {
          notes.push(
            `${Math.round((top.visitors / t.visitors) * 100)}% of visitors arrive with no link tag. Add ?utm_source=facebook or ?utm_source=instagram to your links so you can see which post works.`
          );
        } else {
          notes.push(
            `Most visitors come from ${prettySource(top.source)} (${top.visitors}). Put your next post there.`
          );
        }
      }

      const topCampaign = (data.campaigns || [])[0];
      if (topCampaign) {
        notes.push(
          `Post "${topCampaign.campaign}" brought ${topCampaign.visitors} visitors and ${topCampaign.booked} booking${topCampaign.booked === 1 ? "" : "s"}.`
        );
      }

      const at = (key) => {
        const step = (data.funnel || []).find((item) => item.key === key);
        return step ? step.count : 0;
      };
      const saw = at("saw");
      const day = at("day");
      const time = at("time");
      const submit = at("submit");
      const booked = at("booked");

      if (saw < t.visitors) {
        notes.push(
          `${t.visitors - saw} visitors never reached the booking section. Add a "book the space" link near the top or in the featured post.`
        );
      }
      if (saw > day) {
        notes.push(
          `${saw - day} visitors saw the booking section but did not pick a day. Check that open days are easy to see.`
        );
      }
      if (day > time) {
        notes.push(`${day - time} visitors picked a day but no time. Make sure open times show right away.`);
      }
      if (time > submit) {
        notes.push(
          `${time - submit} visitors picked a time but did not send the request. The next-visit reminder helps; keep the form short.`
        );
      }
      if (submit > booked) {
        const gap = submit - booked;
        notes.push(
          `${gap} request${gap === 1 ? " was" : "s were"} sent but not completed. Check the booking desk.`
        );
      }
      notes.push(`${t.booked} of ${t.visitors} visitors booked (${t.conversion}%).`);

      if (data.bookings.cancelled) {
        notes.push(
          `${data.bookings.cancelled} request${data.bookings.cancelled === 1 ? "" : "s"} cancelled in this range. Reply fast to keep them.`
        );
      }

      const mobile = (data.devices || []).find((item) => item.device === "mobile");
      if (mobile && t.views) {
        notes.push(`${Math.round((mobile.views / t.views) * 100)}% of page views are on mobile. Check the page on a phone.`);
      }

      const bestHour = (data.hours || []).reduce(
        (best, item) => (item.views > best.views ? item : best),
        { hour: 0, views: 0 }
      );
      if (bestHour.views) {
        notes.push(
          `Most visits happen around ${String(bestHour.hour).padStart(2, "0")}:00. Post just before that time.`
        );
      }
      if (t.returning) {
        notes.push(`${t.returning} visitors came back more than once.`);
      }
    }

    insightBox.innerHTML = notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("");
  };

  const renderSources = (data) => {
    if (!sourcesBox) return;
    const rows = data.sources || [];
    if (!rows.length) {
      sourcesBox.innerHTML = '<p class="an-empty">No visits yet.</p>';
      return;
    }
    sourcesBox.innerHTML =
      `<table class="an-table"><thead><tr><th>source</th><th>visitors</th><th>booked</th><th>rate</th></tr></thead><tbody>` +
      rows
        .map(
          (row) =>
            `<tr><td>${escapeHtml(prettySource(row.source))}</td><td>${row.visitors}</td><td>${row.booked}</td><td>${row.rate}%</td></tr>`
        )
        .join("") +
      `</tbody></table>`;
  };

  const renderCampaigns = (data) => {
    if (!campaignsBox) return;
    const rows = data.campaigns || [];
    if (!rows.length) {
      campaignsBox.innerHTML =
        '<p class="an-empty">No tagged posts yet. Add &amp;utm_campaign=post-name to a link.</p>';
      return;
    }
    campaignsBox.innerHTML =
      `<table class="an-table"><thead><tr><th>post</th><th>source</th><th>visitors</th><th>booked</th><th>rate</th></tr></thead><tbody>` +
      rows
        .map(
          (row) =>
            `<tr><td>${escapeHtml(row.campaign)}</td><td>${escapeHtml(prettySource(row.source))}</td><td>${row.visitors}</td><td>${row.booked}</td><td>${row.rate}%</td></tr>`
        )
        .join("") +
      `</tbody></table>`;
  };

  const renderPages = (data) => {
    if (!pagesBox) return;
    const rows = data.pages || [];
    if (!rows.length) {
      pagesBox.innerHTML = '<p class="an-empty">No page views yet.</p>';
      return;
    }
    pagesBox.innerHTML =
      `<table class="an-table"><thead><tr><th>page</th><th>views</th><th>visitors</th></tr></thead><tbody>` +
      rows
        .map(
          (row) =>
            `<tr><td>${escapeHtml(row.path)}</td><td>${row.views}</td><td>${row.visitors}</td></tr>`
        )
        .join("") +
      `</tbody></table>`;
  };

  const renderBars = (box, rows, labelOf) => {
    if (!box) return;
    if (!rows.length) {
      box.innerHTML = '<p class="an-empty">No data yet.</p>';
      return;
    }
    const max = Math.max(1, ...rows.map((row) => row.views));
    box.innerHTML =
      `<div class="an-bars">` +
      rows
        .map(
          (row) =>
            `<div class="an-bars__row">` +
            `<span>${escapeHtml(labelOf(row))}</span>` +
            `<span class="an-bars__track"><span class="an-bars__fill" style="width:${Math.round((row.views / max) * 100)}%"></span></span>` +
            `<span class="an-bars__num">${row.views}</span>` +
            `</div>`
        )
        .join("") +
      `</div>`;
  };

  const renderDevices = (data) => {
    renderBars(devicesBox, data.devices || [], (row) => row.device);
  };

  const renderHours = (data) => {
    if (!hoursBox) return;
    const hours = data.hours || [];
    const max = Math.max(1, ...hours.map((item) => item.views));
    hoursBox.innerHTML =
      `<div class="an-hours">` +
      hours
        .map(
          (item) =>
            `<div class="an-hours__col" title="${String(item.hour).padStart(2, "0")}:00 — ${item.views} views">` +
            `<span class="an-hours__bar" style="height:${Math.round((item.views / max) * 100)}%"></span>` +
            `<span class="an-hours__label">${item.hour % 3 === 0 ? item.hour : ""}</span>` +
            `</div>`
        )
        .join("") +
      `</div>`;
  };

  const renderAbandons = (data) => {
    if (!abandonsBox) return;
    const rows = data.abandons || [];
    if (abandonNote) {
      abandonNote.textContent = `${data.abandonCount || 0} in this range`;
    }
    if (!rows.length) {
      abandonsBox.innerHTML = '<p class="an-empty">No unfinished bookings in this range.</p>';
      return;
    }
    abandonsBox.innerHTML = rows
      .map(
        (row) =>
          `<div class="an-abandon">` +
          `<span>${escapeHtml(row.date || "—")} ${escapeHtml(row.time || "")}</span>` +
          `<span>${escapeHtml(row.purpose || "no purpose picked")}</span>` +
          `<span>${escapeHtml(prettyWhen(row.at))}</span>` +
          `</div>`
      )
      .join("");
  };

  const renderAll = () => {
    const data = view.data;
    if (!data) return;
    renderStats(data);
    renderChart(data);
    renderFunnel(data);
    renderInsights(data);
    renderSources(data);
    renderCampaigns(data);
    renderPages(data);
    renderDevices(data);
    renderHours(data);
    renderAbandons(data);
  };

  /* -------------------------------------------------------
     Load
     ------------------------------------------------------- */

  const askForKey = (message, focus = true) => {
    if (!keyForm) {
      setSource("The desk key is missing. Reload the page and add it.", "error");
      return;
    }
    if (lockScreen) lockScreen.hidden = false;
    if (panel) panel.hidden = true;
    if (lockButton) lockButton.hidden = true;
    if (keyInput) keyInput.value = "";
    if (lockMsg) lockMsg.textContent = message || "";
    if (focus && keyInput) keyInput.focus();
  };

  const hideKeyForm = () => {
    if (lockScreen) lockScreen.hidden = true;
    if (panel) panel.hidden = false;
    if (lockMsg) lockMsg.textContent = "";
    if (keyInput) keyInput.value = "";
    if (lockButton) lockButton.hidden = false;
  };

  const load = async () => {
    if (!live) {
      hideKeyForm();
      if (lockButton) lockButton.hidden = true;
      setSource("Preview mode: add the Apps Script endpoint in assets/js/config.js to read live events.", "preview");
      return;
    }
    if (!Auth || !Auth.token()) {
      askForKey("", false);
      return;
    }
    if (view.busy) return;
    view.busy = true;
    setStatus("Reading the events…");
    try {
      const data = await request({ action: "analytics", days: view.days });
      if (!data || data.ok === false) {
        const message = (data && data.error) || "The sheet did not answer.";
        if (Auth.isUnauthorized(data)) {
          relock("Your session ended. Enter the desk key to open it again.");
          return;
        }
        throw new Error(message);
      }
      hideKeyForm();
      view.data = data;
      renderAll();
      setSource(`Live from the Events tab. ${data.range.from} to ${data.range.to}.`);
      setStatus("");
    } catch (error) {
      const text = error.message || "Could not read the events.";
      if (panel && panel.hidden) {
        if (lockMsg) lockMsg.textContent = text;
      } else {
        setSource(text, "error");
      }
      setStatus("");
    } finally {
      view.busy = false;
    }
  };

  if (keyForm) {
    keyForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = (keyInput && keyInput.value.trim()) || "";
      if (!value || !Auth) return;
      setSource("Checking the desk key…");
      const result = await Auth.login(value);
      if (!result.ok) {
        askForKey(result.code === "network" ? result.error : "Not allowed.");
        return;
      }
      if (keyInput) keyInput.value = "";
      hideKeyForm();
      const panelTitle = document.getElementById("anPanelTitle");
      if (panel && !panel.hidden && panelTitle) panelTitle.focus({ preventScroll: true });
      load();
    });
  }

  if (lockButton) {
    lockButton.addEventListener("click", async () => {
      if (Auth) await Auth.logout();
      relock("The desk is locked. Enter the key to open it again.");
    });
  }

  if (refreshButton) refreshButton.addEventListener("click", load);

  rangeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const days = Number(button.dataset.days) || 30;
      if (days === view.days) return;
      view.days = days;
      rangeButtons.forEach((item) => {
        const active = item === button;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-pressed", String(active));
      });
      load();
    });
  });

  load();
})();
