import { computed, ref } from 'vue';
import { ExtensionProtocolError, isUnknownCreateError } from '@osi/time-tracker-extension-protocol';
import type {
  FinalizeRemoteExportResultDto,
  RemoteExportTaskOutcomeDto,
} from '../../shared/types/remote-export';
import type { RemoteSyncDayRowDto } from '../../shared/types/remote-sync-day';
import type { TrackerDto } from '../../shared/types/tracker';
import type { ExportOutcomesByTask, ExportProgressByTask } from '~/types/sync-ui-maps';
import { buildExportRequestKey } from '~~/shared/utils/export-request-key';
import { resolveExportComment } from '~~/shared/utils/export-comment';
import { extractCaughtMessageKey } from '~/utils/extract-message-key';
import {
  createExportAttemptStore,
  ExportRecoveryStorageError,
  exportAttemptConcerns,
  exportAttemptIdentity,
  recoveryTrackerSchema,
} from '~/utils/remote/export-attempts';
import type {
  ExportRecoveryPayload,
  ExportAttempt,
  ExportAttemptStore,
} from '~/utils/remote/export-attempts';

export type SyncExportProgressStatus =
  | 'queued'
  | 'creating'
  | 'finalizing'
  | 'done'
  | 'failed'
  | 'unverified';

export interface SyncExportTaskInput {
  row: RemoteSyncDayRowDto;
  config: TrackerDto;
  remoteIssueId: string;
  activityId: string;
  durationSeconds: number;
  entryIds: Array<string>;
  spentOn: string;
  /** Reviewed free-text comment; empty falls back to the task name. */
  comment?: string;
}

export interface FinalizeExportBody extends ExportRecoveryPayload {
  remoteLogId: string;
}

function buildKey(task: SyncExportTaskInput): string {
  return buildExportRequestKey({
    taskId: task.row.taskId,
    localDate: task.spentOn,
    entryIds: task.entryIds,
    exportDurationSeconds: task.durationSeconds,
  });
}

function matchesTask(marker: ExportAttempt, task: SyncExportTaskInput) {
  return exportAttemptConcerns(marker, {
    trackerId: task.config.id,
    taskId: task.row.taskId,
    spentOn: task.spentOn,
    entryIds: task.entryIds,
  });
}

/**
 * Export of Task days with per-Task progress and outcomes. Each attempt is recorded in the
 * browser's Export attempt store before its Remote log is created and stays there until its
 * Export record is saved, so a lost result is never sent again without the user asking
 * (`exportAgain`) and a known Remote log id is only finalized again (`finishKnown`).
 */
export function useSyncExport(options: {
  createTimeEntry: (
    config: TrackerDto,
    input: {
      remoteIssueId: string;
      spentOn: string;
      durationSeconds: number;
      activityId: string;
      comment?: string;
    },
  ) => Promise<{ remoteLogId: string }>;
  finalizeExport: (body: FinalizeExportBody) => Promise<FinalizeRemoteExportResultDto>;
  /** Runs after each Export record is saved or fails to save, for the attempt's Tracker. */
  onTaskFinalized?: (trackerId: string) => Promise<void> | void;
  exportAttempts?: ExportAttemptStore;
}) {
  const exportAttempts = options.exportAttempts ?? createExportAttemptStore();
  const outcomes = ref<ExportOutcomesByTask<RemoteExportTaskOutcomeDto>>({});
  const progress = ref<ExportProgressByTask<SyncExportProgressStatus>>({});
  const isRunning = ref(false);
  const totalCount = ref(0);
  // Retain a received ID even when persisting it fails. Never clear this at batch boundaries.
  const receivedCreates = new Map<string, ExportAttempt>();

  const completedCount = computed(() => {
    let count = 0;
    for (const status of Object.values(progress.value)) {
      if (status === 'done' || status === 'failed' || status === 'unverified') {
        count += 1;
      }
    }
    return count;
  });

  function setProgress(taskId: string, status: SyncExportProgressStatus) {
    progress.value = { ...progress.value, [taskId]: status };
  }

  function setOutcome(outcome: RemoteExportTaskOutcomeDto) {
    outcomes.value = { ...outcomes.value, [outcome.taskId]: outcome };
  }

  function reportRecoveryFailure(taskId: string, messageKey: string, remoteLogId?: string) {
    setProgress(taskId, 'unverified');
    setOutcome({
      taskId,
      status: remoteLogId ? 'unverified' : 'remote_failure',
      remoteLogId,
      messageKey,
    });
  }

  async function saveMarker(marker: ExportAttempt) {
    await exportAttempts.transaction((markers) => {
      const index = markers.findIndex(
        (item) => exportAttemptIdentity(item) === exportAttemptIdentity(marker),
      );
      if (index < 0) {
        markers.push(marker);
      } else {
        markers[index] = marker;
      }
    });
  }

  async function removeMarker(marker: ExportAttempt) {
    await exportAttempts.transaction((markers) => {
      const index = markers.findIndex(
        (item) => exportAttemptIdentity(item) === exportAttemptIdentity(marker),
      );
      if (index >= 0) {
        markers.splice(index, 1);
      }
    });
    receivedCreates.delete(exportAttemptIdentity(marker));
  }

  /** Saves the Export record of a known Remote log id, under the attempt's original key. */
  async function finalizeMarker(taskId: string, marker: ExportAttempt) {
    const recovery = marker.recovery;
    if (recovery.status !== 'known') {
      return;
    }
    const { remoteLogId, payload } = recovery;
    setProgress(taskId, 'finalizing');
    let finalized: FinalizeRemoteExportResultDto;
    try {
      await saveMarker(marker);
      finalized = await options.finalizeExport({ ...payload, remoteLogId });
      if (finalized.remoteLogId !== remoteLogId) {
        throw new Error('Finalization returned a different remote log');
      }
      await removeMarker(marker);
    } catch (err) {
      reportRecoveryFailure(
        taskId,
        err instanceof ExportRecoveryStorageError ? err.messageKey : 'remoteSync.outcomeUnverified',
        remoteLogId,
      );
      await options.onTaskFinalized?.(marker.trackerId);
      return;
    }
    setProgress(taskId, 'done');
    setOutcome({
      taskId,
      status: 'success',
      remoteLogId: finalized.remoteLogId,
      exportId: finalized.exportId,
      messageKey: 'remoteSync.outcomeSuccess',
      messageParams: { remoteLogId: finalized.remoteLogId },
    });
    // Notification failures must not turn a successfully finalized export into a retry.
    await options.onTaskFinalized?.(marker.trackerId);
  }

  /**
   * Exports one Task day. An unsettled attempt for it blocks a new Remote log: a known id is
   * finalized instead, an unknown one is reported, unless it is one of `allowedAttempts` (the
   * user chose to export again; those attempts stay recorded).
   */
  async function runSingleTask(
    task: SyncExportTaskInput,
    allowedAttempts: Array<string> = [],
  ): Promise<void> {
    const { row, config, remoteIssueId, activityId, durationSeconds, entryIds, spentOn } = task;
    const comment = resolveExportComment(task.comment, row.taskName);
    const logicalKey = buildKey(task);
    const received = [...receivedCreates.values()].find((marker) => matchesTask(marker, task));
    if (received) {
      await finalizeMarker(row.taskId, received);
      return;
    }
    let reservation: { marker: ExportAttempt; create: boolean };
    try {
      reservation = await exportAttempts.transaction((markers) => {
        const matching = markers.filter((marker) => matchesTask(marker, task));
        const blocking =
          matching.find((marker) => marker.recovery.status === 'known') ??
          matching.find((marker) => !allowedAttempts.includes(exportAttemptIdentity(marker)));
        if (blocking) {
          return { marker: blocking, create: false };
        }
        const attemptId = crypto.randomUUID();
        // Exporting again is a new Export, not an idempotent replay of the lost attempt.
        const exportRequestKey = allowedAttempts.length > 0 ? `er2|${attemptId}` : logicalKey;
        const marker: ExportAttempt = {
          trackerId: config.id,
          taskId: row.taskId,
          spentOn,
          exportRequestKey,
          entryIds: [...entryIds],
          recovery: {
            attemptId,
            status: 'unknown',
            config: recoveryTrackerSchema.parse(config),
            payload: {
              taskId: row.taskId,
              localDate: spentOn,
              remoteIssueId,
              exportDurationSeconds: durationSeconds,
              requiredFieldValues: { activity: activityId },
              entryIds: [...entryIds],
              exportRequestKey,
              comment,
            },
          },
        };
        markers.push(marker);
        return { marker, create: true };
      });
    } catch {
      reportRecoveryFailure(row.taskId, 'error.exportRecoveryUnavailable');
      return;
    }
    const { marker } = reservation;
    if (!reservation.create) {
      if (marker.recovery.status === 'known') {
        await finalizeMarker(row.taskId, marker);
      } else {
        reportRecoveryFailure(row.taskId, 'error.extensionUnknownCreate');
      }
      return;
    }
    setProgress(row.taskId, 'creating');
    const recovery = marker.recovery;
    const { payload } = recovery;
    let remoteLogId: string;
    try {
      const created = await options.createTimeEntry(recovery.config, {
        remoteIssueId: payload.remoteIssueId,
        spentOn: payload.localDate,
        durationSeconds: payload.exportDurationSeconds,
        activityId: payload.requiredFieldValues.activity,
        comment: payload.comment,
      });
      remoteLogId = created.remoteLogId;
    } catch (err) {
      if (err instanceof ExtensionProtocolError && isUnknownCreateError(err)) {
        reportRecoveryFailure(row.taskId, err.messageKey);
        return;
      }
      try {
        await removeMarker(marker);
      } catch {
        reportRecoveryFailure(row.taskId, 'error.exportRecoveryUnavailable');
        return;
      }
      setProgress(row.taskId, 'failed');
      setOutcome({
        taskId: row.taskId,
        status: 'remote_failure',
        messageKey: extractCaughtMessageKey(err, 'remoteSync.outcomeRemoteFailure'),
      });
      return;
    }
    const known: ExportAttempt = {
      ...marker,
      recovery: { ...recovery, status: 'known', remoteLogId },
    };
    receivedCreates.set(exportAttemptIdentity(known), known);
    await finalizeMarker(row.taskId, known);
  }

  /** Runs `work` as the one operation in progress; does nothing while another one runs. */
  async function exclusively(work: () => Promise<void>): Promise<void> {
    if (isRunning.value) {
      return;
    }
    isRunning.value = true;
    try {
      await work();
    } finally {
      isRunning.value = false;
    }
  }

  async function runExport(tasks: Array<SyncExportTaskInput>): Promise<void> {
    await exclusively(async () => {
      totalCount.value = tasks.length;
      outcomes.value = {};
      progress.value = Object.fromEntries(tasks.map((task) => [task.row.taskId, 'queued']));
      for (const task of tasks) {
        await runSingleTask(task);
      }
    });
  }

  /**
   * Exports a Task day again after the user accepted that its lost attempts may have created a
   * Remote log already. Those attempts stay recorded until the day is Sent.
   */
  async function exportAgain(task: SyncExportTaskInput): Promise<void> {
    await exclusively(async () => {
      let lost: Array<ExportAttempt>;
      try {
        lost = exportAttempts
          .list()
          .filter((marker) => marker.recovery.status === 'unknown' && matchesTask(marker, task));
      } catch {
        reportRecoveryFailure(task.row.taskId, 'error.exportRecoveryUnavailable');
        return;
      }
      await runSingleTask(task, lost.map(exportAttemptIdentity));
    });
  }

  /**
   * Every attempt not settled yet: those in the store and ids received in this page whose
   * marker could not be saved. Empty when the store cannot be read (Export then fails closed).
   */
  function unresolved(): Array<ExportAttempt> {
    const byIdentity = new Map<string, ExportAttempt>();
    try {
      for (const marker of exportAttempts.list()) {
        byIdentity.set(exportAttemptIdentity(marker), marker);
      }
    } catch {
      // Nothing to show; Export reports the storage failure itself.
    }
    for (const [identity, marker] of receivedCreates) {
      byIdentity.set(identity, marker);
    }
    return [...byIdentity.values()];
  }

  /**
   * Saves the Export records of the known Remote log ids `select` picks, with no Tracker call.
   * True when each one was saved.
   */
  async function finishKnown(select: (marker: ExportAttempt) => boolean): Promise<boolean> {
    let finished = true;
    await exclusively(async () => {
      const known = unresolved().filter(
        (marker) => marker.recovery.status === 'known' && select(marker),
      );
      for (const marker of known) {
        await finalizeMarker(marker.taskId, marker);
        finished &&= progress.value[marker.taskId] === 'done';
      }
    });
    return finished;
  }

  /** Forgets lost attempts whose Task day is Sent now, by whichever route it was recorded. */
  async function forgetSent(isSent: (marker: ExportAttempt) => boolean): Promise<void> {
    try {
      await exportAttempts.transaction((markers) => {
        const kept = markers.filter(
          (marker) => marker.recovery.status !== 'unknown' || !isSent(marker),
        );
        markers.splice(0, markers.length, ...kept);
      });
    } catch {
      // The store is unavailable; the markers stay until it can be written.
    }
  }

  return {
    outcomes,
    progress,
    isRunning,
    completedCount,
    totalCount,
    runExport,
    exportAgain,
    finishKnown,
    forgetSent,
    unresolved,
  };
}
