import {
  alert,
  button,
  card,
  colors,
  fieldBase,
  floatingList,
  formField,
  listItemTouch,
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

/**
 * A menu item under a coarse pointer shows its highlight only for keyboard focus: a menu a tap
 * opened (the user menu, its Theme submenu) opens with no item highlighted, even when the browser
 * moves the highlight onto the item under the finger. A sub-trigger whose submenu is open keeps its
 * pressed look. The selectors outrank the framework's highlight and the dark override; they are
 * spelled out in full so Tailwind finds them.
 */
const TAP_UNHIGHLIGHTED = {
  item: 'pointer-coarse:[&[data-highlighted]:not(:focus-visible):not([data-state=open])]:text-default pointer-coarse:[&[data-highlighted]:not(:focus-visible):not([data-state=open])]:before:bg-transparent',
  icon: 'pointer-coarse:[[data-highlighted]:not(:focus-visible):not([data-state=open])_&]:text-dimmed',
};

/**
 * Each value segment keeps a 2px inset, so the wash of the segment being typed in does not hug its
 * digits; a literal ("/", ":") overlaps those insets on both sides and paints above the wash, so the
 * separators sit tight ("12/3/2026", "23:25") in the digits' colour. An empty literal (the space
 * left by a hidden time zone) keeps its place, so a range's dash stays centred.
 */
const LITERAL_TIGHT =
  'px-0.5 tabular-nums data-[segment=literal]:relative data-[segment=literal]:not-empty:-mx-0.5 data-[segment=literal]:px-0 data-[segment=literal]:text-current';

/** The segment being typed in carries one primary wash in both themes (the framework's grey focus
 * fill is invisible on a white field). */
const FOCUSED_SEGMENT = {
  variant: ['outline', 'soft', 'subtle', 'ghost', 'none'],
  class: {
    segment:
      'focus:bg-primary-100 group-hover:focus:bg-primary-100 focus:text-highlighted dark:focus:bg-primary/20 dark:group-hover:focus:bg-primary/20',
  },
};

/**
 * Inside a dialog or popover on a phone: pretty wrapping over the page's balanced wrapping, and a
 * `\n` in the message starts a new line, so each sentence starts its own (from `sm` the line break
 * collapses to a space).
 */
const OVERLAY_PRETTY =
  'max-sm:[[role=dialog]_&]:text-pretty max-sm:[[role=dialog]_&]:whitespace-pre-line';

/**
 * The same segment and gap override for every field size (a size variant outranks a slot). The
 * start padding gives back the first segment's 2px inset, so a date or time starts where a text
 * input's or a select's text does at the same size.
 */
function tightSegments(segment: string) {
  const slots = (start: string) => ({ base: `gap-0 ${start}`, segment });
  return {
    xs: slots('ps-1.5'),
    sm: slots('ps-2'),
    md: slots('ps-2'),
    lg: slots('ps-2.5'),
    xl: slots('ps-2.5'),
  };
}

export default defineAppConfig({
  ui: {
    tv,
    colors,
    // The selected navigation item sits on the selection wash (`bg-selected`, `theme.css`) rather
    // than a grey one, as the account control does on Profile.
    navigationMenu: {
      // A navigation item is a 44 px tall target under a coarse pointer.
      slots: { link: 'pointer-coarse:min-h-11' },
      variants: {
        active: {
          true: {
            childLink: 'before:bg-selected text-primary',
            childLinkIcon: 'text-primary',
          },
        },
      },
      compoundVariants: [
        {
          variant: 'pill',
          active: true,
          highlight: false,
          class: { link: 'before:bg-selected' },
        },
      ],
    },
    // Floating surfaces rise above the cards in dark mode (the elevated layer) with a warm edge a
    // step above it (`nuxt-ui.ts`); items inside a raised surface highlight on the accented layer,
    // since the elevated one is their ground.
    modal: {
      ...modal,
      // A centred dialog is placed with margins, not a -50% translate: with an odd height the
      // translate leaves it half a pixel off the grid and smears every horizontal 1px stroke.
      // Under a coarse pointer a form dialog sits 96px from the top, so the on-screen keyboard
      // leaves its footer in view, and it fits 32px above the bottom (16px on a phone); a
      // confirmation stays centred (`CONFIRM_DIALOG_UI`). On a touch phone, while the keyboard is
      // up (`data-keyboard`, `useVisibleViewport`), it moves to 16px from the top of the visible
      // area and fits 16px above the keyboard; only its body scrolls, past the pinned footer
      // (`FormDialogFooter`).
      compoundVariants: [
        {
          scrollable: false,
          fullscreen: false,
          class: {
            content:
              'inset-0 m-auto h-fit translate-x-0 translate-y-0 pointer-coarse:mt-24 pointer-coarse:max-h-[calc(100dvh-8rem)] max-sm:pointer-coarse:max-h-[calc(100dvh-7rem)] max-sm:pointer-coarse:[[data-keyboard]_&]:mt-[calc(var(--visible-top)+1rem)] max-sm:pointer-coarse:[[data-keyboard]_&]:max-h-[calc(var(--visible-height)-2rem)]',
          },
        },
      ],
      // On a phone a dialog's title ends 12px before the close button's 44px target and wraps
      // without an orphan, the button centred on its first line (the header's top padding puts a
      // one-line title where the centred header did). A confirmation has no close button.
      slots: {
        ...modal.slots,
        header:
          'max-sm:[&:has(>[data-slot=close])]:items-start max-sm:[&:has(>[data-slot=close])]:pt-5 max-sm:[&:has(>[data-slot=close])]:pe-16.5',
        title: 'max-sm:text-pretty',
        // A field scrolled into view stays clear of the pinned footer. The body leaves its bottom
        // padding to that footer, which pins to the body's bottom edge and holds its own padding.
        body: 'max-sm:pointer-coarse:scroll-pb-20 max-sm:pointer-coarse:[&:has([data-form-dialog-footer])]:pb-0',
      },
    },
    slideover,
    button,
    // Warning and error alerts share the extension's look (`nuxt-ui.ts`) and take the field corner.
    alert: {
      ...alert,
      // Pretty wrapping keeps a single word from ending a short help or alert text alone.
      slots: { description: 'text-pretty' },
    },
    // On a phone a help or description line on a page wraps balanced, never leaving a word alone;
    // in a dialog or popover it fills the line and only avoids an orphan, so a short help does not
    // break into two half lines, and each sentence after a `\n` starts its own line.
    formField: {
      slots: {
        help: `${formField.slots.help} max-sm:text-balance ${OVERLAY_PRETTY}`,
        description: `${formField.slots.description} max-sm:text-balance ${OVERLAY_PRETTY}`,
      },
    },
    popover,
    tooltip,
    dropdownMenu: {
      slots: { content: floatingList.content, item: listItemTouch },
      variants: {
        active: {
          false: {
            item: [
              'dark:data-highlighted:before:bg-accented/60 dark:data-[state=open]:before:bg-accented/60',
              TAP_UNHIGHLIGHTED.item,
            ],
            itemLeadingIcon: TAP_UNHIGHLIGHTED.icon,
          },
        },
      },
    },
    select,
    input,
    textarea,
    selectMenu: { slots: { base: fieldBase, ...floatingList } },
    inputMenu: { slots: { base: fieldBase, ...floatingList } },
    // Under a coarse pointer the whole option, control and label, is one 44 px tall target: the
    // label's hit area covers the option under the control, which stays on top, and side-by-side
    // options stand 16 px apart.
    checkbox: {
      slots: {
        root: 'pointer-coarse:relative pointer-coarse:py-3',
        container: 'pointer-coarse:relative pointer-coarse:z-1',
        label: 'pointer-coarse:before:absolute pointer-coarse:before:inset-0',
      },
    },
    checkboxGroup: { slots: { fieldset: 'pointer-coarse:gap-x-4' } },
    radioGroup: {
      slots: {
        fieldset: 'pointer-coarse:gap-x-4',
        item: 'pointer-coarse:relative pointer-coarse:py-3',
        container: 'pointer-coarse:relative pointer-coarse:z-1',
        label: 'pointer-coarse:before:absolute pointer-coarse:before:inset-0',
      },
    },
    // Date and time fields read as one value ("7.11.2026", "09:00"), not as boxes spread across
    // the field: segments take their own width with tabular figures and literals sit tight
    // (`LITERAL_TIGHT`).
    inputDate: {
      slots: {
        base: fieldBase,
        segment: LITERAL_TIGHT,
      },
      variants: { size: tightSegments(DATE_SEGMENT) },
      compoundVariants: [FOCUSED_SEGMENT],
    },
    inputTime: {
      slots: {
        base: fieldBase,
        segment: LITERAL_TIGHT,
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
