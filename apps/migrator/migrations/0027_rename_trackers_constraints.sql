-- 0015 renamed remote_system_configs to trackers but kept its constraint names. Give the
-- primary key and the userId foreign key the names the Drizzle schema expects, so SQL that
-- drizzle-kit generates against them applies. Each rename runs only when the old name is
-- present, so a database that does not carry it is left as it is.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'trackers'::regclass AND conname = 'remote_system_configs_pkey'
  ) THEN
    ALTER TABLE "trackers" RENAME CONSTRAINT "remote_system_configs_pkey" TO "trackers_pkey";
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'trackers'::regclass AND conname = 'remote_system_configs_userId_users_id_fk'
  ) THEN
    ALTER TABLE "trackers"
      RENAME CONSTRAINT "remote_system_configs_userId_users_id_fk" TO "trackers_userId_users_id_fk";
  END IF;
END $$;
