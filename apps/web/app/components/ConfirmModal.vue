<script setup lang="ts">
/**
 * The dialog behind `useAppConfirm()`, in the compact confirmation shell (`CONFIRM_DIALOG_UI`):
 * the title, the description under it, then Cancel and the confirm, the only control in colour.
 */
const {
  title,
  description = undefined,
  confirmLabel = undefined,
  cancelLabel = undefined,
  confirmColor = 'error',
  emphasis = undefined,
  onConfirm = undefined,
} = defineProps<{
  title: string;
  description?: string;
  /** Text inside the description shown in medium weight, e.g. the name of what is deleted. */
  emphasis?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmColor?: 'error' | 'primary' | 'neutral';
  onConfirm?: () => Promise<void> | void;
}>();

const emit = defineEmits<{
  close: [value: boolean];
}>();

const pending = shallowRef(false);

/** The description split around its first `emphasis` occurrence (whole text when absent). */
const descriptionParts = computed(() => {
  const text = description ?? '';
  const at = emphasis ? text.indexOf(emphasis) : -1;
  if (!emphasis || at < 0) return { before: text, strong: '', after: '' };
  return {
    before: text.slice(0, at),
    strong: emphasis,
    after: text.slice(at + emphasis.length),
  };
});

async function accept() {
  if (pending.value) return;
  pending.value = true;
  try {
    await onConfirm?.();
    emit('close', true);
  } catch {
    pending.value = false;
  }
}

function reject() {
  if (pending.value) return;
  emit('close', false);
}
</script>

<template>
  <UModal :title="title" :dismissible="!pending" :close="false" :ui="CONFIRM_DIALOG_UI">
    <template v-if="description" #description>
      <span class="whitespace-pre-line" data-testid="confirm-description">
        <!-- Each part in its own element, so line breaks in the template add no spaces. -->
        <span v-text="descriptionParts.before" />
        <strong
          v-if="descriptionParts.strong"
          class="font-medium text-highlighted"
          v-text="descriptionParts.strong"
        />
        <span v-text="descriptionParts.after" />
      </span>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2" data-testid="confirm-modal">
        <UButton
          color="neutral"
          variant="outline"
          :class="DIALOG_ACTION_CLASS"
          data-testid="confirm-reject"
          :disabled="pending"
          :label="cancelLabel"
          @click="reject"
        />
        <UButton
          :color="confirmColor"
          :class="DIALOG_PRIMARY_ACTION_CLASS"
          data-testid="confirm-accept"
          :loading="pending"
          :label="confirmLabel"
          @click="accept"
        />
      </div>
    </template>
  </UModal>
</template>
