import { describe, expect, it } from 'vitest';
import { placePhonePicker } from '../../app/utils/phone-picker-placement';

describe('placePhonePicker', () => {
  it('opens under the top bar and ends 8px above its trigger', () => {
    expect(placePhonePicker(64, { top: 445, bottom: 477 })).toEqual({
      anchor: 'top-bar',
      top: 72,
      bottom: 437,
    });
  });

  it('keeps the top bar while the room above the trigger is exactly the minimum', () => {
    expect(placePhonePicker(64, { top: 72 + 240 + 8, bottom: 352 }).anchor).toBe('top-bar');
  });

  it('opens 8px below the trigger when the room above it is shorter than the minimum', () => {
    expect(placePhonePicker(64, { top: 72 + 239 + 8, bottom: 351 })).toEqual({
      anchor: 'trigger',
      top: 359,
    });
  });
});
