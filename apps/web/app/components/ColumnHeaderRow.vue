<script setup lang="ts" generic="Key extends string">
import type { ColumnDefinition } from './ColumnList.vue';

const { columns } = defineProps<{ columns: ReadonlyArray<ColumnDefinition<Key>> }>();

const hasNarrowBand = computed(() => columns.some((column) => column.narrowHeader));
</script>

<!--
  The column captions of a `ColumnList`, a row on its columns with a hairline under it. A list that
  is one card puts it on top (`ColumnList`); a list on the canvas puts it at the top of its first
  `ColumnSection`, so the first section's heading sits above its card like every other one's.
  In the list's medium layout a caption with a `medium.header` placement moves with its cells (the
  inline desktop column gives way, hence `!`). Below 40rem of list width the rows leave the
  columns: a list whose columns place their captions there (`narrowHeader`) shows them as a band
  on the narrow tracks, each caption on the line and lane it labels; otherwise the captions stay for
  screen readers.
-->
<template>
  <div
    role="row"
    class="col-span-full grid min-h-8 grid-cols-subgrid items-center border-b border-default"
    :class="[
      columns.some((column) => column.medium?.header) &&
        '@max-[52rem]/list:gap-y-2 @max-[52rem]/list:py-2',
      hasNarrowBand
        ? '@max-[40rem]/list:grid-cols-(--narrow-cols) @max-[40rem]/list:gap-x-2 @max-[40rem]/list:gap-y-1 @max-[40rem]/list:py-2'
        : '@max-[40rem]/list:sr-only',
    ]"
  >
    <!-- An end-aligned header stays on one line over its figures, running into the gap before
         it when longer than a fixed duration column. -->
    <div
      v-for="(column, index) in columns"
      :key="column.key"
      role="columnheader"
      class="min-w-0 text-xs font-medium text-muted"
      :class="[
        column.align === 'end' && 'flex justify-end text-end whitespace-nowrap',
        column.medium?.header &&
          '@max-[52rem]/list:col-(--medium-col)! @max-[52rem]/list:row-(--medium-row)',
        hasNarrowBand &&
          (column.narrowHeader
            ? '@max-[40rem]/list:col-(--narrow-col)! @max-[40rem]/list:row-(--narrow-row)'
            : '@max-[40rem]/list:sr-only'),
      ]"
      :style="{
        gridColumn: index + 1,
        ...(column.medium?.header && {
          '--medium-col': `${column.medium.header.col[0]} / ${column.medium.header.col[1]}`,
          '--medium-row': String(column.medium.header.row),
        }),
        ...(column.narrowHeader && {
          '--narrow-col': `${column.narrowHeader.col[0]} / ${column.narrowHeader.col[1]}`,
          '--narrow-row': String(column.narrowHeader.row),
        }),
      }"
    >
      <span :class="column.headerSrOnly && 'sr-only'">{{ column.header }}</span>
    </div>
  </div>
</template>
