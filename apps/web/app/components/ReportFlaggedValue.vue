<script setup lang="ts">
import { endOnColumnEdge, endOnRowDivider } from '~/utils/tap-popover-fit';

/**
 * A Monthly timesheet value that explains itself, underlined in its flag's look: a table value, or
 * a legend sample that explains like the values it stands for. A fine pointer reads the reason in
 * a tooltip on hover or keyboard focus; under a coarse pointer a tap opens a tap popover under the
 * value, a table value's starting 12px before it (so it runs into the tracker columns and leaves the Date column's labels readable), titled with its flag and the reason under the title, closed by a tap outside, and the open
 * value sits on the touch pressed fill with the field corner. On a phone the popover runs the page
 * gutter. Over the table its far edge ends on a row divider (`fitPopover`).
 */
const {
  text,
  title,
  reason,
  lookClass,
  testid,
  fillCell = true,
} = defineProps<{
  text: string;
  /** The flag's name, the tap popover's title ("Direct"); the tooltip shows only the reason. */
  title: string;
  reason: string;
  /** The underline look (the amber or the neutral flag), its size and offset. */
  lookClass: string;
  testid: string;
  /**
   * The tap target fills the value's cell (the host `td` is positioned); otherwise it is the
   * value's own 44px target.
   */
  fillCell?: boolean;
}>();

const coarse = useCoarsePointer();
const open = ref(false);

/**
 * The tapped value while its popover is open: the touch pressed fill 6px past its text, drawn as a
 * spread shadow so nothing around it moves, its 6px corner plus the spread making the field's 12px
 * one.
 */
const OPEN_CLASS =
  'pointer-coarse:aria-expanded:rounded-md pointer-coarse:aria-expanded:bg-touch-pressed pointer-coarse:aria-expanded:shadow-[0_0_0_0.375rem_var(--app-touch-pressed)]';
/** How far that fill reaches past the value, so the popover keeps its 8px from the fill. */
const OPEN_FILL_SPREAD_PX = 6;
/**
 * How far the popover starts before the value: its 12px corner radius, so a rounded corner never
 * lies over a value in a column its edge runs along.
 */
const START_INSET_PX = 12;
const phone = useMediaQuery(PHONE_MEDIA_QUERY);
const popoverContent = computed(() => ({
  side: 'bottom' as const,
  align: 'start' as const,
  ...(fillCell && { alignOffset: -START_INSET_PX }),
  ...TAP_POPOVER_CONTENT,
  sideOffset: TAP_POPOVER_CONTENT.sideOffset + OPEN_FILL_SPREAD_PX,
  ...(phone.value && { collisionPadding: TAP_POPOVER_PHONE_COLLISION_PADDING }),
}));

/** The open popover's height and width once fitted over the table (`fitPopover`). */
/** The size a fitted popover's box grows to. */
type BoxStyle = { minHeight?: string; minWidth?: string };
const boxStyle = shallowRef<BoxStyle>({});
const valueEl = useTemplateRef<HTMLElement>('value');
const box = useTemplateRef<HTMLElement>('box');

watch(open, (isOpen) => {
  boxStyle.value = {};
  if (isOpen) {
    void fitPopover();
  }
});

/**
 * Fits the open popover over the table once it is placed: its natural size, its far edge moved on
 * to the divider that closes the body row it would cut (`endOnRowDivider`) and its right edge on to
 * the edge of the cell it would cut in the rows it covers (`endOnColumnEdge`), its content centred
 * in the grown box. A legend sample's popover keeps its own size.
 */
async function fitPopover() {
  const body = valueEl.value?.closest('td')?.closest('tbody');
  if (!body) {
    return;
  }
  // The content mounts on the next tick and is placed in the frame after.
  await nextTick();
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  const content = box.value?.closest('[data-side]');
  const wrapper = content?.closest('[data-reka-popper-content-wrapper]');
  const side = content?.getAttribute('data-side');
  if (!box.value || !wrapper || (side !== 'bottom' && side !== 'top')) {
    return;
  }
  // The wrapper, not the content: the content may still be scaling in.
  const placed = wrapper.getBoundingClientRect();
  const rows = Array.from(body.rows, (row) => row.getBoundingClientRect());
  const fitted = endOnRowDivider(placed, side, rows);
  const style: BoxStyle = {};
  const growth = fitted.bottom - fitted.top - placed.height;
  if (growth > 0) {
    style.minHeight = `${Math.ceil(box.value.offsetHeight + growth)}px`;
  }
  // The right edge the same way, over the cells of the rows the fitted box covers, inside the
  // table's frame and the page gutter.
  const cells = Array.from(body.rows)
    .filter((row) => {
      const r = row.getBoundingClientRect();
      return r.bottom > fitted.top && r.top < fitted.bottom;
    })
    .flatMap((row) => Array.from(row.cells, (cell) => cell.getBoundingClientRect()));
  const frame = body.closest('table')?.parentElement?.getBoundingClientRect();
  const limit = Math.min(
    frame?.right ?? Infinity,
    window.innerWidth - TAP_POPOVER_PHONE_COLLISION_PADDING.right,
  );
  const right = endOnColumnEdge(placed.right, cells, limit);
  if (right > placed.right) {
    style.minWidth = `${Math.ceil(box.value.offsetWidth + right - placed.right)}px`;
  }
  boxStyle.value = style;
}

const valueClass = computed(() => [
  'rounded-sm focus-visible:outline-2 focus-visible:outline-primary',
  OPEN_CLASS,
  fillCell ? 'pointer-coarse:after:absolute pointer-coarse:after:inset-0' : 'touch-target',
  lookClass,
]);
</script>

<template>
  <UPopover v-if="coarse" v-model:open="open" :content="popoverContent">
    <span
      ref="value"
      tabindex="0"
      :class="valueClass"
      :data-testid="testid"
      :aria-label="`${text}. ${reason}`"
    >
      {{ text }}
    </span>
    <template #content>
      <div
        ref="box"
        class="grid max-w-80 content-center gap-1 p-4 text-sm"
        :class="TAP_POPOVER_PHONE_CLASS"
        :style="boxStyle"
      >
        <p class="m-0 font-semibold text-highlighted" :data-testid="`${testid}-title`">
          {{ title }}
        </p>
        <p class="m-0 text-balance text-muted" :data-testid="`${testid}-reason`">{{ reason }}</p>
      </div>
    </template>
  </UPopover>
  <UTooltip v-else :text="reason" :content="{ side: 'bottom' }">
    <span tabindex="0" :class="valueClass" :data-testid="testid" :aria-label="`${text}. ${reason}`">
      {{ text }}
    </span>
  </UTooltip>
</template>
