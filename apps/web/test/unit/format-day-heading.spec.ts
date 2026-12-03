import { describe, expect, it } from 'vitest';
import { formatDayHeading } from '../../app/utils/format-day-heading';

describe('formatDayHeading', () => {
  it('writes the full Polish day with the weekday lower-case, as Polish does', () => {
    expect(formatDayHeading('2026-11-07', 'pl')).toBe('sobota, 7 listopada 2026');
    expect(formatDayHeading('2026-11-07', 'pl', { weekday: false })).toBe('7 listopada 2026');
  });

  it('writes the full English day', () => {
    expect(formatDayHeading('2026-11-07', 'en')).toBe('Saturday, November 7, 2026');
  });

  it('leaves the year out for a day of the current year only', () => {
    expect(formatDayHeading('2026-12-03', 'en', { currentYear: 2026 })).toBe(
      'Thursday, December 3',
    );
    expect(formatDayHeading('2026-12-03', 'pl', { currentYear: 2026 })).toBe('czwartek, 3 grudnia');
    expect(formatDayHeading('2025-12-31', 'en', { currentYear: 2026 })).toBe(
      'Wednesday, December 31, 2025',
    );
  });

  it('keeps the calendar day whatever the runtime timezone', () => {
    // A day key is a date, not an instant: no zone may move it to a neighbour.
    expect(formatDayHeading('2026-01-01', 'en', { weekday: false })).toBe('January 1, 2026');
  });
});
