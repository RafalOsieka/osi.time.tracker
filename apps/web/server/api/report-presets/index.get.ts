import { defineEventHandler } from 'nuxt/server';
import type { ReportPresetDto } from '../../../shared/types/report-preset';
import { getDb } from '../../db/index';
import { listReportPresets } from '../../utils/report-presets';

export default defineEventHandler(async (event): Promise<Array<ReportPresetDto>> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  return listReportPresets(db, user.id);
});
