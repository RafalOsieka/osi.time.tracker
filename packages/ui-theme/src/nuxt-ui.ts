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
 * A floating surface (dialog, popover, menu, select list) in dark mode: it sits on the elevated
 * layer, where the cards' hairline (`--ui-border`) vanishes, so its hairlines move a step up to the
 * accented layer. Redefining the border colour on the surface gives one warm edge to its ring and to
 * every divider inside it (a dialog's header and footer, a menu's separator, a list's rows). Light
 * mode keeps the page's hairline.
 */
const FLOATING = 'dark:bg-elevated dark:[--ui-border:var(--ui-bg-accented)]';

/**
 * Dialogs float on the elevated layer in dark mode, with the floating edge, and put their footer's
 * actions at the end. A centred dialog has 24 px corners, rounder than the 18 px cards under it;
 * the framework sets its corner in the `fullscreen` variant, so the corner goes there too.
 */
export const modal = {
  slots: {
    content: FLOATING,
    footer: 'justify-end gap-2',
  },
  variants: {
    overlay: { true: { overlay: SCRIM } },
    fullscreen: { false: { content: 'rounded-2xl' } },
  },
};

export const slideover = { slots: { overlay: SCRIM, content: 'dark:bg-elevated' } };

/**
 * Buttons are semibold pills at the framework's desktop sizes; under a coarse pointer a filled or
 * outlined one grows to 44 px (a square one to a 44 px square), while a ghost or link one keeps its
 * look and gets an invisible 44 × 44 px hit area (`touch-target`, `theme.css`). A solid primary
 * button is the same deep green with white text in both themes (the brighter dark-mode primary
 * stays for text and marks), and a destructive one a deep red with white text. A disabled solid
 * button greys out, so it can't pass for a live one. Soft tiles and chips carry real colour in both
 * themes: a pale wash in light mode, a stronger tint with an inset edge in dark mode, where a thin
 * tint sinks into the card.
 */
export const button = {
  slots: { base: 'rounded-full font-semibold' },
  compoundVariants: [
    { variant: ['solid', 'outline', 'soft', 'subtle'], class: 'pointer-coarse:min-h-11' },
    {
      variant: ['solid', 'outline', 'soft', 'subtle'],
      square: true,
      class: 'pointer-coarse:min-w-11 pointer-coarse:justify-center',
    },
    { variant: ['ghost', 'link'], class: 'touch-target' },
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

/**
 * A warning alert is a note that needs attention, the same surface as the Dashboard's Export
 * backlog (`bg-attention` inside `ring-attention-edge`, `theme.css`): the title highlighted, the
 * icon in the warning colour. An error alert keeps a neutral surface and body, with the status
 * colour only on the edge and the icon. One on the page canvas takes the card corner
 * (`rounded-xl`) at its call site. Each app adds its own slots.
 */
export const alert = {
  compoundVariants: [
    {
      color: 'warning',
      variant: ['soft', 'subtle'],
      class: {
        root: 'bg-attention text-default ring ring-attention-edge ring-inset',
        title: 'text-highlighted',
        icon: 'text-warning',
      },
    },
    {
      color: 'error',
      variant: ['soft', 'subtle'],
      class: {
        root: 'bg-default text-default ring-red-400/60 dark:bg-elevated dark:ring-red-400/40',
        title: 'text-highlighted',
        icon: 'text-red-600 dark:text-red-400',
      },
    },
  ],
};

/** Pretty wrapping keeps a single word from ending a short help or description alone. */
export const formField = { slots: { help: 'text-pretty', description: 'text-pretty' } };

/**
 * A field's control: 12 px corners, between the pill buttons and the 18 px cards, and 44 px tall
 * under a coarse pointer (inputs, selects, date and time fields).
 */
export const fieldBase = 'rounded-lg pointer-coarse:min-h-11';
export const input = { slots: { base: fieldBase } };
/** A textarea keeps its rows; under a coarse pointer it takes the taller fields' padding. */
export const textarea = { slots: { base: 'rounded-lg pointer-coarse:py-3' } };

/**
 * Tooltips, popovers and menus float on the elevated layer in dark mode, with rounder corners than
 * the fields; popovers and menus take the floating edge and one elevation, a soft neutral shadow
 * deep enough that a large popover's edge over content reads as lifted, not cut. Items inside
 * highlight on the accented layer, since the elevated one is their ground.
 */
const POPOVER_SHADOW = 'shadow-xl';
export const tooltip = { slots: { content: 'rounded-lg dark:bg-elevated' } };
export const popover = { slots: { content: `rounded-xl ${POPOVER_SHADOW} ${FLOATING}` } };
/**
 * An option of a menu or select list under a coarse pointer: a 44 px tall target, its label centred.
 * A fine pointer keeps the framework's density.
 */
export const listItemTouch = 'pointer-coarse:min-h-11 pointer-coarse:items-center';
/** A menu or select list: the floating surface, its highlighted option a quiet fill. */
export const floatingList = {
  content: `rounded-xl ${POPOVER_SHADOW} ${FLOATING}`,
  item: `${listItemTouch} dark:data-highlighted:not-data-disabled:before:bg-accented/60`,
};
export const select = { slots: { base: fieldBase, ...floatingList } };
