import { describe, expect, it } from 'vitest';
import { normalizeDurationInput } from '../../app/utils/normalize-duration-input';
import { formatDurationValue } from '../../app/utils/format-duration';

describe('normalizeDurationInput', () => {
  it.each([
    ['bare minutes', '45', 2700],
    ['H:MM with a one-digit minute', '1:5', 3900],
    ['padded H:MM:SS', '01:07:30', 4050],
    ['more than 24 hours', '26:15', 94_500],
    ['surrounding spaces', ' 0:45 ', 2700],
    ['zero', '0', 0],
  ])('reads %s', (_case, raw, seconds) => {
    expect(normalizeDurationInput(raw)).toBe(seconds);
  });

  it.each([
    ['an empty value', ''],
    ['only spaces', '   '],
    ['minutes over 59', '1:75'],
    ['bare minutes over 59', '90'],
    ['seconds over 59', '1:00:60'],
    ['more than three parts', '1:2:3:4'],
    ['an empty part', '1:'],
    ['a negative number', '-5'],
    ['a decimal', '1.5'],
    ['letters', '1h'],
  ])('refuses %s', (_case, raw) => {
    expect(normalizeDurationInput(raw)).toBeNull();
  });
});

describe('formatDurationValue', () => {
  it.each([
    [2700, '0:45'],
    [94_500, '26:15'],
    [4050, '1:07:30'],
    [8100, '2:15'],
  ])('shows %i seconds as %s, with seconds only when there are any', (seconds, value) => {
    expect(formatDurationValue(seconds)).toBe(value);
  });
});
