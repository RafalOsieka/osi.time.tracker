import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  index,
  uniqueIndex,
  unique,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';
import type { TrackerSystemType } from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerRoundingRule } from '../../../shared/types/tracker';

export const trackers = pgTable(
  'trackers',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    userId: uuid('userId')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    systemType: text('systemType').notNull().$type<TrackerSystemType>(),
    baseUrl: text('baseUrl').notNull(),
    directBrowserAccess: boolean('directBrowserAccess').notNull().default(true),
    roundingRule: text('roundingRule').notNull().$type<TrackerRoundingRule>(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updatedAt', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deletedAt', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('trackers_userId_name_unique')
      .on(table.userId, table.name)
      .where(sql`${table.deletedAt} IS NULL`),
    index('trackers_userId_idx').on(table.userId),
    // Target of the composite foreign keys that keep references inside one user's workspace.
    unique('trackers_userId_id_unique').on(table.userId, table.id),
  ],
);
