import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MIGRATIONS_FOLDER } from '@osi/time-tracker-migrator';

const PREFIX = /^(\d{4})_/;

function numericPrefix(fileName: string): number | null {
  const match = PREFIX.exec(fileName);
  if (!match) {
    return null;
  }
  return Number(match[1]);
}

/**
 * SQL files in the migrator's migrations folder whose numeric prefix is strictly less than `n`.
 */
export function migrationFilesBefore(n: number, migrationsDir?: string): Array<string> {
  const dir = migrationsDir ?? MIGRATIONS_FOLDER;
  return readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .filter((file) => {
      const prefix = numericPrefix(file);
      return prefix !== null && prefix < n;
    })
    .sort();
}

export function readMigrationSql(fileName: string, migrationsDir?: string): string {
  const dir = migrationsDir ?? MIGRATIONS_FOLDER;
  return readFileSync(join(dir, fileName), 'utf8');
}

interface SqlExecutor {
  unsafe: (statement: string) => Promise<object>;
}

export async function applySqlFile(sql: SqlExecutor, contents: string): Promise<void> {
  for (const statement of contents.split('--> statement-breakpoint')) {
    const trimmed = statement.trim();
    if (trimmed) {
      await sql.unsafe(trimmed);
    }
  }
}
