import { defineEventHandler } from 'nuxt/server';
import { finalizeRemoteExportSchema } from '../../../shared/types/remote-export';
import type { FinalizeRemoteExportResultDto } from '../../../shared/types/remote-export';
import { getDb } from '../../db/index';
import { finalizeExport } from '../../utils/export-records';
import { readZodBody } from '../../utils/zod-input';

/** Records the Remote log the browser created for a Task's day (`finalizeExport`). */
export default defineEventHandler(async (event): Promise<FinalizeRemoteExportResultDto> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const parsed = await readZodBody(event, finalizeRemoteExportSchema);
  return finalizeExport(db, user, parsed);
});
