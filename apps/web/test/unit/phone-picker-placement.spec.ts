import { describe, expect, it } from 'vitest';
import {
  PHONE_PICKER_MIN_HEIGHT_PX,
  placePhonePicker,
  wholeItemsHeight,
} from '../../app/utils/phone-picker-placement';

describe('placePhonePicker', () => {
  const pill = { top: 525, bottom: 557 };

  it('opens under the top bar and ends 8px above the top of its trigger row', () => {
    expect(placePhonePicker(64, 480, pill)).toEqual({ anchor: 'top-bar', top: 72, bottom: 472 });
  });

  it('keeps the top bar while the room above the trigger row is exactly the minimum', () => {
    expect(
      placePhonePicker(64, 72 + PHONE_PICKER_MIN_HEIGHT_PX + 8, { top: 360, bottom: 392 }).anchor,
    ).toBe('top-bar');
  });

  it('opens 8px below the trigger when the room above its row is shorter than the minimum', () => {
    expect(
      placePhonePicker(64, 72 + PHONE_PICKER_MIN_HEIGHT_PX - 1 + 8, { top: 360, bottom: 392 }),
    ).toEqual({
      anchor: 'trigger',
      top: 400,
    });
  });
});

describe('wholeItemsHeight', () => {
  it('ends at the bottom of the last item that fits whole', () => {
    expect(wholeItemsHeight(120, [44, 90, 136])).toBe(90);
  });

  it('leaves a list whose items all fit as it is', () => {
    expect(wholeItemsHeight(136, [44, 90, 136])).toBeNull();
  });

  it('leaves a list too short for its first item as it is', () => {
    expect(wholeItemsHeight(40, [44, 90])).toBeNull();
  });
});
