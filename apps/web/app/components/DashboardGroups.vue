<script setup lang="ts">
import {
  DASHBOARD_COLOR_SLOTS,
  DASHBOARD_GROUPINGS,
  dashboardGroupKey,
} from '~~/shared/types/dashboard';
import type { DashboardDto, DashboardGroupDto, DashboardGrouping } from '~~/shared/types/dashboard';
import { formatReportDuration } from '~/utils/format-report-duration';

/** How the period's time splits over Projects or Trackers: a chart and a table beside it. */
const { dashboard, loading } = defineProps<{
  dashboard: Pick<DashboardDto, 'groups' | 'buckets' | 'period' | 'summary'> | undefined;
  /** The groups belong to a period being left, so placeholders stand in for them. */
  loading: boolean;
}>();
const grouping = defineModel<DashboardGrouping>('grouping', { required: true });

const { t, locale } = useI18n();

type ChartColor = `bg-chart-${string}`;

// Full class names, so Tailwind finds them.
const SLOT_COLORS = [
  'bg-chart-1',
  'bg-chart-2',
  'bg-chart-3',
  'bg-chart-4',
  'bg-chart-5',
  'bg-chart-6',
] as const satisfies { length: typeof DASHBOARD_COLOR_SLOTS };
const OTHER_COLOR: ChartColor = 'bg-chart-other';

const groupings = computed(() =>
  DASHBOARD_GROUPINGS.map((value) => ({
    value,
    label: t(`dashboard.grouping.${value}`),
    testid: `dashboard-grouping-${value}`,
  })),
);

const percent = computed(() => new Intl.NumberFormat(locale.value, { style: 'percent' }));

function groupName(group: DashboardGroupDto): string {
  return 'name' in group ? group.name : t(`dashboard.group.${group.kind}`);
}

/** A group without a slot is drawn as part of "Other". */
function groupColor(group: DashboardGroupDto): ChartColor {
  if (group.kind === 'noProject') {
    return 'bg-chart-no-project';
  }
  return group.colorSlot === null ? OTHER_COLOR : (SLOT_COLORS[group.colorSlot] ?? OTHER_COLOR);
}

const groups = computed(() => dashboard?.groups[grouping.value] ?? []);

/** A year's chart has a bar per month, a week's or month's a bar per day. */
const bucketKind = computed(() => (dashboard?.period.kind === 'year' ? 'month' : 'day'));

/** The chart has no badge, so its name says that a group is deleted. */
function toSeries(group: DashboardGroupDto) {
  return {
    key: dashboardGroupKey(group),
    name:
      'deleted' in group && group.deleted
        ? t('dashboard.deletedGroup', { name: group.name })
        : groupName(group),
    color: groupColor(group),
    bucketSeconds: group.bucketSeconds,
  };
}

/** Bottom to top: the colored groups largest first, then "Other" and "No project". */
const series = computed(() => {
  const colored = groups.value.filter((group) => group.colorSlot !== null).map(toSeries);
  const folded = groups.value.filter(
    (group) => group.colorSlot === null && group.kind !== 'noProject',
  );
  const other = folded.length
    ? [
        {
          key: 'other',
          name: t('dashboard.group.other'),
          color: OTHER_COLOR,
          bucketSeconds: (dashboard?.buckets ?? []).map((_, index) =>
            folded.reduce((sum, group) => sum + (group.bucketSeconds[index] ?? 0), 0),
          ),
        },
      ]
    : [];
  const noProject = groups.value.filter((group) => group.kind === 'noProject').map(toSeries);
  return [...colored, ...other, ...noProject];
});
</script>

<template>
  <section
    class="grid gap-4"
    aria-labelledby="dashboard-groups-heading"
    :aria-busy="loading"
    data-testid="dashboard-groups"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="grid gap-0.5">
        <h2 id="dashboard-groups-heading" class="m-0 text-base font-semibold text-highlighted">
          {{ t('dashboard.timeInPeriod') }}
        </h2>
        <p class="m-0 text-sm text-pretty text-muted" data-testid="dashboard-groups-hint">
          {{ t(`dashboard.timeInPeriodHint.${bucketKind}.${grouping}`) }}
        </p>
      </div>
      <SegmentedControl
        :options="groupings"
        :selected="grouping"
        :label="t('dashboard.groupBy')"
        @select="(value) => (grouping = value)"
      />
    </div>

    <!-- Side by side, the table's card takes the chart card's height, so the two read as one
         block. -->
    <div class="flex min-w-0 flex-wrap items-stretch gap-4">
      <!-- The chart's placeholder has its size, so the chart does not move on arrival. -->
      <template v-if="loading || !dashboard">
        <USkeleton class="h-72 min-w-0 flex-[3_1_26rem] rounded-xl" aria-hidden="true" />
        <USkeleton class="h-40 min-w-0 flex-[2_1_18rem] rounded-xl" aria-hidden="true" />
      </template>
      <template v-else>
        <!-- 3:2 on the desktop; below lg about 55:45, so the table's names fit a tablet's row. -->
        <div class="panel min-h-72 min-w-0 flex-[3_1_26rem] p-4 max-lg:flex-[11_1_20rem]">
          <DashboardChart
            :series="series"
            :buckets="dashboard.buckets"
            :kind="dashboard.period.kind"
            :grouping="grouping"
          />
        </div>
        <!-- A plain table in the shared table style: UTable cannot mark a group's name as its
             row's header, so a screen reader would read the numbers of a column without the
             group. -->
        <div class="panel relative min-w-0 flex-[2_1_18rem] max-lg:flex-[9_1_18rem]">
          <table class="w-full table-fixed" data-testid="dashboard-groups-table">
            <caption class="sr-only">
              {{ t(`dashboard.groupsCaption.${grouping}`) }}
            </caption>
            <thead class="text-xs text-muted">
              <tr class="*:px-4 *:py-2.5 *:font-medium">
                <th scope="col" class="text-start">{{ t(`dashboard.grouping.${grouping}`) }}</th>
                <!-- Below lg the figure columns fit their figures and the name takes the rest. -->
                <th scope="col" class="w-24 text-end max-lg:w-20">
                  {{ t('dashboard.columnTime') }}
                </th>
                <th scope="col" class="w-20 text-end max-lg:w-18">
                  {{ t('dashboard.columnShare') }}
                </th>
              </tr>
            </thead>
            <tbody class="text-sm">
              <tr
                v-for="group in groups"
                :key="dashboardGroupKey(group)"
                class="border-t border-default *:px-4 *:py-3"
              >
                <!-- Below lg the swatch and the name are a row, so a wrapped name's second line
                     hangs at the name's start, not under the swatch; the desktop keeps them
                     inline, with the space after the swatch. -->
                <th scope="row" class="text-start font-medium wrap-anywhere text-highlighted">
                  <span class="max-lg:flex max-lg:items-baseline max-lg:gap-2">
                    <span
                      class="me-2 inline-block size-2.5 shrink-0 rounded-xs max-lg:me-0"
                      :class="groupColor(group)"
                      aria-hidden="true"
                      data-testid="dashboard-group-swatch"
                    />
                    {{ groupName(group) }}
                    <UBadge
                      v-if="'deleted' in group && group.deleted"
                      color="neutral"
                      variant="soft"
                      size="sm"
                      :label="t('dashboard.deleted')"
                    />
                  </span>
                </th>
                <td class="text-end tabular-nums text-highlighted">
                  {{ formatReportDuration(group.totalSeconds) }}
                </td>
                <td class="text-end text-muted tabular-nums">
                  {{ percent.format(group.totalSeconds / dashboard.summary.totalSeconds) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>
  </section>
</template>
