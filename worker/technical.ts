/**
 * Technical interview question lists, one page per topic or role, read from D1.
 * The non-technical questions have their own page, /interview/top-questions/ (worker/top.ts).
 *
 *   /interview/technical-questions/           list of the pages below
 *   /interview/<name>-interview-questions/    every published question for a topic or role, on one page
 *
 * Page copy lives in assets/data/technical-question-pages.json. The question count in titles is always
 * the number of questions the page really lists. A page exists only while it has at least
 * MIN_QUESTIONS, so links must come from loadTechnicalLists() rather than from the JSON directly.
 */
import CONFIG from '../assets/data/technical-question-pages.json';
import { LEVELS, QUESTION_COLUMNS, QUESTION_FROM, toQuestion, type Question, type QuestionRow } from './data';
import { NotFound, SITE, brandTitle, clip, esc, htmlResponse, page, plain, rich } from './html';

/** The non-technical page (worker/top.ts). It lives here so the two modules do not import each other. */
export const TOP_PATH = '/interview/top-questions/';

export interface TechnicalList {
  slug: string;
  name: string;
  topics: string[];
  level: string | null;
  summary: string;
  intro: string[];
  focus: string[];
  tip: string;
  /** Number of questions the page lists. */
  count: number;
}

export const TECHNICAL_PATH = '/interview/technical-questions/';
const MIN_QUESTIONS = 10;

/** Questions that repeat another one (id -> the id kept). They keep their own page, but are not listed twice here. */
const DUPLICATES: Record<string, number> = CONFIG.duplicates;
const DUPLICATE_IDS = Object.keys(DUPLICATES).map(Number);
const LISTED = `q.status = 'published'${DUPLICATE_IDS.length ? ` AND q.id NOT IN (${DUPLICATE_IDS.join(',')})` : ''}`;

/** The published question that this one repeats, or null. Search engines are pointed to it instead. */
export async function originalOf(db: D1Database, id: number): Promise<{ slug: string; question: string } | null> {
  const original = DUPLICATES[id];
  if (!original) return null;
  return db.prepare("SELECT slug, question FROM questions WHERE status = 'published' AND id = ?")
    .bind(original).first<{ slug: string; question: string }>();
}

/** Ids of duplicates whose original is published, so their pages are left out of the sitemap. */
export function redundantIds(publishedIds: number[]): Set<number> {
  const published = new Set(publishedIds);
  return new Set(DUPLICATE_IDS.filter((id) => published.has(DUPLICATES[id])));
}

export const listPath = (p: { slug: string }): string => `/interview/${p.slug}/`;
const heading = (p: TechnicalList): string => `${p.count} ${p.name} Interview Questions and Answers`;

/** The pages that currently have enough questions, with their live counts, in JSON order. */
export async function loadTechnicalLists(db: D1Database): Promise<TechnicalList[]> {
  const { results } = await db
    .prepare(`SELECT q.topic_slug AS topic, q.level, COUNT(*) AS n FROM questions q WHERE ${LISTED} GROUP BY q.topic_slug, q.level`)
    .all<{ topic: string; level: string; n: number }>();
  return CONFIG.pages
    .map((p) => ({
      ...p,
      count: results
        .filter((r) => p.topics.includes(r.topic) && (!p.level || r.level === p.level))
        .reduce((sum, r) => sum + r.n, 0),
    }))
    .filter((p) => p.count >= MIN_QUESTIONS);
}

/** Pages that list a given topic (and level, when the page is for one level): the topic's own page first. */
export function technicalListsFor(pages: TechnicalList[], topicSlug: string, level?: string): TechnicalList[] {
  return pages.filter((p) => p.topics.includes(topicSlug) && (!p.level || !level || p.level === level));
}

function sidebar(pages: TechnicalList[], active: string | null): string {
  const link = (p: TechnicalList) =>
    `    <a class="tab-btn${p.slug === active ? ' active' : ''}" href="${listPath(p)}">${esc(p.name)}<span class="count" title="${p.count} questions">${p.count}</span></a>`;
  const byTopic = pages.filter((p) => !p.level);
  const byLevel = pages.filter((p) => p.level);
  return [
    '  <nav class="sidebar" id="tabs">',
    '    <div class="eyebrow">Top questions</div>',
    `    <a class="tab-btn" href="${TOP_PATH}">Non-technical</a>`,
    '    <div class="eyebrow cc-side-head">Technical</div>',
    `    <a class="tab-btn${active === null ? ' active' : ''}" href="${TECHNICAL_PATH}">All technical lists</a>`,
    ...byTopic.map(link),
    ...(byLevel.length ? ['    <div class="eyebrow cc-side-head">By level</div>', ...byLevel.map(link)] : []),
    '  </nav>',
  ].join('\n');
}

function questionItem(q: Question, n: number): string {
  const tag = q.answerStepsOrdered ? 'ol' : 'ul';
  const steps = q.answerSteps.length
    ? `\n          <${tag} class="it-steps">${q.answerSteps.map((s) => `<li>${rich(s)}</li>`).join('')}</${tag}>`
    : '';
  const more = q.code ? 'Code example and key points' : 'Key points interviewers listen for';
  return `      <article class="it-q tq-item" id="q${q.id}">
        <h3 class="tq-question"><span class="it-q-num">${n}.</span> ${rich(q.question)}</h3>
        <p class="tq-meta"><span class="it-badge level-${q.level.toLowerCase()}">${esc(q.level)}</span>${q.isScenario ? ' <span class="it-badge it-scenario">Scenario</span>' : ''}</p>
        <div class="it-answer">
          <p>${rich(q.answer)}</p>${steps}
        </div>
        <a class="kp-link" href="/interview/q/${esc(q.slug)}/" aria-label="${esc(`${more}: ${plain(q.question)}`)}">${more} →</a>
      </article>`;
}

/** Topic pages are split by level; pages for one level are split by topic (when they have several). */
function groupQuestions(p: TechnicalList, qs: Question[]): { id: string; label: string; items: Question[] }[] {
  const groups = p.level
    ? p.topics.map((t) => {
        const items = qs.filter((q) => q.topicSlug === t);
        return { id: t, label: items[0]?.topic ?? t, items };
      })
    : LEVELS.map((l) => ({ id: l.toLowerCase(), label: l, items: qs.filter((q) => q.level === l) }));
  return groups.filter((g) => g.items.length);
}

export async function technicalListPage(db: D1Database, slug: string): Promise<Response> {
  const pages = await loadTechnicalLists(db);
  const p = pages.find((x) => x.slug === slug);
  if (!p) throw new NotFound();
  const { results } = await db
    .prepare(`SELECT ${QUESTION_COLUMNS} ${QUESTION_FROM} WHERE ${LISTED}
      AND q.topic_slug IN (${p.topics.map(() => '?').join(',')})${p.level ? ' AND q.level = ?' : ''} ORDER BY q.id`)
    .bind(...p.topics, ...(p.level ? [p.level] : []))
    .all<QuestionRow>();
  const groups = groupQuestions(p, results.map(toQuestion));
  const ordered = groups.flatMap((g) => g.items);
  // Same number as the list below, even if a question was published between the two queries.
  p.count = ordered.length;

  let n = 0;
  const sections = groups.map((g) => {
    const items = g.items.map((q) => questionItem(q, ++n)).join('\n');
    const title = `${g.label} ${p.level ? `questions for ${p.level.toLowerCase()} developers` : `${p.name} questions`}`;
    return `    <section class="tq-group">
      <h2 class="kp-section-head" id="${esc(g.id)}">${esc(title)}</h2>
${items}
    </section>`;
  });
  n = 0;
  const contents = groups.map((g) => `      <details class="tq-toc-group">
        <summary>${esc(g.label)} <span class="muted-inline">(${g.items.length})</span></summary>
        <ol class="tq-toc" start="${n + 1}">
${g.items.map((q) => { n++; return `          <li><a href="#q${q.id}">${rich(q.question)}</a></li>`; }).join('\n')}
        </ol>
      </details>`).join('\n');

  const related = pages.filter((x) => x.slug !== p.slug && x.topics.some((t) => p.topics.includes(t)));
  const practise = `/interview/?${p.topics.length === 1 ? 'topic' : 'topics'}=${p.topics.join(',')}${p.level ? `&level=${p.level}` : ''}`;

  const body = `${sidebar(pages, p.slug)}

  <main class="wide">
    <div class="eyebrow-crumb"><a href="/">home</a> / <a href="/interview/">interview</a> / <a href="${TECHNICAL_PATH}">technical questions</a> / ${esc(p.name.toLowerCase())}</div>
    <h1 class="section-head">${esc(heading(p))}</h1>
    <p class="section-sub">${esc(p.summary)}</p>

    <div class="prose">
${p.intro.map((t) => `      <p>${rich(t)}</p>`).join('\n')}
      <h2>What interviewers check</h2>
      <ul>
${p.focus.map((t) => `        <li>${rich(t)}</li>`).join('\n')}
      </ul>
      <p><b>Tip:</b> ${rich(p.tip)}</p>
    </div>
    <div class="kp-actions">
      <a class="btn primary" href="${esc(practise)}">Practise these as a mock interview →</a>
      <a class="btn" href="/interview/flashcards/">Flashcards</a>
${p.topics.length === 1 ? `      <a class="btn" href="/knowledge/${esc(p.topics[0])}/">Knowledge points</a>\n` : ''}    </div>

    <nav class="tq-contents" aria-label="Questions on this page">
      <h2 class="kp-section-head">Jump to a question</h2>
${contents}
    </nav>

${sections.join('\n')}

${related.length ? `    <h2 class="kp-section-head">Related lists</h2>\n${technicalLinks(related)}\n` : ''}  </main>`;

  const url = `${SITE}${listPath(p)}`;
  return htmlResponse(page({
    title: brandTitle(heading(p)),
    description: clip(`${p.count} ${p.name} interview questions with clear model answers. ${p.summary.replace(', from junior to senior', '')}`, 160),
    canonical: listPath(p),
    breadcrumbs: [['Home', '/'], ['Interview', '/interview/'], ['Technical questions', TECHNICAL_PATH], [p.name, listPath(p)]],
    jsonLd: [{
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: heading(p),
      url,
      numberOfItems: ordered.length,
      itemListElement: ordered.map((q, i) => ({
        '@type': 'ListItem', position: i + 1, name: plain(q.question), url: `${SITE}/interview/q/${q.slug}/`,
      })),
    }],
    shellClass: 'shell',
    body,
    scripts: [],
  }));
}

/** Row of links to technical lists. */
export function technicalLinks(pages: TechnicalList[]): string {
  return `    <p class="tq-links">${pages.map((p) => `<a class="it-chip" href="${listPath(p)}">${esc(p.name)} interview questions</a>`).join('')}</p>`;
}

export async function technicalIndex(db: D1Database): Promise<Response> {
  const pages = await loadTechnicalLists(db);
  if (!pages.length) throw new NotFound();
  const card = (p: TechnicalList) => `      <a class="grid-card" href="${listPath(p)}">
        <span class="g-badge live">${p.count} questions</span>
        <div class="g-title">${esc(p.name)} interview questions</div>
        <div class="g-desc">${esc(p.summary)}</div>
      </a>`;
  const byTopic = pages.filter((p) => !p.level);
  const byLevel = pages.filter((p) => p.level);

  const body = `${sidebar(pages, null)}

  <main class="wide">
    <div class="eyebrow-crumb"><a href="/">home</a> / <a href="/interview/">interview</a> / technical questions</div>
    <h1 class="section-head">Technical interview questions by topic</h1>
    <p class="section-sub">Every question for a topic or role on one page, with a model answer you can read straight through.</p>

    <div class="prose kp-index-prose">
      <p>Use these lists for a quick read before an interview: pick the technology in the job advert, skim the questions, and stop at the ones you
      could not answer out loud. Each question links to its own page with the key points, and often a code example.</p>
      <p>When you have read a list, test yourself on it with a <a href="/interview/">mock interview</a> or
      <a href="/interview/flashcards/">flashcards</a>. Reading an answer and giving one are different skills.</p>
      <p>Interviews also have questions with no code in them. Prepare for those with the
      <a href="${TOP_PATH}">top non-technical questions</a>.</p>
    </div>

    <h2 class="kp-section-head">By topic</h2>
    <div class="grid kp-grid">
${byTopic.map(card).join('\n')}
    </div>
${byLevel.length ? `
    <h2 class="kp-section-head">By role and level</h2>
    <div class="grid kp-grid">
${byLevel.map(card).join('\n')}
    </div>
` : ''}  </main>`;

  return htmlResponse(page({
    title: brandTitle('Technical Interview Questions by Topic'),
    description: clip('Technical interview questions and answers for developers, by topic and level: C#, ASP.NET Core, React, TypeScript, SQL Server, system design, AWS, AI and more.', 160),
    canonical: TECHNICAL_PATH,
    breadcrumbs: [['Home', '/'], ['Interview', '/interview/'], ['Technical questions', TECHNICAL_PATH]],
    shellClass: 'shell',
    body,
    scripts: [],
  }));
}

export async function technicalSitemapUrls(db: D1Database): Promise<string[]> {
  const pages = await loadTechnicalLists(db);
  if (!pages.length) return [];
  return [TECHNICAL_PATH, ...pages.map(listPath)].map((path) => `  <url><loc>${SITE}${esc(path)}</loc></url>`);
}
