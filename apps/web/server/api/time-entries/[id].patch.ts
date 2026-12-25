import { and, eq } from 'drizzle-orm';
import { createError, defineEventHandler, getRouterParam } from 'nuxt/server';
import {
  updateTimeEntrySchema,
  TIME_ENTRY_CLOCK_SKEW_TOLERANCE_MS,
} from '../../../shared/types/time-entry';
import type { TimeEntryDto } from '../../../shared/types/time-entry';
import { getDb } from '../../db/index';
import { timeEntries } from '../../db/schema';
import { assignTask } from '../../utils/task-assignment';
import { toTimeEntryDto } from '../../utils/time-entries';
import { readZodBody } from '../../utils/zod-input';
import type { ApiMessage } from '../../types/api-message';

export default defineEventHandler(async (event): Promise<TimeEntryDto> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const id = getRouterParam(event, 'id');
  const parsedBody = await readZodBody(event, updateTimeEntrySchema);

  const [existing] = await db
    .select()
    .from(timeEntries)
    .where(and(eq(timeEntries.id, id!), eq(timeEntries.userId, user.id)))
    .limit(1);

  if (!existing) {
    throw createError({
      status: 404,
      data: { messageKey: 'error.notFound' } satisfies ApiMessage,
    });
  }

  let stoppedAt: Date | null | undefined;
  if (parsedBody.stoppedAt !== undefined) {
    stoppedAt = parsedBody.stoppedAt === null ? null : new Date(parsedBody.stoppedAt);
  }

  let startedAt: Date | undefined;
  if (parsedBody.startedAt !== undefined && parsedBody.startedAt !== null) {
    startedAt = new Date(parsedBody.startedAt);
  }

  const effectiveStartedAt = startedAt ?? existing.startedAt;
  const effectiveStoppedAt = stoppedAt !== undefined ? stoppedAt : existing.stoppedAt;

  if (effectiveStoppedAt !== null && effectiveStartedAt > effectiveStoppedAt) {
    throw createError({
      status: 422,
      data: { messageKey: 'error.timeEntryStoppedBeforeStarted' } satisfies ApiMessage,
    });
  }

  if (
    effectiveStoppedAt === null &&
    effectiveStartedAt.getTime() > Date.now() + TIME_ENTRY_CLOCK_SKEW_TOLERANCE_MS
  ) {
    throw createError({
      status: 422,
      data: { messageKey: 'error.timeEntryStartedAtInFuture' } satisfies ApiMessage,
    });
  }

  const reassigns =
    (parsedBody.taskId !== null && parsedBody.taskId !== undefined) ||
    parsedBody.title !== undefined ||
    parsedBody.projectId !== undefined;

  const updated = await db.transaction(async (tx) => {
    if (reassigns) {
      await assignTask(tx, user.id, { entryIds: [existing.id] }, parsedBody);
    }

    type TimeEntryPatch = {
      updatedAt: Date;
      stoppedAt?: Date | null;
      startedAt?: Date;
    };
    const patch: TimeEntryPatch = { updatedAt: new Date() };
    if (stoppedAt !== undefined) {
      patch.stoppedAt = stoppedAt;
    }
    if (startedAt !== undefined) {
      patch.startedAt = startedAt;
    }

    const [row] = await tx
      .update(timeEntries)
      .set(patch)
      .where(and(eq(timeEntries.id, id!), eq(timeEntries.userId, user.id)))
      .returning();

    return row!;
  });

  return toTimeEntryDto(updated);
});
