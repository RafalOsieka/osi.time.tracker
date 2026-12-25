<script setup lang="ts">
/**
 * Click-to-edit text: a read-only `UInput` until focused, then an editable one.
 * Parent owns the value and when editing is active. Unframed (the Timer's titles) it shows no
 * chrome at rest; `framed` (Remote sync's Export comment) makes it a quiet row field (`row-field`)
 * filling its column in both states, ringed in primary while editing, so the value never jumps.
 */
const {
  modelValue,
  editing,
  fieldLabel,
  displayTestid,
  inputTestid,
  placeholder = '',
  displayClass = '',
  displayValue = undefined,
  disabled = false,
  framed = false,
  wrap = false,
} = defineProps<{
  modelValue: string;
  editing: boolean;
  fieldLabel: string;
  displayTestid: string;
  inputTestid: string;
  placeholder?: string;
  displayClass?: string;
  displayValue?: string;
  disabled?: boolean;
  framed?: boolean;
  /**
   * In a `ColumnList`'s narrow layout the resting text wraps to two lines before it truncates (the
   * Timer's Task names on a phone): a copy of the text shows it, and the input, its text
   * transparent, covers the copy so a tap still starts the edit.
   */
  wrap?: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
  edit: [];
  commit: [];
  cancel: [];
}>();

const rootClass = '-ms-2 min-w-0 w-[calc(100%+0.5rem)] max-w-[calc(100%+0.5rem)]';
const slotInputUi = { root: 'min-w-0 w-full max-w-full', base: 'min-w-0 truncate md:text-sm/4' };
/** As wide as its column, so a column of them reads as aligned fields, not ragged chips. */
const FRAME = 'row-field w-full py-2';
const editUi = computed(() =>
  framed ? { ...slotInputUi, base: `${slotInputUi.base} ${FRAME}` } : slotInputUi,
);
// `displayClass` goes on the input itself: UInput sets its own text color there.
/**
 * The wrapping copy's text: the input's size, a line of 20px, inset like the input's text. Under a
 * coarse pointer its lane is 44px with the text at its bottom, so a one-line name sits right above
 * the row's second line, and a second line grows the lane, the air above the first kept.
 */
const WRAP_COPY =
  'pointer-events-none hidden min-h-6 items-end px-2 py-0.5 text-sm/5 pointer-coarse:min-h-11 pointer-coarse:pt-5.5 @max-[40rem]/list:flex';
const WRAP_INPUT = '@max-[40rem]/list:absolute @max-[40rem]/list:inset-0';
const displayUi = computed(() => ({
  ...slotInputUi,
  base: [
    slotInputUi.base,
    framed && FRAME,
    displayClass,
    wrap && '@max-[40rem]/list:h-full @max-[40rem]/list:text-transparent',
  ]
    .filter(Boolean)
    .join(' '),
}));
const shownValue = computed(() => displayValue ?? modelValue);

function onInput(value: string | undefined) {
  emit('update:modelValue', value ?? '');
}

function onEdit() {
  if (disabled) {
    return;
  }
  emit('edit');
}
</script>

<template>
  <div :class="[rootClass, wrap && '@max-[40rem]/list:relative']">
    <UInput
      v-if="editing"
      :model-value="modelValue"
      :variant="framed ? 'none' : 'ghost'"
      size="xs"
      class="w-full min-w-0 max-w-full"
      :ui="editUi"
      :placeholder="placeholder"
      :aria-label="fieldLabel"
      :data-testid="inputTestid"
      @update:model-value="onInput"
      @blur="emit('commit')"
      @keydown.enter="emit('commit')"
      @keydown.esc.prevent="emit('cancel')"
    />
    <OverflowTooltip v-else :text="shownValue">
      <UInput
        :model-value="shownValue"
        variant="none"
        readonly
        size="xs"
        class="w-full min-w-0 max-w-full"
        :class="[disabled ? 'cursor-default' : 'cursor-pointer', wrap && WRAP_INPUT]"
        :ui="displayUi"
        :aria-label="fieldLabel"
        :data-testid="displayTestid"
        @focus="onEdit"
        @click.stop="onEdit"
      />
    </OverflowTooltip>
    <div v-if="wrap && !editing" :class="[WRAP_COPY, displayClass]" aria-hidden="true">
      <span class="line-clamp-2 min-w-0 break-words">{{ shownValue }}</span>
    </div>
  </div>
</template>
