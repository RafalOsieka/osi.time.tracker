<script setup lang="ts">
import { calendarFormat } from '~/utils/calendar-format';

/**
 * The days of the Export backlog as a quiet attention note: a soft amber surface with the amber
 * icon, the label and each day as a link to its Remote Sync page, joined by " · ".
 */
const { days } = defineProps<{
  /** Calendar days, oldest first. */
  days: Array<string>;
}>();

const { t, locale } = useI18n();
const labelId = useId();

const dayFormat = computed(() => calendarFormat(locale.value, { day: 'numeric', month: 'short' }));
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg bg-attention px-4 py-2.5 text-sm ring ring-attention-edge ring-inset pointer-coarse:min-h-12"
    data-testid="dashboard-export-backlog"
  >
    <UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0 text-warning" aria-hidden="true" />
    <span :id="labelId" class="font-medium text-highlighted">
      {{ t('dashboard.exportBacklog') }}:
    </span>
    <!-- Under a coarse pointer each date is a 44px tall target, the dates 24px apart across their
         wider " · ", and wrapped lines stand apart, in a band at least 48px tall. On a phone the
         targets are the links' own boxes, so they wrap inside the note's padding, 8px apart and
         clear of the title. -->
    <ul
      class="m-0 flex list-none flex-wrap gap-y-1 p-0 pointer-coarse:gap-y-6 max-sm:pointer-coarse:gap-y-2"
      :aria-labelledby="labelId"
    >
      <li
        v-for="day in days"
        :key="day"
        class="not-first:before:px-2 not-first:before:text-muted not-first:before:content-['·'_/_''] pointer-coarse:not-first:before:px-2.5"
      >
        <ULink
          :to="`/sync/${day}`"
          class="touch-target rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary max-sm:pointer-coarse:inline-flex max-sm:pointer-coarse:min-h-11 max-sm:pointer-coarse:min-w-11 max-sm:pointer-coarse:items-center max-sm:pointer-coarse:justify-center"
        >
          {{ dayFormat.date(day) }}
        </ULink>
      </li>
    </ul>
  </div>
</template>
