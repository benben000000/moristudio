/* =========================================================
   MORI STUDIO
   Page interactions, archive viewer, and the little bird.
   No dependencies.
   ========================================================= */

(() => {
  "use strict";

  const $ = (selector, context = document) => context.querySelector(selector);
  const $$ = (selector, context = document) => Array.from(context.querySelectorAll(selector));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const lerp = (from, to, amount) => from + (to - from) * amount;
  const smooth = (value) => {
    const t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
  };

  const body = document.body;
  const header = document.getElementById("siteHeader");

  /* -------------------------------------------------------
     Header
     ------------------------------------------------------- */

  if (header) {
    let isScrolled = false;
    const updateHeader = () => {
      const next = window.scrollY > 10;
      if (next !== isScrolled) {
        isScrolled = next;
        header.classList.toggle("is-scrolled", next);
      }
    };
    window.addEventListener("scroll", updateHeader, { passive: true });
    updateHeader();
  }

  /* -------------------------------------------------------
     Mobile menu
     ------------------------------------------------------- */

  const mobileMenu = document.getElementById("mobileMenu");
  const menuOpenButton = $('[aria-controls="mobileMenu"]');
  const menuCloseButton = mobileMenu ? $(".menu-close", mobileMenu) : null;
  let menuIsOpen = false;
  let menuLastFocus = null;

  const menuFocusables = () => {
    if (!mobileMenu) return [];
    return $$('a[href], button:not([disabled])', mobileMenu).filter(
      (element) => element.offsetParent !== null
    );
  };

  const openMenu = () => {
    if (!mobileMenu || menuIsOpen) return;
    menuIsOpen = true;
    menuLastFocus = document.activeElement;
    mobileMenu.classList.add("is-open");
    mobileMenu.setAttribute("aria-hidden", "false");
    mobileMenu.inert = false;
    body.classList.add("is-locked");
    if (menuOpenButton) menuOpenButton.setAttribute("aria-expanded", "true");
    if (menuCloseButton) {
      window.requestAnimationFrame(() => {
        if (menuIsOpen) menuCloseButton.focus({ preventScroll: true });
      });
    }
  };

  const closeMenu = (restoreFocus = true) => {
    if (!mobileMenu || !menuIsOpen) return;
    menuIsOpen = false;
    mobileMenu.classList.remove("is-open");
    mobileMenu.setAttribute("aria-hidden", "true");
    mobileMenu.inert = true;
    body.classList.remove("is-locked");
    if (menuOpenButton) menuOpenButton.setAttribute("aria-expanded", "false");
    if (restoreFocus && menuLastFocus && typeof menuLastFocus.focus === "function") {
      menuLastFocus.focus({ preventScroll: true });
    }
  };

  if (mobileMenu) {
    mobileMenu.inert = true;
    if (menuOpenButton) menuOpenButton.addEventListener("click", openMenu);
    if (menuCloseButton) menuCloseButton.addEventListener("click", () => closeMenu());
    $$("a", mobileMenu).forEach((link) => {
      link.addEventListener("click", () => closeMenu(false));
    });
  }

  document.addEventListener("keydown", (event) => {
    if (!menuIsOpen) return;

    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }

    if (event.key === "Tab") {
      const focusables = menuFocusables();
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  window.addEventListener("resize", () => {
    if (menuIsOpen && window.innerWidth > 900) closeMenu(false);
  });

  /* -------------------------------------------------------
     Small reveals
     ------------------------------------------------------- */

  const revealElements = $$(".reveal");

  if (revealElements.length) {
    if (!reduceMotion && "IntersectionObserver" in window) {
      const revealObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add("is-in");
            revealObserver.unobserve(entry.target);
          });
        },
        { rootMargin: "0px 0px -7% 0px", threshold: 0.05 }
      );
      revealElements.forEach((element) => revealObserver.observe(element));
    } else {
      revealElements.forEach((element) => element.classList.add("is-in"));
    }
  }

  /* -------------------------------------------------------
     Archive filters
     ------------------------------------------------------- */

  const archiveGrid = document.getElementById("archiveGrid");
  const archiveRest = document.getElementById("archiveRest");
  let archiveItems = $$(".archive-item");
  let archiveExpanded = !archiveRest;
  const filterButtons = $$(".filter");
  const archiveCount = document.getElementById("archiveCount");
  const archiveEmpty = document.getElementById("archiveEmpty");
  const archiveMore = document.getElementById("archiveMore");
  const contextLabel = document.getElementById("archiveContextLabel");
  const contextText = document.getElementById("archiveContextText");
  const filterKeys = filterButtons.map((button) => button.dataset.filter);
  const ARCHIVE_PAGE = 12;
  let archiveShown = ARCHIVE_PAGE;
  let archiveFilter = "all";

  // The rest of the photos sit in a <template>, so a first visit does not
  // download them. They move into the grid on "show more" or a filter click.
  const expandArchive = () => {
    if (archiveExpanded || !archiveRest || !archiveGrid) return;
    archiveExpanded = true;
    archiveGrid.appendChild(archiveRest.content);
    archiveItems = $$(".archive-item");
  };

  const contextCopy = {
    all: {
      label: "The whole archive",
      text: "Everything from the first year, in one place. The invitations, the renovation, the first gathering, and all the little moments in between.",
    },
    dear: {
      label: "Dear, 2027",
      text: "December 12, 2026. An afternoon of handwritten letters, journal pages, shared stories, new connections, and the first little community to fill the room.",
    },
    invite: {
      label: "The invitation",
      text: "A letter to your future self, sent into the world. Cream paper, torn photographs, and a QR code that opened the door.",
    },
    chapter: {
      label: "A new chapter",
      text: "The first notes and images from the studio, and the Mori bird arriving on the wall in a pool of light.",
    },
    making: {
      label: "The making",
      text: "Renovation notes, paper samples, dust, daylight, and a room slowly becoming itself. Episode 001 through the first opening.",
    },
    mark: {
      label: "The mark",
      text: "One small bird, carrying the whole studio. The first profile image and cover, drawn in black on cream.",
    },
  };

  const applyFilter = (key, options = {}) => {
    if (!archiveItems.length) return;
    const activeKey = filterKeys.includes(key) ? key : "all";
    archiveFilter = activeKey;
    if (activeKey !== "all") expandArchive();
    if (!options.keepShown) archiveShown = ARCHIVE_PAGE;

    const matched = archiveItems.filter((item) => activeKey === "all" || item.dataset.group === activeKey);
    archiveItems.forEach((item) => {
      const index = matched.indexOf(item);
      const show = index !== -1 && index < archiveShown;
      item.classList.toggle("is-hidden", !show);
    });

    filterButtons.forEach((button) => {
      const isActive = button.dataset.filter === activeKey;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-pressed", String(isActive));
    });

    // The toolbar counts come from the HTML (all 85), not from the loaded page.
    const activeButton = filterButtons.find((button) => button.dataset.filter === activeKey);
    const countNode = activeButton ? activeButton.querySelector(".filter__count") : null;
    const total = countNode ? Number(countNode.textContent) || matched.length : matched.length;
    let visibleCount = total;
    if (archiveExpanded) visibleCount = matched.length;

    if (archiveCount) {
      archiveCount.textContent = `${visibleCount} photograph${visibleCount === 1 ? "" : "s"} and video${visibleCount === 1 ? "" : "s"}`;
    }

    const shown = archiveExpanded ? matched.length : archiveItems.length;
    if (archiveMore) {
      const remaining = visibleCount - Math.min(archiveShown, shown);
      archiveMore.hidden = remaining <= 0;
      archiveMore.innerHTML = remaining > 0
        ? `show ${Math.min(ARCHIVE_PAGE, remaining)} more of ${visibleCount} <span aria-hidden="true">↓</span>`
        : "";
    }

    if (archiveEmpty) {
      archiveEmpty.classList.toggle("is-visible", visibleCount === 0);
    }

    const copy = contextCopy[activeKey] || contextCopy.all;
    if (contextLabel) contextLabel.textContent = copy.label;
    if (contextText) contextText.textContent = copy.text;

    const openLightboxDialog = document.getElementById("lightbox");
    if (openLightboxDialog && openLightboxDialog.open) openLightboxDialog.close();

    if (options.updateUrl) {
      const base = window.location.pathname + window.location.search;
      const nextUrl = activeKey === "all" ? base : `${base}#${activeKey}`;
      window.history.replaceState(null, "", nextUrl);
    }
  };

  if (archiveMore) {
    archiveMore.addEventListener("click", () => {
      const beforeShown = archiveShown;
      expandArchive();
      archiveShown += ARCHIVE_PAGE;
      applyFilter(archiveFilter, { keepShown: true });
      if (archiveMore.hidden) {
        // The button is gone at the end; move focus to the first new item.
        const items = $$(".archive-item:not(.is-hidden)");
        const item = items[Math.min(beforeShown, items.length - 1)];
        const nextFrame = item ? $(".print__frame[data-lightbox], video.archive-video", item) : null;
        if (nextFrame && typeof nextFrame.focus === "function") nextFrame.focus();
      }
    });
  }

  // content.js calls this after it adds photos from the sheet.
  window.MoriArchive = {
    reload() {
      expandArchive();
      archiveItems = $$(".archive-item");
      filterButtons.forEach((button) => {
        const key = button.dataset.filter;
        const count =
          key === "all"
            ? archiveItems.length
            : archiveItems.filter((item) => item.dataset.group === key).length;
        const node = button.querySelector(".filter__count");
        if (node) node.textContent = String(count);
      });
      applyFilter(archiveFilter, { keepShown: true });
    }
  };

  if (filterButtons.length) {
    filterButtons.forEach((button) => {
      button.addEventListener("click", () => {
        applyFilter(button.dataset.filter, { updateUrl: true });
      });
    });

    if (archiveCount) archiveCount.setAttribute("aria-live", "polite");

    const initialKey = window.location.hash.replace("#", "");
    applyFilter(filterKeys.includes(initialKey) ? initialKey : "all", {
      updateUrl: false,
    });
  }

  window.addEventListener("hashchange", () => {
    if (!filterButtons.length) return;
    const key = window.location.hash.replace("#", "");
    // In-page anchors such as #top must not reset the archived chapter.
    if (!key) {
      applyFilter("all", { updateUrl: false });
    } else if (filterKeys.includes(key)) {
      applyFilter(key, { updateUrl: false });
    }
  });

  /* -------------------------------------------------------
     Lightbox
     ------------------------------------------------------- */

  const BLANK_PIXEL =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  const dialog = document.getElementById("lightbox");
  const lightboxImage = document.getElementById("lightboxImage");
  const lightboxMeta = document.getElementById("lightboxMeta");
  const lightboxCaption = document.getElementById("lightboxCaption");
  const lightboxOriginal = document.getElementById("lightboxOriginal");
  const lightboxPrev = document.getElementById("lightboxPrev");
  const lightboxNext = document.getElementById("lightboxNext");
  const lightboxClose = dialog ? $("[data-lightbox-close]", dialog) : null;
  const lightboxStatus = document.getElementById("lightboxStatus");

  // Archive buttons carry a short label; add the photo description to it so
  // screen reader users hear what is in the photograph before opening it.
  $$("[data-lightbox]").forEach((frame) => {
    const image = $("img", frame);
    const alt = image ? (image.alt || "").trim() : "";
    const label = (frame.getAttribute("aria-label") || "").trim();
    if (alt && label && label.indexOf(alt) === -1) {
      frame.setAttribute("aria-label", `${label}. ${alt}`);
    }
  });

  // Make the editorial prints on the home page viewable too.
  $$(".print__frame").forEach((frame) => {
    if (frame.hasAttribute("data-lightbox")) {
      frame.classList.add("is-zoomable");
      return;
    }

    const image = $("img", frame);
    if (!image || !image.getAttribute("src")) return;

    frame.setAttribute("data-lightbox", "");
    frame.dataset.full = image.dataset.full || image.getAttribute("src");
    frame.classList.add("is-zoomable");

    const captionElement = frame.closest("figure")
      ? $(".print__cap", frame.closest("figure"))
      : null;
    const captionParts = captionElement
      ? $$("span", captionElement)
          .map((span) => span.textContent.replace(/\s+/g, " ").trim())
          .filter(Boolean)
      : [];

    frame.dataset.caption =
      captionParts.length > 0 ? captionParts.join(" / ") : image.alt || "Mori Studio";
    frame.dataset.meta = "Mori Studio / Photograph";

    frame.setAttribute("aria-haspopup", "dialog");

    if (frame.tagName !== "BUTTON") {
      frame.setAttribute("role", "button");
      frame.setAttribute("tabindex", "0");
      frame.setAttribute("aria-label", `View photograph full size: ${image.alt || "Mori Studio"}`);
    }
  });

  if (dialog && lightboxImage) {
    let openers = [];
    let currentIndex = -1;
    let lastFocus = null;

    const visibleOpeners = () =>
      $$("[data-lightbox]").filter((element) => {
        const item = element.closest(".archive-item");
        return !item || !item.classList.contains("is-hidden");
      });

    const getCaption = (opener) => {
      if (opener.dataset.caption) return opener.dataset.caption;
      const item = opener.closest("figure");
      const caption = item ? $(".print__cap", item) : null;
      return caption ? caption.textContent.replace(/\s+/g, " ").trim() : "";
    };

    const getMeta = (opener) => opener.dataset.meta || "Mori Studio / Photograph";

    const render = () => {
      if (currentIndex < 0 || !openers[currentIndex]) return;
      const opener = openers[currentIndex];
      const src = opener.dataset.full || $("img", opener)?.getAttribute("src") || "";

      lightboxImage.classList.remove("is-loaded");
      lightboxImage.onload = () => lightboxImage.classList.add("is-loaded");
      lightboxImage.onerror = () => lightboxImage.classList.add("is-loaded");
      lightboxImage.src = src;

      if (lightboxImage.complete) {
        window.requestAnimationFrame(() => lightboxImage.classList.add("is-loaded"));
      }

      const img = $("img", opener);
      lightboxImage.alt = img ? img.alt : "";

      const metaText = getMeta(opener);
      const captionText = getCaption(opener);
      if (lightboxMeta) lightboxMeta.textContent = metaText;
      if (lightboxCaption) lightboxCaption.textContent = captionText;
      if (lightboxStatus) {
        const spokenCaption = captionText.replace(/\.+$/, "");
        lightboxStatus.textContent = [metaText, spokenCaption, lightboxImage.alt].filter(Boolean).join(". ");
      }
      if (lightboxOriginal) {
        lightboxOriginal.href = src;
        lightboxOriginal.hidden = !src;
      }
      if (lightboxPrev) lightboxPrev.disabled = openers.length < 2;
      if (lightboxNext) lightboxNext.disabled = openers.length < 2;

      const previous = openers[(currentIndex - 1 + openers.length) % openers.length];
      const next = openers[(currentIndex + 1) % openers.length];
      [previous, next].forEach((item) => {
        if (!item) return;
        const image = new Image();
        image.decoding = "async";
        image.src = item.dataset.full || $("img", item)?.getAttribute("src") || "";
      });
    };

    const openLightbox = (opener) => {
      openers = visibleOpeners();
      currentIndex = openers.indexOf(opener);
      if (currentIndex < 0) {
        openers = [opener];
        currentIndex = 0;
      }

      lastFocus = opener;
      body.classList.add("lightbox-is-open");
      if (typeof dialog.showModal === "function") {
        if (!dialog.open) {
          body.classList.add("is-locked");
          dialog.showModal();
        }
      } else {
        dialog.setAttribute("open", "");
        body.classList.add("is-locked");
      }

      render();
      if (lightboxClose) lightboxClose.focus({ preventScroll: true });
    };

    const closeLightbox = () => {
      if (dialog.open && typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
        body.classList.remove("is-locked");
        body.classList.remove("lightbox-is-open");
      }
    };

    document.addEventListener("click", (event) => {
      const opener = event.target.closest("[data-lightbox]");
      if (!opener) return;
      event.preventDefault();
      openLightbox(opener);
    });

    document.addEventListener("keydown", (event) => {
      const opener = event.target.closest("[data-lightbox]");
      if (!opener || opener.tagName === "BUTTON") return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openLightbox(opener);
      }
    });

    if (lightboxClose) lightboxClose.addEventListener("click", closeLightbox);

    if (lightboxPrev) {
      lightboxPrev.addEventListener("click", () => {
        if (openers.length < 2) return;
        currentIndex = (currentIndex - 1 + openers.length) % openers.length;
        render();
      });
    }

    if (lightboxNext) {
      lightboxNext.addEventListener("click", () => {
        if (openers.length < 2) return;
        currentIndex = (currentIndex + 1) % openers.length;
        render();
      });
    }

    document.addEventListener("keydown", (event) => {
      if (!dialog.open) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        if (openers.length > 1) {
          currentIndex = (currentIndex - 1 + openers.length) % openers.length;
          render();
        }
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        if (openers.length > 1) {
          currentIndex = (currentIndex + 1) % openers.length;
          render();
        }
      }
    });

    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeLightbox();
    });

    dialog.addEventListener("close", () => {
      body.classList.remove("is-locked");
      body.classList.remove("lightbox-is-open");
      lightboxImage.classList.remove("is-loaded");
      lightboxImage.src = BLANK_PIXEL;
      lightboxImage.alt = "";
      if (lightboxStatus) lightboxStatus.textContent = "";
      currentIndex = -1;
      if (lastFocus && lastFocus.isConnected && typeof lastFocus.focus === "function") {
        lastFocus.focus({ preventScroll: true });
      }
    });

    dialog.addEventListener("cancel", () => {
      body.classList.remove("is-locked");
    });
  }

  /* -------------------------------------------------------
     Photographs develop in
     ------------------------------------------------------- */

  const prints = $$(".print__frame img");

  prints.forEach((image) => {
    if (!image.getAttribute("src")) return;

    const reveal = () => image.classList.add("is-loaded");

    if (image.complete && image.naturalWidth > 0) {
      reveal();
      return;
    }

    image.classList.add("is-printing");
    image.addEventListener("load", reveal, { once: true });
    image.addEventListener("error", reveal, { once: true });
  });

  /* -------------------------------------------------------
     Hero entrance
     ------------------------------------------------------- */

  const startHero = () => document.body.classList.add("is-loaded");

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(startHero).catch(startHero);
  } else {
    window.addEventListener("load", startHero, { once: true });
  }

  window.requestAnimationFrame(() => {
    window.setTimeout(startHero, 260);
  });

  /* -------------------------------------------------------
     Videos stay on their poster and load only when someone
     presses the native play button. No data is spent on autoplay.
     ------------------------------------------------------- */

  /* -------------------------------------------------------
     Book the space: bring the form forward
     ------------------------------------------------------- */

  const bookingPanel = $(".booking__panel--form");

  if (bookingPanel) {
    let spotTimer = 0;

    const showForm = () => {
      bookingPanel.classList.add("is-spotlight");
      window.clearTimeout(spotTimer);
      spotTimer = window.setTimeout(
        () => bookingPanel.classList.remove("is-spotlight"),
        2600
      );

      // When the form is stacked below the calendar, bring it to the middle.
      const rect = bookingPanel.getBoundingClientRect();
      const outOfView = rect.top > window.innerHeight * 0.55 || rect.bottom < 120;
      if (outOfView) {
        bookingPanel.scrollIntoView({
          behavior: reduceMotion ? "auto" : "smooth",
          block: "center"
        });
      }
    };

    $$('a[href="#book"], a[href$="#book"]').forEach((link) => {
      link.addEventListener("click", () => window.setTimeout(showForm, 80));
    });

    if (window.location.hash === "#book") {
      window.setTimeout(showForm, 260);
    }
  }
})();
