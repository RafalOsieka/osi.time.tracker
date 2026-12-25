import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import type { DrizzleSnapshotJSON } from 'drizzle-kit/api';
import { describe, expect, it } from 'vitest';
import * as schema from '~~/server/db/schema';

const metaFolder = fileURLToPath(new URL('../../../migrator/migrations/meta', import.meta.url));

/** The baseline `drizzle-kit generate` diffs against: the last snapshot by file name. */
function readLatestSnapshot(): DrizzleSnapshotJSON {
  const latest = readdirSync(metaFolder)
    .filter((name) => name.endsWith('_snapshot.json'))
    .toSorted()
    .at(-1);
  if (!latest) {
    throw new Error(`No migration snapshot in ${metaFolder}`);
  }
  return JSON.parse(readFileSync(join(metaFolder, latest), 'utf8'));
}

describe('migration snapshots', () => {
  // Fails when the schema changed without `pnpm db:generate`, or a migration was written
  // by hand without its snapshot. An ambiguous drift (a table or column that may have been
  // renamed) surfaces as drizzle-kit's "Interactive prompts require a TTY terminal" error.
  it('the latest snapshot matches the Drizzle schema, so db:generate has nothing to generate', async () => {
    const statements = await generateMigration(readLatestSnapshot(), generateDrizzleJson(schema));

    expect(statements).toEqual([]);
  });
});
