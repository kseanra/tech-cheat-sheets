# Weekly question generation

A scheduled Claude task (on Ken's Claude plan, not the paid Claude API) runs this playbook once a
week. It adds new **published** interview questions to `assets/data/interview-questions.json`,
opens a pull request and merges it into main itself (Ken asked for no review step, 2026-12-17). The
production deploy then migrates and seeds D1 by itself (`npm run deploy:prod`, see docs/BACKEND.md),
so nothing has to be run by hand.

## Hard rules

- **Published questions only.** Never write practice questions (status `practice`).
  They are not for the public repo; they stay on the manual `npm run practice:import:remote` route.
- **Never delete or rewrite existing questions.** Only append new objects to the end of the array.
  Fixing an obvious typo in an old question is fine only if it is called out in the PR.
- No duplicates: before writing, read every existing `question` and skip anything that asks the
  same thing in other words.
- Ids are one increasing sequence shared with D1. The first new question is **100234**, then each
  one is the current maximum id in the JSON + 1. Never use 81 to 100233 (practice questions sit at
  100000 to 100233) or 1000000+ (future practice imports); `json-to-sql.mjs` rejects them.
- Do not change code, scripts, migrations, other content sections or the site layout.
- Merge only when every check below passes; otherwise leave the PR open and say why.

## How many and what

- 10 new questions per run unless the task prompt says otherwise.
- Topics: use existing `topicSlug`s from `assets/data/knowledge-topics.json` only (no new topics
  unless Ken asked for one). Favour Ken's core stack (C# / .NET, ASP.NET Core, React, TypeScript,
  EF Core, SQL Server), then topics with the fewest questions. Spread a run over at least 4 topics.
- Levels: a mix of `Junior`, `Mid`, `Senior` (roughly 3 / 4 / 3).
- Tags: 1 to 3 slugs that already exist in `assets/data/question-tags.json`. Add a new tag there only
  if nothing fits, and say so in the PR.
- About a third should be scenario questions (`"isScenario": true`: "a page is slow, what do you
  check?", "how would you design...").
- For the `non-technical` topic, leave `code` and `exampleCode` as `null`, put the sample answer or mock
  conversation in `deepDive.example`, and label it as a made-up example to adapt. Never write it as
  Ken's own experience.
- Accurate for current versions (C# 12/13, .NET 8/9, React 19, TypeScript 5). If a fact may have
  changed, check it before writing it.

## Shape of each question

Copy the shape of the last entries in the file. Every field is required:

`id`, `level`, `tags`, `isImportantTopic`, `topic` (the topic's display name), `topicSlug`,
`question`, `answer`, `answerSteps` (array, may be empty), `answerStepsOrdered`, `code`,
`codeLanguage`, `keyPoints` (3 to 5), `isScenario`, and `deepDive` with `why`, `example`,
`exampleCode`, `exampleLanguage`, `exampleNote`, `mistakes` (3 to 4), `followUp`, `followUpAnswer`.

- Each question page must be **400+ words** of real content across answer, steps, key points and
  deep dive (AdSense rejects thin pages). The existing bank averages about 440.
- Plain, clear English; British spelling as in the rest of the bank; backticks for code in text.
- Code in `code` / `exampleCode` must compile or run as written. Check C# with the .NET SDK and
  JS/TS with Node where you can.

## Steps

1. `git pull` the default branch and create the working branch.
2. Append the new questions to `assets/data/interview-questions.json`.
3. Regenerate the static fallback pages and check the data:

   ```sh
   python3 scripts/build_interview_bank.py
   python3 scripts/build_knowledge_pages.py
   python3 scripts/seo_meta.py
   node scripts/json-to-sql.mjs /tmp/seed.sql   # validates ids, topics, levels and tags
   ```

   Question pages (`/interview/q/<slug>/`) and their sitemap entries come from D1, so no other files
   need editing.
4. Add a dated entry at the top of `docs/CONTENT_LOG.md` listing the new ids, topics and levels.
5. Commit, push, and open a PR titled `Add N interview questions (YYYY-MM-DD)` whose body lists
   each new question with its id, topic and level. Assign `kseanra`.
6. Wait for the Cloudflare Workers preview build on the PR to succeed and confirm the PR is
   mergeable. Then squash-merge it:
   `gh api -X PUT repos/kseanra/tech-cheat-sheets/pulls/<n>/merge -f merge_method=squash`.
   Do not merge if a validation step or the preview build failed, or if the diff touches anything
   other than `assets/data/interview-questions.json`, `assets/data/question-tags.json`, the pages
   the build scripts regenerate, and `docs/CONTENT_LOG.md`.
