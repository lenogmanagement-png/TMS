-- TMS interactive tutorial: which lessons each person has finished.
-- Additive only. The usual `pnpm --filter @workspace/db run push` (run by
-- scripts/post-merge.sh) creates the same table; this file is for applying
-- it by hand to an existing deployment.
CREATE TABLE IF NOT EXISTS tutorial_progress (
  id serial PRIMARY KEY,
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id text NOT NULL,
  completed_at timestamp with time zone NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tutorial_progress_user_lesson_idx
  ON tutorial_progress (user_id, lesson_id);
