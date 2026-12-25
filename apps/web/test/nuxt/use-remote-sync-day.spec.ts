import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { ExtensionProtocolError } from '@osi/time-tracker-extension-protocol';
import { RemoteAdapterError } from '@osi/time-tracker-remote-trackers/contracts';
import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import { useRemoteSyncDay } from '../../app/composables/use-remote-sync-day';
import type {
  RemoteSyncConfigSurfaceDto,
  RemoteSyncDayDto,
  RemoteSyncDayRowDto,
} from '../../shared/types/remote-sync-day';
import { exportAttemptIdentity } from '../../app/utils/remote/export-attempts';
import type { ExportAttempt, ExportAttemptStore } from '../../app/utils/remote/export-attempts';
import { connectionFailures, FakeTracker } from '../support/fake-tracker';
import { installFakeTracker } from '../support/install-fake-tracker';
import { FakeRemoteSyncServer } from '../support/fake-remote-sync-server';

const DATE = '2026-03-15';

const openProject: RemoteSyncConfigSurfaceDto = {
  id: 'tracker-op',
  systemType: 'openproject',
  baseUrl: 'https://op.example.com',
  directBrowserAccess: true,
  roundingRule: 'up_15m',
};

const redmine: RemoteSyncConfigSurfaceDto = {
  id: 'tracker-rm',
  systemType: 'redmine',
  baseUrl: 'https://rm.example.com',
  directBrowserAccess: true,
  roundingRule: 'none',
};

/** A Task row linked to `remoteIssueId` in `config`, with one Time entry of `seconds`. */
function linkedRow(
  taskId: string,
  remoteIssueId: string,
  overrides: Partial<RemoteSyncDayRowDto> & { seconds?: number } = {},
): RemoteSyncDayRowDto {
  const { seconds = 50 * 60, ...rest } = overrides;
  const config = rest.config === undefined ? openProject : rest.config;
  return {
    taskId,
    taskName: `Task ${taskId}`,
    projectName: 'Project',
    trackerName: 'Client',
    remoteProjectId: null,
    remoteProjectTitle: null,
    totalSeconds: seconds,
    config,
    issueRef: config ? { trackerId: config.id, remoteIssueId, cachedTitle: 'Issue' } : null,
    entries: [
      {
        id: `entry-${taskId}`,
        startedAt: `${DATE}T10:00:00.000Z`,
        stoppedAt: `${DATE}T11:00:00.000Z`,
        durationSeconds: seconds,
        previouslyExported: false,
      },
    ],
    exports: [],
    ...rest,
  };
}

function day(rows: Array<RemoteSyncDayRowDto>, untitledTotalSeconds = 0): RemoteSyncDayDto {
  return { date: DATE, rows, untitledTotalSeconds };
}

function remoteLog(remoteLogId: string, remoteIssueId: string, comment: string | null = null) {
  return {
    remoteLogId,
    remoteIssueId,
    spentOn: DATE,
    durationSeconds: 3600,
    activityId: '1',
    activityName: 'Development',
    comment,
    remoteUserId: '7',
    remoteIssueTitle: null,
  } satisfies RemoteTimeLogDto;
}

function memoryExportAttempts(): ExportAttemptStore {
  const markers = new Map<string, ExportAttempt>();
  return {
    list: () => [...markers.values()],
    async transaction(update) {
      const next = structuredClone([...markers.values()]);
      const result = update(next);
      markers.clear();
      for (const marker of next) {
        markers.set(exportAttemptIdentity(marker), marker);
      }
      return result;
    },
  };
}

/**
 * Opens the day against a fake server and fake Trackers, and waits for every load. `reopen`
 * closes the session and opens the day again in the same browser: same server, Trackers and
 * Export attempt store. Setting `date` moves the session to another day.
 */
async function openDay(
  dayData: RemoteSyncDayDto,
  trackers: FakeTracker | Record<string, FakeTracker> = new FakeTracker(),
) {
  const server = new FakeRemoteSyncServer(dayData);
  const exportAttempts = memoryExportAttempts();
  const date = ref(dayData.date);
  installFakeTracker(trackers);
  // A scope per session, so the day's async data and watchers end with it.
  let scope = effectScope();
  onTestFinished(() => {
    scope.stop();
    clearNuxtData();
  });
  async function start() {
    const session = scope.run(() => useRemoteSyncDay({ date, server, exportAttempts }))!;
    await flushPromises();
    await flushPromises();
    return session;
  }
  const session = await start();
  async function reopen() {
    scope.stop();
    clearNuxtData();
    scope = effectScope();
    return await start();
  }
  return { server, session, exportAttempts, date, reopen };
}

function view(session: ReturnType<typeof useRemoteSyncDay>, taskId: string) {
  const found = session.rows.value.find((candidate) => candidate.row.taskId === taskId);
  if (!found) {
    throw new Error(`No row for Task ${taskId}`);
  }
  return found;
}

function runEntry(id: string | null, taskId: string | null, elapsed = 1800) {
  useState('timer-running-entry').value = id
    ? {
        id,
        taskId,
        taskName: 'Running',
        projectId: null,
        projectName: null,
        startedAt: `${DATE}T10:00:00.000Z`,
        stoppedAt: null,
      }
    : null;
  useState('timer-elapsed-seconds').value = id ? elapsed : 0;
}

function loseResult(tracker: FakeTracker) {
  tracker.failNext(
    'createTimeEntry',
    new ExtensionProtocolError('unknown-create', 'error.extensionUnknownCreate'),
  );
}

describe('Remote Sync day session', () => {
  describe('loading', () => {
    it('loads Activities once per Redmine Tracker and Remote logs once per Tracker', async () => {
      const tracker = new FakeTracker();
      const { session } = await openDay(
        day([
          linkedRow('a', '7', { config: redmine }),
          linkedRow('b', '8', { config: redmine }),
          linkedRow('c', '9', { config: redmine }),
        ]),
        tracker,
      );

      expect(tracker.callsOf('getActivityOptions')).toHaveLength(1);
      expect(tracker.callsOf('fetchTimeLogs').map((call) => call.args[0])).toEqual([
        { spentOn: DATE, workPackageIds: ['7', '8', '9'] },
      ]);
      expect(tracker.callsOf('getCurrentAccount')).toEqual([]);
      expect(session.rows.value.map((row) => row.state)).toEqual([
        'manageable',
        'manageable',
        'manageable',
      ]);
    });

    it('loads OpenProject Activities once per Remote issue and Remote logs once per Tracker', async () => {
      const op = new FakeTracker();
      const rm = new FakeTracker();
      await openDay(
        day([
          linkedRow('a', '7'),
          linkedRow('b', '7'),
          linkedRow('c', '8'),
          linkedRow('d', '20', { config: redmine }),
        ]),
        { [openProject.id]: op, [redmine.id]: rm },
      );

      expect(op.callsOf('getActivityOptions').map((call) => call.args[0])).toEqual(['7', '8']);
      expect(op.callsOf('fetchTimeLogs').map((call) => call.args[0])).toEqual([
        { spentOn: DATE, workPackageIds: ['7', '8'] },
      ]);
      expect(rm.callsOf('fetchTimeLogs')).toHaveLength(1);
      expect([...op.calls, ...rm.calls].map((call) => call.operation)).not.toContain(
        'getCurrentAccount',
      );
    });

    it('reads nothing for a Task linked in another Tracker than its Project’s and keeps it out of the export', async () => {
      const tracker = new FakeTracker();
      const { session } = await openDay(
        day([
          linkedRow('moved', '42', {
            issueRef: { trackerId: 'tracker-previous', remoteIssueId: '42', cachedTitle: 'Old' },
          }),
        ]),
        tracker,
      );

      expect(tracker.calls).toEqual([]);
      expect(view(session, 'moved')).toMatchObject({
        state: 'issue_in_other_tracker',
        kind: 'blocked',
        issueRef: null,
        exclusionReason: 'issueInOtherTracker',
      });
      expect(session.exportPlan.value.excluded).toEqual([
        { reason: 'issueInOtherTracker', count: 1 },
      ]);
    });

    it('shows a missing Browser extension on the row without falling back to Direct browser access', async () => {
      const tracker = new FakeTracker();
      tracker.extensionAvailable = false;
      const { session } = await openDay(
        day([linkedRow('ext', '1', { config: { ...openProject, directBrowserAccess: false } })]),
        tracker,
      );

      expect(tracker.calls).toEqual([]);
      expect(view(session, 'ext')).toMatchObject({
        state: 'activity_error',
        kind: 'blocked',
        activityFailureCovered: false,
      });
      expect(view(session, 'ext').activities.errorKey).toBe('error.extensionUnavailable');
    });

    it('excludes a row whose Tracker offers no Activity', async () => {
      const { session } = await openDay(
        day([linkedRow('empty', '1')]),
        new FakeTracker({ activities: [] }),
      );

      expect(view(session, 'empty')).toMatchObject({
        state: 'no_activity',
        kind: 'excluded',
        excluded: true,
        exclusionReason: 'noActivityAvailable',
      });
    });

    it('retries a shared Activity scope once and clears the error on every row sharing it', async () => {
      const tracker = new FakeTracker();
      tracker.failNext('getActivityOptions', new Error('down'));
      const { session } = await openDay(
        day([linkedRow('a', '7', { config: redmine }), linkedRow('b', '8', { config: redmine })]),
        tracker,
      );
      expect(session.rows.value.map((row) => row.state)).toEqual([
        'activity_error',
        'activity_error',
      ]);
      expect(session.exportBlock.value).toEqual({ reason: 'trackersUnreachable' });

      await session.retryActivities('a');

      expect(session.rows.value.map((row) => row.state)).toEqual(['manageable', 'manageable']);
      expect(tracker.callsOf('getActivityOptions')).toHaveLength(2);
    });

    it('leaves a Tracker that did not answer to the page alert, and its one retry reloads both loads', async () => {
      const tracker = new FakeTracker();
      tracker.failNext('getActivityOptions', new Error('down'));
      tracker.failNext('fetchTimeLogs', new Error('down'));
      const { session } = await openDay(day([linkedRow('down', '1', { seconds: 3600 })]), tracker);

      expect(session.inTrackerSummary.value.status).toBe('unavailable');
      expect(session.trackerOutage.value).toEqual({
        unanswered: ['Client'],
        activitiesToo: true,
        byReason: [],
        retryable: true,
      });
      // The alert tells it, so the row needs no mark of its own; its Export duration stays.
      expect(view(session, 'down')).toMatchObject({
        state: 'activity_error',
        kind: 'pending',
        activityFailureCovered: true,
        readOnlyToSend: true,
        shownToSendSeconds: 3600,
        toSendSeconds: 0,
      });

      session.retryFailedLoads();
      await flushPromises();

      expect(session.trackerOutage.value).toBeNull();
      expect(view(session, 'down').state).toBe('manageable');
      expect(tracker.callsOf('getActivityOptions')).toHaveLength(2);
      expect(tracker.callsOf('fetchTimeLogs')).toHaveLength(2);
    });

    it('groups failed Trackers by any other reason than not answering', async () => {
      const op = new FakeTracker();
      const rm = new FakeTracker();
      op.apiKey = null;
      rm.failNext('fetchTimeLogs', new Error('down'));
      const { session } = await openDay(
        day([
          linkedRow('a', '1', { trackerName: 'Alpha' }),
          linkedRow('b', '2', { trackerName: 'Beta', config: redmine }),
        ]),
        { [openProject.id]: op, [redmine.id]: rm },
      );

      expect(session.trackerOutage.value).toEqual({
        unanswered: ['Beta'],
        activitiesToo: false,
        byReason: [{ messageKey: 'error.remoteTrackerSecretRequired', trackers: ['Alpha'] }],
        retryable: true,
      });
    });
  });

  describe('rows', () => {
    it('rounds the Export duration and waits for an Activity before the row is Ready', async () => {
      const { session } = await openDay(day([linkedRow('a', '42')]));

      expect(view(session, 'a')).toMatchObject({
        state: 'manageable',
        kind: 'pending',
        awaitsActivity: true,
        trackedSeconds: 50 * 60,
        exportSeconds: 3600,
        deltaSeconds: 10 * 60,
        toSendInput: '1:00',
        exportable: false,
        exclusionReason: 'noActivityChosen',
      });
      expect(session.exportBlock.value).toEqual({ reason: 'needsActivity', count: 1 });
      expect(session.awaitingActivitySeconds.value).toBe(3600);
      expect(session.readyToSendSeconds.value).toBe(0);

      session.selectActivity('a', '1');

      expect(view(session, 'a')).toMatchObject({ kind: 'ready', exportable: true });
      expect(session.exportBlock.value).toBeNull();
      expect(session.readyToSendSeconds.value).toBe(3600);
    });

    it('shows a Sent row read-only with the last Export’s duration and its Activity', async () => {
      const { session } = await openDay(
        day([
          linkedRow('sent', '1', {
            seconds: 5400,
            exports: [
              {
                exportId: 'old',
                trackerId: openProject.id,
                remoteLogId: '8000',
                remoteIssueId: '1',
                exportDurationSeconds: 1800,
                requiredFieldValues: { activity: '1' },
                entryIds: [],
                createdAt: '2026-03-14T12:00:00.000Z',
              },
              {
                exportId: 'latest',
                trackerId: openProject.id,
                remoteLogId: '8001',
                remoteIssueId: '1',
                exportDurationSeconds: 3600,
                requiredFieldValues: { activity: '1' },
                entryIds: [],
                createdAt: '2026-03-15T12:00:00.000Z',
              },
            ],
          }),
        ]),
      );

      expect(view(session, 'sent')).toMatchObject({
        state: 'sent',
        kind: 'sent',
        canEdit: false,
        showEditors: false,
        toSendSeconds: 3600,
        deltaSeconds: -1800,
        selectedActivityId: '1',
        exclusionReason: null,
      });
      expect(session.exportBlock.value).toEqual({ reason: 'nothingReady' });
    });

    it('counts the Tasks left out of the export by reason, fixable ones first', async () => {
      const { session } = await openDay(
        day([
          linkedRow('going', '42'),
          linkedRow('no-activity', '43'),
          linkedRow('unlinked', '44', { issueRef: null }),
          linkedRow('local', '45', { trackerName: null, config: null }),
          linkedRow('no-project', '46', { projectName: null, trackerName: null, config: null }),
          // Its Tracker was deleted: fixable, unlike a local Project.
          linkedRow('deleted-tracker', '47', { trackerName: 'Gone', config: null }),
        ]),
      );
      session.selectActivity('going', '1');

      expect(session.exportPlan.value.excluded).toEqual([
        { reason: 'noActivityChosen', count: 1 },
        { reason: 'unlinked', count: 1 },
        { reason: 'noProject', count: 1 },
        { reason: 'noTracker', count: 1 },
        { reason: 'localProject', count: 1 },
      ]);
      expect(view(session, 'deleted-tracker').kind).toBe('blocked');
      expect(view(session, 'unlinked')).toMatchObject({ kind: 'pending', linkable: true });
      expect(view(session, 'local')).toMatchObject({ kind: 'excluded', linkable: false });
      expect(view(session, 'no-project').kind).toBe('blocked');
      expect(session.exportPlan.value.included).toEqual([
        {
          taskId: 'going',
          comment: 'Task going',
          toSendSeconds: 3600,
          trackerName: 'Client',
          issueId: '42',
          activityName: 'Development',
        },
      ]);
    });

    it('takes a typed Export duration on commit and falls back from text that is no duration', async () => {
      const { session } = await openDay(day([linkedRow('a', '42')]));
      session.selectActivity('a', '1');

      session.setExportDurationInput('a', '0:45');
      expect(view(session, 'a').exportSeconds).toBe(3600);
      session.commitExportDuration('a');
      expect(view(session, 'a')).toMatchObject({ exportSeconds: 45 * 60, toSendInput: '0:45' });

      session.setExportDurationInput('a', 'soon');
      session.commitExportDuration('a');
      expect(view(session, 'a')).toMatchObject({ exportSeconds: 45 * 60, toSendInput: '0:45' });

      session.setExportDurationInput('a', '2:00');
      session.cancelExportDurationInput('a');
      expect(view(session, 'a')).toMatchObject({ exportSeconds: 45 * 60, toSendInput: '0:45' });

      session.setExportDurationInput('a', '0:00');
      session.commitExportDuration('a');
      expect(view(session, 'a')).toMatchObject({
        exportable: false,
        toSendSeconds: 0,
        exclusionReason: 'zeroDuration',
      });
      expect(session.exportBlock.value).toEqual({ reason: 'nothingReady' });
    });

    it('defaults the Export comment to the latest Remote log comment, until the user edits it', async () => {
      const tracker = new FakeTracker({
        logs: [remoteLog('1', '42', '  '), remoteLog('2', '42', 'Reviewed work')],
      });
      const release = tracker.hold('fetchTimeLogs');
      const { session } = await openDay(day([linkedRow('a', '42'), linkedRow('b', '43')]), tracker);
      expect(view(session, 'a').comment).toBe('Task a');

      release();
      await flushPromises();
      expect(view(session, 'a').comment).toBe('Reviewed work');
      expect(view(session, 'b').comment).toBe('Task b');

      session.setComment('a', 'My own words');
      await session.retryRemoteLogs('a');
      expect(view(session, 'a').comment).toBe('My own words');
    });

    it('opens another day without the edits made on this one', async () => {
      const { server, session, date } = await openDay(day([linkedRow('a', '42')]));
      session.selectActivity('a', '1');
      session.setComment('a', 'Edited');
      session.setExportDurationInput('a', '2:00');
      session.commitExportDuration('a');
      expect(view(session, 'a')).toMatchObject({
        selectedActivityId: '1',
        comment: 'Edited',
        exportSeconds: 7200,
      });

      // The same Task was worked on the next day too.
      server.day = { ...server.day, date: '2026-03-16' };
      date.value = '2026-03-16';
      await flushPromises();
      await flushPromises();

      expect(view(session, 'a')).toMatchObject({
        selectedActivityId: undefined,
        awaitsActivity: true,
        comment: 'Task a',
        exportSeconds: 3600,
        toSendInput: '1:00',
      });
    });

    it('adds up the day without counting blocked and untitled time for export', async () => {
      const { session } = await openDay(
        day(
          [
            linkedRow('ready', '1', { seconds: 3600 }),
            linkedRow('local', '2', { seconds: 600, trackerName: null, config: null }),
          ],
          300,
        ),
      );
      session.selectActivity('ready', '1');

      expect(session.dayTotal.value).toBe(3600 + 600 + 300);
      expect(session.untitledSeconds.value).toBe(300);
      expect(session.inTrackerSummary.value).toEqual({
        status: 'ready',
        logsSeconds: 0,
        toSendSeconds: 3600,
        totalSeconds: 3600,
      });
    });
  });

  describe('running Time entry', () => {
    afterEach(() => runEntry(null, null));

    it('adds the running Time entry of the day to the day total', async () => {
      runEntry('running', 'local');
      const { session } = await openDay(
        day([linkedRow('local', '1', { seconds: 3600, trackerName: null, config: null })]),
      );

      expect(session.runningInDay.value).toBe(true);
      expect(session.completedSeconds.value).toBe(3600);
      expect(session.runningSeconds.value).toBe(1800);
      expect(session.dayTotal.value).toBe(5400);
    });

    it('counts a running untitled Time entry live, not also in the day’s untitled time', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${DATE}T10:20:00.000Z`) });
      onTestFinished(() => void vi.useRealTimers());
      runEntry('running', null, 1200);
      // The server counted the entry's first 20 minutes, up to its answer, as untitled time.
      const { session } = await openDay(day([], 300 + 1200));

      expect(session.untitledSeconds.value).toBe(300);
      expect(session.dayTotal.value).toBe(300 + 1200);
    });

    it('keeps the day total while the day reloads after its running Time entry stops', async () => {
      runEntry('running', 'local');
      const { server, session } = await openDay(
        day([linkedRow('local', '1', { seconds: 3600, trackerName: null, config: null })]),
      );
      const release = server.hold('loadDay');
      server.day.rows[0]!.entries.push({
        id: 'running',
        startedAt: `${DATE}T10:00:00.000Z`,
        stoppedAt: `${DATE}T10:30:00.000Z`,
        durationSeconds: 1800,
        previouslyExported: false,
      });

      runEntry(null, null);
      await flushPromises();
      expect(session.dayTotal.value).toBe(5400);

      release();
      await flushPromises();
      expect(session.dayTotal.value).toBe(5400);
      expect(view(session, 'local').trackedSeconds).toBe(5400);
      expect(server.callsTo('loadDay')).toHaveLength(2);
    });
  });

  describe('Export', () => {
    it('sends one Remote log per Ready row, records it, and reloads the day and its Remote logs', async () => {
      const tracker = new FakeTracker();
      const { server, session } = await openDay(
        day([linkedRow('a', '42'), linkedRow('b', '43', { seconds: 3600 })]),
        tracker,
      );
      session.selectActivity('a', '1');
      session.selectActivity('b', '1');
      session.setComment('b', 'Reviewed');
      const before = tracker.calls.length;

      expect(await session.exportReady()).toEqual({ allSucceeded: true });

      expect(tracker.callsOf('createTimeEntry').map((call) => call.args[0])).toEqual([
        {
          remoteIssueId: '42',
          spentOn: DATE,
          durationSeconds: 3600,
          activityId: '1',
          comment: 'Task a',
        },
        {
          remoteIssueId: '43',
          spentOn: DATE,
          durationSeconds: 3600,
          activityId: '1',
          comment: 'Reviewed',
        },
      ]);
      expect(server.callsTo('finalizeExport').map((call) => call.body)).toEqual([
        expect.objectContaining({ taskId: 'a', remoteLogId: '9001', entryIds: ['entry-a'] }),
        expect.objectContaining({ taskId: 'b', remoteLogId: '9002', entryIds: ['entry-b'] }),
      ]);
      // Each finalized Task reloads its Tracker's Remote logs; nothing else reaches the Tracker.
      expect(tracker.calls.slice(before).map((call) => call.operation)).toEqual([
        'createTimeEntry',
        'fetchTimeLogs',
        'createTimeEntry',
        'fetchTimeLogs',
      ]);
      expect(server.callsTo('loadDay')).toHaveLength(2);
      expect(session.rows.value.map((row) => row.state)).toEqual(['sent', 'sent']);
      expect(session.inTrackerSummary.value).toMatchObject({ status: 'ready', logsSeconds: 7200 });
      expect(session.exportProgress.value).toEqual({ a: 'done', b: 'done' });
    });

    it('reports each Task’s outcome when one Remote log is refused', async () => {
      const tracker = new FakeTracker();
      tracker.failNext('createTimeEntry', new RemoteAdapterError('error.remoteTrackerForbidden'));
      const { session } = await openDay(day([linkedRow('a', '42'), linkedRow('b', '43')]), tracker);
      session.selectActivity('a', '1');
      session.selectActivity('b', '1');

      expect(await session.exportReady()).toEqual({ allSucceeded: false });

      expect(session.exportProgress.value).toEqual({ a: 'failed', b: 'done' });
      expect(session.exportOutcomes.value.a).toMatchObject({
        status: 'remote_failure',
        messageKey: 'error.remoteTrackerForbidden',
      });
      expect(session.rows.value.map((row) => row.state)).toEqual(['manageable', 'sent']);
    });

    it('does nothing when no row is ready', async () => {
      const tracker = new FakeTracker();
      const { server, session } = await openDay(day([linkedRow('a', '42')]), tracker);

      expect(await session.exportReady()).toBeNull();
      expect(tracker.callsOf('createTimeEntry')).toEqual([]);
      expect(server.callsTo('finalizeExport')).toEqual([]);
    });
  });

  describe('Unverified Export', () => {
    it('leaves a row whose Export result was lost Unverified, also after the day reopens', async () => {
      const tracker = new FakeTracker();
      loseResult(tracker);
      const { server, session, reopen } = await openDay(day([linkedRow('a', '42')]), tracker);
      session.selectActivity('a', '1');

      expect(await session.exportReady()).toEqual({ allSucceeded: false });

      const unverified = {
        state: 'manageable',
        exportRecovery: { status: 'unverified' },
        kind: 'blocked',
        exportable: false,
        exclusionReason: 'needsAttention',
      };
      expect(view(session, 'a')).toMatchObject(unverified);
      expect(session.exportBlock.value).toEqual({ reason: 'nothingReady' });
      expect(session.exportPlan.value.excluded).toEqual([{ reason: 'needsAttention', count: 1 }]);

      const reopened = await reopen();
      expect(view(reopened, 'a')).toMatchObject(unverified);
      expect(tracker.callsOf('createTimeEntry')).toHaveLength(1);
      expect(server.callsTo('finalizeExport')).toEqual([]);
    });

    it('exports an Unverified Export again as a new Export, then the row is Sent', async () => {
      const tracker = new FakeTracker();
      loseResult(tracker);
      const { server, session, exportAttempts } = await openDay(
        day([linkedRow('a', '42')]),
        tracker,
      );
      session.selectActivity('a', '1');
      await session.exportReady();
      expect(view(session, 'a')).toMatchObject({ selectedActivityId: '1', canExportAgain: true });

      expect(await session.exportAgain('a')).toEqual({ ok: true });

      expect(tracker.callsOf('createTimeEntry')).toHaveLength(2);
      const [finalized] = server.callsTo('finalizeExport').map((call) => call.body);
      expect(finalized).toMatchObject({ taskId: 'a', remoteLogId: '9001' });
      expect(finalized?.exportRequestKey).toMatch(/^er2\|/);
      expect(view(session, 'a')).toMatchObject({ state: 'sent', exportRecovery: null });
      expect(exportAttempts.list()).toEqual([]);
    });

    it('keeps the row Unverified when exporting again fails', async () => {
      const tracker = new FakeTracker();
      loseResult(tracker);
      const { session } = await openDay(day([linkedRow('a', '42')]), tracker);
      session.selectActivity('a', '1');
      await session.exportReady();
      tracker.failNext('createTimeEntry', new RemoteAdapterError('error.remoteTrackerForbidden'));

      expect(await session.exportAgain('a')).toEqual({
        ok: false,
        messageKey: 'error.remoteTrackerForbidden',
      });
      expect(view(session, 'a').exportRecovery).toEqual({ status: 'unverified' });
    });

    it('settles an Unverified Export by matching its Remote log', async () => {
      const tracker = new FakeTracker();
      loseResult(tracker);
      const { session, exportAttempts } = await openDay(day([linkedRow('a', '42')]), tracker);
      session.selectActivity('a', '1');
      await session.exportReady();
      // The lost Export did create its Remote log; it shows among the day's Remote logs.
      tracker.logs.push(remoteLog('77', '42'));

      expect(await session.matchRemoteLog('a', remoteLog('77', '42'))).toEqual({ ok: true });

      expect(view(session, 'a')).toMatchObject({ state: 'sent', exportRecovery: null });
      expect(exportAttempts.list()).toEqual([]);
    });

    it('forgets an Unverified Export once its day is Sent by another route', async () => {
      const tracker = new FakeTracker();
      loseResult(tracker);
      const { server, session, exportAttempts, reopen } = await openDay(
        day([linkedRow('a', '42')]),
        tracker,
      );
      session.selectActivity('a', '1');
      await session.exportReady();
      // Import (or another browser) recorded the day meanwhile.
      await server.linkRemoteLog({
        taskId: 'a',
        trackerId: openProject.id,
        localDate: DATE,
        spentOn: DATE,
        remoteIssueId: '42',
        remoteLogId: '77',
        exportDurationSeconds: 3600,
        requiredFieldValues: {},
      });

      const reopened = await reopen();

      expect(view(reopened, 'a')).toMatchObject({ state: 'sent', exportRecovery: null });
      expect(exportAttempts.list()).toEqual([]);
    });

    it('saves the Export record of a known Remote log id when the day opens again, with no Tracker call', async () => {
      const tracker = new FakeTracker();
      const { server, session, exportAttempts, reopen } = await openDay(
        day([linkedRow('a', '42')]),
        tracker,
      );
      server.failNext('finalizeExport', new Error('offline'));
      session.selectActivity('a', '1');

      expect(await session.exportReady()).toEqual({ allSucceeded: false });
      expect(view(session, 'a')).toMatchObject({
        exportRecovery: { status: 'unsaved', remoteLogId: '9001' },
        kind: 'blocked',
        showEditors: false,
        exportable: false,
      });
      const trackerCalls = tracker.calls.length;

      const reopened = await reopen();

      expect(tracker.calls.slice(trackerCalls).map((call) => call.operation)).not.toContain(
        'createTimeEntry',
      );
      expect(server.callsTo('finalizeExport').map((call) => call.body.remoteLogId)).toEqual([
        '9001',
        '9001',
      ]);
      expect(view(reopened, 'a')).toMatchObject({ state: 'sent', exportRecovery: null });
      expect(exportAttempts.list()).toEqual([]);
    });

    it('offers Retry when saving the known Remote log id fails again on opening the day', async () => {
      const tracker = new FakeTracker();
      const { server, session, reopen } = await openDay(day([linkedRow('a', '42')]), tracker);
      server.failNext('finalizeExport', new Error('offline'));
      session.selectActivity('a', '1');
      await session.exportReady();

      server.failNext('finalizeExport', new Error('offline'));
      const reopened = await reopen();
      expect(view(reopened, 'a').exportRecovery).toEqual({
        status: 'unsaved',
        remoteLogId: '9001',
      });

      expect(await reopened.retryExportRecord('a')).toEqual({ ok: true });
      expect(tracker.callsOf('createTimeEntry')).toHaveLength(1);
      expect(server.callsTo('finalizeExport')).toHaveLength(3);
      expect(view(reopened, 'a')).toMatchObject({ state: 'sent', exportRecovery: null });
    });
  });

  describe('Remote issues and Remote logs', () => {
    it('links the day’s Time entries to a Remote issue and loads the linked row', async () => {
      const tracker = new FakeTracker();
      const { server, session } = await openDay(
        day([linkedRow('unlinked', '9', { issueRef: null })]),
        tracker,
      );
      expect(tracker.calls).toEqual([]);

      expect(
        await session.linkIssue('unlinked', { remoteIssueId: '9', cachedTitle: 'Stub Issue' }),
      ).toEqual({ ok: true });
      await flushPromises();

      expect(server.callsTo('reassignEntries').map((call) => call.body)).toEqual([
        { ids: ['entry-unlinked'], remoteIssueId: '9', cachedTitle: 'Stub Issue' },
      ]);
      expect(view(session, 'linked-9')).toMatchObject({
        state: 'manageable',
        awaitsActivity: true,
      });
      expect(tracker.callsOf('getActivityOptions')).toHaveLength(1);
    });

    it('returns the reason when linking a Remote issue fails', async () => {
      const { server, session } = await openDay(day([linkedRow('u', '9', { issueRef: null })]));
      server.failNext(
        'reassignEntries',
        Object.assign(new Error('Not found'), {
          data: { data: { messageKey: 'error.taskNotFound' } },
        }),
      );

      expect(await session.linkIssue('u', { remoteIssueId: '9', cachedTitle: 'Issue' })).toEqual({
        ok: false,
        messageKey: 'error.taskNotFound',
      });
    });

    it('matches a Remote log found in the Tracker, so the row is Sent', async () => {
      const tracker = new FakeTracker({ logs: [remoteLog('11', '42')] });
      const { server, session } = await openDay(day([linkedRow('a', '42')]), tracker);
      const [log] = view(session, 'a').remoteLogs.logs;

      expect(await session.matchRemoteLog('a', log!)).toEqual({ ok: true });

      expect(server.callsTo('linkRemoteLog').map((call) => call.body)).toEqual([
        {
          taskId: 'a',
          trackerId: openProject.id,
          localDate: DATE,
          spentOn: DATE,
          remoteIssueId: '42',
          remoteLogId: '11',
          exportDurationSeconds: 3600,
          requiredFieldValues: { activity: '1' },
        },
      ]);
      expect(view(session, 'a').state).toBe('sent');
      expect(tracker.callsOf('fetchTimeLogs')).toHaveLength(2);
      expect(session.reconciling.value).toBe(false);
    });

    it('keeps the row as it was when the server refuses the matched Remote log', async () => {
      const tracker = new FakeTracker({ logs: [remoteLog('11', '42')] });
      const { server, session } = await openDay(day([linkedRow('a', '42')]), tracker);
      server.failNext(
        'linkRemoteLog',
        Object.assign(new Error('Unprocessable'), {
          data: { data: { messageKey: 'error.remoteExportAlreadyLinked' } },
        }),
      );

      expect(await session.matchRemoteLog('a', remoteLog('11', '42'))).toEqual({
        ok: false,
        messageKey: 'error.remoteExportAlreadyLinked',
      });
      expect(view(session, 'a').state).toBe('manageable');
      expect(session.reconciling.value).toBe(false);
    });

    it('deletes a Remote log in the Tracker and then its Export record', async () => {
      const tracker = new FakeTracker({ logs: [remoteLog('11', '42')] });
      const { server, session } = await openDay(day([linkedRow('a', '42')]), tracker);
      await session.matchRemoteLog('a', remoteLog('11', '42'));
      const exportId = view(session, 'a').row.exports[0]!.exportId;

      expect(await session.deleteRemoteLog('a', '11', exportId)).toEqual({ ok: true });

      expect(tracker.callsOf('deleteTimeEntry').map((call) => call.args)).toEqual([['11']]);
      expect(server.callsTo('deleteExport').map((call) => call.body)).toEqual([exportId]);
      expect(view(session, 'a').state).toBe('manageable');
      expect(view(session, 'a').remoteLogs.logs).toEqual([]);
    });

    it.each([
      {
        name: 'the Tracker refuses to delete its Remote log',
        arrange: (tracker: FakeTracker) =>
          tracker.failNext(
            'deleteTimeEntry',
            new RemoteAdapterError('error.remoteTrackerForbidden'),
          ),
        messageKey: 'error.remoteTrackerForbidden',
      },
      ...connectionFailures,
    ])('keeps the Export record when $name', async ({ arrange, messageKey }) => {
      const tracker = new FakeTracker({ logs: [remoteLog('11', '42')] });
      const { server, session } = await openDay(
        day([linkedRow('a', '42', { config: { ...openProject, directBrowserAccess: false } })]),
        tracker,
      );
      await session.matchRemoteLog('a', remoteLog('11', '42'));
      arrange(tracker);

      expect(await session.deleteRemoteLog('a', '11', 'export-1')).toEqual({
        ok: false,
        messageKey,
      });
      expect(server.callsTo('deleteExport')).toEqual([]);
      expect(view(session, 'a').state).toBe('sent');
      expect(session.reconciling.value).toBe(false);
    });
  });
});
