<script setup lang="ts">
import { growTapPopover, type Rect } from '~/utils/tap-popover-fit';

/**
 * A Monthly timesheet value that explains itself, underlined in its flag's look: a table value, or
 * a legend sample that explains like the values it stands for. A fine pointer reads the reason in
 * a tooltip on hover or keyboard focus; under a coarse pointer a tap opens a tap popover under the
 * value, start-aligned with it (so it runs into the tracker columns and leaves the Date column's labels readable), titled with its flag and the reason under the title, closed by a tap outside, and the open
 * value sits on the touch pressed fill with the field corner. On a phone the popover runs the page
 * gutter. Over the table it never cuts another row's value (`fitPopover`).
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
const phone = useMediaQuery(PHONE_MEDIA_QUERY);
const popoverContent = computed(() => ({
  side: 'bottom' as const,
  align: 'start' as const,
  ...TAP_POPOVER_CONTENT,
  sideOffset: TAP_POPOVER_CONTENT.sideOffset + OPEN_FILL_SPREAD_PX,
  ...(phone.value && { collisionPadding: TAP_POPOVER_PHONE_COLLISION_PADDING }),
}));

/** The open popover's size once fitted over the table (`fitPopover`). */
const boxStyle = shallowRef<{ minWidth?: string; minHeight?: string }>({});
const valueEl = useTemplateRef<HTMLElement>('value');
const box = useTemplateRef<HTMLElement>('box');

watch(open, (isOpen) => {
  boxStyle.value = {};
  if (isOpen) void fitPopover();
});

/**
 * Where a cell's visible text sits on screen, screen-reader text left out; a flagged value reaches
 * down to its dotted underline (its offset and thickness past the text, a little more than it
 * draws). Null for an empty cell.
 */
function valueRect(cell: HTMLElement): Rect | null {
  const range = document.createRange();
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  const rects: Rect[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!node.textContent?.trim() || !parent || parent.closest('.sr-only')) continue;
    range.selectNodeContents(node);
    const style = getComputedStyle(parent);
    const underline = style.textDecorationLine.includes('underline')
      ? parseFloat(style.textUnderlineOffset) + parseFloat(style.textDecorationThickness) || 0
      : 0;
    for (const rect of range.getClientRects()) {
      rects.push({
        top: rect.top,
        bottom: rect.bottom + underline,
        left: rect.left,
        right: rect.right,
      });
    }
  }
  if (rects.length === 0) return null;
  return {
    top: Math.min(...rects.map((rect) => rect.top)),
    bottom: Math.max(...rects.map((rect) => rect.bottom)),
    left: Math.min(...rects.map((rect) => rect.left)),
    right: Math.max(...rects.map((rect) => rect.right)),
  };
}

/**
 * Fits the open popover over the table once it is placed below the value: an edge never cuts a
 * value of another row, so the popover ends 8px above a row's values or grows down and across to
 * cover them whole, its rounded corners included, its content centred in the grown box
 * (`growTapPopover`). The values count as
 * far as the table's scrolling frame shows them. A legend sample's popover, or one opened above
 * for lack of room, keeps its own size.
 */
async function fitPopover() {
  const cell = valueEl.value?.closest('td');
  const tapped = cell?.closest('tr');
  const table = cell?.closest('table');
  const frame = table?.parentElement;
  if (!tapped || !table || !frame) return;
  // The content mounts on the next tick and is placed in the frame after.
  await nextTick();
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  const content = box.value?.closest('[data-side]');
  const wrapper = content?.closest('[data-reka-popper-content-wrapper]');
  if (!wrapper || content?.getAttribute('data-side') !== 'bottom') return;
  const view = frame.getBoundingClientRect();
  const values = Array.from(table.querySelectorAll('td'))
    .filter((other) => other.closest('tr') !== tapped)
    .flatMap((other) => {
      const rect = valueRect(other);
      if (!rect) return [];
      const shown = {
        top: Math.max(rect.top, view.top),
        bottom: Math.min(rect.bottom, view.bottom),
        left: Math.max(rect.left, view.left),
        right: Math.min(rect.right, view.right),
      };
      return shown.right > shown.left && shown.bottom > shown.top ? [shown] : [];
    });
  const placed = wrapper.getBoundingClientRect();
  const radius = Number.parseFloat(getComputedStyle(content).borderBottomRightRadius) || 0;
  const { width, height } = growTapPopover(placed, values, radius);
  boxStyle.value = {
    ...(width > placed.width && { minWidth: `${Math.ceil(width)}px` }),
    ...(height > placed.height && { minHeight: `${Math.ceil(height)}px` }),
  };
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
