import { afterAll, beforeAll, expect, it } from 'vitest';
import postgres from 'postgres';
import type { Sql, TransactionSql } from 'postgres';
import { requireDocker } from '../harness/guards';
import { provisionEmptyDatabase } from '../harness/database';
import { applySqlFile, migrationFilesBefore, readMigrationSql } from '../harness/migrations';

const describeDb = requireDocker();

const MIGRATION = '0028_workspace_reference_keys.sql';

/** One user's Tracker, Project, Task, Time entry and Export record, as ids. */
async function seedWorkspace(sql: Sql, label: string) {
  const [user] = await sql<Array<{ id: string }>>`
    INSERT INTO users (email, "passwordHash", "displayName", timezone)
    VALUES (${`workspace-migration-${label}@example.com`}, 'hash', ${label}, 'UTC')
    RETURNING id`;
  const [tracker] = await sql<Array<{ id: string }>>`
    INSERT INTO trackers ("userId", name, "systemType", "baseUrl", "roundingRule")
    VALUES (${user!.id}, ${label}, 'openproject', 'https://op.example.com', 'none')
    RETURNING id`;
  const [project] = await sql<Array<{ id: string }>>`
    INSERT INTO projects ("userId", "trackerId", name)
    VALUES (${user!.id}, ${tracker!.id}, ${label})
    RETURNING id`;
  const [task] = await sql<Array<{ id: string }>>`
    INSERT INTO tasks ("userId", "projectId", name)
    VALUES (${user!.id}, ${project!.id}, ${label})
    RETURNING id`;
  const [entry] = await sql<Array<{ id: string }>>`
    INSERT INTO time_entries ("userId", "taskId", "startedAt", "stoppedAt")
    VALUES (${user!.id}, ${task!.id}, '2026-03-15T10:00:00Z', '2026-03-15T10:30:00Z')
    RETURNING id`;
  const [exportRecord] = await sql<Array<{ id: string }>>`
    INSERT INTO remote_exports
      ("userId", "taskId", "trackerId", "localDate", "remoteIssueId", "remoteLogId", "exportDurationSeconds")
    VALUES (${user!.id}, ${task!.id}, ${tracker!.id}, '2026-03-15', '42', ${`log-${label}`}, 1800)
    RETURNING id`;
  await sql`
    INSERT INTO remote_export_entries ("exportId", "entryId", "userId")
    VALUES (${exportRecord!.id}, ${entry!.id}, ${user!.id})`;

  return {
    userId: user!.id,
    trackerId: tracker!.id,
    projectId: project!.id,
    taskId: task!.id,
    entryId: entry!.id,
    exportId: exportRecord!.id,
  };
}

type Workspace = Awaited<ReturnType<typeof seedWorkspace>>;

describeDb('workspace reference keys migration', () => {
  let sql: Sql;
  let own: Workspace;
  let other: Workspace;

  beforeAll(async () => {
    sql = postgres(await provisionEmptyDatabase(), { max: 1, onnotice: () => {} });
    for (const file of migrationFilesBefore(28)) {
      await applySqlFile(sql, readMigrationSql(file));
    }
    own = await seedWorkspace(sql, 'own');
    other = await seedWorkspace(sql, 'other');
  });

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  // Each case adds one row that names another user's row, then runs the migration in the
  // same transaction, so the rollback leaves the seeded data clean for the next case.
  it.each([
    {
      reference: 'tasks.projectId',
      insert: (tx: TransactionSql) => tx`
        INSERT INTO tasks ("userId", "projectId", name)
        VALUES (${own.userId}, ${other.projectId}, 'crossing')`,
    },
    {
      reference: 'time_entries.taskId',
      insert: (tx: TransactionSql) => tx`
        INSERT INTO time_entries ("userId", "taskId", "startedAt", "stoppedAt")
        VALUES (${own.userId}, ${other.taskId}, '2026-03-16T10:00:00Z', '2026-03-16T10:30:00Z')`,
    },
    {
      reference: 'remote_exports.taskId',
      insert: (tx: TransactionSql) => tx`
        INSERT INTO remote_exports
          ("userId", "taskId", "trackerId", "localDate", "remoteIssueId", "remoteLogId", "exportDurationSeconds")
        VALUES (${own.userId}, ${other.taskId}, ${own.trackerId}, '2026-03-16', '42', 'log-task', 1800)`,
    },
    {
      reference: 'remote_exports.trackerId',
      insert: (tx: TransactionSql) => tx`
        INSERT INTO remote_exports
          ("userId", "taskId", "trackerId", "localDate", "remoteIssueId", "remoteLogId", "exportDurationSeconds")
        VALUES (${own.userId}, ${own.taskId}, ${other.trackerId}, '2026-03-16', '42', 'log-tracker', 1800)`,
    },
    {
      reference: 'remote_export_entries.entryId',
      insert: (tx: TransactionSql) => tx`
        INSERT INTO remote_export_entries ("exportId", "entryId", "userId")
        VALUES (${own.exportId}, ${other.entryId}, ${own.userId})`,
    },
  ])('stops with an error naming $reference when it names another user', async (testCase) => {
    const run = sql.begin(async (tx) => {
      await testCase.insert(tx);
      await applySqlFile(tx, readMigrationSql(MIGRATION));
    });

    await expect(run).rejects.toThrow(`a row of another user: ${testCase.reference} (1 row).`);
  });

  it('applies when every reference stays with its user', async () => {
    await sql`
      INSERT INTO tasks ("userId", name) VALUES (${own.userId}, 'without project')`;

    await expect(applySqlFile(sql, readMigrationSql(MIGRATION))).resolves.toBeUndefined();
  });
});
