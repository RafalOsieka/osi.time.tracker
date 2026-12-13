-- Composite foreign keys that include "userId": a Task's Project, a Time entry's Task, an Export
-- record's Task and Tracker, and an Export record entry's Time entry must belong to the same
-- user as the row that names them. Existing data is checked first, so a database that does not
-- satisfy this stops here with a message naming each table and column, before anything changes.
DO $$
DECLARE
  ref record;
  n bigint;
  offending text[] := ARRAY[]::text[];
BEGIN
  FOR ref IN
    SELECT * FROM (VALUES
      ('tasks', 'projectId', 'projects'),
      ('time_entries', 'taskId', 'tasks'),
      ('remote_exports', 'taskId', 'tasks'),
      ('remote_exports', 'trackerId', 'trackers'),
      ('remote_export_entries', 'entryId', 'time_entries')
    ) AS refs (child, col, parent)
  LOOP
    EXECUTE format(
      'SELECT count(*) FROM %I c JOIN %I p ON p."id" = c.%I WHERE p."userId" <> c."userId"',
      ref.child, ref.parent, ref.col
    ) INTO n;
    IF n > 0 THEN
      offending := offending || format(
        '%s.%s (%s %s)', ref.child, ref.col, n, CASE WHEN n = 1 THEN 'row' ELSE 'rows' END
      );
    END IF;
  END LOOP;

  IF cardinality(offending) > 0 THEN
    RAISE EXCEPTION 'Cannot add the workspace reference keys: rows reference a row of another user: %. Correct or remove those rows, then run the migrations again.',
      array_to_string(offending, ', ');
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "trackers" ADD CONSTRAINT "trackers_userId_id_unique" UNIQUE("userId","id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_userId_id_unique" UNIQUE("userId","id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_userId_id_unique" UNIQUE("userId","id");--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_userId_id_unique" UNIQUE("userId","id");--> statement-breakpoint
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_projectId_projects_id_fk";--> statement-breakpoint
ALTER TABLE "time_entries" DROP CONSTRAINT "time_entries_taskId_tasks_id_fk";--> statement-breakpoint
ALTER TABLE "remote_export_entries" DROP CONSTRAINT "remote_export_entries_entryId_time_entries_id_fk";--> statement-breakpoint
ALTER TABLE "remote_exports" DROP CONSTRAINT "remote_exports_taskId_tasks_id_fk";--> statement-breakpoint
ALTER TABLE "remote_exports" DROP CONSTRAINT "remote_exports_trackerId_trackers_id_fk";--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_userId_projectId_projects_fk" FOREIGN KEY ("userId","projectId") REFERENCES "public"."projects"("userId","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_userId_taskId_tasks_fk" FOREIGN KEY ("userId","taskId") REFERENCES "public"."tasks"("userId","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_export_entries" ADD CONSTRAINT "remote_export_entries_userId_entryId_time_entries_fk" FOREIGN KEY ("userId","entryId") REFERENCES "public"."time_entries"("userId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- SET NULL ("taskId") is hand-written: drizzle can only null the whole key, which would clear
-- the NOT NULL "userId" when task garbage collection deletes the Task.
ALTER TABLE "remote_exports" ADD CONSTRAINT "remote_exports_userId_taskId_tasks_fk" FOREIGN KEY ("userId","taskId") REFERENCES "public"."tasks"("userId","id") ON DELETE SET NULL ("taskId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remote_exports" ADD CONSTRAINT "remote_exports_userId_trackerId_trackers_fk" FOREIGN KEY ("userId","trackerId") REFERENCES "public"."trackers"("userId","id") ON DELETE no action ON UPDATE no action;
