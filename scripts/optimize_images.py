"""Build web-friendly sizes for every photo in assets/photos.

For each original (jpg/png) the script writes, in the same folder:
  <name>-480.avif / <name>-480.webp
  <name>-960.avif / <name>-960.webp   (only when the original is wider than 960)
  <name>.webp  / <name>.avif          (full size, capped at 1600 px wide, for the lightbox)

Originals stay as the last <img> fallback. Safe to run again: it skips
files that are newer than their source unless --force is passed.

Run:  python scripts/optimize_images.py [--force]
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, features

ROOT = Path(__file__).resolve().parent.parent
PHOTOS = ROOT / "assets" / "photos"
WIDTHS = (480, 960)
MAX_FULL = 1600
AVIF_QUALITY = 52
WEBP_QUALITY = 80


def out_path(src: Path, suffix: str, ext: str) -> Path:
    return src.with_name(f"{src.stem}{suffix}.{ext}")


def make(src: Path, dst: Path, width: int, fmt: str, force: bool) -> None:
    if not force and dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
        return
    with Image.open(src) as im:
        im = im.convert("RGB")
        if im.width > width:
            height = round(im.height * width / im.width)
            im = im.resize((width, height), Image.LANCZOS)
        if fmt == "avif":
            im.save(dst, "AVIF", quality=AVIF_QUALITY, speed=6)
        else:
            im.save(dst, "WEBP", quality=WEBP_QUALITY, method=6)


def main() -> int:
    force = "--force" in sys.argv
    if not features.check("avif") or not features.check("webp"):
        raise SystemExit("Pillow needs AVIF and WebP support (pip install pillow).")
    sources = sorted(
        p for p in PHOTOS.glob("*/*") if p.suffix.lower() in {".jpg", ".jpeg", ".png"}
    )
    if not sources:
        raise SystemExit("No photos found in assets/photos.")
    written = 0
    for src in sources:
        with Image.open(src) as im:
            width, height = im.size
        for w in WIDTHS:
            if width <= w:
                continue
            for fmt in ("avif", "webp"):
                make(src, out_path(src, f"-{w}", fmt), w, fmt, force)
                written += 1
        full_w = min(width, MAX_FULL)
        for fmt in ("avif", "webp"):
            make(src, out_path(src, "", fmt), full_w, fmt, force)
            written += 1
    print(f"{len(sources)} photos, {written} outputs checked/written")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
