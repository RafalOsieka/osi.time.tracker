<script setup lang="ts">
/**
 * One summary figure: a label, the value (default slot, semibold with tabular figures, like a
 * table's total row, since it is the same kind of figure) and an optional one-line caption.
 * Pages lay it out in an equal-width grid.
 */
defineProps<{
  label: string;
  /** A Lucide icon shown in a small stone chip before the label. */
  icon?: string;
}>();
</script>

<template>
  <div class="panel grid min-w-0 content-start gap-1 px-5 py-4">
    <p class="m-0 flex items-center gap-2 text-caption/5 font-medium text-muted">
      <span
        v-if="icon"
        class="grid size-6 shrink-0 place-items-center rounded-md bg-elevated text-muted dark:bg-accented/60"
        aria-hidden="true"
      >
        <UIcon :name="icon" class="size-3.5" />
      </span>
      {{ label }}
    </p>
    <div
      class="flex min-h-8 items-center gap-2 text-2xl/8 font-semibold tabular-nums text-highlighted"
    >
      <slot />
    </div>
    <div v-if="$slots.caption" class="min-h-5 text-caption/5 text-muted">
      <slot name="caption" />
    </div>
  </div>
</template>
