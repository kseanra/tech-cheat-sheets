# Content backend (Cloudflare D1)

Interview questions and knowledge topics are also stored in a Cloudflare D1 database and served by a read-only JSON API. The static site is unchanged and still has no build step. Design doc: Option B (hybrid Worker SSR).

## Pieces

| Path | What it is |
| --- | --- |
| `migrations/` | D1 schema (`topics`, `questions`) |
| `scripts/json-to-sql.mjs` | Turns `assets/data/*.json` into upsert SQL. The JSON files stay the place you edit content. |
| `worker/api.ts` | The API handler |
| `worker/index.ts` | Worker entry: `/api/*` runs the handler, everything else is served from the static files |
| `functions/api/[[path]].ts` | Same handler as a Pages Function, for a Pages deployment |
| `wrangler.jsonc`, `.assetsignore` | Cloudflare config; `.assetsignore` keeps source files from being served |

## API

| Route | Returns |
| --- | --- |
| `GET /api/v1/topics` | All topics with `questionCount` |
| `GET /api/v1/topics/:slug` | One topic with its essentials |
| `GET /api/v1/questions?topic=react,redis&level=Advanced&scenario=1&limit=20&cursor=40` | `{ items, nextCursor, total }`, keyset pagination by id (limit 1 to 50) |
| `GET /api/v1/questions/practice?topic=&level=&count=10` | A random set, not cached |
| `GET /api/v1/questions/:id` or `/:slug` | One question |

Question objects use the same field names as `interview-questions.json`, plus `slug`. Errors look like `{ "error": { "code", "message" } }`.

## One-time setup

```sh
npm install
# The first deploy (Workers Builds on merge) creates the devfix-content database automatically.
npm run db:migrate:remote
npm run db:seed:remote
```

## Local development

```sh
npm run db:migrate:local
npm run db:seed:local
npm run dev                               # http://localhost:8787/api/v1/topics
```

## After editing content

Edit the JSON, run the two existing build scripts as before, then `npm run db:seed:remote`. The seed is idempotent: it upserts every row and deletes rows no longer in the JSON.
