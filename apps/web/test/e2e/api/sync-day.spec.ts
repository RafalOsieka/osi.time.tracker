import { expect, it } from 'vitest';
import { url } from '../helpers/url';
import { CookieJar, patchTimezone } from '../helpers/auth';
import { seedAndLogin } from '../helpers/session';
import { createProject, createTracker } from '../helpers/http';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { setupServer } from '../harness/setup-server';
import type { JsonObject } from '@osi/time-tracker-remote-trackers/contracts';

const describeSyncDay = requireDocker();

async function createEntry(jar: CookieJar, token: string, body: JsonObject): Promise<Response> {
  return fetch(url('/api/time-entries'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'csrf-token': token, cookie: jar.header() },
    body: JSON.stringify(body),
  });
}

async function setTimezone(jar: CookieJar, token: string, timezone: string): Promise<void> {
  await patchTimezone(jar, token, timezone);
}

async function getDay(jar: CookieJar, date: string): Promise<Response> {
  return fetch(url(`/api/sync/day?date=${encodeURIComponent(date)}`), {
    headers: { cookie: jar.header() },
  });
}

describeSyncDay('sync day-review API integration', async () => {
  const dbUrl = await provisionDatabase();
  await setupServer({ databaseUrl: dbUrl });

  it('returns the authenticated user’s day', async () => {
    const { jar, token } = await seedAndLogin(dbUrl);
    await setTimezone(jar, token, 'UTC');
    const tracker = await createTracker(jar, token, 'Sync Client ' + Date.now(), {
      systemType: 'openproject',
      baseUrl: 'https://op.example.com',
      directBrowserAccess: true,
      roundingRule: 'none',
    });
    const project = await createProject(jar, token, 'Sync Project ' + Date.now(), tracker.id);

    const date = '2026-03-15';
    const entry = await (
      await createEntry(jar, token, {
        title: 'Wired Task',
        projectId: project.id,
        startedAt: `${date}T10:00:00.000Z`,
        stoppedAt: `${date}T10:30:00.000Z`,
      })
    ).json();

    const res = await getDay(jar, date);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.date).toBe(date);
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0].config.id).toBe(tracker.id);
    expect(body.rows[0].entries.map((e: { id: string }) => e.id)).toEqual([entry.id]);
  });

  it('does not include another user data (foreign-user isolation)', async () => {
    const alice = await seedAndLogin(dbUrl);
    const bob = await seedAndLogin(dbUrl);
    await setTimezone(bob.jar, bob.token, 'UTC');

    const date = '2026-03-16';
    const startedAt = `${date}T09:00:00.000Z`;
    const stoppedAt = `${date}T09:15:00.000Z`;
    await createEntry(bob.jar, bob.token, { title: 'Bob Only', startedAt, stoppedAt });

    const res = await getDay(alice.jar, date);
    const body = await res.json();
    expect(body.rows.find((r: { taskName: string }) => r.taskName === 'Bob Only')).toBeUndefined();
  });

  it('rejects an invalid or missing date with 422', async () => {
    const { jar } = await seedAndLogin(dbUrl);

    const missing = await fetch(url('/api/sync/day'), { headers: { cookie: jar.header() } });
    expect(missing.status).toBe(422);
    expect((await missing.json())?.data?.messageKey).toBe('error.remoteSyncDateRequired');

    const invalid = await getDay(jar, 'not-a-date');
    expect(invalid.status).toBe(422);
    expect((await invalid.json())?.data?.messageKey).toBe('error.remoteSyncDateInvalid');
  });

  it('requires authentication', async () => {
    const anonJar = new CookieJar();
    const res = await getDay(anonJar, '2026-03-15');
    expect(res.status).toBe(401);
  });
});
