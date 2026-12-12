import { expect, it } from 'vitest';
import type { DashboardDto } from '../../../shared/types/dashboard';
import { patchTimezone } from '../helpers/auth';
import { startEntry } from '../helpers/http';
import { zoneAwayFromMidnight } from '../helpers/fixtures';
import { seedAndLogin } from '../helpers/session';
import { url } from '../helpers/url';
import { requireDocker } from '../harness/guards';
import { provisionDatabase } from '../harness/database';
import { setupServer } from '../harness/setup-server';

const describeDashboard = requireDocker();

// The Dashboard's rules are tested at its module (test/e2e/db/dashboard.spec.ts); this pins the
// route's wiring.
describeDashboard('dashboard API', async () => {
  const dbUrl = await provisionDatabase();
  await setupServer({ databaseUrl: dbUrl });

  it('returns 401 when unauthenticated', async () => {
    const res = await fetch(url('/api/dashboard'));
    expect(res.status).toBe(401);
  });

  // Each invalid query is unit-tested against dashboardQuerySchema; this pins the 422 wiring.
  it('returns 422 with the message key for an invalid date', async () => {
    const { jar } = await seedAndLogin(dbUrl);
    const res = await fetch(url('/api/dashboard?date=2026-02-30'), {
      headers: { cookie: jar.header() },
    });
    expect(res.status).toBe(422);
    expect((await res.json()).data).toEqual({ messageKey: 'error.dashboardDateInvalid' });
  });

  it("answers the asked period of the user's own time, as of now in their timezone", async () => {
    const { timezone, offset, today } = zoneAwayFromMidnight();
    const user = await seedAndLogin(dbUrl);
    await patchTimezone(user.jar, user.token, timezone);
    const logged = await startEntry(user.jar, user.token, {
      title: 'Work',
      startedAt: `${today}T00:30:00${offset}`,
      stoppedAt: `${today}T01:30:00${offset}`,
    });
    expect(logged.status).toBe(200);

    const res = await fetch(url('/api/dashboard?period=week'), {
      headers: { cookie: user.jar.header() },
    });
    expect(res.status).toBe(200);
    const body: DashboardDto = await res.json();
    expect(body).toMatchObject({ today, timezone, period: { kind: 'week' } });
    expect(body.summary).toEqual({ totalSeconds: 3600, daysWithEntries: 1, averageSeconds: 3600 });
  });
});
