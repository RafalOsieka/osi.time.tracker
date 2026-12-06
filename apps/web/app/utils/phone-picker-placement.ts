import type { Band } from './tap-popover-fit';

/** The gap between a phone picker and the top bar or the trigger it opens next to. */
export const PHONE_PICKER_GAP_PX = 8;
/** The shortest a phone picker gets under the top bar: its header, query and a few results. */
export const PHONE_PICKER_MIN_HEIGHT_PX = 240;

/** A phone picker's top edge on screen and, under the top bar, the bottom edge its height stops at. */
export type PhonePickerPlacement =
  | { anchor: 'top-bar'; top: number; bottom: number }
  | { anchor: 'trigger'; top: number };

/**
 * Where a picker opens on a phone (the issue picker): 8px under the top bar, ending 8px above its
 * trigger (the pressed band of what was tapped), or 8px below the trigger when that would leave it
 * shorter than `PHONE_PICKER_MIN_HEIGHT_PX`.
 */
export function placePhonePicker(topBarBottom: number, trigger: Band): PhonePickerPlacement {
  const top = topBarBottom + PHONE_PICKER_GAP_PX;
  const bottom = trigger.top - PHONE_PICKER_GAP_PX;
  return bottom - top >= PHONE_PICKER_MIN_HEIGHT_PX
    ? { anchor: 'top-bar', top, bottom }
    : { anchor: 'trigger', top: trigger.bottom + PHONE_PICKER_GAP_PX };
}
