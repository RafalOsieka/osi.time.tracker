<script setup lang="ts">
import UIcon from '@nuxt/ui/components/Icon.vue';

/**
 * The time tracker app's globe before its address, in the same stone tile as `TrackerTypeMark`'s
 * "OP" / "RM" (as wide and tall, the same fill and muted glyph), so every address in a list starts
 * on one edge. A passive mark: decorative, the address beside it names it.
 */
</script>

<template>
  <span
    class="inline-flex h-5 w-7 shrink-0 items-center justify-center rounded-sm bg-elevated text-muted dark:bg-accented/60"
    aria-hidden="true"
  >
    <UIcon name="i-lucide-globe" class="size-3.5" />
  </span>
</template>
