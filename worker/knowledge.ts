/**
 * Server-rendered /knowledge/ routes, read from D1. A port of scripts/build_knowledge_pages.py:
 * same markup, so assets/js/knowledge.js and the CSS work unchanged.
 *
 *   /knowledge/            topic index
 *   /knowledge/<slug>/     one topic: essentials + the key points of its questions
 *
 *   /knowledge/<slug>/page/N/  later pages of a topic's questions
 *
 * Topic pages show TOPIC_PAGE_SIZE questions per page, ordered junior → senior. The
 * essentials card is on page 1 only. Every page carries the topic's full list of question
 * ids and point total, so knowledge.js can count progress over the whole topic.
 */
import { LEVELS, QUESTION_COLUMNS, QUESTION_FROM, TAGS, allTopics, tagLabel, toQuestion, type Question, type QuestionRow, type Topic } from './data';
import { tagChips } from './interview';
import { loadTechnicalLists, technicalLinks, technicalListsFor } from './technical';
import { NotFound, brandTitle, clip, esc, htmlResponse, page, pagerNav, plain, rich } from './html';

export const TOPIC_PAGE_SIZE = 10;

const LEVEL_ORDER = `CASE q.level ${LEVELS.map((l, i) => `WHEN '${l}' THEN ${i}`).join(' ')} ELSE ${LEVELS.length} END`;

export function topicPath(slug: string, pageNo: number): string {
  return pageNo > 1 ? `/knowledge/${slug}/page/${pageNo}/` : `/knowledge/${slug}/`;
}

function checklistItem(key: string, text: string, extraSearch = ''): string {
  const search = esc(`${plain(text)} ${extraSearch}`.toLowerCase());
  return `          <li class="kp-item" data-search="${search}"><label class="kp-check">` +
    `<input type="checkbox" data-kp="${esc(key)}"><span>${rich(text)}</span></label></li>`;
}

function sidebar(topics: Topic[], active: string | null): string {
  const label = (n: number) => `${n} interview question${n === 1 ? '' : 's'}`;
  const total = topics.reduce((n, t) => n + t.questionCount, 0);
  const links = [`    <a class="tab-btn${active === null ? ' active' : ''}" href="/knowledge/">All topics` +
    `<span class="count" title="${label(total)}">${total}</span></a>`];
  for (const t of topics) {
    links.push(`    <a class="tab-btn${t.slug === active ? ' active' : ''}" href="/knowledge/${esc(t.slug)}/">${esc(t.title)}` +
      `<span class="count" title="${label(t.questionCount)}">${t.questionCount}</span></a>`);
  }
  return `  <nav class="sidebar" id="tabs">\n    <div class="eyebrow">Topics</div>\n${links.join('\n')}\n  </nav>`;
}

function questionCard(q: Question): string {
  const search = `${plain(q.question)} ${q.level} ${q.tags.map(tagLabel).join(' ')}`.toLowerCase();
  const items = q.keyPoints.map((p, i) => checklistItem(`q${q.id}:${i}`, p, search)).join('\n');
  let steps = '';
  if (q.answerSteps.length) {
    const tag = q.answerStepsOrdered ? 'ol' : 'ul';
    steps = `<${tag} class="it-steps">${q.answerSteps.map((s) => `<li>${rich(s)}</li>`).join('')}</${tag}>`;
  }
  const code = q.code ? `<pre class="it-code" data-lang="${esc(q.codeLanguage || 'code')}"><code>${esc(q.code)}</code></pre>` : '';
  const scenario = q.isScenario ? '<span class="tag">scenario</span>' : '';
  const cardSearch = [search, plain(q.answer), ...q.answerSteps.map(plain)].join(' ').toLowerCase();
  return `      <article class="card kp-card" id="q${q.id}" data-level="${esc(q.level)}" data-tags="${esc(q.tags.join(' '))}" data-search="${esc(cardSearch)}">
        <div class="card-bar">
          <div class="dots"><span></span><span></span><span></span></div>
          <span class="card-title"><b>Q${q.id}</b> · ${esc(q.level.toLowerCase())}</span>
          ${scenario}
          <span class="kp-progress" data-progress-for="q${q.id}"></span>
        </div>
        <div class="kp-body">
          <h3 class="kp-question">${rich(q.question)}</h3>
${q.tags.length ? `          <p class="it-tag-row">${tagChips(q.tags)}</p>
` : ''}          <ul class="kp-list">
${items}
          </ul>
          <details class="kp-answer">
            <summary>Model answer</summary>
            <div class="it-answer"><p>${rich(q.answer)}</p>${steps}${code}</div>
          </details>
          <a class="kp-link" href="/interview/q/${esc(q.slug)}/">open this question on its own page →</a>
        </div>
      </article>`;
}

/** Level and tag menus for the questions on this page; knowledge.js filters the cards in place. */
function filterSelects(qs: Question[]): string {
  if (!qs.length) return '';
  const levels = LEVELS.filter((l) => qs.some((q) => q.level === l));
  const used = new Set(qs.flatMap((q) => q.tags));
  const tags = TAGS.filter((t) => used.has(t.slug));
  const levelSel = levels.length > 1
    ? `      <label for="kpLevel" class="sr-only">Filter by level</label>
      <select id="kpLevel" class="it-select"><option value="">All levels</option>${levels.map((l) => `<option>${l}</option>`).join('')}</select>
`
    : '';
  const tagSel = tags.length > 1
    ? `      <label for="kpTag" class="sr-only">Filter by tag</label>
      <select id="kpTag" class="it-select"><option value="">All tags</option>${tags.map((t) => `<option value="${esc(t.slug)}">${esc(t.label)}</option>`).join('')}</select>
`
    : '';
  return (levelSel + tagSel).replace(/\n$/, '');
}

export async function topicPage(db: D1Database, slug: string, pageNo = 1): Promise<Response> {
  const topics = await allTopics(db);
  const index = topics.findIndex((t) => t.slug === slug);
  if (index === -1) throw new NotFound();
  const t = topics[index];
  const offset = (pageNo - 1) * TOPIC_PAGE_SIZE;
  const [rows, levelRows, idRows] = await db.batch([
    db.prepare(`SELECT ${QUESTION_COLUMNS} ${QUESTION_FROM} WHERE q.status = 'published' AND q.topic_slug = ?
      ORDER BY ${LEVEL_ORDER}, q.id LIMIT ${TOPIC_PAGE_SIZE} OFFSET ${offset}`).bind(slug),
    db.prepare("SELECT level, COUNT(*) AS n FROM questions WHERE status = 'published' AND topic_slug = ? GROUP BY level").bind(slug),
    db.prepare("SELECT id FROM questions WHERE status = 'published' AND topic_slug = ? ORDER BY id").bind(slug),
  ]);
  const qs = (rows.results as unknown as QuestionRow[]).map(toQuestion);
  const byLevel = new Map((levelRows.results as { level: string; n: number }[]).map((r) => [r.level, r.n]));
  const allIds = (idRows.results as { id: number }[]).map((r) => r.id);
  const total = allIds.length;
  const pages = Math.max(1, Math.ceil(total / TOPIC_PAGE_SIZE));
  if (pageNo > pages) throw new NotFound();

  const levelText = LEVELS.filter((l) => byLevel.get(l)).map((l) => `${byLevel.get(l)} ${l.toLowerCase()}`).join(' · ');
  const essentials = t.essentials.map((p, i) => checklistItem(`${t.slug}:e${i}`, p)).join('\n');
  const groups = LEVELS.map((level) => {
    const cards = qs.filter((q) => q.level === level).map(questionCard);
    return cards.length
      ? `    <h2 class="kp-level-head"><span class="it-badge level-${level.toLowerCase()}">${level}</span></h2>\n${cards.join('\n')}`
      : '';
  }).filter(Boolean);
  const filters = filterSelects(qs);
  const first = offset + 1;
  const last = offset + qs.length;
  const pageNote = pages > 1 ? ` · showing ${first}–${last}, page ${pageNo} of ${pages}` : '';
  const questionPager = pagerNav(pageNo, pages, (n) => `${topicPath(t.slug, n)}#questions`, `${t.title} question pages`);

  const lists = technicalListsFor(await loadTechnicalLists(db), t.slug);
  const prev = topics[index - 1];
  const next = topics[index + 1];
  const pager = '    <nav class="kp-pager" aria-label="Other topics">' +
    (prev ? `<a href="/knowledge/${esc(prev.slug)}/">← ${esc(prev.title)}</a>` : '<span></span>') +
    (next ? `<a href="/knowledge/${esc(next.slug)}/">${esc(next.title)} →</a>` : '<span></span>') + '</nav>';

  const essentialsCard = `    <article class="card kp-card" id="essentials">
      <div class="card-bar">
        <div class="dots"><span></span><span></span><span></span></div>
        <span class="card-title"><b>essentials</b> · ${t.essentials.length} points</span>
        <span class="kp-progress" data-progress-for="essentials"></span>
      </div>
      <div class="kp-body">
        <ul class="kp-list">
${essentials}
        </ul>
      </div>
    </article>

`;

  const body = `${sidebar(topics, t.slug)}

  <main class="kp-main" data-topic="${esc(t.slug)}" data-total="${t.pointCount}" data-qids="${allIds.join(',')}" data-essentials="${t.essentials.length}">
    <div class="eyebrow-crumb"><a href="/">home</a> / <a href="/knowledge/">knowledge</a> / ${esc(t.slug)}</div>
    <h1 class="section-head">${esc(t.title)} — knowledge points</h1>
    <p class="section-sub">${esc(t.summary)}</p>
    <p class="kp-intro">${rich(t.intro)}</p>

    <div class="kp-toolbar">
      <span class="kp-stats">${t.pointCount} knowledge points · ${total} interview question${total !== 1 ? 's' : ''} (${levelText})${pageNote}</span>
      <span class="kp-known" id="kpKnown" aria-live="polite"></span>
    </div>
    <div class="kp-actions">
      <div class="grepbar kp-search">
        <span class="prompt">grep -i</span>
        <label for="kpSearch" class="sr-only">Filter knowledge points</label>
        <input type="text" id="kpSearch" placeholder="${pages > 1 ? 'filter this page…' : 'filter this topic…'}" autocomplete="off">
        <span class="cursor"></span>
      </div>
${filters}
      <a class="btn primary" href="/interview/?topic=${esc(t.slug)}">Practise ${esc(t.title)} questions →</a>
      <button class="btn" type="button" id="kpHideKnown" aria-pressed="false">Hide known</button>
      <button class="btn" type="button" id="kpReset">Reset ticks</button>
    </div>
    <p class="kp-hint muted-inline">Tick the points you can explain confidently. Ticks are saved in this browser only.</p>

${pageNo === 1 ? essentialsCard : ''}    <h2 class="kp-section-head" id="questions">From the interview questions${pages > 1 ? ` <span class="muted-inline">(page ${pageNo} of ${pages})</span>` : ''}</h2>
${groups.join('\n')}

    <p class="muted-inline kp-empty" id="kpEmpty" hidden>No knowledge points match this filter.</p>
${questionPager}${lists.length ? `    <h2 class="kp-section-head">Read every question on one page</h2>\n${technicalLinks(lists)}\n` : ''}${pager}
  </main>`;

  return htmlResponse(page({
    title: brandTitle(`${t.title} Interview Knowledge Points${pageNo > 1 ? ` — Page ${pageNo}` : ''}`),
    description: clip(`${t.title} knowledge points for technical interviews${pageNo > 1 ? ` (page ${pageNo} of ${pages})` : ''}: ${t.pointCount} key concepts with model answers. ${t.summary}`, 160),
    canonical: topicPath(t.slug, pageNo),
    breadcrumbs: [['Home', '/'], ['Knowledge', '/knowledge/'], [t.title, topicPath(t.slug, 1)],
      ...(pageNo > 1 ? [[`Page ${pageNo}`, topicPath(t.slug, pageNo)] as [string, string]] : [])],
    shellClass: 'shell',
    body,
    scripts: ['/assets/js/knowledge.js'],
  }));
}

export async function knowledgeIndex(db: D1Database): Promise<Response> {
  const topics = await allTopics(db);
  const total = topics.reduce((sum, t) => sum + t.pointCount, 0);
  const cards = topics.map((t) => `      <a class="grid-card" href="/knowledge/${esc(t.slug)}/">
        <span class="g-badge live">${t.pointCount} points</span>
        <div class="g-title">${esc(t.title)}</div>
        <div class="g-desc">${esc(t.summary)}</div>
        <div class="kp-card-meta">${t.questionCount} interview question${t.questionCount !== 1 ? 's' : ''}${t.hasImportant ? ' · core' : ''}</div>
      </a>`);

  const body = `${sidebar(topics, null)}

  <main class="wide">
    <div class="eyebrow-crumb"><a href="/">home</a> / knowledge</div>
    <h1 class="section-head">Interview knowledge points</h1>
    <p class="section-sub">The key points interviewers listen for, organised by topic — ${total} points across ${topics.length} topics for senior .NET and React developers.</p>

    <div class="prose kp-index-prose">
      <p>Each topic page lists the <b>essentials</b> you should be able to explain without notes, followed by the key points from every
      <a href="/interview/">interview practice</a> question on that topic, grouped from junior to senior level and tagged by concept. Tick the points you know to
      track your progress (saved in your browser only), filter to find a concept quickly, and open any model answer in place.</p>
      <p>Start with the four core topics — C# and .NET, ASP.NET Core, React and TypeScript — then fill gaps in data, infrastructure and
      system design, and practise the <a href="/knowledge/non-technical/">non-technical questions</a> too. When a topic feels solid, test yourself with a scored mock interview on just that topic.</p>
    </div>

    <div class="grid kp-grid">
${cards.join('\n')}
    </div>
  </main>`;

  return htmlResponse(page({
    title: brandTitle('Interview Knowledge Points by Topic: C#, .NET, React'),
    description: clip(`${total} technical interview knowledge points across ${topics.length} topics: C# / .NET 8, ASP.NET Core, React, ` +
      'TypeScript, EF Core, SQL Server, Redis, AWS, AI, data structures and system design.', 160),
    canonical: '/knowledge/',
    breadcrumbs: [['Home', '/'], ['Knowledge', '/knowledge/']],
    shellClass: 'shell',
    body,
    scripts: ['/assets/js/knowledge.js'],
  }));
}
