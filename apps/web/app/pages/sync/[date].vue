<script setup lang="ts">
import type { RemoteSyncDayDto } from '~~/shared/types/remote-sync-day';
import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import type { ColumnDefinition } from '~/components/ColumnList.vue';
import type { ExportDialogExcluded } from '~/components/sync/SyncExportDialog.vue';
import type {
  ExclusionReason,
  RemoteSyncCommandResult,
  RemoteSyncRowView,
} from '~/composables/use-remote-sync-day';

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

const session = useRemoteSyncDay({
  date,
  server: {
    loadDay: (day) => requestFetch<RemoteSyncDayDto>('/api/sync/day', { query: { date: day } }),
    reassignEntries: (body) => $csrfFetch('/api/time-entries/reassign', { method: 'POST', body }),
    finalizeExport: (body) => $csrfFetch('/api/sync/export', { method: 'POST', body }),
    linkRemoteLog: (body) => $csrfFetch('/api/sync/link', { method: 'POST', body }),
    deleteExport: (exportId) =>
      $csrfFetch('/api/sync/export', { method: 'DELETE', body: { exportId } }),
  },
});
const {
  rows,
  pending,
  error,
  inTrackerSummary,
  trackerOutage,
  exporting,
  exportPlan,
  exportBlock,
  exportWaitsForTrackers,
  dayTotal,
  runningInDay,
  completedSeconds,
  runningSeconds,
  readyToSendSeconds,
  awaitingActivitySeconds,
  untitledSeconds,
  exportCompletedCount,
  exportTotalCount,
  reconciling,
} = session;

const isEmpty = computed(
  () => !pending.value && !error.value && rows.value.length === 0 && untitledSeconds.value === 0,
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

// --- Local page state: what is expanded and edited in place ---
const expanded = ref<Partial<Record<string, boolean>>>({});
const editingTitleTaskId = ref<string | null>(null);
const titleEditSnapshot = ref<Record<string, string>>({});
const editingToSendTaskId = ref<string | null>(null);
const exportDialogOpen = ref(false);

watch(date, () => {
  expanded.value = {};
  editingTitleTaskId.value = null;
  titleEditSnapshot.value = {};
  editingToSendTaskId.value = null;
  exportDialogOpen.value = false;
});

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
    ] satisfies Array<ColumnDefinition>,
);

function reasonFor(view: RemoteSyncRowView): string {
  const recovery = view.exportRecovery;
  if (recovery?.status === 'unverified') {
    return t('remoteSync.state.unverified');
  }
  if (recovery?.status === 'unsaved') {
    return t('remoteSync.state.unsaved', { id: recovery.remoteLogId });
  }
  switch (view.state) {
    case 'no_project':
      return t('remoteSync.state.noProject');
    case 'no_tracker':
      return t('remoteSync.state.noTracker');
    case 'system_not_implemented':
      return t('remoteSync.state.systemNotImplemented', {
        systemType: view.row.config?.systemType,
      });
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
      return view.awaitsActivity
        ? t('remoteSync.state.needsActivity')
        : t('remoteSync.state.manageable');
  }
}

/**
 * A short read-only reason for a row that shows no issue and cannot be linked, shown quietly in
 * its issue cell; the full reason stays on the state indicator.
 */
function issueReasonFor(view: RemoteSyncRowView): string | null {
  switch (view.state) {
    case 'no_project':
      return t('remoteSync.shortReason.noProject');
    case 'no_tracker':
      return t(
        view.row.trackerName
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

/** The short label of the row's state kind, the first part of its tooltip and name. */
function kindLabelFor(view: RemoteSyncRowView): string {
  switch (view.kind) {
    case 'ready':
      return t('remoteSync.kind.ready');
    case 'sent':
      return t('remoteSync.kind.sent');
    case 'loading':
      return t('remoteSync.kind.loading');
    case 'excluded':
      return t('remoteSync.kind.excluded');
    default:
      return t('remoteSync.kind.blocked');
  }
}

/** A message continuing after "Trackers:", lower-case as a sentence continues after a colon. */
function lowerFirst(text: string): string {
  return text.charAt(0).toLocaleLowerCase(locale.value) + text.slice(1);
}

/**
 * What the page alert says about the failed Trackers. Those that did not answer (the generic fetch
 * failure) are its title ("A and B did not answer"), with one line on what that means: nothing
 * can be exported when their activities failed too. Any other reason is a line of its own naming
 * its Trackers ("A, B: <reason>"), each reason once. Beside the alert's own retry button nothing
 * says "try again".
 */
const inTrackerAlert = computed(() => {
  const outage = trackerOutage.value;
  if (!outage) {
    return null;
  }
  const list = new Intl.ListFormat(locale.value, { type: 'conjunction' });
  const { unanswered } = outage;
  const unansweredLine = outage.activitiesToo
    ? 'remoteSync.trackersNoAnswerHelp'
    : 'remoteSync.trackersNoAnswerLogsHelp';
  return {
    title: unanswered.length
      ? t('remoteSync.trackersNoAnswer', { trackers: list.format(unanswered) }, unanswered.length)
      : undefined,
    lines: [
      ...(unanswered.length ? [{ key: unansweredLine, names: null, text: t(unansweredLine) }] : []),
      ...outage.byReason.map(({ messageKey, trackers }) => ({
        key: messageKey,
        names: list.format(trackers),
        text: lowerFirst(t(messageKey)),
      })),
    ],
  };
});

/** Why Export is disabled, under it and in its tooltip; null while exporting or when available. */
const exportDisabledReason = computed(() => {
  const block = exportBlock.value;
  switch (block?.reason) {
    case 'trackersUnreachable':
      return t('remoteSync.exportTrackersUnreachable');
    case 'needsActivity':
      return t('remoteSync.exportNeedsActivity', { count: block.count }, block.count);
    case 'nothingReady':
      return t('remoteSync.exportNothingReady');
    default:
      return null;
  }
});

/**
 * One fact of the In trackers forecast, never broken, behind its "·" separator: a 15px box with
 * the dot centred, the width of the app's padded separator (6px each side of the dot), so the line
 * can be pulled out by exactly one separator (`-ms-3.75`). On a phone's half-width card each fact
 * takes a line of its own, without the separator, and wraps only when it is wider than the card,
 * its wrapped words hanging 12px in.
 */
const FORECAST_FACT =
  "whitespace-nowrap before:inline-block before:w-3.75 before:text-center before:text-dimmed before:content-['·'] max-sm:block max-sm:ps-3 max-sm:-indent-3 max-sm:whitespace-normal max-sm:before:hidden";

/** The counted phrase for each reason a Task stays out of the export. */
const EXCLUSION_I18N = {
  needsAttention: 'remoteSync.exportDialog.excluded.needsAttention',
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
} satisfies Record<ExclusionReason, string>;

/**
 * The review's one line about the Tasks left out, counted by reason without listing
 * them: "3 bez czynności, 1 projekt lokalny, 1 bez zgłoszenia".
 */
const exportExcluded = computed((): ExportDialogExcluded => ({
  count: exportPlan.value.excluded.reduce((sum, { count }) => sum + count, 0),
  reasons: exportPlan.value.excluded.map(({ reason, count }) =>
    t(EXCLUSION_I18N[reason], { count }, count),
  ),
}));

function toastFailure(result: RemoteSyncCommandResult): boolean {
  if (!result.ok) {
    toast.error(t(result.messageKey));
  }
  return result.ok;
}

async function linkRemoteIssue(
  view: RemoteSyncRowView,
  issue: { remoteIssueId: string; cachedTitle: string; cachedRemoteProjectTitle?: string },
) {
  toastFailure(await session.linkIssue(view.row.taskId, issue));
}

/**
 * Exports an Unverified Export again after warning that its lost Export may already have created
 * the Remote log, so this one may be a duplicate.
 */
async function exportAgain(view: RemoteSyncRowView) {
  await confirm({
    title: t('remoteSync.exportAgainConfirmTitle'),
    description: t('remoteSync.exportAgainConfirmMessage', {
      tracker: view.row.trackerName ?? view.row.config?.baseUrl ?? '',
    }),
    confirmLabel: t('remoteSync.exportAgain'),
    cancelLabel: t('common.cancel'),
    onConfirm: async () => {
      if (toastFailure(await session.exportAgain(view.row.taskId))) {
        toast.success(t('remoteSync.exportAgainSuccessToast'));
      }
    },
  });
}

async function retryExportRecord(view: RemoteSyncRowView) {
  if (toastFailure(await session.retryExportRecord(view.row.taskId))) {
    toast.success(t('remoteSync.exportRecordSavedToast'));
  }
}

function openExportDialog() {
  if (exportPlan.value.included.length === 0) {
    return;
  }
  exportDialogOpen.value = true;
}

async function confirmExportDialog() {
  const result = await session.exportReady();
  if (!result) {
    return;
  }
  exportDialogOpen.value = false;
  if (result.allSucceeded) {
    toast.success(t('remoteSync.exportSuccessToast'));
  } else {
    toast.warning(t('remoteSync.exportWarningToast'));
  }
}

function cancelExportDialog() {
  if (exporting.value) {
    return;
  }
  exportDialogOpen.value = false;
}

async function matchRemoteLog(view: RemoteSyncRowView, log: RemoteTimeLogDto) {
  if (!view.row.config) {
    return;
  }
  const accepted = await confirm({
    title: t('remoteSync.linkConfirmTitle'),
    description: t('remoteSync.linkConfirmMessage', {
      duration: formatReportDuration(log.durationSeconds),
      comment: log.comment?.trim() || t('remoteSync.remoteLogNoComment'),
      task: view.row.taskName,
      count: view.row.entries.length,
    }),
    confirmLabel: t('remoteSync.linkRemoteEntry'),
    cancelLabel: t('common.cancel'),
  });
  if (!accepted) {
    return;
  }
  if (toastFailure(await session.matchRemoteLog(view.row.taskId, log))) {
    toast.success(t('remoteSync.linkSuccessToast'));
  }
}

async function deleteRemoteLog(view: RemoteSyncRowView, log: RemoteTimeLogDto, exportId: string) {
  if (!view.row.config) {
    return;
  }
  await confirm({
    title: t('remoteSync.deleteConfirmTitle'),
    description: t('remoteSync.deleteConfirmMessage', {
      id: log.remoteLogId,
      duration: formatReportDuration(log.durationSeconds),
      issue: view.issueRef?.remoteIssueId ?? log.remoteIssueId,
    }),
    confirmLabel: t('remoteSync.deleteRemoteEntry'),
    cancelLabel: t('common.cancel'),
    confirmColor: 'error',
    onConfirm: async () => {
      const result = await session.deleteRemoteLog(view.row.taskId, log.remoteLogId, exportId);
      if (toastFailure(result)) {
        toast.success(t('remoteSync.deleteSuccessToast'));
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
  if (iso === date.value) {
    return;
  }
  void router.push(`/sync/${iso}`);
}

/** An Unverified Export opens expanded, on the Remote logs it can be matched to. */
function isExpanded(view: RemoteSyncRowView): boolean {
  return expanded.value[view.row.taskId] ?? view.exportRecovery?.status === 'unverified';
}

function toggleExpanded(view: RemoteSyncRowView) {
  expanded.value = { ...expanded.value, [view.row.taskId]: !isExpanded(view) };
}

/** Focuses and selects the row's field once it renders in place of its text. */
async function focusField(testId: string) {
  await nextTick();
  const input = document.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`);
  input?.focus();
  input?.select();
}

async function startEditToSend(view: RemoteSyncRowView) {
  if (!view.canEdit || !view.row.config) {
    return;
  }
  editingToSendTaskId.value = view.row.taskId;
  await focusField(`remote-sync-to-send-input-${view.row.taskId}`);
}

function commitEditToSend(view: RemoteSyncRowView) {
  if (editingToSendTaskId.value !== view.row.taskId) {
    return;
  }
  session.commitExportDuration(view.row.taskId);
  editingToSendTaskId.value = null;
}

function cancelEditToSend(view: RemoteSyncRowView) {
  if (editingToSendTaskId.value !== view.row.taskId) {
    return;
  }
  session.cancelExportDurationInput(view.row.taskId);
  editingToSendTaskId.value = null;
}

async function startEditTitle(view: RemoteSyncRowView) {
  if (!view.canEdit) {
    return;
  }
  titleEditSnapshot.value = { ...titleEditSnapshot.value, [view.row.taskId]: view.comment };
  editingTitleTaskId.value = view.row.taskId;
  await focusField(`remote-sync-comment-${view.row.taskId}`);
}

function commitEditTitle(view: RemoteSyncRowView) {
  if (editingTitleTaskId.value !== view.row.taskId) {
    return;
  }
  editingTitleTaskId.value = null;
}

function cancelEditTitle(view: RemoteSyncRowView) {
  if (editingTitleTaskId.value !== view.row.taskId) {
    return;
  }
  const snapshot = titleEditSnapshot.value[view.row.taskId];
  if (snapshot !== undefined) {
    session.setComment(view.row.taskId, snapshot);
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
      :export-disabled="exporting || exportPlan.included.length === 0"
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
        {{ formatReportDuration(dayTotal) }}
        <template #caption>
          <!-- While a Time entry runs, the total (like the Timer's) includes it: the caption splits
               it into the completed part, which the rows add up to, and the running part, in the
               in-tracker card's "value word + value word" form. -->
          <span v-if="runningInDay" data-testid="remote-sync-total-day-parts">
            <span class="tabular-nums">
              {{ formatReportDuration(completedSeconds) }}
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
      <template v-if="trackerOutage?.retryable" #actions>
        <!-- The page's one retry: it reloads every failed load, remote logs and activities. -->
        <UButton
          color="neutral"
          variant="outline"
          :label="t('common.retry')"
          :class="TOUCH_PILL_CLASS"
          data-testid="remote-sync-retry-failed"
          @click="session.retryFailedLoads()"
        />
      </template>
    </UAlert>

    <p v-if="isEmpty" class="text-muted" data-testid="remote-sync-empty-state">
      {{ t('remoteSync.emptyState') }}
    </p>

    <ColumnList v-else :columns="columns" :narrow="narrowColumns" data-testid="remote-sync-list">
      <SyncDayRow
        v-for="view in rows"
        :key="view.row.taskId"
        :columns="columns"
        :row="view.row"
        :expanded="isExpanded(view)"
        :can-edit="view.canEdit"
        :show-editors="view.showEditors"
        :kind-label="kindLabelFor(view)"
        :kind="view.kind"
        :reason="reasonFor(view)"
        :issue-title="view.issueRef?.cachedTitle ?? null"
        :issue-id="view.issueRef?.remoteIssueId ?? null"
        :issue-reason="issueReasonFor(view)"
        :show-link-picker="view.linkable"
        :picker-config="view.tracker"
        :picker-scope="
          view.row.remoteProjectId && view.row.remoteProjectTitle
            ? {
                remoteProjectId: view.row.remoteProjectId,
                remoteProjectTitle: view.row.remoteProjectTitle,
              }
            : null
        "
        :day-label="dayLabels.plain"
        :comment="view.comment"
        :editing-title="editingTitleTaskId === view.row.taskId"
        :tracked-label="formatReportDuration(view.trackedSeconds)"
        :to-send-label="
          view.showEditors
            ? formatDurationValue(view.exportSeconds)
            : formatReportDuration(view.shownToSendSeconds)
        "
        :read-only-to-send="view.readOnlyToSend"
        :delta-label="formatSignedDuration(view.deltaSeconds)"
        :editing-to-send="editingToSendTaskId === view.row.taskId"
        :to-send-input="view.toSendInput"
        :activity-loading="view.state === 'activity_loading'"
        :activity-error="!!view.activities.errorKey"
        :activity-error-key="view.activities.errorKey"
        :activity-error-covered="view.activityFailureCovered"
        :activity-options="view.activities.options"
        :selected-activity-id="view.selectedActivityId"
        :no-activity="view.state === 'no_activity'"
        @toggle="toggleExpanded(view)"
        @link="(issue) => linkRemoteIssue(view, issue)"
        @edit-title="startEditTitle(view)"
        @update:comment="(value) => session.setComment(view.row.taskId, value)"
        @commit-title="commitEditTitle(view)"
        @cancel-title="cancelEditTitle(view)"
        @edit-to-send="startEditToSend(view)"
        @update:to-send="(value) => session.setExportDurationInput(view.row.taskId, value)"
        @commit-to-send="commitEditToSend(view)"
        @cancel-to-send="cancelEditToSend(view)"
        @update:activity="(value) => session.selectActivity(view.row.taskId, value)"
        @retry-activity="session.retryActivities(view.row.taskId)"
      >
        <!-- What the row needs before it can be exported, with the one action that settles it;
             matching a Remote log is in the expanded Remote logs. -->
        <template v-if="view.exportRecovery" #notice>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span :data-testid="`remote-sync-notice-text-${view.row.taskId}`">
              {{ reasonFor(view) }}
            </span>
            <UTooltip
              v-if="view.exportRecovery.status === 'unverified'"
              :text="t('remoteSync.state.needsActivity')"
              :disabled="view.canExportAgain || exporting"
              :content="{ side: 'top' }"
            >
              <UButton
                color="neutral"
                variant="soft"
                size="xs"
                :class="TOUCH_PILL_CLASS"
                :label="t('remoteSync.exportAgain')"
                :disabled="!view.canExportAgain || exporting"
                :data-testid="`remote-sync-export-again-${view.row.taskId}`"
                @click="exportAgain(view)"
              />
            </UTooltip>
            <UButton
              v-else
              color="neutral"
              variant="soft"
              size="xs"
              :class="TOUCH_PILL_CLASS"
              :label="t('common.retry')"
              :disabled="exporting"
              :data-testid="`remote-sync-retry-export-record-${view.row.taskId}`"
              @click="retryExportRecord(view)"
            />
          </div>
        </template>
        <template #detail>
          <SyncRowDetail
            :columns="columns"
            :task-id="view.row.taskId"
            :entries="view.row.entries"
            :export-records="view.row.exports"
            :tracker-id="view.row.config?.id ?? null"
            :tracker-destination="
              view.row.config
                ? { provider: view.row.config.systemType, baseUrl: view.row.config.baseUrl }
                : null
            "
            :show-remote-logs="!!view.issueRef && !!view.row.config"
            :remote-logs="view.remoteLogs.logs"
            :remote-logs-loading="view.remoteLogs.loading"
            :remote-logs-error-key="view.remoteLogs.errorKey"
            :remote-logs-loaded="view.remoteLogs.loaded"
            :can-reconcile="!!view.issueRef && !!view.row.config"
            :busy="reconciling"
            :format-entry-start="formatEntryTime"
            :format-entry-stop="formatEntryTime"
            @retry-remote-logs="session.retryRemoteLogs(view.row.taskId)"
            @link="(log) => matchRemoteLog(view, log)"
            @delete="(log, exportId) => deleteRemoteLog(view, log, exportId)"
          />
        </template>
      </SyncDayRow>
      <ColumnRow v-if="untitledSeconds > 0" data-testid="remote-sync-untitled-row">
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
          {{ formatReportDuration(untitledSeconds) }}
        </ColumnCell>
      </ColumnRow>
    </ColumnList>

    <SyncExportDialog
      v-model:open="exportDialogOpen"
      :date-label="dayLabels.plain"
      :included="exportPlan.included"
      :to-send-seconds="exportPlan.totalSeconds"
      :excluded="exportExcluded"
      :completed-count="exportCompletedCount"
      :total-count="exportTotalCount"
      :is-running="exporting"
      @confirm="confirmExportDialog"
      @cancel="cancelExportDialog"
    />
  </section>
</template>
