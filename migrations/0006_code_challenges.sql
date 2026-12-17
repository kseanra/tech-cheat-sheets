-- Code challenges (/challenges/): "what does it print?" and "find the bug" snippets.
-- Rows come from assets/data/code-challenges.json via scripts/json-to-sql.mjs (npm run db:seed:remote).
-- The static pages in challenges/ (scripts/build_challenges.py) are the fallback when D1 fails.
--
--   published  listed on /challenges/, linked from question pages, in the sitemap
--   draft      not shown anywhere

CREATE TABLE code_challenges (
  slug         TEXT PRIMARY KEY,                  -- 'csharp-closure-in-for-loop'
  kind         TEXT NOT NULL CHECK (kind IN ('output','bug')),
  topic_slug   TEXT NOT NULL,                     -- knowledge topic slug, or 'javascript'
  level        TEXT NOT NULL CHECK (level IN ('Junior','Mid','Senior')),
  tags         TEXT NOT NULL DEFAULT '[]',        -- JSON array of tag slugs (assets/data/question-tags.json)
  title        TEXT NOT NULL,
  summary      TEXT NOT NULL,
  prompt       TEXT NOT NULL,
  lang         TEXT NOT NULL,                     -- csharp | sql | javascript | typescript | jsx
  code         TEXT NOT NULL,
  answer       TEXT NOT NULL,                     -- HTML
  explanation  TEXT NOT NULL,                     -- HTML
  fix          TEXT,                              -- code, optional
  takeaway     TEXT NOT NULL,
  related      TEXT NOT NULL DEFAULT '[]',        -- JSON array of [label, href]
  sort_order   INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published')),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_challenges_list ON code_challenges (status, sort_order);

-- Which challenges cover which interview question (from the /interview/q/<id>/ links in related).
CREATE TABLE challenge_questions (
  challenge_slug TEXT NOT NULL REFERENCES code_challenges(slug) ON DELETE CASCADE,
  question_id    INTEGER NOT NULL,
  PRIMARY KEY (challenge_slug, question_id)
);

CREATE INDEX idx_challenge_questions_q ON challenge_questions (question_id);
