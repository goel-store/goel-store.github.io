#!/usr/bin/env python3
"""Remove original photos that are not needed by the published site.

The storefront loads optimized WebP copies from img/opt. Original photos are
still required in the deploy only when they are used as Open Graph images or
site-wide icons.
"""

from pathlib import Path
import generate_brand_pages as pages

ROOT = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT / "img"


def required_original_images(source: str) -> set[str]:
    needed = {
        "img/favicon.svg",
        "img/goel-share-card.png",
        "img/russianorthodox/hero-everyday.jpg",
    }
    needed.update(brand["image"] for brand in pages.BRANDS.values())
    needed.update(info["image"] for info in pages.CATEGORY_PAGES.values())
    needed.update(info["image"] for info in pages.SIMPLE_PAGES.values())
    for slug in pages.BRANDS:
        for product in pages.extract_products(source, slug):
            if product["image"]:
                needed.add(product["image"])
    return needed


def main() -> None:
    source = (ROOT / "index.html").read_text(encoding="utf-8")
    needed = required_original_images(source)
    removed = 0
    removed_bytes = 0
    for brand_dir in sorted(path for path in IMG_DIR.iterdir() if path.is_dir()):
        if brand_dir.name == "opt":
            continue
        for file in sorted(brand_dir.iterdir()):
            if not file.is_file():
                continue
            relative = file.relative_to(ROOT).as_posix()
            if relative in needed:
                continue
            removed_bytes += file.stat().st_size
            file.unlink()
            removed += 1
    print(f"Pruned {removed} unused original images ({removed_bytes / 1048576:.1f} MB) from the deploy")


if __name__ == "__main__":
    main()
