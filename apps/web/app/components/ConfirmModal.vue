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

const OPENING_QUOTES = new Set(['“', '„', '"']);
const CLOSING_QUOTES = new Set(['”', '"']);

/**
 * The description split around its first `emphasis` occurrence (whole text when absent). The
 * quotes around the emphasis go with it (`open`, `close`), so a quoted name wraps as one unit.
 */
const descriptionParts = computed(() => {
  const text = description ?? '';
  const at = emphasis ? text.indexOf(emphasis) : -1;
  if (!emphasis || at < 0) {
    return { before: text, open: '', strong: '', close: '', after: '' };
  }
  const end = at + emphasis.length;
  const open = OPENING_QUOTES.has(text.charAt(at - 1)) ? text.charAt(at - 1) : '';
  const close = CLOSING_QUOTES.has(text.charAt(end)) ? text.charAt(end) : '';
  return {
    before: text.slice(0, at - open.length),
    open,
    strong: emphasis,
    close,
    after: text.slice(end + close.length),
  };
});

async function accept() {
  if (pending.value) {
    return;
  }
  pending.value = true;
  try {
    await onConfirm?.();
    emit('close', true);
  } catch {
    pending.value = false;
  }
}

function reject() {
  if (pending.value) {
    return;
  }
  emit('close', false);
}
</script>

<template>
  <UModal :title="title" :dismissible="!pending" :close="false" :ui="CONFIRM_DIALOG_UI">
    <template v-if="description" #description>
      <span class="whitespace-pre-line" data-testid="confirm-description">
        <!-- Each part in its own element, so line breaks in the template add no spaces. The quoted
             name is one inline block: it moves to the next line whole and wraps inside only when
             it is longer than a line. -->
        <span v-text="descriptionParts.before" />
        <span
          v-if="descriptionParts.strong"
          class="inline-block max-w-full"
          data-testid="confirm-emphasis"
        >
          <span v-text="descriptionParts.open" />
          <strong class="font-medium text-highlighted" v-text="descriptionParts.strong" />
          <span v-text="descriptionParts.close" />
        </span>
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
