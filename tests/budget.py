"""Size budget check for the Mori Studio site.

Starts a local static server, opens the home page and the archive in
headless Chromium, and measures what a first visit downloads.

Budgets (uncompressed on the local server, so real Netlify transfers are
smaller because of gzip/brotli):
  - index.html first load: under 1.5 MB
  - archive.html first load: under 4 MB (and it must not load all photos)
  - the full-size lightbox image: under 500 KB

Run:  python tests/budget.py
"""
from __future__ import annotations

import functools
import http.server
import os
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
HOME_BUDGET = 1_500_000
ARCHIVE_BUDGET = 4_000_000
LIGHTBOX_BUDGET = 500_000
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

failures: list[str] = []


def check(condition: bool, message: str) -> None:
    if condition:
        print(f"  ok  {message}")
    else:
        print(f"  FAIL {message}")
        failures.append(message)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):  # noqa: D401
        pass


def serve() -> tuple[socketserver.TCPServer, str]:
    handler = functools.partial(Quiet, directory=str(ROOT))
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{server.server_address[1]}"


def launch(pw):
    if os.path.exists(CHROME):
        return pw.chromium.launch(executable_path=CHROME, headless=True)
    return pw.chromium.launch(headless=True)


LCP_SCRIPT = """
window.__lcp = 0;
try {
  new PerformanceObserver((list) => {
    const entries = list.getEntries();
    if (entries.length) window.__lcp = entries[entries.length - 1].startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
} catch (error) {}
"""


def measure(page, url: str, label: str, budget: int) -> dict:
    sizes: list[tuple[int, str]] = []
    photo_urls: set[str] = set()

    def on_response(response):
        try:
            body = response.body()
        except Exception:
            return
        sizes.append((len(body), response.url))
        if "/assets/photos/" in response.url and response.status == 200:
            photo_urls.add(response.url.split("?")[0])

    page.on("response", on_response)
    page.goto(url, wait_until="load")
    page.wait_for_timeout(1800)
    page.remove_listener("response", on_response)

    total = sum(size for size, _ in sizes)
    top = sorted(sizes, reverse=True)[:6]
    lcp = page.evaluate("() => window.__lcp || 0")
    print(f"\n{label}: {total / 1024:.0f} KB across {len(sizes)} responses, LCP {lcp:.0f} ms")
    for size, src in top:
        print(f"    {size / 1024:7.1f} KB  {src.split('/')[-1][:60]}")
    check(total <= budget, f"{label} first load is {total / 1024:.0f} KB (budget {budget / 1024:.0f} KB)")
    return {"total": total, "photos": photo_urls, "responses": sizes}


def main() -> int:
    server, base = serve()
    try:
        with sync_playwright() as pw:
            browser = launch(pw)
            context = browser.new_context(viewport={"width": 1366, "height": 900})
            context.add_init_script(LCP_SCRIPT)
            page = context.new_page()

            home = measure(page, f"{base}/index.html", "Homepage", HOME_BUDGET)
            archive = measure(page, f"{base}/archive.html", "Archive", ARCHIVE_BUDGET)

            print("\nArchive photos on first load:", len(archive["photos"]))
            check(
                len(archive["photos"]) <= 20,
                f"archive loads {len(archive['photos'])} photos on first visit (not all 85)",
            )

            for name in ("index.html", "archive.html"):
                text = (ROOT / name).read_text(encoding="utf-8")
                check("<picture>" in text and 'type="image/avif"' in text and 'type="image/webp"' in text,
                      f"{name} uses picture with AVIF and WebP sources")
                check("srcset=" in text and "sizes=" in text, f"{name} sets srcset and sizes")

            full = []
            for pattern in ("assets/photos/*/*.webp", "assets/photos/*/*.avif"):
                for path in ROOT.glob(pattern):
                    if not path.name.endswith(("-480.webp", "-960.webp", "-480.avif", "-960.avif")):
                        full.append(path)
            largest = max(full, key=lambda p: p.stat().st_size)
            size = largest.stat().st_size
            print(f"\nLargest full lightbox image: {largest.name} {size / 1024:.0f} KB")
            check(size < LIGHTBOX_BUDGET, f"lightbox image is {size / 1024:.0f} KB (budget 500 KB)")
            check((ROOT / "assets" / "photos").exists(), "photos folder exists")

            browser.close()
    finally:
        server.shutdown()

    print()
    if failures:
        print(f"{len(failures)} budget check(s) failed")
        return 1
    print("all budget checks passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
