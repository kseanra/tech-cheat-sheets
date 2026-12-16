/**
 * Read-only JSON API over the D1 content database.
 *
 *   GET /api/v1/topics
 *   GET /api/v1/topics/:slug
 *   GET /api/v1/questions?topic=&level=&tag=&scenario=1&limit=20&cursor=
 *   GET /api/v1/questions/practice?topic=a,b&level=Junior,Senior&tag=async&scenario=1&count=10[&order=id]
 *   GET /api/v1/tags
 *
 * level is Junior, Mid or Senior (the old Beginner/Intermediate/Advanced are still accepted).
 *   GET /api/v1/practice/stats
 *   GET /api/v1/questions/:idOrSlug
 *
 */
import {
  LEVELS, QUESTION_COLUMNS, QUESTION_FROM, TAGS, TOPIC_SELECT, allTopics, isTag, normalLevel, toQuestion, toTopic,
  type Env, type QuestionRow, type Topic, type TopicRow,
} from './data';

export type { Env };

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const CACHE_SECONDS = 3600;

/** API topics leave out the page-only fields. */
function apiTopic(t: Topic) {
  const { pointCount: _p, hasImportant: _h, ...rest } = t;
  return rest;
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

/** Listed questions: what the pages show. */
const LISTED = "q.status = 'published'";
/** Questions the practice runner may draw: listed ones plus practice-only ones. */
const PRACTICE = "q.status IN ('published','practice')";

/** WHERE clause shared by list, count and practice queries. */
function filters(url: URL, base = LISTED): { where: string; binds: unknown[] } {
  const clauses = [base];
  const binds: unknown[] = [];
  const topics = listParam(url, 'topic');
  if (topics.length) {
    clauses.push(`q.topic_slug IN (${topics.map(() => '?').join(',')})`);
    binds.push(...topics);
  }
  const levels = listParam(url, 'level').map((l) => {
    const n = normalLevel(l);
    if (!n) throw new BadRequest(`level must be one of ${LEVELS.join(', ')}`);
    return n;
  });
  if (levels.length) {
    clauses.push(`q.level IN (${levels.map(() => '?').join(',')})`);
    binds.push(...levels);
  }
  const tags = listParam(url, 'tag');
  for (const t of tags) {
    if (!isTag(t)) throw new BadRequest(`unknown tag '${t}' (see /api/v1/tags)`);
  }
  if (tags.length) {
    clauses.push(`EXISTS (SELECT 1 FROM json_each(q.tags) WHERE json_each.value IN (${tags.map(() => '?').join(',')}))`);
    binds.push(...tags);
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
      `SELECT ${QUESTION_COLUMNS} ${QUESTION_FROM}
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
  const { where, binds } = filters(url, PRACTICE);
  // order=id gives the first N in bank order (the runner's "Random selection" turned off).
  const order = url.searchParams.get('order') === 'id' ? 'q.id' : 'RANDOM()';
  const { results } = await db
    .prepare(
      `SELECT ${QUESTION_COLUMNS} ${QUESTION_FROM}
       WHERE ${where} ORDER BY ${order} LIMIT ?`,
    )
    .bind(...binds, count)
    .all<QuestionRow>();
  // Random sets must not be shared through the cache.
  const res = json({ items: results.map(toQuestion) });
  res.headers.set('cache-control', 'no-store');
  return res;
}

/** Counts per topic and level for the runner's setup screen, practice-only questions included. */
async function practiceStats(db: D1Database): Promise<Response> {
  const { results } = await db
    .prepare(
      `SELECT t.slug, t.name, t.sort_order, q.level, COUNT(*) AS n, SUM(q.is_scenario) AS scenarios,
         MAX(q.is_important) AS important
       ${QUESTION_FROM} WHERE ${PRACTICE} GROUP BY t.slug, q.level ORDER BY t.sort_order`,
    )
    .all<{ slug: string; name: string; level: string; n: number; scenarios: number; important: number }>();
  const topics = new Map<string, { slug: string; topic: string; important: boolean; levels: Record<string, { count: number; scenarios: number }> }>();
  for (const r of results) {
    const t = topics.get(r.slug) ?? { slug: r.slug, topic: r.name, important: false, levels: {} };
    t.important ||= r.important === 1;
    const level = normalLevel(r.level) || r.level;
    const c = t.levels[level] ?? { count: 0, scenarios: 0 };
    t.levels[level] = { count: c.count + r.n, scenarios: c.scenarios + r.scenarios };
    topics.set(r.slug, t);
  }
  return json({ topics: [...topics.values()] });
}

async function getQuestion(db: D1Database, key: string): Promise<Response> {
  const byId = /^\d+$/.test(key);
  const row = await db
    .prepare(
      `SELECT ${QUESTION_COLUMNS} ${QUESTION_FROM}
       WHERE q.status = 'published' AND ${byId ? 'q.id = ?' : 'q.slug = ?'}`,
    )
    .bind(byId ? Number(key) : key)
    .first<QuestionRow>();
  return row ? json(toQuestion(row)) : error(404, 'not_found', `No question ${key}`);
}

async function listTopics(db: D1Database): Promise<Response> {
  return json({ items: (await allTopics(db)).map(apiTopic) });
}

async function getTopic(db: D1Database, slug: string): Promise<Response> {
  const row = await db.prepare(`${TOPIC_SELECT} WHERE t.slug = ? GROUP BY t.slug`).bind(slug).first<TopicRow>();
  return row ? json(apiTopic(toTopic(row))) : error(404, 'not_found', `No topic ${slug}`);
}

export async function handleApi(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return error(405, 'method_not_allowed', 'This API is read-only');
  }
  const url = new URL(request.url);
  const parts = url.pathname.replace(/^\/api\/v1\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  try {
    if (parts[0] === 'topics' && parts.length === 1) return await listTopics(env.DB);
    if (parts[0] === 'tags' && parts.length === 1) return json({ items: TAGS });
    if (parts[0] === 'topics' && parts.length === 2) return await getTopic(env.DB, parts[1]);
    if (parts[0] === 'questions' && parts.length === 1) return await listQuestions(env.DB, url);
    if (parts[0] === 'questions' && parts[1] === 'practice' && parts.length === 2) return await practiceSet(env.DB, url);
    if (parts[0] === 'practice' && parts[1] === 'stats' && parts.length === 2) return await practiceStats(env.DB);
    if (parts[0] === 'questions' && parts.length === 2) return await getQuestion(env.DB, parts[1]);
    return error(404, 'not_found', 'Unknown API route');
  } catch (e) {
    if (e instanceof BadRequest) return error(400, 'bad_request', e.message);
    console.error('API error', e);
    return error(500, 'internal', 'Something went wrong');
  }
}
