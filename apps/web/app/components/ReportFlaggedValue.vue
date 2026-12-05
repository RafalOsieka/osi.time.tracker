<script setup lang="ts">
/**
 * A Monthly timesheet value that explains itself, underlined in its flag's look: a table value, or
 * a legend sample that explains like the values it stands for. A fine pointer reads the reason in
 * a tooltip on hover or keyboard focus; under a coarse pointer a tap opens a tap popover under the
 * value, start-aligned with it (so it runs into the tracker columns and leaves the Date column's labels readable), titled with its flag and the reason under the title, closed by a tap outside, and the open
 * value sits on the touch pressed fill with the field corner. On a phone the popover runs the page
 * gutter.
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

const valueClass = computed(() => [
  'rounded-sm focus-visible:outline-2 focus-visible:outline-primary',
  OPEN_CLASS,
  fillCell ? 'pointer-coarse:after:absolute pointer-coarse:after:inset-0' : 'touch-target',
  lookClass,
]);
</script>

<template>
  <UPopover v-if="coarse" v-model:open="open" :content="popoverContent">
    <span tabindex="0" :class="valueClass" :data-testid="testid" :aria-label="`${text}. ${reason}`">
      {{ text }}
    </span>
    <template #content>
      <div class="grid max-w-80 gap-1 p-4 text-sm" :class="TAP_POPOVER_PHONE_CLASS">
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
