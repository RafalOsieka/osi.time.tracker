import { eq } from 'drizzle-orm';
import { createError, defineEventHandler, getRouterParam } from 'nuxt/server';
import { updateTaskSchema } from '../../../shared/types/task';
import type { TaskDto } from '../../../shared/types/task';
import { getDb } from '../../db/index';
import { tasks, projects } from '../../db/schema';
import { getRemoteIssueRefForTask } from '../../utils/remote-issue-refs';
import { assignTask } from '../../utils/task-assignment';
import { readZodBody } from '../../utils/zod-input';
import type { ApiMessage } from '../../types/api-message';

export default defineEventHandler(async (event): Promise<TaskDto> => {
  const db = getDb();
  const { user } = await requireAuth(event);
  const id = getRouterParam(event, 'id');
  const parsedBody = await readZodBody(event, updateTaskSchema);

  const updatedId = await db.transaction((tx) =>
    assignTask(
      tx,
      user.id,
      { entriesOfTask: id! },
      { title: parsedBody.name, projectId: parsedBody.projectId },
    ),
  );

  // The schema requires a name, so the Task always survives the edit.
  const [updated] = updatedId
    ? await db.select().from(tasks).where(eq(tasks.id, updatedId)).limit(1)
    : [];

  if (!updated) {
    throw createError({
      status: 500,
      data: { messageKey: 'error.unknown' } satisfies ApiMessage,
    });
  }

  let projectName: string | null = null;

  if (updated.projectId) {
    const [project] = await db
      .select({ name: projects.name })
      .from(projects)
      .where(eq(projects.id, updated.projectId))
      .limit(1);

    projectName = project?.name ?? null;
  }

  const remoteIssueRef = await getRemoteIssueRefForTask(user.id, updated.id);

  return {
    id: updated.id,
    name: updated.name,
    projectId: updated.projectId,
    projectName,
    createdAt: updated.createdAt.toISOString(),
    remoteIssueRef: remoteIssueRef ?? undefined,
  };
});
