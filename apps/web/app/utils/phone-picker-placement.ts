import type { Band } from './tap-popover-fit';

/** The gap between a phone picker and the top bar, or the row and trigger it opens next to. */
export const PHONE_PICKER_GAP_PX = 8;
/**
 * The shortest a phone picker gets under the top bar: its header and query (about 206 px), two
 * whole results and its bottom inset. With less room it opens below its trigger instead.
 */
export const PHONE_PICKER_MIN_HEIGHT_PX = 320;

/** A phone picker's top edge on screen and, under the top bar, the bottom edge its height stops at. */
export type PhonePickerPlacement =
  | { anchor: 'top-bar'; top: number; bottom: number }
  | { anchor: 'trigger'; top: number };

/**
 * Where a picker opens on a phone (the issue picker): 8px under the top bar, ending 8px above the
 * top of the row that holds its trigger (`rowTop`), so the row's first line stays in view; or 8px
 * below the trigger (the pressed band of what was tapped) when that would leave it shorter than
 * `PHONE_PICKER_MIN_HEIGHT_PX`.
 */
export function placePhonePicker(
  topBarBottom: number,
  rowTop: number,
  trigger: Band,
): PhonePickerPlacement {
  const top = topBarBottom + PHONE_PICKER_GAP_PX;
  const bottom = rowTop - PHONE_PICKER_GAP_PX;
  return bottom - top >= PHONE_PICKER_MIN_HEIGHT_PX
    ? { anchor: 'top-bar', top, bottom }
    : { anchor: 'trigger', top: trigger.bottom + PHONE_PICKER_GAP_PX };
}

/**
 * The height a scrolling list snaps to so it shows only whole items: the bottom of the last item
 * that fits in `viewportHeight`, with `itemBottoms` measured from the list's content top in order.
 * Null when every item fits, or not even the first one does (the list is left as it is).
 */
export function wholeItemsHeight(
  viewportHeight: number,
  itemBottoms: readonly number[],
): number | null {
  if (itemBottoms.every((bottom) => bottom <= viewportHeight)) return null;
  const fitting = itemBottoms.filter((bottom) => bottom <= viewportHeight);
  return fitting.length > 0 ? Math.max(...fitting) : null;
}
