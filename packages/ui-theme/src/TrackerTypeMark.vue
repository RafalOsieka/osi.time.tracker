<script setup lang="ts">
import type { TrackerSystemType } from '@osi/time-tracker-remote-trackers/contracts';

/**
 * The short type mark ("OP", "RM") shown before a Tracker's name in lists and selects, so every
 * system has an identity without leaving the palette; a lighter tint and a smaller radius than
 * the action tiles keep it from reading as a button. `null` is a local Project: the same chip in
 * neutral slate with a laptop glyph. Decorative: the text beside it names it.
 *
 * The glyph is Lucide's `laptop`, inline: a Nuxt UI component imported here would load a second
 * copy of Nuxt UI beside the app's own.
 */
const { systemType } = defineProps<{ systemType: TrackerSystemType | null }>();

const MARKS = {
  openproject: 'OP',
  redmine: 'RM',
} as const satisfies Record<TrackerSystemType, string>;
</script>

<template>
  <span
    class="inline-flex h-5 min-w-7 shrink-0 items-center justify-center rounded-sm px-1 text-[11px]/none font-semibold tracking-wide"
    :class="
      systemType
        ? 'bg-primary-100/50 text-primary dark:bg-primary/10'
        : 'bg-elevated text-muted ring-1 ring-default ring-inset dark:bg-accented/60'
    "
    aria-hidden="true"
    data-testid="tracker-type-mark"
  >
    <template v-if="systemType">{{ MARKS[systemType] }}</template>
    <svg
      v-else
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      class="size-3.5"
      data-testid="tracker-type-mark-local"
    >
      <path
        fill="none"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2zm2.054 10.987H3.946"
      />
    </svg>
  </span>
</template>
