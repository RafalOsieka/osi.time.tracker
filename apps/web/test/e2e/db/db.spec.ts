import { describe, expect, it, beforeEach } from 'vitest';
import postgres from 'postgres';
import { eq } from 'drizzle-orm';
import { createDatabaseClient } from '../../../server/db/client';
import { readBootstrapUser, runMigrations } from '@osi/time-tracker-migrator';
import { users } from '../../../server/db/schema/users';
import { requireDocker } from '../harness/guards';
import { provisionEmptyDatabase } from '../harness/database';
import { removeMigrations, writeMigrations } from '../harness/postgres';

const describeDb = requireDocker();

describeDb('database integration', () => {
  let dbUrl: string;

  beforeEach(async () => {
    dbUrl = await provisionEmptyDatabase();
  });

  it('is idempotent when run twice (second run applies nothing)', async () => {
    const dir = writeMigrations(['CREATE TABLE idem_target (id integer PRIMARY KEY);']);
    const probe = postgres(dbUrl, { max: 1 });
    try {
      await runMigrations(dbUrl, { migrationsFolder: dir });
      const first = await probe`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`;

      // Second run must succeed without error and without re-applying.
      await expect(runMigrations(dbUrl, { migrationsFolder: dir })).resolves.toBeUndefined();
      const second = await probe`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`;

      expect(second[0]!.n).toBe(first[0]!.n);
    } finally {
      await probe.end({ timeout: 5 });
      removeMigrations(dir);
    }
  });

  it('fails (rejects) on a deliberately broken migration', async () => {
    const dir = writeMigrations(['THIS IS NOT VALID SQL;']);
    try {
      await expect(runMigrations(dbUrl, { migrationsFolder: dir })).rejects.toBeTruthy();
    } finally {
      removeMigrations(dir);
    }
  });

  describe('bootstrap user seeding', () => {
    it('fresh DB + vars set creates user', async () => {
      const bootstrapUser = readBootstrapUser({
        BOOTSTRAP_USER_EMAIL: ' Bootstrap@Example.com ',
        BOOTSTRAP_USER_PASSWORD: 'bootstrappassword',
        BOOTSTRAP_USER_DISPLAY_NAME: 'Jan Kowalski',
        BOOTSTRAP_USER_TIMEZONE: 'Europe/Warsaw',
      });

      // Run migrations which includes seeding
      await runMigrations(dbUrl, { bootstrapUser });

      // Verify user was created
      const probeClient = createDatabaseClient(dbUrl);
      try {
        const found = await probeClient.db
          .select()
          .from(users)
          .where(eq(users.email, 'bootstrap@example.com'))
          .limit(1);

        expect(found.length).toBe(1);
        expect(found[0]!.email).toBe('bootstrap@example.com');
        expect(found[0]!.passwordHash).toBeDefined();
        expect(found[0]!.passwordHash.startsWith('$scrypt$')).toBe(true);
        expect(found[0]!.displayName).toBe('Jan Kowalski');
        expect(found[0]!.timezone).toBe('Europe/Warsaw');
      } finally {
        await probeClient.sql.end({ timeout: 5 });
      }
    });

    it('unset vars skip silently', async () => {
      // Run migrations on fresh DB with neither variable set
      await runMigrations(dbUrl, { bootstrapUser: readBootstrapUser({}) });

      // Verify no user was created
      const probeClient = createDatabaseClient(dbUrl);
      try {
        const found = await probeClient.db.select().from(users);
        expect(found.length).toBe(0);
      } finally {
        await probeClient.sql.end({ timeout: 5 });
      }
    });
  });
});
