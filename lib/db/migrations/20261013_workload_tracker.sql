-- Additive migration: retain all existing staff, departments, and master list data.
CREATE TABLE IF NOT EXISTS routine_work (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id varchar NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  staff_user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title varchar(500) NOT NULL,
  hours_per_day numeric(5, 2) NOT NULL,
  weekdays integer[] NOT NULL DEFAULT ARRAY[1, 2, 3, 4, 5],
  created_by_user_id varchar NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT routine_work_hours_check CHECK (hours_per_day > 0 AND hours_per_day <= 24),
  CONSTRAINT routine_work_weekdays_check CHECK (
    cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[0, 1, 2, 3, 4, 5, 6]
  )
);
CREATE INDEX IF NOT EXISTS routine_work_department_idx ON routine_work(department_id);
