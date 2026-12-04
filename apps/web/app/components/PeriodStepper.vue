<script setup lang="ts">
/**
 * One pill for stepping through days, months or other periods: previous, the current period (the
 * default slot, a plain label or a ghost button that opens a calendar) and next, as ghost buttons
 * inside one hairline outline with no dividers between them. Under a coarse pointer the pill is
 * 44px tall and each arrow a 44px square, a target of its own beside the label.
 */
const { disabled = false, nextDisabled = false } = defineProps<{
  prevLabel: string;
  nextLabel: string;
  prevTestid: string;
  nextTestid: string;
  disabled?: boolean;
  /** Only the next step is unavailable. */
  nextDisabled?: boolean;
}>();

const emit = defineEmits<{ prev: []; next: [] }>();
</script>

<template>
  <div
    class="inline-flex h-8 items-center pointer-coarse:h-11 rounded-full bg-default ring ring-default ring-inset"
  >
    <UTooltip :text="prevLabel" :content="{ side: 'top' }">
      <UButton
        icon="i-lucide-chevron-left"
        color="neutral"
        variant="ghost"
        square
        class="size-8 justify-center text-muted hover:text-highlighted pointer-coarse:size-11"
        :disabled="disabled"
        :aria-label="prevLabel"
        :data-testid="prevTestid"
        @click="emit('prev')"
      />
    </UTooltip>
    <slot />
    <UTooltip :text="nextLabel" :content="{ side: 'top' }">
      <UButton
        icon="i-lucide-chevron-right"
        color="neutral"
        variant="ghost"
        square
        class="size-8 justify-center text-muted hover:text-highlighted pointer-coarse:size-11"
        :disabled="disabled || nextDisabled"
        :aria-label="nextLabel"
        :data-testid="nextTestid"
        @click="emit('next')"
      />
    </UTooltip>
  </div>
</template>
