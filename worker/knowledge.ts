/**
 * Server-rendered /knowledge/ routes, read from D1. A port of scripts/build_knowledge_pages.py:
 * same markup, so assets/js/knowledge.js and the CSS work unchanged.
 *
 *   /knowledge/            topic index
 *   /knowledge/<slug>/     one topic: essentials + the key points of its questions
 *
 * Topic pages are not paginated: knowledge.js counts progress over every checkbox on the
 * page, and the largest topic has 9 questions.
 */
import { LEVELS, QUESTION_COLUMNS, QUESTION_FROM, allTopics, toQuestion, type Question, type QuestionRow, type Topic } from './data';
import { NotFound, esc, htmlResponse, page, plain, rich } from './html';

function checklistItem(key: string, text: string, extraSearch = ''): string {
  const search = esc(`${plain(text)} ${extraSearch}`.toLowerCase());
  return `          <li class="kp-item" data-search="${search}"><label class="kp-check">` +
    `<input type="checkbox" data-kp="${esc(key)}"><span>${rich(text)}</span></label></li>`;
}

function sidebar(topics: Topic[], active: string | null): string {
  const label = (n: number) => `${n} interview question${n === 1 ? '' : 's'}`;
  const total = topics.reduce((n, t) => n + t.questionCount, 0);
  const links = [`    <a class="tab-btn${active === null ? ' active' : ''}" href="/knowledge/">all topics` +
    `<span class="count" title="${label(total)}">${total}</span></a>`];
  for (const t of topics) {
    links.push(`    <a class="tab-btn${t.slug === active ? ' active' : ''}" href="/knowledge/${esc(t.slug)}/">${esc(t.title.toLowerCase())}` +
      `<span class="count" title="${label(t.questionCount)}">${t.questionCount}</span></a>`);
  }
  return `  <nav class="sidebar" id="tabs">\n    <div class="eyebrow">// knowledge</div>\n${links.join('\n')}\n  </nav>`;
}

function questionCard(q: Question): string {
  const search = `${plain(q.question)} ${q.level}`.toLowerCase();
  const items = q.keyPoints.map((p, i) => checklistItem(`q${q.id}:${i}`, p, search)).join('\n');
  let steps = '';
  if (q.answerSteps.length) {
    const tag = q.answerStepsOrdered ? 'ol' : 'ul';
    steps = `<${tag} class="it-steps">${q.answerSteps.map((s) => `<li>${rich(s)}</li>`).join('')}</${tag}>`;
  }
  const code = q.code ? `<pre class="it-code" data-lang="${esc(q.codeLanguage || 'code')}"><code>${esc(q.code)}</code></pre>` : '';
  const scenario = q.isScenario ? '<span class="tag">scenario</span>' : '';
  const cardSearch = [search, plain(q.answer), ...q.answerSteps.map(plain)].join(' ').toLowerCase();
  return `      <article class="card kp-card" id="q${q.id}" data-search="${esc(cardSearch)}">
        <div class="card-bar">
          <div class="dots"><span></span><span></span><span></span></div>
          <span class="card-title"><b>Q${q.id}</b> · ${esc(q.level.toLowerCase())}</span>
          ${scenario}
          <span class="kp-progress" data-progress-for="q${q.id}"></span>
        </div>
        <div class="kp-body">
          <h3 class="kp-question">${rich(q.question)}</h3>
          <ul class="kp-list">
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

export async function topicPage(db: D1Database, slug: string): Promise<Response> {
  const topics = await allTopics(db);
  const index = topics.findIndex((t) => t.slug === slug);
  if (index === -1) throw new NotFound();
  const t = topics[index];
  const { results } = await db
    .prepare(`SELECT ${QUESTION_COLUMNS} ${QUESTION_FROM} WHERE q.status = 'published' AND q.topic_slug = ? ORDER BY q.id LIMIT 200`)
    .bind(slug)
    .all<QuestionRow>();
  const qs = results.map(toQuestion);

  const levelCounts = LEVELS.map((l) => [l, qs.filter((q) => q.level === l).length] as const);
  const levelText = levelCounts.filter(([, n]) => n).map(([l, n]) => `${n} ${l.toLowerCase()}`).join(' · ');
  const essentials = t.essentials.map((p, i) => checklistItem(`${t.slug}:e${i}`, p)).join('\n');
  const groups = LEVELS.map((level) => {
    const cards = qs.filter((q) => q.level === level).map(questionCard);
    return cards.length
      ? `    <h2 class="kp-level-head"><span class="it-badge level-${level.toLowerCase()}">${level}</span></h2>\n${cards.join('\n')}`
      : '';
  }).filter(Boolean);

  const prev = topics[index - 1];
  const next = topics[index + 1];
  const pager = '    <nav class="kp-pager" aria-label="Other topics">' +
    (prev ? `<a href="/knowledge/${esc(prev.slug)}/">← ${esc(prev.title)}</a>` : '<span></span>') +
    (next ? `<a href="/knowledge/${esc(next.slug)}/">${esc(next.title)} →</a>` : '<span></span>') + '</nav>';

  const body = `${sidebar(topics, t.slug)}

  <main class="kp-main" data-topic="${esc(t.slug)}">
    <div class="eyebrow-crumb"><a href="/">home</a> / <a href="/knowledge/">knowledge</a> / ${esc(t.slug)}</div>
    <h1 class="section-head">${esc(t.title)} — knowledge points</h1>
    <p class="section-sub">${esc(t.summary)}</p>
    <p class="kp-intro">${rich(t.intro)}</p>

    <div class="kp-toolbar">
      <span class="kp-stats">${t.pointCount} knowledge points · ${qs.length} interview question${qs.length !== 1 ? 's' : ''} (${levelText})</span>
      <span class="kp-known" id="kpKnown" aria-live="polite"></span>
    </div>
    <div class="kp-actions">
      <div class="grepbar kp-search">
        <span class="prompt">grep -i</span>
        <label for="kpSearch" class="sr-only">Filter knowledge points</label>
        <input type="text" id="kpSearch" placeholder="filter this topic…" autocomplete="off">
        <span class="cursor"></span>
      </div>
      <a class="btn primary" href="/interview/?topic=${esc(t.slug)}">Practise ${esc(t.title)} questions →</a>
      <button class="btn" type="button" id="kpHideKnown" aria-pressed="false">Hide known</button>
      <button class="btn" type="button" id="kpReset">Reset ticks</button>
    </div>
    <p class="kp-hint muted-inline">Tick the points you can explain confidently. Ticks are saved in this browser only.</p>

    <article class="card kp-card" id="essentials">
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

    <h2 class="kp-section-head">From the interview questions</h2>
${groups.join('\n')}

    <p class="muted-inline kp-empty" id="kpEmpty" hidden>No knowledge points match this filter.</p>
${pager}
  </main>`;

  return htmlResponse(page({
    title: `${t.title} Interview Knowledge Points — ${t.pointCount} Key Concepts | DevFixTools`,
    description: `${t.title} knowledge points for technical interviews: ${t.pointCount} key concepts with model answers. ${t.summary}`,
    canonical: `/knowledge/${t.slug}/`,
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
      <a href="/interview/">interview practice</a> question on that topic, grouped from beginner to advanced. Tick the points you know to
      track your progress (saved in your browser only), filter to find a concept quickly, and open any model answer in place.</p>
      <p>Start with the four core topics — C# and .NET, ASP.NET Core, React and TypeScript — then fill gaps in data, infrastructure and
      system design. When a topic feels solid, test yourself with a scored mock interview on just that topic.</p>
    </div>

    <div class="grid kp-grid">
${cards.join('\n')}
    </div>
  </main>`;

  return htmlResponse(page({
    title: 'Technical Interview Knowledge Points by Topic — C#, .NET, React, TypeScript | DevFixTools',
    description: `${total} technical interview knowledge points across ${topics.length} topics: C# / .NET 8, ASP.NET Core, React, ` +
      'TypeScript, EF Core, SQL Server, Redis, SignalR, AWS, data structures and system design.',
    canonical: '/knowledge/',
    shellClass: 'shell',
    body,
    scripts: ['/assets/js/knowledge.js'],
  }));
}
