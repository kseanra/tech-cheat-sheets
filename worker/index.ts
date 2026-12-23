/**
 * Worker entry for www.kaden.co.nz (Worker "tech-doc" with static assets).
 *
 *   /api/*            JSON API over D1 (worker/api.ts)
 *   /interview/*      server-rendered from D1 (worker/interview.ts, worker/top.ts, worker/technical.ts,
 *                     worker/practical.ts)
 *   /knowledge/*      server-rendered from D1 (worker/knowledge.ts)
 *   /challenges/*     server-rendered from D1 (worker/challenges.ts)
 *   /sitemap.xml      static sitemap + question pages from D1
 *   everything else   static files, unchanged
 *
 * Rendered pages are cached at the edge. If D1 fails, /interview/, /knowledge/ and /challenges/ fall back
 * to the generated static HTML, so those sections never go down with the database.
 */
import { handleApi, type Env } from './api';
import { NotFound, htmlResponse, page } from './html';
import { challengePage, challengesIndex } from './challenges';
import { bankPage, questionPage } from './interview';
import { knowledgeIndex, topicPage } from './knowledge';
import { practicalIndex, practicalTaskPage } from './practical';
import { sitemap } from './sitemap';
import { TECHNICAL_PATH, TOP_PATH, technicalIndex, technicalListPage } from './technical';
import { topQuestionsPage } from './top';

type WorkerEnv = Env & { ASSETS: Fetcher };

/** Returns a renderer for paths the Worker owns, or null to serve the static file. */
function route(env: WorkerEnv, url: URL): (() => Promise<Response>) | null {
  const p = url.pathname;
  if (p === '/interview/') return () => bankPage(env.DB, env.ASSETS, url, 1);
  const bank = p.match(/^\/interview\/page\/(\d+)\/$/);
  if (bank) {
    const n = Number(bank[1]);
    if (n < 2) return async () => Response.redirect(`${url.origin}/interview/${url.search}`, 301);
    return () => bankPage(env.DB, env.ASSETS, url, n);
  }
  const question = p.match(/^\/interview\/q\/([a-z0-9-]+)\/?$/);
  if (question) return () => questionPage(env.DB, url, question[1]);
  if (p === TOP_PATH) return () => topQuestionsPage(env.DB);
  if (p === TECHNICAL_PATH) return () => technicalIndex(env.DB);
  const technical = p.match(/^\/interview\/([a-z0-9-]+-interview-questions)\/$/);
  if (technical) return () => technicalListPage(env.DB, technical[1]);
  if (p === '/interview/practical/') return () => practicalIndex(env.DB, url);
  const task = p.match(/^\/interview\/practical\/([a-z0-9-]+)\/?$/);
  if (task) return () => practicalTaskPage(env.DB, task[1]);
  if (p === '/knowledge/') return () => knowledgeIndex(env.DB);
  const topic = p.match(/^\/knowledge\/([a-z0-9-]+)\/$/);
  if (topic) return () => topicPage(env.DB, topic[1]);
  const topicPaged = p.match(/^\/knowledge\/([a-z0-9-]+)\/page\/(\d+)\/$/);
  if (topicPaged) {
    const n = Number(topicPaged[2]);
    if (n < 2) return async () => Response.redirect(`${url.origin}/knowledge/${topicPaged[1]}/`, 301);
    return () => topicPage(env.DB, topicPaged[1], n);
  }
  if (p === '/challenges/') return () => challengesIndex(env.DB, url);
  const challenge = p.match(/^\/challenges\/([a-z0-9-]+)\/$/);
  if (challenge) return () => challengePage(env.DB, challenge[1]);
  if (p === '/sitemap.xml') return () => sitemap(env.DB, env.ASSETS, url);
  return null;
}

function notFound(): Response {
  return htmlResponse(page({
    title: "Page not found | Kaden's DevPrep Hub",
    description: 'This page does not exist.',
    canonical: '/',
    shellClass: 'shell no-sidebar',
    head: '<meta name="robots" content="noindex">\n',
    body: `  <main class="wide">
    <div class="eyebrow-crumb"><a href="/">home</a> / 404</div>
    <h1 class="section-head">Page not found</h1>
    <p class="section-sub">That question or topic doesn't exist, or it has moved. Try the <a href="/interview/#question-bank">interview question bank</a> or the <a href="/knowledge/">knowledge points</a>.</p>
  </main>`,
    scripts: [],
  }), 404);
}

const CACHE_VERSION = '2026-12-24-technical-lists';

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    if (request.method !== 'GET' && request.method !== 'HEAD') return env.ASSETS.fetch(request);

    const render = route(env, url);
    if (!render) return env.ASSETS.fetch(request);

    const cache = caches.default;
    // Bump CACHE_VERSION when the shared page shell changes, so edge copies rendered
    // before the change are not served for up to an hour after a deploy.
    const cacheKey = new Request(`${url.origin}${url.pathname}?${url.search.slice(1)}${url.search ? '&' : ''}cv=${CACHE_VERSION}`, request);
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
    try {
      const res = await render();
      if (res.status === 200 && request.method === 'GET') ctx.waitUntil(cache.put(cacheKey, res.clone()));
      return res;
    } catch (e) {
      if (e instanceof NotFound) {
        // A challenge that is in the static copy but not (yet) in D1, e.g. before db:seed runs.
        if (url.pathname.startsWith('/challenges/')) {
          const file = await env.ASSETS.fetch(request);
          if (file.ok) return file;
        }
        return notFound();
      }
      console.error('render failed, serving static fallback', url.pathname, e);
      // The question list pages have no static copy either; the static bank has the same questions.
      if (url.pathname.startsWith('/interview/page/') || /^\/interview\/(top-questions|technical-questions|[a-z0-9-]+-interview-questions)\/$/.test(url.pathname)) return Response.redirect(`${url.origin}/interview/`, 302);
      // Question pages have no static copy; send people to the static bank instead of a blank 404.
      const q = url.pathname.match(/^\/interview\/q\/(\d+)\/?$/);
      if (url.pathname.startsWith('/interview/q/')) return Response.redirect(`${url.origin}/interview/${q ? `#q${q[1]}` : '#question-bank'}`, 302);
      const paged = url.pathname.match(/^(\/knowledge\/[a-z0-9-]+\/)page\/\d+\/$/);
      if (paged) return Response.redirect(`${url.origin}${paged[1]}`, 302);
      return env.ASSETS.fetch(request);
    }
  },
} satisfies ExportedHandler<WorkerEnv>;
