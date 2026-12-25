import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import { locks } from 'node:worker_threads';
import {
  createExportAttemptStore,
  ExportRecoveryStorageError,
  EXPORT_ATTEMPTS_STORAGE_KEY,
  exportAttemptConcerns,
} from '../../app/utils/remote/export-attempts';
import type {
  ExportAttemptEnvironment,
  ExportAttempt,
} from '../../app/utils/remote/export-attempts';

// One browser: its storage, shared by every store a test creates, and Node's Web Locks.
let browser: ExportAttemptEnvironment;
beforeEach(() => {
  browser = { storage: new Window().localStorage, locks };
});
afterEach(() => {
  vi.restoreAllMocks();
});

function store() {
  return createExportAttemptStore(browser);
}

function marker(attemptId: string, overrides: Partial<ExportAttempt> = {}): ExportAttempt {
  return {
    trackerId: 'tracker',
    taskId: 'task',
    spentOn: '2026-03-15',
    exportRequestKey: `key-${attemptId}`,
    entryIds: ['entry-1'],
    recovery: {
      attemptId,
      status: 'unknown',
      config: {
        id: 'tracker',
        name: 'Tracker',
        systemType: 'openproject',
        baseUrl: 'https://tracker.example',
        directBrowserAccess: false,
        roundingRule: 'none',
        createdAt: '',
        updatedAt: '',
      },
      payload: {
        taskId: 'task',
        localDate: '2026-03-15',
        remoteIssueId: '42',
        exportDurationSeconds: 3600,
        requiredFieldValues: { activity: '1' },
        entryIds: ['entry-1'],
        exportRequestKey: `key-${attemptId}`,
        comment: 'Original note',
      },
    },
    ...overrides,
  };
}

const first = marker('first');

describe('Export attempts', () => {
  it('keeps markers across stores of the same browser', async () => {
    const second = marker('second', { entryIds: ['entry-1', 'entry-2'] });
    await store().transaction((markers) => markers.push(first, second));
    const reloaded = store();
    expect(reloaded.list()).toEqual([first, second]);
    await reloaded.transaction((markers) => markers.splice(1, 1));
    expect(store().list()).toEqual([first]);
  });

  it('reads the attempts earlier versions stored in the browser', () => {
    browser.storage.setItem('osi:pending-creates', JSON.stringify([first]));
    expect(store().list()).toEqual([first]);
  });

  it('serializes cross-store check/reservations using Web Locks', async () => {
    const one = store();
    const two = store();
    const reserve = (markers: Array<ExportAttempt>) => {
      if (markers.length) {
        return false;
      }
      markers.push(first);
      return true;
    };
    expect(await Promise.all([one.transaction(reserve), two.transaction(reserve)])).toEqual([
      true,
      false,
    ]);
    expect(one.list()).toEqual([first]);
  });

  it('does not lose unrelated concurrent mutations', async () => {
    const one = store();
    const two = store();
    const unrelated = marker('other', { taskId: 'other' });
    await one.transaction((markers) => markers.push(first));
    await Promise.all([
      one.transaction((markers) => markers.splice(0, 1)),
      two.transaction((markers) => markers.push(unrelated)),
    ]);
    expect(one.list()).toEqual([unrelated]);
  });

  it('fails closed without a browser (server rendering)', async () => {
    const update = vi.fn();
    const unavailable = createExportAttemptStore(null);
    expect(() => unavailable.list()).toThrow(ExportRecoveryStorageError);
    await expect(unavailable.transaction(update)).rejects.toBeInstanceOf(
      ExportRecoveryStorageError,
    );
    expect(update).not.toHaveBeenCalled();
  });

  it.each(['not-json', '{}', '[{"trackerId":"broken"}]'])(
    'fails closed on corrupt storage: %s',
    async (raw) => {
      browser.storage.setItem(EXPORT_ATTEMPTS_STORAGE_KEY, raw);
      const corrupt = store();
      expect(() => corrupt.list()).toThrow(ExportRecoveryStorageError);
      await expect(corrupt.transaction((markers) => markers.push(first))).rejects.toBeInstanceOf(
        ExportRecoveryStorageError,
      );
      expect(browser.storage.getItem(EXPORT_ATTEMPTS_STORAGE_KEY)).toBe(raw);
    },
  );

  it.each(['getItem', 'setItem'] as const)('surfaces %s storage failures', async (method) => {
    vi.spyOn(browser.storage, method).mockImplementation(() => {
      throw new Error('storage denied');
    });
    await expect(store().transaction((markers) => markers.push(first))).rejects.toBeInstanceOf(
      ExportRecoveryStorageError,
    );
  });

  it('round-trips known IDs and original payloads, stripping credentials from records', async () => {
    const known = marker('known');
    const withSecrets = {
      ...known,
      apiKey: 'secret-never-store',
      recovery: {
        ...known.recovery,
        status: 'known' as const,
        remoteLogId: 'remote',
        config: { ...known.recovery.config, apiKey: 'secret-never-store' },
      },
    };
    await store().transaction((markers) => markers.push(withSecrets));
    expect(store().list()[0]?.recovery).toMatchObject({
      status: 'known',
      remoteLogId: 'remote',
      payload: known.recovery.payload,
    });
    expect(browser.storage.getItem(EXPORT_ATTEMPTS_STORAGE_KEY)).not.toContain(
      'secret-never-store',
    );
  });

  it.each([
    { name: 'the same Task', taskId: 'task', entryIds: [], concerns: true },
    {
      name: 'a Task holding one of its Time entries',
      taskId: 'moved',
      entryIds: ['entry-1'],
      concerns: true,
    },
    { name: 'another Task', taskId: 'other', entryIds: ['entry-9'], concerns: false },
    { name: 'the same Task in another Tracker', trackerId: 'other', concerns: false },
    { name: 'the same Task on another day', spentOn: '2026-03-16', concerns: false },
  ])('concerns $name: $concerns', ({ concerns, ...taskDay }) => {
    expect(
      exportAttemptConcerns(first, {
        trackerId: 'tracker',
        taskId: 'task',
        spentOn: '2026-03-15',
        entryIds: [],
        ...taskDay,
      }),
    ).toBe(concerns);
  });
});
