#!/usr/bin/env python3
"""Generate static share pages with page-specific Open Graph data.

The storefront is a single index.html. Link previews, however, need real HTML
with per-page meta tags. This script copies index.html into:
  <brand>/index.html
  <brand>/<product>/index.html
  <catalog>/index.html and catalog/<category>/index.html
  <country>/index.html
  <cart>/index.html
Each copy gets <base href="/"> so relative assets keep loading from the root.
"""

from pathlib import Path
import json
import re
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://goel-store.github.io"

BRANDS = {
    "godderob": {
        "name": "Godderob",
        "title": "Godderob — христианская одежда",
        "description": "Godderob — белорусский бренд христианской одежды: футболки, свитшоты, худи и аксессуары. Заказать на платформе GO’EL.",
        "image": "img/godderob/shepherd-emerald-01.jpg",
    },
    "sote": {
        "name": "Sote_m",
        "title": "Sote_m — одежда с христианскими принтами",
        "description": "Sote_m — белорусский бренд одежды с христианскими принтами: футболки, худи, лонгсливы. Заказать на платформе GO’EL.",
        "image": "img/sote/jesus-01.jpg",
    },
    "art": {
        "name": "Jesus Saves",
        "title": "Jesus Saves — христианская одежда",
        "description": "Jesus Saves — российский бренд христианской одежды: футболки и свитшоты с христианскими принтами. Заказать на платформе GO’EL.",
        "image": "img/art/women-strength-black-white-03.jpg",
    },
    "amenshop": {
        "name": "AMENSHOP",
        "title": "AMENSHOP — христианская одежда",
        "description": "AMENSHOP — российский бренд христианской одежды: свитшоты и футболки с христианскими принтами. Заказать на платформе GO’EL.",
        "image": "img/amenshop/proverbs-sweatshirt-beige-01.jpg",
    },
    "russianorthodox": {
        "name": "4:13",
        "title": "4:13 — христианская одежда",
        "description": "4:13 — российский бренд христианской одежды: футболки, худи, лонгсливы и куртки с христианскими принтами. Заказать на платформе GO’EL.",
        "image": "img/russianorthodox/tee-lavra-01.jpg",
    },
    "echo": {
        "name": "ECHO",
        "title": "ECHO — христианская одежда",
        "description": "ECHO — белорусский бренд христианской одежды: футболки и лонгсливы с христианскими принтами. Заказать на платформе GO’EL.",
        "image": "img/goel-share-card.png",
    },
}

CATEGORY_PAGES = {
    "tshirts": {
        "title": "Футболки — христианская одежда",
        "description": "Футболки христианских брендов с христианскими принтами. Выбрать и заказать на платформе GO’EL.",
        "image": "img/godderob/godderob-healed.jpg",
    },
    "sweatshirts": {
        "title": "Свитшоты — христианская одежда",
        "description": "Свитшоты христианских брендов с христианскими принтами. Выбрать и заказать на платформе GO’EL.",
        "image": "img/godderob/oduvanchik-pink-chat-01.jpg",
    },
    "hoodies": {
        "title": "Худи — христианская одежда",
        "description": "Худи христианских брендов с христианскими принтами. Выбрать и заказать на платформе GO’EL.",
        "image": "img/sote/stay-calm-01.jpg",
    },
    "zipHoodies": {
        "title": "Зип-худи — христианская одежда",
        "description": "Зип-худи христианских брендов с христианскими принтами. Выбрать и заказать на платформе GO’EL.",
        "image": "img/russianorthodox/hoodie-zip-navy-01.jpg",
    },
    "longSleeves": {
        "title": "Лонгсливы — христианская одежда",
        "description": "Лонгсливы христианских брендов с христианскими принтами. Выбрать и заказать на платформе GO’EL.",
        "image": "img/godderob/by-jesus-manager-new.png",
    },
    "jackets": {
        "title": "Куртки — христианская одежда",
        "description": "Куртки христианских брендов. Выбрать и заказать на платформе GO’EL.",
        "image": "img/russianorthodox/jacket-one-thirteen-01.jpg",
    },
    "halfZips": {
        "title": "Полузипы — христианская одежда",
        "description": "Полузипы христианских брендов с христианскими принтами. Выбрать и заказать на платформе GO’EL.",
        "image": "img/godderob/godderob-oduv-yellow.jpg",
    },
    "caps": {
        "title": "Кепки — христианская одежда",
        "description": "Кепки христианских брендов. Выбрать и заказать на платформе GO’EL.",
        "image": "img/godderob/godderob-cap-01.jpg",
    },
    "beanies": {
        "title": "Шапки — христианская одежда",
        "description": "Шапки христианских брендов. Выбрать и заказать на платформе GO’EL.",
        "image": "img/godderob/godderob-beanie-jlc-01.jpg",
    },
}

SIMPLE_PAGES = {
    "catalog": {
        "title": "Каталог христианской одежды",
        "description": "Все товары христианских брендов Godderob, Sote_m, Jesus Saves, AMENSHOP, 4:13 и ECHO в одном каталоге. Заказать на платформе GO’EL.",
        "image": "img/goel-share-card.png",
    },
    "belarus": {
        "title": "Беларусь — христианская одежда",
        "description": "Христианская одежда белорусских брендов Godderob, Sote_m и ECHO. Заказать на платформе GO’EL.",
        "image": "img/sote/jesus-01.jpg",
    },
    "russia": {
        "title": "Россия — христианская одежда",
        "description": "Христианская одежда российских брендов Jesus Saves, AMENSHOP и 4:13. Заказать на платформе GO’EL.",
        "image": "img/art/women-strength-black-white-03.jpg",
    },
    "cart": {
        "title": "Корзина",
        "description": "Ваша корзина на платформе GO’EL.",
        "image": "img/goel-share-card.png",
    },
}

DROP_PATTERNS = [
    r'\n\s*<base href="/"[^>]*>',
    r'\n\s*<meta name="description"[^>]*>',
    r'\n\s*<link rel="canonical"[^>]*>',
    r'\n\s*<meta property="og:[^"]+"[^>]*>',
    r'\n\s*<meta name="twitter:[^"]+"[^>]*>',
    r'\n\s*<title[^>]*>.*?</title>',
    r'\n\s*<link rel="preload" as="image"[^>]*data-hero-preload[^>]*>',
]

ITEM_PATTERN = re.compile(r'name:\s*"([^"]+)"\s*,\s*\n\s*slug:\s*"([^"]+)"')
PHOTO_PATTERN = re.compile(r'photos:\s*\[\s*"([^"]+)"|photo:\s*"([^"]+)"')
PRICE_PATTERN = re.compile(r'price:\s*"([^"]+)"')


def og_image(image: str) -> str:
    match = re.match(r'img/([a-z0-9_-]+)/(.+)\.(?:jpe?g|png)$', image, re.I)
    if match:
        return f"img/opt/og/{match.group(1)}/{match.group(2)}-1200.jpg"
    return image


def og_url(image: str) -> str:
    return f"{SITE}/{og_image(image)}"


def product_offer(price: str) -> dict | None:
    match = re.match(r'^(\d+(?:[.,]\d+)?)\s*(.*)$', str(price or '').strip())
    if not match:
        return None
    currency = match.group(2).strip()
    if currency in ('', 'BYN', 'бр'):
        code = 'BYN'
    elif currency in ('₽', 'RUB', 'руб', 'руб.'):
        code = 'RUB'
    else:
        return None
    return {
        "@type": "Offer",
        "price": match.group(1).replace(",", "."),
        "priceCurrency": code,
        "itemCondition": "https://schema.org/NewCondition",
    }


def collection_jsonld(name: str, description: str, url: str) -> dict:
    return {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "name": name,
        "description": description,
        "url": url,
        "isPartOf": {"@type": "WebSite", "name": "GO’EL", "url": f"{SITE}/"},
    }


def product_jsonld(brand: dict, product: dict, url: str) -> dict:
    data = {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": product["name"],
        "image": [og_url(product["image"])],
        "brand": {"@type": "Brand", "name": brand["name"]},
        "url": url,
    }
    offer = product_offer(product.get("price", ""))
    if offer:
        offer["url"] = url
        data["offers"] = offer
    return data


def brand_sections(source: str) -> dict[str, str]:
    start = source.index("const brands = {")
    end = source.index("\n};\n\n    Object.keys(brands)", start)
    block = source[start:end]
    starts = [(match.group(1), match.start()) for match in re.finditer(r'\n  ([a-z][a-z0-9_-]*): \{', block)]
    sections = {}
    for index, (slug, position) in enumerate(starts):
        if slug not in BRANDS:
            continue
        next_position = starts[index + 1][1] if index + 1 < len(starts) else len(block)
        sections[slug] = block[position:next_position]
    return sections


def extract_products(source: str, slug: str) -> list[dict]:
    section = brand_sections(source).get(slug, "")
    matches = list(ITEM_PATTERN.finditer(section))
    products = []
    for index, match in enumerate(matches):
        name, item_slug = match.group(1), match.group(2)
        next_start = matches[index + 1].start() if index + 1 < len(matches) else len(section)
        block = section[match.start():next_start]
        header = block.split("variants:", 1)[0]
        if re.search(r'\bhidden:\s*true\b', header):
            continue
        visible_variants = [
            line for line in block.splitlines()
            if re.match(r'\s*\{\s*tone:', line) and not re.search(r'\bhidden:\s*true\b', line)
        ]
        details = "\n".join(visible_variants) or block
        photo = PHOTO_PATTERN.search(details)
        price = PRICE_PATTERN.search(details)
        image = (photo.group(1) or photo.group(2)) if photo else ""
        products.append({
            "slug": item_slug,
            "name": name,
            "image": image,
            "price": price.group(1) if price else "",
        })
    return products


def build_page(html: str, page: dict) -> str:
    for pattern in DROP_PATTERNS:
        html = re.sub(pattern, "", html, count=0 if "og:" in pattern or "twitter:" in pattern else 1)
    meta = (
        '<base href="/">\n'
        '  <meta name="description" content="{description}">\n'
        '  <link rel="canonical" href="{url}">\n'
        '  <meta property="og:type" content="website">\n'
        '  <meta property="og:site_name" content="GO’EL">\n'
        '  <meta property="og:url" content="{url}">\n'
        '  <meta property="og:title" content="{title}">\n'
        '  <meta property="og:description" content="{description}">\n'
        '  <meta property="og:image" content="{image}">\n'
        '  <meta property="og:locale" content="ru_RU">\n'
        '  <meta name="twitter:card" content="summary_large_image">\n'
        '  <meta name="twitter:title" content="{title}">\n'
        '  <meta name="twitter:description" content="{description}">\n'
        '  <meta name="twitter:image" content="{image}">\n'
        '  <title>{title} | GO’EL</title>\n'
        '  <script>window.__brandSharePage = "{flag}";</script>'
    ).format(**page)
    if page.get("jsonld"):
        jsonld = json.dumps(page["jsonld"], ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
        meta += f'\n  <script type="application/ld+json">{jsonld}</script>'
    html = html.replace('<section id="home" class="view on">', '<section id="home" class="view">', 1)
    return html.replace("<head>", "<head>\n  " + meta, 1)


def write_page(route: str, page: dict, html: str) -> None:
    target_dir = ROOT.joinpath(*route.split("/"))
    target_dir.mkdir(parents=True, exist_ok=True)
    (target_dir / "index.html").write_text(build_page(html, page), encoding="utf-8")


def write_crawl_files(source: str) -> int:
    paths = ["/"]
    for slug in BRANDS:
        paths.append(f"/{slug}/")
        for product in extract_products(source, slug):
            paths.append(f"/{slug}/{product['slug']}/")
    paths.append("/catalog/")
    paths.extend(f"/catalog/{category}/" for category in CATEGORY_PAGES)
    paths.extend(f"/{route}/" for route in SIMPLE_PAGES if route in {"belarus", "russia"})
    paths.extend(["/delivery.html", "/privacy.html"])
    urls = list(dict.fromkeys(f"{SITE}{path}" for path in paths))
    (ROOT / "robots.txt").write_text(
        f"User-agent: *\nAllow: /\nSitemap: {SITE}/sitemap.xml\n",
        encoding="utf-8",
    )
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        *(f"  <url><loc>{escape(url)}</loc></url>" for url in urls),
        "</urlset>",
    ]
    (ROOT / "sitemap.xml").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return len(urls)


def main() -> None:
    source = (ROOT / "index.html").read_text(encoding="utf-8")
    for slug, brand in BRANDS.items():
        target_dir = ROOT / slug
        target_dir.mkdir(exist_ok=True)
        page = {
            "title": brand["title"],
            "description": brand["description"],
            "image": og_url(brand["image"]),
            "url": f"{SITE}/{slug}/",
            "flag": slug,
            "jsonld": collection_jsonld(brand["title"], brand["description"], f"{SITE}/{slug}/"),
        }
        (target_dir / "index.html").write_text(build_page(source, page), encoding="utf-8")
        products = extract_products(source, slug)
        for product in products:
            price = f" Цена: {product['price']}." if product["price"] else ""
            product_url = f"{SITE}/{slug}/{product['slug']}/"
            product_image = product["image"] or brand["image"]
            page = {
                "title": f"{product['name']} — {brand['name']}",
                "description": f"{product['name']} от {brand['name']}.{price} Заказать на платформе GO’EL.",
                "image": og_url(product_image),
                "url": product_url,
                "flag": slug,
                "jsonld": product_jsonld(brand, {**product, "image": product_image}, product_url),
            }
            product_dir = target_dir / product["slug"]
            product_dir.mkdir(exist_ok=True)
            (product_dir / "index.html").write_text(build_page(source, page), encoding="utf-8")
        print(f"{slug}: brand page + {len(products)} product pages")

    for category, info in CATEGORY_PAGES.items():
        category_url = f"{SITE}/catalog/{category}/"
        page = {
            "title": info["title"],
            "description": info["description"],
            "image": og_url(info["image"]),
            "url": category_url,
            "flag": "catalog",
            "jsonld": collection_jsonld(info["title"], info["description"], category_url),
        }
        write_page(f"catalog/{category}", page, source)

    for route, info in SIMPLE_PAGES.items():
        simple_url = f"{SITE}/{route}/"
        page = {
            "title": info["title"],
            "description": info["description"],
            "image": og_url(info["image"]),
            "url": simple_url,
            "flag": route,
        }
        if route != "cart":
            page["jsonld"] = collection_jsonld(info["title"], info["description"], simple_url)
        write_page(route, page, source)

    sitemap_urls = write_crawl_files(source)
    print(f"catalog, {len(CATEGORY_PAGES)} categories, countries, cart, sitemap ({sitemap_urls} URLs)")


if __name__ == "__main__":
    main()
