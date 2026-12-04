<script setup lang="ts">
/**
 * A page's failed load, in place of the content it could not load (never beside an empty state),
 * on the canvas, so with the card corner:
 * the translated reason and one Retry that loads again (`<testid>-retry`). A request the server
 * refused as invalid (a bad period in the URL) is not `retryable`: the same request fails again.
 */
const {
  message,
  testid,
  retrying = false,
  retryable = true,
} = defineProps<{
  message: string;
  testid: string;
  retrying?: boolean;
  retryable?: boolean;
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
    class="rounded-xl"
    :title="message"
    :data-testid="testid"
  >
    <template v-if="retryable" #actions>
      <UButton
        color="neutral"
        variant="outline"
        icon="i-lucide-refresh-cw"
        :label="t('common.retryLoading')"
        :loading="retrying"
        :class="TOUCH_PILL_CLASS"
        :data-testid="`${testid}-retry`"
        @click="emit('retry')"
      />
    </template>
  </UAlert>
</template>
