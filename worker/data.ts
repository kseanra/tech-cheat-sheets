/** D1 row types and mapping shared by the JSON API and the server-rendered pages. */

export interface Env {
  DB: D1Database;
}

import TAG_LIST from '../assets/data/question-tags.json';

/** Seniority levels, easiest first. Migration 0005 renamed Beginner/Intermediate/Advanced to these. */
export const LEVELS = ['Junior', 'Mid', 'Senior'] as const;

const OLD_LEVELS: Record<string, string> = { Beginner: 'Junior', Intermediate: 'Mid', Advanced: 'Senior' };

/** Maps a level from a URL or old bookmark (any case, old names too) to Junior/Mid/Senior, or ''. */
export function normalLevel(raw: string | null | undefined): string {
  const v = (raw ?? '').trim();
  if (!v) return '';
  const cap = v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
  if ((LEVELS as readonly string[]).includes(cap)) return cap;
  return OLD_LEVELS[cap] ?? '';
}

/** Topic tags (slug + label) from assets/data/question-tags.json, in display order. */
export const TAGS: { slug: string; label: string }[] = TAG_LIST;
const TAG_LABELS = new Map(TAGS.map((t) => [t.slug, t.label]));
export const tagLabel = (slug: string): string => TAG_LABELS.get(slug) ?? slug;
export const isTag = (slug: string): boolean => TAG_LABELS.has(slug);

export interface QuestionRow {
  id: number;
  slug: string;
  topic_slug: string;
  topic_name: string;
  level: string;
  is_important: number;
  is_scenario: number;
  question: string;
  answer: string;
  answer_steps: string;
  answer_steps_ordered: number;
  code: string | null;
  code_language: string | null;
  key_points: string;
  tags: string;
}

export interface TopicRow {
  slug: string;
  name: string;
  title: string;
  summary: string;
  intro: string;
  essentials: string;
  question_count: number;
  point_count: number;
  has_important: number;
}

export const QUESTION_COLUMNS = `q.id, q.slug, q.topic_slug, t.name AS topic_name, q.level, q.is_important,
  q.is_scenario, q.question, q.answer, q.answer_steps, q.answer_steps_ordered, q.code,
  q.code_language, q.key_points, q.tags`;

export const QUESTION_FROM = 'FROM questions q JOIN topics t ON t.slug = q.topic_slug';

/** Topics with their question count and knowledge-point count (essentials + every key point). */
export const TOPIC_SELECT = `SELECT t.slug, t.name, t.title, t.summary, t.intro, t.essentials,
  COUNT(q.id) AS question_count,
  json_array_length(t.essentials) + COALESCE(SUM(json_array_length(q.key_points)), 0) AS point_count,
  COALESCE(MAX(q.is_important), 0) AS has_important
  FROM topics t LEFT JOIN questions q ON q.topic_slug = t.slug AND q.status = 'published'`;

export interface Question {
  id: number;
  slug: string;
  level: string;
  isImportantTopic: boolean;
  topic: string;
  topicSlug: string;
  question: string;
  answer: string;
  answerSteps: string[];
  answerStepsOrdered: boolean;
  code: string | null;
  codeLanguage: string | null;
  keyPoints: string[];
  isScenario: boolean;
  tags: string[];
}

export interface Topic {
  slug: string;
  topic: string;
  title: string;
  summary: string;
  intro: string;
  essentials: string[];
  questionCount: number;
  pointCount: number;
  hasImportant: boolean;
}

/** Same field names as assets/data/interview-questions.json, plus slug. */
export function toQuestion(r: QuestionRow): Question {
  return {
    id: r.id,
    slug: r.slug,
    level: normalLevel(r.level) || r.level,
    isImportantTopic: r.is_important === 1,
    topic: r.topic_name,
    topicSlug: r.topic_slug,
    question: r.question,
    answer: r.answer,
    answerSteps: JSON.parse(r.answer_steps),
    answerStepsOrdered: r.answer_steps_ordered === 1,
    code: r.code,
    codeLanguage: r.code_language,
    keyPoints: JSON.parse(r.key_points),
    isScenario: r.is_scenario === 1,
    tags: JSON.parse(r.tags || '[]'),
  };
}

export function toTopic(r: TopicRow): Topic {
  return {
    slug: r.slug,
    topic: r.name,
    title: r.title,
    summary: r.summary,
    intro: r.intro,
    essentials: JSON.parse(r.essentials),
    questionCount: r.question_count,
    pointCount: r.point_count,
    hasImportant: r.has_important === 1,
  };
}

export async function allTopics(db: D1Database): Promise<Topic[]> {
  const { results } = await db.prepare(`${TOPIC_SELECT} GROUP BY t.slug ORDER BY t.sort_order`).all<TopicRow>();
  return results.map(toTopic);
}
