"""Frontend behaviour tests for the Mori Studio site.

Uses headless Chromium (Playwright for Python) and a mock Apps Script
endpoint, so no Google account or network is needed.

Run:  python tests/frontend_test.py
"""
from __future__ import annotations

import functools
import http.server
import json
import os
import socketserver
import sys
import threading
import time
import urllib.parse
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
SLOTS = ["09:00", "11:00", "13:00", "15:00", "17:00", "19:00"]
TEST_KEY = "msk_test_key_for_frontend_tests_only_123456"
TOKEN = "a" * 48
XSS = '<img src=x onerror="window.__xss=1">'

failures: list[str] = []


def check(condition: bool, message: str) -> None:
    if condition:
        print(f"  ok  {message}")
    else:
        print(f"  FAIL {message}")
        failures.append(message)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(Quiet, directory=str(ROOT))
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}"


def launch(pw):
    if os.path.exists(CHROME):
        return pw.chromium.launch(executable_path=CHROME, headless=True)
    return pw.chromium.launch(headless=True)


class MockDesk:
    """A small fake Apps Script endpoint."""

    def __init__(self):
        self.requests: list[dict] = []
        self.key = TEST_KEY
        self.token = TOKEN
        self.reject_token = False
        self.book_mode = "ok"          # ok | fail | timeout | taken | slow
        self.book_ref = "MS-TEST1"
        self.book_delay = 0.0

    def handle(self, route, request):
        url = request.url
        parsed = urllib.parse.urlparse(url)
        action = urllib.parse.parse_qs(parsed.query).get("action", [""])[0]
        body = None
        if request.method == "POST":
            try:
                body = json.loads(request.post_data or "{}")
            except Exception:
                body = {}
            action = body.get("action", action)
        record = {"action": action, "method": request.method, "query": parsed.query, "body": body}
        self.requests.append(record)

        def reply(data, status=200):
            route.fulfill(status=status, content_type="application/json",
                          headers={"Access-Control-Allow-Origin": "*"},
                          body=json.dumps(data))

        if action == "availability":
            q = urllib.parse.parse_qs(parsed.query)
            reply({"ok": True, "today": "2026-12-18", "booked": {}, "closed": [],
                   "slots": SLOTS, "from": q.get("from", [""])[0]})
            return
        if action == "content":
            reply({"ok": True, "content": {}, "archive": []})
            return
        if action == "visitor":
            reply({"ok": True, "booking": None})
            return
        if action == "track":
            reply({"ok": True, "saved": 0})
            return
        if action == "login":
            if body and body.get("key") == self.key:
                reply({"ok": True, "token": self.token})
            else:
                reply({"ok": False, "code": "unauthorized", "error": "Not allowed."})
            return
        if action == "logout":
            reply({"ok": True})
            return

        admin_actions = {"bookings", "status", "deleteBooking", "ops", "analytics", "saveContent",
                         "upload", "deleteMedia", "deleteArchive", "purgeOld", "changeKey"}
        if action in admin_actions:
            token = (body or {}).get("token", "")
            if self.reject_token or token != self.token:
                reply({"ok": False, "code": "unauthorized", "error": "Not allowed."})
                return
            if action == "changeKey":
                current = str((body or {}).get("current", "")).strip()
                nxt = str((body or {}).get("next", "")).strip()
                if current != self.key:
                    reply({"ok": False, "code": "invalid", "error": "The current desk key is not correct."})
                elif len(nxt) < 8:
                    reply({"ok": False, "code": "invalid", "error": "The new desk key must be 8 to 128 characters."})
                elif nxt == self.key:
                    reply({"ok": False, "code": "invalid", "error": "The new desk key must be different from the current one."})
                else:
                    self.key = nxt
                    self.token = "b" * 48
                    reply({"ok": True, "token": self.token})
                return
            if action == "bookings":
                reply({"ok": True, "bookings": [{
                    "ref": "MS-ROW001", "created": "2026-12-18T08:00:00Z", "name": XSS,
                    "email": "guest@example.com", "phone": "09170000000", "date": "2026-12-28",
                    "time": "11:00", "purpose": "Photography", "guests": 2, "notes": "note",
                    "status": "pending", "source": "website",
                }]})
                return
            if action == "ops":
                reply({"ok": True, "rows": [{"time": "2026-12-18 09:00:00", "action": "book",
                                              "ok": True, "code": "ok", "ref": "MS-ROW001"}],
                       "alerts": []})
                return
            if action == "analytics":
                reply({"ok": True, "range": {"from": "2026-11-19", "to": "2026-12-18", "days": 30},
                       "totals": {"visitors": 0, "sessions": 0, "views": 0, "events": 0,
                                  "booked": 0, "returning": 0, "conversion": 0},
                       "bookings": {"total": 0, "pending": 0, "confirmed": 0, "cancelled": 0},
                       "daily": [], "funnel": [], "sources": [], "campaigns": [], "pages": [],
                       "devices": [], "hours": [], "abandons": [], "abandonCount": 0})
                return
            reply({"ok": True})
            return

        if action == "book":
            if self.book_mode == "timeout":
                route.abort("timedout")
                return
            if self.book_mode == "fail":
                reply({"ok": False, "code": "server_error", "error": "The desk is busy. Please try again."})
                return
            if self.book_mode == "taken":
                reply({"ok": False, "code": "taken", "error": "That time was just taken. Please choose another."})
                return
            if self.book_delay:
                time.sleep(self.book_delay)
            reply({"ok": True, "booking": {"ref": self.book_ref, "date": (body or {}).get("date", ""),
                                           "time": (body or {}).get("time", ""), "status": "pending"}})
            return
        reply({"ok": False, "code": "bad_request", "error": "Unknown action."})


def attach_desk(context, desk: MockDesk):
    context.route("https://script.google.com/**", desk.handle)


def pick_slot(page):
    page.wait_for_selector(".booking__day:not([disabled])", timeout=8000)
    page.locator(".booking__day:not([disabled])").first.click()
    page.wait_for_selector(".booking__slot:not([disabled])", timeout=8000)
    page.locator(".booking__slot:not([disabled])").first.click()
    page.fill("#bookingName", "Test Guest")
    page.fill("#bookingEmail", "guest@example.com")
    page.fill("#bookingPhone", "0917 555 0101")


def new_context(browser, desk: MockDesk | None, **kwargs):
    kwargs.setdefault("viewport", {"width": 1280, "height": 900})
    context = browser.new_context(**kwargs)
    if desk:
        attach_desk(context, desk)
    else:
        context.route("https://script.google.com/**", lambda route, request: route.abort())
    return context


def main() -> int:
    server, base = serve()
    try:
        with sync_playwright() as pw:
            browser = launch(pw)

            # 1. The home page still works when the API is down -------------------
            print("\nHome page with a failed API")
            context = new_context(browser, None)
            page = context.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"{base}/index.html", wait_until="load")
            page.wait_for_timeout(600)
            check(page.locator("#bookingForm").is_visible(), "booking form is visible without the API")
            check(page.locator(".booking__day").count() > 0, "calendar still draws days from the local clock")
            pick_slot(page)
            page.click("#bookingSubmit")
            page.wait_for_timeout(700)
            check(page.locator("#bookingConfirm").is_hidden(), "no success panel when the API fails")
            check(len(page.locator("#bookingStatus").inner_text().strip()) > 0, "an error message is shown")
            check(page.locator("#bookingWebsite").count() == 1, "honeypot field exists")
            notice = page.locator(".booking__privacy")
            check(notice.count() == 1, "privacy notice sits beside the submit button")
            check("Google Sheet" in notice.inner_text(), "privacy notice names where data is stored")
            footer = page.locator(".site-footer__privacy").inner_text()
            check("booking form" in footer.lower(), "footer text is qualified about the booking form")
            check(not errors, f"no page errors on the home page ({errors[:1]})")
            context.close()

            # 2. Failed submit does not fake success -----------------------------
            print("\nBooking submit failure")
            desk = MockDesk()
            desk.book_mode = "fail"
            context = new_context(browser, desk)
            page = context.new_page()
            page.goto(f"{base}/index.html", wait_until="load")
            pick_slot(page)
            page.click("#bookingSubmit")
            page.wait_for_timeout(900)
            check(page.locator("#bookingConfirm").is_hidden(), "no fake success panel on error")
            check("busy" in page.locator("#bookingStatus").inner_text().lower(), "server error text is shown")
            check(page.locator("#bookingSubmit").is_enabled(), "submit button is re-enabled")
            context.close()

            # 2b. Timeout / network abort ---------------------------------------
            print("\nBooking submit timeout")
            desk = MockDesk()
            desk.book_mode = "timeout"
            context = new_context(browser, desk)
            page = context.new_page()
            page.goto(f"{base}/index.html", wait_until="load")
            pick_slot(page)
            page.click("#bookingSubmit")
            page.wait_for_timeout(1200)
            check(page.locator("#bookingConfirm").is_hidden(), "no fake success panel after a timeout")
            text = page.locator("#bookingStatus").inner_text()
            check("@gmail.com" in text or "could not" in text.lower(), "recovery message gives the studio email")
            check(page.locator("#bookingSubmit").is_enabled(), "submit button is re-enabled after timeout")
            context.close()

            # 3. Duplicate clicks are blocked, success needs a server ref --------
            print("\nDouble click and real success")
            desk = MockDesk()
            desk.book_delay = 0.7
            context = new_context(browser, desk)
            page = context.new_page()
            page.goto(f"{base}/index.html", wait_until="load")
            pick_slot(page)
            was_disabled = page.evaluate("""() => {
              const b = document.getElementById("bookingSubmit");
              b.click();
              const state = b.disabled;
              b.click(); b.click();
              return state;
            }""")
            check(was_disabled, "submit button is disabled while sending")
            page.wait_for_selector("#bookingConfirm:not([hidden])", timeout=5000)
            books = [r for r in desk.requests if r["action"] == "book"]
            check(len(books) == 1, f"only one booking request is sent on a triple click ({len(books)})")
            check(page.locator("#bookingRef").inner_text() == "MS-TEST1", "server reference is shown")
            check("not a confirmed booking" in page.locator("#bookingConfirmCopy").inner_text().lower(),
                  "confirmation says the request is not confirmed yet")
            payload = books[0]["body"] if books else {}
            check(bool(payload.get("idem")) and "elapsed" in payload and "hp" in payload,
                  "submit sends idem, elapsed and hp fields")
            context.close()

            # 4. Stale availability -------------------------------------------------
            print("\nShown taken slot")
            desk = MockDesk()
            desk.book_mode = "taken"
            context = new_context(browser, desk)
            page = context.new_page()
            page.goto(f"{base}/index.html", wait_until="load")
            pick_slot(page)
            before = len([r for r in desk.requests if r["action"] == "availability"])
            page.click("#bookingSubmit")
            page.wait_for_timeout(900)
            after = len([r for r in desk.requests if r["action"] == "availability"])
            check(page.locator("#bookingConfirm").is_hidden(), "taken slot does not show success")
            check("just taken" in page.locator("#bookingStatus").inner_text().lower(), "taken message is shown")
            check(after > before, "availability is fetched again after a taken response")
            context.close()

            # 5. Phone viewport -----------------------------------------------------
            print("\nPhone viewport (390 x 844)")
            context = new_context(browser, None, viewport={"width": 390, "height": 844})
            page = context.new_page()
            page.goto(f"{base}/index.html", wait_until="load")
            page.wait_for_timeout(500)
            overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            check(overflow <= 2, f"home page does not scroll sideways ({overflow}px)")
            href = page.locator(".hero__card a[href='#book'], a.space__cta-link").first.get_attribute("href")
            check(href == "#book", "hero book link points at the booking form")
            page.goto(f"{base}/archive.html", wait_until="load")
            page.wait_for_timeout(500)
            overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            check(overflow <= 2, f"archive does not scroll sideways ({overflow}px)")
            visible = page.locator(".archive-item:not(.is-hidden)").count()
            check(visible == 12, f"archive shows 12 photos first ({visible})")
            more = page.locator("#archiveMore")
            check(more.is_visible(), "show more button is visible")
            more.click()
            page.wait_for_timeout(200)
            visible = page.locator(".archive-item:not(.is-hidden)").count()
            check(visible == 24, f"show more adds 12 photos ({visible})")
            context.close()

            # 6. Keyboard -----------------------------------------------------------
            print("\nKeyboard navigation")
            context = new_context(browser, None)
            page = context.new_page()
            page.goto(f"{base}/index.html", wait_until="load")
            page.keyboard.press("Tab")
            focused = page.evaluate("() => document.activeElement.className")
            check("skip-link" in focused, f"first Tab lands on the skip link ({focused})")
            page.goto(f"{base}/archive.html", wait_until="load")
            page.wait_for_timeout(400)
            page.locator(".archive-item:not(.is-hidden) .print__frame").first.focus()
            outline = page.evaluate("() => getComputedStyle(document.activeElement).outlineStyle")
            check(outline != "none", f"photo button shows a focus outline ({outline})")
            page.keyboard.press("Enter")
            page.wait_for_timeout(200)
            check(page.evaluate("() => document.getElementById('lightbox').open"), "Enter opens the lightbox")
            context.close()

            # 7. Reduced motion setting ---------------------------------------------
            print("\nReduced motion setting")
            context = new_context(browser, None, reduced_motion="reduce")
            page = context.new_page()
            page.goto(f"{base}/index.html", wait_until="load")
            page.wait_for_timeout(600)
            bird = page.evaluate("() => getComputedStyle(document.getElementById('bird')).display")
            check(bird == "block", f"bird stays visible with reduced motion ({bird})")
            scroll = page.evaluate("() => getComputedStyle(document.documentElement).scrollBehavior")
            check(scroll == "smooth", f"scroll behavior stays smooth ({scroll})")
            duration = page.evaluate("() => getComputedStyle(document.querySelector('.reveal')).transitionDuration")
            check(duration != "1e-05s" and duration != "0s", f"reveal keeps its transition ({duration})")
            context.close()

            # 8. Admin gate ---------------------------------------------------------
            print("\nAdmin desk")
            desk = MockDesk()
            context = new_context(browser, desk)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"{base}/studio-admin.html", wait_until="load")
            page.wait_for_timeout(400)
            check(page.locator("#adminLock").is_visible(), "login screen is visible")
            check(page.locator("#adminPanel").is_hidden(), "dashboard is hidden on first load")
            admin_before = [r for r in desk.requests if r["action"] in ("bookings", "ops", "content", "status", "deleteBooking")]
            check(len(admin_before) == 0, f"no admin data is fetched before login ({[r['action'] for r in admin_before]})")
            check(page.locator("#adminLock").inner_html().find("guest@example.com") == -1, "no booking data in the page")
            page.fill("#adminKeyInput", "wrong-key")
            page.click("#adminKeySubmit")
            page.wait_for_timeout(400)
            check(page.locator("#adminPanel").is_hidden(), "wrong key keeps the dashboard hidden")
            check("Not allowed" in page.locator("#adminLockMsg").inner_text(), "wrong key gets a generic error")
            page.fill("#adminKeyInput", TEST_KEY)
            page.click("#adminKeySubmit")
            page.wait_for_selector("#adminPanel:not([hidden])", timeout=5000)
            page.wait_for_timeout(500)
            check(page.locator("#adminLock").is_hidden(), "login screen hides after sign-in")
            check(page.locator(".admin-row").count() >= 1, "bookings render after sign-in")
            check(not page.evaluate("() => window.__xss"), "booking values are escaped, not run as HTML")
            check(XSS in page.locator("#adminList").inner_text(), "escaped booking name is shown as text")
            check("admin-ops__row" in page.locator("#adminOpsList").inner_html(), "ops log renders")
            token_stored = page.evaluate("() => sessionStorage.getItem('mori.deskSession.v1')")
            key_stored = page.evaluate("() => sessionStorage.getItem('mori.deskKey.v1')")
            check(token_stored == TOKEN, "session token is kept in sessionStorage")
            check(key_stored is None, "raw key is not stored in the browser")

            # Reload with a valid short session: still unlocked after the server confirms.
            page.reload(wait_until="load")
            page.wait_for_selector("#adminPanel:not([hidden])", timeout=5000)
            check(page.locator("#adminLock").is_hidden(), "reload keeps the desk open while the session is valid")

            # Change the desk key from the dashboard.
            page.fill("#adminCurrentKey", "wrong-current-key")
            page.fill("#adminNewKey", "my new desk password")
            page.fill("#adminConfirmKey", "my new desk password")
            page.click("#adminKeyChangeSubmit")
            page.wait_for_timeout(400)
            check("not correct" in page.locator("#adminKeyChangeMsg").inner_text().lower(),
                  "change key refuses a wrong current key")
            page.fill("#adminCurrentKey", TEST_KEY)
            page.fill("#adminNewKey", "my new desk password")
            page.fill("#adminConfirmKey", "a different password")
            page.click("#adminKeyChangeSubmit")
            page.wait_for_timeout(300)
            check("not the same" in page.locator("#adminKeyChangeMsg").inner_text().lower(),
                  "change key refuses two different new keys")
            page.fill("#adminCurrentKey", TEST_KEY)
            page.fill("#adminNewKey", "my new desk password")
            page.fill("#adminConfirmKey", "my new desk password")
            page.click("#adminKeyChangeSubmit")
            page.wait_for_timeout(500)
            check("changed" in page.locator("#adminKeyChangeMsg").inner_text().lower(),
                  "desk key change is confirmed")
            check(page.locator("#adminPanel").is_visible(), "desk stays open after the key change")
            changed_token = page.evaluate("() => sessionStorage.getItem('mori.deskSession.v1')")
            check(changed_token == "b" * 48, "browser keeps the new session token")
            check(page.evaluate("() => document.getElementById('adminCurrentKey').value") == "",
                  "key fields are cleared after the change")
            check(page.locator("#adminOpsList").inner_text().strip() != "", "dashboard still loads after the key change")
            desk.key = TEST_KEY
            desk.token = TOKEN

            # Log out.
            page.click("#adminLockButton")
            page.wait_for_timeout(500)
            check(page.locator("#adminPanel").is_hidden(), "lock button hides the dashboard")
            check(page.evaluate("() => sessionStorage.getItem('mori.deskSession.v1')") is None, "lock clears the token")

            # Expired / rejected token locks the page again.
            page.fill("#adminKeyInput", TEST_KEY)
            page.click("#adminKeySubmit")
            page.wait_for_selector("#adminPanel:not([hidden])", timeout=5000)
            page.wait_for_timeout(300)
            desk.reject_token = True
            page.click("#adminRefresh")
            page.wait_for_timeout(700)
            check(page.locator("#adminPanel").is_hidden(), "server rejection locks the desk again")
            check("session ended" in page.locator("#adminLockMsg").inner_text().lower(), "expired session message is shown")
            check(not errors, f"no page errors on the admin desk ({errors[:1]})")
            context.close()

            # 9. Every locked page uses the same lock card -----------------------
            print("\nShared lock card")

            def assert_lock_card(page, card_sel, input_sel, hidden_sel=None):
                card = page.locator(card_sel)
                check(card.is_visible(), f"{card_sel} lock card is visible")
                check("lock-card" in (card.get_attribute("class") or ""),
                      f"{card_sel} uses the shared lock-card class")
                check(page.locator(f"{card_sel} .lock-card__copy").is_visible(),
                      f"{card_sel} shows the copy line")
                check(page.locator(input_sel).is_visible(), f"{card_sel} shows the desk key field")
                btn = page.locator(f"{card_sel} .lock-card__btn")
                check(btn.count() == 1 and btn.inner_text().strip().lower() == "open",
                      f"{card_sel} shows the black open button")
                if hidden_sel:
                    check(page.locator(hidden_sel).is_hidden(),
                          f"{card_sel} hides private content before sign-in")

            style_probe = """(sel) => {
                const el = document.querySelector(sel);
                const c = getComputedStyle(el);
                const i = getComputedStyle(el.querySelector('input'));
                const b = getComputedStyle(el.querySelector('.lock-card__btn'));
                return [c.maxWidth, c.paddingTop, c.borderTopWidth, c.borderTopColor,
                        c.backgroundColor, i.fontSize, i.borderBottomWidth,
                        b.backgroundColor, b.color].join('|');
            }"""

            shared_desk = MockDesk()

            # Featured post is the reference design.
            context = new_context(browser, shared_desk)
            page = context.new_page()
            page.goto(f"{base}/featured.html", wait_until="load")
            page.wait_for_timeout(300)
            assert_lock_card(page, "#fpLock", "#fpKeyInput", "#fpBody")
            baseline = page.evaluate(style_probe, "#fpLock")
            page.fill("#fpKeyInput", "wrong-key")
            page.click("#fpLock .lock-card__btn")
            page.wait_for_timeout(400)
            check(page.locator("#fpLock").is_visible(), "featured stays locked after a wrong key")
            check("Not allowed" in page.locator("#fpLockMsg").inner_text(),
                  "featured wrong key gets a generic error")
            context.close()

            # Booking desk.
            context = new_context(browser, shared_desk)
            page = context.new_page()
            page.goto(f"{base}/studio-admin.html", wait_until="load")
            page.wait_for_timeout(300)
            assert_lock_card(page, "#adminLock", "#adminKeyInput", "#adminPanel")
            check(page.evaluate(style_probe, "#adminLock") == baseline,
                  "booking desk lock has the same style as the featured lock")
            context.close()

            # Analytics.
            context = new_context(browser, shared_desk)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"{base}/analytics.html", wait_until="load")
            page.wait_for_timeout(400)
            assert_lock_card(page, "#anLockScreen", "#anKeyInput", "#anPanel")
            check(page.evaluate(style_probe, "#anLockScreen") == baseline,
                  "analytics lock has the same style as the featured lock")
            page.fill("#anKeyInput", "wrong-key")
            page.click("#anLockScreen .lock-card__btn")
            page.wait_for_timeout(400)
            check(page.locator("#anLockScreen").is_visible() and page.locator("#anPanel").is_hidden(),
                  "analytics stays locked after a wrong key")
            check("Not allowed" in page.locator("#anLockMsg").inner_text(),
                  "analytics wrong key gets a generic error")
            page.fill("#anKeyInput", TEST_KEY)
            page.click("#anLockScreen .lock-card__btn")
            page.wait_for_selector("#anPanel:not([hidden])", timeout=5000)
            page.wait_for_timeout(400)
            check(page.locator("#anLockScreen").is_hidden(), "analytics lock card hides after sign-in")
            check(page.locator("#anStats .admin-stat").count() >= 1, "analytics dashboard renders after sign-in")
            page.click("#anLock")
            page.wait_for_timeout(400)
            check(page.locator("#anLockScreen").is_visible() and page.locator("#anPanel").is_hidden(),
                  "analytics lock button shows the lock card again")
            check(not errors, f"no page errors on analytics ({errors[:1]})")
            context.close()

            # Site editor on the home page.
            context = new_context(browser, shared_desk)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"{base}/index.html?edit=1", wait_until="load")
            page.wait_for_selector(".lock-card--overlay:not([hidden])", timeout=5000)
            page.wait_for_timeout(300)
            assert_lock_card(page, ".lock-card--overlay", "#editKeyInput")
            check(page.evaluate(style_probe, ".lock-card--overlay") == baseline,
                  "site editor lock has the same style as the featured lock")
            check(page.evaluate("() => getComputedStyle(document.querySelector('.lock-card--overlay')).position") == "fixed",
                  "site editor lock floats over the page")
            page.fill("#editKeyInput", "wrong-key")
            page.click(".lock-card--overlay .lock-card__btn")
            page.wait_for_timeout(400)
            check(page.locator(".lock-card--overlay").is_visible(), "site editor stays locked after a wrong key")
            check("Not allowed" in page.locator("#editLockMsg").inner_text(),
                  "site editor wrong key gets a generic error")
            check(not errors, f"no page errors on the site editor lock ({errors[:1]})")
            context.close()

            browser.close()
    finally:
        server.shutdown()

    print()
    if failures:
        print(f"{len(failures)} frontend check(s) failed")
        return 1
    print("all frontend checks passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
