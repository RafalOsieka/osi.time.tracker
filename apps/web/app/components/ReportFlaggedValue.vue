<script setup lang="ts">
/**
 * A Monthly timesheet value that explains itself, underlined in its flag's look: a table value, or
 * a legend sample that explains like the values it stands for. A fine pointer reads the reason in
 * a tooltip on hover or keyboard focus; under a coarse pointer a tap opens it in a tap popover
 * (`TAP_POPOVER_CONTENT`) under the value, closed by a tap outside, and the open value sits on a
 * quiet wash with the field corner.
 */
const {
  text,
  reason,
  lookClass,
  testid,
  fillCell = true,
} = defineProps<{
  text: string;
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
 * The tapped value while its popover is open: a quiet wash 6px past its text, drawn as a spread
 * shadow so nothing around it moves, its 6px corner plus the spread making the field's 12px one.
 */
const OPEN_CLASS =
  'pointer-coarse:aria-expanded:rounded-md pointer-coarse:aria-expanded:bg-elevated pointer-coarse:aria-expanded:shadow-[0_0_0_0.375rem_var(--ui-bg-elevated)]';

const valueClass = computed(() => [
  'rounded-sm focus-visible:outline-2 focus-visible:outline-primary',
  OPEN_CLASS,
  fillCell ? 'pointer-coarse:after:absolute pointer-coarse:after:inset-0' : 'touch-target',
  lookClass,
]);
</script>

<template>
  <UPopover v-if="coarse" v-model:open="open" :content="{ side: 'bottom', ...TAP_POPOVER_CONTENT }">
    <span tabindex="0" :class="valueClass" :data-testid="testid" :aria-label="`${text}. ${reason}`">
      {{ text }}
    </span>
    <template #content>
      <p class="m-0 max-w-80 p-4 text-sm text-default" :data-testid="`${testid}-reason`">
        {{ reason }}
      </p>
    </template>
  </UPopover>
  <UTooltip v-else :text="reason" :content="{ side: 'bottom' }">
    <span tabindex="0" :class="valueClass" :data-testid="testid" :aria-label="`${text}. ${reason}`">
      {{ text }}
    </span>
  </UTooltip>
</template>
