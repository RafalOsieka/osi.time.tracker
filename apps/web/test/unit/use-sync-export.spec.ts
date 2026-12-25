import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { ExtensionProtocolError } from '@osi/time-tracker-extension-protocol';
import { useSyncExport as createSyncExport } from '../../app/composables/use-sync-export';
import type { RemoteSyncDayRowDto } from '../../shared/types/remote-sync-day';
import type { TrackerDto } from '../../shared/types/tracker';
import { buildExportRequestKey } from '../../shared/utils/export-request-key';
import {
  ExportRecoveryStorageError,
  exportAttemptIdentity,
} from '../../app/utils/remote/export-attempts';
import type { ExportAttempt, ExportAttemptStore } from '../../app/utils/remote/export-attempts';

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

function row(taskId = 'task-1', taskName = 'Ship it'): RemoteSyncDayRowDto {
  return {
    taskId,
    taskName,
    projectName: 'P',
    trackerName: 'C',
    remoteProjectId: null,
    remoteProjectTitle: null,
    totalSeconds: 3600,
    entries: [],
    exports: [],
    config: {
      id: config.id,
      systemType: 'openproject',
      baseUrl: config.baseUrl,
      directBrowserAccess: true,
      roundingRule: 'none',
    },
    issueRef: {
      trackerId: config.id,
      remoteIssueId: '42',
      cachedTitle: 'Issue',
    },
  };
}

const extensionConfig: TrackerDto = { ...config, directBrowserAccess: false };

function memoryExportAttempts(): ExportAttemptStore & {
  markers: Map<string, ExportAttempt>;
  add: (marker: ExportAttempt) => void;
} {
  const markers = new Map<string, ExportAttempt>();
  return {
    markers,
    list: () => [...markers.values()],
    add: (marker) => {
      markers.set(exportAttemptIdentity(marker), marker);
    },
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

type SyncExport = ReturnType<typeof createSyncExport>;

function useSyncExport(options: Parameters<typeof createSyncExport>[0]) {
  return createSyncExport({ exportAttempts: memoryExportAttempts(), ...options });
}

function extensionTask(taskId: string, entryIds = ['e1']) {
  return { ...taskInput(taskId, { entryIds }), config: extensionConfig };
}

function taskInput(
  taskId: string,
  overrides: Partial<{
    activityId: string;
    durationSeconds: number;
    entryIds: Array<string>;
    spentOn: string;
    comment: string;
    taskName: string;
  }> = {},
) {
  return {
    row: row(taskId, overrides.taskName ?? 'Ship it'),
    config,
    remoteIssueId: '42',
    activityId: overrides.activityId ?? 'a1',
    durationSeconds: overrides.durationSeconds ?? 3600,
    entryIds: overrides.entryIds ?? ['e1'],
    spentOn: overrides.spentOn ?? '2026-03-15',
    comment: overrides.comment,
  };
}

describe('useSyncExport', () => {
  it('gives exporting again its own attempt and request key, keeping the lost one', async () => {
    const pending = memoryExportAttempts();
    const sync = useSyncExport({
      createTimeEntry: vi
        .fn()
        .mockRejectedValue(
          new ExtensionProtocolError('unknown-create', 'error.extensionUnknownCreate'),
        ),
      finalizeExport: vi.fn(),
      exportAttempts: pending,
    });
    await sync.runExport([extensionTask('attempts')]);
    await sync.exportAgain(extensionTask('attempts'));
    expect(pending.list()).toHaveLength(2);
    expect(new Set(pending.list().map(exportAttemptIdentity)).size).toBe(2);
    expect(new Set(pending.list().map((marker) => marker.exportRequestKey)).size).toBe(2);
  });

  it('does not discard a received ID when finalization replays a different remote log', async () => {
    const pending = memoryExportAttempts();
    const sync = useSyncExport({
      createTimeEntry: vi.fn().mockResolvedValue({ remoteLogId: 'received' }),
      finalizeExport: vi.fn().mockResolvedValue({ remoteLogId: 'different', exportId: 'saved' }),
      exportAttempts: pending,
    });
    await sync.runExport([extensionTask('collision')]);
    expect(sync.outcomes.value.collision).toMatchObject({
      status: 'unverified',
      remoteLogId: 'received',
    });
    expect(pending.list()[0]?.recovery).toMatchObject({ status: 'known', remoteLogId: 'received' });
  });
  it('retains recovery if removing a finalized record fails, then replays finalization only', async () => {
    const pending = memoryExportAttempts();
    const transaction = pending.transaction;
    const createTimeEntry = vi.fn().mockResolvedValue({ remoteLogId: 'saved' });
    const finalizeExport = vi.fn().mockImplementation(async () => {
      vi.spyOn(pending, 'transaction').mockRejectedValue(new ExportRecoveryStorageError());
      return { remoteLogId: 'saved', exportId: 'export' };
    });
    const sync = useSyncExport({ createTimeEntry, finalizeExport, exportAttempts: pending });
    await sync.runExport([extensionTask('cleanup')]);
    expect(sync.outcomes.value.cleanup?.status).toBe('unverified');
    expect(pending.list()[0]?.recovery).toMatchObject({ status: 'known', remoteLogId: 'saved' });
    pending.transaction = transaction;
    finalizeExport.mockResolvedValue({ remoteLogId: 'saved', exportId: 'export' });
    const reloaded = useSyncExport({ createTimeEntry, finalizeExport, exportAttempts: pending });
    await reloaded.runExport([extensionTask('cleanup')]);
    expect(createTimeEntry).toHaveBeenCalledTimes(1);
    expect(finalizeExport).toHaveBeenCalledTimes(2);
    expect(pending.list()).toEqual([]);
  });
  it('fails closed with the default store during SSR', async () => {
    const createTimeEntry = vi.fn();
    const sync = createSyncExport({ createTimeEntry, finalizeExport: vi.fn() });
    await sync.runExport([extensionTask('task-ssr')]);
    expect(createTimeEntry).not.toHaveBeenCalled();
    expect(sync.outcomes.value['task-ssr']?.messageKey).toBe('error.exportRecoveryUnavailable');
    expect(sync.isRunning.value).toBe(false);
  });

  it('resumes known-ID finalization in a new composable using the original payload', async () => {
    const pending = memoryExportAttempts();
    const createTimeEntry = vi.fn().mockResolvedValue({ remoteLogId: 'durable' });
    const finalizeExport = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ remoteLogId: 'durable', exportId: 'saved' });
    const original = extensionTask('reload');
    await useSyncExport({ createTimeEntry, finalizeExport, exportAttempts: pending }).runExport([
      original,
    ]);
    expect(pending.list()[0]?.recovery).toMatchObject({ status: 'known', remoteLogId: 'durable' });
    const reloaded = useSyncExport({ createTimeEntry, finalizeExport, exportAttempts: pending });
    await reloaded.runExport([
      {
        ...original,
        durationSeconds: 60,
        entryIds: ['changed'],
        remoteIssueId: 'changed',
        activityId: 'changed',
        comment: 'changed',
      },
    ]);
    expect(createTimeEntry).toHaveBeenCalledTimes(1);
    expect(finalizeExport.mock.calls[1]?.[0]).toEqual(finalizeExport.mock.calls[0]?.[0]);
    expect(pending.list()).toEqual([]);
  });

  it('preserves the lost attempt when exporting again definitively fails', async () => {
    const pending = memoryExportAttempts();
    const createTimeEntry = vi
      .fn()
      .mockRejectedValueOnce(
        new ExtensionProtocolError('unknown-create', 'error.extensionUnknownCreate'),
      )
      .mockRejectedValueOnce(
        new ExtensionProtocolError('unavailable', 'error.extensionUnavailable'),
      );
    const sync = useSyncExport({
      createTimeEntry,
      finalizeExport: vi.fn(),
      exportAttempts: pending,
    });
    await sync.runExport([extensionTask('unknown')]);
    const original = structuredClone(pending.list());
    await sync.exportAgain(extensionTask('unknown'));
    expect(pending.list()).toEqual(original);
    await sync.runExport([extensionTask('unknown')]);
    expect(createTimeEntry).toHaveBeenCalledTimes(2);
    expect(sync.progress.value.unknown).toBe('unverified');
  });

  it.each([
    {
      name: 'reserving the attempt',
      arrange: (pending: ExportAttemptStore) => {
        vi.spyOn(pending, 'transaction').mockRejectedValue(new ExportRecoveryStorageError());
      },
      run: (sync: SyncExport) => sync.runExport([extensionTask('storage')]),
      creates: 0,
      attemptsKept: 0,
    },
    {
      name: 'forgetting the attempt of a failed create',
      arrange: (pending: ExportAttemptStore, createTimeEntry: Mock) => {
        createTimeEntry.mockImplementation(async () => {
          vi.spyOn(pending, 'transaction').mockRejectedValue(new ExportRecoveryStorageError());
          throw new Error('offline');
        });
      },
      run: (sync: SyncExport) => sync.runExport([extensionTask('storage')]),
      creates: 1,
      attemptsKept: 1,
    },
    {
      name: 'reading the lost attempts before exporting again',
      arrange: (pending: ExportAttemptStore) => {
        vi.spyOn(pending, 'list').mockImplementation(() => {
          throw new ExportRecoveryStorageError();
        });
      },
      run: (sync: SyncExport) => sync.exportAgain(extensionTask('storage')),
      creates: 0,
      attemptsKept: 0,
    },
  ])(
    'fails closed when the Export attempt store fails $name',
    async ({ arrange, run, creates, attemptsKept }) => {
      const pending = memoryExportAttempts();
      const createTimeEntry = vi.fn();
      arrange(pending, createTimeEntry);
      const sync = useSyncExport({
        createTimeEntry,
        finalizeExport: vi.fn(),
        exportAttempts: pending,
      });

      await run(sync);

      expect(createTimeEntry).toHaveBeenCalledTimes(creates);
      expect(sync.progress.value.storage).toBe('unverified');
      expect(sync.outcomes.value.storage?.messageKey).toBe('error.exportRecoveryUnavailable');
      expect(pending.markers.size).toBe(attemptsKept);
      expect(sync.isRunning.value).toBe(false);
    },
  );

  it('keeps the received ID in memory when persistence fails', async () => {
    const pending = memoryExportAttempts();
    const transaction = pending.transaction;
    const createTimeEntry = vi.fn().mockImplementation(async () => {
      vi.spyOn(pending, 'transaction').mockRejectedValue(new ExportRecoveryStorageError());
      return { remoteLogId: 'never-lose' };
    });
    const finalizeExport = vi
      .fn()
      .mockResolvedValue({ remoteLogId: 'never-lose', exportId: 'saved' });
    const sync = useSyncExport({ createTimeEntry, finalizeExport, exportAttempts: pending });
    await sync.runExport([extensionTask('storage')]);
    expect(sync.outcomes.value.storage?.remoteLogId).toBe('never-lose');
    expect(pending.list()[0]?.recovery?.status).toBe('unknown');
    expect(finalizeExport).not.toHaveBeenCalled();
    pending.transaction = transaction;
    await sync.runExport([{ ...extensionTask('storage'), durationSeconds: 60 }]);
    expect(createTimeEntry).toHaveBeenCalledTimes(1);
    expect(finalizeExport).toHaveBeenCalledWith(
      expect.objectContaining({ remoteLogId: 'never-lose', exportDurationSeconds: 3600 }),
    );
    expect(pending.list()).toEqual([]);
  });

  it('releases isRunning when onTaskFinalized rejects without changing success', async () => {
    const pending = memoryExportAttempts();
    const sync = useSyncExport({
      createTimeEntry: vi.fn().mockResolvedValue({ remoteLogId: 'saved' }),
      finalizeExport: vi.fn().mockResolvedValue({ remoteLogId: 'saved', exportId: 'saved' }),
      exportAttempts: pending,
      onTaskFinalized: async () => {
        throw new Error('callback failed');
      },
    });
    await expect(sync.runExport([extensionTask('callback')])).rejects.toThrow('callback failed');
    expect(sync.isRunning.value).toBe(false);
    expect(sync.outcomes.value.callback?.status).toBe('success');
    expect(pending.list()).toEqual([]);
  });

  it('atomically reserves overlapping exports from two composables', async () => {
    const pending = memoryExportAttempts();
    const gate = Promise.withResolvers<{ remoteLogId: string }>();
    const createTimeEntry = vi.fn().mockReturnValue(gate.promise);
    const finalizeExport = vi.fn().mockResolvedValue({ remoteLogId: 'one', exportId: 'saved' });
    const first = useSyncExport({ createTimeEntry, finalizeExport, exportAttempts: pending });
    const second = useSyncExport({ createTimeEntry, finalizeExport, exportAttempts: pending });
    const runs = [
      first.runExport([extensionTask('first')]),
      second.runExport([extensionTask('second')]),
    ];
    await vi.waitFor(() => expect(createTimeEntry).toHaveBeenCalledTimes(1));
    gate.resolve({ remoteLogId: 'one' });
    await Promise.all(runs);
    expect(createTimeEntry).toHaveBeenCalledTimes(1);
    expect(finalizeExport).toHaveBeenCalledTimes(1);
    expect(second.progress.value.second).toBe('unverified');
  });
  it('reports success outcomes per task and runs at most one create per task', async () => {
    const createTimeEntry = vi.fn().mockResolvedValue({ remoteLogId: '9001' });
    const finalizeExport = vi.fn().mockResolvedValue({
      remoteLogId: '9001',
      exportId: 'exp-1',
    });
    const { runExport, outcomes, isRunning, progress, completedCount, totalCount } = useSyncExport({
      createTimeEntry,
      finalizeExport,
    });

    expect(isRunning.value).toBe(false);
    await runExport([taskInput('task-1')]);

    expect(createTimeEntry).toHaveBeenCalledTimes(1);
    expect(finalizeExport).toHaveBeenCalledTimes(1);
    expect(outcomes.value['task-1']?.status).toBe('success');
    expect(outcomes.value['task-1']?.messageKey).toBe('remoteSync.outcomeSuccess');
    expect(progress.value['task-1']).toBe('done');
    expect(completedCount.value).toBe(1);
    expect(totalCount.value).toBe(1);
    expect(isRunning.value).toBe(false);
  });

  it('maps remote create failures and unverified finalization separately', async () => {
    const createTimeEntry = vi
      .fn()
      .mockRejectedValueOnce(new Error('remote down'))
      .mockResolvedValueOnce({ remoteLogId: '9002' });
    const finalizeExport = vi.fn().mockRejectedValueOnce(new Error('db down'));
    const onTaskFinalized = vi.fn();
    const { runExport, outcomes, progress } = useSyncExport({
      createTimeEntry,
      finalizeExport,
      onTaskFinalized,
    });

    await runExport([taskInput('task-a'), taskInput('task-b', { entryIds: ['e2'] })]);

    expect(outcomes.value['task-a']?.status).toBe('remote_failure');
    expect(progress.value['task-a']).toBe('failed');
    expect(outcomes.value['task-b']?.status).toBe('unverified');
    expect(progress.value['task-b']).toBe('unverified');
    expect(onTaskFinalized.mock.calls).toEqual([[config.id]]);
  });

  it('finishes a known Remote log id under its key without creating another', async () => {
    const pending = memoryExportAttempts();
    const createTimeEntry = vi.fn().mockResolvedValue({ remoteLogId: 'keep-me' });
    const finalizeExport = vi
      .fn()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ remoteLogId: 'keep-me', exportId: 'exp-1' });
    const { runExport, finishKnown, outcomes, progress } = useSyncExport({
      createTimeEntry,
      finalizeExport,
      exportAttempts: pending,
    });

    await runExport([taskInput('task-u', { entryIds: ['e-u'] })]);
    expect(outcomes.value['task-u']?.status).toBe('unverified');
    expect(createTimeEntry).toHaveBeenCalledTimes(1);
    expect(pending.list()).toHaveLength(1);

    expect(await finishKnown(() => true)).toBe(true);
    expect(createTimeEntry).toHaveBeenCalledTimes(1);
    expect(finalizeExport).toHaveBeenCalledTimes(2);
    expect(pending.list()).toEqual([]);
    expect(outcomes.value['task-u']?.status).toBe('success');
    expect(progress.value['task-u']).toBe('done');
    expect(finalizeExport.mock.calls[1]?.[0]?.remoteLogId).toBe('keep-me');
    expect(finalizeExport.mock.calls[0]?.[0]?.exportRequestKey).toBe(
      finalizeExport.mock.calls[1]?.[0]?.exportRequestKey,
    );
  });

  it('retains the known ID and original payload across runExport after edits', async () => {
    const createTimeEntry = vi
      .fn()
      .mockResolvedValueOnce({ remoteLogId: 'old-log' })
      .mockResolvedValueOnce({ remoteLogId: 'new-log' });
    const finalizeExport = vi
      .fn()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ remoteLogId: 'old-log', exportId: 'exp-2' });
    const { runExport, outcomes, progress } = useSyncExport({
      createTimeEntry,
      finalizeExport,
    });

    await runExport([taskInput('task-reuse', { entryIds: ['e1'] })]);
    expect(outcomes.value['task-reuse']?.status).toBe('unverified');
    expect(progress.value['task-reuse']).toBe('unverified');
    expect(createTimeEntry).toHaveBeenCalledTimes(1);

    await runExport([
      taskInput('task-reuse', { entryIds: ['e2'], durationSeconds: 900, comment: 'edited' }),
    ]);
    expect(createTimeEntry).toHaveBeenCalledTimes(1);
    expect(finalizeExport).toHaveBeenCalledTimes(2);
    expect(finalizeExport.mock.calls[1]?.[0]).toEqual(finalizeExport.mock.calls[0]?.[0]);
    expect(outcomes.value['task-reuse']?.status).toBe('success');
    expect(progress.value['task-reuse']).toBe('done');
  });

  it('sends the reviewed comment and falls back to the task name when empty', async () => {
    const createTimeEntry = vi.fn().mockResolvedValue({ remoteLogId: '1' });
    const finalizeExport = vi.fn().mockResolvedValue({ remoteLogId: '1', exportId: 'e' });
    const { runExport } = useSyncExport({ createTimeEntry, finalizeExport });

    await runExport([
      taskInput('task-c', { comment: '  custom note  ', taskName: 'Fallback Name' }),
    ]);
    expect(createTimeEntry.mock.calls[0]?.[1]?.comment).toBe('custom note');
    expect(finalizeExport.mock.calls[0]?.[0]?.comment).toBe('custom note');

    createTimeEntry.mockClear();
    finalizeExport.mockClear();
    await runExport([taskInput('task-empty', { comment: '   ', taskName: 'Fallback Name' })]);
    expect(createTimeEntry.mock.calls[0]?.[1]?.comment).toBe('Fallback Name');
  });

  it('passes a deterministic export request key to finalization', async () => {
    const createTimeEntry = vi.fn().mockResolvedValue({ remoteLogId: '1' });
    const finalizeExport = vi.fn().mockResolvedValue({ remoteLogId: '1', exportId: 'e' });
    const { runExport } = useSyncExport({ createTimeEntry, finalizeExport });
    const input = taskInput('task-key', {
      entryIds: ['b', 'a'],
      durationSeconds: 900,
      spentOn: '2026-05-01',
    });
    await runExport([input]);
    expect(finalizeExport.mock.calls[0]?.[0]?.exportRequestKey).toBe(
      buildExportRequestKey({
        taskId: 'task-key',
        localDate: '2026-05-01',
        entryIds: ['b', 'a'],
        exportDurationSeconds: 900,
      }),
    );
  });

  it('reports a lost create as an Unverified Export and keeps its attempt', async () => {
    const pending = memoryExportAttempts();
    const createTimeEntry = vi
      .fn()
      .mockRejectedValueOnce(
        new ExtensionProtocolError('unknown-create', 'error.extensionUnknownCreate'),
      );
    const { runExport, outcomes, progress } = useSyncExport({
      createTimeEntry,
      finalizeExport: vi.fn(),
      exportAttempts: pending,
    });

    await runExport([extensionTask('task-ext')]);

    expect(progress.value['task-ext']).toBe('unverified');
    expect(outcomes.value['task-ext']).toEqual({
      taskId: 'task-ext',
      status: 'remote_failure',
      messageKey: 'error.extensionUnknownCreate',
    });
    expect(pending.list().map((marker) => marker.recovery.status)).toEqual(['unknown']);
  });

  it('drops the attempt of a definite failure before the Remote log was created', async () => {
    const pending = memoryExportAttempts();
    const { runExport, progress } = useSyncExport({
      createTimeEntry: vi
        .fn()
        .mockRejectedValueOnce(
          new ExtensionProtocolError('unavailable', 'error.extensionUnavailable'),
        ),
      finalizeExport: vi.fn(),
      exportAttempts: pending,
    });
    await runExport([extensionTask('task-fail')]);
    expect(progress.value['task-fail']).toBe('failed');
    expect(pending.list()).toEqual([]);
  });

  it.each([
    { name: 'duration edit', task: { ...extensionTask('task-ext'), durationSeconds: 1800 } },
    { name: 'selection edit', task: extensionTask('task-ext', ['e2']) },
    { name: 'client mode', task: taskInput('task-ext') },
    {
      name: 'redmine client mode',
      task: {
        ...taskInput('task-ext'),
        config: { ...config, systemType: 'redmine' as const, directBrowserAccess: true },
      },
    },
    { name: 'entry moved to another Task', task: taskInput('task-moved') },
  ])('blocks $name after a lost create until exported again', async ({ task }) => {
    const pending = memoryExportAttempts();
    const createTimeEntry = vi
      .fn()
      .mockRejectedValueOnce(
        new ExtensionProtocolError('unknown-create', 'error.extensionUnknownCreate'),
      )
      .mockResolvedValue({ remoteLogId: 'confirmed' });
    const finalizeExport = vi.fn().mockResolvedValue({ remoteLogId: 'confirmed', exportId: 'exp' });
    await useSyncExport({ createTimeEntry, finalizeExport, exportAttempts: pending }).runExport([
      extensionTask('task-ext'),
    ]);
    const reloaded = useSyncExport({ createTimeEntry, finalizeExport, exportAttempts: pending });

    await reloaded.runExport([task]);
    expect(createTimeEntry).toHaveBeenCalledTimes(1);
    expect(reloaded.progress.value[task.row.taskId]).toBe('unverified');

    await reloaded.exportAgain(task);
    expect(createTimeEntry).toHaveBeenCalledTimes(2);
    expect(finalizeExport).toHaveBeenCalledTimes(1);
    expect(reloaded.progress.value[task.row.taskId]).toBe('done');
    expect(pending.list().map((marker) => marker.recovery.status)).toEqual(['unknown']);
  });

  it.each([
    {
      name: 'another Tracker',
      task: { ...taskInput('task-ext'), config: { ...config, id: 'other' } },
    },
    { name: 'another day', task: taskInput('task-ext', { spentOn: '2026-03-16' }) },
  ])('leaves a Task day in $name to export', async ({ task }) => {
    const pending = memoryExportAttempts();
    const createTimeEntry = vi
      .fn()
      .mockRejectedValueOnce(
        new ExtensionProtocolError('unknown-create', 'error.extensionUnknownCreate'),
      )
      .mockResolvedValue({ remoteLogId: 'other' });
    const finalizeExport = vi.fn().mockResolvedValue({ remoteLogId: 'other', exportId: 'exp' });
    const sync = useSyncExport({ createTimeEntry, finalizeExport, exportAttempts: pending });
    await sync.runExport([taskInput('task-ext')]);

    await sync.runExport([task]);

    expect(createTimeEntry).toHaveBeenCalledTimes(2);
    expect(sync.progress.value['task-ext']).toBe('done');
  });

  it('forgets only lost attempts of a Sent Task day', async () => {
    const pending = memoryExportAttempts();
    const sync = useSyncExport({
      createTimeEntry: vi
        .fn()
        .mockRejectedValueOnce(
          new ExtensionProtocolError('unknown-create', 'error.extensionUnknownCreate'),
        )
        .mockResolvedValue({ remoteLogId: 'known' }),
      finalizeExport: vi.fn().mockRejectedValue(new Error('offline')),
      exportAttempts: pending,
    });
    await sync.runExport([taskInput('lost'), taskInput('known', { entryIds: ['e2'] })]);

    await sync.forgetSent(() => true);

    expect(pending.list().map((marker) => marker.taskId)).toEqual(['known']);
  });
});
