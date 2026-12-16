/** HTML helpers shared by the server-rendered pages. Mirrors scripts/build_*.py so markup stays identical. */

export const SITE = 'https://www.kaden.co.nz';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' };

export function esc(text: string): string {
  return String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** Escape HTML, then render `inline code` and **bold** (same rules as interview.js). */
export function rich(text: string): string {
  return String(text)
    .split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
    .map((part) => {
      if (!part) return '';
      if (part.length > 1 && part.startsWith('`') && part.endsWith('`')) return `<code>${esc(part.slice(1, -1))}</code>`;
      if (part.length > 3 && part.startsWith('**') && part.endsWith('**')) return `<b>${esc(part.slice(2, -2))}</b>`;
      return esc(part);
    })
    .join('');
}

export function plain(text: string): string {
  return String(text).replaceAll('`', '').replaceAll('**', '');
}

/** Cuts text at a word boundary for meta descriptions. */
export function clip(text: string, max = 155): string {
  if (text.length <= max) return text;
  return text.slice(0, text.lastIndexOf(' ', max - 1)).replace(/[,;:.\s]+$/, '') + '…';
}

export const SITE_NAME = "Kaden's DevPrep Hub";
const OG_IMAGE = `${SITE}/assets/img/og-default.jpg`;
const TITLE_MAX = 70;

/** Adds the site name to a title when it still fits in what Google shows (about 70 characters). */
export function brandTitle(core: string): string {
  const full = `${core} | ${SITE_NAME}`;
  return full.length <= TITLE_MAX ? full : core;
}

/**
 * Title for a page about one item: the item's name plus the first suffix that keeps the whole
 * title within 70 characters (else the last, shortest one, with the name clipped to fit), then
 * the site name if it fits.
 */
export function fitTitle(main: string, suffixes: string[]): string {
  const last = suffixes[suffixes.length - 1] ?? '';
  if ((main + last).length > TITLE_MAX) main = clip(main, TITLE_MAX - last.length);
  const suffix = suffixes.find((s) => (main + s).length <= TITLE_MAX) ?? suffixes[suffixes.length - 1] ?? '';
  return brandTitle(main + suffix);
}

/** JSON-LD script element; <, > and & are escaped so page text can never close the tag. */
export function jsonLd(data: object): string {
  const text = JSON.stringify(data).replace(/[<>&]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`);
  return `<script type="application/ld+json">${text}</script>`;
}

/** BreadcrumbList from the home page down; each crumb is [name, path]. */
export function breadcrumbLd(crumbs: [string, string][]): object {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${path}` })),
  };
}

/**
 * Open Graph / Twitter tags and JSON-LD between SEO markers. Same output as
 * scripts/seo_meta.py writes into the static pages; keep the two in step.
 */
export function seoHead(title: string, description: string, url: string, ogType: 'website' | 'article', ld: object[]): string {
  return [
    '<!-- SEO:START -->',
    '<meta property="og:site_name" content="Kaden&#x27;s DevPrep Hub">',
    `<meta property="og:type" content="${ogType}">`,
    `<meta property="og:title" content="${esc(title.replace(/\s*\|\s*Kaden's DevPrep Hub\s*$/, ''))}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:image" content="${OG_IMAGE}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:locale" content="en_NZ">',
    '<meta name="twitter:card" content="summary_large_image">',
    ...ld.map(jsonLd),
    '<!-- SEO:END -->',
  ].join('\n');
}

export const AD_RAIL = `  <aside class="ad-rail">
    <span class="ad-label">Advertisement</span>
    <ins class="adsbygoogle"
         style="display:block"
         data-ad-client="ca-pub-3830116872007511"
         data-ad-slot="1171484549"
         data-ad-format="auto"
         data-full-width-responsive="true"></ins>
  </aside>`;

export interface PageOptions {
  title: string;
  description: string;
  canonical: string;
  shellClass: string;
  body: string;
  scripts: string[];
  head?: string;
  /** Home → this page, as [name, path]; becomes a BreadcrumbList. */
  breadcrumbs?: [string, string][];
  /** Extra JSON-LD objects (FAQPage, TechArticle, …). */
  jsonLd?: object[];
  ogType?: 'website' | 'article';
}

export function page(o: PageOptions): string {
  const scripts = o.scripts.map((s) => `<script src="${s}"></script>`).join('\n');
  const ld = [...(o.breadcrumbs ? [breadcrumbLd(o.breadcrumbs)] : []), ...(o.jsonLd ?? [])];
  const seo = seoHead(o.title, o.description, `${SITE}${o.canonical}`, o.ogType ?? 'website', ld);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-HBXSY1GFYT"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-HBXSY1GFYT');
</script>
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3830116872007511"
     crossorigin="anonymous"></script>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}">
<link rel="canonical" href="${SITE}${o.canonical}">
${seo}
${o.head ?? ''}<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="alternate icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/css/main.css">
<script>try{var t=localStorage.getItem('devprep.theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}</script>
</head>
<body>

<div id="site-header"></div>

<div class="${o.shellClass}">
${o.body}
${AD_RAIL}
</div>

<div id="site-footer"></div>

<script src="/assets/js/site-search.js"></script>
<script src="/assets/js/chrome.js"></script>
${scripts}
</body>
</html>
`;
}

export const HTML_CACHE_SECONDS = 3600;

export function htmlResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // Browsers revalidate; the edge keeps it for an hour (purged on publish, see docs/BACKEND.md).
      'cache-control': status === 200 ? `public, max-age=0, s-maxage=${HTML_CACHE_SECONDS}` : 'no-store',
    },
  });
}

export class NotFound extends Error {}

/** Page numbers to show: first, last and a window around the current page, with null for a gap. */
export function pageWindow(current: number, pages: number, radius = 2): (number | null)[] {
  const out: (number | null)[] = [];
  for (let n = 1; n <= pages; n++) {
    if (n === 1 || n === pages || Math.abs(n - current) <= radius) out.push(n);
    else if (out[out.length - 1] !== null) out.push(null);
  }
  return out;
}

/** Prev / numbered / next links for a paginated list. Empty string when there is one page. */
export function pagerNav(current: number, pages: number, href: (n: number) => string, label: string): string {
  if (pages <= 1) return '';
  const link = (n: number, text: string, rel = '') =>
    `<a${rel ? ` rel="${rel}"` : ''} href="${esc(href(n))}"${rel ? ` aria-label="${rel === 'prev' ? 'Previous' : 'Next'} page"` : ''}>${text}</a>`;
  const numbers = pageWindow(current, pages)
    .map((n) => n === null
      ? '<span class="pager-gap">…</span>'
      : n === current
        ? `<span class="pager-current" aria-current="page">${n}</span>`
        : link(n, String(n)))
    .join('');
  return `    <nav class="kp-pager pager" aria-label="${esc(label)}">` +
    (current > 1 ? link(current - 1, '← prev', 'prev') : '<span class="pager-off">← prev</span>') +
    `<span class="pager-pages">${numbers}</span>` +
    (current < pages ? link(current + 1, 'next →', 'next') : '<span class="pager-off">next →</span>') +
    '</nav>\n';
}
