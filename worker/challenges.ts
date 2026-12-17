/**
 * /challenges/ (list) and /challenges/<slug>/ (one challenge), from D1 table code_challenges.
 * Rows come from assets/data/code-challenges.json via scripts/json-to-sql.mjs.
 *
 * scripts/build_challenges.py writes the same markup as static files; the Worker serves those
 * when D1 fails (see worker/index.ts), so keep the two in step.
 */
import { TAGS, tagLabel } from './data';
import { NotFound, SITE, SITE_NAME, clip, esc, htmlResponse, page } from './html';

/** Topic slug -> [label, page with the topic's questions]. Order = sidebar order. */
const TOPICS: Record<string, [string, string]> = {
  'csharp-dotnet': ['C# / .NET', '/interview/?topic=csharp-dotnet#question-bank'],
  'aspnet-core': ['ASP.NET Core', '/interview/?topic=aspnet-core#question-bank'],
  'ef-core': ['EF Core', '/interview/?topic=ef-core#question-bank'],
  'sql-server': ['SQL Server', '/interview/?topic=sql-server#question-bank'],
  javascript: ['JavaScript', '/guides/javascript/'],
  typescript: ['TypeScript', '/interview/?topic=typescript#question-bank'],
  react: ['React', '/interview/?topic=react#question-bank'],
};
const KINDS: Record<string, string> = { output: 'What does it print?', bug: 'Find the bug' };
const LANG_LABEL: Record<string, string> = { csharp: 'C#', sql: 'SQL', javascript: 'JavaScript', typescript: 'TypeScript', jsx: 'React (JSX)' };
const LEVELS = ['Junior', 'Mid', 'Senior'];

interface ListRow {
  slug: string;
  kind: string;
  topic_slug: string;
  level: string;
  tags: string;
  title: string;
  summary: string;
}

interface ChallengeRow extends ListRow {
  prompt: string;
  lang: string;
  code: string;
  answer: string;
  explanation: string;
  fix: string | null;
  takeaway: string;
  related: string;
}

const LIST_COLUMNS = 'slug, kind, topic_slug, level, tags, title, summary';

const topicLabel = (slug: string) => TOPICS[slug]?.[0] ?? slug;
const topicHref = (slug: string) => TOPICS[slug]?.[1] ?? '/challenges/';
const parse = <T>(json: string, fallback: T): T => {
  try { return JSON.parse(json) as T; } catch { return fallback; }
};

async function loadList(db: D1Database): Promise<ListRow[]> {
  const { results } = await db
    .prepare(`SELECT ${LIST_COLUMNS} FROM code_challenges WHERE status = 'published' ORDER BY sort_order, slug`)
    .all<ListRow>();
  return results;
}

function sidebar(items: ListRow[], active: string | null): string {
  const lines = ['  <nav class="sidebar" id="tabs">', '    <div class="eyebrow">Code challenges</div>',
    `    <a class="tab-btn${active === null ? ' active' : ''}" href="/challenges/">all challenges</a>`];
  const groups = new Map<string, ListRow[]>();
  for (const c of items) groups.set(c.topic_slug, [...(groups.get(c.topic_slug) ?? []), c]);
  for (const [topic, list] of groups) {
    lines.push(`    <div class="eyebrow cc-side-head">${esc(topicLabel(topic))}</div>`);
    for (const c of list) {
      lines.push(`    <a class="tab-btn${c.slug === active ? ' active' : ''}" href="/challenges/${esc(c.slug)}/" data-cc-slug="${esc(c.slug)}">${esc(c.title)}</a>`);
    }
  }
  lines.push('  </nav>');
  return lines.join('\n');
}

function tagChips(tags: string[]): string {
  return tags.map((t) => `<a class="it-tag" href="/interview/?tag=${esc(t)}#question-bank">${esc(tagLabel(t))}</a>`).join('');
}

const codeBlock = (code: string, lang: string) =>
  `<pre class="it-code cc-code" data-lang="${esc(LANG_LABEL[lang] ?? lang)}"><code>${esc(code)}</code></pre>`;

function pageTitle(c: ListRow): string {
  const label = topicLabel(c.topic_slug);
  for (const t of [`${c.title}: ${label} Code Challenge`, `${c.title} (${label} challenge)`, `${c.title} (${label})`, c.title]) {
    if (t.length <= 70) return t;
  }
  return c.title.slice(0, 70);
}

function articleLd(headline: string, description: string, url: string): object {
  const org = { '@type': 'Organization', name: SITE_NAME, url: `${SITE}/` };
  return {
    '@context': 'https://schema.org', '@type': 'TechArticle', headline: headline.slice(0, 110), description, url,
    mainEntityOfPage: url, image: `${SITE}/assets/img/og-default.jpg`, inLanguage: 'en', author: org,
    publisher: { ...org, logo: { '@type': 'ImageObject', url: `${SITE}/apple-touch-icon.png` } },
  };
}

export async function challengesIndex(db: D1Database, url: URL): Promise<Response> {
  const items = await loadList(db);
  // Table exists but is not seeded yet: let worker/index.ts serve the static copy instead.
  if (!items.length) throw new Error('code_challenges is empty');
  const count = (k: string) => items.filter((c) => !k || c.kind === k).length;
  const kinds = [['', 'All'], ...Object.entries(KINDS)].map(([k, v]) =>
    `<button type="button" class="it-chip${k === '' ? ' is-on' : ''}" data-cc-kind="${k}" aria-pressed="${k === '' ? 'true' : 'false'}">${esc(v)} <span class="it-chip-count">${count(k)}</span></button>`).join('');
  const topics = Object.entries(TOPICS).filter(([t]) => items.some((c) => c.topic_slug === t))
    .map(([t, [label]]) => `<option value="${t}">${esc(label)}</option>`).join('');
  const levels = LEVELS.map((l) => `<option>${l}</option>`).join('');
  const tagsUsed = new Set(items.flatMap((c) => parse<string[]>(c.tags, [])));
  const tags = TAGS.filter((t) => tagsUsed.has(t.slug))
    .map((t) => `<option value="${esc(t.slug)}">${esc(t.label)}</option>`).join('');
  const cards = items.map((c) => `      <a class="grid-card cc-card" href="/challenges/${esc(c.slug)}/" data-cc-slug="${esc(c.slug)}" data-kind="${esc(c.kind)}" data-topic="${esc(c.topic_slug)}" data-level="${esc(c.level)}" data-tags="${esc(parse<string[]>(c.tags, []).join(' '))}">
        <span class="g-badge live level-${c.level.toLowerCase()}">${c.level.toLowerCase()}</span>
        <div class="g-title">${esc(c.title)}</div>
        <div class="g-desc">${esc(c.summary)}</div>
        <div class="kp-card-meta">${esc(topicLabel(c.topic_slug))} · <span class="cc-kind-text cc-kind-${esc(c.kind)}">${KINDS[c.kind] ?? ''}</span><span class="cc-seen" hidden> · answer seen ✓</span></div>
      </a>`).join('\n');
  const nOut = items.filter((c) => c.kind === 'output').length;
  const nBug = items.length - nOut;
  const filtered = ['kind', 'topic', 'level', 'tag'].some((k) => url.searchParams.has(k));

  const body = `${sidebar(items, null)}

  <main>
    <div class="eyebrow-crumb"><a href="/">home</a> / challenges</div>
    <h1 class="section-head">Code challenges: what does it print? Find the bug.</h1>
    <p class="section-sub">${items.length} short snippets from real interviews and real production bugs: ${nOut} where you predict the output and ${nBug} where you spot what is wrong. Each answer is hidden until you click, with an explanation and a fix.</p>

    <div class="prose kp-index-prose">
      <p>Interviewers love small code snippets because they show quickly whether you understand how a language actually behaves, not just
      what its keywords are called. A closure that captures the wrong variable, a LINQ query that runs later than you think, middleware in
      the wrong order or a React state update that reads a stale value: each one fits in a dozen lines, and each one has caused real outages.</p>
      <p>Read the code, decide on your answer, then open it. Every explanation walks through <b>why</b> the code behaves the way it does,
      shows the corrected version, and links to the related questions in the <a href="/interview/">interview question bank</a> and the
      <a href="/compare/">comparison pages</a>, so you can turn a puzzle into a full interview answer.</p>
    </div>

    <section class="cc-filters" aria-label="Filter challenges">
      <div class="it-chips" role="group" aria-label="Challenge type">${kinds}</div>
      <div class="cc-selects">
        <label for="ccTopic" class="sr-only">Filter by topic</label>
        <select id="ccTopic" class="it-select"><option value="">All topics</option>${topics}</select>
        <label for="ccLevel" class="sr-only">Filter by level</label>
        <select id="ccLevel" class="it-select"><option value="">All levels</option>${levels}</select>
        <label for="ccTag" class="sr-only">Filter by tag</label>
        <select id="ccTag" class="it-select"><option value="">All tags</option>${tags}</select>
      </div>
      <p class="it-muted cc-status" id="ccStatus" aria-live="polite"></p>
    </section>

    <div class="grid kp-grid" id="ccGrid">
${cards}
    </div>
    <p class="it-muted" id="ccEmpty" hidden>No challenges match these filters yet. <button type="button" class="it-link" id="ccClear">Clear the filters</button></p>

    <div class="prose">
      <h2>How to practise with code challenges</h2>
      <p>Treat each snippet like a whiteboard question. Before you open the answer, say what the code does line by line and commit to an
      answer. In an interview, explaining your reasoning out loud matters more than getting the exact output right: "a lambda captures the
      variable, not its value, so by the time it runs the loop has finished" earns credit even if you miscount.</p>
      <p>For the <b>find the bug</b> challenges, describe the symptom a user or an on-call engineer would see, not only the line that is wrong.
      "Under load the API throws socket errors" or "users sometimes see the previous profile" is how these bugs arrive in real life, and
      interviewers often start from the symptom and ask you to work backwards.</p>
      <p>Your browser remembers which answers you have opened, so you can see at a glance which challenges are left. Nothing is uploaded.
      When you get one wrong, read the linked interview question and try the <a href="/interview/flashcards/">flashcards</a> for that topic.</p>
    </div>
  </main>`;

  return htmlResponse(page({
    title: "Code Challenges: What Does It Print? Find the Bug | Kaden's DevPrep Hub",
    description: 'Short C#, ASP.NET Core, EF Core, SQL, JavaScript, TypeScript and React code challenges: predict the output or find the bug, then reveal a full explanation.',
    canonical: '/challenges/',
    breadcrumbs: [['Home', '/'], ['Code challenges', '/challenges/']],
    shellClass: 'shell',
    head: filtered ? '<meta name="robots" content="noindex, follow">\n' : '',
    body,
    scripts: ['/assets/js/challenges.js'],
  }));
}

export async function challengePage(db: D1Database, slug: string): Promise<Response> {
  const c = await db
    .prepare("SELECT * FROM code_challenges WHERE status = 'published' AND slug = ?")
    .bind(slug)
    .first<ChallengeRow>();
  if (!c) throw new NotFound();
  const items = await loadList(db);
  const i = items.findIndex((x) => x.slug === c.slug);
  const prev = i > 0 ? items[i - 1] : null;
  const next = i >= 0 && i + 1 < items.length ? items[i + 1] : null;
  const label = topicLabel(c.topic_slug);
  const href = topicHref(c.topic_slug);
  const kindLabel = KINDS[c.kind] ?? c.kind;
  const tags = parse<string[]>(c.tags, []);
  const related = parse<[string, string][]>(c.related, []);

  let description = `${c.level}-level ${label} code challenge (${kindLabel.toLowerCase().replace(/\?$/, '')}). ${c.summary} Answer and explanation included.`;
  if (description.length > 160) description = clip(`${label} code challenge: ${c.summary}`, 160);

  const fixHead = c.kind === 'bug' ? 'The fix' : 'How to get the result you might have expected';
  const fix = c.fix ? `
        <h2>${fixHead}</h2>
        ${codeBlock(c.fix, c.lang)}` : '';
  const relatedBlock = related.length ? `
    <div class="prose cc-related">
      <h2>Related reading</h2>
      <ul>${related.map(([t, h]) => `<li><a href="${esc(h)}">${esc(t)}</a></li>`).join('')}</ul>
    </div>` : '';
  const pagerPrev = prev ? `<a href="/challenges/${esc(prev.slug)}/">← ${esc(prev.title)}</a>` : '<span></span>';
  const pagerNext = next ? `<a href="/challenges/${esc(next.slug)}/">${esc(next.title)} →</a>` : '<span></span>';

  // answer and explanation are trusted HTML from our own JSON (see the seed script).
  const body = `${sidebar(items, c.slug)}

  <main>
    <div class="eyebrow-crumb"><a href="/">home</a> / <a href="/challenges/">challenges</a> / ${esc(c.slug)}</div>
    <p class="section-sub cc-meta"><span class="it-badge level-${c.level.toLowerCase()}">${esc(c.level)}</span> <span class="cc-kind cc-kind-${esc(c.kind)}">${esc(kindLabel)}</span> <span class="it-q-meta"><a href="${href}">${esc(label)}</a></span> <span class="it-tag-row">${tagChips(tags)}</span></p>
    <h1 class="section-head">${esc(c.title)}</h1>
    <p class="section-sub">${esc(c.summary)}</p>

    <article class="cc-challenge" data-cc-slug="${esc(c.slug)}">
      <p class="cc-prompt">${esc(c.prompt)}</p>
      ${codeBlock(c.code, c.lang)}
      <p class="cc-hint it-muted">Decide on your answer before you open it. Saying it out loud, as you would in an interview, is good practice.</p>

      <details class="cc-reveal" id="answer">
        <summary><span class="cc-reveal-closed">Show the answer</span><span class="cc-reveal-open">Hide the answer</span></summary>
        <div class="cc-answer-short"><span class="cc-answer-label">Answer</span> ${c.answer}</div>
        <div class="prose cc-explain">
        <h2>Why</h2>
${c.explanation.trim()}${fix}
        <p class="cc-takeaway"><b>Remember:</b> ${esc(c.takeaway)}</p>
        </div>
      </details>
    </article>
${relatedBlock}
    <div class="kp-actions">
      ${next ? `<a class="btn primary" href="/challenges/${esc(next.slug)}/">Next challenge →</a>` : '<a class="btn primary" href="/challenges/">All challenges</a>'}
      <a class="btn" href="/challenges/?topic=${esc(c.topic_slug)}">More ${esc(label)} challenges</a>
      <a class="btn" href="${href}">${c.topic_slug === 'javascript' ? 'JavaScript guide' : `Practise ${esc(label)} questions`}</a>
    </div>
    <nav class="kp-pager" aria-label="Other challenges">${pagerPrev}${pagerNext}</nav>
  </main>`;

  const pageUrl = `${SITE}/challenges/${c.slug}/`;
  return htmlResponse(page({
    title: pageTitle(c),
    description,
    canonical: `/challenges/${c.slug}/`,
    ogType: 'article',
    breadcrumbs: [['Home', '/'], ['Code challenges', '/challenges/'], [c.title, `/challenges/${c.slug}/`]],
    jsonLd: [articleLd(c.title, description, pageUrl)],
    shellClass: 'shell',
    body,
    scripts: ['/assets/js/challenges.js'],
  }));
}

/** Challenges that link to an interview question, for "Code challenge:" links on question pages. */
export async function challengesForQuestion(db: D1Database, questionId: number): Promise<{ slug: string; title: string }[]> {
  const { results } = await db
    .prepare(`SELECT c.slug, c.title FROM challenge_questions q JOIN code_challenges c ON c.slug = q.challenge_slug
              WHERE q.question_id = ? AND c.status = 'published' ORDER BY c.sort_order`)
    .bind(questionId)
    .all<{ slug: string; title: string }>();
  return results;
}

/** Sitemap entries for published challenges that the static sitemap.xml does not list yet. */
export async function challengeSitemapUrls(db: D1Database, staticXml: string): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT slug, substr(updated_at, 1, 10) AS day FROM code_challenges WHERE status = 'published' ORDER BY sort_order")
    .all<{ slug: string; day: string }>();
  return results
    .filter((r) => !staticXml.includes(`<loc>${SITE}/challenges/${r.slug}/</loc>`))
    .map((r) => `  <url><loc>${SITE}/challenges/${esc(r.slug)}/</loc><lastmod>${r.day}</lastmod></url>`);
}
