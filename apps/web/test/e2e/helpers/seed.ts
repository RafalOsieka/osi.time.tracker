import { randomUUID } from 'node:crypto';
import { createDatabaseClient } from '../../../server/db/client';
import { users } from '../../../server/db/schema/users';
import { createPasswordHasher } from '../../support/password-hasher';
import type { PasswordHasher } from '../../support/password-hasher';

let sharedHasher: PasswordHasher | undefined;

async function getHasher(): Promise<PasswordHasher> {
  sharedHasher ??= await createPasswordHasher();
  return sharedHasher;
}

export type SeededUser = {
  id: string;
  email: string;
  password: string;
  displayName: string;
  timezone: string;
};

type SeedUserInput = {
  email: string;
  password?: string;
  displayName?: string;
  timezone?: string;
};

/**
 * Seeds a list of users into the given database. Display name defaults to
 * `Test User` and timezone to `UTC`.
 */
export async function seedUsers(
  databaseUrl: string,
  usersList: Array<SeedUserInput>,
): Promise<Array<SeededUser>> {
  const hasher = await getHasher();
  const { db, sql } = createDatabaseClient(databaseUrl);
  const seeded: Array<SeededUser> = [];

  try {
    for (const item of usersList) {
      const password = item.password ?? 'secret';
      const passwordHash = await hasher.make(password);
      const email = item.email.toLowerCase();
      const [row] = await db
        .insert(users)
        .values({
          email,
          passwordHash,
          displayName: item.displayName ?? 'Test User',
          timezone: item.timezone ?? 'UTC',
        })
        .returning({
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          timezone: users.timezone,
        });
      if (!row) {
        throw new Error(`failed to seed user ${email}`);
      }
      seeded.push({
        id: row.id,
        email: row.email,
        password,
        displayName: row.displayName,
        timezone: row.timezone,
      });
    }
  } finally {
    await sql.end({ timeout: 5 });
  }

  return seeded;
}

/**
 * Seeds one unique user. Mutating HTTP/UI tests should call this per `it`.
 */
export async function seedUser(
  databaseUrl: string,
  options: Partial<SeedUserInput> = {},
): Promise<SeededUser> {
  const email = options.email ?? `user-${randomUUID()}@example.com`;
  const [user] = await seedUsers(databaseUrl, [{ ...options, email }]);
  if (!user) {
    throw new Error('failed to seed user');
  }
  return user;
}
