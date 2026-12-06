/**
 * Class recipes the web app and the extension both pass to a component's `ui` or `class`, as
 * opposed to the app-wide theme in `nuxt-ui.ts`. A recipe one app alone uses stays in that app.
 */

/**
 * The compact shell of a confirmation: about 480 px wide, no dividers. The title, the toned
 * description under it at the dialog's inset, any content, then the right-aligned actions. Pass it
 * as the `UModal`'s `ui` with `:close="false"`, since Cancel and Esc close it. The web app adds its
 * coarse-pointer placement (`apps/web/app/utils/confirm-dialog-ui.ts`).
 */
export const CONFIRM_DIALOG_UI = {
  content: 'max-w-120 divide-y-0',
  header: 'min-h-0 px-6 pt-6 pb-0 sm:px-6',
  description: 'mt-2 text-pretty text-toned',
  body: 'px-6 pt-4 pb-0 sm:px-6 sm:pt-4 sm:pb-0',
  footer: 'px-6 pt-6 pb-6 sm:px-6',
};
