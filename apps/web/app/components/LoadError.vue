<script setup lang="ts">
/**
 * A page's failed load, in place of the content it could not load (never beside an empty state):
 * the translated reason and one Retry that loads again. `<testid>-retry` names the button.
 */
const {
  message,
  testid,
  retrying = false,
} = defineProps<{
  message: string;
  testid: string;
  retrying?: boolean;
}>();

const emit = defineEmits<{ retry: [] }>();

const { t } = useI18n();
</script>

<template>
  <UAlert
    color="warning"
    variant="subtle"
    icon="i-lucide-circle-alert"
    orientation="horizontal"
    role="alert"
    :title="message"
    :data-testid="testid"
  >
    <template #actions>
      <UButton
        color="neutral"
        variant="outline"
        icon="i-lucide-refresh-cw"
        :label="t('common.retryLoading')"
        :loading="retrying"
        :data-testid="`${testid}-retry`"
        @click="emit('retry')"
      />
    </template>
  </UAlert>
</template>
