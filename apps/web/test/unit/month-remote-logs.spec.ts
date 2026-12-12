import { describe, expect, it } from 'vitest';
import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import { loadMonthRemoteLogs } from '../../app/utils/remote/month-remote-logs';
import { createTrackerConnection } from '../../app/utils/remote/tracker-connection';
import type { TrackerDto } from '../../shared/types/tracker';
import { FakeTracker, connectionFailures, fakeTrackerRoutes } from '../support/fake-tracker';

const openProject: TrackerDto = {
  id: 'op',
  name: 'OpenProject',
  systemType: 'openproject',
  baseUrl: 'https://op.example',
  directBrowserAccess: true,
  roundingRule: 'none',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const redmine: TrackerDto = {
  ...openProject,
  id: 'rm',
  name: 'Redmine',
  systemType: 'redmine',
  baseUrl: 'https://rm.example',
  directBrowserAccess: false,
};

function log(remoteLogId: string, spentOn: string): RemoteTimeLogDto {
  return {
    remoteLogId,
    remoteIssueId: '10',
    spentOn,
    durationSeconds: 1800,
    activityId: null,
    activityName: null,
    comment: null,
    remoteUserId: null,
    remoteIssueTitle: null,
  };
}

const trackers = [openProject, redmine];

function setup() {
  const fakes = { [openProject.id]: new FakeTracker(), [redmine.id]: new FakeTracker() };
  const connection = createTrackerConnection(fakeTrackerRoutes(fakes));
  return { op: fakes[openProject.id]!, rm: fakes[redmine.id]!, connection };
}

describe('loadMonthRemoteLogs', () => {
  it("loads each Tracker's Remote logs of the month with one range fetch per Tracker", async () => {
    const { op, rm, connection } = setup();
    op.logs = [log('1', '2026-08-31'), log('2', '2026-09-01'), log('3', '2026-09-30')];
    rm.logs = [log('4', '2026-09-15'), log('5', '2026-10-01')];

    const result = await loadMonthRemoteLogs(connection, '2026-09', ['op', 'rm'], trackers);

    expect(result).toEqual({
      op: { status: 'ok', logs: [log('2', '2026-09-01'), log('3', '2026-09-30')] },
      rm: { status: 'ok', logs: [log('4', '2026-09-15')] },
    });
    for (const fake of [op, rm]) {
      expect(fake.calls).toEqual([
        { operation: 'fetchTimeLogsInRange', args: [{ from: '2026-09-01', to: '2026-09-30' }] },
      ]);
    }
  });

  it.each(connectionFailures)(
    'fails only the Tracker with $name, with the connection error',
    async ({ arrange, messageKey }) => {
      const { op, rm, connection } = setup();
      rm.logs = [log('4', '2026-09-15')];
      op.logs = [log('2', '2026-09-01')];
      arrange(rm);

      const result = await loadMonthRemoteLogs(connection, '2026-09', ['op', 'rm'], trackers);

      expect(result).toEqual({
        op: { status: 'ok', logs: [log('2', '2026-09-01')] },
        rm: { status: 'error', errorKey: messageKey },
      });
      expect(rm.calls).toEqual([]);
    },
  );

  it('fails only the Tracker whose fetch fails', async () => {
    const { op, rm, connection } = setup();
    op.failNext('fetchTimeLogsInRange', new Error('network down'));
    rm.logs = [log('4', '2026-09-15')];

    const result = await loadMonthRemoteLogs(connection, '2026-09', ['op', 'rm'], trackers);

    expect(result).toEqual({
      op: { status: 'error', errorKey: 'error.remoteTimeLogsFetchFailed' },
      rm: { status: 'ok', logs: [log('4', '2026-09-15')] },
    });
  });

  it('fails a Tracker it does not know without calling any Tracker', async () => {
    const { op, rm, connection } = setup();

    const result = await loadMonthRemoteLogs(connection, '2026-09', ['gone'], trackers);

    expect(result).toEqual({
      gone: { status: 'error', errorKey: 'error.remoteTimeLogsFetchFailed' },
    });
    expect([...op.calls, ...rm.calls]).toEqual([]);
  });
});
