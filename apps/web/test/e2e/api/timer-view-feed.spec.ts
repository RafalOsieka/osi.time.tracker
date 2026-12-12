import { expect, it } from 'vitest';
import { url } from '../helpers/url';
import type { CookieJar } from '../helpers/auth';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { seedAndLogin } from '../helpers/session';
import { setupServer } from '../harness/setup-server';

const describeFeed = requireDocker();

type FeedEntry = { id: string; startedAt: string };
type FeedPage = { entries: FeedEntry[]; hasMore: boolean; nextBefore: string | null };

describeFeed('timer view feed API', async () => {
  const databaseUrl = await provisionDatabase();
  await setupServer({ databaseUrl });

  async function createEntry(
    jar: CookieJar,
    csrfToken: string,
    body: { title?: string; startedAt: string; stoppedAt: string },
  ) {
    const res = await fetch(url('/api/time-entries'), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'csrf-token': csrfToken,
        cookie: jar.header(),
      },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(200);
    const created: FeedEntry = await res.json();
    return created;
  }

  async function getFeed(jar: CookieJar, query: { before?: string; from?: string } = {}) {
    const res = await requestFeed(jar, query);
    expect(res.status).toBe(200);
    const page: FeedPage = await res.json();
    return page;
  }

  function requestFeed(jar: CookieJar, query: { before?: string; from?: string }) {
    const params = new URLSearchParams(query).toString();
    const path = params ? `/api/time-entries/feed?${params}` : '/api/time-entries/feed';
    return fetch(url(path), { headers: { cookie: jar.header() } });
  }

  const DAY_MS = 24 * 60 * 60 * 1000;

  /** Stopped entry spanning 30 minutes starting `daysAgo` days before now. */
  function entryWindow(daysAgo: number) {
    const startedAt = new Date(Date.now() - daysAgo * DAY_MS);
    const stoppedAt = new Date(startedAt.getTime() + 30 * 60 * 1000);
    return { startedAt: startedAt.toISOString(), stoppedAt: stoppedAt.toISOString() };
  }

  /** UTC day start (the seeded user has no stored timezone) of an ISO instant. */
  function utcDayStart(iso: string) {
    return `${iso.slice(0, 10)}T00:00:00Z`;
  }

  // Paging rules are covered by the readTimerViewFeed e2e-db spec; this checks the wiring.
  it("serves the session user's feed in each query mode", async () => {
    const { jar, token } = await seedAndLogin(databaseUrl);
    const other = await seedAndLogin(databaseUrl);
    const recent = await createEntry(jar, token, { title: 'Recent', ...entryWindow(1) });
    const older = await createEntry(jar, token, { title: 'Older', ...entryWindow(3) });
    await createEntry(other.jar, other.token, { title: 'Other user', ...entryWindow(1) });

    expect(await getFeed(jar)).toEqual({
      entries: [
        expect.objectContaining({ id: recent.id }),
        expect.objectContaining({ id: older.id }),
      ],
      hasMore: false,
      nextBefore: null,
    });

    const before = utcDayStart(recent.startedAt);
    expect(await getFeed(jar, { before })).toEqual({
      entries: [expect.objectContaining({ id: older.id })],
      hasMore: false,
      nextBefore: null,
    });
    expect(await getFeed(jar, { from: before })).toEqual({
      entries: [expect.objectContaining({ id: recent.id })],
      hasMore: true,
      nextBefore: before,
    });
  });

  it('rejects unauthenticated and malformed cursor requests', async () => {
    const { jar } = await seedAndLogin(databaseUrl);
    expect((await fetch(url('/api/time-entries/feed'))).status).toBe(401);
    expect((await requestFeed(jar, { before: 'not-an-instant' })).status).toBe(422);
  });

  it('rejects before and from together, and a malformed from', async () => {
    const { jar } = await seedAndLogin(databaseUrl);
    const instant = new Date().toISOString();

    const both = await requestFeed(jar, { before: instant, from: instant });
    expect(both.status).toBe(422);
    expect((await both.json()).data).toMatchObject({
      messageKey: 'error.timeEntryFeedCursorConflict',
    });

    const malformed = await requestFeed(jar, { from: '2024-06-01' });
    expect(malformed.status).toBe(422);
    expect((await malformed.json()).data).toMatchObject({
      messageKey: 'error.timeEntryRangeInvalid',
    });
  });
});
