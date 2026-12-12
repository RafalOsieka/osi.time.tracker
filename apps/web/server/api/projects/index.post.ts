import { and, eq, isNull } from 'drizzle-orm';
import { createError, defineEventHandler } from 'nuxt/server';
import { createProjectSchema } from '../../../shared/types/project';
import type { ProjectDto } from '../../../shared/types/project';
import { getDb } from '../../db/index';
import { projects, trackers } from '../../db/schema';
import { isUniqueViolation } from '../../utils/is-unique-violation';
import { resolveProjectBinding } from '../../utils/project-binding';
import { readZodBody } from '../../utils/zod-input';
import type { ApiMessage } from '../../types/api-message';

export default defineEventHandler(async (event): Promise<ProjectDto> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const parsedBody = await readZodBody(event, createProjectSchema);

  const decision = resolveProjectBinding(null, parsedBody);
  if (!decision.ok) {
    throw createError({
      status: 422,
      data: { messageKey: decision.messageKey } satisfies ApiMessage,
    });
  }
  const { binding, newTrackerId } = decision;
  let tracker: Pick<typeof trackers.$inferSelect, 'name' | 'systemType'> | null = null;

  if (newTrackerId) {
    const [owned] = await db
      .select({ name: trackers.name, systemType: trackers.systemType })
      .from(trackers)
      .where(
        and(
          eq(trackers.id, newTrackerId),
          eq(trackers.userId, user.id),
          isNull(trackers.deletedAt),
        ),
      )
      .limit(1);

    if (!owned) {
      throw createError({
        status: 404,
        data: { messageKey: 'error.notFound' } satisfies ApiMessage,
      });
    }
    tracker = owned;
  }

  const existing = await db
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        eq(projects.userId, user.id),
        binding.trackerId ? eq(projects.trackerId, binding.trackerId) : isNull(projects.trackerId),
        eq(projects.name, parsedBody.name),
        isNull(projects.deletedAt),
      ),
    )
    .limit(1);

  if (existing.length > 0) {
    throw createError({
      status: 422,
      data: { messageKey: 'error.projectNameDuplicate' } satisfies ApiMessage,
    });
  }

  try {
    const [created] = await db
      .insert(projects)
      .values({
        userId: user.id,
        name: parsedBody.name,
        ...binding,
      })
      .returning();

    if (!created) {
      throw createError({
        status: 500,
        data: { messageKey: 'error.unknown' } satisfies ApiMessage,
      });
    }

    return {
      id: created.id,
      name: created.name,
      trackerId: created.trackerId,
      trackerName: tracker?.name ?? null,
      trackerSystemType: tracker?.systemType ?? null,
      remoteProjectId: created.remoteProjectId,
      remoteProjectTitle: created.remoteProjectTitle,
      recentTrackedSeconds: 0,
      createdAt: created.createdAt.toISOString(),
    };
  } catch (err) {
    if (err instanceof Error && isUniqueViolation(err)) {
      throw createError({
        status: 422,
        data: { messageKey: 'error.projectNameDuplicate' } satisfies ApiMessage,
      });
    }
    throw err;
  }
});
