import { computed, ref, shallowRef, watch } from 'vue';
import type { Ref } from 'vue';
import { EXTENSION_ERROR_MESSAGE_KEYS } from '@osi/time-tracker-extension-protocol';
import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import type {
  RemoteSyncConfigSurfaceDto,
  RemoteSyncDayDto,
  RemoteSyncDayRowDto,
  RemoteSyncIssueRefDto,
  RemoteSyncRowState,
} from '../../shared/types/remote-sync-day';
import type {
  CleanupRemoteExportResultDto,
  FinalizeRemoteExportResultDto,
  LinkRemoteEntryDto,
} from '../../shared/types/remote-export';
import type { ReassignTimeEntriesDto, TimeEntryDto } from '../../shared/types/time-entry';
import type { TrackerDto } from '../../shared/types/tracker';
import { resolveDefaultExportComment, resolveExportComment } from '~~/shared/utils/export-comment';
import { computeInTrackerSummary } from '~~/shared/utils/compute-in-tracker-summary';
import { exportAttemptConcerns, exportAttemptIdentity } from '~/utils/remote/export-attempts';
import type { ExportAttempt, ExportAttemptStore } from '~/utils/remote/export-attempts';
import { extractCaughtMessageKey } from '~/utils/extract-message-key';
import { formatDurationValue } from '~/utils/format-duration';
import type { RemoteActivitiesState } from './use-remote-activities';
import type { RemoteDayLogsState } from './use-remote-day-logs';
import type { FinalizeExportBody, SyncExportTaskInput } from './use-sync-export';

/** The server routes a Remote Sync day calls, injected so tests can stand in for them. */
export interface RemoteSyncDayServer {
  loadDay(date: string): Promise<RemoteSyncDayDto>;
  reassignEntries(body: ReassignTimeEntriesDto): Promise<Array<TimeEntryDto>>;
  finalizeExport(body: FinalizeExportBody): Promise<FinalizeRemoteExportResultDto>;
  linkRemoteLog(body: LinkRemoteEntryDto): Promise<FinalizeRemoteExportResultDto>;
  deleteExport(exportId: string): Promise<CleanupRemoteExportResultDto>;
}

/** Why a Task of the day stays out of the export, in the order the export review tells them. */
export const EXCLUSION_REASONS = [
  'needsAttention',
  'noActivityChosen',
  'zeroDuration',
  'unlinked',
  'issueInOtherTracker',
  'activityUnavailable',
  'noProject',
  'noTracker',
  'localProject',
  'unsupported',
  'noActivityAvailable',
] as const;
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

/**
 * An earlier Export of the row's Task day that this browser has not settled: `unverified` when
 * its result was lost (an Unverified Export: the user matches its Remote log or exports again),
 * `unsaved` when its Remote log id is known but saving its Export record failed again (Retry).
 */
export type ExportRecovery = { status: 'unverified' } | { status: 'unsaved'; remoteLogId: string };

/**
 * A row's state kind: Ready, Sent, Loading while activities load, blocked by something the user
 * can fix (no Project, a failed load, an Unverified Export), excluded by design (a local Project),
 * or pending: a gap its own field already shows (the "Link issue" picker, an empty Activity) or
 * the page's alert tells (a failed load it retries), which needs no state mark.
 */
export type SyncRowKind = 'ready' | 'sent' | 'loading' | 'blocked' | 'excluded' | 'pending';

/** What one Task row of the day shows and allows, derived from the day, the Trackers and edits. */
export interface RemoteSyncRowView {
  row: RemoteSyncDayRowDto;
  state: RemoteSyncRowState;
  /** Needs attention before the row can be exported; never on a Sent row. */
  exportRecovery: ExportRecovery | null;
  /** An Unverified Export row with an Activity and time to send again. */
  canExportAgain: boolean;
  kind: SyncRowKind;
  /** Not exportable by design, with nothing to fix on this page. */
  excluded: boolean;
  /** Ready with time to send, but no Activity chosen yet. */
  awaitsActivity: boolean;
  canEdit: boolean;
  showEditors: boolean;
  /** The Remote issue as the page uses it: null for a link kept from another Tracker. */
  issueRef: RemoteSyncIssueRefDto | null;
  /** The row's Tracker as the issue picker and Tracker connection take it. */
  tracker: TrackerDto | null;
  linkable: boolean;
  activities: RemoteActivitiesState;
  /** A failed Activity load that the page alert already tells and retries. */
  activityFailureCovered: boolean;
  selectedActivityId: string | undefined;
  remoteLogs: RemoteDayLogsState;
  trackedSeconds: number;
  /** The Export duration: the Rounding rule's result or the user's override. */
  exportSeconds: number;
  /**
   * What the row adds to the day's export: its Export duration when Ready, the last Export when
   * Sent, nothing when it needs attention.
   */
  toSendSeconds: number;
  /** An Export duration shown read-only while the row's Activities failed to load. */
  readOnlyToSend: boolean;
  shownToSendSeconds: number;
  deltaSeconds: number;
  toSendInput: string;
  comment: string;
  exportable: boolean;
  exclusionReason: ExclusionReason | null;
}

/** Why Export is disabled, or null when it is available or running. */
export type ExportBlock =
  | { reason: 'trackersUnreachable' }
  | { reason: 'needsActivity'; count: number }
  | { reason: 'nothingReady' };

/** The page alert's facts about failed Trackers: those that did not answer, and the rest by reason. */
export interface TrackerOutage {
  unanswered: Array<string>;
  /** Whether a Tracker that did not answer also failed to load Activities. */
  activitiesToo: boolean;
  byReason: Array<{ messageKey: string; trackers: Array<string> }>;
  retryable: boolean;
}

export type RemoteSyncCommandResult = { ok: true } | { ok: false; messageKey: string };

function trackerOf(config: RemoteSyncConfigSurfaceDto): TrackerDto {
  return {
    id: config.id,
    name: '',
    systemType: config.systemType,
    baseUrl: config.baseUrl,
    directBrowserAccess: config.directBrowserAccess,
    roundingRule: config.roundingRule,
    createdAt: '',
    updatedAt: '',
  };
}

/**
 * A Task's Remote issue as Remote Sync uses it. A link kept from another Tracker than the
 * Project's is history: nothing is shown, read or exported for it.
 */
function issueRefOf(row: RemoteSyncDayRowDto): RemoteSyncIssueRefDto | null {
  const ref = row.issueRef;
  return ref && row.config && ref.trackerId !== row.config.id ? null : ref;
}

function trackedSecondsOf(row: RemoteSyncDayRowDto): number {
  return row.entries.reduce((sum, entry) => sum + entry.durationSeconds, 0);
}

function lastExportDuration(row: RemoteSyncDayRowDto): number {
  let latest = row.exports[0];
  for (const record of row.exports) {
    if (!latest || record.createdAt > latest.createdAt) {
      latest = record;
    }
  }
  return latest?.exportDurationSeconds ?? 0;
}

/** Rows not exportable by design: a local Project, an unsupported system, no Activity at all. */
function isExcluded(row: RemoteSyncDayRowDto, state: RemoteSyncRowState): boolean {
  return (
    state === 'system_not_implemented' ||
    state === 'no_activity' ||
    (state === 'no_tracker' && !row.trackerName)
  );
}

function exclusionReasonOf(
  row: RemoteSyncDayRowDto,
  state: RemoteSyncRowState,
  exportable: boolean,
  exportSeconds: number,
  exportRecovery: ExportRecovery | null,
): ExclusionReason | null {
  if (exportRecovery) {
    return 'needsAttention';
  }
  switch (state) {
    case 'sent':
      return null;
    case 'manageable':
      if (exportable) {
        return null;
      }
      return exportSeconds === 0 ? 'zeroDuration' : 'noActivityChosen';
    case 'no_project':
      return 'noProject';
    case 'no_tracker':
      return row.trackerName ? 'noTracker' : 'localProject';
    case 'system_not_implemented':
      return 'unsupported';
    case 'unlinked':
      return 'unlinked';
    case 'issue_in_other_tracker':
      return 'issueInOtherTracker';
    case 'no_activity':
      return 'noActivityAvailable';
    default:
      return 'activityUnavailable';
  }
}

/**
 * The Remote Sync day session: loads a day, its Activities and Remote logs, derives each Task
 * row's state, Export duration and Export comment, and runs Export with its per-Task outcomes and
 * the refresh after it, matching and deleting Remote logs. Trackers are reached through the
 * Tracker connection and the server through `server`; the page renders `rows` and translates
 * the reasons. Call in `setup`.
 */
export function useRemoteSyncDay(options: {
  date: Ref<string>;
  server: RemoteSyncDayServer;
  /** Tests pass an in-memory store; the page keeps the browser's. */
  exportAttempts?: ExportAttemptStore;
}) {
  const { date, server } = options;
  const { effective } = useProfile();

  const {
    data,
    pending,
    error,
    refresh: refreshDay,
  } = useAsyncData(
    () => `sync-day-${date.value}`,
    async () => ({
      ...(await server.loadDay(date.value)),
      // When the server measured a running entry, so its part of the untitled bucket can be
      // told apart from the completed time there.
      fetchedAt: Date.now(),
    }),
    { watch: [date] },
  );
  async function refresh() {
    await refreshDay();
  }

  const dayRows = computed(() => data.value?.rows ?? []);
  const untitledTotal = computed(() => data.value?.untitledTotalSeconds ?? 0);

  const activitySelections = ref<Partial<Record<string, string | null>>>({});
  const comments = ref<Partial<Record<string, string>>>({});
  const reconciling = ref(false);

  const activities = useRemoteActivities();
  const remoteLogs = useRemoteDayLogs(date);
  const durations = useRoundedDurations();

  const exporter = useSyncExport({
    createTimeEntry: (config, input) => remoteLogs.clientFor(config).createTimeEntry(input),
    finalizeExport: (body) => server.finalizeExport(body),
    onTaskFinalized: async (trackerId) => {
      await reloadRemoteLogsOf(trackerId);
    },
    exportAttempts: options.exportAttempts,
  });
  /** This browser's unsettled Export attempts, as of the last load of the day. */
  const unsettled = shallowRef<Array<ExportAttempt>>([]);

  watch(date, () => {
    activitySelections.value = {};
    comments.value = {};
    durations.overrides.value = {};
    durations.inputText.value = {};
  });

  // --- Derivations -------------------------------------------------------------------------

  function activitiesOf(row: RemoteSyncDayRowDto) {
    return activities.stateFor(row.config, issueRefOf(row)?.remoteIssueId);
  }

  function remoteLogsOf(row: RemoteSyncDayRowDto) {
    return remoteLogs.logsFor(row.config?.id, issueRefOf(row)?.remoteIssueId);
  }

  function stateOf(row: RemoteSyncDayRowDto): RemoteSyncRowState {
    let activityStatus: 'loading' | 'error' | 'empty' | 'available' | undefined;
    if (issueRefOf(row) && row.config) {
      const state = activitiesOf(row);
      if (state.loading || !state.loaded) {
        activityStatus = 'loading';
      } else if (state.errorKey) {
        activityStatus = 'error';
      } else if (state.options.length === 0) {
        activityStatus = 'empty';
      } else {
        activityStatus = 'available';
      }
    }
    return deriveRemoteSyncRowState({
      hasProject: !!row.projectName,
      hasTracker: !!row.config || !!row.trackerName,
      config: row.config,
      issueTrackerId: row.issueRef?.trackerId ?? null,
      hasExports: row.exports.length > 0,
      activityStatus,
    });
  }

  function exportSecondsOf(row: RemoteSyncDayRowDto): number {
    if (!row.config) {
      return trackedSecondsOf(row);
    }
    return durations.computedSeconds(row.taskId, trackedSecondsOf(row), row.config.roundingRule);
  }

  /** The row's Task day as Export attempts name it; null without a Tracker to export to. */
  function taskDayOf(row: RemoteSyncDayRowDto) {
    if (!row.config) {
      return null;
    }
    return {
      trackerId: row.config.id,
      taskId: row.taskId,
      spentOn: date.value,
      entryIds: row.entries.map((entry) => entry.id),
    };
  }

  /** The unsettled Export attempts of the row's Task day. */
  function unsettledOf(row: RemoteSyncDayRowDto): Array<ExportAttempt> {
    const taskDay = taskDayOf(row);
    if (!taskDay) {
      return [];
    }
    return unsettled.value.filter((marker) => exportAttemptConcerns(marker, taskDay));
  }

  function exportRecoveryOf(
    row: RemoteSyncDayRowDto,
    state: RemoteSyncRowState,
  ): ExportRecovery | null {
    if (state === 'sent') {
      return null;
    }
    const markers = unsettledOf(row);
    for (const { recovery } of markers) {
      if (recovery.status === 'known') {
        return { status: 'unsaved', remoteLogId: recovery.remoteLogId };
      }
    }
    return markers.length > 0 ? { status: 'unverified' } : null;
  }

  /** The chosen Activity, else the lost attempt's, else the last Export's, when still offered. */
  function selectedActivityOf(row: RemoteSyncDayRowDto): string | undefined {
    const explicit = activitySelections.value[row.taskId];
    if (explicit !== undefined) {
      return explicit ?? undefined;
    }
    const options = activitiesOf(row).options;
    const candidates = [
      ...unsettledOf(row).map((marker) => marker.recovery.payload.requiredFieldValues.activity),
      row.exports[0]?.requiredFieldValues?.activity,
    ];
    return candidates.find((id) => !!id && options.some((option) => option.id === id));
  }

  /** The day's rows before the facts that need the whole day (the in-tracker summary). */
  const baseRows = computed(() =>
    dayRows.value.map((row) => {
      const state = stateOf(row);
      const exportRecovery = exportRecoveryOf(row, state);
      const exportSeconds = exportSecondsOf(row);
      const selectedActivityId = selectedActivityOf(row);
      // An Unverified Export keeps its editors: Export again sends what they show. An unsaved
      // one has its Remote log already and only saves its record.
      const unsaved = exportRecovery?.status === 'unsaved';
      const canEdit = state === 'manageable' && !unsaved;
      const showEditors = (canEdit || state === 'activity_loading') && !unsaved;
      const sendable = canEdit && exportSeconds > 0;
      let toSendSeconds = 0;
      if (state === 'sent') {
        toSendSeconds = lastExportDuration(row);
      } else if (showEditors && !exportRecovery) {
        toSendSeconds = exportSeconds;
      }
      return {
        row,
        state,
        exportRecovery,
        exportSeconds,
        selectedActivityId,
        canEdit,
        showEditors,
        awaitsActivity: sendable && !selectedActivityId && !exportRecovery,
        toSendSeconds,
        exportable: sendable && !!selectedActivityId && !exportRecovery,
        canExportAgain: exportRecovery?.status === 'unverified' && sendable && !!selectedActivityId,
      };
    }),
  );

  const totals = computed(() =>
    computeRemoteSyncDayTotals(
      baseRows.value.map((view) => ({
        totalSeconds: trackedSecondsOf(view.row),
        toSendSeconds: view.toSendSeconds,
        isSent: view.state === 'sent',
      })),
      untitledCompleted.value,
    ),
  );

  const inTrackerSummary = computed(() =>
    computeInTrackerSummary(
      dayRows.value.flatMap((row) => {
        if (!row.config || !issueRefOf(row)) {
          return [];
        }
        const state = remoteLogsOf(row);
        return [
          {
            trackerId: row.config.id,
            name: row.trackerName ?? row.config.baseUrl,
            loading: state.loading,
            loaded: state.loaded,
            errorKey: state.errorKey,
            logs: state.logs,
          },
        ];
      }),
      totals.value.toSend,
    ),
  );

  /**
   * A failed Activity load the page alert already tells (its Tracker's Remote logs failed too,
   * and the alert's one retry reloads both). An extension failure keeps its own guidance.
   */
  function activityFailureCovered(row: RemoteSyncDayRowDto): boolean {
    const errorKey = activitiesOf(row).errorKey;
    return (
      !!errorKey &&
      !Object.values(EXTENSION_ERROR_MESSAGE_KEYS).some((key) => key === errorKey) &&
      inTrackerSummary.value.status === 'unavailable' &&
      !!remoteLogsOf(row).errorKey
    );
  }

  function kindOf(
    row: RemoteSyncDayRowDto,
    state: RemoteSyncRowState,
    awaitsActivity: boolean,
    exportRecovery: ExportRecovery | null,
  ): SyncRowKind {
    if (exportRecovery) {
      return 'blocked';
    }
    switch (state) {
      case 'manageable':
        return awaitsActivity ? 'pending' : 'ready';
      case 'sent':
        return 'sent';
      case 'activity_loading':
        return 'loading';
      case 'unlinked':
        return row.config ? 'pending' : 'blocked';
      case 'activity_error':
        return activityFailureCovered(row) ? 'pending' : 'blocked';
      default:
        return isExcluded(row, state) ? 'excluded' : 'blocked';
    }
  }

  const rows = computed((): Array<RemoteSyncRowView> =>
    baseRows.value.map((base) => {
      const { row, state, exportSeconds } = base;
      // An outage leaves the duration true: it comes from local time and the Rounding rule.
      const readOnlyToSend = state === 'activity_error' && exportSeconds > 0;
      const shownToSendSeconds = readOnlyToSend ? exportSeconds : base.toSendSeconds;
      return {
        ...base,
        kind: kindOf(row, state, base.awaitsActivity, base.exportRecovery),
        excluded: isExcluded(row, state),
        issueRef: issueRefOf(row),
        tracker: row.config ? trackerOf(row.config) : null,
        linkable: state === 'unlinked' && !!row.config,
        activities: activitiesOf(row),
        activityFailureCovered: activityFailureCovered(row),
        remoteLogs: remoteLogsOf(row),
        trackedSeconds: trackedSecondsOf(row),
        readOnlyToSend,
        shownToSendSeconds,
        deltaSeconds: shownToSendSeconds - trackedSecondsOf(row),
        toSendInput: row.config
          ? durations.displayedInput(row.taskId, trackedSecondsOf(row), row.config.roundingRule)
          : formatDurationValue(trackedSecondsOf(row)),
        comment: comments.value[row.taskId] ?? row.taskName,
        exclusionReason: exclusionReasonOf(
          row,
          state,
          base.exportable,
          exportSeconds,
          base.exportRecovery,
        ),
      };
    }),
  );

  function viewOf(taskId: string): RemoteSyncRowView | undefined {
    return rows.value.find((view) => view.row.taskId === taskId);
  }

  const trackerOutage = computed((): TrackerOutage | null => {
    const summary = inTrackerSummary.value;
    if (summary.status !== 'unavailable') {
      return null;
    }
    const unanswered: Array<string> = [];
    let activitiesToo = false;
    const byReason = new Map<string, Array<string>>();
    for (const tracker of summary.trackers) {
      if (tracker.messageKey === 'error.remoteTimeLogsFetchFailed') {
        unanswered.push(tracker.name);
        activitiesToo ||= rows.value.some(
          (view) =>
            !!view.row.config &&
            (view.row.trackerName ?? view.row.config.baseUrl) === tracker.name &&
            view.state === 'activity_error',
        );
      } else {
        byReason.set(tracker.messageKey, [
          ...(byReason.get(tracker.messageKey) ?? []),
          tracker.name,
        ]);
      }
    }
    return {
      unanswered,
      activitiesToo,
      byReason: [...byReason].map(([messageKey, trackers]) => ({ messageKey, trackers })),
      retryable: summary.trackers.some((tracker) => tracker.retryable),
    };
  });

  const awaitingActivityCount = computed(
    () => rows.value.filter((view) => view.awaitsActivity).length,
  );
  const awaitingActivitySeconds = computed(() =>
    rows.value
      .filter((view) => view.awaitsActivity)
      .reduce((sum, view) => sum + view.toSendSeconds, 0),
  );
  const readyToSendSeconds = computed(() =>
    Math.max(0, totals.value.toSend - awaitingActivitySeconds.value),
  );

  /** Export waits for Trackers whose Activities did not load; the alert or row mark tells it. */
  const exportWaitsForTrackers = computed(() =>
    rows.value.some((view) => view.state === 'activity_error'),
  );

  const exportableRows = computed(() => rows.value.filter((view) => view.exportable));

  const exportBlock = computed((): ExportBlock | null => {
    if (exporter.isRunning.value || exportableRows.value.length > 0) {
      return null;
    }
    if (exportWaitsForTrackers.value) {
      return { reason: 'trackersUnreachable' };
    }
    const count = awaitingActivityCount.value;
    return count > 0 ? { reason: 'needsActivity', count } : { reason: 'nothingReady' };
  });

  /** What Export would send, and the day's other Tasks counted by why they stay out. */
  const exportPlan = computed(() => {
    const included = exportableRows.value.map((view) => ({
      taskId: view.row.taskId,
      comment: resolveExportComment(view.comment, view.row.taskName),
      toSendSeconds: view.toSendSeconds,
      trackerName: view.row.trackerName ?? view.row.config?.baseUrl ?? null,
      issueId: view.issueRef?.remoteIssueId ?? null,
      activityName:
        view.activities.options.find((option) => option.id === view.selectedActivityId)?.name ??
        null,
    }));
    const counts = new Map<ExclusionReason, number>();
    for (const view of rows.value) {
      if (view.exclusionReason) {
        counts.set(view.exclusionReason, (counts.get(view.exclusionReason) ?? 0) + 1);
      }
    }
    return {
      included,
      totalSeconds: included.reduce((sum, row) => sum + row.toSendSeconds, 0),
      excluded: EXCLUSION_REASONS.flatMap((reason) => {
        const count = counts.get(reason);
        return count ? [{ reason, count }] : [];
      }),
    };
  });

  // --- Running Time entry -------------------------------------------------------------------

  // The running Time entry counts in the day total while it runs, as in the Timer view's total.
  const { running, elapsedSeconds } = useTimer();
  const runningInDay = computed(
    () =>
      !!running.value &&
      localDayKeyFromInstant(running.value.startedAt, effective.value.timeZone) === date.value,
  );
  /**
   * Completed untitled time. The server counts a running untitled entry into the bucket up to
   * the moment it answered; that part is taken back out, since the running time is shown live.
   */
  const untitledCompleted = computed(() => {
    const entry = running.value;
    if (!entry || entry.taskId || !runningInDay.value || !data.value) {
      return untitledTotal.value;
    }
    const runningAtFetch = Math.floor((data.value.fetchedAt - Date.parse(entry.startedAt)) / 1000);
    return Math.max(0, untitledTotal.value - Math.max(0, runningAtFetch));
  });
  const runningSeconds = computed(() => (runningInDay.value ? elapsedSeconds.value : 0));
  const liveDayTotal = computed(() => totals.value.dayTotal + runningSeconds.value);
  /**
   * The last live total, held while the day reloads after its running entry stopped or was
   * replaced: the timer drops the running time at once, the reloaded rows hold it only later.
   */
  const heldDayTotal = ref<number | null>(null);
  const dayTotal = computed(() => heldDayTotal.value ?? liveDayTotal.value);

  // The running entry is not part of the loaded rows' completed time: reload once it stops or
  // another one starts, so the rows and totals follow. The watcher sees the total from before
  // the stop as its previous value.
  watch(
    [() => running.value?.id ?? null, liveDayTotal],
    async ([id, total], [previousId, previousTotal]) => {
      if (id === previousId) {
        return;
      }
      heldDayTotal.value = previousId ? Math.max(total, previousTotal) : null;
      try {
        await refresh();
      } finally {
        heldDayTotal.value = null;
      }
    },
  );

  // --- Loading ------------------------------------------------------------------------------

  watch(
    dayRows,
    (list) => {
      const issuesByTracker = new Map<
        string,
        { config: RemoteSyncConfigSurfaceDto; issueIds: Set<string> }
      >();
      for (const row of list) {
        const issueRef = issueRefOf(row);
        if (!row.config || !issueRef) {
          continue;
        }
        const staticState = deriveRemoteSyncRowState({
          hasProject: !!row.projectName,
          hasTracker: true,
          config: row.config,
          issueTrackerId: issueRef.trackerId,
        });
        if (staticState === 'manageable') {
          void activities.ensureLoaded(trackerOf(row.config), issueRef.remoteIssueId);
        }
        if (!isImplementedTrackerSystemType(row.config.systemType)) {
          continue;
        }
        const bucket = issuesByTracker.get(row.config.id) ?? {
          config: row.config,
          issueIds: new Set<string>(),
        };
        bucket.issueIds.add(issueRef.remoteIssueId);
        issuesByTracker.set(row.config.id, bucket);
      }
      for (const bucket of issuesByTracker.values()) {
        void remoteLogs.ensureLoaded(trackerOf(bucket.config), [...bucket.issueIds]);
      }
      for (const row of list) {
        if (row.taskId in comments.value) {
          continue;
        }
        comments.value = {
          ...comments.value,
          [row.taskId]: resolveDefaultExportComment(
            row.taskName,
            remoteLogsOf(row).logs.map((log) => log.comment),
          ),
        };
      }
    },
    { immediate: true },
  );

  // The default Export comment follows the Remote logs once they load, until the user edits it.
  watch(
    () =>
      dayRows.value.map((row) => {
        const state = remoteLogsOf(row);
        return `${row.taskId}:${state.loaded}:${state.logs.map((log) => log.comment).join('\0')}`;
      }),
    () => {
      for (const row of dayRows.value) {
        const state = remoteLogsOf(row);
        if (!state.loaded) {
          continue;
        }
        const current = comments.value[row.taskId];
        if (current !== undefined && current !== row.taskName) {
          continue;
        }
        const next = resolveDefaultExportComment(
          row.taskName,
          state.logs.map((log) => log.comment),
        );
        if (next !== current) {
          comments.value = { ...comments.value, [row.taskId]: next };
        }
      }
    },
  );

  /** Reloads the day's Remote logs of a Tracker, for every issue of that Tracker. */
  async function reloadRemoteLogsOf(trackerId: string) {
    const rows = dayRows.value.filter((candidate) => candidate.config?.id === trackerId);
    const config = rows[0]?.config;
    if (!config) {
      return;
    }
    const issueIds = rows
      .map((candidate) => issueRefOf(candidate)?.remoteIssueId)
      .filter((id): id is string => !!id);
    await remoteLogs.retry(trackerOf(config), [...new Set(issueIds)]);
  }

  async function reloadRemoteLogs(row: RemoteSyncDayRowDto) {
    if (row.config) {
      await reloadRemoteLogsOf(row.config.id);
    }
  }

  // --- Export recovery ----------------------------------------------------------------------

  /** Days whose known Remote log ids were already finished once in this session. */
  const finishedDays = new Set<string>();

  /**
   * Settles this browser's Export attempts against the loaded day: the first time a day opens,
   * known Remote log ids are recorded (the server only, no Tracker call); lost attempts of a Task
   * day that is Sent now are forgotten. Skipped while an Export runs: it settles afterwards.
   */
  async function settleExportRecovery() {
    if (!data.value || exporter.isRunning.value) {
      return;
    }
    const day = date.value;
    if (!finishedDays.has(day)) {
      finishedDays.add(day);
      const known = exporter
        .unresolved()
        .some((marker) => marker.recovery.status === 'known' && marker.spentOn === day);
      if (known) {
        await exporter.finishKnown((marker) => marker.spentOn === day);
        await refresh();
      }
    }
    const sentDays = dayRows.value.flatMap((row) => {
      const taskDay = row.exports.length > 0 ? taskDayOf(row) : null;
      return taskDay ? [taskDay] : [];
    });
    await exporter.forgetSent((marker) =>
      sentDays.some((taskDay) => exportAttemptConcerns(marker, taskDay)),
    );
    unsettled.value = exporter.unresolved();
  }

  watch(data, () => void settleExportRecovery(), { immediate: true });

  /** Reloads the day and settles the Export attempts against it. */
  async function reloadDay() {
    await refresh();
    await settleExportRecovery();
  }

  async function retryActivities(taskId: string) {
    const view = viewOf(taskId);
    if (!view?.tracker || !view.issueRef) {
      return;
    }
    await activities.retry(view.tracker, view.issueRef.remoteIssueId);
  }

  async function retryRemoteLogs(taskId: string) {
    const view = viewOf(taskId);
    if (view) {
      await reloadRemoteLogs(view.row);
    }
  }

  /**
   * The page alert's one retry: every failed Remote log load and every failed Activity load. A
   * retried Activity scope turns to loading at once, so rows sharing it are retried once.
   */
  function retryFailedLoads() {
    for (const view of rows.value) {
      if (view.remoteLogs.errorKey) {
        void reloadRemoteLogs(view.row);
      }
    }
    for (const view of rows.value) {
      if (activitiesOf(view.row).errorKey) {
        void retryActivities(view.row.taskId);
      }
    }
  }

  // --- Edits --------------------------------------------------------------------------------

  function selectActivity(taskId: string, activityId: string | null | undefined) {
    activitySelections.value = { ...activitySelections.value, [taskId]: activityId ?? null };
  }

  function setComment(taskId: string, comment: string | undefined) {
    comments.value = { ...comments.value, [taskId]: comment ?? '' };
  }

  /** Holds the typed Export duration until `commitExportDuration`. */
  function setExportDurationInput(taskId: string, input: string | undefined) {
    durations.setInput(taskId, input);
  }

  /** Applies the typed Export duration; text that is no duration falls back to the current one. */
  function commitExportDuration(taskId: string) {
    const view = viewOf(taskId);
    if (!view?.row.config) {
      return;
    }
    durations.commit(taskId, view.trackedSeconds, view.row.config.roundingRule);
  }

  /** Drops the typed Export duration and shows the current one again. */
  function cancelExportDurationInput(taskId: string) {
    const view = viewOf(taskId);
    if (!view?.row.config) {
      return;
    }
    durations.setInput(taskId, formatDurationValue(view.exportSeconds));
  }

  // --- Commands -----------------------------------------------------------------------------

  /** Moves the day's Time entries of the row onto the Task linked to the Remote issue. */
  async function linkIssue(
    taskId: string,
    issue: { remoteIssueId: string; cachedTitle: string; cachedRemoteProjectTitle?: string },
  ): Promise<RemoteSyncCommandResult> {
    const view = viewOf(taskId);
    const ids = view?.row.entries.map((entry) => entry.id) ?? [];
    if (!view || ids.length === 0) {
      return { ok: true };
    }
    try {
      await server.reassignEntries({
        ids,
        remoteIssueId: issue.remoteIssueId,
        cachedTitle: issue.cachedTitle,
        cachedRemoteProjectTitle: issue.cachedRemoteProjectTitle,
      });
      // The row key (taskId) and its issue flip in place after the move.
      await refresh();
      if (view.tracker) {
        void activities.ensureLoaded(view.tracker, issue.remoteIssueId);
        void remoteLogs.ensureLoaded(view.tracker, [issue.remoteIssueId], true);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, messageKey: extractCaughtMessageKey(err, 'error.unexpected') };
    }
  }

  /**
   * Exports every Ready row with an Activity and time to send, then reloads the day. Null when
   * nothing is ready; otherwise whether every Task succeeded (`exportProgress` has each one).
   */
  async function exportReady(): Promise<{ allSucceeded: boolean } | null> {
    const candidates = exportableRows.value;
    if (candidates.length === 0) {
      return null;
    }
    await exporter.runExport(candidates.map(exportInputOf));
    await reloadDay();
    return {
      allSucceeded: candidates.every((view) => exporter.progress.value[view.row.taskId] === 'done'),
    };
  }

  /** What exporting the row sends: its Remote issue, Activity, Export duration and comment. */
  function exportInputOf(view: RemoteSyncRowView): SyncExportTaskInput {
    return {
      row: view.row,
      // SAFETY: only manageable rows with an Activity export, so a Tracker and a Remote issue exist.
      config: view.tracker!,
      remoteIssueId: view.issueRef!.remoteIssueId,
      activityId: view.selectedActivityId!,
      durationSeconds: view.exportSeconds,
      entryIds: view.row.entries.map((entry) => entry.id),
      spentOn: date.value,
      comment: view.comment,
    };
  }

  /** The outcome of the one Task an `exportAgain` or `retryExportRecord` ran. */
  function commandOutcome(taskId: string): RemoteSyncCommandResult {
    if (exporter.progress.value[taskId] === 'done') {
      return { ok: true };
    }
    return {
      ok: false,
      messageKey: exporter.outcomes.value[taskId]?.messageKey ?? 'error.unexpected',
    };
  }

  /**
   * Exports an Unverified Export row again, as its editors show it. The caller warns first that
   * the lost Export may have created its Remote log already, so this one may be a duplicate.
   */
  async function exportAgain(taskId: string): Promise<RemoteSyncCommandResult> {
    const view = viewOf(taskId);
    if (!view?.canExportAgain) {
      return { ok: true };
    }
    await exporter.exportAgain(exportInputOf(view));
    await reloadDay();
    return commandOutcome(taskId);
  }

  /** Saves the Export record of the row's known Remote log id again, with no Tracker call. */
  async function retryExportRecord(taskId: string): Promise<RemoteSyncCommandResult> {
    const view = viewOf(taskId);
    if (view?.exportRecovery?.status !== 'unsaved') {
      return { ok: true };
    }
    const known = unsettledOf(view.row).filter((marker) => marker.recovery.status === 'known');
    const attempts = new Set(known.map(exportAttemptIdentity));
    const finished = await exporter.finishKnown((marker) =>
      attempts.has(exportAttemptIdentity(marker)),
    );
    await reloadDay();
    // Outcomes are kept by the Task the attempt was made for, which its entries may have left.
    return finished ? { ok: true } : commandOutcome(known[0]?.taskId ?? taskId);
  }

  /** Records a Remote log found in the Tracker as the row's Export (Reconciliation). */
  async function matchRemoteLog(
    taskId: string,
    log: RemoteTimeLogDto,
  ): Promise<RemoteSyncCommandResult> {
    const view = viewOf(taskId);
    if (!view?.row.config) {
      return { ok: true };
    }
    reconciling.value = true;
    try {
      await server.linkRemoteLog({
        taskId,
        trackerId: view.row.config.id,
        localDate: date.value,
        spentOn: log.spentOn,
        remoteIssueId: log.remoteIssueId,
        remoteLogId: log.remoteLogId,
        exportDurationSeconds: log.durationSeconds,
        requiredFieldValues: log.activityId ? { activity: log.activityId } : {},
      });
      await reloadDay();
      await reloadRemoteLogs(view.row);
      return { ok: true };
    } catch (err) {
      return { ok: false, messageKey: extractCaughtMessageKey(err, 'error.unexpected') };
    } finally {
      reconciling.value = false;
    }
  }

  /** Deletes a Remote log from the Tracker, then its Export record. */
  async function deleteRemoteLog(
    taskId: string,
    remoteLogId: string,
    exportId: string,
  ): Promise<RemoteSyncCommandResult> {
    const view = viewOf(taskId);
    if (!view?.tracker) {
      return { ok: true };
    }
    reconciling.value = true;
    try {
      const outcome = await remoteLogs.clientFor(view.tracker).deleteTimeEntry(remoteLogId);
      if (outcome.status !== 'deleted' && outcome.status !== 'not_found') {
        return { ok: false, messageKey: outcome.messageKey };
      }
      await server.deleteExport(exportId);
      await reloadDay();
      await reloadRemoteLogs(view.row);
      return { ok: true };
    } catch (err) {
      return { ok: false, messageKey: extractCaughtMessageKey(err, 'error.unexpected') };
    } finally {
      reconciling.value = false;
    }
  }

  return {
    pending,
    error,
    rows,
    untitledSeconds: untitledCompleted,
    /** The day's completed time; `dayTotal` adds the running Time entry of this day, live. */
    completedSeconds: computed(() => totals.value.dayTotal),
    dayTotal,
    runningInDay,
    runningSeconds,
    inTrackerSummary,
    trackerOutage,
    readyToSendSeconds,
    awaitingActivitySeconds,
    exportWaitsForTrackers,
    exportBlock,
    exportPlan,
    exporting: exporter.isRunning,
    exportProgress: exporter.progress,
    exportOutcomes: exporter.outcomes,
    exportCompletedCount: exporter.completedCount,
    exportTotalCount: exporter.totalCount,
    reconciling,
    selectActivity,
    setComment,
    setExportDurationInput,
    commitExportDuration,
    cancelExportDurationInput,
    retryActivities,
    retryRemoteLogs,
    retryFailedLoads,
    linkIssue,
    exportReady,
    exportAgain,
    retryExportRecord,
    matchRemoteLog,
    deleteRemoteLog,
  };
}
