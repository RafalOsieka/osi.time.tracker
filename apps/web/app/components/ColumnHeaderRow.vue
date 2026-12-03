<script setup lang="ts" generic="Key extends string">
import type { ColumnDefinition } from './ColumnList.vue';

const { columns } = defineProps<{ columns: readonly ColumnDefinition<Key>[] }>();
</script>

<!--
  The column captions of a `ColumnList`, a row on its columns with a hairline under it. A list that
  is one card puts it on top (`ColumnList`); a list on the canvas puts it at the top of its first
  `ColumnSection`, so the first section's heading sits above its card like every other one's.
  Below 40rem of list width the rows leave the columns, and the captions stay for screen readers.
-->
<template>
  <div
    role="row"
    class="col-span-full grid min-h-8 grid-cols-subgrid items-center border-b border-default @max-[40rem]/list:sr-only"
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
</template>
