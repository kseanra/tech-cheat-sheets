/** Titles and meta descriptions for question pages: always whole sentences, never cut off mid-way. */
import SEO from '../assets/data/question-seo.json';
import type { Question } from './data';
import { clip, fitTitle, plain } from './html';

const DESCRIPTION_MAX = 160;
/** A sentence, or a clause cut out of one, shorter than this says too little to stand alone. */
const DESCRIPTION_MIN = 45;

/** Splits Markdown-ish answer text into sentences. "e.g. a" does not split, because the next letter is lower case. */
function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+(?=[A-Z`"'*(])/).map((s) => plain(s).trim()).filter(Boolean);
}

const balanced = (s: string) => s.split('(').length === s.split(')').length && s.split('"').length % 2 === 1;

/**
 * The longest leading part of a long sentence that still reads as a sentence: it ends before a
 * semicolon, colon, bracket or a word that only adds detail. Returns '' when there is no such place.
 */
function mainClause(sentence: string, max: number): string {
  const breaks = /[;:](?=\s)|,? (?=\()|,? (?=(?:so|because|which|such as|for example|including|but|while|where|when|by|with|using|and then)\s)/g;
  let best = '';
  for (const m of sentence.matchAll(breaks)) {
    const part = sentence.slice(0, m.index).replace(/[,\s]+$/, '');
    if (part.length > max - 1) break;
    // ", so" and friends end a clause; without the comma these words are usually needed ("used with X").
    const joined = m[0].startsWith(' ') && sentence[m.index + 1] !== '(';
    if (part.length >= DESCRIPTION_MIN && balanced(part) && !joined) best = `${part}.`;
  }
  return best;
}

/**
 * A meta description made of whole sentences from the model answer. Answers that only introduce a
 * list ("Measure first, then:") are followed by the names of the first steps. An answer whose first
 * sentence is too long to shorten has a hand-written description in question-seo.json.
 */
export function questionDescription(q: Question): string {
  const written = (SEO.descriptions as Record<string, string>)[q.id];
  if (written) return written;
  const label = `${q.topic} interview question (${q.level}): `;
  let [first = '', ...rest] = sentences(q.answer);
  if (first.endsWith(':') && q.answerSteps.length) {
    const names = q.answerSteps.map((s) => /^\*\*([^*]+?):?\*\*/.exec(s)?.[1]).filter((n): n is string => Boolean(n)).map(plain);
    const intro = first;
    first = `${intro.slice(0, -1).replace(/,? then$/, '')}.`;
    for (let n = names.length; n > 0; n--) {
      const list = `${intro} ${names.slice(0, n).map((s, i) => (i ? s.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()) : s)).join(', ')}.`;
      if (list.length <= DESCRIPTION_MAX) {
        first = list;
        break;
      }
    }
  }
  if (first.length > DESCRIPTION_MAX) {
    first = mainClause(first, DESCRIPTION_MAX) || clip(first, DESCRIPTION_MAX);
    rest = [];
  }
  let text = (label + first).length <= DESCRIPTION_MAX ? label + first : first;
  for (const s of rest) {
    if (s.endsWith(':') || `${text} ${s}`.length > DESCRIPTION_MAX) break;
    text = `${text} ${s}`;
  }
  return text;
}

/**
 * The question as a page title of at most 70 characters. Long questions have a hand-written short
 * title in question-seo.json; one without falls back to its last sentence that fits.
 */
export function questionTitle(q: Question): string {
  const suffixes = [` — ${q.topic} Interview Question`, ` — ${q.topic} Interview`, ' — Interview Question', ''];
  return fitTitle(shortQuestion(q), suffixes);
}

export function shortQuestion(q: Question, max = 70): string {
  const full = plain(q.question);
  if (full.length <= max) return full;
  const short = (SEO.titles as Record<string, string>)[q.id];
  if (short) return short;
  return sentences(q.question).filter((s) => s.length <= max && s.length >= 25).pop() ?? full;
}
