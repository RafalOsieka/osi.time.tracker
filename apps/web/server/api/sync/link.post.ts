import { defineEventHandler } from 'nuxt/server';
import { linkRemoteEntrySchema } from '../../../shared/types/remote-export';
import type { FinalizeRemoteExportResultDto } from '../../../shared/types/remote-export';
import { getDb } from '../../db';
import { matchRemoteLog } from '../../utils/export-records';
import { readZodBody } from '../../utils/zod-input';

/** Matches an Unmatched remote log to a Task's day (`matchRemoteLog`). */
export default defineEventHandler(async (event): Promise<FinalizeRemoteExportResultDto> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const parsed = await readZodBody(event, linkRemoteEntrySchema);
  return matchRemoteLog(db, user, parsed);
});
