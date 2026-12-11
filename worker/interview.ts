/**
 * Server-rendered /interview/ routes, read from D1.
 *
 *   /interview/                    runner + page 1 of the question bank
 *   /interview/page/2/             later bank pages (?topic=&level=&q= filter any page)
 *   /interview/q/<slug>/           one question per page
 *   /interview/q/<id>/             301 to the slug URL
 *
 * The bank page uses the static interview/index.html as its template (fetched from the
 * assets binding) and swaps in the D1 data between the QUESTION-BANK markers, so its
 * copy, ad slots and scripts are edited in one place.
 */
import { LEVELS, QUESTION_COLUMNS, QUESTION_FROM, allTopics, toQuestion, type Question, type QuestionRow } from './data';
import { NotFound, SITE, clip, esc, htmlResponse, page, plain, rich } from './html';

export const BANK_PAGE_SIZE = 20;

const START = /<!-- QUESTION-BANK:START[^>]*-->/;
const END = '<!-- QUESTION-BANK:END -->';

/** Same markup as scripts/build_interview_bank.py, so interview.js and the CSS work unchanged. */
export function bankItem(q: Question): string {
  const level = q.level;
  const meta =
    `<a href="/knowledge/${esc(q.topicSlug)}/">${esc(q.topic)}</a>` + (q.isScenario ? ' · Scenario' : '') +
    ` · <a href="/interview/q/${esc(q.slug)}/">own page</a>`;
  const search = [q.topic, level, plain(q.question), plain(q.answer), ...q.answerSteps.map(plain), ...q.keyPoints.map(plain)]
    .join(' ')
    .toLowerCase();
  const lines = [
    `      <details class="it-q" id="q${q.id}" data-topic="${esc(q.topic)}" data-topic-slug="${esc(q.topicSlug)}" data-level="${level}" data-search="${esc(search)}">`,
    '        <summary>',
    `          <span class="it-badge level-${level.toLowerCase()}">${level}</span>`,
    `          <span class="it-q-title"><span class="it-q-num">Q${q.id}.</span> ${rich(q.question)}</span>`,
    `          <span class="it-q-meta">${meta}</span>`,
    '        </summary>',
    answerBlock(q, 'h4'),
    '      </details>',
  ];
  return lines.join('\n');
}

function answerBlock(q: Question, h: 'h2' | 'h4'): string {
  const lines = ['        <div class="it-answer">', `          <${h} class="it-answer-head">Model answer</${h}>`, `          <p>${rich(q.answer)}</p>`];
  if (q.answerSteps.length) {
    const tag = q.answerStepsOrdered ? 'ol' : 'ul';
    lines.push(`          <${tag} class="it-steps">`, ...q.answerSteps.map((s) => `            <li>${rich(s)}</li>`), `          </${tag}>`);
  }
  if (q.code) {
    lines.push(`          <pre class="it-code" data-lang="${esc(q.codeLanguage || 'code')}"><code>${esc(q.code)}</code></pre>`);
  }
  lines.push(`          <${h} class="it-answer-head">Key points</${h}>`, '          <ul class="it-keypoints">');
  lines.push(...q.keyPoints.map((p) => `            <li>${rich(p)}</li>`), '          </ul>', '        </div>');
  return lines.join('\n');
}

interface BankFilter {
  topic: string;
  level: string;
  q: string;
}

function readFilter(url: URL, topicSlugs: Set<string>): BankFilter {
  const topic = url.searchParams.get('topic') ?? '';
  const level = url.searchParams.get('level') ?? '';
  return {
    topic: topicSlugs.has(topic) ? topic : '',
    level: (LEVELS as readonly string[]).includes(level) ? level : '',
    q: (url.searchParams.get('q') ?? '').trim().slice(0, 100),
  };
}

function filterQuery(f: BankFilter, pageNo = 1): string {
  const p = new URLSearchParams();
  if (f.topic) p.set('topic', f.topic);
  if (f.level) p.set('level', f.level);
  if (f.q) p.set('q', f.q);
  const qs = p.toString();
  return (pageNo > 1 ? `/interview/page/${pageNo}/` : '/interview/') + (qs ? `?${qs}` : '');
}

/** Bank pages: /interview/ and /interview/page/N/. */
export async function bankPage(db: D1Database, assets: Fetcher, url: URL, pageNo: number): Promise<Response> {
  const topics = await allTopics(db);
  const f = readFilter(url, new Set(topics.map((t) => t.slug)));
  const filtered = Boolean(f.topic || f.level || f.q);

  const clauses = ["q.status = 'published'"];
  const binds: unknown[] = [];
  if (f.topic) { clauses.push('q.topic_slug = ?'); binds.push(f.topic); }
  if (f.level) { clauses.push('q.level = ?'); binds.push(f.level); }
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    clauses.push("(q.question LIKE ? ESCAPE '\\' OR q.answer LIKE ? ESCAPE '\\' OR q.key_points LIKE ? ESCAPE '\\')");
    binds.push(like, like, like);
  }
  const where = clauses.join(' AND ');
  // Page numbers (not cursors) because crawlers need stable, linkable URLs; the bank is small.
  const offset = (pageNo - 1) * BANK_PAGE_SIZE;
  const [rows, count] = await db.batch([
    db.prepare(`SELECT ${QUESTION_COLUMNS} ${QUESTION_FROM} WHERE ${where} ORDER BY q.id LIMIT ${BANK_PAGE_SIZE} OFFSET ${offset}`).bind(...binds),
    db.prepare(`SELECT COUNT(*) AS n FROM questions q WHERE ${where}`).bind(...binds),
  ]);
  const items = (rows.results as unknown as QuestionRow[]).map(toQuestion);
  const total = (count.results[0] as { n: number }).n;
  const pages = Math.max(1, Math.ceil(total / BANK_PAGE_SIZE));
  if (pageNo > pages) throw new NotFound();

  const tpl = await assets.fetch(new Request(`${url.origin}/interview/`));
  if (!tpl.ok) throw new Error(`template HTTP ${tpl.status}`);
  let html = await tpl.text();

  const start = html.match(START);
  const end = html.indexOf(END);
  if (!start || start.index === undefined || end < start.index) throw new Error('QUESTION-BANK markers missing');

  const pager = pages > 1
    ? '      <nav class="kp-pager it-pager" aria-label="Question bank pages">' +
      (pageNo > 1 ? `<a rel="prev" href="${esc(filterQuery(f, pageNo - 1))}#question-bank">← page ${pageNo - 1}</a>` : '<span></span>') +
      `<span class="muted-inline">page ${pageNo} of ${pages}</span>` +
      (pageNo < pages ? `<a rel="next" href="${esc(filterQuery(f, pageNo + 1))}#question-bank">page ${pageNo + 1} →</a>` : '<span></span>') +
      '</nav>\n'
    : '';
  const bank =
    `\n      <div class="it-bank-list" id="itBankList" data-paged="1">\n${items.map(bankItem).join('\n')}\n      </div>\n` +
    `      <p class="it-muted it-bank-empty" id="itBankEmpty"${items.length ? ' hidden' : ''}>No questions match.</p>\n` + pager;
  html = html.slice(0, start.index + start[0].length) + bank + html.slice(end);

  const countText = pages > 1 ? `(${total} questions · page ${pageNo} of ${pages})` : `(${total} questions)`;
  html = html.replace(/(<span class="muted-inline" id="itBankCount">)[^<]*/, `$1${countText}`);

  const topicOptions = ['<option value="">All topics</option>']
    .concat(topics.filter((t) => t.questionCount).map((t) =>
      `<option value="${esc(t.slug)}"${t.slug === f.topic ? ' selected' : ''}>${esc(t.topic)}</option>`))
    .join('');
  html = html.replace(/(<select id="itBankTopic"[^>]*>)[\s\S]*?(<\/select>)/, `$1${topicOptions}$2`);
  html = html.replace(/(<select id="itBankLevel"[^>]*>)[\s\S]*?(<\/select>)/, (_m, open: string, close: string) =>
    open + '<option value="">All levels</option>' +
    LEVELS.map((l) => `<option${l === f.level ? ' selected' : ''}>${l}</option>`).join('') + close);
  html = html.replace('id="itBankSearch"', `id="itBankSearch" value="${esc(f.q)}"`);

  // Filtered views are for people, not the index; numbered pages are canonical to themselves.
  const canonical = `${SITE}${pageNo > 1 ? `/interview/page/${pageNo}/` : '/interview/'}`;
  let head = `<link rel="canonical" href="${canonical}">`;
  if (filtered) head += '\n<meta name="robots" content="noindex, follow">';
  html = html.replace(/<link rel="canonical"[^>]*>/, head);
  if (pageNo > 1) {
    html = html.replace(/<title>([^<]*)<\/title>/, (_m, t: string) => `<title>${t.replace(/ \| DevFixTools$/, '')} — Page ${pageNo} | DevFixTools</title>`);
  }
  return htmlResponse(html);
}

/** One question per page: /interview/q/<slug>/. Numeric ids redirect to the slug URL. */
export async function questionPage(db: D1Database, url: URL, key: string): Promise<Response> {
  if (/^\d+$/.test(key)) {
    const row = await db.prepare("SELECT slug FROM questions WHERE id = ? AND status = 'published'").bind(Number(key)).first<{ slug: string }>();
    if (!row) throw new NotFound();
    return Response.redirect(`${url.origin}/interview/q/${row.slug}/`, 301);
  }
  const row = await db
    .prepare(`SELECT ${QUESTION_COLUMNS} ${QUESTION_FROM} WHERE q.status = 'published' AND q.slug = ?`)
    .bind(key)
    .first<QuestionRow>();
  if (!row) throw new NotFound();
  const q = toQuestion(row);
  const [prev, next] = await db.batch([
    db.prepare("SELECT slug, question FROM questions WHERE status = 'published' AND id < ? ORDER BY id DESC LIMIT 1").bind(q.id),
    db.prepare("SELECT slug, question FROM questions WHERE status = 'published' AND id > ? ORDER BY id LIMIT 1").bind(q.id),
  ]);
  const p = prev.results[0] as { slug: string; question: string } | undefined;
  const n = next.results[0] as { slug: string; question: string } | undefined;
  const link = (r: { slug: string; question: string }, label: string) =>
    `<a href="/interview/q/${esc(r.slug)}/">${label}</a>`;

  const body = `  <main class="wide">
    <div class="eyebrow-crumb"><a href="/">home</a> / <a href="/interview/">interview</a> / q${q.id}</div>
    <div class="tool-head">
      <p class="section-sub"><span class="it-badge level-${q.level.toLowerCase()}">${q.level}</span> <span class="it-q-meta"><a href="/knowledge/${esc(q.topicSlug)}/">${esc(q.topic)}</a>${q.isScenario ? ' · Scenario' : ''}</span></p>
      <h1 class="section-head">${rich(q.question)}</h1>
    </div>
    <article class="it-q-page" id="q${q.id}">
${answerBlock(q, 'h2')}
    </article>
    <div class="kp-actions">
      <a class="btn primary" href="/interview/?topic=${esc(q.topicSlug)}">Practise ${esc(q.topic)} questions →</a>
      <a class="btn" href="/knowledge/${esc(q.topicSlug)}/#q${q.id}">${esc(q.topic)} knowledge points</a>
      <a class="btn" href="/interview/#question-bank">All questions</a>
    </div>
    <nav class="kp-pager" aria-label="Other questions">${p ? link(p, '← previous question') : '<span></span>'}${n ? link(n, 'next question →') : '<span></span>'}</nav>
  </main>`;

  return htmlResponse(page({
    title: `${clip(plain(q.question), 90)} — ${q.topic} Interview Question | DevFixTools`,
    description: clip(`${q.level} ${q.topic} interview question with a model answer: ${plain(q.answer)}`),
    canonical: `/interview/q/${q.slug}/`,
    shellClass: 'shell no-sidebar',
    body,
    scripts: [],
  }));
}
