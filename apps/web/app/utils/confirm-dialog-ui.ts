/**
 * The compact shell of a confirmation (`ConfirmModal`, Remote sync's Export review): about 480 px
 * wide, no close button (Cancel and Esc close it) and no dividers. The title, the description
 * under it at the dialog's inset, any content, then the right-aligned actions. Pass it as the
 * `UModal`'s `ui` with `:close="false"`; form dialogs keep the framework's shell. It stays centred
 * under a coarse pointer, where a form dialog moves up (`app.config.ts`), also while a phone's
 * on-screen keyboard is up.
 */
export const CONFIRM_DIALOG_UI = {
  content:
    'max-w-120 divide-y-0 pointer-coarse:mt-auto max-sm:pointer-coarse:max-h-[calc(100dvh-8rem)] max-sm:pointer-coarse:[[data-keyboard]_&]:mt-auto max-sm:pointer-coarse:[[data-keyboard]_&]:max-h-[calc(100dvh-8rem)]',
  header: 'min-h-0 px-6 pt-6 pb-0 sm:px-6',
  description: 'mt-2 text-pretty text-toned',
  body: 'px-6 pt-4 pb-0 sm:px-6 sm:pt-4 sm:pb-0',
  footer: 'px-6 pt-6 pb-6 sm:px-6',
};
