#!/usr/bin/env node
/**
 * Turns assets/data/*.json (topics, questions, deep dives, code challenges) into SQL that upserts the D1 content tables, and
 * writes it to .wrangler/seed.sql (or the path given as the first argument).
 *
 * The JSON files stay the place you edit content. Normally run through npm, which works
 * the same on Windows, macOS and Linux:
 *
 *     npm run db:seed:local
 *     npm run db:seed:remote
 *
 * Rows are upserted by primary key, so running it twice gives the same database. It never
 * deletes anything: questions dropped from the JSON, and practice questions that live only
 * in D1, are kept.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const TOPICS = read('assets/data/knowledge-topics.json');
const QUESTIONS = read('assets/data/interview-questions.json');
const CHALLENGES = read('assets/data/code-challenges.json');
// Deep dives for published questions that live only in D1 (the 100000-100233 import).
const DEEP_DIVES = read('assets/data/question-deep-dives.json');
const OUT = process.argv[2] ?? join(ROOT, '.wrangler', 'seed.sql');
const TAGS = new Set(read('assets/data/question-tags.json').map((t) => t.slug));
const LEVELS = new Set(['Junior', 'Mid', 'Senior']);
// Question id ranges (Ken, 2026-12-18: one increasing sequence in the questions table).
// 1-80 were added before the change and keep their ids. 100000-100233 are practice questions that
// were imported first. Every new JSON question continues from 100234, one after another, and
// practice imports now start at 1000000 so the two never meet. See docs/BACKEND.md.
const LEGACY_MAX_ID = 80;
const PRACTICE_BLOCK = [100000, 100233];
const PRACTICE_IMPORT_START = 1000000;
const STOP = new Set(['a', 'an', 'the', 'is', 'are', 'what', 'how', 'do', 'does', 'you', 'your', 'in', 'of',
  'to', 'and', 'or', 'for', 'on', 'with', 'between', 'would', 'can', 'why', 'when']);

function sql(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'object') value = JSON.stringify(value);
  // wrangler refuses or silently edits a file that contains this text, even inside a string (a SQL code sample).
  return `'${String(value).replaceAll("'", "''").replaceAll('BEGIN TRANSACTION', "BEGIN' || ' TRANSACTION")}'`;
}

function slugify(text, maxWords = 8) {
  const words = text.replaceAll('#', 'sharp').replaceAll('`', '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const kept = words.filter((w) => !STOP.has(w));
  return (kept.length ? kept : words).slice(0, maxWords).join('-');
}

function upsert(table, cols, key, guard = '') {
  const names = Object.keys(cols);
  const updates = names.filter((c) => c !== key).map((c) => `${c} = excluded.${c}`).join(', ');
  return `INSERT INTO ${table} (${names.join(', ')}) VALUES (${Object.values(cols).map(sql).join(', ')}) ` +
    `ON CONFLICT(${key}) DO UPDATE SET ${updates}, updated_at = datetime('now')${guard ? ` WHERE ${guard}` : ''};`;
}

const topicSlugs = new Set(TOPICS.map((t) => t.slug));
const errors = [];
const seenIds = new Set();
const seenSlugs = new Set();
for (const q of QUESTIONS) {
  if (seenIds.has(q.id)) errors.push(`duplicate question id ${q.id}`);
  if (!Number.isInteger(q.id) || q.id < 1 || (q.id > LEGACY_MAX_ID && q.id <= PRACTICE_BLOCK[1]) || q.id >= PRACTICE_IMPORT_START) {
    errors.push(`question ${q.id}: new JSON ids continue from ${PRACTICE_BLOCK[1] + 1} (${PRACTICE_BLOCK[0]}-${PRACTICE_BLOCK[1]} are imported practice questions, ${PRACTICE_IMPORT_START}+ is for future imports)`);
  }
  seenIds.add(q.id);
  if (!topicSlugs.has(q.topicSlug)) errors.push(`question ${q.id}: unknown topicSlug '${q.topicSlug}'`);
  if (!LEVELS.has(q.level)) errors.push(`question ${q.id}: level must be Junior, Mid or Senior, not '${q.level}'`);
  for (const t of q.tags ?? []) {
    if (!TAGS.has(t)) errors.push(`question ${q.id}: unknown tag '${t}' (add it to assets/data/question-tags.json)`);
  }
  let slug = q.slug || slugify(q.question);
  if (seenSlugs.has(slug)) slug = `${slug}-${q.id}`;
  seenSlugs.add(slug);
  q._slug = slug;
}
// Code challenges: topic may also be 'javascript' (no knowledge topic). Keep in step with
// TOPICS in worker/challenges.ts and scripts/build_challenges.py.
const CHALLENGE_TOPICS = new Set([...topicSlugs, 'javascript']);
const CHALLENGE_LANGS = new Set(['csharp', 'sql', 'javascript', 'typescript', 'jsx']);
const seenChallenges = new Set();
for (const c of CHALLENGES) {
  const at = `challenge ${c.slug}`;
  if (!/^[a-z0-9-]+$/.test(c.slug ?? '')) errors.push(`${at}: slug must be lower-case letters, digits and dashes`);
  if (seenChallenges.has(c.slug)) errors.push(`duplicate challenge slug ${c.slug}`);
  seenChallenges.add(c.slug);
  if (c.kind !== 'output' && c.kind !== 'bug') errors.push(`${at}: kind must be 'output' or 'bug'`);
  if (!CHALLENGE_TOPICS.has(c.topic)) errors.push(`${at}: unknown topic '${c.topic}'`);
  if (!LEVELS.has(c.level)) errors.push(`${at}: level must be Junior, Mid or Senior`);
  if (!CHALLENGE_LANGS.has(c.lang)) errors.push(`${at}: unknown lang '${c.lang}'`);
  for (const t of c.tags ?? []) if (!TAGS.has(t)) errors.push(`${at}: unknown tag '${t}'`);
  for (const f of ['title', 'summary', 'prompt', 'code', 'answer', 'explanation', 'takeaway']) {
    if (!c[f]) errors.push(`${at}: missing ${f}`);
  }
}
const seenDeepDives = new Set();
for (const { id, deepDive } of DEEP_DIVES) {
  const at = `deep dive ${id}`;
  if (!Number.isInteger(id) || id < PRACTICE_BLOCK[0] || id > PRACTICE_BLOCK[1]) {
    errors.push(`${at}: only for imported questions ${PRACTICE_BLOCK[0]}-${PRACTICE_BLOCK[1]}; others keep deepDive in interview-questions.json`);
  }
  if (seenDeepDives.has(id)) errors.push(`duplicate deep dive ${id}`);
  seenDeepDives.add(id);
  for (const f of ['why', 'example', 'exampleNote', 'followUp', 'followUpAnswer']) if (!deepDive?.[f]) errors.push(`${at}: missing ${f}`);
  if (!deepDive?.mistakes?.length) errors.push(`${at}: missing mistakes`);
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

// No BEGIN/COMMIT: D1 runs a --file as one batch and rejects explicit transactions.
const out = ['-- Generated by scripts/json-to-sql.mjs. Do not edit by hand.'];
TOPICS.forEach((t, i) => {
  out.push(upsert('topics', {
    slug: t.slug, name: t.topic, title: t.title, summary: t.summary, intro: t.intro,
    essentials: t.essentials, sort_order: i,
  }, 'slug'));
});
for (const q of QUESTIONS) {
  out.push(upsert('questions', {
    id: q.id, slug: q._slug, topic_slug: q.topicSlug, level: q.level,
    is_important: Boolean(q.isImportantTopic), is_scenario: Boolean(q.isScenario),
    question: q.question, answer: q.answer,
    answer_steps: q.answerSteps ?? [], answer_steps_ordered: Boolean(q.answerStepsOrdered),
    code: q.code ?? null, code_language: q.codeLanguage ?? null,
    key_points: q.keyPoints ?? [], deep_dive: q.deepDive ?? {}, tags: q.tags ?? [], status: q.status ?? 'published',
  }, 'id', "questions.status <> 'practice'")); // never overwrite an imported practice question
}
// Only fills deep_dive, and only when it changed, so updated_at (the sitemap's lastmod) stays truthful.
for (const { id, deepDive } of DEEP_DIVES) {
  out.push(`UPDATE questions SET deep_dive = ${sql(deepDive)}, updated_at = datetime('now') ` +
    `WHERE id = ${id} AND status = 'published' AND deep_dive <> ${sql(deepDive)};`);
}
CHALLENGES.forEach((c, i) => {
  out.push(upsert('code_challenges', {
    slug: c.slug, kind: c.kind, topic_slug: c.topic, level: c.level, tags: c.tags ?? [],
    title: c.title, summary: c.summary, prompt: c.prompt, lang: c.lang, code: c.code,
    answer: c.answer, explanation: c.explanation, fix: c.fix ?? null, takeaway: c.takeaway,
    related: c.related ?? [], sort_order: i, status: c.status ?? 'published',
  }, 'slug'));
  // Question links are rebuilt from "related" each time, so removing a link takes effect.
  out.push(`DELETE FROM challenge_questions WHERE challenge_slug = ${sql(c.slug)};`);
  for (const [, href] of c.related ?? []) {
    const m = /^\/interview\/q\/(\d+)\/$/.exec(href);
    if (m) out.push(`INSERT INTO challenge_questions (challenge_slug, question_id) VALUES (${sql(c.slug)}, ${m[1]});`);
  }
});
// Nothing is ever deleted: questions removed from the JSON stay in D1, and practice
// questions (100000-100233 and 1000000 up, see docs/BACKEND.md) are never touched by this script.

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, out.join('\n') + '\n', 'utf8');
console.log(`Wrote ${TOPICS.length} topics, ${QUESTIONS.length} questions, ${DEEP_DIVES.length} deep dives and ${CHALLENGES.length} code challenges to ${OUT}`);
