/**
 * Class recipes only the extension uses. One the web app uses too lives in
 * `@osi/time-tracker-ui-theme/recipes`.
 */

/**
 * An approved address drawn as a link, as the web Trackers page draws a Tracker URL
 * (`apps/web/app/pages/trackers.vue`): primary, regular weight, the trailing arrow in the same
 * colour about 4 px after it (2 px of gap, the rest the glyph's own inset), underlined on hover
 * and focus. The arrow is a `size-3.5 shrink-0` icon and the address a `truncate` span inside it.
 */
export const ADDRESS_LINK_CLASS =
  'inline-flex max-w-full min-w-0 items-center gap-0.5 rounded-sm font-normal text-primary hover:text-primary hover:underline focus-visible:underline';

/**
 * The 16 px icon box of a row's state line ("No access", the last activity): one line tall, so a
 * row's state lines start their text on one edge. Holds a `size-3.5` icon.
 */
export const ROW_ICON_BOX_CLASS = 'flex h-lh w-4 shrink-0 items-center justify-center';

/** A neutral trigger held down while what it opened is open: a fill, never a ring. */
export const PRESSED_FILL_CLASS = 'bg-accented text-highlighted hover:bg-accented';
