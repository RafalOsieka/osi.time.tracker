<script setup lang="ts">
/**
 * The title input's Project chip: the Project's name with a keyboard-operable remove control that
 * appears on hover or focus, and stays shown on a touch screen, which cannot hover. A small primary
 * pill before the text, or `plain` after it in the top-bar timer: muted text after a " · ", its
 * remove control a 44px target 8px clear of the name under a coarse pointer.
 */
const {
  name,
  testid,
  plain = false,
  ownLine = false,
} = defineProps<{
  name: string;
  /** Prefix for the test ids: `${testid}-chip` and `${testid}-chip-remove`. */
  testid: string;
  plain?: boolean;
  /**
   * A `plain` chip on a line of its own below `sm` (the phone's two-line timer): no " · " before
   * it, the name as wide as the line allows, and the name and remove glyph high in the line's 44px
   * band, so they sit close under the line above.
   */
  ownLine?: boolean;
}>();

const emit = defineEmits<{ remove: [] }>();

const { t } = useI18n();
</script>

<template>
  <span
    v-if="plain"
    class="group/chip flex min-w-0 items-center text-sm text-muted before:me-1.5 before:content-['·'_/_'']"
    :class="ownLine && 'max-sm:items-start max-sm:before:hidden'"
    :data-testid="`${testid}-chip`"
  >
    <span class="max-w-48 min-w-0 truncate" :class="ownLine && 'max-sm:max-w-none max-sm:pt-0.5'">
      {{ name }}
    </span>
    <UButton
      square
      color="neutral"
      variant="link"
      size="xs"
      icon="i-lucide-x"
      class="ms-0 w-0 shrink-0 overflow-hidden p-0 text-muted opacity-0 group-hover/chip:ms-1 group-hover/chip:w-3.5 group-hover/chip:opacity-100 hover:text-highlighted focus-visible:ms-1 focus-visible:w-3.5 focus-visible:opacity-100 pointer-coarse:ms-2 pointer-coarse:size-11 pointer-coarse:justify-center pointer-coarse:overflow-visible pointer-coarse:opacity-100"
      :class="
        ownLine &&
        'max-sm:pointer-coarse:ms-0 max-sm:pointer-coarse:items-start max-sm:pointer-coarse:pt-1'
      "
      :aria-label="t('timer.mention.removeProject', { project: name })"
      :data-testid="`${testid}-chip-remove`"
      @click="emit('remove')"
    />
  </span>
  <span v-else class="flex shrink-0 items-center" :data-testid="`${testid}-chip`">
    <UBadge
      color="primary"
      variant="soft"
      size="md"
      class="group/chip max-w-48 gap-0 rounded-full px-2.5 py-0.5 font-medium"
    >
      <span class="truncate">{{ name }}</span>
      <UButton
        square
        color="primary"
        variant="link"
        size="xs"
        icon="i-lucide-x"
        class="ms-0 w-0 overflow-hidden p-0 text-primary/70 opacity-0 group-hover/chip:ms-1 group-hover/chip:w-3.5 group-hover/chip:opacity-100 hover:text-primary focus-visible:ms-1 focus-visible:w-3.5 focus-visible:opacity-100 pointer-coarse:ms-1 pointer-coarse:w-3.5 pointer-coarse:opacity-100"
        :aria-label="t('timer.mention.removeProject', { project: name })"
        :data-testid="`${testid}-chip-remove`"
        @click="emit('remove')"
      />
    </UBadge>
  </span>
</template>
