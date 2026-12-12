<script setup lang="ts">
import { EXTENSION_ERROR_MESSAGE_KEYS } from '@osi/time-tracker-extension-protocol';
import type {
  RemoteSyncConfigSurfaceDto,
  RemoteSyncDayDto,
  RemoteSyncDayRowDto,
  RemoteSyncRowState,
} from '~~/shared/types/remote-sync-day';
import type { TrackerDto } from '~~/shared/types/tracker';
import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import { resolveDefaultExportComment, resolveExportComment } from '~~/shared/utils/export-comment';
import { computeInTrackerSummary } from '~~/shared/utils/compute-in-tracker-summary';
import type { ColumnDefinition } from '~/components/ColumnList.vue';
import type { SyncRowKind } from '~/components/sync/SyncDayRow.vue';
import type {
  ExportDialogExcluded,
  ExportDialogIncludedRow,
} from '~/components/sync/SyncExportDialog.vue';
import type { ActivityByTask, ExportCommentsByTask } from '~/types/sync-ui-maps';

const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();
const toast = useAppToast();
const confirm = useAppConfirm();
const { $csrfFetch } = useNuxtApp();
const { effective } = useProfile();
// Forwards the incoming request cookies during SSR so the day aggregate is
// authenticated the same way as browser navigations (plain $fetch is not).
const requestFetch = useRequestFetch();

const date = computed(() => String(route.params.date));
usePageTitle(() => t('remoteSync.pageTitle'));

const {
  data,
  pending,
  error: fetchError,
  refresh,
} = useAsyncData<RemoteSyncDayDto & { fetchedAt: number }>(
  () => `sync-day-${date.value}`,
  async () => ({
    ...(await requestFetch<RemoteSyncDayDto>('/api/sync/day', {
      query: { date: date.value },
    })),
    // When the server measured a running entry, so its part of the untitled bucket can be told
    // apart from the completed time there.
    fetchedAt: Date.now(),
  }),
  { watch: [date] },
);

const rows = computed(() => data.value?.rows ?? []);
const untitledTotal = computed(() => data.value?.untitledTotalSeconds ?? 0);
const isEmpty = computed(
  () => !pending.value && !fetchError.value && rows.value.length === 0 && untitledTotal.value === 0,
);

/**
 * The day in the Timer view's day-heading format (`formatDayHeading`, "Sobota, 7 listopada"), a
 * short form for phones, both standing alone in the stepper and so capitalised, and the plain date
 * the export review and the issue picker name inside a sentence ("7 listopada"); a day of
 * the user's current year leaves the year out, as every single day the app names does.
 * SSR and hydration keep the ISO date so Node vs browser `toLocaleDateString` cannot mismatch;
 * format after mount.
 */
const dayLabels = ref({ long: date.value, short: date.value, plain: date.value });
function refreshDayLabels() {
  const currentYear = Number(
    localDayKeyFromInstant(new Date().toISOString(), effective.value.timeZone).slice(0, 4),
  );
  const sameYear = Number(date.value.slice(0, 4)) === currentYear;
  dayLabels.value = {
    long: standaloneDate(formatDayHeading(date.value, locale.value, { currentYear }), locale.value),
    short: standaloneDate(
      new Date(`${date.value}T12:00:00Z`).toLocaleDateString(locale.value, {
        weekday: 'short',
        year: sameYear ? undefined : 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }),
      locale.value,
    ),
    plain: formatDayHeading(date.value, locale.value, { weekday: false, currentYear }),
  };
}
watch([date, locale], refreshDayLabels);
onMounted(refreshDayLabels);

// The running Time entry counts in the day total while it runs, as in the Timer view's total.
const { running, elapsedSeconds } = useTimer();
const runningInDay = computed(
  () =>
    !!running.value &&
    localDayKeyFromInstant(running.value.startedAt, effective.value.timeZone) === date.value,
);
/**
 * Completed untitled time. The server counts a running untitled entry into the bucket up to the
 * moment it answered; that part is taken back out, since the running time is shown live.
 */
const untitledCompleted = computed(() => {
  const entry = running.value;
  if (!entry || entry.taskId || !runningInDay.value || !data.value) return untitledTotal.value;
  const runningAtFetch = Math.floor((data.value.fetchedAt - Date.parse(entry.startedAt)) / 1000);
  return Math.max(0, untitledTotal.value - Math.max(0, runningAtFetch));
});
const runningSeconds = computed(() => (runningInDay.value ? elapsedSeconds.value : 0));

function toPickerConfig(config: RemoteSyncConfigSurfaceDto): TrackerDto {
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

// --- Local page orchestration state (parallel named task-keyed maps) ---
const activitySelections = ref<ActivityByTask>({});
const expanded = ref<Record<string, boolean>>({});
const exportComments = ref<ExportCommentsByTask>({});
const editingTitleTaskId = ref<string | null>(null);
const titleEditSnapshot = ref<Record<string, string>>({});
const editingToSendTaskId = ref<string | null>(null);
const exportDialogOpen = ref(false);
const reconciling = ref(false);

/**
 * Narrow layout (`SYNC_NARROW`): the chevron (and the state mark under it), the text, the durations,
 * the actions. Under a coarse pointer the chevron's column holds its 44px lane and 8px more, so the
 * Export comment's field, which hangs 8px before the text, starts 8px after the lane. The durations
 * column is as wide as its values, so line 3 gives the Activity the rest; the actions column holds
 * a 44px target under a coarse pointer.
 */
const narrowColumns =
  'max(1.5rem, calc(var(--touch-target-min) + 0.5rem)) minmax(0,1fr) auto max(1.75rem,var(--touch-target-min))';
/**
 * The medium layout (a tablet): each Task takes two lines on the same columns. Line 1 the chevron,
 * the state, a wide Export comment and the Issue across to the Export duration's edge; line 2,
 * from the Export comment's start, the Activity, then Tracked time, the Export duration and the
 * actions. The Activity column is folded away, and the chevron and state columns widen so their
 * 44px touch targets stand 8px apart (the state centred in its column). `SYNC_MEDIUM` holds the
 * moved cells' places and captions'.
 */
const columns = computed(
  () =>
    [
      { key: 'expand', track: '1.5rem', medium: { track: '2rem' } },
      {
        key: 'state',
        track: '1.5rem',
        header: t('remoteSync.columns.state'),
        headerSrOnly: true,
        medium: { track: '2.5rem' },
      },
      // Title, issue and activity share the flexible width, sized to what each holds at desktop
      // width: the activity column fits its "Wybierz czynność" select (160px) and no more, and
      // the export comment and the issue split the rest about evenly: the issue keeps room for a
      // usual title, and a Task-length comment fits its field with room to spare. Longer ones give
      // way with an ellipsis (the issue number never truncates).
      {
        key: 'title',
        track: { fr: 1, min: '8rem' },
        header: t('remoteSync.columns.title'),
        medium: { track: { fr: 2, min: '10rem' } },
        narrowHeader: SYNC_NARROW.title,
      },
      {
        key: 'issue',
        track: { fr: 1.12, min: '6rem' },
        header: t('remoteSync.columns.issue'),
        medium: { track: { fr: 1, min: '4rem' }, header: SYNC_MEDIUM.issue },
        narrowHeader: SYNC_NARROW.issueCaption,
      },
      {
        key: 'activity',
        track: { fr: 0.5, min: '10rem' },
        header: t('remoteSync.columns.activity'),
        medium: { track: '0rem', header: SYNC_MEDIUM.activity },
        narrowHeader: SYNC_NARROW.activity,
      },
      // Tracked time fits its header; the Export duration column is wider than its header by
      // the list's 24px gutter less the 12px column gap, so the two end-aligned headers stand
      // 24px apart (its frame hangs into the gap). The room comes from the text columns.
      {
        key: 'tracked',
        track: '4.75rem',
        header: t('remoteSync.columns.tracked'),
        align: 'end',
        medium: { header: SYNC_MEDIUM.tracked },
        narrowHeader: SYNC_NARROW.tracked,
      },
      {
        key: 'toSend',
        track: '6.5rem',
        header: t('remoteSync.columns.toSend'),
        align: 'end',
        medium: { header: SYNC_MEDIUM.toSend },
        narrowHeader: SYNC_NARROW.toSend,
      },
      // One 28px action tile (the expanded block's reconcile action) plus the band's
      // 8px end inset, so the tile never sits flush on the inset's edge; under a coarse pointer
      // a 44px column whose target the tile centres in.
      { key: 'actions', track: '2.25rem', touchTarget: true },
    ] satisfies ColumnDefinition[],
);

const {
  ensureLoaded: ensureActivitiesLoaded,
  retry: retryActivitiesLoaded,
  stateFor: activitiesStateFor,
} = useRemoteActivities();

const {
  ensureLoaded: ensureRemoteLogsLoaded,
  retry: retryRemoteLogsLoaded,
  logsFor: remoteLogsStateFor,
  clientFor,
} = useRemoteDayLogs(date);

const {
  computedSeconds: roundedComputedSeconds,
  displayedInput: roundedDisplayedInput,
  setInput: setRoundedInput,
  commit: commitRoundedDuration,
  overrides: roundedOverrides,
  inputText: roundedInputText,
} = useRoundedDurations();

const {
  progress: exportProgress,
  isRunning: exporting,
  completedCount: exportCompletedCount,
  totalCount: exportTotalCount,
  runExport,
} = useSyncExport({
  createTimeEntry: (config, input) => clientFor(config).createTimeEntry(input),
  finalizeExport: (body) =>
    $csrfFetch('/api/sync/export', {
      method: 'POST',
      body,
    }),
  onTaskFinalized: async (row) => {
    await retryRemoteLogs(row);
  },
});

function resetUiState() {
  activitySelections.value = {};
  expanded.value = {};
  exportComments.value = {};
  editingTitleTaskId.value = null;
  titleEditSnapshot.value = {};
  editingToSendTaskId.value = null;
  roundedOverrides.value = {};
  roundedInputText.value = {};
  exportDialogOpen.value = false;
}

watch(date, () => {
  resetUiState();
});

/**
 * The Task's Remote issue as this page uses it. A link kept from another Tracker than the
 * Project's is history: nothing is shown, read or exported for it.
 */
function issueRefFor(row: RemoteSyncDayRowDto) {
  const ref = row.issueRef;
  return ref && row.config && ref.trackerId !== row.config.id ? null : ref;
}

function selectedIdsFor(row: RemoteSyncDayRowDto): string[] {
  return row.entries.map((entry) => entry.id);
}

function selectedSecondsFor(row: RemoteSyncDayRowDto): number {
  return row.entries.reduce((sum, entry) => sum + entry.durationSeconds, 0);
}

function activityStatusFor(
  row: RemoteSyncDayRowDto,
): 'loading' | 'error' | 'empty' | 'available' | undefined {
  if (!issueRefFor(row) || !row.config) return undefined;
  const state = activitiesFor(row);
  if (state.loading || !state.loaded) return 'loading';
  if (state.errorKey) return 'error';
  if (state.options.length === 0) return 'empty';
  return 'available';
}

function stateFor(row: RemoteSyncDayRowDto): RemoteSyncRowState {
  return deriveRemoteSyncRowState({
    hasProject: !!row.projectName,
    hasTracker: !!row.config || !!row.trackerName,
    config: row.config,
    issueTrackerId: row.issueRef?.trackerId ?? null,
    hasExports: row.exports.length > 0,
    activityStatus: activityStatusFor(row),
  });
}

function reasonKeyFor(row: RemoteSyncDayRowDto): string {
  const state = stateFor(row);
  switch (state) {
    case 'no_project':
      return t('remoteSync.state.noProject');
    case 'no_tracker':
      return t('remoteSync.state.noTracker');
    case 'system_not_implemented':
      return t('remoteSync.state.systemNotImplemented', { systemType: row.config?.systemType });
    case 'unlinked':
      return t('remoteSync.state.unlinked');
    case 'issue_in_other_tracker':
      return t('remoteSync.state.issueInOtherTracker');
    case 'activity_loading':
      return t('remoteSync.state.activityLoading');
    case 'activity_error':
      return t('remoteSync.state.activityError');
    case 'no_activity':
      return t('remoteSync.state.noActivity');
    case 'sent':
      return t('remoteSync.state.sent');
    default:
      return awaitsActivity(row)
        ? t('remoteSync.state.needsActivity')
        : t('remoteSync.state.manageable');
  }
}

/**
 * A short read-only reason for a row that shows no issue and cannot be linked, shown quietly in
 * its issue cell; the full reason stays on the state indicator.
 */
function issueReasonFor(row: RemoteSyncDayRowDto): string | null {
  switch (stateFor(row)) {
    case 'no_project':
      return t('remoteSync.shortReason.noProject');
    case 'no_tracker':
      return t(
        row.trackerName
          ? 'remoteSync.shortReason.noTracker'
          : 'remoteSync.shortReason.localProject',
      );
    case 'system_not_implemented':
      return t('remoteSync.shortReason.systemNotImplemented');
    case 'issue_in_other_tracker':
      return t('remoteSync.shortReason.issueInOtherTracker');
    default:
      return null;
  }
}

/**
 * Rows that are not exportable by design, with nothing to fix on this page: a local Project (no
 * Tracker at all), an unsupported system, or an issue whose tracker offers no activity.
 */
function isExcluded(row: RemoteSyncDayRowDto): boolean {
  const state = stateFor(row);
  return (
    state === 'system_not_implemented' ||
    state === 'no_activity' ||
    (state === 'no_tracker' && !row.trackerName)
  );
}

/**
 * The row's state indicator kind. A row the user can fix (no Project, a missing Tracker, a failed
 * load) needs attention, in amber; a deliberate exclusion is neutral. A gap the row's own field
 * shows (the "Link issue" picker, an empty Activity) is pending, with no mark of its own: the
 * header's reason line counts it.
 */
function stateKindFor(row: RemoteSyncDayRowDto): SyncRowKind {
  switch (stateFor(row)) {
    case 'manageable':
      return awaitsActivity(row) ? 'pending' : 'ready';
    case 'sent':
      return 'sent';
    case 'activity_loading':
      return 'loading';
    case 'unlinked':
      return row.config ? 'pending' : 'blocked';
    case 'activity_error':
      return activityFailureCovered(row) ? 'pending' : 'blocked';
    default:
      return isExcluded(row) ? 'excluded' : 'blocked';
  }
}

/** The short label of the row's state kind, the first part of its tooltip and name. */
function kindLabelFor(row: RemoteSyncDayRowDto): string {
  const state = stateFor(row);
  if (state === 'manageable' && !awaitsActivity(row)) return t('remoteSync.kind.ready');
  if (state === 'sent') return t('remoteSync.kind.sent');
  if (state === 'activity_loading') return t('remoteSync.kind.loading');
  return t(isExcluded(row) ? 'remoteSync.kind.excluded' : 'remoteSync.kind.blocked');
}

function canEditRow(row: RemoteSyncDayRowDto): boolean {
  return stateFor(row) === 'manageable';
}

/**
 * A Ready row with time to send but no activity chosen yet: a fixable gap its empty Activity field
 * shows, like a row without an issue shows its "Link issue" picker.
 */
function awaitsActivity(row: RemoteSyncDayRowDto): boolean {
  return canEditRow(row) && !isZeroDuration(row) && !selectedActivity(row);
}

function showEditorsFor(row: RemoteSyncDayRowDto): boolean {
  const state = stateFor(row);
  return state === 'manageable' || state === 'activity_loading';
}

function roundedSecondsFor(row: RemoteSyncDayRowDto): number {
  if (!row.config) return selectedSecondsFor(row);
  return roundedComputedSeconds(row.taskId, selectedSecondsFor(row), row.config.roundingRule);
}

function displayedRoundedInput(row: RemoteSyncDayRowDto): string {
  if (!row.config) return formatDurationValue(selectedSecondsFor(row));
  return roundedDisplayedInput(row.taskId, selectedSecondsFor(row), row.config.roundingRule);
}

function onRoundedInputChange(row: RemoteSyncDayRowDto, value: string | undefined) {
  setRoundedInput(row.taskId, value);
}

function commitRounded(row: RemoteSyncDayRowDto) {
  if (!row.config) return;
  commitRoundedDuration(row.taskId, selectedSecondsFor(row), row.config.roundingRule);
}

async function startEditToSend(row: RemoteSyncDayRowDto) {
  if (!canEditRow(row) || !row.config) return;
  editingToSendTaskId.value = row.taskId;
  await nextTick();
  const input = document.querySelector<HTMLInputElement>(
    `[data-testid="remote-sync-to-send-input-${row.taskId}"]`,
  );
  input?.focus();
  input?.select();
}

function commitEditToSend(row: RemoteSyncDayRowDto) {
  if (editingToSendTaskId.value !== row.taskId) return;
  commitRounded(row);
  editingToSendTaskId.value = null;
}

function cancelEditToSend(row: RemoteSyncDayRowDto) {
  if (editingToSendTaskId.value !== row.taskId) return;
  if (row.config) {
    setRoundedInput(
      row.taskId,
      formatDurationValue(
        roundedComputedSeconds(row.taskId, selectedSecondsFor(row), row.config.roundingRule),
      ),
    );
  }
  editingToSendTaskId.value = null;
}

function isZeroDuration(row: RemoteSyncDayRowDto): boolean {
  return roundedSecondsFor(row) === 0;
}

watch(
  rows,
  (list) => {
    for (const row of list) {
      const issueRef = issueRefFor(row);
      if (row.config && issueRef) {
        const remoteIssueId = issueRef.remoteIssueId;
        const staticState = deriveRemoteSyncRowState({
          hasProject: !!row.projectName,
          hasTracker: true,
          config: row.config,
          issueTrackerId: issueRef.trackerId,
        });
        if (staticState === 'manageable') {
          void ensureActivitiesLoaded(toPickerConfig(row.config), remoteIssueId);
        }
      }
    }
  },
  { immediate: true },
);

function activitiesFor(row: RemoteSyncDayRowDto) {
  return activitiesStateFor(row.config, issueRefFor(row)?.remoteIssueId);
}

function selectedActivity(row: RemoteSyncDayRowDto): string | undefined {
  const explicit = activitySelections.value[row.taskId];
  if (explicit !== undefined) return explicit ?? undefined;
  const options = activitiesFor(row).options;
  const previous = row.exports[0]?.requiredFieldValues?.activity;
  if (previous && options.some((option) => option.id === previous)) return previous;
  return undefined;
}

function onActivityChange(row: RemoteSyncDayRowDto, value: string | null | undefined) {
  activitySelections.value = { ...activitySelections.value, [row.taskId]: value ?? null };
}

async function retryActivities(row: RemoteSyncDayRowDto) {
  const remoteIssueId = issueRefFor(row)?.remoteIssueId;
  if (!row.config || !remoteIssueId) return;
  await retryActivitiesLoaded(toPickerConfig(row.config), remoteIssueId);
}

watch(
  rows,
  (list) => {
    const byConfig = new Map<
      string,
      { config: RemoteSyncConfigSurfaceDto; issueIds: Set<string> }
    >();
    for (const row of list) {
      const issueId = issueRefFor(row)?.remoteIssueId;
      if (!row.config || !issueId || !isImplementedTrackerSystemType(row.config.systemType)) {
        continue;
      }
      const bucket = byConfig.get(row.config.id) ?? {
        config: row.config,
        issueIds: new Set<string>(),
      };
      bucket.issueIds.add(issueId);
      byConfig.set(row.config.id, bucket);
    }
    for (const bucket of byConfig.values()) {
      void ensureRemoteLogsLoaded(toPickerConfig(bucket.config), [...bucket.issueIds]);
    }
  },
  { immediate: true },
);

function remoteLogsFor(row: RemoteSyncDayRowDto) {
  return remoteLogsStateFor(row.config?.id, issueRefFor(row)?.remoteIssueId);
}

async function retryRemoteLogs(row: RemoteSyncDayRowDto) {
  if (!row.config) return;
  const issueIds = rows.value
    .filter((candidate) => candidate.config?.id === row.config?.id)
    .map((candidate) => issueRefFor(candidate)?.remoteIssueId)
    .filter((id): id is string => !!id);
  await retryRemoteLogsLoaded(toPickerConfig(row.config), [...new Set(issueIds)]);
}

async function linkRemoteIssue(
  row: RemoteSyncDayRowDto,
  payload: {
    remoteIssueId: string;
    cachedTitle: string;
    cachedRemoteProjectTitle?: string;
  },
) {
  const ids = row.entries.map((entry) => entry.id);
  if (ids.length === 0) return;
  try {
    // Day-scoped: move this date's entries onto the find-or-create linked task.
    await $csrfFetch('/api/time-entries/reassign', {
      method: 'POST',
      body: {
        ids,
        remoteIssueId: payload.remoteIssueId,
        cachedTitle: payload.cachedTitle,
        cachedRemoteProjectTitle: payload.cachedRemoteProjectTitle,
      },
    });
    // Refresh so the row key (taskId) and issue ref flip in place after the move.
    await refresh();
    if (row.config) {
      void ensureActivitiesLoaded(toPickerConfig(row.config), payload.remoteIssueId);
      void ensureRemoteLogsLoaded(toPickerConfig(row.config), [payload.remoteIssueId], true);
    }
  } catch (err) {
    toast.error(t(extractCaughtMessageKey(err, 'error.unexpected')));
  }
}

function isPushable(row: RemoteSyncDayRowDto): boolean {
  return stateFor(row) === 'manageable' && !isZeroDuration(row) && !!selectedActivity(row);
}

function pushableRows(): RemoteSyncDayRowDto[] {
  return rows.value.filter((row) => isPushable(row));
}

/** `dayTotal` here is the completed time only; the running entry is added on top for display. */
const dayTotalsSafe = computed(() =>
  computeRemoteSyncDayTotals(
    rows.value.map((row) => ({
      totalSeconds: selectedSecondsFor(row),
      toSendSeconds: toSendSecondsFor(row),
      isSent: stateFor(row) === 'sent',
    })),
    untitledCompleted.value,
  ),
);

/** The day total as shown: completed time plus the running entry of this day, live. */
const liveDayTotal = computed(() => dayTotalsSafe.value.dayTotal + runningSeconds.value);
/**
 * The last live total, held while the day reloads after its running entry stopped or was
 * replaced: the timer drops the running time at once, the reloaded rows hold it only later.
 */
const heldDayTotal = ref<number | null>(null);
const dayTotalShown = computed(() => heldDayTotal.value ?? liveDayTotal.value);

// The running entry is not part of the loaded rows' completed time: reload once it stops or
// another one starts, so the rows and totals follow. The watcher sees the total from before the
// stop as its previous value.
watch(
  [() => running.value?.id ?? null, liveDayTotal],
  async ([id, total], [previousId, previousTotal]) => {
    if (id === previousId) return;
    heldDayTotal.value = previousId ? Math.max(total, previousTotal) : null;
    try {
      await refresh();
    } finally {
      heldDayTotal.value = null;
    }
  },
);

const inTrackerSummary = computed(() =>
  computeInTrackerSummary(
    rows.value
      .filter((row) => !!row.config && !!issueRefFor(row))
      .map((row) => {
        const state = remoteLogsFor(row);
        return {
          trackerId: row.config!.id,
          name: row.trackerName ?? row.config!.baseUrl,
          loading: state.loading,
          loaded: state.loaded,
          errorKey: state.errorKey,
          logs: state.logs,
        };
      }),
    dayTotalsSafe.value.toSend,
  ),
);

/**
 * Whether a Tracker (by its shown name, as the in-tracker summary names it) also failed to load
 * activities for one of the day's rows.
 */
/** A message continuing after "Trackers:", lower-case as a sentence continues after a colon. */
function lowerFirst(text: string): string {
  return text.charAt(0).toLocaleLowerCase(locale.value) + text.slice(1);
}

function activitiesFailedFor(trackerName: string): boolean {
  return rows.value.some(
    (row) =>
      !!row.config &&
      (row.trackerName ?? row.config.baseUrl) === trackerName &&
      stateFor(row) === 'activity_error',
  );
}

/**
 * What the page alert says about the failed Trackers. Those that did not answer (the generic fetch
 * failure) are its title ("A and B did not answer"), with one line on what that means: nothing
 * can be exported when their activities failed too. Any other reason is a line of its own naming
 * its Trackers ("A, B: <reason>"), each reason once. Beside the alert's own retry button nothing
 * says "try again".
 */
const inTrackerAlert = computed(() => {
  const summary = inTrackerSummary.value;
  if (summary.status !== 'unavailable') return null;
  const silent: string[] = [];
  let activitiesToo = false;
  const byReason = new Map<string, string[]>();
  for (const tracker of summary.trackers) {
    if (tracker.messageKey === 'error.remoteTimeLogsFetchFailed') {
      silent.push(tracker.name);
      activitiesToo ||= activitiesFailedFor(tracker.name);
    } else {
      byReason.set(tracker.messageKey, [...(byReason.get(tracker.messageKey) ?? []), tracker.name]);
    }
  }
  const list = new Intl.ListFormat(locale.value, { type: 'conjunction' });
  const silentLine = activitiesToo
    ? 'remoteSync.trackersNoAnswerHelp'
    : 'remoteSync.trackersNoAnswerLogsHelp';
  return {
    title: silent.length
      ? t('remoteSync.trackersNoAnswer', { trackers: list.format(silent) }, silent.length)
      : undefined,
    lines: [
      ...(silent.length ? [{ key: silentLine, names: null, text: t(silentLine) }] : []),
      ...[...byReason].map(([key, names]) => ({
        key,
        names: list.format(names),
        text: lowerFirst(t(key)),
      })),
    ],
  };
});

/**
 * A row's failed activity load that the page's alert already tells (its Tracker's remote logs
 * failed too, and the alert's one retry reloads both): the row shows no amber mark and no retry
 * of its own. An extension failure keeps its own guidance under the row.
 */
function activityFailureCovered(row: RemoteSyncDayRowDto): boolean {
  const errorKey = activitiesFor(row).errorKey;
  return (
    !!errorKey &&
    !Object.values(EXTENSION_ERROR_MESSAGE_KEYS).some((key) => key === errorKey) &&
    inTrackerSummary.value.status === 'unavailable' &&
    !!remoteLogsFor(row).errorKey
  );
}

/**
 * Whether Export waits for Trackers whose activities did not load: the page's alert or the row's
 * own mark tells that problem in amber, so the line under Export stays quiet.
 */
const exportWaitsForTrackers = computed(() =>
  rows.value.some((row) => stateFor(row) === 'activity_error'),
);

/**
 * Why Export is disabled, under it and in its tooltip: the Trackers cannot be reached (their
 * activities failed to load), the Ready rows with time still need an activity, or nothing is
 * ready. Null while exporting or when Export is available.
 */
const exportDisabledReason = computed(() => {
  if (exporting.value || pushableRows().length > 0) return null;
  if (exportWaitsForTrackers.value) return t('remoteSync.exportTrackersUnreachable');
  const awaiting = awaitingActivityCount.value;
  return awaiting > 0
    ? t('remoteSync.exportNeedsActivity', { count: awaiting }, awaiting)
    : t('remoteSync.exportNothingReady');
});

/**
 * The alert's one retry: every failed remote log load and every failed activity load. A retried
 * activity scope turns to loading at once, so rows sharing it are retried only once.
 */
function retryFailedLoads() {
  for (const row of rows.value) {
    if (remoteLogsFor(row).errorKey) void retryRemoteLogs(row);
  }
  for (const row of rows.value) {
    if (activitiesFor(row).errorKey) void retryActivities(row);
  }
}

/** Ready rows whose to-send time waits for an activity, which the forecast still counts. */
const awaitingActivityCount = computed(() => rows.value.filter(awaitsActivity).length);
/** The export duration of Ready rows still waiting for an activity, and of the rest. */
const awaitingActivitySeconds = computed(() =>
  rows.value.filter(awaitsActivity).reduce((sum, row) => sum + toSendSecondsFor(row), 0),
);
const readyToSendSeconds = computed(() =>
  Math.max(0, dayTotalsSafe.value.toSend - awaitingActivitySeconds.value),
);
/**
 * One fact of the In trackers forecast, never broken, behind its "·" separator: a 15px box with
 * the dot centred, the width of the app's padded separator (6px each side of the dot), so the line
 * can be pulled out by exactly one separator (`-ms-3.75`). On a phone's half-width card each fact
 * takes a line of its own, without the separator, and wraps only when it is wider than the card,
 * its wrapped words hanging 12px in.
 */
const FORECAST_FACT =
  "whitespace-nowrap before:inline-block before:w-3.75 before:text-center before:text-dimmed before:content-['·'] max-sm:block max-sm:ps-3 max-sm:-indent-3 max-sm:whitespace-normal max-sm:before:hidden";

function trackedSecondsFor(row: RemoteSyncDayRowDto): number {
  return selectedSecondsFor(row);
}

function lastExportDuration(row: RemoteSyncDayRowDto): number {
  let latest = row.exports[0];
  for (const record of row.exports) {
    if (!latest || record.createdAt > latest.createdAt) latest = record;
  }
  return latest?.exportDurationSeconds ?? 0;
}

function toSendSecondsFor(row: RemoteSyncDayRowDto): number {
  if (stateFor(row) === 'sent') {
    return lastExportDuration(row);
  }
  if (!showEditorsFor(row)) return 0;
  if (isZeroDuration(row)) return 0;
  return roundedSecondsFor(row);
}

/**
 * Whether a row's Export duration shows read-only although the row cannot export now: its
 * activities failed to load, but the duration comes from local time and the Tracker's Rounding
 * rule alone, so it stays true. A zero one stays a dash, since it would not export anyway.
 */
function showsReadOnlyToSend(row: RemoteSyncDayRowDto): boolean {
  return stateFor(row) === 'activity_error' && roundedSecondsFor(row) > 0;
}

/** The Export duration a row shows: what it exports, or its read-only one in an outage. */
function shownToSendSeconds(row: RemoteSyncDayRowDto): number {
  return showsReadOnlyToSend(row) ? roundedSecondsFor(row) : toSendSecondsFor(row);
}

function rowDeltaSeconds(row: RemoteSyncDayRowDto): number {
  return shownToSendSeconds(row) - trackedSecondsFor(row);
}

function ensureDefaultComment(row: RemoteSyncDayRowDto) {
  if (row.taskId in exportComments.value) return;
  const logs = remoteLogsFor(row).logs;
  exportComments.value = {
    ...exportComments.value,
    [row.taskId]: resolveDefaultExportComment(
      row.taskName,
      logs.map((log) => log.comment),
    ),
  };
}

watch(
  rows,
  (list) => {
    for (const row of list) {
      ensureDefaultComment(row);
    }
  },
  { immediate: true },
);

// Re-apply default when remote logs first load and the user has not edited.
watch(
  () =>
    rows.value.map((row) => ({
      taskId: row.taskId,
      loaded: remoteLogsFor(row).loaded,
      comments: remoteLogsFor(row)
        .logs.map((log) => log.comment)
        .join('\0'),
    })),
  () => {
    for (const row of rows.value) {
      const logsState = remoteLogsFor(row);
      if (!logsState.loaded) continue;
      const current = exportComments.value[row.taskId];
      // Only fill when still at the bare task-name default (no user edit / no prior log default).
      if (current === undefined || current === row.taskName) {
        const next = resolveDefaultExportComment(
          row.taskName,
          logsState.logs.map((log) => log.comment),
        );
        if (next !== current) {
          exportComments.value = { ...exportComments.value, [row.taskId]: next };
        }
      }
    }
  },
  { deep: true },
);

function commentFor(row: RemoteSyncDayRowDto): string {
  ensureDefaultComment(row);
  return exportComments.value[row.taskId] ?? row.taskName;
}

function setComment(row: RemoteSyncDayRowDto, value: string | undefined) {
  exportComments.value = { ...exportComments.value, [row.taskId]: value ?? '' };
}

const exportIncludedRows = computed(() =>
  pushableRows().map((row): ExportDialogIncludedRow => ({
    taskId: row.taskId,
    comment: resolveExportComment(commentFor(row), row.taskName),
    toSendSeconds: toSendSecondsFor(row),
    trackerName: row.trackerName ?? row.config?.baseUrl ?? null,
    issueId: issueRefFor(row)?.remoteIssueId ?? null,
    activityName:
      activitiesFor(row).options.find((option) => option.id === selectedActivity(row))?.name ??
      null,
  })),
);

/** The counted phrase for each reason a Task stays out of the export, in the order they are told. */
const EXCLUSION_I18N = {
  noActivityChosen: 'remoteSync.exportDialog.excluded.noActivityChosen',
  zeroDuration: 'remoteSync.exportDialog.excluded.zeroDuration',
  unlinked: 'remoteSync.exportDialog.excluded.unlinked',
  issueInOtherTracker: 'remoteSync.exportDialog.excluded.issueInOtherTracker',
  activityUnavailable: 'remoteSync.exportDialog.excluded.activityUnavailable',
  noProject: 'remoteSync.exportDialog.excluded.noProject',
  noTracker: 'remoteSync.exportDialog.excluded.noTracker',
  localProject: 'remoteSync.exportDialog.excluded.localProject',
  unsupported: 'remoteSync.exportDialog.excluded.unsupported',
  noActivityAvailable: 'remoteSync.exportDialog.excluded.noActivityAvailable',
} as const;
type ExclusionReason = keyof typeof EXCLUSION_I18N;

/** Why a Task of the day is neither in this export nor Sent; null when it is one of those. */
function exclusionReasonFor(row: RemoteSyncDayRowDto): ExclusionReason | null {
  switch (stateFor(row)) {
    case 'sent':
      return null;
    case 'manageable':
      if (isPushable(row)) return null;
      return isZeroDuration(row) ? 'zeroDuration' : 'noActivityChosen';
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
 * The review's one line about the Tasks left out, counted by reason without listing
 * them: "3 bez czynności, 1 projekt lokalny, 1 bez zgłoszenia". Empty when none is left out.
 */
/** The day's Tasks left out of the export, counted by reason in the order they are told. */
const exportExcluded = computed((): ExportDialogExcluded => {
  const counts = new Map<ExclusionReason, number>();
  for (const row of rows.value) {
    const reason = exclusionReasonFor(row);
    if (reason) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  // SAFETY: EXCLUSION_I18N is a literal object, so its keys are exactly ExclusionReason.
  const reasons = (Object.keys(EXCLUSION_I18N) as ExclusionReason[]).flatMap((reason) => {
    const count = counts.get(reason);
    return count ? [t(EXCLUSION_I18N[reason], { count }, count)] : [];
  });
  return { count: [...counts.values()].reduce((sum, count) => sum + count, 0), reasons };
});

const exportIncludedTotalSeconds = computed(() =>
  exportIncludedRows.value.reduce((sum, row) => sum + row.toSendSeconds, 0),
);

function openExportDialog() {
  if (pushableRows().length === 0) return;
  exportDialogOpen.value = true;
}

async function confirmExportDialog() {
  const candidates = pushableRows();
  if (candidates.length === 0) return;
  await runExport(
    candidates.map((row) => ({
      row,
      config: toPickerConfig(row.config!),
      remoteIssueId: issueRefFor(row)!.remoteIssueId,
      activityId: selectedActivity(row)!,
      durationSeconds: roundedSecondsFor(row),
      entryIds: selectedIdsFor(row),
      spentOn: date.value,
      comment: commentFor(row),
    })),
  );
  await refresh();
  exportDialogOpen.value = false;
  const allSucceeded = candidates.every((row) => exportProgress.value[row.taskId] === 'done');
  if (allSucceeded) {
    toast.success(t('remoteSync.exportSuccessToast'));
  } else {
    toast.warning(t('remoteSync.exportWarningToast'));
  }
}

function cancelExportDialog() {
  if (exporting.value) return;
  exportDialogOpen.value = false;
}

async function linkDiscoveredEntry(row: RemoteSyncDayRowDto, log: RemoteTimeLogDto) {
  if (!row.config) return;
  const accepted = await confirm({
    title: t('remoteSync.linkConfirmTitle'),
    description: t('remoteSync.linkConfirmMessage', {
      duration: formatReportDuration(log.durationSeconds),
      comment: log.comment?.trim() || t('remoteSync.remoteLogNoComment'),
      task: row.taskName,
      count: row.entries.length,
    }),
    confirmLabel: t('remoteSync.linkRemoteEntry'),
    cancelLabel: t('common.cancel'),
  });
  if (!accepted) return;
  reconciling.value = true;
  try {
    await $csrfFetch('/api/sync/link', {
      method: 'POST',
      body: {
        taskId: row.taskId,
        trackerId: row.config.id,
        localDate: date.value,
        spentOn: log.spentOn,
        remoteIssueId: log.remoteIssueId,
        remoteLogId: log.remoteLogId,
        exportDurationSeconds: log.durationSeconds,
        requiredFieldValues: log.activityId ? { activity: log.activityId } : {},
      },
    });
    await refresh();
    await retryRemoteLogs(row);
    toast.success(t('remoteSync.linkSuccessToast'));
  } catch (err) {
    toast.error(t(extractCaughtMessageKey(err, 'error.unexpected')));
  } finally {
    reconciling.value = false;
  }
}

async function deleteLinkedEntry(
  row: RemoteSyncDayRowDto,
  log: RemoteTimeLogDto,
  exportId: string,
) {
  const config = row.config;
  if (!config) return;
  await confirm({
    title: t('remoteSync.deleteConfirmTitle'),
    description: t('remoteSync.deleteConfirmMessage', {
      id: log.remoteLogId,
      duration: formatReportDuration(log.durationSeconds),
      issue: issueRefFor(row)?.remoteIssueId ?? log.remoteIssueId,
    }),
    confirmLabel: t('remoteSync.deleteRemoteEntry'),
    cancelLabel: t('common.cancel'),
    confirmColor: 'error',
    onConfirm: async () => {
      reconciling.value = true;
      try {
        const outcome = await clientFor(toPickerConfig(config)).deleteTimeEntry(log.remoteLogId);
        if (outcome.status === 'deleted' || outcome.status === 'not_found') {
          await $csrfFetch('/api/sync/export', {
            method: 'DELETE',
            body: { exportId },
          });
          await refresh();
          await retryRemoteLogs(row);
          toast.success(t('remoteSync.deleteSuccessToast'));
          return;
        }
        toast.error(t(outcome.messageKey));
      } catch (err) {
        toast.error(t(extractCaughtMessageKey(err, 'error.unexpected')));
      } finally {
        reconciling.value = false;
      }
    },
  });
}

/** Entry clock times in 24-hour `HH:MM`, like the Timer, in the user's timezone. */
function formatEntryTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(locale.value, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: effective.value.timeZone,
  });
}

function navigateToDate(iso: string) {
  if (iso === date.value) return;
  void router.push(`/sync/${iso}`);
}

function isExpanded(taskId: string): boolean {
  return !!expanded.value[taskId];
}

function toggleExpanded(taskId: string) {
  expanded.value = { ...expanded.value, [taskId]: !expanded.value[taskId] };
}

async function startEditTitle(row: RemoteSyncDayRowDto) {
  if (!canEditRow(row)) return;
  titleEditSnapshot.value = { ...titleEditSnapshot.value, [row.taskId]: commentFor(row) };
  editingTitleTaskId.value = row.taskId;
  await nextTick();
  const input = document.querySelector<HTMLInputElement>(
    `[data-testid="remote-sync-comment-${row.taskId}"]`,
  );
  input?.focus();
  input?.select();
}

function commitEditTitle(row: RemoteSyncDayRowDto) {
  if (editingTitleTaskId.value !== row.taskId) return;
  editingTitleTaskId.value = null;
}

function cancelEditTitle(row: RemoteSyncDayRowDto) {
  if (editingTitleTaskId.value !== row.taskId) return;
  const snapshot = titleEditSnapshot.value[row.taskId];
  if (snapshot !== undefined) {
    exportComments.value = { ...exportComments.value, [row.taskId]: snapshot };
  }
  editingTitleTaskId.value = null;
}
</script>

<template>
  <section class="space-y-6" data-testid="remote-sync-page">
    <SyncDayHeader
      :date="date"
      :date-label="dayLabels.long"
      :date-label-short="dayLabels.short"
      :export-label="exporting ? t('remoteSync.exporting') : t('remoteSync.exportButton')"
      :export-disabled="exporting || pushableRows().length === 0"
      :export-disabled-reason="exportDisabledReason"
      :export-reason-quiet="exportWaitsForTrackers"
      :export-open="exportDialogOpen"
      @navigate="navigateToDate"
      @export="openExportDialog"
    />

    <!-- Two equal stat cards across the content width, 12px apart on a phone. -->
    <div
      class="grid grid-cols-2 gap-3 sm:gap-4"
      data-testid="remote-sync-summaries"
      aria-live="polite"
    >
      <StatCard
        :label="t('remoteSync.dayTotalLabel')"
        icon="i-lucide-clock"
        data-testid="remote-sync-total-day"
      >
        {{ formatReportDuration(dayTotalShown) }}
        <template #caption>
          <!-- While a Time entry runs, the total (like the Timer's) includes it: the caption splits
               it into the completed part, which the rows add up to, and the running part, in the
               in-tracker card's "value word + value word" form. -->
          <span v-if="runningInDay" data-testid="remote-sync-total-day-parts">
            <span class="tabular-nums">
              {{ formatReportDuration(dayTotalsSafe.dayTotal) }}
            </span>
            {{ t('remoteSync.dayTotalCompleted') }}
            <span class="me-1 text-dimmed">+</span>
            <span class="tabular-nums">
              {{ formatReportDuration(runningSeconds) }}
            </span>
            {{ t('remoteSync.dayTotalRunning') }}
          </span>
          <template v-else>{{ t('remoteSync.dayTotalHint') }}</template>
        </template>
      </StatCard>
      <StatCard
        :label="t('remoteSync.inTrackerLabel')"
        icon="i-lucide-cloud-upload"
        data-testid="remote-sync-total-in-tracker"
      >
        <!-- No number yet (or none to trust): a dimmed duration-shaped placeholder keeps the
             figure's width and weight, so the card does not read as broken. -->
        <template v-if="inTrackerSummary.status === 'loading'">
          <span class="text-dimmed">{{ t('remoteSync.unknownDuration') }}</span>
          <UIcon
            name="i-lucide-loader-circle"
            class="size-4 animate-spin text-dimmed"
            aria-hidden="true"
          />
        </template>
        <!-- Nothing loaded to count: a dimmed dash, as an empty figure in a table. -->
        <span v-else-if="inTrackerSummary.status === 'unavailable'" class="font-normal text-dimmed">
          {{ t('remoteSync.emptyCell') }}
        </span>
        <!-- What is true now leads: the time already in the trackers. -->
        <template v-else>{{ formatReportDuration(inTrackerSummary.logsSeconds) }}</template>
        <template #caption>
          <span
            v-if="inTrackerSummary.status === 'loading'"
            role="status"
            data-testid="remote-sync-total-in-tracker-loading"
          >
            {{ t('remoteSync.inTrackerLoading') }}
          </span>
          <!-- The card keeps its one-line rhythm; the named failures are the alert below. -->
          <span v-else-if="inTrackerSummary.status === 'unavailable'">
            {{ t('remoteSync.inTrackerUnavailable') }}
          </span>
          <!-- The forecast, a subordinate line that says what it assumes: "6:00 awaiting an
               activity · 9:00 if exported", with the Ready time "to export" first when there is
               any. The header's reason line already counts the Tasks, so this line gives time
               only. The figures are caption text (tabular, 400, the caption's colour), never
               heavier than the words around them. A narrow card wraps it only before a "·", never
               inside a fact, and no line ends or starts with one: each fact carries its "·" in
               front, and the line is pulled out by one separator's width into a clipping box, so
               the separator that starts a line, the first one included, falls outside it. -->
          <span
            v-else
            class="block overflow-hidden"
            data-testid="remote-sync-total-in-tracker-parts"
          >
            <!-- On a phone a column of facts: the break opportunities between them are empty
                 items there, not blank lines. -->
            <span class="-ms-3.75 block max-sm:ms-0 max-sm:flex max-sm:flex-col">
              <span
                v-if="readyToSendSeconds > 0 || awaitingActivitySeconds === 0"
                :class="FORECAST_FACT"
              >
                <span class="tabular-nums">{{ formatReportDuration(readyToSendSeconds) }}</span>
                {{ t('remoteSync.inTrackerToSend') }}
              </span>
              <template v-if="awaitingActivitySeconds > 0">
                <wbr class="max-sm:hidden" />
                <span :class="FORECAST_FACT">
                  <span class="tabular-nums">
                    {{ formatReportDuration(awaitingActivitySeconds) }}
                  </span>
                  {{ t('remoteSync.inTrackerAwaitingActivity') }}
                </span>
              </template>
              <template v-if="inTrackerSummary.toSendSeconds > 0">
                <wbr class="max-sm:hidden" />
                <span :class="FORECAST_FACT">
                  <span class="tabular-nums">
                    {{ formatReportDuration(inTrackerSummary.totalSeconds) }}
                  </span>
                  {{ t('remoteSync.inTrackerIfExported') }}
                </span>
              </template>
            </span>
          </span>
        </template>
      </StatCard>
    </div>

    <!-- Why the in-tracker total is missing, told once for the page: the page's one amber
         surface and its one recovery point. The failed Trackers grouped by reason (a `\n` in a
         line's message starts a new line), and one retry for all of them. On the canvas, it
         takes the card corner. On a phone Retry goes under the copy, 12px below it on the text
         column's edge (after the 20px icon and its 10px gap). The icon sits on the title's line at
         every size; from `sm` Retry trails the copy, centred on it. -->
    <UAlert
      v-if="inTrackerSummary.status === 'unavailable'"
      color="warning"
      variant="subtle"
      icon="i-lucide-unplug"
      orientation="horizontal"
      role="alert"
      class="rounded-xl"
      :title="inTrackerAlert?.title"
      :ui="{
        root: 'items-start py-3 max-sm:flex-wrap',
        description: 'grid gap-0.5 opacity-100',
        actions: 'self-center max-sm:basis-full max-sm:self-start max-sm:ps-7.5 max-sm:mt-0.5',
      }"
      data-testid="remote-sync-total-in-tracker-unavailable"
    >
      <template #description>
        <p
          v-for="line in inTrackerAlert?.lines ?? []"
          :key="line.key"
          class="m-0 whitespace-pre-line"
        >
          <span v-if="line.names" class="font-medium text-highlighted">{{ line.names }}:</span>
          {{ line.text }}
        </p>
      </template>
      <template v-if="inTrackerSummary.trackers.some((tracker) => tracker.retryable)" #actions>
        <!-- The page's one retry: it reloads every failed load, remote logs and activities. -->
        <UButton
          color="neutral"
          variant="outline"
          :label="t('common.retry')"
          :class="TOUCH_PILL_CLASS"
          data-testid="remote-sync-retry-failed"
          @click="retryFailedLoads"
        />
      </template>
    </UAlert>

    <p v-if="isEmpty" class="text-muted" data-testid="remote-sync-empty-state">
      {{ t('remoteSync.emptyState') }}
    </p>

    <ColumnList v-else :columns="columns" :narrow="narrowColumns" data-testid="remote-sync-list">
      <SyncDayRow
        v-for="row in rows"
        :key="row.taskId"
        :columns="columns"
        :row="row"
        :expanded="isExpanded(row.taskId)"
        :can-edit="canEditRow(row)"
        :show-editors="showEditorsFor(row)"
        :kind-label="kindLabelFor(row)"
        :kind="stateKindFor(row)"
        :reason="reasonKeyFor(row)"
        :issue-title="issueRefFor(row)?.cachedTitle ?? null"
        :issue-id="issueRefFor(row)?.remoteIssueId ?? null"
        :issue-reason="issueReasonFor(row)"
        :show-link-picker="stateFor(row) === 'unlinked' && !!row.config"
        :picker-config="row.config ? toPickerConfig(row.config) : null"
        :picker-scope="
          row.remoteProjectId && row.remoteProjectTitle
            ? { remoteProjectId: row.remoteProjectId, remoteProjectTitle: row.remoteProjectTitle }
            : null
        "
        :day-label="dayLabels.plain"
        :comment="commentFor(row)"
        :editing-title="editingTitleTaskId === row.taskId"
        :tracked-label="formatReportDuration(trackedSecondsFor(row))"
        :to-send-label="
          showEditorsFor(row)
            ? formatDurationValue(toSendSecondsFor(row))
            : formatReportDuration(shownToSendSeconds(row))
        "
        :read-only-to-send="showsReadOnlyToSend(row)"
        :delta-label="formatSignedDuration(rowDeltaSeconds(row))"
        :editing-to-send="editingToSendTaskId === row.taskId"
        :to-send-input="displayedRoundedInput(row)"
        :activity-loading="stateFor(row) === 'activity_loading'"
        :activity-error="!!activitiesFor(row).errorKey"
        :activity-error-key="activitiesFor(row).errorKey"
        :activity-error-covered="activityFailureCovered(row)"
        :activity-options="activitiesFor(row).options"
        :selected-activity-id="selectedActivity(row)"
        :no-activity="stateFor(row) === 'no_activity'"
        @toggle="toggleExpanded(row.taskId)"
        @link="(payload) => linkRemoteIssue(row, payload)"
        @edit-title="startEditTitle(row)"
        @update:comment="(value) => setComment(row, value)"
        @commit-title="commitEditTitle(row)"
        @cancel-title="cancelEditTitle(row)"
        @edit-to-send="startEditToSend(row)"
        @update:to-send="(value) => onRoundedInputChange(row, value)"
        @commit-to-send="commitEditToSend(row)"
        @cancel-to-send="cancelEditToSend(row)"
        @update:activity="(value) => onActivityChange(row, value)"
        @retry-activity="retryActivities(row)"
      >
        <template #detail>
          <SyncRowDetail
            :columns="columns"
            :task-id="row.taskId"
            :entries="row.entries"
            :export-records="row.exports"
            :tracker-id="row.config?.id ?? null"
            :tracker-destination="
              row.config ? { provider: row.config.systemType, baseUrl: row.config.baseUrl } : null
            "
            :show-remote-logs="!!issueRefFor(row) && !!row.config"
            :remote-logs="remoteLogsFor(row).logs"
            :remote-logs-loading="remoteLogsFor(row).loading"
            :remote-logs-error-key="remoteLogsFor(row).errorKey"
            :remote-logs-loaded="remoteLogsFor(row).loaded"
            :can-reconcile="!!issueRefFor(row) && !!row.config"
            :busy="reconciling"
            :format-entry-start="formatEntryTime"
            :format-entry-stop="formatEntryTime"
            @retry-remote-logs="retryRemoteLogs(row)"
            @link="(log) => linkDiscoveredEntry(row, log)"
            @delete="(log, exportId) => deleteLinkedEntry(row, log, exportId)"
          />
        </template>
      </SyncDayRow>
      <ColumnRow v-if="untitledTotal > 0" data-testid="remote-sync-untitled-row">
        <ColumnCell
          :columns="columns"
          col="title"
          :narrow="{ col: [2, 3], row: 1 }"
          class="truncate text-sm font-medium text-muted"
        >
          {{ t('remoteSync.untitledBucketLabel') }}
        </ColumnCell>
        <ColumnCell
          :columns="columns"
          col="tracked"
          :narrow="{ col: [3, 4], row: 1 }"
          align="end"
          class="text-sm tabular-nums text-muted"
          data-testid="remote-sync-untitled-duration"
        >
          {{ formatReportDuration(untitledCompleted) }}
        </ColumnCell>
      </ColumnRow>
    </ColumnList>

    <SyncExportDialog
      v-model:open="exportDialogOpen"
      :date-label="dayLabels.plain"
      :included="exportIncludedRows"
      :to-send-seconds="exportIncludedTotalSeconds"
      :excluded="exportExcluded"
      :completed-count="exportCompletedCount"
      :total-count="exportTotalCount"
      :is-running="exporting"
      @confirm="confirmExportDialog"
      @cancel="cancelExportDialog"
    />
  </section>
</template>
