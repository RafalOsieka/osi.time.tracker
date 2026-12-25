<script setup lang="ts">
const {
  extraText = undefined,
  extraIcon = undefined,
  extraLabel = undefined,
  extraTestid = undefined,
  pressed = undefined,
} = defineProps<{
  editLabel: string;
  deleteLabel: string;
  editTestid: string;
  deleteTestid: string;
  /** Visible text of an optional extra row action (e.g. import), rendered before edit. */
  extraText?: string;
  extraIcon?: string;
  /** The extra action's accessible name; also its tooltip when it says more than the text. */
  extraLabel?: string;
  extraTestid?: string;
  extraDisabled?: boolean;
  /** The action whose dialog is open: it shows as pressed (the same look in both themes). */
  pressed?: 'extra' | 'edit' | 'delete';
}>();

const emit = defineEmits<{ edit: []; delete: []; extra: [] }>();

/**
 * Quiet 32px round icons with a 16px glyph: neutral ghost at rest, so a column of them does not
 * shout; Delete turns red on hover and focus. Under a coarse pointer each is a 44px target and the
 * actions stand 8px apart, the glyph unchanged.
 */
const ICON_UI = {
  base: 'size-8 pointer-coarse:size-11 justify-center text-muted',
  leadingIcon: 'size-4',
};
const EDIT_CLASS = 'hover:text-highlighted focus-visible:text-highlighted';
const DELETE_CLASS = 'hover:bg-error/10 hover:text-error focus-visible:text-error';

/**
 * A pressed action keeps a neutral fill while its dialog is open (the soft extra pill a deeper
 * one). Delete keeps its glyph in the resting tone: red belongs to the confirmation's button.
 */
function pressedClass(action: 'extra' | 'edit' | 'delete') {
  if (pressed !== action) {
    return undefined;
  }
  if (action === 'delete') {
    return 'bg-elevated text-muted';
  }
  return action === 'extra' ? 'bg-accented text-highlighted' : 'bg-elevated text-highlighted';
}
</script>

<template>
  <div class="flex shrink-0 items-center justify-end gap-1 pointer-coarse:gap-2">
    <UTooltip
      v-if="extraText"
      :text="extraLabel"
      :disabled="!extraLabel || extraLabel === extraText"
      :content="{ side: 'top' }"
    >
      <UButton
        :icon="extraIcon"
        :label="extraText"
        color="neutral"
        variant="soft"
        size="sm"
        class="text-default"
        :class="[TOUCH_PILL_CLASS, pressedClass('extra')]"
        :disabled="extraDisabled"
        :aria-label="extraLabel"
        :data-testid="extraTestid"
        @click="emit('extra')"
      />
    </UTooltip>
    <UTooltip :text="editLabel" :content="{ side: 'top' }">
      <UButton
        icon="i-lucide-pencil"
        color="neutral"
        variant="ghost"
        size="md"
        square
        :ui="ICON_UI"
        :class="[EDIT_CLASS, pressedClass('edit')]"
        :aria-label="editLabel"
        :data-testid="editTestid"
        @click="emit('edit')"
      />
    </UTooltip>
    <UTooltip :text="deleteLabel" :content="{ side: 'top' }">
      <UButton
        icon="i-lucide-trash-2"
        color="neutral"
        variant="ghost"
        size="md"
        square
        :ui="ICON_UI"
        :class="pressed === 'delete' ? pressedClass('delete') : DELETE_CLASS"
        :aria-label="deleteLabel"
        :data-testid="deleteTestid"
        @click="emit('delete')"
      />
    </UTooltip>
  </div>
</template>
