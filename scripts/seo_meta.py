"""Adds social-sharing tags and structured data (JSON-LD) to every static page.

Run from the repo root after adding or editing a page:

    python3 scripts/seo_meta.py

For each */index.html it writes one block between <!-- SEO:START --> and <!-- SEO:END -->,
right after the canonical link: Open Graph and Twitter tags built from the page's own <title>,
meta description and canonical URL, plus JSON-LD (a BreadcrumbList on every page but the home
page, WebSite + Organization on the home page, TechArticle on error, guide and comparison pages).
Re-running it replaces the block, so it is safe to run any number of times.

worker/html.ts (seoHead) writes the same block for the server-rendered pages; keep them in step.
scripts/build_knowledge_pages.py calls apply() on the pages it generates.
"""
from __future__ import annotations

import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://www.kaden.co.nz"
SITE_NAME = "Kaden's DevPrep Hub"
OG_IMAGE = f"{SITE}/assets/img/og-default.jpg"
BRAND_SUFFIX = re.compile(r"\s*\|\s*Kaden(?:'|&#x27;|&#39;)s DevPrep Hub\s*$")

START = "<!-- SEO:START -->"
END = "<!-- SEO:END -->"
BLOCK = re.compile(r"\n?<!-- SEO:START -->.*?<!-- SEO:END -->", re.S)

# Breadcrumb names for section folders (other folders use their page's <h1>).
SECTION_NAMES = {
    "interview": "Interview",
    "knowledge": "Knowledge",
    "tools": "Tools",
    "guides": "Guides",
    "compare": "Compare",
    "challenges": "Code challenges",
    "errors": "Errors",
    "about": "About",
    "contact": "Contact",
    "privacy": "Privacy",
    "terms": "Terms",
    "cookie-policy": "Cookie policy",
}

SKIP_DIRS = {"node_modules", ".wrangler", ".git", "docs", "assets", "scripts", "worker", "migrations"}


def json_ld(data: dict) -> str:
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    # Never let page text close the script element.
    text = text.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    return f'<script type="application/ld+json">{text}</script>'


def strip_brand(title: str) -> str:
    return BRAND_SUFFIX.sub("", title).strip()


# Inline (not an @id reference): Google does not resolve @id links across pages.
PUBLISHER = {"@type": "Organization", "name": SITE_NAME, "url": f"{SITE}/",
             "logo": {"@type": "ImageObject", "url": f"{SITE}/apple-touch-icon.png"}}


def website_ld() -> list[dict]:
    return [
        {
            "@context": "https://schema.org",
            "@type": "WebSite",
            "@id": f"{SITE}/#website",
            "name": SITE_NAME,
            "alternateName": "DevPrep Hub",
            "url": f"{SITE}/",
            "inLanguage": "en",
            "publisher": {"@id": f"{SITE}/#organization"},
        },
        {
            "@context": "https://schema.org",
            "@type": "Organization",
            "@id": f"{SITE}/#organization",
            "name": SITE_NAME,
            "url": f"{SITE}/",
            "logo": f"{SITE}/apple-touch-icon.png",
        },
    ]


def breadcrumb_ld(crumbs: list[tuple[str, str]]) -> dict:
    """crumbs: (name, path) from the home page down to this page."""
    return {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "name": name, "item": f"{SITE}{path}"}
            for i, (name, path) in enumerate(crumbs)
        ],
    }


def article_ld(headline: str, description: str, url: str) -> dict:
    return {
        "@context": "https://schema.org",
        "@type": "TechArticle",
        "headline": headline[:110],
        "description": description,
        "url": url,
        "mainEntityOfPage": url,
        "image": OG_IMAGE,
        "inLanguage": "en",
        "author": {"@type": "Organization", "name": SITE_NAME, "url": f"{SITE}/"},
        "publisher": PUBLISHER,
    }


def head_block(title: str, description: str, url: str, og_type: str, ld: list[dict]) -> str:
    """title/description are plain text (unescaped)."""
    e = lambda s: html.escape(s, quote=True)  # noqa: E731
    lines = [
        START,
        '<meta property="og:site_name" content="Kaden&#x27;s DevPrep Hub">',
        f'<meta property="og:type" content="{og_type}">',
        f'<meta property="og:title" content="{e(title)}">',
        f'<meta property="og:description" content="{e(description)}">',
        f'<meta property="og:url" content="{e(url)}">',
        f'<meta property="og:image" content="{OG_IMAGE}">',
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        '<meta property="og:locale" content="en_NZ">',
        '<meta name="twitter:card" content="summary_large_image">',
        *(json_ld(d) for d in ld),
        END,
    ]
    return "\n".join(lines)


def _text(fragment: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", fragment)).strip()


def page_h1(path: Path) -> str | None:
    if not path.exists():
        return None
    m = re.search(r"<h1[^>]*>(.*?)</h1>", path.read_text(encoding="utf-8"), re.S)
    return _text(m.group(1)) if m else None


def crumbs_for(rel: str, own_name: str) -> list[tuple[str, str]]:
    """rel is the page's folder path without slashes at either end ('' for home)."""
    parts = [p for p in rel.split("/") if p]
    out = [("Home", "/")]
    for i, part in enumerate(parts):
        path = "/" + "/".join(parts[: i + 1]) + "/"
        if i == len(parts) - 1:
            name = SECTION_NAMES.get(part) if i == 0 else None
            out.append((name or own_name, path))
        elif i == 0:
            out.append((SECTION_NAMES.get(part, part.title()), path))
        else:
            out.append((page_h1(ROOT / path.strip("/") / "index.html") or part.replace("-", " ").title(), path))
    return out


def apply(page: str, rel: str) -> str:
    """Returns the page with its SEO block (re)written. rel: folder path, '' for the home page."""
    page = BLOCK.sub("", page)
    title_m = re.search(r"<title>(.*?)</title>", page, re.S)
    desc_m = re.search(r'<meta name="description" content="([^"]*)"', page)
    canon_m = re.search(r'<link rel="canonical" href="([^"]*)">', page)
    if not (title_m and desc_m and canon_m):
        raise SystemExit(f"{rel or '/'}: needs <title>, meta description and canonical link")
    title = strip_brand(html.unescape(title_m.group(1)))
    description = html.unescape(desc_m.group(1))
    url = canon_m.group(1)
    h1_m = re.search(r"<h1[^>]*>(.*?)</h1>", page, re.S)
    h1 = _text(h1_m.group(1)) if h1_m else title
    h1 = re.sub(r"\s+—\s+knowledge points$", "", h1)  # knowledge topic pages: "React — knowledge points"

    parts = [p for p in rel.split("/") if p]
    if not parts:
        og_type, ld = "website", website_ld()
    else:
        is_article = (parts[0] == "errors" and len(parts) == 3) or (parts[0] in ("guides", "compare", "challenges") and len(parts) == 2)
        og_type = "article" if is_article else "website"
        ld = [breadcrumb_ld(crumbs_for(rel, h1))]
        if is_article:
            ld.append(article_ld(h1, description, url))

    block = head_block(title, description, url, og_type, ld)
    return page[: canon_m.end()] + "\n" + block + page[canon_m.end():]


def pages() -> list[Path]:
    out = []
    for p in sorted(ROOT.rglob("index.html")):
        rel = p.relative_to(ROOT)
        if rel.parts and rel.parts[0] in SKIP_DIRS:
            continue
        out.append(p)
    return out


def main() -> None:
    changed = 0
    for p in pages():
        rel = str(p.parent.relative_to(ROOT)).replace("\\", "/")
        rel = "" if rel == "." else rel
        before = p.read_text(encoding="utf-8")
        after = apply(before, rel)
        if after != before:
            p.write_text(after, encoding="utf-8", newline="\n")
            changed += 1
    print(f"SEO block written to {changed} page(s)")


if __name__ == "__main__":
    main()
