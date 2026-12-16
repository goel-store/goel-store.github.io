#!/usr/bin/env python3
"""Remove original photos that are not needed by the published site.

The storefront loads optimized WebP copies from img/opt and optimized JPEG
Open Graph previews from img/opt/og. Only site-wide icons and the reserved
hero photo stay as originals in the deploy.
"""

from pathlib import Path
import generate_brand_pages as pages

ROOT = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT / "img"
KEEP_ORIGINALS = {
    "img/favicon.svg",
    "img/goel-share-card.png",
    "img/russianorthodox/hero-everyday.jpg",
}


def og_source_images(source: str) -> set[str]:
    images = {brand["image"] for brand in pages.BRANDS.values()}
    images.update(info["image"] for info in pages.CATEGORY_PAGES.values())
    images.update(info["image"] for info in pages.SIMPLE_PAGES.values())
    for slug in pages.BRANDS:
        for product in pages.extract_products(source, slug):
            if product["image"]:
                images.add(product["image"])
    return images


def main() -> None:
    source = (ROOT / "index.html").read_text(encoding="utf-8")
    needed_og = {pages.og_image(image) for image in og_source_images(source)}
    missing = sorted(relative for relative in needed_og if not (ROOT / relative).exists())
    if missing:
        raise SystemExit(f"Missing Open Graph images: {missing[:10]}")

    removed = 0
    removed_bytes = 0
    for brand_dir in sorted(path for path in IMG_DIR.iterdir() if path.is_dir()):
        if brand_dir.name == "opt":
            continue
        for file in sorted(brand_dir.iterdir()):
            if not file.is_file():
                continue
            relative = file.relative_to(ROOT).as_posix()
            if relative in KEEP_ORIGINALS:
                continue
            removed_bytes += file.stat().st_size
            file.unlink()
            removed += 1

    og_dir = IMG_DIR / "opt" / "og"
    if og_dir.exists():
        for file in sorted(path for path in og_dir.rglob("*") if path.is_file()):
            relative = file.relative_to(ROOT).as_posix()
            if relative in needed_og:
                continue
            removed_bytes += file.stat().st_size
            file.unlink()
            removed += 1
    print(f"Pruned {removed} unused deploy images ({removed_bytes / 1048576:.1f} MB)")


if __name__ == "__main__":
    main()
