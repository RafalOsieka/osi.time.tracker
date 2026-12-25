import { z } from 'zod';
import { finalizeRemoteExportSchema } from '../../../shared/types/remote-export';
import { trackerWriteFieldsSchema } from '../../../shared/types/tracker';

// The value keeps an earlier name: browsers already hold Export attempts under it.
export const EXPORT_ATTEMPTS_STORAGE_KEY = 'osi:pending-creates';

export const recoveryTrackerSchema = trackerWriteFieldsSchema.extend({
  id: z.string().min(1),
  // Sync configurations omit the display name; only destination fields authorize remote calls.
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  baseUrl: z.url().refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password && !url.search && !url.hash;
  }),
});

// Recovery contains only the local finalization fields, never tracker credentials or envelopes.
export const exportRecoveryPayloadSchema = finalizeRemoteExportSchema
  .omit({ remoteLogId: true })
  .extend({
    taskId: z.string().min(1),
    entryIds: z.array(z.string().min(1)),
    requiredFieldValues: z.object({ activity: z.string().min(1) }),
  });

const recoveryAttemptSchema = z.object({
  attemptId: z.string().min(1),
  payload: exportRecoveryPayloadSchema,
  config: recoveryTrackerSchema,
});

export const exportAttemptSchema = z.object({
  trackerId: z.string().min(1),
  taskId: z.string().min(1),
  spentOn: z.string().min(1),
  exportRequestKey: z.string().min(1),
  entryIds: z.array(z.string().min(1)),
  recovery: z.discriminatedUnion('status', [
    recoveryAttemptSchema.extend({ status: z.literal('unknown') }),
    recoveryAttemptSchema.extend({ status: z.literal('known'), remoteLogId: z.string().min(1) }),
  ]),
});

/**
 * An Export attempt this browser started and has not settled: `unknown` while the Remote log is
 * being created or after its result was lost (an Unverified Export), `known` once the Remote log
 * id arrived but its Export record is not saved yet.
 */
export type ExportAttempt = z.infer<typeof exportAttemptSchema>;
export type ExportRecoveryPayload = z.infer<typeof exportRecoveryPayloadSchema>;

const exportAttemptListSchema = z.array(exportAttemptSchema);

export interface ExportAttemptStore {
  list(): Array<ExportAttempt>;
  /** Atomic read/check/write. Callback must be synchronous; no network work under this lock. */
  transaction<T>(update: (markers: Array<ExportAttempt>) => T): Promise<T>;
}

export class ExportRecoveryStorageError extends Error {
  readonly messageKey = 'error.exportRecoveryUnavailable';
}

export function exportAttemptIdentity(marker: ExportAttempt): string {
  return marker.recovery.attemptId;
}

/**
 * Whether a marker concerns a Task's day in a Tracker: the same Task, or one that now holds any
 * of the attempt's Time entries (they can move to another Task after the attempt).
 */
export function exportAttemptConcerns(
  marker: ExportAttempt,
  taskDay: { trackerId: string; taskId: string; spentOn: string; entryIds: ReadonlyArray<string> },
): boolean {
  return (
    marker.trackerId === taskDay.trackerId &&
    marker.spentOn === taskDay.spentOn &&
    (marker.taskId === taskDay.taskId ||
      marker.entryIds.some((id) => taskDay.entryIds.includes(id)))
  );
}

/** The browser facilities the store needs; null where there are none (server rendering). */
export interface ExportAttemptEnvironment {
  storage: Storage;
  locks: LockManager;
}

function browserEnvironment(): ExportAttemptEnvironment | null {
  if (!import.meta.client || !navigator.locks) {
    return null;
  }
  return { storage: window.localStorage, locks: navigator.locks };
}

/**
 * Browser-only durable recovery. Every mutation, including reservations, shares a Web Lock
 * across tabs. Missing locks/storage and corrupt records fail closed, including during SSR.
 */
export function createExportAttemptStore(
  environment: ExportAttemptEnvironment | null = browserEnvironment(),
): ExportAttemptStore {
  function readAll(): Array<ExportAttempt> {
    try {
      if (!environment) {
        throw new ExportRecoveryStorageError();
      }
      const raw = environment.storage.getItem(EXPORT_ATTEMPTS_STORAGE_KEY);
      if (!raw) {
        return [];
      }
      return exportAttemptListSchema.parse(JSON.parse(raw));
    } catch (err) {
      throw new ExportRecoveryStorageError('Cannot read export recovery', { cause: err });
    }
  }

  return {
    list: readAll,
    async transaction(update) {
      try {
        if (!environment) {
          throw new ExportRecoveryStorageError();
        }
        const { storage, locks } = environment;
        return await locks.request(EXPORT_ATTEMPTS_STORAGE_KEY, async () => {
          const markers = readAll();
          const before = JSON.stringify(markers);
          const result = update(markers);
          const after = JSON.stringify(exportAttemptListSchema.parse(markers));
          if (after !== before) {
            storage.setItem(EXPORT_ATTEMPTS_STORAGE_KEY, after);
          }
          return result;
        });
      } catch (err) {
        throw new ExportRecoveryStorageError('Cannot update export recovery', { cause: err });
      }
    },
  };
}
