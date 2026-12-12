#!/usr/bin/env node
/**
 * Turns the practical tests into SQL that upserts them into D1 (table practical_tasks).
 *
 *     1. Push the task branch (practical/<slug>) and its answer branch (answer/<slug>) to
 *        github.com/kseanra/user-manager. Each needs TASK.md / ANSWER.md at its root.
 *     2. Add or edit the task in assets/data/practical-tasks.json.
 *     3. npm run practical:import:remote      (or practical:import:local)
 *
 * TASK.md and ANSWER.md are read from GitHub (raw.githubusercontent.com) and rendered to HTML
 * here, so the Worker needs no markdown parser. Their first "# " heading is dropped (the page
 * shows the title), and so is a table straight after it (the page shows level and time).
 * A missing ANSWER.md is fine: the page then shows no model answer.
 *
 * Re-running is safe: rows are matched by slug and updated. Nothing is deleted; set
 * "status": "draft" in the JSON to hide a task.
 * Writes .wrangler/practical.sql (or the path given as the first argument).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] ?? join(ROOT, '.wrangler', 'practical.sql');
const DATA = JSON.parse(readFileSync(join(ROOT, 'assets/data/practical-tasks.json'), 'utf8'));
const CATEGORIES = new Set(['react', 'api']);
const LEVELS = new Set(['Intermediate', 'Senior']);
const STATUSES = new Set(['published', 'draft']);

function sql(value) {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replaceAll("'", "''")}'`;
}

async function fetchFile(branch, file) {
  const url = `https://raw.githubusercontent.com/${DATA.repo}/${branch}/${file}`;
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

/** Drops the leading "# Title" line and a table that follows it, then renders the rest. */
function render(markdown) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  if (lines[i]?.startsWith('# ')) {
    i++;
    while (i < lines.length && !lines[i].trim()) i++;
    while (i < lines.length && lines[i].trimStart().startsWith('|')) i++;
  }
  return marked.parse(lines.slice(i).join('\n'), { async: false, gfm: true });
}

const errors = [];
const statements = [];
for (const [index, t] of DATA.tasks.entries()) {
  const where = `task ${index + 1} (${t.code ?? t.slug ?? '?'})`;
  if (!/^[a-z0-9-]+$/.test(t.slug ?? '')) errors.push(`${where}: slug must be lower-case letters, digits and dashes`);
  if (!CATEGORIES.has(t.category)) errors.push(`${where}: category must be react or api`);
  if (!LEVELS.has(t.level)) errors.push(`${where}: level must be Intermediate or Senior`);
  if (t.status && !STATUSES.has(t.status)) errors.push(`${where}: status must be published or draft`);
  for (const key of ['code', 'title', 'summary']) if (!t[key]) errors.push(`${where}: "${key}" is required`);
  if (errors.length) continue;

  const branch = t.branch ?? `practical/${t.slug}`;
  const answerBranch = t.answerBranch ?? `answer/${t.slug}`;
  const [task, answer] = await Promise.all([fetchFile(branch, 'TASK.md'), fetchFile(answerBranch, 'ANSWER.md')]);
  if (!task) { errors.push(`${where}: no TASK.md on branch ${branch}`); continue; }

  const row = {
    slug: t.slug, code: t.code, title: t.title, category: t.category, level: t.level,
    minutes: t.minutes ?? 60, summary: t.summary, branch,
    answer_branch: answer ? answerBranch : null,
    requirement_html: render(task), answer_html: answer ? render(answer) : null,
    status: t.status ?? 'published', sort_order: index,
  };
  const cols = Object.keys(row);
  statements.push(
    `INSERT INTO practical_tasks (${cols.join(', ')}, updated_at) VALUES (${cols.map((c) => sql(row[c])).join(', ')}, datetime('now'))\n` +
    `  ON CONFLICT(slug) DO UPDATE SET ${cols.filter((c) => c !== 'slug').map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = datetime('now');`
  );
  console.log(`${t.code}  ${t.slug}  ${answer ? 'task + answer' : 'task only'}`);
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, statements.join('\n') + '\n');
console.log(`Wrote ${statements.length} task(s) to ${OUT}`);
