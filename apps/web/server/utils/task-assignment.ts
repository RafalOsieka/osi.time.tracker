import { and, desc, eq, inArray, isNull, ne, notExists, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { DbExecutor, DbTransaction } from '../db/index';
import { projects, tasks, timeEntries, trackers } from '../db/schema';
import { reject } from './reject';

/**
 * What a Task assignment moves: the entry a caller is about to insert (start, Import), existing
 * Time entries (entry patch, reassign and Link, bulk assign), or every entry of one Task (Task
 * patch, which renames or moves the Task in place unless it merges into another).
 */
export type AssignedEntries =
  | 'new-entry'
  | { entryIds: ReadonlyArray<string> }
  | { entriesOfTask: string };

/**
 * The Task the entries go to. A left-out (`undefined`) field keeps the current Task's value,
 * `null` clears it. A `taskId` binds to that Task directly and ignores the other fields.
 */
export interface TaskTarget {
  taskId?: string | null;
  /** Blank leaves the entries untitled. */
  title?: string | null;
  projectId?: string | null;
  /** A value links in the target Project's Tracker; `null` targets the unlinked Task. */
  remoteIssueId?: string | null;
  cachedTitle?: string | null;
  cachedRemoteProjectTitle?: string | null;
}

type TaskRow = typeof tasks.$inferSelect;

/** The Remote issue a Task is linked to, in its Tracker, with the cached titles shown for it. */
interface TaskRemoteIssue {
  remoteIssueId: string;
  trackerId: string | null;
  cachedTitle: string | null;
  cachedRemoteProjectTitle: string | null;
}

/** `most-recent`: a bare title on entries without a Task picks the most recently used match. */
interface TaskKey {
  name: string;
  projectId: string | null;
  remoteIssue: TaskRemoteIssue | null | 'most-recent';
}

interface TargetProject {
  id: string;
  trackerId: string | null;
  deletedAt: Date | null;
}

/**
 * Assigns Time entries to the Task `target` names, on the caller's transaction: resolves the Task
 * (exact Remote issue match, else the most recently used for a bare title), checks a named Project
 * is the user's and not deleted (404), keeps the Remote issue while the Task stays in its Tracker
 * and unlinks it otherwise, moves the entries and removes Tasks left empty (ADR-0004). Returns the
 * Task id, or `null` when the entries end up untitled.
 */
export async function assignTask(
  tx: DbTransaction,
  userId: string,
  moving: AssignedEntries,
  target: TaskTarget,
): Promise<string | null> {
  const { current, sourceTaskIds } = await loadMoving(tx, userId, moving);

  let targetTaskId: string | null;
  if (target.taskId) {
    targetTaskId = (await findOwnedTask(tx, userId, target.taskId)).id;
  } else {
    const key = await resolveKey(tx, userId, current, target);
    if (!key) {
      targetTaskId = null;
    } else if (moving !== 'new-entry' && 'entriesOfTask' in moving && current) {
      targetTaskId =
        (await findTask(tx, userId, key, current.id)) ?? (await updateInPlace(tx, current, key));
    } else {
      targetTaskId = (await findTask(tx, userId, key)) ?? (await createTask(tx, userId, key));
    }
  }

  if (moving === 'new-entry') {
    return targetTaskId;
  }

  const moved =
    'entryIds' in moving
      ? inArray(timeEntries.id, [...moving.entryIds])
      : eq(timeEntries.taskId, moving.entriesOfTask);
  if (!('entriesOfTask' in moving) || targetTaskId !== moving.entriesOfTask) {
    await tx
      .update(timeEntries)
      .set({ taskId: targetTaskId, updatedAt: new Date() })
      .where(and(eq(timeEntries.userId, userId), moved));
  }
  await removeEmptyTasks(
    tx,
    userId,
    sourceTaskIds.filter((id) => id !== targetTaskId),
  );
  return targetTaskId;
}

/**
 * Hard-deletes those of the user's Tasks that no Time entry references any more. Call it inside
 * the transaction that moved or deleted the entries.
 */
export async function removeEmptyTasks(
  tx: DbTransaction,
  userId: string,
  taskIds: ReadonlyArray<string>,
): Promise<void> {
  if (taskIds.length === 0) {
    return;
  }
  await tx
    .delete(tasks)
    .where(
      and(
        eq(tasks.userId, userId),
        inArray(tasks.id, [...taskIds]),
        notExists(
          tx
            .select({ id: timeEntries.id })
            .from(timeEntries)
            .where(eq(timeEntries.taskId, tasks.id)),
        ),
      ),
    );
}

/**
 * Correlated lateral subquery yielding a Task's most recent entry `startedAt` (no row when it has
 * none). Select it after `tasks` is in the query and join with
 * `.leftJoinLateral(taskLastUsedAt(executor), sql\`true\`)`, so each Task resolves through one
 * backwards scan of `time_entries (taskId, startedAt)`. Shared by the bare-title tie-break and the
 * Task suggestion ranking so both agree on "most recently used".
 */
export function taskLastUsedAt(executor: DbExecutor) {
  return executor
    .select({ lastUsedAt: timeEntries.startedAt })
    .from(timeEntries)
    .where(eq(timeEntries.taskId, tasks.id))
    .orderBy(desc(timeEntries.startedAt))
    .limit(1)
    .as('taskLastUsedAt');
}

/** The Tasks the moving entries leave, and the one whose name, Project and Remote issue carry over. */
async function loadMoving(
  tx: DbTransaction,
  userId: string,
  moving: AssignedEntries,
): Promise<{ current: TaskRow | null; sourceTaskIds: Array<string> }> {
  if (moving === 'new-entry') {
    return { current: null, sourceTaskIds: [] };
  }
  if ('entriesOfTask' in moving) {
    const current = await findOwnedTask(tx, userId, moving.entriesOfTask);
    return { current, sourceTaskIds: [current.id] };
  }

  const ids = [...new Set(moving.entryIds)];
  const rows = await tx
    .select({ taskId: timeEntries.taskId })
    .from(timeEntries)
    .where(and(eq(timeEntries.userId, userId), inArray(timeEntries.id, ids)));
  if (rows.length !== ids.length) {
    reject(404, 'error.notFound');
  }

  const sourceTaskIds = [...new Set(rows.flatMap((row) => (row.taskId ? [row.taskId] : [])))];
  const [firstTaskId] = sourceTaskIds;
  const current = firstTaskId ? await findOwnedTask(tx, userId, firstTaskId) : null;
  return { current, sourceTaskIds };
}

async function findOwnedTask(tx: DbTransaction, userId: string, taskId: string): Promise<TaskRow> {
  const [task] = await tx
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .limit(1);
  return task ?? reject(404, 'error.notFound');
}

async function resolveKey(
  tx: DbTransaction,
  userId: string,
  current: TaskRow | null,
  target: TaskTarget,
): Promise<TaskKey | null> {
  // The Project is checked first, so a named one answers 404 also when the entries stay untitled.
  const project = await resolveProject(tx, userId, current, target.projectId);
  const name = (target.title === undefined ? current?.name : target.title)?.trim();
  if (!name) {
    return null;
  }

  const remoteIssue = await resolveRemoteIssue(tx, userId, current, project, target);
  return { name, projectId: project?.id ?? null, remoteIssue };
}

/** A named Project must be the user's and not deleted; one carried over may be deleted. */
async function resolveProject(
  tx: DbTransaction,
  userId: string,
  current: TaskRow | null,
  projectId: string | null | undefined,
): Promise<TargetProject | null> {
  const named = projectId !== undefined;
  const id = named ? projectId : (current?.projectId ?? null);
  if (id === null) {
    return null;
  }

  const [project] = await tx
    .select({ id: projects.id, trackerId: projects.trackerId, deletedAt: projects.deletedAt })
    .from(projects)
    .where(
      and(
        eq(projects.id, id),
        eq(projects.userId, userId),
        named ? isNull(projects.deletedAt) : undefined,
      ),
    )
    .limit(1);
  return project ?? reject(404, 'error.notFound');
}

/**
 * A linked Task's Remote issue is in its Project's Tracker: a new one takes the target Project's
 * active Tracker, and a carried one stays only while the Task stays in its Project or moves to
 * another Project of the same Tracker.
 */
async function resolveRemoteIssue(
  tx: DbTransaction,
  userId: string,
  current: TaskRow | null,
  project: TargetProject | null,
  target: TaskTarget,
): Promise<TaskKey['remoteIssue']> {
  if (target.remoteIssueId === null) {
    return null;
  }
  if (target.remoteIssueId !== undefined) {
    const trackerId = await activeTrackerId(tx, userId, project);
    return {
      remoteIssueId: target.remoteIssueId,
      trackerId,
      cachedTitle: target.cachedTitle?.trim() || target.remoteIssueId,
      cachedRemoteProjectTitle: target.cachedRemoteProjectTitle?.trim() || null,
    };
  }

  if (!current) {
    return 'most-recent';
  }
  if (current.remoteIssueId === null) {
    return null;
  }
  const staysInTracker =
    (project?.id ?? null) === current.projectId ||
    (project !== null && project.trackerId === current.trackerId);
  return staysInTracker
    ? {
        remoteIssueId: current.remoteIssueId,
        trackerId: current.trackerId,
        cachedTitle: current.remoteIssueCachedTitle,
        cachedRemoteProjectTitle: current.remoteIssueCachedProjectTitle,
      }
    : null;
}

async function activeTrackerId(
  tx: DbTransaction,
  userId: string,
  project: TargetProject | null,
): Promise<string> {
  if (project?.trackerId && project.deletedAt === null) {
    const [tracker] = await tx
      .select({ id: trackers.id })
      .from(trackers)
      .where(
        and(
          eq(trackers.id, project.trackerId),
          eq(trackers.userId, userId),
          isNull(trackers.deletedAt),
        ),
      )
      .limit(1);
    if (tracker) {
      return tracker.id;
    }
  }
  return reject(409, 'error.remoteIssueTaskNoConfig');
}

/** The user's Task with this key, other than `excludeId`; the most recently used for a bare title. */
async function findTask(
  tx: DbTransaction,
  userId: string,
  key: TaskKey,
  excludeId?: string,
): Promise<string | null> {
  const scope = and(
    eq(tasks.userId, userId),
    eq(tasks.name, key.name),
    key.projectId === null ? isNull(tasks.projectId) : eq(tasks.projectId, key.projectId),
    excludeId ? ne(tasks.id, excludeId) : undefined,
  );

  if (key.remoteIssue === 'most-recent') {
    const lastUsed = taskLastUsedAt(tx);
    const [match] = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .leftJoinLateral(lastUsed, sql`true`)
      .where(scope)
      .orderBy(sql`${lastUsed.lastUsedAt} DESC NULLS LAST`, desc(tasks.createdAt))
      .limit(1);
    return match?.id ?? null;
  }

  const remoteCondition: SQL =
    key.remoteIssue === null
      ? isNull(tasks.remoteIssueId)
      : eq(tasks.remoteIssueId, key.remoteIssue.remoteIssueId);
  const [match] = await tx
    .select({ id: tasks.id, trackerId: tasks.trackerId })
    .from(tasks)
    .where(and(scope, remoteCondition))
    .limit(1);
  // The key leaves out the Tracker, so a Task linked to the same issue id in the Project's previous
  // Tracker holds it: refuse rather than pick an issue of another Tracker.
  if (match && key.remoteIssue !== null && match.trackerId !== key.remoteIssue.trackerId) {
    reject(409, 'error.remoteIssueTaskLinkedInOtherTracker');
  }
  return match?.id ?? null;
}

/** The Task row's Remote issue columns, all empty when unlinked. */
function remoteIssueColumns(remoteIssue: TaskRemoteIssue | null, now: Date) {
  return {
    remoteIssueId: remoteIssue?.remoteIssueId ?? null,
    trackerId: remoteIssue?.trackerId ?? null,
    remoteIssueCachedTitle: remoteIssue
      ? remoteIssue.cachedTitle || remoteIssue.remoteIssueId
      : null,
    remoteIssueCachedProjectTitle: remoteIssue?.cachedRemoteProjectTitle ?? null,
    remoteIssueCreatedAt: remoteIssue ? now : null,
    remoteIssueUpdatedAt: remoteIssue ? now : null,
  };
}

async function createTask(tx: DbTransaction, userId: string, key: TaskKey): Promise<string> {
  const remoteIssue = key.remoteIssue === 'most-recent' ? null : key.remoteIssue;
  const [created] = await tx
    .insert(tasks)
    .values({
      userId,
      name: key.name,
      projectId: key.projectId,
      ...remoteIssueColumns(remoteIssue, new Date()),
    })
    .returning({ id: tasks.id });
  if (!created) {
    throw new Error('Task insert returned no row');
  }
  return created.id;
}

/** Renames or moves a whole Task, keeping its id (and so its Export records). */
async function updateInPlace(tx: DbTransaction, current: TaskRow, key: TaskKey): Promise<string> {
  const remoteIssue = key.remoteIssue === 'most-recent' ? null : key.remoteIssue;
  const now = new Date();
  const changes: Partial<typeof tasks.$inferInsert> = {
    name: key.name,
    projectId: key.projectId,
    updatedAt: now,
  };
  if ((remoteIssue?.remoteIssueId ?? null) !== current.remoteIssueId) {
    Object.assign(changes, remoteIssueColumns(remoteIssue, now));
  }
  await tx.update(tasks).set(changes).where(eq(tasks.id, current.id));
  return current.id;
}
