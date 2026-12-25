<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue';
import type { CellSteps } from '~/composables/use-chart-cells';
import { formatReportDuration } from '~/utils/format-report-duration';
import { fitAcrossRows } from '~/utils/tap-popover-fit';
import type { Band } from '~/utils/tap-popover-fit';

/**
 * A Dashboard heatmap: a card with a heading, a hint and a legend of five fixed levels, over a
 * grid of cells in labelled rows and columns. The grid is one tab stop. The arrow keys move by
 * `steps`, Home and End to the first and the last cell, and Enter, Space or a click activate a
 * cell when `activatable`.
 * Hovering or focusing a cell shows its label and time. Under a coarse pointer, which cannot
 * hover, a tap selects the cell and opens a popover next to it with its label and time; on an
 * activatable grid the tap does not activate the cell, and the popover adds the `activateLabel`
 * action that does what a click does.
 */
const {
  id,
  heading,
  hint,
  caption,
  legend,
  levels,
  cells,
  rows,
  columnLabels,
  initialTabStop,
  steps,
  narrowColumnLabels = undefined,
  narrowHintLead = undefined,
  touchHint = undefined,
  swipeHint = undefined,
  activateLabel = undefined,
  activatable = false,
  startAtEnd = false,
  phoneLabelEvery = undefined,
} = defineProps<{
  /** Prefix of the element ids and test ids. */
  id: string;
  heading: string;
  /** Describes the grid too. */
  hint: string;
  /** The hint under a coarse pointer, when it differs (both render; CSS shows one). */
  touchHint?: string;
  /** Leads the touch hint on a phone, where the grid scrolls: how to see the rest of it. */
  swipeHint?: string;
  /** The action of an activatable cell's popover under a coarse pointer. */
  activateLabel?: string;
  /** The grid's accessible name. */
  caption: string;
  /** Names of the levels from none to the top one. */
  legend: Array<string>;
  /** Upper bounds in seconds of the levels between none and the top one. */
  levels: ReadonlyArray<number>;
  /** None until the first answer arrives. */
  cells: Array<{ label: string; seconds: number }> | undefined;
  /** Each row's cells as indexes into `cells`; none where a row has no cell in that column. */
  rows: Array<{ label: string; cells: Array<number | null> }>;
  /** One per column, empty where a column has none. */
  columnLabels: Array<string>;
  /**
   * The column labels when the section is narrower than the desktop's (52rem), where a long
   * label would crowd the next one: months without their year.
   */
  narrowColumnLabels?: Array<string>;
  /**
   * Leads the hint when the section is narrower than the desktop's (52rem), saying what the
   * narrow labels leave out, such as the range of years they span.
   */
  narrowHintLead?: string;
  initialTabStop: number;
  steps: CellSteps;
  activatable?: boolean;
  /** A grid wider than its box starts scrolled to its last columns. */
  startAtEnd?: boolean;
  /**
   * On a phone only every this many columns keeps its label, centred on its column (the Daily
   * rhythm's 24 hours fit the card, labelled every 6 hours).
   */
  phoneLabelEvery?: number;
}>();

const emit = defineEmits<{ activate: [index: number] }>();

const { t } = useI18n();

// Full class names, so Tailwind finds them.
const LEVEL_COLORS = ['bg-heat-0', 'bg-heat-1', 'bg-heat-2', 'bg-heat-3', 'bg-heat-4'] as const;

/** The level of the time as shown, in whole minutes, so that a shade never contradicts it. */
function levelOf(seconds: number): number {
  const shown = Math.floor(seconds / 60) * 60;
  if (shown <= 0) {
    return 0;
  }
  const level = levels.findIndex((bound) => shown <= bound);
  return level === -1 ? levels.length + 1 : level + 1;
}

const shownCells = computed(() =>
  (cells ?? []).map(({ label, seconds }) => {
    const time = formatReportDuration(seconds);
    return {
      label,
      time,
      color: LEVEL_COLORS[levelOf(seconds)],
      name: t('dashboard.heatmap.cell', { label, time }),
    };
  }),
);

/**
 * Widths in rem of the row labels, of the smallest cell and of the gap (`gap-0.75`). The smallest
 * cell lets a year of weeks fit a tablet's card whole, its first month label in view; a phone
 * scrolls.
 */
const LABEL_REM = 2;
const CELL_REM = 0.5625;
const GAP_REM = 0.1875;

/**
 * The scrolling grid rests at its end, which can leave a sliver of a week under the pinned labels
 * (a phone). Its cells then grow by a fraction of a pixel or so, until the box between the pinned
 * labels and its inner edge holds whole weeks: the first week in view starts on the pinned column's
 * edge and the last ends on the card's inner edge, the labels' column as wide as every heatmap's.
 */
const restCellPx = ref(0);
/** The smallest cell: the resting cell size when there is one. */
const cellTrack = computed(() => (restCellPx.value ? `${restCellPx.value}px` : `${CELL_REM}rem`));

/** The row labels, then one track per column that never gets narrower than a small cell. */
const columns = computed(() => ({
  gridTemplateColumns: `${LABEL_REM}rem repeat(${columnLabels.length}, minmax(${cellTrack.value}, 1fr))`,
}));
/**
 * The column labels, each spanning from its column to the next label, so none is clipped by the
 * one after it. The last one ends at the grid's end when fewer than three columns are left for it,
 * so a month or hour near the end shows in full instead of running out of the card.
 */
const placedLabels = computed(() => {
  const starts = columnLabels.flatMap((label, column) => (label ? [column] : []));
  return starts.map((column, index) => {
    const end = starts[index + 1] ?? columnLabels.length;
    const alignEnd = index === starts.length - 1 && end - column < 3;
    const label = columnLabels[column];
    const short = narrowColumnLabels?.[column];
    return {
      label,
      short: short && short !== label ? short : undefined,
      // The first track holds the row labels.
      gridColumn: `${column + 2} / ${end + 2}`,
      phoneColumn: `${column + 2} / ${column + 3}`,
      alignEnd,
      onPhone: phoneLabelEvery === undefined || column % phoneLabelEvery === 0,
    };
  });
});

/** The grid never gets narrower than its smallest cells, so a narrow screen scrolls it. */
const minWidth = computed(() =>
  restCellPx.value
    ? `calc(${LABEL_REM + columnLabels.length * GAP_REM}rem + ${columnLabels.length * restCellPx.value}px)`
    : `${LABEL_REM + columnLabels.length * (CELL_REM + GAP_REM)}rem`,
);

const {
  tabStop,
  shownIndex,
  shownElement,
  keepCell,
  cellOf,
  onMouseover,
  onFocusin,
  onFocusout,
  moveFocus,
} = useChartCells({
  grid: useTemplateRef('grid'),
  tooltip: useTemplateRef('tooltip'),
  count: () => shownCells.value.length,
  steps: () => steps,
  initialTabStop,
});
const shown = computed(() =>
  shownIndex.value === null ? undefined : shownCells.value[shownIndex.value],
);

/**
 * On a phone the pinned row labels of the scrolling grid cover their gap too, so the weeks and
 * month labels scrolling under them clip cleanly on their edge.
 */
const pinnedEdge = computed(() =>
  startAtEnd ? 'max-sm:shadow-[0.1875rem_0_var(--ui-bg)]' : undefined,
);

/**
 * A column label not wholly in view in a scrolled grid is hidden rather than cut to a stub under
 * the pinned row labels. Only the grid that starts at its end scrolls (on a phone); a grid that
 * fits its box shows every label.
 */
const scroller = useTemplateRef<HTMLElement>('scroller');
const LABEL_THRESHOLDS = [0, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99, 1];
const labelElements = new Map<number, Element>();
const cutLabels = ref<ReadonlySet<number>>(new Set());
let labelObserver: IntersectionObserver | undefined;

function keepLabel(element: Element | ComponentPublicInstance | null, index: number): void {
  const previous = labelElements.get(index);
  if (previous === element) {
    return;
  }
  if (previous) {
    labelObserver?.unobserve(previous);
  }
  if (element instanceof Element) {
    labelElements.set(index, element);
    labelObserver?.observe(element);
  } else {
    labelElements.delete(index);
  }
}

/** The pinned row labels and their gap, which cover the scrolling grid's start edge, in px. */
function pinnedWidthPx(): number {
  const remPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return (LABEL_REM + GAP_REM) * remPx;
}

function observeLabels(root: HTMLElement): void {
  labelObserver = new IntersectionObserver(
    (entries) => {
      const next = new Set(cutLabels.value);
      for (const entry of entries) {
        const index = [...labelElements].find(([, element]) => element === entry.target)?.[0];
        if (index === undefined) {
          continue;
        }
        // A pixel's tolerance, so subpixel layout never hides a label in full view.
        const cut = entry.intersectionRect.width < entry.boundingClientRect.width - 1;
        if (cut) {
          next.add(index);
        } else {
          next.delete(index);
        }
      }
      cutLabels.value = next;
    },
    {
      root,
      rootMargin: `0px 0px 0px -${Math.round(pinnedWidthPx())}px`,
      threshold: LABEL_THRESHOLDS,
    },
  );
  for (const element of labelElements.values()) {
    labelObserver.observe(element);
  }
}

/** Measures the resting cell size (`restCellPx`) afresh, then the labels' cover. */
async function alignRestingWeek(): Promise<void> {
  restCellPx.value = 0;
  await nextTick();
  const root = scroller.value;
  if (!root) {
    return;
  }
  restCellPx.value = restingCellPx(root);
  await nextTick();
  if ('IntersectionObserver' in globalThis) {
    labelObserver?.disconnect();
    observeLabels(root);
  }
}

/**
 * The cell size at which whole weeks fill the box between the pinned labels and the scroller's
 * inner edge, when the grid scrolls; otherwise none.
 */
function restingCellPx(root: HTMLElement): number {
  if (root.scrollWidth <= root.clientWidth + 1) {
    return 0;
  }
  const remPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const gapPx = GAP_REM * remPx;
  const cellPx = CELL_REM * remPx;
  const room = root.clientWidth - pinnedWidthPx();
  const weeks = Math.floor((room + gapPx) / (cellPx + gapPx));
  return weeks > 0 ? (room - (weeks - 1) * gapPx) / weeks : 0;
}

let restResize: ResizeObserver | undefined;

watch(
  scroller,
  (root) => {
    labelObserver?.disconnect();
    restResize?.disconnect();
    if (!root || !startAtEnd) {
      return;
    }
    if ('ResizeObserver' in globalThis) {
      restResize = new ResizeObserver(() => void alignRestingWeek());
      restResize.observe(root);
    }
    void alignRestingWeek();
  },
  { flush: 'post' },
);

onBeforeUnmount(() => {
  labelObserver?.disconnect();
  restResize?.disconnect();
});

function activate(index: number | null): void {
  if (activatable && index !== null) {
    emit('activate', index);
  }
}

/**
 * The tap popover's placement, kept inside the card's content edge as well as the page gutter (the
 * card's 16px inset on top of `TAP_POPOVER_CONTENT`'s padding), so a cell at the grid's end does
 * not put it on the card's hairline. It leaves the grid's axis labels readable: below the tapped
 * cell for the short Daily rhythm grid, and beside it, towards the grid's middle, for the 12-month
 * one, whose bottom rows sit on the card's lower edge.
 */
const CARD_INSET_PX = 16;
/** How far the selected cell's outline reaches past the cell, so the popover keeps 8px from it. */
const SELECTED_OUTLINE_PX = 3;
/** How far the popover keeps off the legend's swatches. */
const LEGEND_CLEARANCE_PX = 4;
type TapSide = 'bottom' | 'top' | 'left' | 'right';
/**
 * Under a coarse pointer, at every size, the popover keeps its compact width and its side inside
 * the grid in view (the scroll area crossed with the rows): clear of the weekday axis and the card's
 * inner edge, past the rows only into their outer gaps, never over the column labels or the legend,
 * and shifted along its side to fit. Its edges fall in the middle of the grid's gaps, so no row or
 * column shows in part and the cells it leaves are whole and can be tapped again. Beside a 12-month
 * day its near edge sits in the gap past the neighbouring week and it widens until its far edge is
 * in a gap too; when it is taller than the rows it spans both outer gaps, from under the month
 * labels to the legend's clearance, so its top and bottom edges are on gaps as well; below or above a Daily rhythm hour it starts in the gap past the next row, its height snapped
 * to whole rows and its width to whole columns around the tapped one. On a phone, whose Daily
 * rhythm rows are too few for that, it starts in the gap next to the tapped row instead, below it
 * when it fits before the legend and otherwise above it (`fitAcrossRows`). On a phone the tapped cell's
 * outline is drawn inside it (`SELECTED_INSET`). Pitches are measured, not the cells' boxes alone:
 * a Daily rhythm row is taller than its cells (the weekday label sets its height).
 */
type GridLane = {
  /** From one row (or column) of cells to the next. */
  pitch: number;
  /** The clear space between two rows (or columns) of cells. */
  gap: number;
};
type TouchPlacement = {
  /** The scroll area and the rows: the popover stays inside both. */
  boundary: Array<HTMLElement>;
  collisionPadding: { top: number; right: number; bottom: number; left: number };
  sideOffset: number;
  /** Below or above an hour: the rows its height snaps to (`snapToLanes`). */
  rows: GridLane | null;
  /** Below or above an hour on a phone: each row's cells, the tapped one and the outer limits. */
  phoneRows: { cells: Array<Band>; tapped: number; limits: Band } | null;
  /** Below or above an hour: each column's start edge, the tapped one, and their lane. */
  hours: { starts: Array<number>; tapped: number; lane: GridLane } | null;
  /** Beside a day: the columns its far edge falls between. */
  columns: GridLane | null;
  /** Beside a day: the rows' height, and the span from under the month labels to the legend. */
  span: { rows: number; outer: number } | null;
};

function tapPopoverContent(
  side: TapSide,
  placement: TouchPlacement | null,
  alignOffset: number | null,
  rowsFit: { side: TapSide; sideOffset: number } | null,
) {
  if (placement) {
    return {
      ...TAP_POPOVER_CONTENT,
      side: rowsFit?.side ?? side,
      sideOffset: rowsFit?.sideOffset ?? placement.sideOffset,
      collisionBoundary: placement.boundary,
      collisionPadding: placement.collisionPadding,
      sticky: 'always' as const,
      // Below an hour, once its width is snapped, its start edge goes into a column gap.
      align: alignOffset === null ? ('center' as const) : ('start' as const),
      alignOffset: alignOffset ?? 0,
    };
  }
  return {
    ...TAP_POPOVER_CONTENT,
    side,
    sideOffset: TAP_POPOVER_CONTENT.sideOffset + SELECTED_OUTLINE_PX,
    collisionPadding: {
      left: TAP_POPOVER_CONTENT.collisionPadding.left + CARD_INSET_PX,
      right: TAP_POPOVER_CONTENT.collisionPadding.right + CARD_INSET_PX,
    },
  };
}

const legendList = useTemplateRef<HTMLElement>('legendList');
const phone = useMediaQuery(PHONE_MEDIA_QUERY);

/** Measured from the tapped cell, its row, the grid and the legend; none without a layout. */
function touchPlacementFor(cell: HTMLElement, side: TapSide): TouchPlacement | null {
  const area = scroller.value;
  const row = cell.closest('[role="row"]');
  const grid = cell.closest('[role="grid"]');
  if (!area || !(row instanceof HTMLElement) || !(grid instanceof HTMLElement)) {
    return null;
  }
  const cellBox = cell.getBoundingClientRect();
  const gridBox = grid.getBoundingClientRect();
  const columnGap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
  const rowGap = Number.parseFloat(getComputedStyle(grid).rowGap) || 0;
  const rowPitch = row.getBoundingClientRect().height + rowGap;
  const columnPitch = cellBox.width + columnGap;
  if (cellBox.width <= 0 || cellBox.height <= 0) {
    return null;
  }
  // The boundary's start edge: the scroll area's, or the grid's where it does not scroll.
  const start = Math.max(area.getBoundingClientRect().left, gridBox.left);
  const axisEnd = row.firstElementChild?.getBoundingClientRect().right ?? start;
  // The legend's swatches start under its top padding.
  const legendTop = legendList.value
    ? legendList.value.getBoundingClientRect().top +
      (Number.parseFloat(getComputedStyle(legendList.value).paddingTop) || 0)
    : gridBox.bottom;
  const below = Math.max(0, legendTop - LEGEND_CLEARANCE_PX - gridBox.bottom);
  const collisionPadding = {
    top: -rowGap / 2,
    right: 0,
    bottom: -below,
    left: axisEnd - start + columnGap / 2,
  };
  const boundary = [area, grid];
  if (side === 'bottom') {
    const cells = [...row.children].slice(1);
    const rowElements = [...grid.children];
    const phoneRows = phone.value
      ? {
          // A row's cells share its top and bottom; a row without one keeps the row's own.
          cells: rowElements.map((element) => {
            const box = (
              element.querySelector('[role="gridcell"]') ?? element
            ).getBoundingClientRect();
            return { top: box.top, bottom: box.bottom };
          }),
          tapped: rowElements.indexOf(row),
          limits: { top: gridBox.top - rowGap / 2, bottom: gridBox.bottom + below },
        }
      : null;
    return {
      boundary,
      collisionPadding,
      // Past the next row, or on a phone in the gap next to the tapped one.
      sideOffset: (phoneRows ? 0 : rowPitch) + (rowPitch - cellBox.height) / 2,
      rows: phoneRows ? null : { pitch: rowPitch, gap: rowPitch - cellBox.height },
      phoneRows,
      hours: {
        starts: cells.map((element) => element.getBoundingClientRect().left),
        tapped: cells.indexOf(cell),
        lane: { pitch: columnPitch, gap: columnGap },
      },
      columns: null,
      span: null,
    };
  }
  // Beside a day the popover may also take the gap between the month labels and the first row.
  const labelsBottom = grid.previousElementSibling?.getBoundingClientRect().bottom ?? gridBox.top;
  const above = Math.max(0, gridBox.top - labelsBottom);
  return {
    boundary,
    collisionPadding: { ...collisionPadding, top: -above },
    sideOffset: columnPitch + columnGap / 2,
    rows: null,
    phoneRows: null,
    hours: null,
    columns: { pitch: columnPitch, gap: columnGap },
    span: { rows: gridBox.height, outer: above + gridBox.height + below },
  };
}

/**
 * The popover starts in the middle of a gap, so its far edge falls in a gap too when its length
 * (from that start) is within half a gap of a whole number of pitches; otherwise it grows to the
 * middle of the next gap, by less than one pitch.
 */
function snapToLanes(length: number, { pitch, gap }: GridLane): number {
  const rest = length % pitch;
  return rest <= gap / 2 || rest >= pitch - gap / 2 ? length : Math.ceil(length / pitch) * pitch;
}
/**
 * On a phone the tapped cell's outline sits inside the cell: one outside it would be cut by the
 * scroll area's edge in the last column, and a padding to make room would move the resting grid.
 */
const SELECTED_INSET = 'max-sm:-outline-offset-2';

/** Beside a 12-month cell, on the side of the grid's middle; below a Daily rhythm cell. */
function tapSideFor(cell: HTMLElement): TapSide {
  if (!activatable) {
    return 'bottom';
  }
  const grid = cell.closest('[role="grid"]');
  if (!grid) {
    return 'left';
  }
  const cellBox = cell.getBoundingClientRect();
  const gridBox = grid.getBoundingClientRect();
  return cellBox.left + cellBox.width / 2 > gridBox.left + gridBox.width / 2 ? 'left' : 'right';
}

const coarse = useCoarsePointer();
/** The tapped cell whose popover is open, under a coarse pointer, where it replaces the tooltip. */
const selected = shallowRef<{
  index: number;
  element: HTMLElement;
  side: TapSide;
  placement: TouchPlacement | null;
} | null>(null);
const selectedCell = computed(() =>
  selected.value ? shownCells.value[selected.value.index] : undefined,
);

function onClick(event: MouseEvent): void {
  const index = cellOf(event);
  if (!coarse.value) {
    activate(index);
    return;
  }
  const cell = event.target instanceof Element ? event.target.closest('[role="gridcell"]') : null;
  if (index === null || !(cell instanceof HTMLElement)) {
    selected.value = null;
    return;
  }
  const side = tapSideFor(cell);
  selected.value = { index, element: cell, side, placement: touchPlacementFor(cell, side) };
}

const tapPopover = useTemplateRef<HTMLElement>('tapPopover');
/**
 * The snapped size of the open popover: below or above an hour its height in whole rows and its
 * width in whole columns, the tapped one about its middle (`tapAlignOffset` moves its start edge
 * into the gap before the first); beside a day its width grown on the far side (away from the
 * tapped cell, `snapToLanes`), its content filling it, and its height the outer span when it is
 * taller than the rows. On a phone an hour's popover also takes its side and distance from the
 * fit (`tapRowsFit`).
 */
const tapPopoverStyle = shallowRef<Record<string, string> | undefined>(undefined);
const tapAlignOffset = shallowRef<number | null>(null);
const tapRowsFit = shallowRef<{ side: TapSide; sideOffset: number } | null>(null);
watch(
  selected,
  async (tapped) => {
    tapPopoverStyle.value = undefined;
    tapAlignOffset.value = null;
    tapRowsFit.value = null;
    const placement = tapped?.placement;
    if (!placement) {
      return;
    }
    await nextTick();
    const element = tapPopover.value;
    if (!element) {
      return;
    }
    const style: Record<string, string> = {};
    if (placement.rows) {
      style.height = `${snapToLanes(element.offsetHeight, placement.rows)}px`;
    }
    const phoneRows = placement.phoneRows;
    const fit =
      phoneRows &&
      fitAcrossRows(phoneRows.cells, phoneRows.tapped, element.offsetHeight, phoneRows.limits);
    if (fit) {
      style.height = `${fit.height}px`;
      tapRowsFit.value = { side: fit.side, sideOffset: fit.sideOffset };
    }
    const hours = placement.hours;
    const tappedStart = hours?.starts[hours.tapped];
    if (hours && tappedStart !== undefined) {
      const count = Math.min(
        hours.starts.length,
        Math.ceil(element.offsetWidth / hours.lane.pitch),
      );
      const first = Math.min(
        Math.max(0, hours.tapped - Math.floor((count - 1) / 2)),
        hours.starts.length - count,
      );
      style.width = `${count * hours.lane.pitch}px`;
      tapAlignOffset.value =
        (hours.starts[first] ?? tappedStart) - hours.lane.gap / 2 - tappedStart;
    }
    if (placement.columns) {
      // Measured from the tapped cell's edge: the near offset plus the popover's width.
      const length = placement.sideOffset + element.offsetWidth;
      const grow = snapToLanes(length, placement.columns) - length;
      if (grow > 0) {
        style.width = `${element.offsetWidth + grow}px`;
      }
    }
    if (placement.span && element.offsetHeight > placement.span.rows) {
      style.height = `${placement.span.outer}px`;
    }
    tapPopoverStyle.value = style;
  },
  { flush: 'post' },
);

function onSelectedOpen(open: boolean): void {
  if (!open) {
    selected.value = null;
  }
}

function activateSelected(): void {
  const index = selected.value?.index ?? null;
  selected.value = null;
  activate(index);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') {
    moveFocus(event);
    return;
  }
  if (!activatable) {
    return;
  }
  event.preventDefault();
  activate(tabStop.value);
}
</script>

<template>
  <!-- The heading and hint sit on the canvas above the card, as every Dashboard section's; the
       legend follows the cells it keys, one gap under them. -->
  <!-- Only a heatmap with narrow labels or a hint lead is a size container: containment would stop
       the Daily rhythm's section from being the subgrid it is beside the top Tasks. -->
  <section
    class="grid content-start items-start gap-3"
    :class="(narrowColumnLabels || narrowHintLead) && '@container/heatmap'"
    :aria-labelledby="`${id}-heading`"
    :data-testid="id"
  >
    <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div class="grid gap-0.5">
        <h2 :id="`${id}-heading`" class="m-0 text-base font-semibold text-highlighted">
          {{ heading }}
        </h2>
        <!-- A touch hint replaces the hint under a coarse pointer; both render, so server
             rendering never shows the wrong one. -->
        <p
          :id="`${id}-hint`"
          class="m-0 text-sm text-pretty text-muted max-sm:text-balance"
          :data-testid="`${id}-hint`"
        >
          <!-- On a phone the range takes its own line, the instruction under it. -->
          <span
            v-if="narrowHintLead"
            class="hidden after:content-['_·_'] @max-[52rem]/heatmap:inline max-sm:after:content-none max-sm:@max-[52rem]/heatmap:block"
            :data-testid="`${id}-hint-lead`"
          >
            {{ narrowHintLead }}
          </span>
          <span :class="touchHint && 'pointer-coarse:hidden'">{{ hint }}</span>
          <span
            v-if="swipeHint"
            class="me-1 hidden max-sm:pointer-coarse:inline"
            :data-testid="`${id}-swipe-hint`"
          >
            {{ swipeHint }}
          </span>
          <!-- A `\n` opening the touch hint starts it on its own line on a phone, under the swipe
               hint; from `sm` it collapses to a space. -->
          <span
            v-if="touchHint"
            class="hidden pointer-coarse:inline max-sm:whitespace-pre-line"
            :data-testid="`${id}-touch-hint`"
          >
            {{ touchHint }}
          </span>
        </p>
      </div>
    </div>

    <USkeleton v-if="!cells" class="h-44 rounded-xl" aria-hidden="true" />
    <!-- A narrow screen scrolls the columns here, never the page, under fixed row labels. A
         reversed row starts scrolled to its end, already in the server's HTML. -->
    <!-- `min-w-0`: the card, not its scroller, is now the grid item, and must not grow to the cells. -->
    <!-- The card sizes to its grid and legend, also beside a taller neighbour in a shared row
         (subgrid): its top level with the neighbour's, it ends one inset under the legend. -->
    <div v-else class="panel flex min-w-0 flex-col p-4">
      <div
        ref="scroller"
        class="overflow-x-auto pb-1"
        :class="{ 'flex flex-row-reverse': startAtEnd }"
        :data-testid="`${id}-scroll`"
      >
        <div class="grid grow gap-0.75" :style="{ minWidth }">
          <div
            class="grid h-4 gap-0.75 text-xs text-muted"
            :style="columns"
            aria-hidden="true"
            :data-testid="`${id}-columns`"
          >
            <span class="sticky start-0 bg-default" :class="pinnedEdge" />
            <!-- A label's box is its text, so a label is hidden only once its text is cut. On a
                 phone a centred label sits above the pinned column, which it may overhang. -->
            <span
              v-for="(placed, index) in placedLabels"
              :key="placed.gridColumn"
              :ref="(element) => keepLabel(element, index)"
              class="col-(--label-col) whitespace-nowrap"
              :class="[
                placed.alignEnd ? 'justify-self-end' : 'justify-self-start',
                phoneLabelEvery !== undefined &&
                  'max-sm:relative max-sm:col-(--label-phone-col) max-sm:justify-self-center',
                !placed.onPhone && 'max-sm:hidden',
                cutLabels.has(index) && 'invisible',
              ]"
              :style="{ '--label-col': placed.gridColumn, '--label-phone-col': placed.phoneColumn }"
              :data-testid="`${id}-column-label`"
            >
              <template v-if="placed.short">
                <span class="@max-[52rem]/heatmap:hidden" :data-testid="`${id}-column-label-full`">
                  {{ placed.label }}
                </span>
                <span
                  class="hidden @max-[52rem]/heatmap:inline"
                  :data-testid="`${id}-column-label-short`"
                >
                  {{ placed.short }}
                </span>
              </template>
              <template v-else>{{ placed.label }}</template>
            </span>
          </div>
          <!-- Each cell is named by its label and time. The cells hold the roving tab stop, and the
               grid listens for all of them. -->
          <div
            ref="grid"
            role="grid"
            :aria-label="caption"
            :aria-describedby="`${id}-hint`"
            tabindex="-1"
            class="grid gap-0.75 outline-none"
            @keydown="onKeydown"
            @click="onClick"
            @mouseover="onMouseover"
            @focusin="onFocusin"
            @focusout="onFocusout"
          >
            <div
              v-for="row in rows"
              :key="row.label"
              role="row"
              class="grid gap-0.75"
              :style="columns"
            >
              <span
                class="sticky start-0 flex items-center bg-default text-xs leading-none text-muted"
                :class="pinnedEdge"
                aria-hidden="true"
                :data-testid="`${id}-row`"
              >
                {{ row.label }}
              </span>
              <template v-for="(index, column) in row.cells" :key="column">
                <div v-if="index === null" aria-hidden="true" />
                <div
                  v-else
                  :ref="(element) => keepCell(element, index)"
                  role="gridcell"
                  :aria-label="shownCells[index]?.name"
                  :tabindex="index === tabStop ? 0 : -1"
                  class="aspect-square rounded-xs outline-offset-1 focus-visible:outline-2 focus-visible:outline-inverted"
                  :class="[
                    shownCells[index]?.color,
                    {
                      'cursor-pointer': activatable,
                      'outline-2 outline-inverted':
                        index === shownIndex || index === selected?.index,
                      [SELECTED_INSET]: index === selected?.index,
                    },
                  ]"
                  :data-testid="`${id}-cell`"
                />
              </template>
            </div>
          </div>
        </div>
      </div>
      <!-- On a phone the five levels wrap three and two, on three equal columns, the same grid in
           both heatmaps. -->
      <ul
        ref="legendList"
        class="m-0 flex list-none flex-wrap items-center gap-x-2.5 gap-y-1 p-0 pt-3 text-xs text-muted max-sm:grid max-sm:grid-cols-3"
        :aria-label="t('dashboard.heatmap.legend')"
        :data-testid="`${id}-legend`"
      >
        <li
          v-for="(level, index) in legend"
          :key="level"
          class="flex items-center gap-1 whitespace-nowrap"
        >
          <span class="size-3 rounded-xs" :class="LEVEL_COLORS[index]" aria-hidden="true" />
          {{ level }}
        </li>
      </ul>
    </div>
    <UTooltip
      :open="!!shown && !coarse"
      :reference="shownElement"
      :content="{ side: 'top', sideOffset: 0 }"
      :ui="{ content: 'h-auto p-0' }"
    >
      <template #content>
        <!-- Fills the whole tooltip and touches the cell, so the pointer can move onto it. -->
        <p
          v-if="shown"
          ref="tooltip"
          class="m-0 flex justify-between gap-4 px-2.5 py-2"
          :data-testid="`${id}-tooltip`"
        >
          <span>{{ shown.label }}</span>
          <span class="font-medium tabular-nums">{{ shown.time }}</span>
        </p>
      </template>
    </UTooltip>
    <!-- One tap popover shape (`TAP_POPOVER_CONTENT`) for both grids: the label and time on one
         line, the activatable grid's action on its own row under them, across the popover's
         inner width, flush with the label and the time. It opens below a Daily rhythm
         hour (above it on a phone when below would reach the legend) and beside a 12-month day,
         inside the grid (`TouchPlacement`). -->
    <UPopover
      :open="!!selectedCell"
      :reference="selected?.element"
      :content="
        tapPopoverContent(
          selected?.side ?? 'bottom',
          selected?.placement ?? null,
          tapAlignOffset,
          tapRowsFit,
        )
      "
      @update:open="onSelectedOpen"
    >
      <template #content>
        <!-- A snapped height keeps its content centred, with equal room above and below. -->
        <div
          v-if="selectedCell"
          ref="tapPopover"
          class="grid content-center gap-3 p-4"
          :style="tapPopoverStyle"
          :data-testid="`${id}-popover`"
        >
          <p class="m-0 flex justify-between gap-4 text-sm">
            <span class="font-semibold text-highlighted">{{ selectedCell.label }}</span>
            <span class="font-medium tabular-nums">{{ selectedCell.time }}</span>
          </p>
          <div v-if="activatable" class="flex">
            <UButton
              :label="activateLabel"
              :class="[TOUCH_PILL_CLASS, 'w-full justify-center']"
              :data-testid="`${id}-popover-activate`"
              @click="activateSelected"
            />
          </div>
        </div>
      </template>
    </UPopover>
  </section>
</template>
