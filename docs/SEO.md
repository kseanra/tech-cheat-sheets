# SEO notes

Every page carries, in `<head>`:

- a unique `<title>` (aim for 70 characters or fewer; the site name is added only when it fits),
- a meta description (about 160 characters or fewer),
- one canonical link to its own `https://www.kaden.co.nz/...` URL,
- an `<!-- SEO:START --> … <!-- SEO:END -->` block with Open Graph / Twitter tags and JSON-LD.

## Where the SEO block comes from

| Pages | Written by |
| --- | --- |
| Static pages (`*/index.html`) | `python3 scripts/seo_meta.py` (run it after adding or editing a page) |
| Static knowledge fallbacks | `scripts/build_knowledge_pages.py` (calls `seo_meta.apply`) |
| Server-rendered `/interview/`, `/knowledge/`, `/interview/practical/` | `seoHead()` in `worker/html.ts`, via `page()` |

Structured data by page type:

- Home: `WebSite` + `Organization`.
- Every other page: `BreadcrumbList`.
- Error fixes and guides: `TechArticle`.
- Technical question lists (`/interview/<name>-interview-questions/`): `ItemList` linking to each question page.
- Question pages (`/interview/q/<slug>/`): `FAQPage` with the question and model answer. This is site-written
  Q&A, so `FAQPage` is the right type (`QAPage` is for pages where users post answers). Google currently shows
  FAQ rich results only for a few authoritative sites, so expect breadcrumbs, not FAQ snippets, in results.

The share image is `assets/img/og-default.jpg` (1200 × 630).

## Question page titles and descriptions

`worker/seo.ts` builds them, and neither is ever cut off mid-sentence:

- **Title**: the question if it has 70 characters or fewer, otherwise the short title in `titles` in
  `assets/data/question-seo.json` (question id → title). Without one, it falls back to the last sentence of the question that fits.
- **Description**: whole sentences of the model answer, up to 160 characters. When the first sentence is too long to
  shorten cleanly, write one in `descriptions` in the same file.

## Checklist for a new page

1. Unique title and description, canonical link to itself (a repeated question points to its original, see BACKEND.md).
2. Add it to `sitemap.xml` (question, technical-list, bank-page, topic-page and practical-test URLs are added by `worker/sitemap.ts`).
3. Run `python3 scripts/seo_meta.py`.
4. If the page shell in `worker/html.ts` changed, bump `CACHE_VERSION` in `worker/index.ts`.

## Google Search Console

1. Open <https://search.google.com/search-console>, choose **Add property** → **Domain**, enter `kaden.co.nz`.
2. Copy the `google-site-verification=…` TXT record, add it in Cloudflare → DNS for kaden.co.nz, then click **Verify**.
3. **Sitemaps** → submit `https://www.kaden.co.nz/sitemap.xml`.
4. **URL inspection** → paste `https://www.kaden.co.nz/` and a question page, then **Request indexing**.
5. After a few days, check **Pages** (indexed / not indexed and why) and **Enhancements** (breadcrumbs) for errors.
