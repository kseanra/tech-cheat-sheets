-- Adds the longer write-up shown only on each question's own page (/interview/q/<slug>/):
-- why interviewers ask it, a worked example, common mistakes and a follow-up question.
-- JSON object; '{}' means "no deep dive yet" and the page shows the short answer only.
-- Run before seeding: npm run db:migrate:remote, then npm run db:seed:remote.
ALTER TABLE questions ADD COLUMN deep_dive TEXT NOT NULL DEFAULT '{}';
