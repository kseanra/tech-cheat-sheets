/** /sitemap.xml: the static sitemap plus the technical question lists and every question page, bank page and later topic page from D1. */
import { BANK_PAGE_SIZE } from './interview';
import { SITE, esc } from './html';
import { TOPIC_PAGE_SIZE, topicPath } from './knowledge';
import { practicalSitemapUrls } from './practical';
import { challengeSitemapUrls } from './challenges';
import { redundantIds, technicalSitemapUrls } from './technical';

export async function sitemap(db: D1Database, assets: Fetcher, url: URL): Promise<Response> {
  const base = await assets.fetch(new Request(`${url.origin}/sitemap.xml`));
  if (!base.ok) throw new Error(`sitemap HTTP ${base.status}`);
  const xml = await base.text();
  const { results } = await db
    .prepare("SELECT id, slug, substr(updated_at, 1, 10) AS day FROM questions WHERE status = 'published' ORDER BY id")
    .all<{ id: number; slug: string; day: string }>();
  // A repeated question is canonical to its original, so only the original is listed.
  const redundant = redundantIds(results.map((r) => r.id));
  const pages = Math.ceil(results.length / BANK_PAGE_SIZE);
  const topicCounts = await db
    .prepare("SELECT topic_slug AS slug, COUNT(*) AS n FROM questions WHERE status = 'published' GROUP BY topic_slug ORDER BY topic_slug")
    .all<{ slug: string; n: number }>();
  const topicPages = topicCounts.results.flatMap((t) =>
    Array.from({ length: Math.max(0, Math.ceil(t.n / TOPIC_PAGE_SIZE) - 1) }, (_, i) =>
      `  <url><loc>${SITE}${esc(topicPath(t.slug, i + 2))}</loc></url>`));
  // Practical tests are optional here: before migration 0003 runs, the sitemap still works.
  const practical = await practicalSitemapUrls(db).catch(() => [] as string[]);
  // Same for code challenges before migration 0006; only those missing from sitemap.xml are added.
  const challenges = await challengeSitemapUrls(db, xml).catch(() => [] as string[]);
  const extra = [
    ...(await technicalSitemapUrls(db)),
    ...Array.from({ length: Math.max(0, pages - 1) }, (_, i) => `  <url><loc>${SITE}/interview/page/${i + 2}/</loc></url>`),
    ...topicPages,
    ...results.filter((r) => !redundant.has(r.id)).map((r) => `  <url><loc>${SITE}/interview/q/${esc(r.slug)}/</loc><lastmod>${r.day}</lastmod></url>`),
    ...practical,
    ...challenges,
  ].join('\n');
  return new Response(xml.replace('</urlset>', `${extra}\n</urlset>`), {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=3600' },
  });
}
