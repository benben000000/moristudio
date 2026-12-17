/* =========================================================
   MORI STUDIO — booking desk
   One front-end for two pages:
   - index.html  (choose a day, choose a time, send a request)
   - studio-admin.html (read every booking, change its status)

   The data lives in a Google Sheet. apps-script/Code.gs is
   the small API in front of it. Set the endpoint in
   assets/js/config.js.
   ========================================================= */

(() => {
  "use strict";

  const CONFIG = Object.assign(
    {
      endpoint: "",
      slots: ["09:00", "11:00", "13:00", "15:00", "17:00", "19:00"],
      sessionHours: 2,
      closedWeekdays: [],
      dayWindow: 21,
      horizonDays: 180
    },
    window.MORI_CONFIG || {}
  );

  const live = Boolean(CONFIG.endpoint);
  const STORE_KEY = "mori.bookings.v1";
  const KEY_STORE = "mori.deskKey.v1";

  // The desk key is typed on studio-admin.html and kept for the tab only.
  const deskKey = {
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
        /* private mode: the key still works for this page load */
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
  const SLOTS = CONFIG.slots.slice();

  // The analytics script gives each browser a random id. The booking
  // keeps it, so the desk can tell a visitor their request was cancelled.
  const visitorId = () => {
    try {
      return window.localStorage.getItem("mori.vid.v1") || "";
    } catch (error) {
      return "";
    }
  };

  // Tell analytics.js about each booking step.
  const emitBooking = (step, detail) => {
    try {
      document.dispatchEvent(
        new CustomEvent("mori:booking", { detail: Object.assign({ step: step }, detail || {}) })
      );
    } catch (error) {
      /* older browsers: the booking still works */
    }
  };

  const $ = (selector, context = document) => context.querySelector(selector);
  const $$ = (selector, context = document) => Array.from(context.querySelectorAll(selector));
  const pad = (value) => String(value).padStart(2, "0");

  const isoDate = (date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

  const fromIso = (value) => {
    const parts = String(value).split("-").map(Number);
    return new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
  };

  const addDays = (date, days) => {
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    next.setDate(next.getDate() + days);
    return next;
  };

  const today = () => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  };

  const WEEKDAY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  const prettyDate = (value, style = "long") => {
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(value || ""))) return "No date";
    const date = fromIso(value);
    const day = WEEKDAY[date.getDay()];
    const month = MONTH[date.getMonth()].slice(0, 3).toLowerCase();
    if (style === "short") return `${day} ${date.getDate()} ${month}`;
    return `${WEEKDAY_LONG[date.getDay()]} ${date.getDate()} ${MONTH[date.getMonth()]} ${date.getFullYear()}`;
  };

  const timeRange = (time) => {
    const hours = Number(String(time).slice(0, 2)) + CONFIG.sessionHours;
    return `${time} — ${pad(hours % 24)}:${String(time).slice(3, 5)}`;
  };

  const escapeHtml = (value) =>
    String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[character]));

  /* -------------------------------------------------------
     The two ways to store a booking
     ------------------------------------------------------- */

  const localStore = {
    read() {
      try {
        const raw = window.localStorage.getItem(STORE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch (error) {
        return [];
      }
    },
    write(list) {
      try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(-500)));
      } catch (error) {
        /* private mode: the page still confirms the request */
      }
    }
  };

  const request = async (params, payload) => {
    if (!live) return null;

    if (payload) {
      const response = await fetch(CONFIG.endpoint, {
        method: "POST",
        // text/plain keeps this a simple request: no CORS preflight.
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
        redirect: "follow"
      });
      if (!response.ok) throw new Error(`The booking desk answered ${response.status}.`);
      return response.json();
    }

    const url = new URL(CONFIG.endpoint);
    Object.keys(params).forEach((key) => url.searchParams.set(key, params[key]));
    const response = await fetch(url.toString(), { redirect: "follow", cache: "no-store" });
    if (!response.ok) throw new Error(`The booking desk answered ${response.status}.`);
    return response.json();
  };

  const makeRef = () => {
    const stamp = Date.now().toString(36).toUpperCase().slice(-4);
    const salt = Math.random().toString(36).toUpperCase().slice(2, 4);
    return `MS-${stamp}${salt}`;
  };

  /* -------------------------------------------------------
     Availability
     ------------------------------------------------------- */

  const emptyAvailability = () => ({ booked: {}, closed: [], slots: SLOTS.slice() });

  const localAvailability = (days) => {
    const result = emptyAvailability();
    const bookings = localStore.read();
    days.forEach((day) => {
      const taken = bookings
        .filter((booking) => booking.date === day && booking.status !== "cancelled")
        .map((booking) => booking.time);
      if (taken.length) result.booked[day] = taken;
    });
    return result;
  };

  const fetchAvailability = async (from, to) => {
    if (!live) return localAvailability(listDays(from, to));
    try {
      const data = await request({ action: "availability", from, to });
      if (!data || data.ok === false) throw new Error((data && data.error) || "Unavailable");
      return {
        booked: data.booked || {},
        closed: data.closed || [],
        slots: Array.isArray(data.slots) && data.slots.length ? data.slots : SLOTS
      };
    } catch (error) {
      const fallback = localAvailability(listDays(from, to));
      fallback.error = error.message;
      return fallback;
    }
  };

  const listDays = (from, to) => {
    const days = [];
    let cursor = fromIso(from);
    const end = fromIso(to);
    while (cursor <= end) {
      days.push(isoDate(cursor));
      cursor = addDays(cursor, 1);
    }
    return days;
  };

  /* -------------------------------------------------------
     The booking form
     ------------------------------------------------------- */

  const form = document.getElementById("bookingForm");

  if (form) {
    const daysBox = document.getElementById("bookingDays");
    const slotsBox = document.getElementById("bookingSlots");
    const monthLabel = document.getElementById("bookingMonth");
    const prevButton = document.getElementById("bookingPrev");
    const nextButton = document.getElementById("bookingNext");
    const summary = document.getElementById("bookingSummary");
    const status = document.getElementById("bookingStatus");
    const submitButton = $("#bookingSubmit", form);
    const confirmPanel = document.getElementById("bookingConfirm");
    const confirmRef = document.getElementById("bookingRef");
    const confirmCopy = document.getElementById("bookingConfirmCopy");
    const againButton = document.getElementById("bookingAgain");
    const liveNote = document.getElementById("bookingLiveNote");

    const view = {
      start: today(),
      date: isoDate(addDays(today(), 1)),
      time: "",
      availability: emptyAvailability(),
      sending: false
    };

    const windowEnd = () => addDays(view.start, CONFIG.dayWindow - 1);
    const isClosed = (day) => CONFIG.closedWeekdays.includes(fromIso(day).getDay()) || view.availability.closed.includes(day);

    const isPast = (day, time) => {
      const now = new Date();
      const start = fromIso(day);
      if (time) {
        const [hours, minutes] = String(time).split(":").map(Number);
        start.setHours(hours, minutes, 0, 0);
      }
      return start <= now;
    };

    const takenOn = (day) => view.availability.booked[day] || [];

    const freeSlots = (day) => {
      if (isClosed(day)) return [];
      return SLOTS.filter((slot) => !takenOn(day).includes(slot) && !isPast(day, slot));
    };

    const renderDays = () => {
      if (monthLabel) {
        const start = view.start;
        const end = windowEnd();
        const sameMonth = start.getMonth() === end.getMonth();
        monthLabel.textContent = sameMonth
          ? `${MONTH[start.getMonth()]} ${start.getFullYear()}`
          : `${MONTH[start.getMonth()].slice(0, 3)} – ${MONTH[end.getMonth()].slice(0, 3)} ${end.getFullYear()}`;
      }

      if (prevButton) prevButton.disabled = view.start <= today();
      if (nextButton) nextButton.disabled = windowEnd() >= addDays(today(), CONFIG.horizonDays);

      if (!daysBox) return;
      daysBox.innerHTML = "";

      let cursor = view.start;
      for (let i = 0; i < CONFIG.dayWindow; i += 1) {
        const day = isoDate(cursor);
        const free = freeSlots(day);
        const closed = isClosed(day);
        const full = !closed && free.length === 0;
        const selected = day === view.date;

        const button = document.createElement("button");
        button.type = "button";
        button.className = "booking__day";
        button.dataset.day = day;
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", String(selected));
        button.classList.toggle("is-selected", selected);
        button.classList.toggle("is-closed", closed || full);
        button.disabled = closed || full;

        button.innerHTML =
          `<span class="booking__day-name">${WEEKDAY[cursor.getDay()]}</span>` +
          `<span class="booking__day-num">${pad(cursor.getDate())}</span>` +
          `<span class="booking__day-state">${closed ? "closed" : full ? "full" : `${free.length} open`}</span>`;

        daysBox.appendChild(button);
        cursor = addDays(cursor, 1);
      }
    };

    const renderSlots = () => {
      if (!slotsBox) return;
      slotsBox.innerHTML = "";

      const free = freeSlots(view.date);
      const closed = isClosed(view.date);

      if (!SLOTS.length) {
        slotsBox.innerHTML = `<p class="booking__empty">No times are set up yet.</p>`;
        return;
      }

      SLOTS.forEach((slot) => {
        const taken = takenOn(view.date).includes(slot);
        const past = isPast(view.date, slot);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "booking__slot";
        button.dataset.time = slot;
        button.disabled = taken || past || closed;
        const state = closed ? "closed" : taken ? "taken" : past ? "past" : "open";
        button.dataset.state = state;
        button.setAttribute("aria-pressed", String(view.time === slot));
        button.classList.toggle("is-selected", view.time === slot);
        button.innerHTML =
          `<span class="booking__slot-time">${slot}</span>` +
          `<span class="booking__slot-range">${timeRange(slot)}</span>` +
          `<span class="booking__slot-state">${state}</span>`;
        slotsBox.appendChild(button);
      });

      if (closed) {
        slotsBox.insertAdjacentHTML("beforeend", `<p class="booking__empty">The studio is closed that day.</p>`);
      } else if (!free.length) {
        slotsBox.insertAdjacentHTML("beforeend", `<p class="booking__empty">Every time on this day is taken. Choose another day.</p>`);
      }
    };

    const updateSummary = () => {
      if (!summary) return;
      summary.textContent = `${prettyDate(view.date, "short")}${view.time ? ` · ${timeRange(view.time)}` : " · choose a time"}`;
    };

    const render = () => {
      renderDays();
      renderSlots();
      updateSummary();
    };

    const loadWindow = async () => {
      if (prevButton) prevButton.disabled = true;
      const from = isoDate(view.start);
      const to = isoDate(windowEnd());
      view.availability = await fetchAvailability(from, to);
      render();
      if (liveNote) {
        liveNote.textContent = live
          ? "Live availability from the studio's booking sheet."
          : "Preview: this device only. Connect the Google Sheet to take real bookings.";
        if (view.availability.error) {
          liveNote.textContent = "The booking sheet did not answer. You can still send a request by email.";
        }
      }
    };

    const setStatus = (message, tone = "") => {
      if (!status) return;
      status.textContent = message;
      status.dataset.tone = tone;
    };

    const clearErrors = () => {
      $$("[aria-invalid]", form).forEach((field) => field.removeAttribute("aria-invalid"));
    };

    const showConfirmation = (ref, booking) => {
      if (!confirmPanel) return;
      form.hidden = true;
      confirmPanel.hidden = false;
      if (confirmRef) confirmRef.textContent = ref;
      if (confirmCopy) {
        confirmCopy.textContent = `${prettyDate(booking.date)} at ${booking.time}. We will write back to ${booking.email} to confirm the room.`;
      }
      confirmPanel.focus({ preventScroll: true });
      form.reset();
      const dateField = form.elements.date;
      const timeField = form.elements.time;
      if (dateField) dateField.value = booking.date;
      if (timeField) timeField.value = booking.time;
      setStatus("");
    };

    const submit = async (event) => {
      event.preventDefault();
      if (view.sending) return;

      clearErrors();
      const data = new FormData(form);
      const values = {
        name: String(data.get("name") || "").trim(),
        email: String(data.get("email") || "").trim(),
        phone: String(data.get("phone") || "").trim(),
        purpose: String(data.get("purpose") || "").trim(),
        guests: String(data.get("guests") || "").trim(),
        notes: String(data.get("notes") || "").trim(),
        date: view.date,
        time: view.time
      };

      if (!values.name) {
        form.elements.name.setAttribute("aria-invalid", "true");
        return setStatus("Please write your name.", "error");
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
        form.elements.email.setAttribute("aria-invalid", "true");
        return setStatus("Please write an email we can reply to.", "error");
      }
      if (!values.phone) {
        form.elements.phone.setAttribute("aria-invalid", "true");
        return setStatus("Please write a phone number.", "error");
      }
      if (!view.date || isClosed(values.date)) {
        return setStatus("Please choose an open day.", "error");
      }
      if (!view.time) {
        return setStatus("Please choose a time.", "error");
      }
      if (!freeSlots(values.date).includes(values.time)) {
        return setStatus("That time was just taken. Please choose another.", "error");
      }

      view.sending = true;
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.dataset.label = submitButton.dataset.label || submitButton.innerHTML;
        submitButton.innerHTML = "sending the request <span class=\"arrow\">&rarr;</span>";
      }
      setStatus("Sending your request…");

      const payload = Object.assign({}, values, {
        action: "book",
        source: "website",
        visitor: visitorId()
      });
      emitBooking("submit", {
        date: values.date,
        time: values.time,
        purpose: values.purpose,
        guests: values.guests
      });

      try {
        let result = null;
        if (live) {
          const response = await request(null, payload);
          if (!response) throw new Error("No answer from the booking desk.");
          if (response.ok === false) throw new Error(response.error || "That time is no longer free.");
          result = response.booking || { ref: response.ref, date: values.date, time: values.time, email: values.email };
        }

        if (!live) {
          const bookings = localStore.read();
          const clash = bookings.some(
            (booking) => booking.date === values.date && booking.time === values.time && booking.status !== "cancelled"
          );
          if (clash) throw new Error("That time was just taken. Please choose another.");
          const ref = makeRef();
          bookings.push({
            ref,
            created: new Date().toISOString(),
            name: values.name,
            email: values.email,
            phone: values.phone,
            date: values.date,
            time: values.time,
            purpose: values.purpose,
            guests: values.guests,
            notes: values.notes,
            status: "pending",
            source: "preview"
          });
          localStore.write(bookings);
          result = { ref, date: values.date, time: values.time, email: values.email };
        }

        showConfirmation(result.ref || "MS-0000", result);
        emitBooking("success", {
          ref: result.ref || "",
          date: result.date || values.date,
          time: result.time || values.time
        });
        view.time = "";
        await loadWindow();
      } catch (error) {
        emitBooking("error", { message: error.message || "" });
        setStatus(error.message || "We could not send the request. Please try again.", "error");
      } finally {
        view.sending = false;
        if (submitButton) {
          submitButton.disabled = false;
          if (submitButton.dataset.label) submitButton.innerHTML = submitButton.dataset.label;
        }
      }
    };

    if (daysBox) {
      daysBox.addEventListener("click", (event) => {
        const button = event.target.closest(".booking__day");
        if (!button || button.disabled) return;
        view.date = button.dataset.day;
        view.time = "";
        render();
        emitBooking("day", { date: view.date });
      });
    }

    if (slotsBox) {
      slotsBox.addEventListener("click", (event) => {
        const button = event.target.closest(".booking__slot");
        if (!button || button.disabled) return;
        view.time = button.dataset.time;
        renderSlots();
        updateSummary();
        setStatus("");
        emitBooking("time", { date: view.date, time: view.time });
      });
    }

    if (prevButton) {
      prevButton.addEventListener("click", () => {
        view.start = addDays(view.start, -7);
        if (view.start < today()) view.start = today();
        loadWindow();
      });
    }

    if (nextButton) {
      nextButton.addEventListener("click", () => {
        view.start = addDays(view.start, 7);
        loadWindow();
      });
    }

    if (againButton) {
      againButton.addEventListener("click", () => {
        if (confirmPanel) confirmPanel.hidden = true;
        form.hidden = false;
        view.date = isoDate(addDays(today(), 1));
        view.time = "";
        render();
        loadWindow();
        emitBooking("again");
      });
    }

    // The return reminder sends the day and time the visitor picked before.
    window.addEventListener("mori:prefill", async (event) => {
      const detail = (event && event.detail) || {};
      const date = String(detail.date || "");
      const time = String(detail.time || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      if (confirmPanel) confirmPanel.hidden = true;
      form.hidden = false;
      view.date = date;
      view.time = time;
      const target = fromIso(date);
      view.start = target < today() ? today() : target;
      await loadWindow();
      if (time && !freeSlots(view.date).includes(time)) view.time = "";
      render();
      const panel = form.closest(".booking__panel") || form;
      panel.scrollIntoView({ behavior: "smooth", block: "center" });
      const nameField = form.elements.name;
      if (nameField) nameField.focus({ preventScroll: true });
      emitBooking("prefill", { date: view.date, time: view.time });
    });

    let formStarted = false;
    form.addEventListener("focusin", (event) => {
      if (formStarted) return;
      if (!event.target.closest("input, select, textarea")) return;
      formStarted = true;
      emitBooking("start");
    });

    form.addEventListener("submit", submit);
    render();
    loadWindow();
  }

  /* -------------------------------------------------------
     The booking desk (studio-admin.html)
     ------------------------------------------------------- */

  const admin = document.getElementById("adminApp");

  if (admin) {
    const listBox = document.getElementById("adminList");
    const statsBox = document.getElementById("adminStats");
    const monthBox = document.getElementById("adminMonth");
    const monthLabel = document.getElementById("adminMonthLabel");
    const monthPrev = document.getElementById("adminMonthPrev");
    const monthNext = document.getElementById("adminMonthNext");
    const searchField = document.getElementById("adminSearch");
    const notice = document.getElementById("adminSource");
    const statusBox = document.getElementById("adminStatus");
    const filterButtons = $$(".admin-filter");
    const keyForm = document.getElementById("adminKeyForm");
    const keyInput = document.getElementById("adminKeyInput");
    const lockButton = document.getElementById("adminLock");
    const archiveList = document.getElementById("archiveList");
    const archiveStatus = document.getElementById("archiveStatus");
    const archiveSource = document.getElementById("archiveSource");

    if (keyForm) {
      keyForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const value = (keyInput && keyInput.value.trim()) || "";
        if (!value) return;
        deskKey.set(value);
        statusBox && (statusBox.textContent = "");
        load();
      });
    }

    if (lockButton) {
      lockButton.addEventListener("click", () => {
        deskKey.clear();
        view.bookings = [];
        renderAll();
        askForKey("The desk is locked. Enter the key to open it again.");
      });
    }

    const view = {
      bookings: [],
      filter: "all",
      query: "",
      day: "",
      month: new Date(today().getFullYear(), today().getMonth(), 1),
      busy: false,
      archive: []
    };

    const setNotice = (text, tone = "") => {
      if (!notice) return;
      notice.textContent = text;
      notice.dataset.tone = tone;
    };

    const setStatus = (text, tone = "") => {
      if (!statusBox) return;
      statusBox.textContent = text;
      statusBox.dataset.tone = tone;
    };

    const normalise = (booking) => ({
      ref: booking.ref || booking.Ref || "",
      created: booking.created || booking.Created || "",
      name: booking.name || booking.Name || "",
      email: booking.email || booking.Email || "",
      phone: booking.phone || booking.Phone || "",
      date: (booking.date || booking.Date || "").slice(0, 10),
      time: String(booking.time || booking.Time || "").slice(0, 5),
      purpose: booking.purpose || booking.Purpose || "",
      guests: booking.guests || booking.Guests || "",
      notes: booking.notes || booking.Notes || "",
      status: String(booking.status || booking.Status || "pending").toLowerCase(),
      source: booking.source || booking.Source || ""
    });

    const normaliseArchive = (item) => ({
      id: (item && (item.id || item.Id)) || "",
      src: String((item && (item.src || item.Src)) || "").trim(),
      caption: String((item && (item.caption || item.Caption)) || "").trim(),
      group: String((item && (item.group || item.Group)) || "new").trim(),
      created: String((item && (item.created || item.Created)) || "").trim()
    });

    const renderArchive = () => {
      if (!archiveList) return;
      if (!view.archive.length) {
        archiveList.innerHTML = '<p class="admin-status">No archive items.</p>';
        return;
      }
      archiveList.innerHTML = view.archive
        .map((item) => {
          const label = item.caption || item.src;
          return (
            '<div class="admin-archive__row">' +
            '<div class="admin-archive__text">' +
            '<span class="admin-archive__caption">' + escapeHtml(label) + '</span>' +
            '<span class="admin-archive__meta">' + escapeHtml(item.created) + ' · ' + escapeHtml(item.group) + '</span>' +
            '</div>' +
            '<button type="button" class="admin-filter" data-delete-archive="' + escapeHtml(item.src) + '">delete</button>' +
            '</div>'
          );
        })
        .join("");
    };

    const loadArchive = async () => {
      if (!live) {
        if (archiveSource) archiveSource.textContent = "Preview mode: no live archive.";
        return;
      }
      try {
        const data = await request({ action: "content" });
        if (!data || data.ok === false) throw new Error((data && data.error) || "The sheet did not answer.");
        view.archive = (data.archive || []).map(normaliseArchive).filter((item) => item.src);
        renderArchive();
        if (archiveSource) archiveSource.textContent = `Live from the sheet. ${view.archive.length} archive items.`;
      } catch (error) {
        if (archiveSource) archiveSource.textContent = error.message || "Could not read the archive.";
      }
    };

    if (archiveList) {
      archiveList.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-delete-archive]");
        if (!button) return;
        const src = button.dataset.deleteArchive;
        const key = deskKey.get();
        if (!key) {
          askForKey("Enter the desk key to delete an archive item.");
          return;
        }
        if (!window.confirm("Delete this archive item?")) return;
        try {
          const data = await request(null, { action: "deleteArchive", key, src });
          if (!data || data.ok === false) throw new Error((data && data.error) || "The sheet did not answer.");
          view.archive = view.archive.filter((item) => item.src !== src);
          renderArchive();
          if (archiveStatus) archiveStatus.textContent = "Deleted.";
        } catch (error) {
          if (archiveStatus) archiveStatus.textContent = error.message || "Could not delete that item.";
        }
      });
    }

    const load = async () => {
      loadArchive();
      if (!live) {
        view.bookings = localStore.read().map(normalise);
        setNotice(
          "Preview data from this browser. Add the Apps Script endpoint in assets/js/config.js to read the live sheet.",
          "preview"
        );
        renderAll();
        return;
      }

      const key = deskKey.get();
      if (!key) {
        view.bookings = [];
        renderAll();
        askForKey();
        return;
      }

      try {
        // POST, so the key never sits in the page URL or browser history.
        const data = await request(null, { action: "bookings", key });
        if (!data || data.ok === false) {
          const message = (data && data.error) || "The sheet did not answer.";
          if (/admin key/i.test(message)) {
            deskKey.clear();
            view.bookings = [];
            renderAll();
            askForKey("That key was not accepted. Try again.");
            return;
          }
          throw new Error(message);
        }
        hideKeyForm();
        view.bookings = (data.bookings || []).map(normalise);
        setNotice(`Live from the booking sheet. ${view.bookings.length} rows.`);
        renderAll();
      } catch (error) {
        setNotice(error.message || "Could not read the booking sheet.", "error");
      }
    };

    const askForKey = (message) => {
      if (!keyForm) {
        setNotice("The desk key is missing. Reload the page and add it.", "error");
        return;
      }
      keyForm.hidden = false;
      if (lockButton) lockButton.hidden = true;
      setNotice(message || "Enter the desk key to open the sheet.", message ? "error" : "preview");
      if (keyInput) keyInput.focus();
    };

    const hideKeyForm = () => {
      if (keyForm) keyForm.hidden = true;
      if (keyInput) keyInput.value = "";
      if (lockButton) lockButton.hidden = false;
    };

    const counts = () => {
      const now = today();
      const start = isoDate(now);
      const week = isoDate(addDays(now, 7));
      const month = isoDate(now).slice(0, 7);
      const active = view.bookings.filter((booking) => booking.status !== "cancelled");
      return {
        today: active.filter((booking) => booking.date === start).length,
        week: active.filter((booking) => booking.date >= start && booking.date <= week).length,
        month: active.filter((booking) => booking.date.slice(0, 7) === month).length,
        pending: active.filter((booking) => booking.status === "pending").length
      };
    };

    const renderStats = () => {
      if (!statsBox) return;
      const n = counts();
      const rows = [
        ["Today", n.today],
        ["Next 7 days", n.week],
        ["This month", n.month],
        ["Waiting", n.pending]
      ];
      statsBox.innerHTML = rows
        .map(
          ([label, value]) =>
            `<div class="admin-stat"><span class="label label--muted">${label}</span><strong>${pad(value)}</strong></div>`
        )
        .join("");
    };

    const visible = () => {
      const query = view.query.trim().toLowerCase();
      return view.bookings
        .filter((booking) => (view.filter === "all" ? true : booking.status === view.filter))
        .filter((booking) => (view.day ? booking.date === view.day : true))
        .filter((booking) => {
          if (!query) return true;
          return [booking.name, booking.email, booking.phone, booking.ref, booking.purpose, booking.notes]
            .join(" ")
            .toLowerCase()
            .includes(query);
        })
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    };

    const renderList = () => {
      if (!listBox) return;
      const start = isoDate(today());
      const rows = visible();
      const upcoming = rows.filter((booking) => booking.date >= start);
      const past = rows.filter((booking) => booking.date < start).reverse();

      listBox.innerHTML = "";

      if (!rows.length) {
        listBox.innerHTML = `<p class="admin-empty">Nothing here yet.</p>`;
        return;
      }

      const group = (title, items, showActions) => {
        if (!items.length) return;
        const section = document.createElement("section");
        section.className = "admin-group";
        section.innerHTML = `<h3 class="label admin-group__title">${title} <span class="label--muted">${pad(items.length)}</span></h3>`;
        const table = document.createElement("div");
        table.className = "admin-table";
        table.setAttribute("role", "table");

        items.forEach((booking) => {
          const row = document.createElement("article");
          row.className = "admin-row";
          row.dataset.state = booking.status;
          row.dataset.ref = booking.ref;

          row.innerHTML =
            `<div class="admin-row__date">` +
              `<span class="admin-row__day">${prettyDate(booking.date, "short")}</span>` +
              `<span class="admin-row__time">${booking.time}${booking.guests ? ` · ${escapeHtml(booking.guests)} pax` : ""}</span>` +
            `</div>` +
            `<div class="admin-row__who">` +
              `<span class="admin-row__name">${escapeHtml(booking.name)}</span>` +
              `<span class="admin-row__contact"><a href="mailto:${escapeHtml(booking.email)}">${escapeHtml(booking.email)}</a> · <a href="tel:${escapeHtml(booking.phone)}">${escapeHtml(booking.phone)}</a></span>` +
            `</div>` +
            `<div class="admin-row__what">` +
              `<span>${escapeHtml(booking.purpose || "—")}</span>` +
              `${booking.notes ? `<span class="admin-row__notes">${escapeHtml(booking.notes)}</span>` : ""}` +
            `</div>` +
            `<div class="admin-row__status" data-status="${booking.status}">` +
              `<span class="admin-row__dot"></span>${booking.status}` +
              `<span class="admin-row__ref">${escapeHtml(booking.ref)}</span>` +
            `</div>` +
            `<div class="admin-row__actions">` +
              (showActions
                ? `<button type="button" data-action="confirm">confirm</button>` +
                  `<button type="button" data-action="cancel">cancel</button>` +
                  (booking.status !== "pending" ? `<button type="button" data-action="pending">reopen</button>` : "")
                : `<span class="admin-row__done">done</span>`) +
              `<button type="button" data-action="delete">delete</button>` +
            `</div>`;

          table.appendChild(row);
        });

        section.appendChild(table);
        listBox.appendChild(section);
      };

      group("Upcoming", upcoming, true);
      group("Past", past, false);
    };

    const renderMonth = () => {
      if (!monthBox) return;
      const year = view.month.getFullYear();
      const month = view.month.getMonth();
      if (monthLabel) monthLabel.textContent = `${MONTH[month]} ${year}`;

      const first = new Date(year, month, 1);
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const offset = (first.getDay() + 6) % 7; // Monday first
      const start = isoDate(today());

      const perDay = {};
      view.bookings.forEach((booking) => {
        if (booking.status === "cancelled") return;
        perDay[booking.date] = (perDay[booking.date] || 0) + 1;
      });

      let html = `<div class="admin-cal__head">${["m", "t", "w", "t", "f", "s", "s"]
        .map((day) => `<span>${day}</span>`)
        .join("")}</div><div class="admin-cal__grid">`;

      for (let i = 0; i < offset; i += 1) html += `<span class="admin-cal__pad"></span>`;

      for (let day = 1; day <= daysInMonth; day += 1) {
        const value = `${year}-${pad(month + 1)}-${pad(day)}`;
        const count = perDay[value] || 0;
        const classes = ["admin-cal__day"];
        if (count) classes.push("has-bookings");
        if (value === view.day) classes.push("is-selected");
        if (value === start) classes.push("is-today");
        if (value < start) classes.push("is-past");
        html += `<button type="button" class="${classes.join(" ")}" data-day="${value}">` +
          `<span>${day}</span>${count ? `<span class="admin-cal__count">${count}</span>` : ""}</button>`;
      }

      html += `</div>`;
      monthBox.innerHTML = html;
    };

    const renderFilters = () => {
      filterButtons.forEach((button) => {
        const active = button.dataset.filter === view.filter;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      });
    };

    const renderAll = () => {
      renderStats();
      renderList();
      renderMonth();
      renderFilters();
    };

    const updateStatus = async (ref, next) => {
      const booking = view.bookings.find((item) => item.ref === ref);
      if (!booking || view.busy) return;
      view.busy = true;
      setStatus(`Saving ${ref}…`);

      const previous = booking.status;
      booking.status = next;
      renderAll();

      try {
        if (live) {
          const response = await request(null, {
            action: "status",
            key: deskKey.get(),
            ref,
            status: next
          });
          if (!response || response.ok === false) {
            throw new Error((response && response.error) || "The sheet did not answer.");
          }
        } else {
          const stored = localStore.read();
          const found = stored.find((item) => item.ref === ref);
          if (found) {
            found.status = next;
            localStore.write(stored);
          }
        }
        setStatus(`${ref} is now ${next}.`, "ok");
      } catch (error) {
        booking.status = previous;
        renderAll();
        setStatus(error.message || "Could not save the change.", "error");
      } finally {
        view.busy = false;
      }
    };

    const removeBooking = async (ref) => {
      const booking = view.bookings.find((item) => item.ref === ref);
      if (!booking || view.busy) return;
      if (!window.confirm(`Delete booking ${ref} from the sheet? This cannot be undone.`)) return;
      view.busy = true;
      setStatus(`Deleting ${ref}…`);

      try {
        if (live) {
          const response = await request(null, {
            action: "deleteBooking",
            key: deskKey.get(),
            ref
          });
          if (!response || response.ok === false) {
            throw new Error((response && response.error) || "The sheet did not answer.");
          }
        } else {
          localStore.write(localStore.read().filter((item) => item.ref !== ref));
        }
        view.bookings = view.bookings.filter((item) => item.ref !== ref);
        renderAll();
        setStatus(`${ref} was deleted.`, "ok");
      } catch (error) {
        setStatus(error.message || "Could not delete that booking.", "error");
      } finally {
        view.busy = false;
      }
    };

    if (listBox) {
      listBox.addEventListener("click", (event) => {
        const button = event.target.closest("[data-action]");
        if (!button) return;
        const row = button.closest(".admin-row");
        if (!row) return;
        const action = button.dataset.action;
        if (action === "delete") {
          removeBooking(row.dataset.ref);
          return;
        }
        const next = action === "confirm" ? "confirmed" : action === "cancel" ? "cancelled" : "pending";
        updateStatus(row.dataset.ref, next);
      });
    }

    if (monthBox) {
      monthBox.addEventListener("click", (event) => {
        const button = event.target.closest("[data-day]");
        if (!button) return;
        view.day = view.day === button.dataset.day ? "" : button.dataset.day;
        renderAll();
      });
    }

    if (monthPrev) {
      monthPrev.addEventListener("click", () => {
        view.month = new Date(view.month.getFullYear(), view.month.getMonth() - 1, 1);
        renderMonth();
      });
    }

    if (monthNext) {
      monthNext.addEventListener("click", () => {
        view.month = new Date(view.month.getFullYear(), view.month.getMonth() + 1, 1);
        renderMonth();
      });
    }

    if (searchField) {
      searchField.addEventListener("input", () => {
        view.query = searchField.value;
        renderList();
      });
    }

    filterButtons.forEach((button) => {
      button.addEventListener("click", () => {
        view.filter = button.dataset.filter;
        renderFilters();
        renderList();
      });
    });

    const refresh = document.getElementById("adminRefresh");
    if (refresh) refresh.addEventListener("click", load);

    load();
  }
})();
