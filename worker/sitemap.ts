/** /sitemap.xml: the static sitemap plus every question page and bank page from D1. */
import { BANK_PAGE_SIZE } from './interview';
import { SITE, esc } from './html';
import { practicalSitemapUrls } from './practical';

export async function sitemap(db: D1Database, assets: Fetcher, url: URL): Promise<Response> {
  const base = await assets.fetch(new Request(`${url.origin}/sitemap.xml`));
  if (!base.ok) throw new Error(`sitemap HTTP ${base.status}`);
  const xml = await base.text();
  const { results } = await db
    .prepare("SELECT slug, substr(updated_at, 1, 10) AS day FROM questions WHERE status = 'published' ORDER BY id")
    .all<{ slug: string; day: string }>();
  const pages = Math.ceil(results.length / BANK_PAGE_SIZE);
  // Practical tests are optional here: before migration 0003 runs, the sitemap still works.
  const practical = await practicalSitemapUrls(db).catch(() => [] as string[]);
  const extra = [
    ...Array.from({ length: Math.max(0, pages - 1) }, (_, i) => `  <url><loc>${SITE}/interview/page/${i + 2}/</loc></url>`),
    ...results.map((r) => `  <url><loc>${SITE}/interview/q/${esc(r.slug)}/</loc><lastmod>${r.day}</lastmod></url>`),
    ...practical,
  ].join('\n');
  return new Response(xml.replace('</urlset>', `${extra}\n</urlset>`), {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=3600' },
  });
}
