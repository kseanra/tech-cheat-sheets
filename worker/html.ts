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

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' " +
  "height='100' rx='22' fill='%230B0E14'/%3E%3Ctext x='50' y='66' font-size='46' font-family='monospace' " +
  "font-weight='700' fill='%23F2A65A' text-anchor='middle'%3E%3E_%3C/text%3E%3C/svg%3E";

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
}

export function page(o: PageOptions): string {
  const scripts = o.scripts.map((s) => `<script src="${s}"></script>`).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3830116872007511"
     crossorigin="anonymous"></script>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}">
<link rel="canonical" href="${SITE}${o.canonical}">
${o.head ?? ''}<link rel="icon" href="${FAVICON}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/css/main.css">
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
