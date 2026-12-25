import { drizzle } from 'drizzle-orm/postgres-js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { Logger } from 'drizzle-orm/logger';
import postgres from 'postgres';
import type { Sql, Notice } from 'postgres';
import { consola } from 'consola';
import * as schema from './schema';

/**
 * Resolves the database connection string from the environment, failing fast
 * with a clear error when it is missing or empty.
 */
export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.DATABASE_URL?.trim();

  if (!url) {
    throw new Error(
      'DATABASE_URL is not set. Define it (see .env.example) before accessing the database.',
    );
  }

  return url;
}

export type DatabaseClientPair = {
  db: PostgresJsDatabase<typeof schema>;
  sql: Sql;
};

/**
 * Drizzle query logger routed through `consola.debug`:
 * every executed statement and its bound parameters become visible only when
 * `CONSOLA_LEVEL` is raised to `debug` or above, and only the statement and
 * parameters are logged -- never the connection string.
 */
export function createQueryLogger(): Logger {
  return {
    logQuery(query, params) {
      consola.debug(query, params);
    },
  };
}

/** Logs a raw Postgres `NOTICE` (e.g. an identifier-truncation warning) at `debug`. */
function logNotice(notice: Notice): void {
  consola.debug('[postgres] notice', notice);
}

/**
 * Creates a new Drizzle client backed by a postgres.js connection.
 * Exposed mainly for tests; application code SHOULD use the shared `getDb()`
 * client exported from `./index`.
 */
export function createDatabaseClient(
  connectionString: string = resolveDatabaseUrl(),
  options?: { max?: number },
): DatabaseClientPair {
  const sql = postgres(connectionString, { max: options?.max ?? 10, onnotice: logNotice });
  const db = drizzle(sql, { schema, logger: createQueryLogger() });

  return { db, sql };
}
