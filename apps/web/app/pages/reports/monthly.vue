<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue';
import type { TableColumn, TableProps } from '@nuxt/ui';
import type { MonthlyReportDto } from '~~/shared/types/report';
import type { TrackerDto } from '~~/shared/types/tracker';
import type { AttentionReason } from '~~/shared/utils/monthly-report-attention';
import { addCalendarMonths, monthDateRange } from '~~/shared/utils/report-month';
import { formatReportDuration } from '~/utils/format-report-duration';
import { extractCaughtMessageKey } from '~/utils/extract-message-key';
import { mapRemoteSyncClientError } from '~/composables/use-remote-sync-client';
import { createRemoteAdapter } from '~/utils/remote/create-remote-adapter';
import {
  buildTimesheetRows,
  cellWarning,
  summarizeRemoteHours,
  type RemoteHoursSummary,
  type RemoteStateByTracker,
  type TimesheetCellKind,
  type TimesheetRow,
  type TrackerCell,
} from '~/utils/monthly-timesheet';

const { t, locale } = useI18n();
usePageTitle(() => t('reports.monthly.pageTitle'));
const route = useRoute();
const router = useRouter();
const requestFetch = useRequestFetch();
const { get: getSecret } = useTrackerSecret();

function firstQueryString(
  value: string | null | undefined | Array<string | null>,
): string | undefined {
  if (value == null || Array.isArray(value)) return undefined;
  return value;
}

const monthQuery = computed(() => firstQueryString(route.query.month));

// Lazy: on the client the await resolves at once and the page fills in;
// on the server it still waits, so SSR and setup logic see the data.
const {
  data: reportData,
  pending: reportPending,
  error: reportError,
  refresh: refreshReport,
} = await useAsyncData(
  () => `reports-monthly:${monthQuery.value ?? 'default'}`,
  () => {
    const month = monthQuery.value;
    const query = month ? `?month=${encodeURIComponent(month)}` : '';
    return requestFetch<MonthlyReportDto>(`/api/reports/monthly${query}`);
  },
  { watch: [monthQuery], lazy: true },
);

const { data: trackersData, status: trackersStatus } = await useAsyncData(
  'trackers',
  () => requestFetch<TrackerDto[]>('/api/trackers'),
  { lazy: true },
);

watch(
  () => reportData.value?.month,
  (month) => {
    if (!month || monthQuery.value === month) return;
    void router.replace({ path: '/reports/monthly', query: { month } });
  },
  { immediate: true },
);

const reportErrorKey = computed(() =>
  reportError.value
    ? extractCaughtMessageKey(reportError.value, 'reports.monthly.loadError')
    : null,
);

const remoteByTracker = ref<RemoteStateByTracker>({});
const remotesReady = ref(false);

async function loadRemoteHours(report: MonthlyReportDto, configs: TrackerDto[]): Promise<void> {
  remotesReady.value = false;
  const range = monthDateRange(report.month);
  const byId = new Map(configs.map((config) => [config.id, config]));
  const next: RemoteStateByTracker = {};
  await Promise.all(
    report.trackers.map(async (tracker) => {
      const config = byId.get(tracker.id);
      const secret = config ? getSecret(config.id) : null;
      if (!config || !secret) {
        next[tracker.id] = {
          status: 'error',
          logs: [],
          errorKey: 'error.remoteTrackerSecretRequired',
        };
        return;
      }
      try {
        const adapter = createRemoteAdapter(config, secret);
        // The range fetch is already scoped to the current account
        // server-side; no preceding account-resolution call is needed.
        const logs = await adapter.fetchTimeLogsInRange({
          from: range.from,
          to: range.to,
        });
        next[tracker.id] = { status: 'ok', logs, errorKey: null };
      } catch (err) {
        next[tracker.id] = {
          status: 'error',
          logs: [],
          errorKey: mapRemoteSyncClientError(err, 'error.remoteTimeLogsFetchFailed'),
        };
      }
    }),
  );
  remoteByTracker.value = next;
  remotesReady.value = true;
}

watch(
  [reportData, trackersData, trackersStatus],
  ([report, configs, configsStatus]) => {
    // Wait for the tracker configs too, or every tracker would briefly report a missing secret.
    if (!import.meta.client || !report || configsStatus === 'pending') return;
    void loadRemoteHours(report, configs ?? []);
  },
  { immediate: true },
);

const monthLabel = computed(() => {
  const month = reportData.value?.month ?? monthQuery.value;
  if (!month) return '';
  const [year, monthNum] = month.split('-').map(Number);
  if (!year || !monthNum) return month;
  return standaloneDate(
    new Date(Date.UTC(year, monthNum - 1, 1)).toLocaleDateString(locale.value, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }),
    locale.value,
  );
});

function goMonth(delta: number) {
  const month = reportData.value?.month ?? monthQuery.value;
  if (!month) return;
  void router.push({ path: '/reports/monthly', query: { month: addCalendarMonths(month, delta) } });
}

/** Each flag's name, the title of its tap popover, and the reason it explains. */
const ATTENTION_I18N = {
  direct: { title: 'reports.monthly.flagDirect', reason: 'reports.monthly.reasonDirect' },
  unexported: {
    title: 'reports.monthly.flagUnexported',
    reason: 'reports.monthly.reasonUnexported',
  },
  remoteOnly: {
    title: 'reports.monthly.flagRemoteOnly',
    reason: 'reports.monthly.reasonRemoteOnly',
  },
  fetchFailed: {
    title: 'reports.monthly.flagFetchFailed',
    reason: 'reports.monthly.reasonFetchFailed',
  },
} as const satisfies Record<AttentionReason, { title: string; reason: string }>;

const rows = computed<TimesheetRow[]>(() =>
  reportData.value
    ? buildTimesheetRows(reportData.value, remoteByTracker.value, remotesReady.value)
    : [],
);

const showEmpty = computed(
  () =>
    !reportPending.value && !reportErrorKey.value && remotesReady.value && rows.value.length === 0,
);

const localTotalSeconds = computed(() =>
  (reportData.value?.days ?? []).reduce((sum, day) => sum + day.localSeconds, 0),
);

const remoteHoursSummary = computed((): RemoteHoursSummary =>
  reportData.value
    ? summarizeRemoteHours(reportData.value, remoteByTracker.value, remotesReady.value)
    : { kind: 'pending' },
);

const showSummaries = computed(() => !reportErrorKey.value);

const SUMMARY_PENDING = '-';

const localSummaryText = computed(() =>
  reportData.value ? formatReportDuration(localTotalSeconds.value) : SUMMARY_PENDING,
);

const remoteSummaryText = computed(() => {
  const summary = remoteHoursSummary.value;
  if (summary.kind === 'pending') return SUMMARY_PENDING;
  if (summary.kind === 'failed') return t('reports.monthly.trackerError');
  return formatReportDuration(summary.seconds);
});

/**
 * Duration cells share tabular figures. Plain values sit at 400 so a flagged value (600, warning)
 * differs by weight as well as colour; the totals row is 600.
 */
function durationTd(isTotal: boolean, extra = ''): string {
  const weight = isTotal ? 'font-semibold text-highlighted' : 'font-normal';
  // Positioned under a coarse pointer, so a flagged value's tap target fills the cell.
  return `text-end tabular-nums pointer-coarse:relative ${weight} ${isTotal ? '' : ROW_LINE} ${extra}`;
}

/**
 * The two underline looks. Amber (needs review): a Local value whose time reached no tracker, and
 * the other attention flags, in warning colour and semibold. Neutral: a Direct value, in the
 * tracker but matched to no export from this app, in body colour and weight. The dotted underline
 * is the cue that survives without colour (WCAG 1.4.1), the usual sign that a value explains
 * itself on hover.
 */
const FLAG_AMBER =
  'font-semibold text-warning underline decoration-warning/70 decoration-dotted decoration-2';
const FLAG_NEUTRAL =
  'font-normal text-default underline decoration-current/60 decoration-dotted decoration-2';

/**
 * A legend entry's key: a format sample ("h:mm", never a figure that could pass for table data)
 * in its flag's look, in miniature (12px, tabular), explaining itself as the values it keys do.
 */
const LEGEND_SAMPLE = 'me-1.5 text-xs tabular-nums underline-offset-[3px]';

/** Each tracker group opens with the same quiet divider, in both header rows and the body. */
const GROUP_DIVIDER = 'border-s border-default';

/**
 * On a phone the table scrolls sideways inside its card, every column at its content's width, and
 * Date and Tracked time stay pinned on its start edge on the card's surface (`sticky` also under a
 * coarse pointer, where a value's cell is otherwise `relative`). The Date column is exactly 7rem
 * (16px inset, an 88px date, 8px), so Tracked time's pin offset is its natural place and covers
 * nothing at rest. Its cells draw the borders there (separate borders), so a pinned cell carries its
 * row's divider with it and every divider runs on unbroken; Tracked time draws the hairline the first
 * tracker group's divider draws. Tight insets on the Tracker columns leave the start of the next
 * group showing at the card's edge. The totals row's pinned cells repeat its fill over the surface.
 */
const PINNED = 'max-sm:sticky max-sm:pointer-coarse:sticky max-sm:z-1 max-sm:bg-default';
const PINNED_DATE = `${PINNED} max-sm:start-0 max-sm:pe-2`;
const PINNED_TRACKED = `${PINNED} max-sm:start-28 max-sm:px-2 max-sm:border-e max-sm:border-default`;
/** The date's own width on a phone, so the Date column is exactly the pin offset `start-28`. */
const DATE_WIDTH = 'max-sm:inline-block max-sm:w-22';
/**
 * A Tracker group's caption on a phone: while the table scrolls sideways it stays 8px after the
 * pinned columns for as long as any of the group's columns is in view, then leaves with the group.
 */
const GROUP_CAPTION =
  'max-sm:sticky max-sm:start-[calc(var(--pinned-end,0px)+0.5rem)] max-sm:inline-block';
/** A Tracker group's later columns on a phone: 12px between figures. */
const TIGHT_PHONE = 'max-sm:ps-1 max-sm:pe-2';
/** A day row's divider on a phone, drawn by each cell. */
const ROW_LINE = 'max-sm:border-b max-sm:border-default';
const PINNED_TOTAL_FILL =
  'max-sm:before:absolute max-sm:before:inset-0 max-sm:before:-z-1 max-sm:before:bg-elevated/50';

/** A pinned body cell's row divider, or the totals row's fill. */
function pinnedTd(isTotal: boolean): string {
  return isTotal ? PINNED_TOTAL_FILL : ROW_LINE;
}

/**
 * Whether the table is wider than its card (only a phone's), so the legend says it scrolls, and
 * where its pinned Date and Tracked time columns end (`--pinned-end`), so that a Tracker group's
 * caption pins right after them (`GROUP_CAPTION`). Measured on the table's own scroller whenever it
 * or the table changes size.
 */
const timesheetTable = useTemplateRef<ComponentPublicInstance>('timesheetTable');
const tableOverflows = ref(false);
const pinnedEnd = ref<string>();
let tableResize: ResizeObserver | undefined;

function measureTableOverflow() {
  const scroller = timesheetTable.value?.$el;
  tableOverflows.value =
    scroller instanceof HTMLElement && scroller.scrollWidth > scroller.clientWidth + 1;
  const tracked =
    scroller instanceof HTMLElement ? scroller.querySelector('tbody td:nth-child(2)') : null;
  pinnedEnd.value =
    tracked instanceof HTMLElement ? `${tracked.offsetLeft + tracked.offsetWidth}px` : undefined;
}

watch(timesheetTable, (table) => {
  tableResize?.disconnect();
  const scroller = table?.$el;
  if (!(scroller instanceof HTMLElement) || !('ResizeObserver' in globalThis)) return;
  tableResize = new ResizeObserver(measureTableOverflow);
  tableResize.observe(scroller);
  const element = scroller.querySelector('table');
  if (element) tableResize.observe(element);
  measureTableOverflow();
});

onBeforeUnmount(() => tableResize?.disconnect());

// The totals row reads as the table's footer: a divider-weight rule, a soft neutral fill and
// semibold label and figures.
const tableMeta: TableProps<TimesheetRow>['meta'] = {
  class: {
    tr: (row) => (row.original.isTotal ? 'border-t border-default bg-elevated/50' : ''),
  },
};

/**
 * The day as "czw., 5 lis" (locale order): the weekday muted and right before the date it names,
 * so a month scans by week without a floating weekday column. Day keys are calendar dates, so
 * they format in UTC to stay on the same day.
 */
function dayParts(date: string) {
  const parts = new Intl.DateTimeFormat(locale.value, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).formatToParts(new Date(`${date}T00:00:00Z`));
  const weekdayAt = parts.findIndex((part) => part.type === 'weekday');
  // The weekday and the literal right after it ("czw., ") form the muted lead, when it leads.
  if (weekdayAt !== 0) {
    return {
      weekday: '',
      rest: standaloneDate(parts.map((part) => part.value).join(''), locale.value),
    };
  }
  const leadEnd = parts[1]?.type === 'literal' ? 2 : 1;
  return {
    // The row stands alone, so what shows first takes a capital ("Czw., 5 lis").
    weekday: standaloneDate(
      parts
        .slice(0, leadEnd)
        .map((part) => part.value)
        .join(''),
      locale.value,
    ),
    rest: parts
      .slice(leadEnd)
      .map((part) => part.value)
      .join(''),
  };
}

function flaggedDuration(input: {
  text: string;
  testId: string;
  warning: AttentionReason | null;
  warningTestId?: string;
  dimZero?: boolean;
  zero?: boolean;
  /** A day row's zero: a muted dash, so the grid stops reading as a sea of zeros. */
  dashZero?: boolean;
}) {
  if (input.warning) {
    const keys = ATTENTION_I18N[input.warning];
    const look = input.warning === 'direct' ? FLAG_NEUTRAL : FLAG_AMBER;
    return h(resolveComponent('ReportFlaggedValue'), {
      text: input.text,
      title: t(keys.title),
      reason: t(keys.reason),
      lookClass: `underline-offset-4 ${look}`,
      testid: input.warningTestId ?? input.testId,
    });
  }
  if (input.dashZero && input.zero) {
    return h('span', { class: 'text-muted', 'data-testid': input.testId }, [
      h('span', { 'aria-hidden': 'true' }, t('reports.monthly.zeroDash')),
      h('span', { class: 'sr-only' }, input.text),
    ]);
  }
  return h(
    'span',
    {
      // The Total row's zeros recede by weight and by the dimmed tone.
      class: input.dimZero && input.zero ? 'font-light text-dimmed' : undefined,
      'data-testid': input.testId,
    },
    input.text,
  );
}

function durationCell(
  row: TimesheetRow,
  cell: TrackerCell | undefined,
  kind: TimesheetCellKind,
  trackerId: string,
) {
  const testId = `reports-tracker-${trackerId}-${row.date}-${kind}`;
  if (!cell || cell.failed) {
    const failedText = t('reports.monthly.trackerError');
    if (row.isTotal) {
      return h('span', { 'data-testid': testId }, failedText);
    }
    return h('span', { 'data-testid': testId }, [
      flaggedDuration({
        text: failedText,
        testId,
        warning: 'fetchFailed',
        warningTestId: `reports-warning-${row.date}-fetch-${trackerId}`,
      }),
    ]);
  }
  const seconds =
    kind === 'app'
      ? cell.appSeconds
      : kind === 'direct'
        ? cell.directSeconds
        : cell.appSeconds + cell.directSeconds;
  const warning = cellWarning(row, cell, kind);
  const text = formatReportDuration(seconds);
  if (warning) {
    return h('span', { 'data-testid': testId }, [
      flaggedDuration({
        text,
        testId,
        warning,
        warningTestId: `reports-warning-${row.date}-${kind}-${trackerId}`,
      }),
    ]);
  }
  return flaggedDuration({
    text,
    testId,
    warning: null,
    dimZero: true,
    dashZero: !row.isTotal,
    zero: seconds === 0,
  });
}

const columns = computed<TableColumn<TimesheetRow>[]>(() => {
  const report = reportData.value;
  const trackers = report?.trackers ?? [];
  const dateCol: TableColumn<TimesheetRow> = {
    accessorKey: 'date',
    // Date and Local have no group above them: their headings sit on the lower header row, level
    // with the other column headings.
    header: t('reports.monthly.columnDate'),
    meta: {
      class: {
        th: `w-28 align-bottom ${PINNED_DATE}`,
        td: ({ row }) =>
          `text-highlighted ${row.original.isTotal ? 'font-semibold' : 'font-medium'} ${PINNED_DATE} ${pinnedTd(row.original.isTotal)}`,
      },
    },
    cell: ({ row }) => {
      const testId = `reports-day-${row.original.date}`;
      if (row.original.isTotal) {
        return h('span', { class: DATE_WIDTH, 'data-testid': testId }, t('reports.monthly.totals'));
      }
      const { weekday, rest } = dayParts(row.original.date);
      return h('span', { class: DATE_WIDTH, 'data-testid': testId }, [
        h('span', { class: 'font-normal text-muted' }, weekday),
        rest,
      ]);
    },
  };
  const localCol: TableColumn<TimesheetRow> = {
    accessorKey: 'localSeconds',
    header: t('reports.monthly.columnTracked'),
    meta: {
      class: {
        // Wide enough for "Czas zarejestrowany" on two lines; on a phone as wide as its longer
        // word, the caption on two lines.
        th: `w-32 text-end align-bottom max-sm:w-auto ${PINNED_TRACKED}`,
        td: ({ row }) =>
          `${durationTd(row.original.isTotal)} ${PINNED_TRACKED} ${row.original.isTotal ? PINNED_TOTAL_FILL : ''}`,
      },
    },
    cell: ({ row }) => {
      const text = formatReportDuration(row.original.localSeconds);
      const testId = `reports-local-${row.original.date}`;
      if (row.original.warnUnexported) {
        return h('span', { 'data-testid': testId }, [
          flaggedDuration({
            text,
            testId,
            warning: 'unexported',
            warningTestId: `reports-warning-${row.original.date}-local`,
          }),
        ]);
      }
      return flaggedDuration({
        text,
        testId,
        warning: null,
        dimZero: true,
        dashZero: !row.original.isTotal,
        zero: row.original.localSeconds === 0,
      });
    },
  };
  const trackerCols: TableColumn<TimesheetRow>[] = trackers.map((tracker, index) => {
    // On a phone the pinned Tracked time draws the first group's divider.
    const divider = index === 0 ? `${GROUP_DIVIDER} max-sm:border-s-0` : GROUP_DIVIDER;
    return {
      id: tracker.id,
      header: () =>
        h(
          'span',
          { class: GROUP_CAPTION, 'data-testid': `reports-tracker-group-${tracker.id}` },
          tracker.name,
        ),
      enableSorting: false,
      meta: {
        class: {
          // Centred over its three columns, whose end-aligned headings leave no common start edge,
          // in the section-label style (12px, medium, muted). The table is fixed-layout (Date and
          // Local fixed, every Tracker column an equal share of the rest), so numbers hold their
          // place whatever the headings.
          // On a phone start-aligned, so the next group's name shows at the card's edge.
          th: `py-2 text-center text-xs font-medium text-muted border-b max-sm:whitespace-nowrap max-sm:px-2 max-sm:text-start ${divider}`,
        },
      },
      columns: [
        {
          id: `${tracker.id}-app`,
          header: t('reports.monthly.columnExported'),
          enableSorting: false,
          meta: {
            class: {
              th: `ps-2 text-end whitespace-nowrap max-sm:pe-2 ${divider}`,
              td: ({ row }) => durationTd(row.original.isTotal, `max-sm:px-2 ${divider}`),
            },
          },
          cell: ({ row }) =>
            durationCell(row.original, row.original.trackerCells[tracker.id], 'app', tracker.id),
        },
        {
          id: `${tracker.id}-direct`,
          header: t('reports.monthly.columnDirect'),
          enableSorting: false,
          meta: {
            class: {
              th: `ps-2 text-end whitespace-nowrap ${TIGHT_PHONE}`,
              td: ({ row }) => durationTd(row.original.isTotal, TIGHT_PHONE),
            },
          },
          cell: ({ row }) =>
            durationCell(row.original, row.original.trackerCells[tracker.id], 'direct', tracker.id),
        },
        {
          id: `${tracker.id}-total`,
          header: t('reports.monthly.columnTotal'),
          enableSorting: false,
          meta: {
            class: {
              th: `ps-2 text-end whitespace-nowrap ${TIGHT_PHONE}`,
              td: ({ row }) => durationTd(row.original.isTotal, TIGHT_PHONE),
            },
          },
          cell: ({ row }) =>
            durationCell(row.original, row.original.trackerCells[tracker.id], 'total', tracker.id),
        },
      ],
    };
  });
  return [dateCol, localCol, ...trackerCols];
});
</script>

<template>
  <div data-testid="reports-monthly" class="space-y-6">
    <PageHeader :title="t('reports.monthly.pageTitle')">
      <PeriodStepper
        :prev-label="t('reports.monthly.previousMonth')"
        :next-label="t('reports.monthly.nextMonth')"
        prev-testid="reports-month-prev"
        next-testid="reports-month-next"
        @prev="goMonth(-1)"
        @next="goMonth(1)"
      >
        <PeriodLabel data-testid="reports-month-label">
          {{ monthLabel }}
        </PeriodLabel>
      </PeriodStepper>
    </PageHeader>

    <LoadError
      v-if="reportErrorKey"
      :message="t(reportErrorKey)"
      :retrying="reportPending"
      :retryable="reportError?.statusCode !== 422"
      testid="reports-monthly-error"
      @retry="refreshReport()"
    />

    <!-- Month totals: the shared stat cards, side by side across the content width. -->
    <div
      v-if="showSummaries"
      class="grid grid-cols-2 gap-3 sm:gap-4"
      data-testid="reports-monthly-summaries"
      aria-live="polite"
    >
      <StatCard :label="t('reports.monthly.summaryLocal')" icon="i-lucide-laptop">
        <span
          :class="localSummaryText === SUMMARY_PENDING ? 'text-dimmed' : undefined"
          data-testid="reports-summary-local"
        >
          {{ localSummaryText }}
        </span>
        <template #caption>{{ t('reports.monthly.summaryLocalCaption') }}</template>
      </StatCard>

      <StatCard :label="t('reports.monthly.summaryRemote')" icon="i-lucide-cable">
        <span
          v-if="remoteHoursSummary.kind === 'ok' || remoteHoursSummary.kind === 'pending'"
          :class="remoteSummaryText === SUMMARY_PENDING ? 'text-dimmed' : undefined"
          data-testid="reports-summary-remote"
        >
          {{ remoteSummaryText }}
        </span>
        <!-- An incomplete total: warning colour, weight, an icon and a tooltip, never colour alone. -->
        <UTooltip
          v-else-if="remoteHoursSummary.kind === 'partial'"
          :text="t('reports.monthly.summaryRemotePartial')"
          :content="{ side: 'bottom' }"
        >
          <span
            tabindex="0"
            class="inline-flex items-center gap-2 rounded-sm font-semibold text-warning focus-visible:outline-2 focus-visible:outline-primary"
            data-testid="reports-summary-remote"
          >
            {{ remoteSummaryText }}
            <UIcon name="i-lucide-triangle-alert" class="size-5" aria-hidden="true" />
          </span>
        </UTooltip>
        <span
          v-else
          class="inline-flex items-center gap-2 font-sans text-base font-medium text-error"
          data-testid="reports-summary-remote"
          :aria-label="t('reports.monthly.summaryRemoteFailed')"
        >
          <UIcon name="i-lucide-circle-alert" class="size-5 shrink-0" aria-hidden="true" />
          {{ remoteSummaryText }}
        </span>
        <template #caption>
          <span v-if="remoteHoursSummary.kind === 'partial'" class="text-warning">
            {{ t('reports.monthly.summaryRemotePartialCaption') }}
          </span>
          <template v-else>{{ t('reports.monthly.summaryRemoteCaption') }}</template>
        </template>
      </StatCard>
    </div>

    <p v-if="!reportErrorKey && showEmpty" class="text-muted" data-testid="reports-monthly-empty">
      {{ t('reports.monthly.empty') }}
    </p>

    <!-- The shared table style: 44px rows, quiet headers on the card's own ground. The legend is
         the card's footer: what an underlined value means, each key led by what it flags (a flag
         meaning, never a column definition), the two joined by " · ", then how to see each
         value's own reason. -->
    <div
      v-if="!reportErrorKey && !showEmpty"
      class="panel overflow-hidden"
      :style="{ '--pinned-end': pinnedEnd }"
    >
      <UTable
        ref="timesheetTable"
        :data="rows"
        :columns="columns"
        :meta="tableMeta"
        :loading="reportPending"
        :ui="{
          base: 'w-full table-fixed max-sm:w-auto max-sm:table-auto max-sm:border-separate max-sm:border-spacing-0',
        }"
        :data-testid="remotesReady ? 'reports-monthly-table-ready' : 'reports-monthly-table'"
        class="w-full"
      />
      <div
        class="grid gap-0.5 border-t border-default px-4 py-3 text-caption text-muted max-sm:text-balance"
        data-testid="reports-monthly-legend"
      >
        <!-- On a phone each key takes its own line, its text hanging after the sample. -->
        <p class="m-0 max-sm:grid max-sm:gap-0.5">
          <span class="max-sm:flex max-sm:items-baseline">
            <ReportFlaggedValue
              :text="t('reports.monthly.legendSample')"
              :title="t(ATTENTION_I18N.unexported.title)"
              :reason="t(ATTENTION_I18N.unexported.reason)"
              :look-class="`${LEGEND_SAMPLE} ${FLAG_AMBER}`"
              :fill-cell="false"
              testid="reports-monthly-legend-sample-unexported"
            />
            {{ t('reports.monthly.legendUnexported') }}
          </span>
          <span class="mx-2 text-dimmed before:content-['·'] max-sm:hidden" aria-hidden="true" />
          <span class="max-sm:flex max-sm:items-baseline">
            <ReportFlaggedValue
              :text="t('reports.monthly.legendSample')"
              :title="t(ATTENTION_I18N.direct.title)"
              :reason="t(ATTENTION_I18N.direct.reason)"
              :look-class="`${LEGEND_SAMPLE} ${FLAG_NEUTRAL}`"
              :fill-cell="false"
              testid="reports-monthly-legend-sample-direct"
            />
            {{ t('reports.monthly.legendInColumn', { column: t('reports.monthly.columnDirect') }) }}
            {{ t('reports.monthly.legendDirect') }}
          </span>
        </p>
        <!-- How to see a reason follows the pointer; both lines render, so server rendering
             never shows the wrong one. -->
        <p class="m-0 pointer-coarse:hidden" data-testid="reports-monthly-legend-hint">
          {{ t('reports.monthly.legend') }}
        </p>
        <p class="m-0 hidden pointer-coarse:block" data-testid="reports-monthly-legend-hint-touch">
          {{ t('reports.monthly.legendTouch') }}
        </p>
        <!-- Under touch on a phone, when the table runs past its card. -->
        <p
          v-if="tableOverflows"
          class="m-0 hidden max-sm:pointer-coarse:block"
          data-testid="reports-monthly-legend-swipe"
        >
          {{ t('reports.monthly.legendSwipe') }}
        </p>
      </div>
    </div>
  </div>
</template>
