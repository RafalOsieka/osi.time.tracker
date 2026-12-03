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

/** Cyan accent, cool slate neutrals, amber for warnings. */
export const colors = { primary: 'cyan', neutral: 'slate', warning: 'amber' } as const;

/**
 * Floating surfaces rise above the cards in dark mode (the elevated layer), the scrim behind a
 * dialog dims the page in both themes rather than washing it out, and its footer puts the actions
 * at the end.
 */
export const modal = {
  slots: { content: 'dark:bg-elevated', footer: 'justify-end gap-2' },
  variants: { overlay: { true: { overlay: 'bg-neutral-900/35 dark:bg-black/55' } } },
};

/**
 * Tinted tiles and chips (soft buttons) carry real colour in both themes: a cyan-100 wash in
 * light mode, a stronger tint in dark mode, where 10% reads as grey. In dark mode red tiles sit on
 * a deep red-900 (a thin bright-red wash over blue slate mixes to maroon), and solid red is a
 * deeper red-600 with white text (red-400 read salmon).
 */
export const buttonCompoundVariants = [
  {
    color: 'primary',
    variant: 'soft',
    class:
      'bg-primary-100/80 hover:bg-primary-100 active:bg-primary-100 disabled:bg-primary-100/60 aria-disabled:bg-primary-100/60 dark:bg-primary/16 dark:hover:bg-primary/24 dark:active:bg-primary/24 dark:disabled:bg-primary/10 dark:aria-disabled:bg-primary/10',
  },
  {
    color: 'error',
    variant: 'soft',
    class:
      'dark:bg-red-900/60 dark:hover:bg-red-900/85 dark:active:bg-red-900/85 dark:disabled:bg-red-900/30 dark:aria-disabled:bg-red-900/30',
  },
  {
    color: 'error',
    variant: 'solid',
    class:
      'dark:bg-red-600 dark:text-white dark:hover:bg-red-700 dark:active:bg-red-700 dark:disabled:bg-red-600 dark:aria-disabled:bg-red-600',
  },
] as const;

/**
 * Cards sit one layer above the page in dark mode (layered greys), white on slate in light, with
 * the corners of `panel` (`theme.css`), so a card and a table read as the same surface.
 */
export const card = {
  variants: {
    variant: {
      outline: {
        root: 'rounded-xl bg-default dark:bg-muted ring ring-default divide-y divide-default',
      },
    },
  },
};

/** Pretty wrapping keeps a single word from ending a short help or description alone. */
export const formField = { slots: { help: 'text-pretty', description: 'text-pretty' } };

/** Tooltips and select menus float on the elevated layer in dark mode, items on the accented one. */
export const tooltip = { slots: { content: 'dark:bg-elevated' } };
export const select = {
  slots: {
    content: 'dark:bg-elevated',
    item: 'dark:data-highlighted:not-data-disabled:before:bg-accented/60',
  },
};
