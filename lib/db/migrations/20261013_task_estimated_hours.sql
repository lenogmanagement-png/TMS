-- Existing tasks remain unset until their total hours are entered.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS estimated_hours numeric(8, 2);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'tasks'::regclass AND conname = 'tasks_estimated_hours_check'
  ) THEN
    ALTER TABLE tasks ADD CONSTRAINT tasks_estimated_hours_check
      CHECK (estimated_hours IS NULL OR estimated_hours > 0);
  END IF;
END $$;
