/**
 * A solid primary button held down while the dialog it opened is open (`ListHeader`'s create
 * button, Remote sync's Export): its own deeper fill (`bg-pressed`, `main.css`) and no ring, as a
 * row tile shows its pressed fill. A focus ring shows only for keyboard focus once focus returns.
 * The `dark:` copies replace the solid button's own dark fill (`nuxt-ui.ts`).
 */
export const PRESSED_SOLID_CLASS =
  'bg-pressed hover:bg-pressed active:bg-pressed dark:bg-pressed dark:hover:bg-pressed dark:active:bg-pressed';
