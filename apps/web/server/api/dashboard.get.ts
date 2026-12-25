import { defineEventHandler } from 'nuxt/server';
import { dashboardQuerySchema } from '../../shared/types/dashboard';
import type { DashboardDto } from '../../shared/types/dashboard';
import { getDb } from '../db/index';
import { readDashboard } from '../utils/dashboard';
import { getZodQuery } from '../utils/zod-input';

export default defineEventHandler(async (event): Promise<DashboardDto> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const query = await getZodQuery(event, dashboardQuerySchema);
  return readDashboard(db, user, query, new Date());
});
