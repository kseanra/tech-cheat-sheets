/**
 * /interview/practical/ (task list) and /interview/practical/<slug>/ (one task), from D1.
 * The rows, and the HTML in them, come from scripts/practical-to-sql.mjs.
 */
import { NotFound, SITE, clip, fitTitle, esc, htmlResponse, page } from './html';

const REPO = 'kseanra/user-manager';
const CATEGORY_LABEL: Record<string, string> = { react: 'React', api: 'ASP.NET Core Web API' };

interface TaskRow {
  slug: string;
  code: string;
  title: string;
  category: string;
  level: string;
  minutes: number;
  summary: string;
  branch: string;
  answer_branch: string | null;
  requirement_html: string;
  answer_html: string | null;
}

const LIST_COLUMNS = 'slug, code, title, category, level, minutes, summary';

function badges(t: Pick<TaskRow, 'code' | 'category' | 'level' | 'minutes'>): string {
  // Reuse the question-bank level colours: Senior gets the "advanced" colour.
  const levelClass = t.level === 'Senior' ? 'level-advanced' : 'level-intermediate';
  return `<span class="it-badge">${esc(t.code)}</span> <span class="it-badge pt-cat-${esc(t.category)}">${esc(CATEGORY_LABEL[t.category] ?? t.category)}</span> <span class="it-badge ${levelClass}">${esc(t.level)}</span> <span class="it-badge">${t.minutes} min</span>`;
}

function readFilter(url: URL): { category: string; level: string } {
  const category = url.searchParams.get('category') ?? '';
  const level = url.searchParams.get('level') ?? '';
  return {
    category: category in CATEGORY_LABEL ? category : '',
    level: level === 'Intermediate' || level === 'Senior' ? level : '',
  };
}

export async function practicalIndex(db: D1Database, url: URL): Promise<Response> {
  const f = readFilter(url);
  const clauses = ["status = 'published'"];
  const binds: string[] = [];
  if (f.category) { clauses.push('category = ?'); binds.push(f.category); }
  if (f.level) { clauses.push('level = ?'); binds.push(f.level); }
  const { results } = await db
    .prepare(`SELECT ${LIST_COLUMNS} FROM practical_tasks WHERE ${clauses.join(' AND ')} ORDER BY sort_order, code`)
    .bind(...binds)
    .all<TaskRow>();

  const option = (value: string, label: string, selected: string) =>
    `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
  const cards = results.map((t) => `      <a class="grid-card pt-card" href="/interview/practical/${esc(t.slug)}/">
        <div class="pt-badges">${badges(t)}</div>
        <div class="g-title">${esc(t.title)}</div>
        <div class="g-desc">${esc(t.summary)}</div>
      </a>`).join('\n');

  const body = `  <main class="wide">
    <div class="eyebrow-crumb"><a href="/">home</a> / <a href="/interview/">interview</a> / practical</div>
    <div class="tool-head">
      <h1 class="section-head">Practical Tests</h1>
      <p class="section-sub">One-hour coding tasks for intermediate and senior developers, on a real ASP.NET Core Web API + React TypeScript app. Each task is a branch of <a href="https://github.com/${REPO}">${REPO}</a>: clone it, read the requirement, make the failing tests pass, then compare with the model answer.</p>
    </div>
    <form class="it-bank-filters" method="get" action="/interview/practical/">
      <select name="category" class="it-select" aria-label="Category">${option('', 'All categories', f.category)}${option('react', 'React', f.category)}${option('api', 'ASP.NET Core Web API', f.category)}</select>
      <select name="level" class="it-select" aria-label="Level">${option('', 'All levels', f.level)}${option('Intermediate', 'Intermediate', f.level)}${option('Senior', 'Senior', f.level)}</select>
      <button class="btn" type="submit">filter</button>
    </form>
    <div class="grid pt-grid">
${cards || '      <p class="it-muted">No tasks match.</p>'}
    </div>
    <div class="prose pt-how">
      <h2>How it works</h2>
      <ol>
        <li>Install the <a href="https://dotnet.microsoft.com/download/dotnet/9.0">.NET 9 SDK</a>, <a href="https://nodejs.org/">Node.js 18+</a> and Git.</li>
        <li>Open a task, copy its <code>git clone</code> command and start the 60-minute timer.</li>
        <li>Follow <code>TASK.md</code>. <code>dotnet test</code> and <code>npm test</code> tell you when the main behaviour works.</li>
        <li>When you're done, open the model answer and score yourself with its rubric.</li>
      </ol>
      <p>Full setup notes: <a href="https://github.com/${REPO}/blob/practical/base/PRACTICAL.md">PRACTICAL.md</a>.</p>
    </div>
  </main>`;

  const filtered = Boolean(f.category || f.level);
  return htmlResponse(page({
    title: "React & ASP.NET Core Practical Coding Tests | Kaden's DevPrep Hub",
    description: 'One-hour practical coding tests: build React TypeScript pages and ASP.NET Core Web API endpoints, each with a requirement, tests and a model answer.',
    canonical: '/interview/practical/',
    breadcrumbs: [['Home', '/'], ['Interview', '/interview/'], ['Practical Tests', '/interview/practical/']],
    shellClass: 'shell no-sidebar',
    head: filtered ? '<meta name="robots" content="noindex, follow">\n' : '',
    body,
    scripts: [],
  }));
}

export async function practicalTaskPage(db: D1Database, slug: string): Promise<Response> {
  const t = await db
    .prepare("SELECT * FROM practical_tasks WHERE status = 'published' AND slug = ?")
    .bind(slug)
    .first<TaskRow>();
  if (!t) throw new NotFound();

  const clone = `git clone -b ${t.branch} https://github.com/${REPO}.git`;
  const answer = t.answer_html && t.answer_branch
    ? `    <details class="pt-answer" id="model-answer">
      <summary>Show the model answer</summary>
      <div class="kp-actions pt-links">
        <a class="btn" href="https://github.com/${REPO}/tree/${esc(t.answer_branch)}">Answer branch</a>
        <a class="btn" href="https://github.com/${REPO}/compare/${esc(t.branch)}...${esc(t.answer_branch)}">See the full diff</a>
      </div>
      <div class="prose pt-md">
${t.answer_html}
      </div>
    </details>`
    : '';

  const body = `  <main class="wide">
    <div class="eyebrow-crumb"><a href="/">home</a> / <a href="/interview/">interview</a> / <a href="/interview/practical/">practical</a> / ${esc(t.code.toLowerCase())}</div>
    <div class="tool-head">
      <p class="section-sub pt-badges">${badges(t)}</p>
      <h1 class="section-head">${esc(t.title)}</h1>
      <p class="section-sub">${esc(t.summary)}</p>
    </div>

    <div class="tool-panel pt-start">
      <div class="panel-label">Get the task</div>
      <div class="pt-clone">
        <pre id="ptClone">${esc(clone)}</pre>
        <button class="copy-btn" type="button" data-copy="#ptClone">copy</button>
      </div>
      <div class="pt-timer" data-minutes="${t.minutes}" data-key="${esc(t.slug)}">
        <span class="pt-time" aria-live="polite">${t.minutes}:00</span>
        <button class="btn primary" type="button" data-timer="start">start timer</button>
        <button class="btn" type="button" data-timer="reset">reset</button>
        <a class="btn" href="https://github.com/${REPO}/tree/${esc(t.branch)}">View branch on GitHub</a>
      </div>
    </div>

    <article class="prose pt-md">
${t.requirement_html}
    </article>

${answer}
    <nav class="kp-pager" aria-label="Practical tests"><a href="/interview/practical/">← all practical tests</a><span></span></nav>
  </main>`;

  return htmlResponse(page({
    title: fitTitle(t.title, [` — ${CATEGORY_LABEL[t.category] ?? t.category} Practical Test`, ' — Practical Coding Test', ' — Practical Test']),
    description: clip(`${t.level} ${CATEGORY_LABEL[t.category] ?? t.category} practical test (${t.minutes} minutes): ${t.summary}`),
    canonical: `/interview/practical/${t.slug}/`,
    ogType: 'article',
    breadcrumbs: [['Home', '/'], ['Interview', '/interview/'], ['Practical Tests', '/interview/practical/'], [t.title, `/interview/practical/${t.slug}/`]],
    shellClass: 'shell no-sidebar',
    body,
    scripts: ['/assets/js/practical.js'],
  }));
}

/** Sitemap entries for the published tasks. */
export async function practicalSitemapUrls(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT slug, substr(updated_at, 1, 10) AS day FROM practical_tasks WHERE status = 'published' ORDER BY sort_order")
    .all<{ slug: string; day: string }>();
  return results.map((r) => `  <url><loc>${SITE}/interview/practical/${esc(r.slug)}/</loc><lastmod>${r.day}</lastmod></url>`);
}
