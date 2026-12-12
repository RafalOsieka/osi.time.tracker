import { expect, it, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { url } from '../helpers/url';
import type { CookieJar } from '../helpers/auth';
import { seedAndLogin } from '../helpers/session';
import { createProject, createTracker } from '../helpers/http';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { setupServer } from '../harness/setup-server';
import { UNKNOWN_ID } from '../helpers/fixtures';
import { createDatabaseClient } from '../../../server/db/client';
import { trackers, tasks } from '../../../server/db/schema';
import type { JsonObject } from '@osi/time-tracker-remote-trackers/contracts';
import type { TimeEntryDto } from '../../../shared/types/time-entry';

const describeRemoteIssueRef = requireDocker();

async function createTaskViaEntry(
  jar: CookieJar,
  token: string,
  title: string,
  projectId?: string | null,
  startedAt?: string,
): Promise<{ id: string; name: string; projectId: string | null; entryId: string }> {
  const times = {
    title,
    startedAt: startedAt ?? new Date().toISOString(),
    stoppedAt: startedAt
      ? new Date(new Date(startedAt).getTime() + 3600_000).toISOString()
      : new Date(Date.now() + 3600_000).toISOString(),
  };
  const body = projectId === undefined ? times : { ...times, projectId };
  const startRes = await fetch(url('/api/time-entries'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify(body),
  });
  const entry = await startRes.json();

  const tasksRes = await fetch(url('/api/tasks'), { headers: { cookie: jar.header() } });
  const rows: { id: string; name: string; projectId: string | null }[] = await tasksRes.json();
  const found = rows.find((r) => r.id === entry.taskId);
  if (!found) throw new Error('task not found after creating via time entry');
  return { ...found, entryId: entry.id };
}

function reassign(jar: CookieJar, token: string, body: JsonObject): Promise<Response> {
  return fetch(url('/api/time-entries/reassign'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify(body),
  });
}

async function taskIdFromReassign(res: Response): Promise<string> {
  const body: TimeEntryDto[] = await res.json();
  const taskId = body[0]?.taskId;
  if (!taskId) throw new Error('expected taskId from reassign');
  return taskId;
}

const openProjectConfig = {
  systemType: 'openproject' as const,
  baseUrl: 'https://op.example.com',
  directBrowserAccess: true,
  roundingRule: 'none' as const,
};

describeRemoteIssueRef('day-scoped remote issue linking via reassign', async () => {
  const dbUrl = await provisionDatabase();
  await setupServer({ databaseUrl: dbUrl });
  const { db, sql } = createDatabaseClient(dbUrl);

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  async function setupTaskWithOpenProjectConfig(label: string): Promise<{
    jar: CookieJar;
    token: string;
    taskId: string;
    entryId: string;
    trackerId: string;
    projectId: string;
  }> {
    const { jar, token } = await seedAndLogin(dbUrl);
    const tracker = await createTracker(
      jar,
      token,
      `${label} Tracker ${Date.now()}`,
      openProjectConfig,
    );
    const project = await createProject(jar, token, `${label} Project ${Date.now()}`, tracker.id);
    const task = await createTaskViaEntry(jar, token, `${label} Task ${Date.now()}`, project.id);
    return {
      jar,
      token,
      taskId: task.id,
      entryId: task.entryId,
      trackerId: tracker.id,
      projectId: project.id,
    };
  }

  it('links a day via reassign and replaces with a different issue', async () => {
    const { jar, token, entryId } = await setupTaskWithOpenProjectConfig('Link');

    const first = await reassign(jar, token, {
      ids: [entryId],
      remoteIssueId: '10',
      cachedTitle: 'First',
    });
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody[0]?.remoteIssueRef?.remoteIssueId).toBe('10');

    const second = await reassign(jar, token, {
      ids: [entryId],
      remoteIssueId: '20',
      cachedTitle: 'Second',
    });
    expect(second.status).toBe(200);
    const secondBody = await second.json();
    expect(secondBody[0]?.remoteIssueRef?.remoteIssueId).toBe('20');
    expect(secondBody[0]?.taskId).not.toBe(firstBody[0]?.taskId);
  });

  it('rejects linking when the project has no active tracker', async () => {
    const { jar, token } = await seedAndLogin(dbUrl);
    // Local project (trackerId null) cannot resolve an active tracker for linking.
    const project = await createProject(jar, token, `NoTracker Project ${Date.now()}`);
    const task = await createTaskViaEntry(jar, token, `NoTracker Task ${Date.now()}`, project.id);

    const res = await reassign(jar, token, {
      ids: [task.entryId],
      remoteIssueId: '1',
      cachedTitle: 'x',
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body?.data?.messageKey).toBe('error.remoteIssueTaskNoConfig');
  });

  it('foreign/unknown entry ids → 404', async () => {
    const alice = await seedAndLogin(dbUrl);
    const bob = await seedAndLogin(dbUrl);
    const bobTask = await createTaskViaEntry(bob.jar, bob.token, `Bob Task ${Date.now()}`);

    const missing = await reassign(alice.jar, alice.token, {
      ids: [UNKNOWN_ID],
      remoteIssueId: '1',
      cachedTitle: 'x',
    });
    expect(missing.status).toBe(404);

    const foreign = await reassign(alice.jar, alice.token, {
      ids: [bobTask.entryId],
      remoteIssueId: '1',
      cachedTitle: 'x',
    });
    expect(foreign.status).toBe(404);
  });

  it('task-global remote-issue-ref routes are absent', async () => {
    const { jar, token, taskId } = await setupTaskWithOpenProjectConfig('Gone');
    const post = await fetch(url(`/api/tasks/${taskId}/remote-issue-ref`), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
      body: JSON.stringify({ remoteIssueId: '1', cachedTitle: 'x' }),
    });
    expect([404, 405]).toContain(post.status);

    const del = await fetch(url(`/api/tasks/${taskId}/remote-issue-ref`), {
      method: 'DELETE',
      headers: { 'csrf-token': token, cookie: jar.header() },
    });
    expect([404, 405]).toContain(del.status);
  });

  it('lists the issue address only while its Tracker is active', async () => {
    const { jar, token, entryId, trackerId } = await setupTaskWithOpenProjectConfig('Address');
    const linked = await reassign(jar, token, {
      ids: [entryId],
      remoteIssueId: '50',
      cachedTitle: 'Addressed',
    });
    const taskId = await taskIdFromReassign(linked);

    async function listedRef() {
      const listRes = await fetch(url('/api/tasks'), { headers: { cookie: jar.header() } });
      const rows: { id: string; remoteIssueRef?: { url?: string; cachedTitle: string } }[] =
        await listRes.json();
      return rows.find((r) => r.id === taskId)?.remoteIssueRef;
    }

    expect((await listedRef())?.url).toBe('https://op.example.com/work_packages/50');

    await fetch(url(`/api/trackers/${trackerId}`), {
      method: 'DELETE',
      headers: { 'csrf-token': token, cookie: jar.header() },
    });

    const afterDelete = await listedRef();
    expect(afterDelete?.cachedTitle).toBe('Addressed');
    expect(afterDelete?.url).toBeUndefined();
  });

  it('identity-changing tracker updates leave existing references resolvable under the new baseUrl', async () => {
    const { jar, token, entryId, trackerId } =
      await setupTaskWithOpenProjectConfig('IdentityChange');
    const linked = await reassign(jar, token, {
      ids: [entryId],
      remoteIssueId: '300',
      cachedTitle: 'Rebase',
    });
    const taskId = await taskIdFromReassign(linked);

    const patchRes = await fetch(url(`/api/trackers/${trackerId}`), {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'csrf-token': token,
        cookie: jar.header(),
      },
      body: JSON.stringify({
        name: 'Rebased Tracker',
        ...openProjectConfig,
        baseUrl: 'https://op2.example.com',
      }),
    });
    expect(patchRes.status).toBe(200);

    const listRes = await fetch(url('/api/tasks'), { headers: { cookie: jar.header() } });
    const rows: { id: string; remoteIssueRef?: { url?: string } }[] = await listRes.json();
    const found = rows.find((r) => r.id === taskId);
    expect(found?.remoteIssueRef?.url).toBe('https://op2.example.com/work_packages/300');
  });

  it('does not rebind to a newly created replacement tracker after the old one was deleted', async () => {
    const { jar, token, entryId, trackerId } = await setupTaskWithOpenProjectConfig('NoRebind');
    const linked = await reassign(jar, token, {
      ids: [entryId],
      remoteIssueId: '400',
      cachedTitle: 'Stale ref',
    });
    const taskId = await taskIdFromReassign(linked);
    const [taskBefore] = await db.select().from(tasks).where(eq(tasks.id, taskId));
    const oldConfigId = taskBefore!.trackerId!;

    await fetch(url(`/api/trackers/${trackerId}`), {
      method: 'DELETE',
      headers: { 'csrf-token': token, cookie: jar.header() },
    });
    await createTracker(jar, token, `Replacement ${Date.now()}`, openProjectConfig);

    const listRes = await fetch(url('/api/tasks'), { headers: { cookie: jar.header() } });
    const rows: { id: string; remoteIssueRef?: { url?: string; cachedTitle: string } }[] =
      await listRes.json();
    const found = rows.find((r) => r.id === taskId);
    expect(found?.remoteIssueRef?.cachedTitle).toBe('Stale ref');
    expect(found?.remoteIssueRef?.url).toBeUndefined();

    const [oldConfig] = await db.select().from(trackers).where(eq(trackers.id, oldConfigId));
    expect(oldConfig?.deletedAt).not.toBeNull();
  });
});
