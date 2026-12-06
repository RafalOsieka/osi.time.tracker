import { describe, expect, it } from 'vitest';
import {
  PHONE_PICKER_MIN_HEIGHT_PX,
  coverRow,
  placePhonePicker,
  wholeItemsHeight,
} from '../../app/utils/phone-picker-placement';

describe('placePhonePicker', () => {
  it('opens under the top bar and ends 8px above the top of its trigger row', () => {
    expect(placePhonePicker(64, 480)).toEqual({ top: 72, bottom: 472 });
  });

  it('keeps the edge above the trigger row while the room there is exactly the minimum', () => {
    expect(placePhonePicker(64, 72 + PHONE_PICKER_MIN_HEIGHT_PX + 8).bottom).toBe(
      72 + PHONE_PICKER_MIN_HEIGHT_PX,
    );
  });

  it('stays under the top bar with no bottom edge when the room above its row is shorter', () => {
    expect(placePhonePicker(64, 72 + PHONE_PICKER_MIN_HEIGHT_PX - 1 + 8)).toEqual({
      top: 72,
      bottom: null,
    });
  });
});

describe('coverRow', () => {
  const triggerRow = { top: 380, bottom: 464 };
  const nextRow = { top: 464, bottom: 548 };

  it('moves an edge inside the trigger row on to its bottom divider', () => {
    expect(coverRow(430, [triggerRow, nextRow], 780)).toBe(464);
  });

  it('moves an edge inside the row after the trigger row on to that row only', () => {
    expect(coverRow(500, [triggerRow, nextRow], 780)).toBe(548);
  });

  it('leaves an edge outside both rows where it is', () => {
    expect(coverRow(370, [triggerRow, nextRow], 780)).toBe(370);
    expect(coverRow(600, [triggerRow, nextRow], 780)).toBe(600);
  });

  it('never grows past the bottom of the visible area', () => {
    expect(coverRow(500, [triggerRow, nextRow], 520)).toBe(520);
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
