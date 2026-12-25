<script setup lang="ts" generic="Value extends string">
/**
 * A choice between a few options in a page or section header (the Dashboard's period kind and
 * grouping) or a popover (the issue picker's search mode): a soft pill track with the selected
 * option raised as a white pill (warm grey in dark mode). Each option is a toggle button exposing
 * `aria-pressed`, inside a named group. Under a coarse pointer the track is 44px tall and each
 * option at least 64px wide.
 */
const {
  options,
  selected = undefined,
  label,
  floating = false,
} = defineProps<{
  options: ReadonlyArray<{ value: Value; label: string; testid: string }>;
  /** None is pressed while no option applies (an invalid period in the URL). */
  selected?: Value;
  /** The group's accessible name. */
  label: string;
  /**
   * On a floating surface (a popover, a dialog): in dark mode the track sinks a step below the
   * elevated surface, which is the page track's own fill, so the thumb still rises above it.
   */
  floating?: boolean;
}>();

const emit = defineEmits<{ select: [value: Value] }>();
</script>

<template>
  <div
    role="group"
    :aria-label="label"
    class="inline-flex h-8 items-center gap-0.5 rounded-full pointer-coarse:h-11 bg-accented/70 p-0.5"
    :class="floating ? 'dark:bg-default' : 'dark:bg-elevated'"
  >
    <UButton
      v-for="option in options"
      :key="option.value"
      :label="option.label"
      color="neutral"
      variant="ghost"
      class="h-7 justify-center px-3 py-0 pointer-coarse:h-10 pointer-coarse:min-w-16"
      :class="
        option.value === selected
          ? 'bg-default font-semibold text-highlighted shadow-xs hover:bg-default dark:bg-accented dark:hover:bg-accented'
          : 'font-medium text-muted hover:bg-transparent hover:text-highlighted dark:hover:bg-transparent'
      "
      :aria-pressed="option.value === selected"
      :data-testid="option.testid"
      @click="emit('select', option.value)"
    />
  </div>
</template>
