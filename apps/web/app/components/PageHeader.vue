<script setup lang="ts">
/**
 * The heading row every page opens with: the page's `h1` on the left, an optional muted line under
 * it (`#subtitle`), the page's actions on the right. Pages put it first in a `space-y-6` column, so
 * the header-to-content gap is 24px everywhere, 32px under a header with a subtitle (its own 8px
 * below it), so the two-line header does not crowd the first section. Under a coarse pointer the
 * title's line is as tall as the 44px controls beside it, so they share a centre line.
 */
const { headingTestid = undefined, spread = false } = defineProps<{
  title: string;
  headingTestid?: string;
  /**
   * On a phone the controls take their own line under the title, the first on its left edge and
   * the last on its right (Remote Sync's day stepper and Export).
   */
  spread?: boolean;
}>();
</script>

<template>
  <header
    class="flex min-h-9 flex-wrap items-start justify-between gap-x-6 gap-y-3"
    :class="$slots.subtitle && 'pb-2'"
  >
    <div class="grid min-w-0 gap-0.5">
      <h1
        class="m-0 min-w-0 truncate text-title/8 font-semibold tracking-tight text-highlighted pointer-coarse:leading-11"
        :data-testid="headingTestid"
      >
        {{ title }}
      </h1>
      <slot name="subtitle" />
    </div>
    <!-- Under a coarse pointer neighbouring controls stand 12px apart, a step above the 8px
         between targets inside one control. -->
    <div
      v-if="$slots.default"
      class="flex max-w-full shrink-0 flex-wrap items-center gap-2 pointer-coarse:gap-3"
      :class="spread && 'max-sm:w-full max-sm:justify-between'"
    >
      <slot />
    </div>
  </header>
</template>
