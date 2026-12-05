<script setup lang="ts">
import UButton from '@nuxt/ui/components/Button.vue';
import UTooltip from '@nuxt/ui/components/Tooltip.vue';

/**
 * A row's remove action, as the web app's `RowActions` delete (`apps/web/app/components/
 * RowActions.vue`): a quiet 32 px round icon, neutral ghost at rest, turning red only on hover
 * and focus, named by its tooltip. `pressed` while its confirmation is open: a neutral fill.
 * Other attributes (`aria-label`, `disabled`, `data-testid`, `onClick`) go to the button itself.
 */
defineOptions({ inheritAttrs: false });

const { tooltip, pressed = false } = defineProps<{
  tooltip: string;
  pressed?: boolean;
}>();

const ICON_UI = {
  base: 'size-8 pointer-coarse:size-11 justify-center text-muted',
  leadingIcon: 'size-4',
};
const DELETE_CLASS = 'hover:bg-error/10 hover:text-error focus-visible:text-error';
const PRESSED_CLASS = 'bg-elevated text-highlighted hover:text-highlighted';
</script>

<template>
  <UTooltip :text="tooltip" :content="{ side: 'top' }">
    <UButton
      icon="i-lucide-trash-2"
      color="neutral"
      variant="ghost"
      square
      :ui="ICON_UI"
      :class="pressed ? PRESSED_CLASS : DELETE_CLASS"
      v-bind="$attrs"
    />
  </UTooltip>
</template>
