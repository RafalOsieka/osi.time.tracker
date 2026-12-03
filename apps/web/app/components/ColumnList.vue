<script setup lang="ts" generic="Key extends string">
export type ColumnDefinition<Key extends string = string> = {
  key: Key;
  track: `${number}rem` | { fr: number; min: `${number}rem` };
  header?: string;
  headerSrOnly?: boolean;
  align?: 'start' | 'end' | 'center';
};

const {
  columns,
  narrow,
  stickyHeader = true,
  surface = 'card',
} = defineProps<{
  columns: readonly ColumnDefinition<Key>[];
  /**
   * `grid-template-columns` of every row below 40rem of list width, where rows leave the
   * shared columns and each cell takes its `narrow` placement.
   */
  narrow: string;
  stickyHeader?: boolean;
  /**
   * `card`: the whole list is one card. `canvas`: the list sits on the canvas, its header row a
   * quiet caption, and each run of rows wrapped in a `ColumnSection` is a card of its own.
   */
  surface?: 'card' | 'canvas';
}>();

/** The column gap (`gap-x-3`), in rem. */
const GAP_REM = 0.75;

const template = computed(() =>
  columns
    .map((column) =>
      column.track instanceof Object
        ? `minmax(${column.track.min},${column.track.fr}fr)`
        : column.track,
    )
    .join(' '),
);

/**
 * Where the first text column starts (`--text-start`): the fixed tracks before it and their gaps.
 * A detail block's inset hairline starts there.
 */
const textStart = computed(() => {
  const first = columns.findIndex((column) => column.track instanceof Object);
  const fixed = columns
    .slice(0, Math.max(first, 0))
    .reduce((sum, column) => sum + Number.parseFloat(String(column.track)) + GAP_REM, 0);
  return `${fixed}rem`;
});
</script>

<template>
  <div class="@container/list min-w-0 px-4" :class="surface === 'card' && 'panel'">
    <!--
      As one card the list sits white on the light canvas, one layer up in dark, and the card's edge
      closes the list, so the last row or detail block drops its own divider. On the canvas, each
      `ColumnSection` draws its own card and closes its rows the same way.
    -->
    <div
      role="table"
      class="grid gap-x-3 *:last:border-b-0 @max-[40rem]/list:block"
      :style="{ gridTemplateColumns: template, '--narrow-cols': narrow, '--text-start': textStart }"
    >
      <div
        role="row"
        class="col-span-full grid min-h-8 grid-cols-subgrid items-center @max-[40rem]/list:sr-only"
        :class="[
          surface === 'card'
            ? 'border-b border-default bg-default'
            : 'relative isolate bg-(--app-canvas) before:absolute before:-inset-x-4 before:inset-y-0 before:-z-1 before:bg-(--app-canvas)',
          stickyHeader && 'sticky top-0 z-10',
        ]"
      >
        <!-- An end-aligned header stays on one line over its figures, running into the gap before
             it when longer than a fixed duration column. -->
        <div
          v-for="(column, index) in columns"
          :key="column.key"
          role="columnheader"
          class="min-w-0 text-xs font-medium text-muted"
          :class="column.align === 'end' && 'flex justify-end text-end whitespace-nowrap'"
          :style="{ gridColumn: index + 1 }"
        >
          <span :class="column.headerSrOnly && 'sr-only'">{{ column.header }}</span>
        </div>
      </div>
      <slot />
    </div>
  </div>
</template>
