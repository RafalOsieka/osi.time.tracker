import type { Band } from './tap-popover-fit';

/** The gap between a phone picker and the top bar, or the row it ends above. */
export const PHONE_PICKER_GAP_PX = 8;
/**
 * The shortest a phone picker ending above its trigger row gets: its header and query (about
 * 206 px), two whole results and its bottom inset. With less room it covers the row instead.
 */
export const PHONE_PICKER_MIN_HEIGHT_PX = 320;

/** A phone picker's top edge on screen, and the bottom edge its height stops at (null: none). */
export interface PhonePickerPlacement {
  top: number;
  bottom: number | null;
}

/**
 * Where a picker opens on a phone (the issue picker): always 8px under the top bar, ending 8px
 * above the top of the row that holds its trigger (`rowTop`), so the row's first line stays in
 * view; with less room than `PHONE_PICKER_MIN_HEIGHT_PX` there, the row sets no bottom edge
 * (`coverRow` then settles it).
 */
export function placePhonePicker(topBarBottom: number, rowTop: number): PhonePickerPlacement {
  const top = topBarBottom + PHONE_PICKER_GAP_PX;
  const bottom = rowTop - PHONE_PICKER_GAP_PX;
  return { top, bottom: bottom - top >= PHONE_PICKER_MIN_HEIGHT_PX ? bottom : null };
}

/**
 * The bottom edge of a phone picker that the row set no edge for: when its natural `bottom` lands
 * inside one of `rows` (the trigger row and the row after it), that row's bottom divider, so no
 * sliver of the row shows, but never past `limit` (16px above the bottom of the visible area).
 * Otherwise its natural bottom.
 */
export function coverRow(bottom: number, rows: ReadonlyArray<Band>, limit: number): number {
  const cut = rows.find((row) => row.top < bottom && bottom < row.bottom);
  return cut ? Math.max(bottom, Math.min(cut.bottom, limit)) : bottom;
}

/**
 * The height a scrolling list snaps to so it shows only whole items: the bottom of the last item
 * that fits in `viewportHeight`, with `itemBottoms` measured from the list's content top in order.
 * Null when every item fits, or not even the first one does (the list is left as it is).
 */
export function wholeItemsHeight(
  viewportHeight: number,
  itemBottoms: ReadonlyArray<number>,
): number | null {
  if (itemBottoms.every((bottom) => bottom <= viewportHeight)) {
    return null;
  }
  const fitting = itemBottoms.filter((bottom) => bottom <= viewportHeight);
  return fitting.length > 0 ? Math.max(...fitting) : null;
}
