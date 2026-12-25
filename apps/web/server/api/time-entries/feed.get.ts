import { defineEventHandler } from 'nuxt/server';
import { timerViewFeedQuerySchema } from '../../../shared/types/time-entry';
import type { TimerViewFeedDto } from '../../../shared/types/time-entry';
import { getDb } from '../../db/index';
import { readTimerViewFeed } from '../../utils/timer-view-feed';
import { getZodQuery } from '../../utils/zod-input';

export default defineEventHandler(async (event): Promise<TimerViewFeedDto> => {
  const { user } = await requireAuth(event);
  const query = await getZodQuery(event, timerViewFeedQuerySchema);
  const db = getDb();
  return readTimerViewFeed(db, user, query);
});
