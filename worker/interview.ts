/**
 * Server-rendered /interview/ routes, read from D1.
 *
 *   /interview/                    runner + page 1 of the question bank
 *   /interview/page/2/             later bank pages (?topic=&level=&tag=&q= filter any page)
 *   /interview/q/<slug>/           one question per page
 *   /interview/q/<id>/             301 to the slug URL
 *
 * The bank page uses the static interview/index.html as its template (fetched from the
 * assets binding) and swaps in the D1 data between the QUESTION-BANK markers, so its
 * copy, ad slots and scripts are edited in one place.
 */
import {
  LEVELS, QUESTION_COLUMNS, QUESTION_FROM, TAGS, allTopics, isTag, normalLevel, tagLabel, toQuestion,
  type Question, type QuestionRow,
} from './data';
import { NotFound, SITE, SITE_NAME, clip, esc, htmlResponse, page, pagerNav, plain, rich } from './html';
import { questionDescription, questionTitle, shortQuestion } from './seo';
import { challengesForQuestion } from './challenges';
import { loadTechnicalLists, originalOf, technicalLinks, technicalListsFor } from './technical';

export const BANK_PAGE_SIZE = 10;

const START = /<!-- QUESTION-BANK:START[^>]*-->/;
const END = '<!-- QUESTION-BANK:END -->';

/** Tag chips; each links to the question bank filtered by that tag. */
export function tagChips(tags: string[]): string {
  return tags.map((t) => `<a class="it-tag" href="/interview/?tag=${esc(t)}#question-bank">${esc(tagLabel(t))}</a>`).join('');
}

/** Same markup as scripts/build_interview_bank.py, so interview.js and the CSS work unchanged. */
export function bankItem(q: Question): string {
  const level = q.level;
  const meta =
    `<a href="/knowledge/${esc(q.topicSlug)}/">${esc(q.topic)}</a>` + (q.isScenario ? ' · Scenario' : '') +
    ` · <a href="/interview/q/${esc(q.slug)}/">own page</a>` + (q.tags.length ? ` <span class="it-tag-row">${tagChips(q.tags)}</span>` : '');
  const search = [q.topic, level, ...q.tags.map(tagLabel), plain(q.question), plain(q.answer), ...q.answerSteps.map(plain), ...q.keyPoints.map(plain)]
    .join(' ')
    .toLowerCase();
  const lines = [
    `      <details class="it-q" id="q${q.id}" data-topic="${esc(q.topic)}" data-topic-slug="${esc(q.topicSlug)}" data-level="${level}" data-tags="${esc(q.tags.join(' '))}" data-search="${esc(search)}">`,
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

/** The longer write-up kept in questions.deep_dive; shown only on the question's own page. */
export interface DeepDive {
  why?: string;
  example?: string;
  exampleCode?: string | null;
  exampleLanguage?: string | null;
  exampleNote?: string;
  mistakes?: string[];
  followUp?: string;
  followUpAnswer?: string;
}

/** Reads deep_dive on its own, so pages keep working if migration 0004 has not run yet. */
async function loadDeepDive(db: D1Database, id: number): Promise<DeepDive> {
  try {
    const row = await db.prepare('SELECT deep_dive FROM questions WHERE id = ?').bind(id).first<{ deep_dive: string }>();
    return row ? (JSON.parse(row.deep_dive) as DeepDive) : {};
  } catch {
    return {};
  }
}

const paras = (text: string) => text.split(/\n\s*\n/).map((t) => `          <p>${rich(t.trim())}</p>`);

export function deepDiveBlock(d: DeepDive): string {
  const lines: string[] = [];
  if (d.why) lines.push('          <h2 class="it-answer-head">Why interviewers ask this</h2>', ...paras(d.why));
  if (d.example || d.exampleCode) {
    lines.push('          <h2 class="it-answer-head">Worked example</h2>');
    if (d.example) lines.push(...paras(d.example));
    if (d.exampleCode) lines.push(`          <pre class="it-code" data-lang="${esc(d.exampleLanguage || 'code')}"><code>${esc(d.exampleCode)}</code></pre>`);
    if (d.exampleNote) lines.push(...paras(d.exampleNote));
  }
  if (d.mistakes?.length) {
    lines.push('          <h2 class="it-answer-head">Common mistakes</h2>', '          <ul class="it-keypoints">',
      ...d.mistakes.map((m) => `            <li>${rich(m)}</li>`), '          </ul>');
  }
  if (d.followUp) {
    lines.push('          <h2 class="it-answer-head">Likely follow-up question</h2>', `          <p><b>${rich(d.followUp)}</b></p>`);
    if (d.followUpAnswer) lines.push(...paras(d.followUpAnswer));
  }
  return lines.length ? ['        <div class="it-answer it-deep-dive">', ...lines, '        </div>'].join('\n') : '';
}

interface BankFilter {
  topic: string;
  level: string;
  tag: string;
  q: string;
}

function readFilter(url: URL, topicSlugs: Set<string>): BankFilter {
  const topic = url.searchParams.get('topic') ?? '';
  const tag = url.searchParams.get('tag') ?? '';
  return {
    topic: topicSlugs.has(topic) ? topic : '',
    level: normalLevel(url.searchParams.get('level')),
    tag: isTag(tag) ? tag : '',
    q: (url.searchParams.get('q') ?? '').trim().slice(0, 100),
  };
}

function filterQuery(f: BankFilter, pageNo = 1): string {
  const p = new URLSearchParams();
  if (f.topic) p.set('topic', f.topic);
  if (f.level) p.set('level', f.level);
  if (f.tag) p.set('tag', f.tag);
  if (f.q) p.set('q', f.q);
  const qs = p.toString();
  return (pageNo > 1 ? `/interview/page/${pageNo}/` : '/interview/') + (qs ? `?${qs}` : '');
}

/** Bank pages: /interview/ and /interview/page/N/. */
export async function bankPage(db: D1Database, assets: Fetcher, url: URL, pageNo: number): Promise<Response> {
  const topics = await allTopics(db);
  const f = readFilter(url, new Set(topics.map((t) => t.slug)));
  const filtered = Boolean(f.topic || f.level || f.tag || f.q);

  const clauses = ["q.status = 'published'"];
  const binds: unknown[] = [];
  if (f.topic) { clauses.push('q.topic_slug = ?'); binds.push(f.topic); }
  if (f.level) { clauses.push('q.level = ?'); binds.push(f.level); }
  if (f.tag) { clauses.push('EXISTS (SELECT 1 FROM json_each(q.tags) WHERE json_each.value = ?)'); binds.push(f.tag); }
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

  const pager = pagerNav(pageNo, pages, (n) => `${filterQuery(f, n)}#question-bank`, 'Question bank pages');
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
  html = html.replace(/(<select id="itBankTag"[^>]*>)[\s\S]*?(<\/select>)/, (_m, open: string, close: string) =>
    open + '<option value="">All tags</option>' +
    TAGS.map((t) => `<option value="${esc(t.slug)}"${t.slug === f.tag ? ' selected' : ''}>${esc(t.label)}</option>`).join('') + close);
  html = html.replace('id="itBankSearch"', `id="itBankSearch" value="${esc(f.q)}"`);

  // Filtered views are for people, not the index; numbered pages are canonical to themselves.
  const canonical = `${SITE}${pageNo > 1 ? `/interview/page/${pageNo}/` : '/interview/'}`;
  let head = `<link rel="canonical" href="${canonical}">`;
  if (filtered) head += '\n<meta name="robots" content="noindex, follow">';
  html = html.replace(/<link rel="canonical"[^>]*>/, head);
  if (pageNo > 1) {
    html = html.replace(/<title>([^<]*)<\/title>/, (_m, t: string) => `<title>${t.replace(/ \| Kaden's DevPrep Hub$/, '')} — Page ${pageNo}</title>`);
    // A distinct description per page, so Google does not treat the pages as duplicates.
    html = html.replace(/(<meta (?:name="description"|property="og:description") content=")([^"]*)/g, (_m, open: string, d: string) =>
      `${open}${esc(clip(`Questions ${offset + 1}–${Math.min(offset + BANK_PAGE_SIZE, total)} of ${total}. ${d.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"')}`, 160))}`);
    // The template's SEO block describes page 1; point its URL and title at this page.
    html = html.replace(/(<meta property="og:url" content=")[^"]*/, `$1${canonical}`);
    html = html.replace(/(<meta property="og:title" content=")([^"]*)/, (_m, open: string, t: string) => `${open}${t} — Page ${pageNo}`);
    html = html.replace(/("name":"Interview","item":"[^"]*"\})\]/, (_m, last: string) =>
      `${last},{"@type":"ListItem","position":3,"name":"Page ${pageNo}","item":"${canonical}"}]`);
  }
  return htmlResponse(html);
}

/** Questions with a longer side-by-side page under /compare/ (static pages in compare/). */
/** "Code challenge:" links under a question, from D1 (challenge_questions). */
function challengeLinks(list: { slug: string; title: string }[]): string {
  if (!list.length) return '';
  const links = list.map(({ slug, title }) => `<a href="/challenges/${esc(slug)}/">${esc(title)}</a>`).join(' · ');
  return `        <p class="it-compare-link">${list.length > 1 ? 'Code challenges' : 'Code challenge'}: ${links} →</p>\n`;
}

const COMPARE: Record<number, [string, string]> = {
  2: ['abstract-class-vs-interface-csharp', 'Abstract class vs interface'],
  3: ['type-vs-interface-typescript', 'type vs interface'],
  6: ['addsingleton-vs-addscoped-vs-addtransient', 'AddSingleton vs AddScoped vs AddTransient'],
  16: ['ienumerable-vs-iqueryable', 'IEnumerable vs IQueryable'],
  18: ['minimal-apis-vs-controllers', 'Minimal APIs vs controllers'],
  22: ['usememo-vs-usecallback', 'useMemo vs useCallback'],
  36: ['task-vs-valuetask', 'Task vs ValueTask'],
  40: ['addsingleton-vs-addscoped-vs-addtransient', 'AddSingleton vs AddScoped vs AddTransient'],
  53: ['rag-vs-fine-tuning', 'RAG vs fine-tuning'],
};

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
  const deep = deepDiveBlock(await loadDeepDive(db, q.id));
  // Optional: before migration 0006 runs, question pages still render without these links.
  const challenges = await challengesForQuestion(db, q.id).catch(() => []);
  const original = await originalOf(db, q.id);
  const lists = technicalListsFor(await loadTechnicalLists(db), q.topicSlug, q.level);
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
      <p class="section-sub"><span class="it-badge level-${q.level.toLowerCase()}">${q.level}</span> <span class="it-q-meta"><a href="/knowledge/${esc(q.topicSlug)}/">${esc(q.topic)}</a>${q.isScenario ? ' · Scenario' : ''}</span>${q.tags.length ? ` <span class="it-tag-row">${tagChips(q.tags)}</span>` : ''}</p>
      <h1 class="section-head">${rich(q.question)}</h1>
    </div>
    <article class="it-q-page" id="q${q.id}">
${answerBlock(q, 'h2')}
${original ? `        <p class="it-compare-link">Fuller answer with an example: <a href="/interview/q/${esc(original.slug)}/">${rich(original.question)} →</a></p>\n` : ''}${deep}
${challengeLinks(challenges)}${COMPARE[q.id] ? `        <p class="it-compare-link">Read the full comparison: <a href="/compare/${COMPARE[q.id][0]}/">${esc(COMPARE[q.id][1])} →</a></p>` : ''}
    </article>
    <div class="kp-actions">
      <a class="btn primary" href="/interview/?topic=${esc(q.topicSlug)}">Practise ${esc(q.topic)} questions →</a>
      <a class="btn" href="/knowledge/${esc(q.topicSlug)}/#q${q.id}">${esc(q.topic)} knowledge points</a>
      <a class="btn" href="/interview/#question-bank">All questions</a>
    </div>
${lists.length ? `    <h2 class="kp-section-head">More questions like this</h2>\n${technicalLinks(lists)}\n` : ''}    <nav class="kp-pager" aria-label="Other questions">${p ? link(p, '← previous question') : '<span></span>'}${n ? link(n, 'next question →') : '<span></span>'}</nav>
  </main>`;

  const questionText = plain(q.question);
  const pageUrl = `${SITE}/interview/q/${q.slug}/`;
  // Site-authored Q&A: FAQPage (not QAPage, which Google reserves for pages where users post answers).
  const faq = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    url: pageUrl,
    mainEntity: [{
      '@type': 'Question',
      name: questionText,
      acceptedAnswer: {
        '@type': 'Answer',
        text: [plain(q.answer), ...q.answerSteps.map(plain)].join(' '),
        url: pageUrl,
      },
    }],
    publisher: { '@type': 'Organization', name: SITE_NAME, url: `${SITE}/`, logo: { '@type': 'ImageObject', url: `${SITE}/apple-touch-icon.png` } },
  };
  return htmlResponse(page({
    title: questionTitle(q),
    description: questionDescription(q),
    canonical: `/interview/q/${original?.slug ?? q.slug}/`,
    ogType: 'article',
    breadcrumbs: [['Home', '/'], ['Interview', '/interview/'], [shortQuestion(q), `/interview/q/${q.slug}/`]],
    jsonLd: original ? [] : [faq],
    shellClass: 'shell no-sidebar',
    body,
    scripts: [],
  }));
}
