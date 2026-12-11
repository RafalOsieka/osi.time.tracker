-- 0015 renamed remote_system_configs to trackers but kept its constraint names: the primary
-- key, the userId foreign key and the NOT NULL constraints PostgreSQL 18 names. Give each the
-- trackers_ prefix the Drizzle schema expects, so SQL that drizzle-kit generates against them
-- applies. Only constraints that still carry the old prefix are renamed, so a database
-- without them is left as it is.
DO $$
DECLARE
  old_name text;
BEGIN
  FOR old_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'trackers'::regclass AND conname LIKE 'remote\_system\_configs\_%'
  LOOP
    EXECUTE format(
      'ALTER TABLE "trackers" RENAME CONSTRAINT %I TO %I',
      old_name,
      'trackers_' || substr(old_name, length('remote_system_configs_') + 1)
    );
  END LOOP;
END $$;
