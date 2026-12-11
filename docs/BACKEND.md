# Content backend (Cloudflare D1)

Interview questions and knowledge topics are stored in a Cloudflare D1 database. The `tech-doc` Worker renders `/interview/` and `/knowledge/` from it on the server and serves a read-only JSON API. Every other page is a static file, unchanged, with no build step. Design: Option B (hybrid Worker SSR).

## Routes

| Path | Served by |
| --- | --- |
| `/interview/` | Runner + page 1 of the bank (20 a page). `?topic=<slug>&level=<Level>&q=<text>` filters; filtered views are `noindex`. |
| `/interview/page/N/` | Later bank pages, canonical to themselves |
| `/interview/q/<slug>/` | One question per page. `/interview/q/<id>/` redirects here, and old `/interview/#q12` links are redirected by `interview.js`. |
| `/knowledge/`, `/knowledge/<slug>/` | Topic index and topic pages (not paginated; the largest topic has 9 questions) |
| `/sitemap.xml` | The static `sitemap.xml` plus every question page and bank page |
| `/api/v1/*` | JSON API, below |
| everything else | Static files |

- The bank page uses `interview/index.html` as its template and swaps the D1 list in between the `QUESTION-BANK` markers, so edit its copy there. Knowledge pages are a TypeScript port of `scripts/build_knowledge_pages.py` and render byte-identical HTML apart from the question links.
- Rendered pages and API responses are cached at the edge for an hour (`s-maxage=3600`). After a seed, changes show within the hour, or at once if you purge the cache in the Cloudflare dashboard (Caching → Configuration → Purge Everything).
- If D1 fails, `/interview/` and `/knowledge/` fall back to the generated static HTML, so keep running the two Python build scripts after editing content.
- The practice runner (`interview.js`) loads questions from the API and falls back to `assets/data/interview-questions.json`.

## Pieces

| Path | What it is |
| --- | --- |
| `migrations/` | D1 schema (`topics`, `questions`) |
| `scripts/json-to-sql.mjs` | Turns `assets/data/*.json` into upsert SQL. The JSON files stay the place you edit content. |
| `worker/api.ts` | The JSON API |
| `worker/index.ts` | Worker entry: routing, edge cache, static fallback |
| `worker/interview.ts`, `worker/knowledge.ts`, `worker/sitemap.ts` | Server-rendered pages |
| `worker/data.ts`, `worker/html.ts` | Shared D1 queries and HTML helpers |
| `wrangler.jsonc`, `.assetsignore` | Cloudflare config; `.assetsignore` keeps source files from being served |

## Question statuses

| Status | Pages, sitemap, list API | Practice runner |
| --- | --- | --- |
| `published` | shown | yes |
| `practice` | hidden | yes |
| `draft` | hidden | no |

Questions are never deleted. The JSON files own ids 1 to 99999; generated questions start at 100000. Publish one with `npx wrangler d1 execute devfix-content --remote --command "UPDATE questions SET status = 'published' WHERE id = 100123"`.

## Question generator

A cron trigger (daily, 18:00 UTC) runs `worker/generate.ts`: it asks Claude (`claude-opus-5-5`) for new questions per topic, in batches of 5 and up to 5 topics at a time, drops duplicates of any existing question, and saves the rest as `practice`. `GENERATE_PLAN` in `wrangler.jsonc` sets the counts: `"csharp-dotnet:10,aspnet-core:10,react:10,*:5"` means 10 for those three topics and 5 for every other topic (at most 20 per topic).

It needs an Anthropic API key, stored as a Worker secret (never in git):

```sh
npx wrangler secret put ANTHROPIC_API_KEY
```

Without the secret the cron logs a warning and does nothing. Each run's token usage is logged (Workers Logs). Test locally with `npx wrangler dev --test-scheduled` and `curl "http://localhost:8787/__scheduled?cron=0+18+*+*+*"`, with the key in `.dev.vars` (git-ignored).

### Generate now

To add questions without waiting for the cron, set an admin token once (any long random string you keep to yourself) and run the script:

```sh
npx wrangler secret put ADMIN_TOKEN
npm run generate:now                     # 20 for every topic
npm run generate:now -- 10 react redis   # 10 for just those topics
```

The script asks for the token, then calls `POST /api/admin/generate?topic=<slug>&count=<1-20>` (header `Authorization: Bearer <token>`) for each topic, 5 topics at a time, and prints progress. One topic per request keeps each request inside Worker limits. Without the `ADMIN_TOKEN` secret the endpoint answers 404. Generated ids are picked inside each insert, so a manual run and the cron can overlap safely.

## API

| Route | Returns |
| --- | --- |
| `GET /api/v1/topics` | All topics with `questionCount` |
| `GET /api/v1/topics/:slug` | One topic with its essentials |
| `GET /api/v1/questions?topic=react,redis&level=Advanced&scenario=1&limit=20&cursor=40` | `{ items, nextCursor, total }`, keyset pagination by id (limit 1 to 50) |
| `GET /api/v1/questions/practice?topic=&level=&scenario=1&count=10` | A random set from published and practice questions, not cached (`order=id` for bank order) |
| `GET /api/v1/practice/stats` | Practice question counts per topic and level |
| `GET /api/v1/questions/:id` or `/:slug` | One question |

Question objects use the same field names as `interview-questions.json`, plus `slug`. Errors look like `{ "error": { "code", "message" } }`.

## One-time setup

```sh
npm install
# The first deploy (Workers Builds on merge) creates the devfix-content database automatically.
npm run db:migrate:remote
npm run db:seed:remote
npx wrangler secret put ANTHROPIC_API_KEY   # for the question generator
npx wrangler secret put ADMIN_TOKEN         # optional: for npm run generate:now
```

## Local development

```sh
npm run db:migrate:local
npm run db:seed:local
npm run dev                               # http://localhost:8787/api/v1/topics
```

## After editing content

Edit the JSON, run the two existing build scripts as before (they keep the static fallback current), then `npm run db:seed:remote`. The seed is idempotent: it upserts every row from the JSON and never deletes anything.
