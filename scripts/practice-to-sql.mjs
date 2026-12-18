#!/usr/bin/env node
/**
 * Turns practice-question files into SQL that adds them to D1 as practice-only questions:
 * the interview runner can draw them, but no page, sitemap or list API shows them.
 *
 *     1. Put one or more .json files in practice/ (git-ignored: the repo is public).
 *     2. npm run practice:import:remote      (or practice:import:local)
 *
 * Each file is an array of questions in the same shape as assets/data/interview-questions.json,
 * without "id" (ids are assigned from 1000000 up; 100000-100233 hold the first imports):
 *
 *     [{ "topicSlug": "react", "level": "Mid", "tags": ["react-hooks"], "isScenario": false,
 *        "question": "...", "answer": "...", "answerSteps": [], "answerStepsOrdered": false,
 *        "code": null, "codeLanguage": null, "keyPoints": ["...", "..."] }]
 *
 * Rows in the D1 column format (topic_slug, is_scenario, answer_steps, key_points, ...) work too;
 * JSON-string columns such as answer_steps may be strings or arrays, and any "id" is ignored.
 * "status" may be "practice" (the default: runner only), "published" (also on the site) or "draft".
 *
 * Importing the same file twice is safe: a question whose text already exists in D1 is skipped.
 * Nothing is ever deleted. Writes .wrangler/practice.sql (or the path given as the first argument).
 */
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'practice');
const OUT = process.argv[2] ?? join(ROOT, '.wrangler', 'practice.sql');
const TOPICS = new Set(JSON.parse(readFileSync(join(ROOT, 'assets/data/knowledge-topics.json'), 'utf8')).map((t) => t.slug));
const LEVELS = new Set(['Junior', 'Mid', 'Senior']);
// Files written before the Dec 2026 rename use the old level names; map them.
const OLD_LEVELS = { Beginner: 'Junior', Intermediate: 'Mid', Advanced: 'Senior' };
const TAGS = new Set(JSON.parse(readFileSync(join(ROOT, 'assets/data/question-tags.json'), 'utf8')).map((t) => t.slug));
const LANGS = new Set(['csharp', 'typescript', 'javascript', 'sql', 'json', 'bash', 'html', 'css', 'yaml']);
const STATUSES = new Set(['practice', 'published', 'draft']);
const STOP = new Set(['a', 'an', 'the', 'is', 'are', 'what', 'how', 'do', 'does', 'you', 'your', 'in', 'of',
  'to', 'and', 'or', 'for', 'on', 'with', 'between', 'would', 'can', 'why', 'when']);

function sql(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'object') value = JSON.stringify(value);
  return `'${String(value).replaceAll("'", "''")}'`;
}

function slugify(text, maxWords = 8) {
  const words = text.replaceAll('#', 'sharp').replaceAll('`', '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const kept = words.filter((w) => !STOP.has(w));
  return (kept.length ? kept : words).slice(0, maxWords).join('-');
}

/** Accepts the interview-questions.json shape or the D1 column shape. */
function normalise(row) {
  const pick = (camel, snake) => (row[camel] !== undefined ? row[camel] : row[snake]);
  const list = (v) => {
    if (typeof v === 'string') {
      try { return JSON.parse(v); } catch { return v; }
    }
    return v;
  };
  const flag = (v) => v === true || v === 1 || v === '1';
  return {
    topicSlug: pick('topicSlug', 'topic_slug'),
    level: OLD_LEVELS[row.level] ?? row.level,
    tags: list(row.tags) ?? [],
    isScenario: flag(pick('isScenario', 'is_scenario')),
    question: row.question,
    answer: row.answer,
    answerSteps: list(pick('answerSteps', 'answer_steps')) ?? [],
    answerStepsOrdered: flag(pick('answerStepsOrdered', 'answer_steps_ordered')),
    code: row.code ?? null,
    codeLanguage: pick('codeLanguage', 'code_language') ?? null,
    keyPoints: list(pick('keyPoints', 'key_points')),
    status: row.status ?? 'practice',
  };
}

const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.json')).sort() : [];
if (!files.length) {
  console.error('No .json files in practice/. Put the question files there first.');
  process.exit(1);
}

const errors = [];
const questions = [];
const seen = new Set();
for (const file of files) {
  let list;
  try {
    list = JSON.parse(readFileSync(join(DIR, file), 'utf8'));
  } catch (e) {
    errors.push(`${file}: not valid JSON (${e.message})`);
    continue;
  }
  if (!Array.isArray(list)) list = list.questions;
  if (!Array.isArray(list)) {
    errors.push(`${file}: expected an array of questions`);
    continue;
  }
  list = list.map(normalise);
  list.forEach((q, i) => {
    const at = `${file} #${i + 1}`;
    if (!TOPICS.has(q.topicSlug)) errors.push(`${at}: unknown topicSlug '${q.topicSlug}'`);
    if (!LEVELS.has(q.level)) errors.push(`${at}: level must be Junior, Mid or Senior`);
    if (!Array.isArray(q.tags) || q.tags.some((t) => !TAGS.has(t))) errors.push(`${at}: tags must be a list of slugs from assets/data/question-tags.json`);
    if (!q.question?.trim() || !q.answer?.trim()) errors.push(`${at}: question and answer are required`);
    if (!Array.isArray(q.keyPoints) || !q.keyPoints.length) errors.push(`${at}: keyPoints must be a non-empty list`);
    if (q.answerSteps != null && !Array.isArray(q.answerSteps)) errors.push(`${at}: answerSteps must be a list`);
    if (!STATUSES.has(q.status)) errors.push(`${at}: status must be practice, published or draft`);
    if (q.code && q.codeLanguage && !LANGS.has(q.codeLanguage)) errors.push(`${at}: unknown codeLanguage '${q.codeLanguage}'`);
    const key = (q.question ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (seen.has(key)) return; // duplicate inside the files: keep the first
    seen.add(key);
    questions.push(q);
  });
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

// Each INSERT picks its own id (highest practice id from 1000000 up, + 1; the repo's JSON
// questions use 100234-999999, so the two never collide) and is skipped if the same
// question text is already in D1. No BEGIN/COMMIT: D1 runs a --file as one batch.
const out = ['-- Generated by scripts/practice-to-sql.mjs. Do not edit by hand.'];
for (const q of questions) {
  const code = q.code || null;
  out.push(
    `INSERT INTO questions (id, slug, topic_slug, level, is_important, is_scenario, question, answer, answer_steps, ` +
    `answer_steps_ordered, code, code_language, key_points, tags, status) ` +
    `SELECT n.id, ${sql(slugify(q.question))} || '-' || n.id, ${sql(q.topicSlug)}, ${sql(q.level)}, ` +
    `(SELECT COALESCE(MAX(is_important), 0) FROM questions WHERE topic_slug = ${sql(q.topicSlug)}), ` +
    `${sql(Boolean(q.isScenario))}, ${sql(q.question.trim())}, ${sql(q.answer.trim())}, ${sql(q.answerSteps ?? [])}, ` +
    `${sql(Boolean(q.answerStepsOrdered))}, ${sql(code)}, ${sql(code ? q.codeLanguage ?? null : null)}, ${sql(q.keyPoints)}, ` +
    `${sql(q.tags)}, ${sql(q.status)} ` +
    `FROM (SELECT MAX(COALESCE(MAX(id), 0), 999999) + 1 AS id FROM questions WHERE id >= 1000000) AS n ` +
    `WHERE NOT EXISTS (SELECT 1 FROM questions WHERE lower(question) = lower(${sql(q.question.trim())}));`,
  );
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, out.join('\n') + '\n', 'utf8');
console.log(`Wrote ${questions.length} questions from ${files.length} file(s) to ${OUT}`);
