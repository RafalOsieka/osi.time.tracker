import { expect, it } from 'vitest';
import { url } from '../helpers/url';
import { CookieJar, primeCsrf, patchTimezone } from '../helpers/auth';
import { seedAndLogin } from '../helpers/session';
import { createProject, createTracker, jsonBody } from '../helpers/http';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { setupServer } from '../harness/setup-server';
import { UNKNOWN_ID } from '../helpers/fixtures';
import type { JsonObject } from '@osi/time-tracker-remote-trackers/contracts';
import type { RemoteSyncDayDto } from '../../../shared/types/remote-sync-day';

const describeSyncExport = requireDocker();

async function createEntry(
  jar: CookieJar,
  token: string,
  body: JsonObject,
): Promise<{ id: string; taskId: string | null }> {
  const res = await fetch(url('/api/time-entries'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
  return jsonBody(res);
}

async function linkIssue(
  jar: CookieJar,
  token: string,
  entryId: string,
  remoteIssueId: string,
  cachedTitle: string,
): Promise<{ taskId: string }> {
  const res = await fetch(url('/api/time-entries/reassign'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify({
      ids: [entryId],
      remoteIssueId,
      cachedTitle,
    }),
  });
  expect(res.status).toBe(200);
  const body: Array<{ taskId: string | null }> = await res.json();
  const taskId = body[0]?.taskId;
  if (!taskId) {
    throw new Error('expected taskId from reassign');
  }
  return { taskId };
}

async function finalize(jar: CookieJar, token: string, body: JsonObject): Promise<Response> {
  return fetch(url('/api/sync/export'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify(body),
  });
}

async function seedLinkedTask(jar: CookieJar, token: string, suffix: string) {
  await patchTimezone(jar, token, 'UTC');
  const tracker = await createTracker(jar, token, `Export Client ${suffix}`, {
    systemType: 'openproject',
    baseUrl: 'https://op.example.com',
    directBrowserAccess: true,
    roundingRule: 'none',
  });
  const project = await createProject(jar, token, `Export Project ${suffix}`, tracker.id);
  const date = '2026-04-01';
  const entry = await createEntry(jar, token, {
    title: `Export Task ${suffix}`,
    projectId: project.id,
    startedAt: `${date}T10:00:00.000Z`,
    stoppedAt: `${date}T10:30:00.000Z`,
  });
  expect(entry.taskId).toBeTruthy();
  const linked = await linkIssue(jar, token, entry.id, '42', 'Linked issue');
  entry.taskId = linked.taskId;
  return { date, entry, tracker, project };
}

function withKey(body: JsonObject, key: string) {
  return { ...body, exportRequestKey: key };
}

describeSyncExport('sync export finalization API', async () => {
  const dbUrl = await provisionDatabase();
  await setupServer({ databaseUrl: dbUrl });

  // The Export record rules (repeat safety, Tracker rule, Task day checks) are tested on the
  // module in test/e2e/db/export-records.spec.ts; this spec keeps the route's wiring.
  it('finalizes an export and shows its Task day as Sent', async () => {
    const { jar, token } = await seedAndLogin(dbUrl);
    const { date, entry } = await seedLinkedTask(jar, token, String(Date.now()));

    const res = await finalize(
      jar,
      token,
      withKey(
        {
          taskId: entry.taskId,
          localDate: date,
          remoteIssueId: '42',
          remoteLogId: `log-${Date.now()}`,
          exportDurationSeconds: 1800,
          requiredFieldValues: { activity: '1' },
          entryIds: [entry.id],
        },
        `er1|${entry.taskId}|${date}|${entry.id}|1800`,
      ),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.replayed).toBe(false);
    expect(body.entryIds).toEqual([entry.id]);

    const day = await jsonBody<RemoteSyncDayDto>(
      await fetch(url(`/api/sync/day?date=${date}`), { headers: { cookie: jar.header() } }),
    );
    const row = day.rows.find((r: { taskId: string }) => r.taskId === entry.taskId);
    expect(row?.entries[0]?.previouslyExported).toBe(true);
    expect(row?.exports.map((e: { exportId: string }) => e.exportId)).toEqual([body.exportId]);
  });

  it('answers 404 for an unknown Task and 422 for a refused or invalid payload', async () => {
    const { jar, token } = await seedAndLogin(dbUrl);
    const stamp = Date.now();
    const seeded = await seedLinkedTask(jar, token, `status-${stamp}`);
    const base = {
      taskId: seeded.entry.taskId,
      localDate: seeded.date,
      remoteIssueId: '42',
      remoteLogId: `status-${stamp}`,
      exportDurationSeconds: 1800,
      entryIds: [seeded.entry.id],
    };

    const unknownTask = await finalize(
      jar,
      token,
      withKey({ ...base, taskId: UNKNOWN_ID }, `er1|unknown-task|${stamp}`),
    );
    expect(unknownTask.status).toBe(404);
    expect((await unknownTask.json())?.data?.messageKey).toBe('error.notFound');

    const wrongIssue = await finalize(
      jar,
      token,
      withKey({ ...base, remoteIssueId: '999' }, `er1|wrong-issue|${stamp}`),
    );
    expect(wrongIssue.status).toBe(422);
    expect((await wrongIssue.json())?.data?.messageKey).toBe('error.remoteExportIssueMismatch');

    const invalid = await finalize(
      jar,
      token,
      withKey({ ...base, exportDurationSeconds: 0 }, `er1|invalid|${stamp}`),
    );
    expect(invalid.status).toBe(422);
  });

  it('requires authentication', async () => {
    // Valid CSRF pair without a session reaches the handler as unauthenticated (401),
    // rather than being rejected earlier by CSRF protection (403).
    const jar = new CookieJar();
    const token = await primeCsrf(jar);
    const res = await finalize(jar, token, {
      taskId: '01900000-0000-7000-8000-000000000001',
      localDate: '2026-04-01',
      remoteIssueId: '42',
      remoteLogId: '1',
      exportDurationSeconds: 60,
      entryIds: ['01900000-0000-7000-8000-0000000000aa'],
      exportRequestKey: 'er1|auth|test',
    });
    expect(res.status).toBe(401);
  });
});
