import {
  button,
  card,
  colors,
  formField,
  input,
  modal,
  popover,
  select,
  slideover,
  textarea,
  tooltip,
  tv,
} from '@osi/time-tracker-ui-theme/nuxt-ui';

/** Segment widths the framework fixes per size, released to the segment's own width. */
const DATE_SEGMENT =
  'data-[segment=day]:w-auto data-[segment=month]:w-auto data-[segment=year]:w-auto';
const TIME_SEGMENT = 'not-data-[segment=literal]:w-auto';

/** The segment being typed in carries one primary wash in both themes (the framework's grey focus
 * fill is invisible on a white field). */
const FOCUSED_SEGMENT = {
  variant: ['outline', 'soft', 'subtle', 'ghost', 'none'],
  class: {
    segment:
      'focus:bg-primary-100 group-hover:focus:bg-primary-100 focus:text-highlighted dark:focus:bg-primary/20 dark:group-hover:focus:bg-primary/20',
  },
};

/** The same segment and gap override for every field size (a size variant outranks a slot). */
function tightSegments(segment: string) {
  const slots = { base: 'gap-0', segment };
  return { xs: slots, sm: slots, md: slots, lg: slots, xl: slots };
}

export default defineAppConfig({
  ui: {
    tv,
    colors,
    // The selected navigation item sits on a primary wash rather than a grey one, lighter than the
    // wash in light mode (a tint on the canvas, not a fill); dark mode keeps the full wash.
    navigationMenu: {
      variants: {
        active: {
          true: {
            childLink: 'before:bg-wash/60 dark:before:bg-wash text-primary',
            childLinkIcon: 'text-primary',
          },
        },
      },
      compoundVariants: [
        {
          variant: 'pill',
          active: true,
          highlight: false,
          class: { link: 'before:bg-wash/60 dark:before:bg-wash' },
        },
      ],
    },
    // Floating surfaces rise above the cards in dark mode (the elevated layer); items inside a
    // raised surface highlight on the accented layer, since the elevated one is their ground.
    modal: {
      ...modal,
      // A centred dialog is placed with margins, not a -50% translate: with an odd height the
      // translate leaves it half a pixel off the grid and smears every horizontal 1px stroke.
      compoundVariants: [
        {
          scrollable: false,
          fullscreen: false,
          class: { content: 'inset-0 m-auto h-fit translate-x-0 translate-y-0' },
        },
      ],
    },
    slideover,
    button,
    // Warning and error alerts share one recipe in both themes: a neutral surface and body text,
    // with the status colour only on the edge and the icon (an amber wash read beige over white
    // and brown over stone).
    alert: {
      // Pretty wrapping keeps a single word from ending a short help or alert text alone.
      slots: { description: 'text-pretty' },
      compoundVariants: [
        {
          color: 'warning',
          variant: ['soft', 'subtle'],
          class: {
            root: 'bg-default text-default ring-amber-400/70 dark:bg-elevated dark:ring-amber-400/40',
            title: 'text-highlighted',
            icon: 'text-amber-600 dark:text-amber-400',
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
    },
    formField,
    popover,
    tooltip,
    dropdownMenu: {
      slots: { content: 'rounded-xl dark:bg-elevated' },
      variants: {
        active: {
          false: {
            item: 'dark:data-highlighted:before:bg-accented/60 dark:data-[state=open]:before:bg-accented/60',
          },
        },
      },
    },
    select,
    input,
    textarea,
    selectMenu: {
      slots: {
        base: 'rounded-lg',
        content: 'rounded-xl dark:bg-elevated',
        item: 'dark:data-highlighted:not-data-disabled:before:bg-accented/60',
      },
    },
    inputMenu: {
      slots: {
        base: 'rounded-lg',
        content: 'rounded-xl dark:bg-elevated',
        item: 'dark:data-highlighted:not-data-disabled:before:bg-accented/60',
      },
    },
    // Date and time fields read as one value ("7.11.2026", "09:00"), not as boxes spread across
    // the field: segments take their own width with tabular figures and literals sit tight.
    inputDate: {
      slots: {
        base: 'rounded-lg',
        segment:
          'px-0.5 tabular-nums data-[segment=literal]:px-0 data-[segment=literal]:text-current',
      },
      variants: { size: tightSegments(DATE_SEGMENT) },
      compoundVariants: [FOCUSED_SEGMENT],
    },
    inputTime: {
      slots: {
        base: 'rounded-lg',
        segment:
          'px-0.5 tabular-nums data-[segment=literal]:px-0 data-[segment=literal]:text-current',
      },
      variants: { size: tightSegments(TIME_SEGMENT) },
      compoundVariants: [FOCUSED_SEGMENT],
    },
    card,
    // One table style for every list: quiet 12px headers, 44px rows, primary text in cells
    // (pages emphasise their first column themselves).
    table: {
      slots: {
        th: 'px-4 py-2.5 text-xs font-medium text-muted text-start [&:has([role=checkbox])]:pe-0',
        td: 'px-4 py-3 text-sm text-default whitespace-nowrap [&:has([role=checkbox])]:pe-0',
        separator: 'absolute z-1 start-0 w-full h-px bg-(--ui-border)',
      },
    },
  },
});
