import { expect, it } from 'vitest';
import { url } from '../helpers/url';
import { patchTimezone } from '../helpers/auth';
import type { CookieJar } from '../helpers/auth';
import { seedAndLogin } from '../helpers/session';
import { createProject, createTracker, jsonBody } from '../helpers/http';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { setupServer } from '../harness/setup-server';
import { createDatabaseClient } from '../../../server/db/client';
import { remoteExportEntries, remoteExports } from '../../../server/db/schema';
import { eq } from 'drizzle-orm';
import type { JsonObject } from '@osi/time-tracker-remote-trackers/contracts';
import type { RemoteSyncDayDto } from '../../../shared/types/remote-sync-day';

const describeSyncLink = requireDocker();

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
): Promise<{ taskId: string }> {
  const res = await fetch(url('/api/time-entries/reassign'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify({ ids: [entryId], remoteIssueId: '42', cachedTitle: 'Linked issue' }),
  });
  expect(res.status).toBe(200);
  const body: Array<{ taskId: string | null }> = await res.json();
  const taskId = body[0]?.taskId;
  if (!taskId) {
    throw new Error('expected taskId from reassign');
  }
  return { taskId };
}

async function seedLinkedTask(jar: CookieJar, token: string, suffix: string) {
  await patchTimezone(jar, token, 'UTC');
  const tracker = await createTracker(jar, token, `Link Client ${suffix}`, {
    systemType: 'openproject',
    baseUrl: 'https://op.example.com',
    directBrowserAccess: true,
    roundingRule: 'none',
  });
  const project = await createProject(jar, token, `Link Project ${suffix}`, tracker.id);
  const date = '2026-04-01';
  const entry = await createEntry(jar, token, {
    title: `Link Task ${suffix}`,
    projectId: project.id,
    startedAt: `${date}T10:00:00.000Z`,
    stoppedAt: `${date}T10:30:00.000Z`,
  });
  const linked = await linkIssue(jar, token, entry.id);
  return { date, entry: { ...entry, taskId: linked.taskId }, tracker, project };
}

function linkBody(
  seed: Awaited<ReturnType<typeof seedLinkedTask>>,
  overrides: JsonObject = {},
): JsonObject {
  return {
    taskId: seed.entry.taskId,
    trackerId: seed.tracker.id,
    localDate: seed.date,
    spentOn: seed.date,
    remoteIssueId: '42',
    remoteLogId: `link-${Date.now()}`,
    exportDurationSeconds: 999,
    requiredFieldValues: { activity: '1' },
    ...overrides,
  };
}

async function postLink(jar: CookieJar, token: string, body: JsonObject) {
  return fetch(url('/api/sync/link'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify(body),
  });
}

async function deleteExport(jar: CookieJar, token: string, exportId: string) {
  return fetch(url('/api/sync/export'), {
    method: 'DELETE',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify({ exportId }),
  });
}

describeSyncLink('sync remote-entry link and cleanup API', async () => {
  const dbUrl = await provisionDatabase();
  await setupServer({ databaseUrl: dbUrl });

  // The match rules (identity, Sent day, Tracker rule, Task day checks) are tested on the
  // Export record module in test/e2e/db/export-records.spec.ts; this spec keeps the routes.
  it('matches a remote log to the Task day, keeping the remote duration', async () => {
    const { jar, token } = await seedAndLogin(dbUrl);
    const seed = await seedLinkedTask(jar, token, String(Date.now()));
    const res = await postLink(jar, token, linkBody(seed, { remoteLogId: `dur-${Date.now()}` }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.entryIds).toEqual([seed.entry.id]);

    const day = await jsonBody<RemoteSyncDayDto>(
      await fetch(url(`/api/sync/day?date=${seed.date}`), { headers: { cookie: jar.header() } }),
    );
    const row = day.rows.find((item: { taskId: string }) => item.taskId === seed.entry.taskId);
    expect(row?.exports[0]?.exportDurationSeconds).toBe(999);
  });

  it("answers 404 for another user's Task and 422 for a refused match", async () => {
    const alice = await seedAndLogin(dbUrl);
    const seed = await seedLinkedTask(alice.jar, alice.token, `status-${Date.now()}`);
    const remoteLogId = `status-log-${Date.now()}`;
    expect((await postLink(alice.jar, alice.token, linkBody(seed, { remoteLogId }))).status).toBe(
      200,
    );

    const duplicate = await postLink(alice.jar, alice.token, linkBody(seed, { remoteLogId }));
    expect(duplicate.status).toBe(422);
    expect((await duplicate.json())?.data?.messageKey).toBe('error.remoteExportAlreadyLinked');

    const bob = await seedAndLogin(dbUrl);
    const foreign = await postLink(
      bob.jar,
      bob.token,
      linkBody(seed, { remoteLogId: `bob-${Date.now()}` }),
    );
    expect(foreign.status).toBe(404);
  });

  it('removes provenance and entry links atomically and rejects foreign cleanup', async () => {
    const { jar, token } = await seedAndLogin(dbUrl);
    const seed = await seedLinkedTask(jar, token, `clean-${Date.now()}`);
    const linked = await postLink(
      jar,
      token,
      linkBody(seed, { remoteLogId: `clean-${Date.now()}` }),
    );
    const body = await linked.json();

    const cleaned = await deleteExport(jar, token, body.exportId);
    expect(cleaned.status).toBe(200);
    expect(await cleaned.json()).toEqual({ exportId: body.exportId, cleaned: true });

    const { db, sql } = createDatabaseClient(dbUrl, { max: 3 });
    try {
      const exports = await db
        .select()
        .from(remoteExports)
        .where(eq(remoteExports.id, body.exportId));
      const links = await db
        .select()
        .from(remoteExportEntries)
        .where(eq(remoteExportEntries.exportId, body.exportId));
      expect(exports).toHaveLength(0);
      expect(links).toHaveLength(0);
    } finally {
      await sql.end({ timeout: 5 });
    }

    const again = await deleteExport(jar, token, body.exportId);
    expect(again.status).toBe(404);

    const other = await seedAndLogin(dbUrl);
    const owned = await seedLinkedTask(other.jar, other.token, `foreign-${Date.now()}`);
    const ownedLink = await postLink(
      other.jar,
      other.token,
      linkBody(owned, { remoteLogId: `foreign-${Date.now()}` }),
    );
    const ownedBody = await ownedLink.json();
    const stolen = await deleteExport(jar, token, ownedBody.exportId);
    expect(stolen.status).toBe(404);
  });
});
