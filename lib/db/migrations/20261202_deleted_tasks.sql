-- Safety net for task deletes: a 30 day, restorable snapshot. Additive only.
CREATE TABLE IF NOT EXISTS deleted_tasks (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id varchar NOT NULL,
  title varchar(500) NOT NULL,
  deleted_by_user_id varchar,
  deleted_by_name text,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  subtask_count integer NOT NULL DEFAULT 0,
  snapshot jsonb NOT NULL,
  restored_at timestamptz,
  restored_by_user_id varchar
);
CREATE INDEX IF NOT EXISTS deleted_tasks_deleted_at_idx ON deleted_tasks (deleted_at);
