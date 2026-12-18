/* =========================================================
   MORI STUDIO — visitor analytics and return reminder
   Counts visits and booking steps in the Events tab of the
   Google Sheet. No cookies, no Drive files. A random id in
   this browser remembers the last booking step, so the next
   visit can offer to finish it.
   ========================================================= */

(() => {
  "use strict";

  const CONFIG = window.MORI_CONFIG || {};
  const endpoint = String(CONFIG.endpoint || "");
  const live = Boolean(endpoint);
  const page = (window.location.pathname.split("/").pop() || "index.html").toLowerCase();
  const adminPage = page === "studio-admin.html" || page === "analytics.html" || page === "featured.html";
  const editMode = new URLSearchParams(window.location.search).has("edit");
  if (adminPage) return;

  const LS = {
    vid: "mori.vid.v1",
    src: "mori.src.v1",
    intent: "mori.intent.v1",
    booked: "mori.booked.v1",
    nudge: "mori.nudge.v1"
  };
  const SS = { sid: "mori.sid.v1", src: "mori.sessionSrc.v1" };

  const store = {
    get(area, key) {
      try {
        return window[area].getItem(key) || "";
      } catch (error) {
        return "";
      }
    },
    set(area, key, value) {
      try {
        window[area].setItem(key, value);
      } catch (error) {
        /* private mode: the page still works */
      }
    },
    remove(area, key) {
      try {
        window[area].removeItem(key);
      } catch (error) {
        /* nothing to remove */
      }
    },
    json(area, key) {
      try {
        return JSON.parse(window[area].getItem(key) || "null");
      } catch (error) {
        return null;
      }
    }
  };
  const ls = {
    get: (key) => store.get("localStorage", key),
    set: (key, value) => store.set("localStorage", key, value),
    remove: (key) => store.remove("localStorage", key),
    json: (key) => store.json("localStorage", key)
  };
  const ss = {
    get: (key) => store.get("sessionStorage", key),
    set: (key, value) => store.set("sessionStorage", key, value),
    json: (key) => store.json("sessionStorage", key)
  };

  const makeId = (prefix) => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const validId = (value) => /^[A-Za-z0-9_-]{6,48}$/.test(String(value || ""));

  let visitor = ls.get(LS.vid);
  if (!validId(visitor)) {
    visitor = makeId("v");
    ls.set(LS.vid, visitor);
  }
  let session = ss.get(SS.sid);
  if (!validId(session)) {
    session = makeId("s");
    ss.set(SS.sid, session);
  }

  /* -------------------------------------------------------
     Where the visitor came from
     ------------------------------------------------------- */

  const params = new URLSearchParams(window.location.search);
  const hostOf = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    } catch (error) {
      return "";
    }
  };
  const sourceFromHost = (host) => {
    if (!host) return "";
    if (/(^|\.)facebook\.com$|(^|\.)fb\.com$|(^|\.)fb\.me$/.test(host)) return "facebook";
    if (/(^|\.)instagram\.com$/.test(host)) return "instagram";
    if (/(^|\.)tiktok\.com$/.test(host)) return "tiktok";
    if (/(^|\.)threads\.(net|com)$/.test(host)) return "threads";
    if (/(^|\.)google\./.test(host)) return "google";
    if (/(^|\.)linktr\.ee$/.test(host)) return "linktree";
    if (/(^|\.)bing\.com$/.test(host)) return "bing";
    return host;
  };

  const referrerHost = hostOf(document.referrer);
  const utmSource = (params.get("utm_source") || "").trim().toLowerCase().slice(0, 30);
  let source =
    utmSource ||
    sourceFromHost(referrerHost) ||
    (params.get("fbclid") ? "facebook" : "") ||
    (params.get("gclid") ? "google" : "") ||
    "direct";
  if (referrerHost && referrerHost === hostOf(window.location.href)) source = "direct";

  const campaign = (params.get("utm_campaign") || "").trim().slice(0, 40);
  const medium = (params.get("utm_medium") || "").trim().slice(0, 30);
  if (!ls.get(LS.src)) ls.set(LS.src, source);
  if (!ss.get(SS.src)) ss.set(SS.src, source);
  const sessionSource = ss.get(SS.src) || source;

  const device = window.matchMedia("(max-width: 720px)").matches
    ? "mobile"
    : window.matchMedia("(max-width: 1100px)").matches
      ? "tablet"
      : "desktop";
  const hour = new Date().getHours();

  /* -------------------------------------------------------
     Event queue
     ------------------------------------------------------- */

  let queue = [];
  let flushTimer = 0;

  const flush = (useBeacon) => {
    window.clearTimeout(flushTimer);
    flushTimer = 0;
    if (!live || !queue.length) return;

    const batch = queue.splice(0, 20);
    const payload = {
      action: "track",
      v: visitor,
      s: session,
      src: sessionSource,
      ref: referrerHost.slice(0, 80),
      path: page,
      events: batch
    };
    const text = JSON.stringify(payload);

    try {
      if (useBeacon && navigator.sendBeacon) {
        const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
        if (navigator.sendBeacon(endpoint, blob)) return;
      }
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: text,
        redirect: "follow",
        keepalive: true
      }).catch(() => {});
    } catch (error) {
      /* analytics must never break the page */
    }
  };

  const track = (name, props) => {
    if (!live) return;
    const event = { e: name, t: Date.now(), path: page };
    if (props && Object.keys(props).length) event.p = props;
    queue.push(event);
    if (queue.length >= 20) return flush(false);
    if (!flushTimer) flushTimer = window.setTimeout(() => flush(false), 3500);
  };

  window.MoriAnalytics = { visitorId: visitor, track: track };

  /* -------------------------------------------------------
     Page view, scroll, clicks
     ------------------------------------------------------- */

  track("page_view", {
    d: device,
    h: hour,
    ref: referrerHost.slice(0, 60),
    camp: campaign,
    med: medium,
    land: page
  });

  const marks = [25, 50, 75, 100];
  const seenMarks = {};
  const onScroll = () => {
    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    if (max <= 0) return;
    const pct = Math.min(100, Math.round((window.scrollY / max) * 100));
    marks.forEach((mark) => {
      if (pct >= mark && !seenMarks[mark]) {
        seenMarks[mark] = true;
        track("scroll", { pct: mark });
      }
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });

  const bookSection = document.getElementById("book");
  if (bookSection && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          observer.disconnect();
          track("book_view");
        });
      },
      { threshold: 0.2 }
    );
    observer.observe(bookSection);
  }

  document.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (link) {
      const href = link.getAttribute("href") || "";
      if (href === "#book" || href.endsWith("#book")) {
        track("cta_book", {
          from: (link.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40)
        });
      } else if (href.indexOf("mailto:") === 0) {
        track("cta_mail", { from: page });
      } else if (/^https?:/i.test(href)) {
        const host = hostOf(href);
        if (/facebook|instagram|tiktok|threads|linktr/.test(host)) {
          track("cta_social", { to: host });
        }
      }
    }

    const opener = event.target.closest("[data-lightbox]");
    if (opener) {
      track("photo_open", { cap: String(opener.dataset.caption || "").slice(0, 60) });
    }

    const filter = event.target.closest(".filter");
    if (filter) {
      track("archive_filter", { group: filter.dataset.filter || "all" });
    }
  });

  /* -------------------------------------------------------
     Booking steps (sent by booking.js)
     ------------------------------------------------------- */

  const intentKey = LS.intent;
  let bookedThisSession = false;

  const saveIntent = (patch) => {
    const current = ls.json(intentKey) || {};
    const next = Object.assign({}, current, patch, { at: Date.now() });
    ls.set(intentKey, JSON.stringify(next));
    return next;
  };

  document.addEventListener("mori:booking", (event) => {
    const detail = (event && event.detail) || {};
    const step = detail.step;

    if (step === "day") {
      saveIntent({ date: detail.date || "", time: "", purpose: "", guests: "", started: false });
      track("book_day", { date: detail.date || "" });
    } else if (step === "time") {
      saveIntent({ date: detail.date || "", time: detail.time || "" });
      track("book_time", { date: detail.date || "", time: detail.time || "" });
    } else if (step === "start") {
      saveIntent({ started: true });
      track("book_start");
    } else if (step === "submit") {
      saveIntent({
        date: detail.date || "",
        time: detail.time || "",
        purpose: detail.purpose || "",
        guests: detail.guests || ""
      });
      track("book_submit", {
        date: detail.date || "",
        time: detail.time || "",
        purpose: detail.purpose || "",
        guests: detail.guests || ""
      });
    } else if (step === "success") {
      bookedThisSession = true;
      ls.remove(intentKey);
      ls.set(
        LS.booked,
        JSON.stringify({
          ref: detail.ref || "",
          date: detail.date || "",
          time: detail.time || "",
          at: Date.now()
        })
      );
      track("book_success", {
        ref: detail.ref || "",
        date: detail.date || "",
        time: detail.time || ""
      });
      flush(true);
    } else if (step === "error") {
      track("book_error", { code: String(detail.code || "failed").slice(0, 24) });
    } else if (step === "again") {
      ls.remove(intentKey);
    }
  });

  let abandonSent = false;
  const sendAbandon = () => {
    if (abandonSent || bookedThisSession) return;
    const intent = ls.json(intentKey);
    if (!intent || !intent.date || !intent.time) return;
    abandonSent = true;
    track("book_abandon", {
      date: intent.date,
      time: intent.time,
      purpose: intent.purpose || "",
      guests: intent.guests || ""
    });
    flush(true);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      sendAbandon();
      flush(true);
    }
  });
  window.addEventListener("pagehide", () => {
    sendAbandon();
    flush(true);
  });

  /* -------------------------------------------------------
     Return reminder: finish the booking on the next visit
     ------------------------------------------------------- */

  const prettyDate = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return "";
    const parts = value.split("-").map(Number);
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${days[date.getDay()]} ${date.getDate()} ${months[date.getMonth()]}`;
  };
  const todayIso = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  };
  const escapeHtml = (value) =>
    String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[character]));

  const showNudge = (options) => {
    if (document.querySelector(".intent-bar")) return;
    const bar = document.createElement("div");
    bar.className = "intent-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Booking reminder");
    bar.innerHTML =
      `<div class="intent-bar__text">` +
      `<p class="label label--muted">${escapeHtml(options.kicker)}</p>` +
      `<p class="intent-bar__copy">${escapeHtml(options.copy)}</p>` +
      `</div>` +
      `<div class="intent-bar__actions">` +
      `<button type="button" class="intent-bar__go">${escapeHtml(options.action)}</button>` +
      `<button type="button" class="intent-bar__close" aria-label="Close reminder">close</button>` +
      `</div>`;
    document.body.appendChild(bar);

    bar.querySelector(".intent-bar__close").addEventListener("click", () => {
      bar.remove();
      ls.set(LS.nudge, JSON.stringify({ at: Date.now(), date: options.date || "" }));
      track("nudge_dismiss");
    });

    bar.querySelector(".intent-bar__go").addEventListener("click", () => {
      track("nudge_click", { kind: options.kind || "finish" });
      bar.remove();
      const target = document.getElementById("book");
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      if (options.date && options.time) {
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent("mori:prefill", { detail: { date: options.date, time: options.time } })
          );
        }, 350);
      }
    });
  };

  const bootNudge = async () => {
    if (page !== "index.html" && page !== "") return;
    if (editMode) return;

    const dismissed = ls.json(LS.nudge);
    if (dismissed && Date.now() - Number(dismissed.at || 0) < 3 * 24 * 60 * 60 * 1000) return;

    // 1. Did the desk cancel this visitor's last request?
    if (live) {
      try {
        const url = new URL(endpoint);
        url.searchParams.set("action", "visitor");
        url.searchParams.set("id", visitor);
        const response = await fetch(url.toString(), { redirect: "follow", cache: "no-store" });
        const data = await response.json();
        const booking = data && data.ok ? data.booking : null;
        if (booking && booking.status === "cancelled" && booking.date >= todayIso()) {
          showNudge({
            kind: "cancelled",
            kicker: "About your request",
            copy: `Your request ${booking.ref} for ${prettyDate(booking.date)} at ${booking.time} was cancelled. Want to pick another time?`,
            action: "pick a new time",
            date: "",
            time: ""
          });
          return;
        }
        if (
          booking &&
          (booking.status === "pending" || booking.status === "confirmed") &&
          booking.date >= todayIso()
        ) {
          return;
        }
      } catch (error) {
        /* offline: use the saved intent only */
      }
    }

    // 2. A booking started in this browser but not sent.
    const intent = ls.json(intentKey);
    if (!intent || !intent.date || !intent.time) return;
    if (intent.date < todayIso()) {
      ls.remove(intentKey);
      return;
    }
    if (intent.date === todayIso() && intent.time <= new Date().toTimeString().slice(0, 5)) {
      ls.remove(intentKey);
      return;
    }

    const headerCta = document.querySelector(".header-cta");
    if (headerCta) headerCta.innerHTML = 'finish booking <span>&rarr;</span>';

    let stillOpen = true;
    if (live) {
      try {
        const url = new URL(endpoint);
        url.searchParams.set("action", "availability");
        url.searchParams.set("from", intent.date);
        url.searchParams.set("to", intent.date);
        url.searchParams.set("v", visitor);
        const response = await fetch(url.toString(), { redirect: "follow", cache: "no-store" });
        const data = await response.json();
        const taken = data && data.booked && data.booked[intent.date] ? data.booked[intent.date] : [];
        const closed = data && Array.isArray(data.closed) ? data.closed : [];
        stillOpen = !taken.includes(intent.time) && !closed.includes(intent.date);
      } catch (error) {
        stillOpen = true;
      }
    }

    if (stillOpen) {
      showNudge({
        kind: "finish",
        kicker: "Still thinking about it?",
        copy: `You picked ${prettyDate(intent.date)} at ${intent.time}. It is still open.`,
        action: "finish booking",
        date: intent.date,
        time: intent.time
      });
    } else {
      showNudge({
        kind: "taken",
        kicker: "That time is gone",
        copy: `The ${prettyDate(intent.date)} ${intent.time} slot is taken now. Pick another time?`,
        action: "choose a time",
        date: "",
        time: ""
      });
    }
  };

  window.setTimeout(bootNudge, 1200);
})();
