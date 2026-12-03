/**
 * The Nuxt UI theme the web app (`app.config.ts`) and the extension (`nuxt-ui.options.ts`) share:
 * each app spreads these slots into its own `ui` config and adds what only it uses.
 */

/**
 * Nuxt UI merges classes with tailwind-merge, which drops a class it reads as a duplicate: unknown,
 * `text-caption` would pass for a colour and lose to `text-muted`. A new `--text-*` token in
 * `theme.css` is added here too.
 */
export const tv = { twMergeConfig: { extend: { theme: { text: ['caption', 'title'] } } } };

/**
 * Deep emerald accent, warm stone neutrals, a deep red and a golden amber. Success is the primary
 * emerald: done and working states (a Sent row, a linked Remote log) are told apart by their icon
 * and word, not by a second green.
 */
export const colors = {
  primary: 'emerald',
  success: 'emerald',
  neutral: 'stone',
  error: 'red',
  warning: 'amber',
} as const;

/** The scrim behind a dialog or a slideover: a light stone veil, a deeper one in dark mode. */
const SCRIM = 'bg-stone-950/15 dark:bg-black/60';

/**
 * Dialogs have rounder corners than the cards on the page and no ring, float on the elevated layer
 * in dark mode, and put their footer's actions at the end.
 */
export const modal = {
  slots: {
    content: 'rounded-3xl ring-0 dark:bg-elevated',
    footer: 'justify-end gap-2',
  },
  variants: { overlay: { true: { overlay: SCRIM } } },
};

export const slideover = { slots: { overlay: SCRIM, content: 'dark:bg-elevated' } };

/**
 * Buttons are semibold pills at the framework's desktop sizes. A solid primary button is the same
 * deep green with white text in both themes (the brighter dark-mode primary stays for text and
 * marks), and a destructive one a deep red with white text. A disabled solid button greys out, so
 * it can't pass for a live one. Soft tiles and chips carry real colour in both themes: a pale wash
 * in light mode, a stronger tint with an inset edge in dark mode, where a thin tint sinks into the
 * card.
 */
export const button = {
  slots: { base: 'rounded-full font-semibold' },
  compoundVariants: [
    {
      color: 'primary',
      variant: 'solid',
      class:
        'dark:bg-primary-700 dark:text-white dark:hover:bg-primary-600 dark:active:bg-primary-600',
    },
    {
      color: 'error',
      variant: 'solid',
      class:
        'bg-error-800 text-white hover:bg-error-700 active:bg-error-700 dark:bg-error-800 dark:text-white dark:hover:bg-error-700 dark:active:bg-error-700',
    },
    {
      variant: 'solid',
      class:
        'disabled:bg-accented disabled:text-muted disabled:opacity-100 aria-disabled:bg-accented aria-disabled:text-muted aria-disabled:opacity-100',
    },
    {
      color: 'primary',
      variant: 'soft',
      class:
        'bg-primary-100/80 hover:bg-primary-100 active:bg-primary-100 disabled:bg-primary-100/60 aria-disabled:bg-primary-100/60 dark:bg-primary/16 dark:hover:bg-primary/24 dark:active:bg-primary/24 dark:disabled:bg-primary/10 dark:aria-disabled:bg-primary/10 dark:ring-1 dark:ring-primary/25 dark:ring-inset',
    },
    {
      color: 'error',
      variant: 'soft',
      class:
        'dark:bg-error-900/50 dark:hover:bg-error-900/75 dark:active:bg-error-900/75 dark:disabled:bg-error-900/25 dark:aria-disabled:bg-error-900/25',
    },
  ],
};

/**
 * Cards match `panel` (`theme.css`): white on the stone canvas, raised in dark mode, a hairline
 * edge and a faint shadow and 18px corners, so a card and a table read as the same surface. The
 * root's own corner class is replaced, not left beside `panel`: the card's `rounded-lg` would
 * otherwise win over the utility.
 */
export const card = {
  slots: { root: 'rounded-xl' },
  variants: {
    variant: {
      outline: {
        root: 'panel divide-y divide-default',
      },
    },
  },
};

/** Pretty wrapping keeps a single word from ending a short help or description alone. */
export const formField = { slots: { help: 'text-pretty', description: 'text-pretty' } };

/** Fields have 12 px corners, between the pill buttons and the 18 px cards. */
export const input = { slots: { base: 'rounded-lg' } };
export const textarea = { slots: { base: 'rounded-lg' } };

/**
 * Tooltips, popovers and menus float on the elevated layer in dark mode, with rounder corners than
 * the fields; items inside highlight on the accented layer, since the elevated one is their ground.
 */
export const tooltip = { slots: { content: 'rounded-lg dark:bg-elevated' } };
export const popover = { slots: { content: 'rounded-xl dark:bg-elevated' } };
export const select = {
  slots: {
    base: 'rounded-lg',
    content: 'rounded-xl dark:bg-elevated',
    item: 'dark:data-highlighted:not-data-disabled:before:bg-accented/60',
  },
};
