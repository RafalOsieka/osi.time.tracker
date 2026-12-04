/**
 * A dialog's or a popover form's actions under a coarse pointer, where the theme grows buttons to
 * 44 px and a short label ("Save", "Cancel") would leave a lozenge: 16 px side padding and a
 * minimum width, the main action's wider than the others'. A fine pointer keeps the framework's
 * size. For dialog footers (`FormDialogFooter`, `ConfirmModal`) and the start editor's actions;
 * buttons on a page keep the theme's, except the pills below.
 */
export const DIALOG_ACTION_CLASS =
  'pointer-coarse:min-w-20 pointer-coarse:justify-center pointer-coarse:px-4';
export const DIALOG_PRIMARY_ACTION_CLASS =
  'pointer-coarse:min-w-22 pointer-coarse:justify-center pointer-coarse:px-4';

/**
 * The dialog actions' 16 px side padding alone, for a lone pill on a page under a coarse pointer:
 * an empty state's call to action (`EmptyState`) and an alert's Retry (`LoadError`, Remote sync's
 * outage alert).
 */
export const TOUCH_PILL_CLASS = 'pointer-coarse:px-4';
