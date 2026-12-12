import { describe, expect, it } from 'vitest';
import { computeDayBoundary } from '../../server/utils/day-boundary';

// The server cuts days in the user's stored timezone (ADR-0006).
describe('computeDayBoundary', () => {
  it.each([
    ['a UTC day', '2026-03-15', 'UTC', '2026-03-15T00:00:00.000Z', '2026-03-16T00:00:00.000Z'],
    [
      'a day east of UTC with a half-hour offset',
      '2026-03-15',
      'Asia/Kolkata',
      '2026-03-14T18:30:00.000Z',
      '2026-03-15T18:30:00.000Z',
    ],
    [
      'a 23-hour day when the clocks go forward',
      '2026-03-29',
      'Europe/Warsaw',
      '2026-03-28T23:00:00.000Z',
      '2026-03-29T22:00:00.000Z',
    ],
    [
      'a 25-hour day when the clocks go back',
      '2026-10-25',
      'Europe/Warsaw',
      '2026-10-24T22:00:00.000Z',
      '2026-10-25T23:00:00.000Z',
    ],
    [
      'a day without a midnight, from its first local hour',
      '2026-09-06',
      'America/Santiago',
      '2026-09-06T04:00:00.000Z',
      '2026-09-07T03:00:00.000Z',
    ],
  ])('spans %s', (_, date, timeZone, from, to) => {
    const boundary = computeDayBoundary(date, timeZone);
    expect(boundary.from.toISOString()).toBe(from);
    expect(boundary.to.toISOString()).toBe(to);
  });
});
