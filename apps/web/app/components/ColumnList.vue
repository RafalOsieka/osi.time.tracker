<script setup lang="ts" generic="Key extends string">
import type { CellPlacement } from './ColumnCell.vue';

export type ColumnTrack = `${number}rem` | { fr: number; min: `${number}rem` };

export type ColumnDefinition<Key extends string = string> = {
  key: Key;
  track: ColumnTrack;
  header?: string;
  headerSrOnly?: boolean;
  align?: 'start' | 'end' | 'center';
  /**
   * The column in the list's medium layout, below 52rem of list width (a tablet, a narrow desktop
   * window): its track there, and where its caption sits when the rows take two lines. Rows keep
   * the shared columns; a cell moves with its own `medium` placement. A list without any stays in
   * its desktop layout down to the `narrow` one.
   */
  medium?: { track?: ColumnTrack; header?: CellPlacement };
  /**
   * Where the column's caption sits below 40rem of list width, on the `narrow` tracks: a list
   * with any shows a caption band whose lines mirror its rows' lines; a list with none keeps its
   * captions for screen readers only there.
   */
  narrowHeader?: CellPlacement;
  /**
   * The column holds a finger's target (a row's trailing action): under a coarse pointer its
   * track is at least 44px (`--touch-target-min`, `main.css`), in every layout.
   */
  touchTarget?: boolean;
};

const {
  columns,
  narrow,
  stickyHeader = true,
  surface = 'card',
} = defineProps<{
  columns: ReadonlyArray<ColumnDefinition<Key>>;
  /**
   * `grid-template-columns` of every row below 40rem of list width, where rows leave the
   * shared columns and each cell takes its `narrow` placement.
   */
  narrow: string;
  /** Keeps the `card` list's captions in view while it scrolls. */
  stickyHeader?: boolean;
  /**
   * `card`: the whole list is one card, its captions on top. `canvas`: the list sits on the canvas
   * and each run of rows wrapped in a `ColumnSection` is a card of its own; the page puts the
   * captions (`ColumnHeaderRow`) at the top of the first one.
   */
  surface?: 'card' | 'canvas';
}>();

/** The column gap (`gap-x-3`), in rem. */
const GAP_REM = 0.75;

function trackTemplate(tracks: ReadonlyArray<ColumnTrack>) {
  return tracks
    .map((track, index) => {
      const css = track instanceof Object ? `minmax(${track.min},${track.fr}fr)` : track;
      return columns[index]?.touchTarget ? `max(${css},var(--touch-target-min))` : css;
    })
    .join(' ');
}

/**
 * Where the first text column starts (`--text-start`): the fixed tracks before it and their gaps.
 * A detail block's inset hairline starts there.
 */
function textStartOf(tracks: ReadonlyArray<ColumnTrack>) {
  const first = tracks.findIndex((track) => track instanceof Object);
  const fixed = tracks
    .slice(0, Math.max(first, 0))
    .reduce((sum, track) => sum + Number.parseFloat(String(track)) + GAP_REM, 0);
  return `${fixed}rem`;
}

const tracks = computed(() => columns.map((column) => column.track));
const hasMedium = computed(() => columns.some((column) => column.medium));
const mediumTracks = computed(() => columns.map((column) => column.medium?.track ?? column.track));

const tableStyle = computed(() => ({
  gridTemplateColumns: trackTemplate(tracks.value),
  '--narrow-cols': narrow,
  '--text-start': textStartOf(tracks.value),
  ...(hasMedium.value && {
    '--medium-cols': trackTemplate(mediumTracks.value),
    '--medium-text-start': textStartOf(mediumTracks.value),
  }),
}));
</script>

<template>
  <div class="@container/list min-w-0 px-4" :class="surface === 'card' && 'panel'">
    <!--
      As one card the list sits white on the light canvas, one layer up in dark, and the card's edge
      closes the list, so the last row or detail block drops its own divider. On the canvas, each
      `ColumnSection` draws its own card and closes its rows the same way.
    -->
    <!-- The medium tracks and text start outrank the inline desktop ones, hence `!`. Its rows
         carry an 8px inset of their own there, so 8px more closes the card 16px under the last,
         as on its sides; in the narrow layout a last row takes the 16px itself. -->
    <div
      role="table"
      class="grid gap-x-3 *:last:border-b-0 @max-[40rem]/list:block"
      :class="
        hasMedium &&
        '@max-[52rem]/list:grid-cols-(--medium-cols)! @max-[52rem]/list:[--text-start:var(--medium-text-start)]! @max-[52rem]/list:pb-2 @max-[40rem]/list:pb-0 @max-[40rem]/list:[&>[role=row]:last-child]:pb-4'
      "
      :style="tableStyle"
    >
      <ColumnHeaderRow
        v-if="surface === 'card'"
        :columns="columns"
        class="bg-default"
        :class="stickyHeader && 'sticky top-0 z-10'"
      />
      <slot />
    </div>
  </div>
</template>
