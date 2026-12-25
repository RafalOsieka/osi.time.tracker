import { describe, expect, it, vi } from 'vitest';
import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import { useRemoteLogImport } from '../../app/composables/use-remote-log-import';
import type { TrackerDto } from '../../shared/types/tracker';
import type { ProjectDto } from '../../shared/types/project';
import { importRemoteLogSchema } from '../../shared/types/remote-log-import';
import type { ImportRemoteLogsResultDto } from '../../shared/types/remote-log-import';
import { FakeTracker, connectionFailures } from '../support/fake-tracker';
import { installFakeTracker } from '../support/install-fake-tracker';

const config: TrackerDto = {
  id: 'cfg-1',
  name: 'Tracker 1',
  systemType: 'openproject',
  baseUrl: 'https://op.example.com',
  directBrowserAccess: true,
  roundingRule: 'none',
  createdAt: '',
  updatedAt: '',
};

const project: ProjectDto = {
  id: 'proj-1',
  name: 'Project 1',
  trackerId: config.id,
  trackerName: config.name,
  trackerSystemType: config.systemType,
  remoteProjectId: 'R1',
  remoteProjectTitle: 'Remote Project',
  recentTrackedSeconds: 0,
  createdAt: '',
};

/** Installs a fake Tracker holding `logs` and the catalog with the Project's remote project. */
function trackerWith(logs: Array<RemoteTimeLogDto>): FakeTracker {
  const tracker = new FakeTracker({
    projects: [{ remoteProjectId: 'R1', title: 'Remote Project' }],
    logs,
  });
  installFakeTracker(tracker);
  return tracker;
}

function log(remoteLogId: string, overrides: Partial<RemoteTimeLogDto> = {}): RemoteTimeLogDto {
  return {
    remoteLogId,
    remoteIssueId: '42',
    spentOn: '2026-04-15',
    durationSeconds: 3600,
    activityId: '1',
    activityName: 'Dev',
    comment: 'Task',
    remoteUserId: '7',
    remoteProjectId: 'R1',
    remoteIssueTitle: null,
    ...overrides,
  };
}

/** A stand-in for the server: computes wouldImport/imported and skippedExisting from a known-id set. */
function makeImportLogs(alreadyImportedIds: Set<string> = new Set()) {
  return vi.fn(
    async (body: {
      dryRun: boolean;
      groups: Array<{ projectId: string; logs: Array<{ remoteLogId: string }> }>;
    }): Promise<ImportRemoteLogsResultDto> => {
      const projects = body.groups.map((group) => {
        const skippedExisting = group.logs.filter((l) =>
          alreadyImportedIds.has(l.remoteLogId),
        ).length;
        const wouldImport = group.logs.length - skippedExisting;
        if (!body.dryRun) {
          for (const l of group.logs) {
            alreadyImportedIds.add(l.remoteLogId);
          }
        }
        return {
          projectId: group.projectId,
          imported: body.dryRun ? 0 : wouldImport,
          wouldImport,
          skippedExisting,
        };
      });
      return {
        dryRun: body.dryRun,
        projects,
        totalImported: projects.reduce((s, p) => s + p.imported, 0),
        totalWouldImport: projects.reduce((s, p) => s + p.wouldImport, 0),
        totalSkippedExisting: projects.reduce((s, p) => s + p.skippedExisting, 0),
      };
    },
  );
}

describe('useRemoteLogImport', () => {
  it('scans two months, lands on mapping with the scope default, and imports end to end after advancing', async () => {
    const tracker = trackerWith([
      log('a', { spentOn: '2026-04-20' }),
      log('b', { spentOn: '2026-04-30' }),
      log('c', { spentOn: '2026-05-10' }),
      log('outside', { spentOn: '2026-05-11' }),
    ]);
    const importLogs = makeImportLogs();
    const composable = useRemoteLogImport({ config, projects: [project], importLogs });

    await composable.startScan({ from: '2026-04-15', to: '2026-05-10' });

    expect(composable.phase.value).toBe('mapping');
    expect(composable.totalMonths.value).toBe(2);
    expect(composable.scannedMonths.value).toBe(2);
    expect(tracker.callsOf('fetchTimeLogsInRange').map((call) => call.args[0])).toEqual([
      { from: '2026-04-15', to: '2026-04-30' },
      { from: '2026-05-01', to: '2026-05-10' },
    ]);
    expect(importLogs).not.toHaveBeenCalled();
    expect(composable.mappingRows.value).toEqual([
      {
        remoteProjectId: 'R1',
        remoteProjectTitle: 'Remote Project',
        logCount: 3,
        defaultProjectId: 'proj-1',
      },
    ]);
    expect(composable.getMapping('R1')).toBe('proj-1');

    await composable.advanceToPreview();

    expect(composable.phase.value).toBe('preview');
    expect(composable.preview.value).toEqual({
      matched: [
        {
          projectId: 'proj-1',
          wouldImport: 3,
          skippedExisting: 0,
          remoteProjectTitles: ['Remote Project'],
        },
      ],
      unassignedCount: 0,
    });
    expect(composable.hasNothingToImport.value).toBe(false);

    await composable.startImport();

    expect(composable.phase.value).toBe('done');
    expect(composable.result.value).toEqual({
      totalImported: 3,
      totalSkippedExisting: 0,
      totalUnmatched: 0,
    });
    expect(composable.importedMonths.value).toBe(2);
  });

  it('omits an undisclosed (null) issue title and forwards a resolved one in an accepted body', async () => {
    trackerWith([
      log('hidden'),
      log('redmine', { remoteIssueId: '7', remoteIssueTitle: 'Fix rounding' }),
    ]);
    const importLogs = makeImportLogs();
    const composable = useRemoteLogImport({ config, projects: [project], importLogs });

    await composable.startScan({ from: '2026-04-01', to: '2026-04-30' });
    await composable.advanceToPreview();

    const body = importLogs.mock.calls[0]![0];
    const [hidden, redmine] = body.groups[0]!.logs;
    expect(hidden).not.toHaveProperty('remoteIssueTitle');
    expect(redmine).toMatchObject({ remoteIssueTitle: 'Fix rounding' });
    for (const sent of [hidden, redmine]) {
      expect(importRemoteLogSchema.safeParse(sent).success).toBe(true);
    }
  });

  it('stops at a failing month during scan and lets retry continue to mapping', async () => {
    const tracker = trackerWith([log('a')]);
    tracker.failNext('fetchTimeLogsInRange', new Error('network down'), { after: 1 });

    const importLogs = makeImportLogs();
    const composable = useRemoteLogImport({ config, projects: [project], importLogs });

    await composable.startScan({ from: '2026-04-01', to: '2026-05-31' });

    expect(composable.phase.value).toBe('error');
    expect(composable.errorState.value?.stage).toBe('scan');
    expect(composable.errorState.value?.monthsCompleted).toBe(1);
    expect(composable.errorState.value?.totalMonths).toBe(2);

    await composable.retry();

    expect(composable.phase.value).toBe('mapping');
    expect(composable.scannedMonths.value).toBe(2);
  });

  it('reports nothing to import once advanced to preview when every log is already linked', async () => {
    trackerWith([log('a'), log('b')]);
    const importLogs = makeImportLogs(new Set(['a', 'b']));
    const composable = useRemoteLogImport({ config, projects: [project], importLogs });

    await composable.startScan({ from: '2026-04-01', to: '2026-04-30' });
    await composable.advanceToPreview();

    expect(composable.preview.value.matched).toEqual([
      {
        projectId: 'proj-1',
        wouldImport: 0,
        skippedExisting: 2,
        remoteProjectTitles: ['Remote Project'],
      },
    ]);
    expect(composable.hasNothingToImport.value).toBe(true);
  });

  it('flags logs with no remote project id and defaults their row to unassigned', async () => {
    trackerWith([log('a', { remoteProjectId: undefined })]);
    const importLogs = makeImportLogs();
    const composable = useRemoteLogImport({ config, projects: [project], importLogs });

    await composable.startScan({ from: '2026-04-01', to: '2026-04-30' });

    expect(composable.missingProjectIdHint.value).toBe(true);
    expect(composable.mappingRows.value).toEqual([
      { remoteProjectId: null, remoteProjectTitle: null, logCount: 1, defaultProjectId: null },
    ]);
    expect(composable.getMapping(null)).toBeNull();

    await composable.advanceToPreview();
    expect(composable.preview.value).toEqual({ matched: [], unassignedCount: 1 });
  });

  it('cancels a running scan and returns to the range phase', async () => {
    const tracker = trackerWith([log('a')]);
    const composable = useRemoteLogImport({
      config,
      projects: [project],
      importLogs: makeImportLogs(),
    });

    const scan = composable.startScan({ from: '2026-04-01', to: '2026-05-31' });
    composable.cancelScan();
    await scan;

    expect(composable.phase.value).toBe('range');
    expect(tracker.callsOf('fetchTimeLogsInRange')).toEqual([]);
  });

  it('excludes a row left unassigned from the preview and re-grouping reflects a later selection change', async () => {
    trackerWith([
      log('a', { remoteProjectId: 'R1' }),
      log('b', { remoteProjectId: 'R2', remoteProjectTitle: 'Two' }),
    ]);
    const importLogs = makeImportLogs();
    const composable = useRemoteLogImport({ config, projects: [project], importLogs });

    await composable.startScan({ from: '2026-04-01', to: '2026-04-30' });
    // R2 has no default target: left unassigned.
    await composable.advanceToPreview();
    expect(composable.preview.value).toEqual({
      matched: [
        {
          projectId: 'proj-1',
          wouldImport: 1,
          skippedExisting: 0,
          remoteProjectTitles: ['Remote Project'],
        },
      ],
      unassignedCount: 1,
    });

    composable.backToMapping();
    expect(composable.phase.value).toBe('mapping');
    composable.setMapping('R2', 'proj-1');
    await composable.advanceToPreview();

    expect(composable.preview.value).toEqual({
      matched: [
        {
          projectId: 'proj-1',
          wouldImport: 2,
          skippedExisting: 0,
          remoteProjectTitles: ['Remote Project', 'Two'],
        },
      ],
      unassignedCount: 0,
    });
  });

  it('backToMapping then advanceToPreview re-dry-runs without re-fetching remote logs', async () => {
    const tracker = trackerWith([log('a')]);
    const importLogs = makeImportLogs();
    const composable = useRemoteLogImport({ config, projects: [project], importLogs });

    await composable.startScan({ from: '2026-04-01', to: '2026-04-30' });
    await composable.advanceToPreview();
    const callsAfterFirstPreview = tracker.calls.length;

    composable.backToMapping();
    await composable.advanceToPreview();

    expect(tracker.calls).toHaveLength(callsAfterFirstPreview);
  });

  it('reset() after reaching mapping clears the selection and returns to range', async () => {
    trackerWith([log('a')]);
    const importLogs = makeImportLogs();
    const composable = useRemoteLogImport({ config, projects: [project], importLogs });

    await composable.startScan({ from: '2026-04-01', to: '2026-04-30' });
    expect(composable.mappingRows.value.length).toBeGreaterThan(0);

    composable.reset();

    expect(composable.phase.value).toBe('range');
    expect(composable.mappingRows.value).toEqual([]);
    expect(composable.getMapping('R1')).toBeNull();
  });

  it.each(connectionFailures)(
    'stops the scan on $name with the connection error',
    async ({ arrange, messageKey }) => {
      const tracker = trackerWith([log('a')]);
      arrange(tracker);
      const composable = useRemoteLogImport({
        config: { ...config, directBrowserAccess: false },
        projects: [project],
        importLogs: makeImportLogs(),
      });

      await composable.startScan({ from: '2026-04-01', to: '2026-04-30' });

      expect(composable.phase.value).toBe('error');
      expect(composable.errorState.value).toMatchObject({ messageKey, stage: 'scan' });
      expect(tracker.calls).toEqual([]);
    },
  );
});
