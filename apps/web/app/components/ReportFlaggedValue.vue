<script setup lang="ts">
/**
 * A Monthly timesheet value that explains itself, underlined in its flag's look. A fine pointer
 * reads the reason in a tooltip on hover or keyboard focus; under a coarse pointer a tap anywhere
 * in the value's cell (the host `td` is positioned) opens it in a small popover anchored to the
 * value, closed by a tap outside.
 */
const { text, reason, lookClass, testid } = defineProps<{
  text: string;
  reason: string;
  /** The underline look: the amber or the neutral flag. */
  lookClass: string;
  testid: string;
}>();

const coarse = useCoarsePointer();
const open = ref(false);

/** Under a coarse pointer the value's hit area covers its whole cell. */
const valueClass = computed(
  () =>
    `rounded-sm underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary pointer-coarse:after:absolute pointer-coarse:after:inset-0 ${lookClass}`,
);
</script>

<template>
  <UPopover v-if="coarse" v-model:open="open" :content="{ side: 'bottom' }">
    <span tabindex="0" :class="valueClass" :data-testid="testid" :aria-label="`${text}. ${reason}`">
      {{ text }}
    </span>
    <template #content>
      <p class="m-0 max-w-64 px-3 py-2 text-sm text-default" :data-testid="`${testid}-reason`">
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
