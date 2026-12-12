import { defineEventHandler } from 'nuxt/server';
import { remoteSyncDayQuerySchema } from '../../../shared/types/remote-sync-day';
import type { RemoteSyncDayDto } from '../../../shared/types/remote-sync-day';
import { getDb } from '../../db/index';
import { readRemoteSyncDay } from '../../utils/remote-sync-day';
import { getZodQuery } from '../../utils/zod-input';

/** The authenticated user's Remote Sync day; never includes credential material. */
export default defineEventHandler(async (event): Promise<RemoteSyncDayDto> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const query = await getZodQuery(event, remoteSyncDayQuerySchema);
  return readRemoteSyncDay(db, user, query, new Date());
});
