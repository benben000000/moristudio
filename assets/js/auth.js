/* =========================================================
   MORI STUDIO — desk sign-in
   Shared by the booking desk, analytics, the featured board
   and the site editor.

   The admin key is never saved in the browser. It is typed once,
   sent to the API over HTTPS, and swapped for a short-lived session
   token. The token lives in sessionStorage (this tab only) and is
   cleared on sign-out or when the server says it is no longer valid.
   ========================================================= */

(() => {
  "use strict";

  const CONFIG = window.MORI_CONFIG || {};
  const endpoint = String(CONFIG.endpoint || "");
  const TOKEN_KEY = "mori.deskSession.v1";
  const OLD_KEY = "mori.deskKey.v1";
  const CID_KEY = "mori.clientId.v1";

  const read = (area, key) => {
    try {
      return window[area].getItem(key) || "";
    } catch (error) {
      return "";
    }
  };
  const write = (area, key, value) => {
    try {
      window[area].setItem(key, value);
    } catch (error) {
      /* private mode: the token still works for this page load */
    }
  };
  const remove = (area, key) => {
    try {
      window[area].removeItem(key);
    } catch (error) {
      /* nothing to clear */
    }
  };

  // A random id for this browser, used only for rate limiting sign-ins.
  const randomPart = () => {
    try {
      const bytes = new Uint8Array(12);
      window.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);
    } catch (error) {
      return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
    }
  };

  let clientId = read("localStorage", CID_KEY);
  if (!/^[A-Za-z0-9_-]{6,48}$/.test(clientId)) {
    clientId = "c" + Date.now().toString(36) + randomPart();
    write("localStorage", CID_KEY, clientId);
  }

  const timeoutFetch = async (url, options, ms) => {
    if (typeof AbortController !== "function") return fetch(url, options);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), ms || 20000);
    try {
      return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
    } finally {
      window.clearTimeout(timer);
    }
  };

  const auth = {
    live: Boolean(endpoint),
    cid: () => clientId,

    token() {
      return read("sessionStorage", TOKEN_KEY);
    },

    setToken(value) {
      if (value) write("sessionStorage", TOKEN_KEY, value);
    },

    clear() {
      remove("sessionStorage", TOKEN_KEY);
      remove("sessionStorage", OLD_KEY);
    },

    isUnauthorized(data) {
      return Boolean(
        data &&
          data.ok === false &&
          (data.code === "unauthorized" || /not allowed/i.test(String(data.error || "")))
      );
    },

    // POST one JSON body. Adds the client id and the session token.
    async post(payload, timeoutMs) {
      if (!endpoint) throw new Error("No endpoint is set.");
      const body = Object.assign({ cid: clientId }, payload || {});
      if (!body.token && !body.key && auth.token()) body.token = auth.token();
      const response = await timeoutFetch(
        endpoint,
        {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(body),
          redirect: "follow"
        },
        timeoutMs || 20000
      );
      if (!response.ok) throw new Error(`The desk answered ${response.status}.`);
      return response.json();
    },

    // Swap the key for a short-lived session token. The key itself is not stored.
    async login(key) {
      const value = String(key || "").trim();
      if (!value) return { ok: false, code: "invalid", error: "Enter the desk key." };
      auth.clear();
      try {
        const data = await auth.post({ action: "login", key: value, token: "" });
        if (data && data.ok && data.token) {
          auth.setToken(data.token);
          return { ok: true };
        }
        return { ok: false, code: "unauthorized", error: "Not allowed." };
      } catch (error) {
        return { ok: false, code: "network", error: "The desk did not answer. Check the connection and try again." };
      }
    },

    async logout() {
      const token = auth.token();
      auth.clear();
      if (!endpoint || !token) return;
      try {
        await auth.post({ action: "logout", token });
      } catch (error) {
        /* the local token is already gone */
      }
    }
  };

  window.MoriAuth = auth;
})();
