/**
 * /interview/top-questions/: the top non-technical interview questions on one page, read from D1.
 *
 * Lists every published question of the `non-technical` topic with its model answer and the sample
 * answer from its deep dive. Questions tagged `requirements` come first, then the rest.
 */
import { QUESTION_COLUMNS, QUESTION_FROM, toQuestion, type Question, type QuestionRow } from './data';
import { NotFound, SITE, brandTitle, clip, esc, htmlResponse, page, plain, rich } from './html';
import type { DeepDive } from './interview';
import { TECHNICAL_PATH, TOP_PATH, loadTechnicalLists, technicalLinks } from './technical';

const TOPIC = 'non-technical';

type TopQuestion = Question & { sample: string };

function questionItem(q: TopQuestion, n: number): string {
  const tag = q.answerStepsOrdered ? 'ol' : 'ul';
  const steps = q.answerSteps.length
    ? `\n          <${tag} class="it-steps">${q.answerSteps.map((s) => `<li>${rich(s)}</li>`).join('')}</${tag}>`
    : '';
  const sample = q.sample
    ? `\n          <details class="tq-sample">
            <summary>Sample answer</summary>
${q.sample.split(/\n\s*\n/).map((t) => `            <p>${rich(t.trim())}</p>`).join('\n')}
          </details>`
    : '';
  const more = 'Key points, common mistakes and the follow-up question';
  return `      <article class="it-q tq-item" id="q${q.id}">
        <h3 class="tq-question"><span class="it-q-num">${n}.</span> ${rich(q.question)}</h3>
        <p class="tq-meta"><span class="it-badge level-${q.level.toLowerCase()}">${esc(q.level)}</span></p>
        <div class="it-answer">
          <p>${rich(q.answer)}</p>${steps}${sample}
        </div>
        <a class="kp-link" href="/interview/q/${esc(q.slug)}/" aria-label="${esc(`${more}: ${plain(q.question)}`)}">${more} →</a>
      </article>`;
}

export async function topQuestionsPage(db: D1Database): Promise<Response> {
  const { results } = await db
    .prepare(`SELECT ${QUESTION_COLUMNS}, q.deep_dive ${QUESTION_FROM} WHERE q.status = 'published' AND q.topic_slug = ? ORDER BY q.id`)
    .bind(TOPIC)
    .all<QuestionRow & { deep_dive: string }>();
  if (!results.length) throw new NotFound();
  const questions: TopQuestion[] = results.map((row) => ({
    ...toQuestion(row),
    sample: (JSON.parse(row.deep_dive) as DeepDive).example ?? '',
  }));

  const isRequirements = (q: Question) => q.tags.includes('requirements');
  const groups = [
    { id: 'requirements', label: 'Requirements questions', items: questions.filter(isRequirements) },
    { id: 'behavioural', label: 'Communication and behavioural questions', items: questions.filter((q) => !isRequirements(q)) },
  ].filter((g) => g.items.length);
  const ordered = groups.flatMap((g) => g.items);
  const number = new Map(ordered.map((q, i) => [q.id, i + 1]));
  const heading = `Top ${ordered.length} Non-Technical Interview Questions and Answers`;

  // Optional: this page still renders if the technical lists cannot be loaded.
  const technical = await loadTechnicalLists(db).catch(() => []);

  const sidebar = `  <nav class="sidebar" id="tabs">
    <div class="eyebrow">Top questions</div>
${groups.map((g) => `    <a class="tab-btn" href="#${g.id}">${esc(g.label.replace(' questions', ''))}<span class="count" title="${g.items.length} questions">${g.items.length}</span></a>`).join('\n')}
${technical.length ? `    <div class="eyebrow cc-side-head">Technical</div>
    <a class="tab-btn" href="${TECHNICAL_PATH}">All technical lists<span class="count" title="${technical.length} lists">${technical.length}</span></a>
` : ''}  </nav>`;

  const contents = groups.map((g) => `      <p><b>${esc(g.label)}</b></p>
      <ol class="tq-toc" start="${number.get(g.items[0].id)}">
${g.items.map((q) => `        <li><a href="#q${q.id}">${rich(q.question)}</a></li>`).join('\n')}
      </ol>`).join('\n');

  const sections = groups.map((g) => `    <section>
      <h2 class="kp-section-head" id="${g.id}">${esc(g.label)}</h2>
${g.items.map((q) => questionItem(q, number.get(q.id)!)).join('\n')}
    </section>`).join('\n');

  const body = `${sidebar}

  <main class="wide">
    <div class="eyebrow-crumb"><a href="/">home</a> / <a href="/interview/">interview</a> / top questions</div>
    <h1 class="section-head">${esc(heading)}</h1>
    <p class="section-sub">Requirements, communication and behavioural questions for developers, with guidance and sample answers.</p>

    <div class="prose">
      <p>Some of the hardest interview questions have no code in them. You get a vague brief and have to decide what to ask, or you have to
      describe a disagreement without sounding difficult. Read the guidance for each question first, then open the sample answer.</p>
      <h2>If you go blank on a requirements question</h2>
      <ul>
        <li><b>Ask in this order:</b> goal, users, main features, rules and edge cases, qualities, limits.</li>
        <li><b>For the qualities (non-functional requirements), remember six words:</b> speed, scale, security, uptime, support, cost.</li>
        <li><b>Finish by checking:</b> “So the must-haves are X and Y, and the main constraint is Z. Is that right?”</li>
      </ul>
      <p><b>Tip:</b> the sample answers are made-up examples. Keep the shape, but use your own projects and facts, because the next
      question will be about the details.</p>
    </div>
    <div class="kp-actions">
      <a class="btn primary" href="/interview/?topic=${TOPIC}">Practise these as a mock interview →</a>
      <a class="btn" href="/knowledge/${TOPIC}/">Knowledge points</a>
${technical.length ? `      <a class="btn" href="${TECHNICAL_PATH}">Technical questions by topic</a>\n` : ''}    </div>

    <nav aria-label="Questions on this page">
      <h2 class="kp-section-head">Jump to a question</h2>
${contents}
    </nav>

${sections}
${technical.length ? `    <h2 class="kp-section-head">Technical questions by topic and level</h2>\n${technicalLinks(technical)}\n` : ''}  </main>`;

  return htmlResponse(page({
    title: brandTitle(heading),
    description: clip(`${ordered.length} non-technical interview questions for developers with sample answers: functional and non-functional requirements, clarifying questions, teamwork and deadlines.`, 160),
    canonical: TOP_PATH,
    breadcrumbs: [['Home', '/'], ['Interview', '/interview/'], ['Top questions', TOP_PATH]],
    jsonLd: [{
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: heading,
      url: `${SITE}${TOP_PATH}`,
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
