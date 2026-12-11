/**
 * Scheduled question generator (cron trigger in wrangler.jsonc).
 *
 * Each run asks Claude for new questions per topic as set by GENERATE_PLAN (see parsePlan),
 * skips anything that duplicates an existing question, and saves the rest to D1 as
 * status 'practice': the interview runner can draw them, but no page, sitemap or list API
 * shows them. Nothing is ever deleted. Generated ids start at 100000, above the JSON range.
 *
 * Needs the Worker secret ANTHROPIC_API_KEY (`npx wrangler secret put ANTHROPIC_API_KEY`);
 * without it the run logs a warning and does nothing.
 *
 * adminGenerate runs the same thing for one topic on demand (POST /api/admin/generate).
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { LEVELS, type Env } from './data';

export interface GenerateEnv extends Env {
  ANTHROPIC_API_KEY?: string;
  /** Only for local testing against a mock server. */
  ANTHROPIC_BASE_URL?: string;
  GENERATE_PLAN?: string;
  /** Secret for POST /api/admin/generate (`npx wrangler secret put ADMIN_TOKEN`). Unset: endpoint is off. */
  ADMIN_TOKEN?: string;
}

const MODEL = 'claude-opus-5-5';
const FIRST_GENERATED_ID = 100000;

const GeneratedQuestion = z.object({
  level: z.enum(LEVELS),
  isScenario: z.boolean(),
  question: z.string(),
  answer: z.string(),
  answerSteps: z.array(z.string()),
  answerStepsOrdered: z.boolean(),
  code: z.string().nullable(),
  codeLanguage: z.string().nullable(),
  keyPoints: z.array(z.string()),
});
const Batch = z.object({ questions: z.array(GeneratedQuestion) });
type Generated = z.infer<typeof GeneratedQuestion>;

const SYSTEM = `You write technical interview questions for a practice site used by senior .NET and React developers preparing for interviews.

Each question needs a model answer a strong candidate would give out loud in one to three minutes, and the key points an interviewer listens for. Match the style of the existing questions you are shown: plain, direct English; current versions (C# 12+, .NET 8+, ASP.NET Core 8+); no trivia that a working developer would look up.

Format rules for every text field:
- Inline code in backticks, emphasis with **double asterisks**. No other Markdown, no headings, no HTML.
- answer: 2 to 5 sentences.
- answerSteps: empty unless the answer is naturally a list of steps or options (scenario questions usually are); each step may start with a **bold label:**. Set answerStepsOrdered true only when the order matters.
- code: a short snippet (under 20 lines) only when code makes the answer clearer, else null; codeLanguage is "csharp", "typescript", "sql", "json" or "bash", or null with no code.
- keyPoints: 3 to 5 short points an interviewer would tick off.
- isScenario: true for "your system does X, what do you do" questions.

Every question must be new: not a rewording of any existing question you are given, and not a duplicate of another question in your batch.`;

function slugify(text: string, maxWords = 8): string {
  const STOP = new Set(['a', 'an', 'the', 'is', 'are', 'what', 'how', 'do', 'does', 'you', 'your', 'in', 'of',
    'to', 'and', 'or', 'for', 'on', 'with', 'between', 'would', 'can', 'why', 'when']);
  const words = text.replaceAll('#', 'sharp').replaceAll('`', '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const kept = words.filter((w) => !STOP.has(w));
  return (kept.length ? kept : words).slice(0, maxWords).join('-');
}

function normalise(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** State shared by every topic in one run, so parallel topics never repeat a question. */
interface Run {
  client: Anthropic;
  db: D1Database;
  seen: Set<string>;
  log: (line: string) => void;
}

/** Questions per API call. Larger counts are split into several calls, each told about the last. */
const BATCH_SIZE = 5;
/** Topics generated at the same time; keeps a run well inside the cron time limit. */
const CONCURRENCY = 5;

async function generateBatch(run: Run, topic: TopicInfo, count: number): Promise<number> {
  const { results: existing } = await run.db
    .prepare('SELECT level, question FROM questions WHERE topic_slug = ? ORDER BY id')
    .bind(topic.slug)
    .all<{ level: string; question: string }>();
  const perLevel = LEVELS.map((l) => `${l}: ${existing.filter((q) => q.level === l).length}`).join(', ');

  const prompt = `Topic: ${topic.title} (${topic.name}). ${topic.summary}

Existing questions on this topic (${existing.length}; by level ${perLevel}):
${existing.map((q) => `- [${q.level}] ${q.question}`).join('\n') || '- none yet'}

Write ${count} new questions for this topic. Favour the levels with the fewest questions, cover concepts the existing list misses, and make about a third of them scenario questions.`;

  const response = await run.client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'high', format: betaZodOutputFormat(Batch) },
    system: SYSTEM,
    messages: [{ role: 'user', content: prompt }],
  });
  if (response.stop_reason === 'refusal') {
    run.log(`generate: ${topic.slug} refused ${JSON.stringify(response.stop_details)}`);
    return 0;
  }
  const batch = response.parsed_output;
  if (!batch) {
    run.log(`generate: ${topic.slug} returned no parseable output (stop_reason ${response.stop_reason})`);
    return 0;
  }

  // Duplicates are checked against every question in D1 and everything this run added.
  const fresh: Generated[] = [];
  for (const q of batch.questions.slice(0, count)) {
    const key = normalise(q.question);
    if (!q.question.trim() || !q.answer.trim() || !q.keyPoints.length || run.seen.has(key)) continue;
    run.seen.add(key);
    fresh.push(q);
  }
  if (!fresh.length) return 0;

  // Each id is picked inside its own INSERT (MAX(id) + 1, never below 100000). D1 runs writes one at a time,
  // so parallel runs and parallel topics can't collide.
  const inserts = fresh.map((q) =>
    run.db
      .prepare(
        `INSERT OR IGNORE INTO questions (id, slug, topic_slug, level, is_important, is_scenario, question, answer,
           answer_steps, answer_steps_ordered, code, code_language, key_points, status, source)
         SELECT n.id, ? || '-' || n.id, ?, ?, (SELECT COALESCE(MAX(is_important), 0) FROM questions WHERE topic_slug = ?),
           ?, ?, ?, ?, ?, ?, ?, ?, 'practice', 'generated'
         FROM (SELECT MAX(COALESCE(MAX(id), 0), ${FIRST_GENERATED_ID - 1}) + 1 AS id FROM questions) AS n`,
      )
      .bind(slugify(q.question), topic.slug, q.level, topic.slug, q.isScenario ? 1 : 0, q.question, q.answer,
        JSON.stringify(q.answerSteps), q.answerStepsOrdered ? 1 : 0, q.code, q.code ? q.codeLanguage : null,
        JSON.stringify(q.keyPoints)),
  );
  const results = await run.db.batch(inserts);
  const added = results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  run.log(`generate: ${topic.slug} +${added} practice questions (usage ${JSON.stringify(response.usage)})`);
  return added;
}

async function generateForTopic(run: Run, topic: TopicInfo, count: number): Promise<number> {
  let added = 0;
  for (let left = count; left > 0; left -= BATCH_SIZE) {
    try {
      const n = await generateBatch(run, topic, Math.min(BATCH_SIZE, left));
      added += n;
    } catch (e) {
      run.log(`generate: ${topic.slug} failed: ${e instanceof Error ? e.message : String(e)}`);
      break;
    }
  }
  return added;
}

interface TopicInfo {
  slug: string;
  name: string;
  title: string;
  summary: string;
}

/**
 * GENERATE_PLAN: comma-separated "topic-slug:count" pairs; "*:count" covers every other topic.
 * Counts are capped at 20 per topic per run.
 */
export function parsePlan(plan: string, topics: TopicInfo[]): Array<{ topic: TopicInfo; count: number }> {
  const counts = new Map<string, number>();
  let rest = 0;
  for (const part of plan.split(',')) {
    const [slug, n] = part.split(':').map((x) => x.trim());
    const count = Math.min(Math.max(Math.floor(Number(n)) || 0, 0), 20);
    if (!slug || !count) continue;
    if (slug === '*') rest = count;
    else counts.set(slug, count);
  }
  for (const slug of counts.keys()) {
    if (!topics.some((t) => t.slug === slug)) console.log(`generate: unknown topic ${slug} in GENERATE_PLAN, skipped`);
  }
  return topics
    .map((topic) => ({ topic, count: counts.get(topic.slug) ?? rest }))
    .filter((p) => p.count > 0);
}

async function startRun(env: GenerateEnv, log: (line: string) => void): Promise<Run> {
  const { results: all } = await env.DB.prepare('SELECT question FROM questions').all<{ question: string }>();
  return {
    client: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined }),
    db: env.DB,
    seen: new Set(all.map((q) => normalise(q.question))),
    log,
  };
}

function loadTopics(db: D1Database): Promise<TopicInfo[]> {
  return db.prepare('SELECT slug, name, title, summary FROM topics ORDER BY sort_order').all<TopicInfo>().then((r) => r.results);
}

/** Cron run: every topic in GENERATE_PLAN. */
export async function generateQuestions(env: GenerateEnv): Promise<void> {
  if (!env.ANTHROPIC_API_KEY) {
    console.warn('generate: ANTHROPIC_API_KEY is not set; run `npx wrangler secret put ANTHROPIC_API_KEY`');
    return;
  }
  const plan = parsePlan(env.GENERATE_PLAN ?? 'csharp-dotnet:5,aspnet-core:5', await loadTopics(env.DB));
  const run = await startRun(env, (line) => console.log(line));

  // A small worker pool: CONCURRENCY topics at a time, each topic's batches in order.
  const queue = [...plan];
  let total = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const added = await generateForTopic(run, next.topic, next.count); // await first: `total += await` would race
      total += added;
    }
  }));
  console.log(`generate: run finished, +${total} practice questions across ${plan.length} topics`);
}

function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/**
 * POST /api/admin/generate?topic=<slug>&count=<1-20>, header `Authorization: Bearer <ADMIN_TOKEN>`.
 * Generates for one topic now. One topic per request keeps each request well inside Worker limits;
 * scripts/generate-now.mjs calls it for every topic. The response streams progress lines as they
 * happen, ending with `done +N`.
 */
export async function adminGenerate(request: Request, env: GenerateEnv, ctx: ExecutionContext): Promise<Response> {
  if (!env.ADMIN_TOKEN) return new Response('Not found\n', { status: 404 });
  const auth = request.headers.get('authorization') ?? '';
  if (!sameSecret(auth, `Bearer ${env.ADMIN_TOKEN}`)) return new Response('Unauthorized\n', { status: 401 });
  if (request.method !== 'POST') return new Response('Use POST\n', { status: 405, headers: { allow: 'POST' } });
  if (!env.ANTHROPIC_API_KEY) return new Response('ANTHROPIC_API_KEY is not set on the Worker\n', { status: 500 });

  const url = new URL(request.url);
  const slug = url.searchParams.get('topic') ?? '';
  const count = Math.min(Math.max(Math.floor(Number(url.searchParams.get('count') ?? 5)) || 0, 1), 20);
  const topic = (await loadTopics(env.DB)).find((t) => t.slug === slug);
  if (!topic) return new Response(`Unknown topic: ${slug}\n`, { status: 404 });

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const write = (line: string) => writer.write(encoder.encode(line + '\n')).catch(() => {});
  // A line every 20s, so nothing between the caller and the Worker drops an idle connection.
  const heartbeat = setInterval(() => write('…'), 20000);
  ctx.waitUntil((async () => {
    try {
      write(`start ${slug} ${count}`);
      const run = await startRun(env, (line) => { console.log(line); write(line); });
      const added = await generateForTopic(run, topic, count);
      write(`done +${added}`);
    } catch (e) {
      write(`error ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      clearInterval(heartbeat);
      await writer.close().catch(() => {});
    }
  })());
  return new Response(readable, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}
