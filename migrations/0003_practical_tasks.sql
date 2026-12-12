-- Practical tests: one-hour coding tasks on branches of github.com/kseanra/user-manager.
-- Rows come from scripts/practical-to-sql.mjs (npm run practical:import:remote), which reads
-- assets/data/practical-tasks.json and each branch's TASK.md and ANSWER.md.
--
--   published  listed on /interview/practical/ and in the sitemap
--   draft      not shown anywhere

CREATE TABLE practical_tasks (
  slug              TEXT PRIMARY KEY,                -- 'react-01-user-detail-page'
  code              TEXT NOT NULL UNIQUE,            -- 'R-01'
  title             TEXT NOT NULL,
  category          TEXT NOT NULL CHECK (category IN ('react','api')),
  level             TEXT NOT NULL CHECK (level IN ('Intermediate','Senior')),
  minutes           INTEGER NOT NULL DEFAULT 60,
  summary           TEXT NOT NULL,
  branch            TEXT NOT NULL,                   -- 'practical/react-01-user-detail-page'
  answer_branch     TEXT,                            -- 'answer/react-01-user-detail-page'
  requirement_html  TEXT NOT NULL,                   -- TASK.md, rendered at import time
  answer_html       TEXT,                            -- ANSWER.md, rendered at import time
  status            TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published')),
  sort_order        INTEGER NOT NULL DEFAULT 0,
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_practical_list ON practical_tasks (status, sort_order);
