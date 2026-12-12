import { and, eq, isNull, ne } from 'drizzle-orm';
import { createError, defineEventHandler, getRouterParam } from 'nuxt/server';
import { updateProjectSchema } from '../../../shared/types/project';
import type { ProjectDto } from '../../../shared/types/project';
import { getDb } from '../../db/index';
import { projects, trackers } from '../../db/schema';
import { isUniqueViolation } from '../../utils/is-unique-violation';
import { resolveProjectBinding } from '../../utils/project-binding';
import { readZodBody } from '../../utils/zod-input';
import { getRecentTrackedSeconds } from '../../utils/project-recent-time';
import type { ApiMessage } from '../../types/api-message';

export default defineEventHandler(async (event): Promise<ProjectDto> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const id = getRouterParam(event, 'id');
  const parsedBody = await readZodBody(event, updateProjectSchema);

  const [existing] = await db
    .select({
      trackerId: projects.trackerId,
      remoteProjectId: projects.remoteProjectId,
      remoteProjectTitle: projects.remoteProjectTitle,
    })
    .from(projects)
    .where(and(eq(projects.id, id!), eq(projects.userId, user.id), isNull(projects.deletedAt)))
    .limit(1);

  if (!existing) {
    throw createError({
      status: 404,
      data: { messageKey: 'error.notFound' } satisfies ApiMessage,
    });
  }

  const decision = resolveProjectBinding(existing, parsedBody);
  if (!decision.ok) {
    throw createError({
      status: 422,
      data: { messageKey: decision.messageKey } satisfies ApiMessage,
    });
  }
  const { binding, newTrackerId } = decision;

  if (newTrackerId) {
    const [tracker] = await db
      .select({ id: trackers.id })
      .from(trackers)
      .where(
        and(
          eq(trackers.id, newTrackerId),
          eq(trackers.userId, user.id),
          isNull(trackers.deletedAt),
        ),
      )
      .limit(1);

    if (!tracker) {
      throw createError({
        status: 404,
        data: { messageKey: 'error.notFound' } satisfies ApiMessage,
      });
    }
  }

  const duplicate = await db
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        eq(projects.userId, user.id),
        binding.trackerId ? eq(projects.trackerId, binding.trackerId) : isNull(projects.trackerId),
        eq(projects.name, parsedBody.name),
        isNull(projects.deletedAt),
        ne(projects.id, id!),
      ),
    )
    .limit(1);

  if (duplicate.length > 0) {
    throw createError({
      status: 422,
      data: { messageKey: 'error.projectNameDuplicate' } satisfies ApiMessage,
    });
  }

  try {
    const [updated] = await db
      .update(projects)
      .set({
        name: parsedBody.name,
        ...binding,
        updatedAt: new Date(),
      })
      .where(and(eq(projects.id, id!), eq(projects.userId, user.id)))
      .returning();

    if (!updated) {
      throw createError({
        status: 500,
        data: { messageKey: 'error.unknown' } satisfies ApiMessage,
      });
    }

    // The lookup includes soft-deleted trackers so the DTO keeps their name and system.
    const [tracker] = updated.trackerId
      ? await db
          .select({ name: trackers.name, systemType: trackers.systemType })
          .from(trackers)
          .where(eq(trackers.id, updated.trackerId))
          .limit(1)
      : [];

    return {
      id: updated.id,
      name: updated.name,
      trackerId: updated.trackerId,
      trackerName: tracker?.name ?? null,
      trackerSystemType: tracker?.systemType ?? null,
      remoteProjectId: updated.remoteProjectId,
      remoteProjectTitle: updated.remoteProjectTitle,
      recentTrackedSeconds: await getRecentTrackedSeconds(db, user.id, updated.id),
      createdAt: updated.createdAt.toISOString(),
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
