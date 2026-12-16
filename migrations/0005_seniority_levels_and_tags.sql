-- Renames the question levels to the seniority they target and adds topic tags.
--
--   Beginner -> Junior, Intermediate -> Mid, Advanced -> Senior
--   tags: JSON array of tag slugs from assets/data/question-tags.json, e.g. '["async","performance"]'
--
-- SQLite can't change a CHECK constraint in place, so the table is rebuilt (as in 0002).
-- Every row is copied, practice-only questions included; nothing is deleted.
-- Run before seeding: npm run db:migrate:remote, then npm run db:seed:remote.

PRAGMA defer_foreign_keys = true;

CREATE TABLE questions_new (
  id                    INTEGER PRIMARY KEY,
  slug                  TEXT NOT NULL UNIQUE,
  topic_slug            TEXT NOT NULL REFERENCES topics(slug),
  level                 TEXT NOT NULL CHECK (level IN ('Junior','Mid','Senior')),
  is_important          INTEGER NOT NULL DEFAULT 0,
  is_scenario           INTEGER NOT NULL DEFAULT 0,
  question              TEXT NOT NULL,
  answer                TEXT NOT NULL,
  answer_steps          TEXT NOT NULL DEFAULT '[]',
  answer_steps_ordered  INTEGER NOT NULL DEFAULT 0,
  code                  TEXT,
  code_language         TEXT,
  key_points            TEXT NOT NULL DEFAULT '[]',
  status                TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','practice','published')),
  source                TEXT NOT NULL DEFAULT 'json',
  created_at            TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
  deep_dive             TEXT NOT NULL DEFAULT '{}',
  tags                  TEXT NOT NULL DEFAULT '[]'
);

INSERT INTO questions_new (id, slug, topic_slug, level, is_important, is_scenario, question, answer,
  answer_steps, answer_steps_ordered, code, code_language, key_points, status, source, created_at, updated_at, deep_dive)
SELECT id, slug, topic_slug,
  CASE level WHEN 'Beginner' THEN 'Junior' WHEN 'Intermediate' THEN 'Mid' ELSE 'Senior' END,
  is_important, is_scenario, question, answer,
  answer_steps, answer_steps_ordered, code, code_language, key_points, status, source, created_at, updated_at, deep_dive
FROM questions;

DROP TABLE questions;
ALTER TABLE questions_new RENAME TO questions;

CREATE INDEX idx_questions_list  ON questions (status, id);
CREATE INDEX idx_questions_topic ON questions (status, topic_slug, level, id);
