<script setup lang="ts">
import UIcon from '@nuxt/ui/components/Icon.vue';
import { useExtensionI18n } from '../composables/use-extension-i18n.js';
import { ROW_ICON_BOX_CLASS } from './recipes.js';

/**
 * A row's "No access" state line: muted and passive, the page's alert being the one amber surface.
 * Its shield sits in the same icon box as the activity line's mark, so both texts share one edge.
 */
const { t } = useExtensionI18n();
</script>

<template>
  <span class="flex items-start gap-1.5 text-caption font-medium text-muted">
    <span :class="ROW_ICON_BOX_CLASS" aria-hidden="true">
      <UIcon name="i-lucide-shield-alert" class="size-3.5" />
    </span>
    {{ t('approvals.noAccess') }}
  </span>
</template>
