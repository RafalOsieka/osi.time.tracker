<script setup lang="ts">
/**
 * The action row at the foot of a form dialog's body: cancel and submit, right-aligned. It sits
 * inside the `UForm` (the submit button must), so it bleeds to the dialog's edges and draws the
 * same divider and padding as `UModal`'s own footer, which confirmations use. Under a coarse pointer
 * its buttons take the dialog actions' width (`DIALOG_ACTION_CLASS`). On a touch phone it is pinned
 * to the dialog's bottom edge on the dialog's surface, so a dialog that reaches its height cap
 * scrolls its fields under it: the body drops its bottom padding (`app.config.ts`), so the footer
 * ends at the body's edge, 16px above and under its pills, and 16px below the last field (the
 * form's 12px gap plus 4px; a form with a 16px gap takes the margin back).
 */
defineProps<{
  cancelLabel: string;
  saveLabel: string;
  saving: boolean;
}>();

const emit = defineEmits<{ cancel: [] }>();
</script>

<template>
  <div
    data-form-dialog-footer
    class="-mx-4 -mb-4 mt-2 flex justify-end gap-2 border-t border-default p-4 sm:-mx-6 sm:-mb-6 sm:px-6 max-sm:pointer-coarse:mt-1 max-sm:pointer-coarse:mb-0 max-sm:pointer-coarse:sticky max-sm:pointer-coarse:bottom-0 max-sm:pointer-coarse:z-10 max-sm:pointer-coarse:bg-default max-sm:pointer-coarse:dark:bg-elevated"
  >
    <UButton
      type="button"
      color="neutral"
      variant="outline"
      :class="DIALOG_ACTION_CLASS"
      :label="cancelLabel"
      data-testid="cancel-button"
      @click="emit('cancel')"
    />
    <UButton
      type="submit"
      :class="DIALOG_PRIMARY_ACTION_CLASS"
      :label="saveLabel"
      :loading="saving"
      data-testid="save-button"
    />
  </div>
</template>
