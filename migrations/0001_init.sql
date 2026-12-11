-- D1 schema for the interview question bank and knowledge topics.
-- Apply with: npx wrangler d1 migrations apply devfix-content [--local|--remote]

CREATE TABLE topics (
  slug        TEXT PRIMARY KEY,                -- 'csharp-dotnet'
  name        TEXT NOT NULL,                   -- 'C# / .NET'
  title       TEXT NOT NULL,
  summary     TEXT NOT NULL,
  intro       TEXT NOT NULL,
  essentials  TEXT NOT NULL DEFAULT '[]',      -- JSON array of strings
  sort_order  INTEGER NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE questions (
  id                    INTEGER PRIMARY KEY,   -- same ids as the JSON, so /interview/#q12 links survive
  slug                  TEXT NOT NULL UNIQUE,
  topic_slug            TEXT NOT NULL REFERENCES topics(slug),
  level                 TEXT NOT NULL CHECK (level IN ('Beginner','Intermediate','Advanced')),
  is_important          INTEGER NOT NULL DEFAULT 0,
  is_scenario           INTEGER NOT NULL DEFAULT 0,
  question              TEXT NOT NULL,
  answer                TEXT NOT NULL,
  answer_steps          TEXT NOT NULL DEFAULT '[]',  -- JSON array of strings
  answer_steps_ordered  INTEGER NOT NULL DEFAULT 0,
  code                  TEXT,
  code_language         TEXT,
  key_points            TEXT NOT NULL DEFAULT '[]',  -- JSON array of strings
  status                TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published')),
  created_at            TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_questions_list  ON questions (status, id);
CREATE INDEX idx_questions_topic ON questions (status, topic_slug, level, id);
