# Content backend (Cloudflare D1)

Interview questions and knowledge topics are stored in a Cloudflare D1 database. The `tech-doc` Worker renders `/interview/` and `/knowledge/` from it on the server and serves a read-only JSON API. Every other page is a static file, unchanged, with no build step. Design: Option B (hybrid Worker SSR).

## Routes

| Path | Served by |
| --- | --- |
| `/interview/` | Runner + page 1 of the bank (10 a page, numbered pager). `?topic=<slug>&level=<Junior|Mid|Senior>&tag=<tag>&q=<text>` filters (old `level=Beginner` links still work); filtered views are `noindex`. |
| `/interview/page/N/` | Later bank pages, canonical to themselves |
| `/interview/q/<slug>/` | One question per page. `/interview/q/<id>/` redirects here, and old `/interview/#q12` links are redirected by `interview.js`. |
| `/interview/top-questions/` | Every published `non-technical` question on one page, with sample answers (`worker/top.ts`). Questions tagged `requirements` come first; new ones appear by themselves. |
| `/interview/technical-questions/`, `/interview/<name>-interview-questions/` | Technical question lists by topic and level (below) |
| `/interview/practical/`, `/interview/practical/<slug>/` | Practical tests (below). Filters: `?category=` (react or api) and `?level=` (Intermediate or Senior), both `noindex` |
| `/knowledge/`, `/knowledge/<slug>/`, `/knowledge/<slug>/page/N/` | Topic index and topic pages, 10 questions per page (junior → senior; essentials on page 1), with level and tag menus that filter the page in place |
| `/challenges/`, `/challenges/<slug>/` | Code challenges (below). `?kind=&topic=&level=&tag=` filter the list in place and are `noindex` |
| `/sitemap.xml` | The static `sitemap.xml` plus every question page, bank page and later topic page, and any challenge not in the static file |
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

## Technical question lists

`worker/technical.ts` renders one page per entry in `assets/data/technical-question-pages.json` (slug, topics, optional level, intro copy),
with every matching published question from D1. New questions appear by themselves, and the number in the title is always
the number listed. A page exists only while it has at least 10 questions; otherwise it is a 404 and is left out of the
sitemap and every generated link. To add a page, add an entry with its own intro (the slug must end in
`-interview-questions`), then add it to `assets/js/site-search.js` and the chips on the home page.

`duplicates` in the same file maps a question id to the id it repeats. Those questions keep their own page and stay in the
bank, but these lists leave them out. Their canonical link points to the original, they link to it, they carry no FAQ
structured data, and the sitemap lists only the original.

## Question statuses

| Status | Pages, sitemap, list API | Practice runner |
| --- | --- | --- |
| `published` | shown | yes |
| `practice` | hidden | yes |
| `draft` | hidden | no |

Questions are never deleted. Ids form one increasing sequence (Ken, 2026-12-18):

| Ids | Who owns them |
| --- | --- |
| 1 to 80 | JSON questions added before the change (kept as they are) |
| 100000 to 100233 | The first practice imports |
| 100234 to 999999 | Every new JSON question, one after another |
| 1000000 and up | Later practice imports |

`json-to-sql.mjs` rejects JSON ids outside 1-80 and 100234-999999, and its upsert never overwrites a row whose status is `practice`. Publish one with `npx wrangler d1 execute devfix-content --remote --command "UPDATE questions SET status = 'published' WHERE id = 100123"`.

## Levels and tags

Every question has a `level` (`Junior`, `Mid` or `Senior`, the seniority it targets) and `tags`, a list of tag slugs from
`assets/data/question-tags.json` (for example `["async", "performance"]`). To add a tag, add it to that file first;
`json-to-sql.mjs`, `practice-to-sql.mjs` and `build_interview_bank.py` reject unknown tags. Migration 0005 renamed the
old levels (Beginner → Junior, Intermediate → Mid, Advanced → Senior) and added the `tags` column. Practice files may still
use the old level names; the import maps them. Tag chips link to `/interview/?tag=<slug>`.

## Adding practice questions

There is no automatic generator. To add practice-only questions (runner only, never on a page):

1. Ask Claude in the project to write questions for the topics you want. It saves them as a `.json` file: an array in the same shape as `assets/data/interview-questions.json`, without `id`.
2. Put the file in `practice/` at the repo root. That folder is git-ignored, because the repo is public.
3. Run `npm run practice:import:remote` (or `practice:import:local` to try it locally first).

Files may also use the D1 column names (`topic_slug`, `key_points`, ...). Each row may set `status`: `practice` (the default, runner only), `published` (also on the site) or `draft`.

`scripts/practice-to-sql.mjs` checks every file (topic, level, required fields) and stops on any error. Each question gets the next id from 1000000 up (any `id` in the file is ignored), so imports never take an id the JSON will use. A question whose text is already in D1 is skipped, so importing the same file twice is safe.

## API

| Route | Returns |
| --- | --- |
| `GET /api/v1/topics` | All topics with `questionCount` |
| `GET /api/v1/topics/:slug` | One topic with its essentials |
| `GET /api/v1/questions?topic=react,redis&level=Senior&tag=async,performance&scenario=1&limit=20&cursor=40` | `{ items, nextCursor, total }`, keyset pagination by id (limit 1 to 50) |
| `GET /api/v1/questions/practice?topic=&level=&scenario=1&count=10` | A random set from published and practice questions, not cached (`order=id` for bank order) |
| `GET /api/v1/practice/stats` | Practice question counts per topic and level |
| `GET /api/v1/tags` | The tag list (`slug`, `label`) from `assets/data/question-tags.json` |
| `GET /api/v1/questions/:id` or `/:slug` | One question |

Question objects use the same field names as `interview-questions.json`, plus `slug`. Errors look like `{ "error": { "code", "message" } }`.

## One-time setup

```sh
npm install
# The first deploy (Workers Builds on merge) creates the devfix-content database automatically.
npm run db:migrate:remote
npm run db:seed:remote
```

## Automatic migrate and seed on deploy

Production deploys run `npm run deploy:prod`, which applies new migrations, seeds D1 from the JSON
files and then deploys the Worker, in that order. If a migration or the seed fails, the deploy stops
and the live site keeps the previous version.

Cloudflare setting (one time): Workers & Pages → `tech-doc` → Settings → Build → **Deploy command**:
`npm run deploy:prod`. Leave the preview (non-production branch) command as it is, so PR previews
never write to the production database.

The build's API token needs **Account → D1 → Edit**. If the build log shows an authentication error
on the `d1 migrations apply` step, edit the token (Build → API token, or My Profile → API Tokens)
and add that permission.

The seed is safe to run on every deploy: it upserts topics, questions and challenges by key and never
deletes a question, so practice questions (100000-100233 and 1000000+) are untouched. Practice questions still go
in with `npm run practice:import:remote`, by hand.

## Local development

```sh
npm run db:migrate:local
npm run db:seed:local
npm run dev                               # http://localhost:8787/api/v1/topics
```

## After editing content

Edit the JSON, run the two existing build scripts as before (they keep the static fallback current), then merge: the production deploy seeds D1 (or run `npm run db:seed:remote` yourself). The seed is idempotent: it upserts every row from the JSON and never deletes anything.

Each question can carry a `deepDive` object (why interviewers ask it, a worked example, common mistakes, a follow-up question). It is stored in `questions.deep_dive` (migration `0004`) and shown only on the question's own page, `/interview/q/<slug>/`, so the bank and topic pages stay short. Run `npm run db:migrate:remote` once before the first seed that includes it; pages keep working without the migration, just without the deep dive.

The published questions with ids 100000-100233 live only in D1, so their deep dives are kept in `assets/data/question-deep-dives.json` (`id`, `question` for reference, `deepDive`). The seed fills `deep_dive` for those rows and changes nothing else; it skips rows that are missing, not published or already up to date.

## Code challenges

`/challenges/` and `/challenges/<slug>/` are rendered from the `code_challenges` table (migration `0006`), which `npm run db:seed:remote` fills from `assets/data/code-challenges.json`, in the same run as the questions. `challenge_questions` maps each challenge to the `/interview/q/<id>/` links in its `related` list, and question pages show those as "Code challenge:" links.

- Edit the JSON (it is in display order; `sort_order` is the position in the file), run `python3 scripts/build_challenges.py` to refresh the static copy in `challenges/`, then `npm run db:seed:remote`.
- `worker/challenges.ts` renders the same markup as `scripts/build_challenges.py`; keep them in step.
- Fallbacks: if the table is missing or empty, or a slug is only in the static copy, the Worker serves the static file. Question pages render without challenge links until migration `0006` has run.
- Set `"status": "draft"` on a challenge to hide it from the D1 pages (the static copy still has it until you remove it from the JSON).

## Practical tests

One-hour coding tasks on branches of [kseanra/user-manager](https://github.com/kseanra/user-manager). Everything is public for now, model answers included.

| Branch | Holds |
| --- | --- |
| `practical/base` | `main` plus an xUnit API test project, a Jest setup that works with React Router 7 and axios, and `PRACTICAL.md` |
| `practical/<slug>` | One task: `TASK.md`, the starter changes and failing tests. Cut from `practical/base` |
| `answer/<slug>` | The model answer on top of the task branch: the solution, `ANSWER.md` (decisions, common mistakes, rubric) and extra edge-case tests |

To add or change a task:

1. Push the `practical/<slug>` and `answer/<slug>` branches to user-manager.
2. Add or edit the task in `assets/data/practical-tasks.json` (`"status": "draft"` hides one).
3. Run `npm run practical:import:remote`. It reads `TASK.md` and `ANSWER.md` from GitHub, renders them to HTML, and upserts the `practical_tasks` table (migration `0003`). Nothing is deleted.
4. Update the static fallback `interview/practical/index.html` if the task list changed. It is served only when D1 is down.

The task page shows the requirement, a copy button for the `git clone -b` command, a 60-minute timer kept in the browser, and the model answer collapsed under "Show the model answer", with links to the answer branch and its diff.

