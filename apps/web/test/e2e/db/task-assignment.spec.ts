import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { createDatabaseClient, type DatabaseClientPair } from '../../../server/db/client';
import { users, trackers, projects, tasks, timeEntries } from '../../../server/db/schema';
import {
  assignTask,
  removeEmptyTasks,
  type AssignedEntries,
  type TaskTarget,
} from '../../../server/utils/task-assignment';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';

const describeDb = requireDocker();

type Db = DatabaseClientPair['db'];

describeDb('Task assignment', async () => {
  const dbUrl = await provisionDatabase();
  const { db, sql } = createDatabaseClient(dbUrl);

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  const assign = (userId: string, moving: AssignedEntries, target: TaskTarget) =>
    db.transaction((tx) => assignTask(tx, userId, moving, target));

  it('creates an unlinked Task for a new entry title in the named Project', async () => {
    const { user, project } = await seedUser(db);

    const taskId = await assign(user.id, 'new-entry', {
      title: '  Write docs ',
      projectId: project.id,
    });

    expect(await readTask(db, taskId)).toMatchObject({
      name: 'Write docs',
      projectId: project.id,
      remoteIssueId: null,
    });
  });

  it('leaves a new entry untitled for a blank or missing title', async () => {
    const { user } = await seedUser(db);

    expect(await assign(user.id, 'new-entry', { title: '   ' })).toBeNull();
    expect(await assign(user.id, 'new-entry', {})).toBeNull();
  });

  describe('a Project named in the request', () => {
    it('is not found when it belongs to another user, for every kind of move', async () => {
      const { user, project: ownProject } = await seedUser(db);
      const { project: foreignProject } = await seedUser(db);
      const task = await seedTask(db, user.id, { name: 'Mine', projectId: ownProject.id });
      const entry = await seedEntry(db, user.id, task.id);
      const target = { title: 'Mine', projectId: foreignProject.id };

      await expectNotFound(assign(user.id, 'new-entry', target));
      await expectNotFound(assign(user.id, { entryIds: [entry.id] }, target));
      await expectNotFound(assign(user.id, { entriesOfTask: task.id }, target));
      expect((await readEntry(db, entry.id)).taskId).toBe(task.id);
    });

    it('is not found when it is deleted', async () => {
      const { user } = await seedUser(db);
      const deleted = await seedProject(db, user.id, { deletedAt: new Date() });

      await expectNotFound(assign(user.id, 'new-entry', { title: 'X', projectId: deleted.id }));
    });

    it('is not found also when the title is blank', async () => {
      const { user } = await seedUser(db);
      const { project: foreignProject } = await seedUser(db);
      const deleted = await seedProject(db, user.id, { deletedAt: new Date() });
      const entry = await seedEntry(db, user.id, null);

      for (const projectId of [foreignProject.id, deleted.id]) {
        await expectNotFound(assign(user.id, 'new-entry', { title: ' ', projectId }));
        await expectNotFound(assign(user.id, { entryIds: [entry.id] }, { projectId }));
      }
    });

    it('may be deleted when it is carried over from the current Task', async () => {
      const { user } = await seedUser(db);
      const deleted = await seedProject(db, user.id, { deletedAt: new Date() });
      const task = await seedTask(db, user.id, { name: 'Old', projectId: deleted.id });
      const entry = await seedEntry(db, user.id, task.id);

      const retitled = await assign(user.id, { entryIds: [entry.id] }, { title: 'Fixed' });
      const renamed = await assign(user.id, { entriesOfTask: retitled! }, { title: 'Again' });

      expect(await readTask(db, renamed)).toMatchObject({ name: 'Again', projectId: deleted.id });
    });
  });

  describe('resolving a title', () => {
    it('reuses the Task a trimmed title names, with no Project left out or null alike', async () => {
      const { user } = await seedUser(db);

      const first = await assign(user.id, 'new-entry', { title: 'Repeat' });
      const second = await assign(user.id, 'new-entry', { title: ' Repeat ', projectId: null });

      expect(second).toBe(first);
    });

    it('binds a bare title to the most recently used of its same-named Tasks', async () => {
      const { user, tracker, project } = await seedUser(db);
      const linked = { projectId: project.id, trackerId: tracker.id };
      const older = await seedTask(db, user.id, { name: 'Shared', ...linked, remoteIssueId: '1' });
      const newer = await seedTask(db, user.id, { name: 'Shared', ...linked, remoteIssueId: '2' });
      await seedEntry(db, user.id, older.id, new Date('2026-01-01T10:00:00.000Z'));
      await seedEntry(db, user.id, newer.id, new Date('2026-01-02T10:00:00.000Z'));

      const taskId = await assign(user.id, 'new-entry', { title: 'Shared', projectId: project.id });

      expect(taskId).toBe(newer.id);
    });

    it('prefers a Task with an old entry over one with none', async () => {
      const { user, tracker } = await seedUser(db);
      const used = await seedTask(db, user.id, { name: 'Shared' });
      await seedTask(db, user.id, { name: 'Shared', remoteIssueId: '9', trackerId: tracker.id });
      await seedEntry(db, user.id, used.id, new Date('2018-01-01T00:00:00.000Z'));

      expect(await assign(user.id, 'new-entry', { title: 'Shared' })).toBe(used.id);
    });

    it('finds or creates exactly the Task of a named Remote issue, in the Project Tracker', async () => {
      const { user, tracker, project } = await seedUser(db);
      const other = await seedTask(db, user.id, {
        name: 'Exact',
        projectId: project.id,
        remoteIssueId: '10',
        trackerId: tracker.id,
      });
      await seedEntry(db, user.id, other.id);
      const target = {
        title: 'Exact',
        projectId: project.id,
        remoteIssueId: '20',
        cachedTitle: 'Twenty',
        cachedRemoteProjectTitle: 'Intranet',
      };

      const created = await assign(user.id, 'new-entry', target);
      const reused = await assign(user.id, 'new-entry', target);

      expect(created).not.toBe(other.id);
      expect(reused).toBe(created);
      expect(await readTask(db, created)).toMatchObject({
        remoteIssueId: '20',
        trackerId: tracker.id,
        remoteIssueCachedTitle: 'Twenty',
        remoteIssueCachedProjectTitle: 'Intranet',
      });
    });

    it('never picks a Task linked to the same issue id in the Project previous Tracker', async () => {
      const { user, tracker: previous, project } = await seedUser(db);
      const stale = await seedTask(db, user.id, {
        name: 'Imported',
        projectId: project.id,
        remoteIssueId: '42',
        trackerId: previous.id,
      });
      const current = await seedTracker(db, user.id);
      await db.update(projects).set({ trackerId: current.id }).where(eq(projects.id, project.id));

      await expect(
        assign(user.id, 'new-entry', {
          title: 'Imported',
          projectId: project.id,
          remoteIssueId: '42',
        }),
      ).rejects.toMatchObject({
        statusCode: 409,
        data: { messageKey: 'error.remoteIssueTaskLinkedInOtherTracker' },
      });
      expect(await readTask(db, stale.id)).toMatchObject({ trackerId: previous.id });
    });

    it('caches the issue id as its title and no remote project title when none is given', async () => {
      const { user, project } = await seedUser(db);

      const taskId = await assign(user.id, 'new-entry', {
        title: 'Bare link',
        projectId: project.id,
        remoteIssueId: '77',
      });

      expect(await readTask(db, taskId)).toMatchObject({
        remoteIssueCachedTitle: '77',
        remoteIssueCachedProjectTitle: null,
      });
    });

    it("binds directly to a Task id of the user and refuses another user's", async () => {
      const { user, project } = await seedUser(db);
      const { user: other } = await seedUser(db);
      const task = await seedTask(db, user.id, { name: 'Bound', projectId: project.id });
      const foreign = await seedTask(db, other.id, { name: 'Theirs' });

      expect(await assign(user.id, 'new-entry', { taskId: task.id, title: 'ignored' })).toBe(
        task.id,
      );
      await expectNotFound(assign(user.id, 'new-entry', { taskId: foreign.id }));
    });
  });

  describe('moving Time entries', () => {
    it('keeps the Project and the Remote issue with its cache on a retitle', async () => {
      const { user, tracker, project } = await seedUser(db);
      const task = await seedTask(db, user.id, {
        name: 'Linked',
        projectId: project.id,
        remoteIssueId: '55',
        trackerId: tracker.id,
      });
      const entry = await seedEntry(db, user.id, task.id);

      const taskId = await assign(user.id, { entryIds: [entry.id] }, { title: 'Retitled' });

      expect(await readTask(db, taskId)).toMatchObject({
        name: 'Retitled',
        projectId: project.id,
        remoteIssueId: '55',
        trackerId: tracker.id,
        remoteIssueCachedTitle: 'Issue 55',
      });
    });

    it('keeps an unlinked entry unlinked on a retitle onto a linked twin', async () => {
      const { user, tracker, project } = await seedUser(db);
      const twin = await seedTask(db, user.id, {
        name: 'Twin',
        projectId: project.id,
        remoteIssueId: '4711',
        trackerId: tracker.id,
      });
      await seedEntry(db, user.id, twin.id, new Date('2026-03-20T10:00:00.000Z'));
      const source = await seedTask(db, user.id, { name: 'Source', projectId: project.id });
      const entry = await seedEntry(db, user.id, source.id);

      const taskId = await assign(user.id, { entryIds: [entry.id] }, { title: 'Twin' });

      expect(taskId).not.toBe(twin.id);
      expect(await readTask(db, taskId)).toMatchObject({ name: 'Twin', remoteIssueId: null });
    });

    it('titles an untitled entry by the bare-title path', async () => {
      const { user, tracker, project } = await seedUser(db);
      const linked = await seedTask(db, user.id, {
        name: 'Picked',
        projectId: project.id,
        remoteIssueId: '8',
        trackerId: tracker.id,
      });
      await seedEntry(db, user.id, linked.id);
      const untitled = await seedEntry(db, user.id, null);

      const taskId = await assign(
        user.id,
        { entryIds: [untitled.id] },
        { title: 'Picked', projectId: project.id },
      );

      expect(taskId).toBe(linked.id);
    });

    it('moves an entry to no Project on an explicit null', async () => {
      const { user, project } = await seedUser(db);
      const task = await seedTask(db, user.id, { name: 'Scoped', projectId: project.id });
      const entry = await seedEntry(db, user.id, task.id);

      const taskId = await assign(user.id, { entryIds: [entry.id] }, { projectId: null });

      expect(await readTask(db, taskId)).toMatchObject({ name: 'Scoped', projectId: null });
    });

    it('moves only the listed entries and keeps the Task for the others', async () => {
      const { user } = await seedUser(db);
      const task = await seedTask(db, user.id, { name: 'Multi day' });
      const monday = await seedEntry(db, user.id, task.id, new Date('2026-03-16T10:00:00.000Z'));
      const tuesday = await seedEntry(db, user.id, task.id, new Date('2026-03-17T10:00:00.000Z'));

      const taskId = await assign(user.id, { entryIds: [tuesday.id] }, { title: 'Renamed' });

      expect((await readEntry(db, tuesday.id)).taskId).toBe(taskId);
      expect((await readEntry(db, monday.id)).taskId).toBe(task.id);
      expect(await taskExists(db, task.id)).toBe(true);
    });

    it('removes the Task the last entry leaves, also when its title is cleared', async () => {
      const { user } = await seedUser(db);
      const retitled = await seedTask(db, user.id, { name: 'Retitled away' });
      const cleared = await seedTask(db, user.id, { name: 'Cleared' });
      const first = await seedEntry(db, user.id, retitled.id);
      const second = await seedEntry(db, user.id, cleared.id);

      await assign(user.id, { entryIds: [first.id] }, { title: 'Elsewhere' });
      expect(await assign(user.id, { entryIds: [second.id] }, { title: null })).toBeNull();

      expect(await taskExists(db, retitled.id)).toBe(false);
      expect(await taskExists(db, cleared.id)).toBe(false);
      expect((await readEntry(db, second.id)).taskId).toBeNull();
    });

    it('keeps the Task when the title resolves to it again', async () => {
      const { user } = await seedUser(db);
      const task = await seedTask(db, user.id, { name: 'Same' });
      const entry = await seedEntry(db, user.id, task.id);

      expect(await assign(user.id, { entryIds: [entry.id] }, { title: 'Same' })).toBe(task.id);
      expect(await taskExists(db, task.id)).toBe(true);
    });

    it('rebinds to a Task id and removes the Task left empty', async () => {
      const { user } = await seedUser(db);
      const source = await seedTask(db, user.id, { name: 'Source' });
      const target = await seedTask(db, user.id, { name: 'Target' });
      const entry = await seedEntry(db, user.id, source.id);

      await assign(user.id, { entryIds: [entry.id] }, { taskId: target.id });

      expect((await readEntry(db, entry.id)).taskId).toBe(target.id);
      expect(await taskExists(db, source.id)).toBe(false);
    });

    it("moves nothing when one of the entries is not the user's", async () => {
      const { user } = await seedUser(db);
      const { user: other } = await seedUser(db);
      const task = await seedTask(db, user.id, { name: 'Mine' });
      const own = await seedEntry(db, user.id, task.id);
      const foreign = await seedEntry(db, other.id, null);

      await expectNotFound(assign(user.id, { entryIds: [own.id, foreign.id] }, { title: 'X' }));
      await expectNotFound(assign(user.id, { entryIds: [own.id, randomUUID()] }, { title: 'X' }));
      expect((await readEntry(db, own.id)).taskId).toBe(task.id);
    });
  });

  describe('Link', () => {
    it('moves the entries to the Task of the Remote issue and back to the unlinked Task', async () => {
      const { user, tracker, project } = await seedUser(db);
      const task = await seedTask(db, user.id, { name: 'Day', projectId: project.id });
      const entry = await seedEntry(db, user.id, task.id);
      const moving = { entryIds: [entry.id] };

      const first = await assign(user.id, moving, { remoteIssueId: '1', cachedTitle: 'One' });
      const replaced = await assign(user.id, moving, { remoteIssueId: '2', cachedTitle: 'Two' });
      expect(await readTask(db, replaced)).toMatchObject({
        name: 'Day',
        projectId: project.id,
        remoteIssueId: '2',
        trackerId: tracker.id,
      });
      expect(await taskExists(db, first!)).toBe(false);

      const unlinked = await assign(user.id, moving, { remoteIssueId: null });
      const again = await assign(user.id, moving, { remoteIssueId: null });
      expect(await readTask(db, unlinked)).toMatchObject({ name: 'Day', remoteIssueId: null });
      expect(again).toBe(unlinked);
    });

    it('is refused without a Project with an active Tracker', async () => {
      const { user } = await seedUser(db);
      const local = await seedProject(db, user.id);
      const retired = await seedTracker(db, user.id);
      const retiredProject = await seedProject(db, user.id, { trackerId: retired.id });
      await db.update(trackers).set({ deletedAt: new Date() }).where(eq(trackers.id, retired.id));

      for (const projectId of [null, local.id, retiredProject.id]) {
        const task = await seedTask(db, user.id, { name: `Unlinkable ${randomUUID()}`, projectId });
        const entry = await seedEntry(db, user.id, task.id);
        await expect(
          assign(user.id, { entryIds: [entry.id] }, { remoteIssueId: '5' }),
        ).rejects.toMatchObject({
          statusCode: 409,
          data: { messageKey: 'error.remoteIssueTaskNoConfig' },
        });
        expect((await readEntry(db, entry.id)).taskId).toBe(task.id);
      }
    });
  });

  describe('moving a whole Task', () => {
    it('renames it in place, keeping its id and Project', async () => {
      const { user, project } = await seedUser(db);
      const task = await seedTask(db, user.id, { name: 'Before', projectId: project.id });
      await seedEntry(db, user.id, task.id);

      const taskId = await assign(user.id, { entriesOfTask: task.id }, { title: 'After' });

      expect(taskId).toBe(task.id);
      expect(await readTask(db, taskId)).toMatchObject({ name: 'After', projectId: project.id });
    });

    it('moves it to another Project or to none', async () => {
      const { user, tracker, project } = await seedUser(db);
      const second = await seedProject(db, user.id, { trackerId: tracker.id });
      const task = await seedTask(db, user.id, { name: 'Mover' });
      await seedEntry(db, user.id, task.id);
      const moving = { entriesOfTask: task.id };

      await assign(user.id, moving, { title: 'Mover', projectId: project.id });
      expect((await readTask(db, task.id))?.projectId).toBe(project.id);
      await assign(user.id, moving, { title: 'Mover', projectId: second.id });
      expect((await readTask(db, task.id))?.projectId).toBe(second.id);
      await assign(user.id, moving, { title: 'Mover', projectId: null });
      expect((await readTask(db, task.id))?.projectId).toBeNull();
    });

    it('merges into a Task with the same name, Project and Remote issue', async () => {
      const { user, tracker, project } = await seedUser(db);
      const linked = { projectId: project.id, remoteIssueId: '3', trackerId: tracker.id };
      const survivor = await seedTask(db, user.id, { name: 'Survivor', ...linked });
      const merged = await seedTask(db, user.id, { name: 'Merged', ...linked });
      const entry = await seedEntry(db, user.id, merged.id);

      const taskId = await assign(user.id, { entriesOfTask: merged.id }, { title: 'Survivor' });

      expect(taskId).toBe(survivor.id);
      expect((await readEntry(db, entry.id)).taskId).toBe(survivor.id);
      expect(await taskExists(db, merged.id)).toBe(false);
    });

    it('does not merge into a same-named Task with another Remote issue', async () => {
      const { user, tracker, project } = await seedUser(db);
      const scope = { projectId: project.id, trackerId: tracker.id };
      const other = await seedTask(db, user.id, { name: 'Taken', ...scope, remoteIssueId: '1' });
      const task = await seedTask(db, user.id, { name: 'Mine', ...scope, remoteIssueId: '2' });
      await seedEntry(db, user.id, task.id);

      const taskId = await assign(user.id, { entriesOfTask: task.id }, { title: 'Taken' });

      expect(taskId).toBe(task.id);
      expect(await taskExists(db, other.id)).toBe(true);
      expect((await readTask(db, taskId))?.remoteIssueId).toBe('2');
    });
  });

  describe('a linked Task leaving its Tracker', () => {
    async function seedLinked() {
      const seeded = await seedUser(db);
      const task = await seedTask(db, seeded.user.id, {
        name: 'Linked',
        projectId: seeded.project.id,
        remoteIssueId: '42',
        trackerId: seeded.tracker.id,
      });
      const entry = await seedEntry(db, seeded.user.id, task.id);
      return { ...seeded, task, entry };
    }

    it('is unlinked when it moves to a Project of another Tracker, a Local project or none', async () => {
      const { user, task } = await seedLinked();
      const otherTracker = await seedTracker(db, user.id);
      const elsewhere = await seedProject(db, user.id, { trackerId: otherTracker.id });
      const local = await seedProject(db, user.id);

      await assign(user.id, { entriesOfTask: task.id }, { title: 'Linked', projectId: local.id });
      expect(await readTask(db, task.id)).toMatchObject({
        projectId: local.id,
        remoteIssueId: null,
        trackerId: null,
        remoteIssueCachedTitle: null,
      });

      for (const projectId of [elsewhere.id, local.id, null]) {
        const linked = await seedTask(db, user.id, {
          name: 'Linked',
          projectId: task.projectId,
          remoteIssueId: randomUUID(),
          trackerId: task.trackerId!,
        });
        const entry = await seedEntry(db, user.id, linked.id);
        const movedEntry = await assign(user.id, { entryIds: [entry.id] }, { projectId });
        expect(await readTask(db, movedEntry)).toMatchObject({
          projectId,
          remoteIssueId: null,
          trackerId: null,
        });
      }
    });

    it('moves into the same-named unlinked Task already in the target Project', async () => {
      const { user, task, entry } = await seedLinked();
      const local = await seedProject(db, user.id);
      const unlinked = await seedTask(db, user.id, { name: 'Linked', projectId: local.id });

      const taskId = await assign(
        user.id,
        { entriesOfTask: task.id },
        { title: 'Linked', projectId: local.id },
      );

      expect(taskId).toBe(unlinked.id);
      expect((await readEntry(db, entry.id)).taskId).toBe(unlinked.id);
      expect(await taskExists(db, task.id)).toBe(false);
    });

    it('stays linked when it moves to another Project of the same Tracker', async () => {
      const { user, tracker, entry } = await seedLinked();
      const sibling = await seedProject(db, user.id, { trackerId: tracker.id });

      const taskId = await assign(user.id, { entryIds: [entry.id] }, { projectId: sibling.id });

      expect(await readTask(db, taskId)).toMatchObject({
        projectId: sibling.id,
        remoteIssueId: '42',
        trackerId: tracker.id,
      });
    });

    it('keeps its old link on a retitle after its Project changed Tracker', async () => {
      const { user, tracker, project, entry } = await seedLinked();
      const replacement = await seedTracker(db, user.id);
      await db
        .update(projects)
        .set({ trackerId: replacement.id })
        .where(eq(projects.id, project.id));

      const taskId = await assign(user.id, { entryIds: [entry.id] }, { title: 'Renamed' });

      expect(await readTask(db, taskId)).toMatchObject({
        remoteIssueId: '42',
        trackerId: tracker.id,
      });
    });
  });

  it('removes only the Tasks no Time entry references', async () => {
    const { user } = await seedUser(db);
    const empty = await seedTask(db, user.id, { name: 'Empty' });
    const used = await seedTask(db, user.id, { name: 'Used' });
    await seedEntry(db, user.id, used.id);

    await db.transaction((tx) => removeEmptyTasks(tx, user.id, [empty.id, used.id]));

    expect(await taskExists(db, empty.id)).toBe(false);
    expect(await taskExists(db, used.id)).toBe(true);
  });
});

async function expectNotFound(promise: Promise<unknown>) {
  await expect(promise).rejects.toMatchObject({
    statusCode: 404,
    data: { messageKey: 'error.notFound' },
  });
}

/** A user with one Tracker and one Project bound to it. */
async function seedUser(db: Db) {
  const [user] = await db
    .insert(users)
    .values({
      email: `task-assignment-${randomUUID()}@example.com`,
      passwordHash: 'hash',
      displayName: 'Task assignment',
      timezone: 'UTC',
    })
    .returning();
  if (!user) throw new Error('user not inserted');
  const tracker = await seedTracker(db, user.id);
  const project = await seedProject(db, user.id, { trackerId: tracker.id });
  return { user, tracker, project };
}

async function seedTracker(db: Db, userId: string) {
  const [tracker] = await db
    .insert(trackers)
    .values({
      userId,
      name: `Tracker ${randomUUID()}`,
      systemType: 'openproject',
      baseUrl: 'https://op.example.com',
      directBrowserAccess: true,
      roundingRule: 'none',
    })
    .returning();
  if (!tracker) throw new Error('tracker not inserted');
  return tracker;
}

async function seedProject(
  db: Db,
  userId: string,
  values: { trackerId?: string; deletedAt?: Date } = {},
) {
  const [project] = await db
    .insert(projects)
    .values({ userId, name: `Project ${randomUUID()}`, ...values })
    .returning();
  if (!project) throw new Error('project not inserted');
  return project;
}

async function seedTask(
  db: Db,
  userId: string,
  values: {
    name: string;
    projectId?: string | null;
    remoteIssueId?: string;
    trackerId?: string;
  },
) {
  const linked = values.remoteIssueId !== undefined;
  const now = new Date();
  const [task] = await db
    .insert(tasks)
    .values({
      userId,
      ...values,
      remoteIssueCachedTitle: linked ? `Issue ${values.remoteIssueId}` : null,
      remoteIssueCreatedAt: linked ? now : null,
      remoteIssueUpdatedAt: linked ? now : null,
    })
    .returning();
  if (!task) throw new Error('task not inserted');
  return task;
}

async function seedEntry(
  db: Db,
  userId: string,
  taskId: string | null,
  startedAt = new Date('2026-03-15T10:00:00.000Z'),
) {
  const [entry] = await db
    .insert(timeEntries)
    .values({
      userId,
      taskId,
      startedAt,
      stoppedAt: new Date(startedAt.getTime() + 30 * 60_000),
    })
    .returning();
  if (!entry) throw new Error('entry not inserted');
  return entry;
}

async function readTask(db: Db, taskId: string | null) {
  if (!taskId) throw new Error('expected a Task');
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  return task ?? null;
}

async function readEntry(db: Db, entryId: string) {
  const [entry] = await db.select().from(timeEntries).where(eq(timeEntries.id, entryId));
  if (!entry) throw new Error('entry missing');
  return entry;
}

async function taskExists(db: Db, taskId: string) {
  const rows = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(inArray(tasks.id, [taskId]));
  return rows.length > 0;
}
