/**
 * Read-only JSON API over the D1 content database.
 *
 *   GET /api/v1/topics
 *   GET /api/v1/topics/:slug
 *   GET /api/v1/questions?topic=&level=&scenario=1&limit=20&cursor=
 *   GET /api/v1/questions/practice?topic=a,b&level=Beginner,Advanced&count=10
 *   GET /api/v1/questions/:idOrSlug
 *
 * Shared by the Worker entry (worker/index.ts) and the Pages Functions entry
 * (functions/api/[[path]].ts), so the site can run on either.
 */

export interface Env {
  DB: D1Database;
}

const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const CACHE_SECONDS = 3600;

interface QuestionRow {
  id: number;
  slug: string;
  topic_slug: string;
  topic_name: string;
  level: string;
  is_important: number;
  is_scenario: number;
  question: string;
  answer: string;
  answer_steps: string;
  answer_steps_ordered: number;
  code: string | null;
  code_language: string | null;
  key_points: string;
}

interface TopicRow {
  slug: string;
  name: string;
  title: string;
  summary: string;
  intro: string;
  essentials: string;
  question_count: number;
}

const QUESTION_COLUMNS = `q.id, q.slug, q.topic_slug, t.name AS topic_name, q.level, q.is_important,
  q.is_scenario, q.question, q.answer, q.answer_steps, q.answer_steps_ordered, q.code,
  q.code_language, q.key_points`;

/** Same field names as assets/data/interview-questions.json, so interview.js can switch with no mapping. */
function toQuestion(r: QuestionRow) {
  return {
    id: r.id,
    slug: r.slug,
    level: r.level,
    isImportantTopic: r.is_important === 1,
    topic: r.topic_name,
    topicSlug: r.topic_slug,
    question: r.question,
    answer: r.answer,
    answerSteps: JSON.parse(r.answer_steps) as string[],
    answerStepsOrdered: r.answer_steps_ordered === 1,
    code: r.code,
    codeLanguage: r.code_language,
    keyPoints: JSON.parse(r.key_points) as string[],
    isScenario: r.is_scenario === 1,
  };
}

function toTopic(r: TopicRow) {
  return {
    slug: r.slug,
    topic: r.name,
    title: r.title,
    summary: r.summary,
    intro: r.intro,
    essentials: JSON.parse(r.essentials) as string[],
    questionCount: r.question_count,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': status === 200 ? `public, max-age=300, s-maxage=${CACHE_SECONDS}` : 'no-store',
      'access-control-allow-origin': '*',
    },
  });
}

function error(status: number, code: string, message: string): Response {
  return json({ error: { code, message } }, status);
}

class BadRequest extends Error {}

/** Comma-separated list param, e.g. ?topic=react,redis */
function listParam(url: URL, name: string): string[] {
  return (url.searchParams.get(name) ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function intParam(url: URL, name: string, fallback: number, min: number, max: number): number {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new BadRequest(`${name} must be a whole number from ${min} to ${max}`);
  }
  return n;
}

/** WHERE clause shared by list, count and practice queries. */
function filters(url: URL): { where: string; binds: unknown[] } {
  const clauses = ["q.status = 'published'"];
  const binds: unknown[] = [];
  const topics = listParam(url, 'topic');
  if (topics.length) {
    clauses.push(`q.topic_slug IN (${topics.map(() => '?').join(',')})`);
    binds.push(...topics);
  }
  const levels = listParam(url, 'level');
  for (const l of levels) {
    if (!LEVELS.includes(l)) throw new BadRequest(`level must be one of ${LEVELS.join(', ')}`);
  }
  if (levels.length) {
    clauses.push(`q.level IN (${levels.map(() => '?').join(',')})`);
    binds.push(...levels);
  }
  const scenario = url.searchParams.get('scenario');
  if (scenario === '1' || scenario === '0') {
    clauses.push('q.is_scenario = ?');
    binds.push(Number(scenario));
  }
  return { where: clauses.join(' AND '), binds };
}

async function listQuestions(db: D1Database, url: URL): Promise<Response> {
  const limit = intParam(url, 'limit', DEFAULT_LIMIT, 1, MAX_LIMIT);
  const cursor = intParam(url, 'cursor', 0, 0, Number.MAX_SAFE_INTEGER);
  const { where, binds } = filters(url);
  // Keyset pagination: D1 bills by rows read, and "id > cursor" reads only the rows returned.
  const page = db
    .prepare(
      `SELECT ${QUESTION_COLUMNS} FROM questions q JOIN topics t ON t.slug = q.topic_slug
       WHERE ${where} AND q.id > ? ORDER BY q.id LIMIT ?`,
    )
    .bind(...binds, cursor, limit + 1);
  const count = db.prepare(`SELECT COUNT(*) AS n FROM questions q WHERE ${where}`).bind(...binds);
  const [rows, total] = await db.batch([page, count]);
  const items = (rows.results as unknown as QuestionRow[]).map(toQuestion);
  const hasMore = items.length > limit;
  if (hasMore) items.pop();
  return json({
    items,
    nextCursor: hasMore ? items[items.length - 1].id : null,
    total: (total.results[0] as { n: number }).n,
  });
}

async function practiceSet(db: D1Database, url: URL): Promise<Response> {
  const count = intParam(url, 'count', 10, 1, MAX_LIMIT);
  const { where, binds } = filters(url);
  const { results } = await db
    .prepare(
      `SELECT ${QUESTION_COLUMNS} FROM questions q JOIN topics t ON t.slug = q.topic_slug
       WHERE ${where} ORDER BY RANDOM() LIMIT ?`,
    )
    .bind(...binds, count)
    .all<QuestionRow>();
  // Random sets must not be shared through the cache.
  const res = json({ items: results.map(toQuestion) });
  res.headers.set('cache-control', 'no-store');
  return res;
}

async function getQuestion(db: D1Database, key: string): Promise<Response> {
  const byId = /^\d+$/.test(key);
  const row = await db
    .prepare(
      `SELECT ${QUESTION_COLUMNS} FROM questions q JOIN topics t ON t.slug = q.topic_slug
       WHERE q.status = 'published' AND ${byId ? 'q.id = ?' : 'q.slug = ?'}`,
    )
    .bind(byId ? Number(key) : key)
    .first<QuestionRow>();
  return row ? json(toQuestion(row)) : error(404, 'not_found', `No question ${key}`);
}

const TOPIC_SELECT = `SELECT t.slug, t.name, t.title, t.summary, t.intro, t.essentials,
  (SELECT COUNT(*) FROM questions q WHERE q.topic_slug = t.slug AND q.status = 'published') AS question_count
  FROM topics t`;

async function listTopics(db: D1Database): Promise<Response> {
  const { results } = await db.prepare(`${TOPIC_SELECT} ORDER BY t.sort_order`).all<TopicRow>();
  return json({ items: results.map(toTopic) });
}

async function getTopic(db: D1Database, slug: string): Promise<Response> {
  const row = await db.prepare(`${TOPIC_SELECT} WHERE t.slug = ?`).bind(slug).first<TopicRow>();
  return row ? json(toTopic(row)) : error(404, 'not_found', `No topic ${slug}`);
}

export async function handleApi(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return error(405, 'method_not_allowed', 'This API is read-only');
  }
  const url = new URL(request.url);
  const parts = url.pathname.replace(/^\/api\/v1\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  try {
    if (parts[0] === 'topics' && parts.length === 1) return await listTopics(env.DB);
    if (parts[0] === 'topics' && parts.length === 2) return await getTopic(env.DB, parts[1]);
    if (parts[0] === 'questions' && parts.length === 1) return await listQuestions(env.DB, url);
    if (parts[0] === 'questions' && parts[1] === 'practice' && parts.length === 2) return await practiceSet(env.DB, url);
    if (parts[0] === 'questions' && parts.length === 2) return await getQuestion(env.DB, parts[1]);
    return error(404, 'not_found', 'Unknown API route');
  } catch (e) {
    if (e instanceof BadRequest) return error(400, 'bad_request', e.message);
    console.error('API error', e);
    return error(500, 'internal', 'Something went wrong');
  }
}
