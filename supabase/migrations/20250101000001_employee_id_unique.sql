-- B-09: Add UNIQUE constraint to profiles.employee_id if it does not already exist
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_employee_id_unique'
      AND conrelid = 'profiles'::regclass
  ) THEN
    ALTER TABLE profiles
      ADD CONSTRAINT profiles_employee_id_unique UNIQUE (employee_id);
  END IF;
END
$$;
