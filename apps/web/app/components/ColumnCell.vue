<script setup lang="ts" generic="Key extends string">
import type { ColumnDefinition } from './ColumnList.vue';

/**
 * Where a cell sits in one of the list's other layouts: grid lines of its tracks and the line of
 * the row it takes.
 */
export type CellPlacement = { col: readonly [start: number, end: number]; row: number };

const {
  columns,
  col,
  to = undefined,
  narrow,
  medium = undefined,
  align = 'start',
} = defineProps<{
  columns: ReadonlyArray<ColumnDefinition<Key>>;
  col: NoInfer<Key>;
  to?: NoInfer<Key>;
  /** Below 40rem of list width, on the list's `narrow` tracks. */
  narrow: CellPlacement;
  /**
   * Below 52rem, in a list with a medium layout (`ColumnDefinition.medium`), on its columns; a
   * cell without one keeps its desktop column on the row's first line.
   */
  medium?: CellPlacement;
  align?: 'start' | 'end' | 'center';
}>();

// Placement goes through custom properties so the narrow layout can override it with
// classes; an inline `grid-column` would always win.
const placement = computed(() => {
  const start = columns.findIndex((column) => column.key === col) + 1;
  const end = to ? columns.findIndex((column) => column.key === to) + 2 : start + 1;
  return {
    '--col': `${start} / ${end}`,
    '--narrow-col': `${narrow.col[0]} / ${narrow.col[1]}`,
    '--narrow-row': String(narrow.row),
    ...(medium && {
      '--medium-col': `${medium.col[0]} / ${medium.col[1]}`,
      '--medium-row': String(medium.row),
    }),
  };
});
</script>

<template>
  <div
    role="cell"
    class="col-(--col) min-w-0 @max-[40rem]/list:col-(--narrow-col) @max-[40rem]/list:row-(--narrow-row)"
    :class="[
      align === 'end' && 'text-end',
      medium && '@max-[52rem]/list:col-(--medium-col) @max-[52rem]/list:row-(--medium-row)',
    ]"
    :style="placement"
  >
    <slot />
  </div>
</template>
