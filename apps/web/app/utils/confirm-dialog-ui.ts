import { CONFIRM_DIALOG_UI as CONFIRM_SHELL } from '@osi/time-tracker-ui-theme/recipes';

/**
 * The compact shell of a confirmation (`ConfirmModal`, Remote sync's Export review), shared with
 * the extension (`CONFIRM_DIALOG_UI` in `@osi/time-tracker-ui-theme/recipes`); form dialogs keep the
 * framework's shell. Here it also stays centred under a coarse pointer, where a form dialog moves up
 * (`app.config.ts`), also while a phone's on-screen keyboard is up.
 */
export const CONFIRM_DIALOG_UI = {
  ...CONFIRM_SHELL,
  content: `${CONFIRM_SHELL.content} pointer-coarse:mt-auto max-sm:pointer-coarse:max-h-[calc(100dvh-8rem)] max-sm:pointer-coarse:[[data-keyboard]_&]:mt-auto max-sm:pointer-coarse:[[data-keyboard]_&]:max-h-[calc(100dvh-8rem)]`,
};
