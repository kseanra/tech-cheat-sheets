-- Adds the 'practice' status: practice-only questions are drawn by the interview runner
-- (GET /api/v1/questions/practice) but never listed on a page, in the sitemap or in the
-- list API. SQLite can't change a CHECK constraint in place, so the table is rebuilt.
--
--   published  listed on /interview/ and /knowledge/, and used in practice
--   practice   used in practice only
--   draft      not shown anywhere

PRAGMA defer_foreign_keys = true;

CREATE TABLE questions_new (
  id                    INTEGER PRIMARY KEY,
  slug                  TEXT NOT NULL UNIQUE,
  topic_slug            TEXT NOT NULL REFERENCES topics(slug),
  level                 TEXT NOT NULL CHECK (level IN ('Beginner','Intermediate','Advanced')),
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
  source                TEXT NOT NULL DEFAULT 'json',     -- 'json' (assets/data) or 'generated'
  created_at            TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO questions_new (id, slug, topic_slug, level, is_important, is_scenario, question, answer,
  answer_steps, answer_steps_ordered, code, code_language, key_points, status, created_at, updated_at)
SELECT id, slug, topic_slug, level, is_important, is_scenario, question, answer,
  answer_steps, answer_steps_ordered, code, code_language, key_points, status, created_at, updated_at
FROM questions;

DROP TABLE questions;
ALTER TABLE questions_new RENAME TO questions;

CREATE INDEX idx_questions_list  ON questions (status, id);
CREATE INDEX idx_questions_topic ON questions (status, topic_slug, level, id);
