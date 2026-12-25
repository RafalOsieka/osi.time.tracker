import { COARSE_POINTER_MEDIA_QUERY } from '../composables/use-media-query';

/**
 * A form dialog's first focus, as its `UModal`'s `onOpenAutoFocus`: its first field (`fieldId`)
 * rather than the header's close button. A dialog that edits an existing record opens under touch
 * (a phone or a tablet) with the focus on itself, so no on-screen keyboard rises over it before a
 * field is tapped; one that creates keeps its first field focused, to type straight away.
 */
export function focusFormDialog(event: Event, fieldId: string, editing: boolean): void {
  event.preventDefault();
  if (editing && window.matchMedia(COARSE_POINTER_MEDIA_QUERY).matches) {
    // The event comes from the dialog's focus scope, which takes the focus itself.
    if (event.target instanceof HTMLElement) {
      event.target.focus();
    }
    return;
  }
  document.getElementById(fieldId)?.focus();
}
