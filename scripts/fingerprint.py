"""Add ?v=<content hash> to every CSS and JS reference in the HTML pages.

Assets under /assets/css/ and /assets/js/ are served with a one-year
immutable cache header, so each change needs a new URL. Run this script
before every commit that touches a stylesheet or script.

Run:  python scripts/fingerprint.py
"""
from __future__ import annotations

import hashlib
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATTERN = re.compile(r'((?:src|href)=")((?:/?assets/(?:css|js)/[^"?#]+))(?:\?v=[^"#]*)?(")')


def digest(path: Path) -> str:
    return hashlib.sha1(path.read_bytes()).hexdigest()[:10]


def main() -> int:
    changed = 0
    for page in sorted(ROOT.glob("*.html")):
        with open(page, encoding="utf-8", newline="") as handle:
            text = handle.read()
        updates = 0

        def repl(match: re.Match[str]) -> str:
            nonlocal updates
            rel = match.group(2).lstrip("/")
            target = ROOT / rel
            if not target.is_file():
                return match.group(0)
            updates += 1
            return f"{match.group(1)}{match.group(2)}?v={digest(target)}{match.group(3)}"

        out = PATTERN.sub(repl, text)
        if out != text:
            with open(page, "w", encoding="utf-8", newline="") as handle:
                handle.write(out)
            changed += 1
            print(f"{page.name}: {updates} references")
    if not changed:
        print("all references already fingerprinted")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
