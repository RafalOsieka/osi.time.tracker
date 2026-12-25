<script setup lang="ts">
import { Temporal } from 'temporal-polyfill';
import type { DashboardPastYearDto } from '~~/shared/types/dashboard';
import {
  calendarFormat,
  standaloneDate,
  weekdayAxisKey,
  weekdaysFrom,
} from '~/utils/calendar-format';

/**
 * The time of each day over the past year as a calendar heatmap: a column per week, a row per
 * weekday from the first day of the week. Arrow keys move by a day up and down and by a week left
 * and right, Home and End to the first and the last day, and activating a day opens its week (on
 * touch, its popover's "Open week").
 */
const { pastYear, firstDayOfWeek } = defineProps<{
  /** None until the first answer arrives. */
  pastYear: DashboardPastYearDto | undefined;
  /** ISO weekday that opens a week and the heatmap's first row. */
  firstDayOfWeek: number;
}>();

const emit = defineEmits<{ open: [day: string] }>();

const { t, locale } = useI18n();

const DAYS_PER_WEEK = 7;
/** Upper bounds of the levels between none and the top one, in hours. */
const LEVEL_HOURS = [2, 4, 8] as const;
const LEVELS = LEVEL_HOURS.map((hours) => hours * 3600);

const legend = computed(() => [
  t('dashboard.heatmap.levelNone'),
  ...LEVEL_HOURS.map((hours) => t('dashboard.pastYear.levelUpTo', { hours })),
  t('dashboard.pastYear.levelOver', { hours: LEVEL_HOURS.at(-1) }),
]);

const format = (options: Intl.DateTimeFormatOptions) => calendarFormat(locale.value, options);

const formats = computed(() => {
  return {
    month: format({ month: 'short' }),
    monthYear: format({ month: 'short', year: 'numeric' }),
    day: format({ weekday: 'short', day: 'numeric', month: 'short' }),
    dayYear: format({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
  };
});

/** Today's year: a day of it is named without the year, an earlier one with it. */
const currentYear = computed(() =>
  pastYear ? Temporal.PlainDate.from(pastYear.lastDay).year : undefined,
);

const days = computed(() => {
  if (!pastYear) {
    return undefined;
  }
  const first = Temporal.PlainDate.from(pastYear.firstDay);
  return pastYear.daySeconds.map((seconds, index) => {
    const date = first.add({ days: index });
    return {
      date: date.toString(),
      dayOfMonth: date.day,
      label: standaloneDate(
        (date.year === currentYear.value ? formats.value.day : formats.value.dayYear).date(
          date.toString(),
        ),
        locale.value,
      ),
      seconds,
    };
  });
});

/** Empty cells before the first day, so that it lands in its weekday's row. */
const lead = computed(() => {
  if (!pastYear) {
    return 0;
  }
  const first = Temporal.PlainDate.from(pastYear.firstDay);
  return (first.dayOfWeek - firstDayOfWeek + DAYS_PER_WEEK) % DAYS_PER_WEEK;
});

const dayCount = computed(() => days.value?.length ?? 0);
const weekCount = computed(() => Math.ceil((lead.value + dayCount.value) / DAYS_PER_WEEK));

/** Each week's column, as the index of the day in it on the given row; none outside the year. */
function dayAt(week: number, row: number): number | null {
  const index = week * DAYS_PER_WEEK + row - lead.value;
  return index >= 0 && index < dayCount.value ? index : null;
}

const rows = computed(() =>
  weekdaysFrom(firstDayOfWeek).map((weekday, row) => ({
    label: t(weekdayAxisKey(weekday)),
    cells: Array.from({ length: weekCount.value }, (_, week) => dayAt(week, row)),
  })),
);

const weekDays = (week: number) =>
  Array.from({ length: DAYS_PER_WEEK }, (_, row) => dayAt(week, row))
    .map((index) => (index === null ? undefined : days.value?.[index]))
    .filter((day) => day !== undefined);

/**
 * The month whose first day falls in a week names its column. The first column, when no month
 * starts in it, names the month it opens in, unless a month starts within the next two columns,
 * whose label would run into it. Each named column's day, by column.
 */
const namedDays = computed(() => {
  // The day each named column is named by.
  const named = Array.from(
    { length: weekCount.value },
    (_, week) => weekDays(week).find((day) => day.dayOfMonth === 1)?.date,
  );
  const opening = weekDays(0)[0];
  if (opening && !named[0] && !named[1] && !named[2]) {
    named[0] = opening.date;
  }
  return named;
});

/**
 * The first and the last label carry their year ("Dec 2025" … "Dec 2026"), so the two ends of the
 * year tell themselves apart.
 */
const monthLabels = computed(() => {
  const named = namedDays.value;
  const first = named.findIndex(Boolean);
  const last = named.findLastIndex(Boolean);
  return named.map((date, week) => {
    if (!date) {
      return '';
    }
    const format = week === first || week === last ? formats.value.monthYear : formats.value.month;
    return format.date(date);
  });
});

/**
 * A narrow section has no room for a year in a label: every label names its month alone, and the
 * line under the title opens with the range the labels span ("Dec 2025 – Dec 2026").
 */
const narrowMonthLabels = computed(() =>
  namedDays.value.map((date) => (date ? formats.value.month.date(date) : '')),
);
const yearRange = computed(() => {
  const first = namedDays.value.find(Boolean);
  const last = namedDays.value.findLast(Boolean);
  return first && last
    ? t('dashboard.pastYear.range', {
        first: standaloneDate(formats.value.monthYear.date(first), locale.value),
        last: formats.value.monthYear.date(last),
      })
    : undefined;
});

function open(index: number): void {
  const day = days.value?.[index];
  if (day) {
    emit('open', day.date);
  }
}
</script>

<template>
  <DashboardHeatmap
    id="dashboard-past-year"
    :heading="t('dashboard.pastYear.heading')"
    :hint="t('dashboard.pastYear.hint')"
    :touch-hint="t('dashboard.pastYear.touchHint')"
    :swipe-hint="t('dashboard.pastYear.swipeHint')"
    :activate-label="t('dashboard.pastYear.openWeek')"
    :caption="t('dashboard.pastYear.caption')"
    :legend="legend"
    :levels="LEVELS"
    :cells="days"
    :rows="rows"
    :column-labels="monthLabels"
    :narrow-column-labels="narrowMonthLabels"
    :narrow-hint-lead="yearRange"
    :initial-tab-stop="(pastYear?.daySeconds.length ?? 1) - 1"
    :steps="{ right: DAYS_PER_WEEK, down: 1 }"
    activatable
    start-at-end
    @activate="open"
  />
</template>
