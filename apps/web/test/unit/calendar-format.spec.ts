import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  calendarFormat,
  standaloneDate,
  weekdayAxisKey,
  weekdaysFrom,
} from '../../app/utils/calendar-format';

describe('calendarFormat', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps a date on its day whatever the runtime timezone', () => {
    // West of UTC, the date's midnight in UTC is still the day before.
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(calendarFormat('en-US', { dateStyle: 'medium' }).date('2026-03-01')).toBe('Mar 1, 2026');
  });

  it('writes plain spaces, which ICU versions would otherwise render differently', () => {
    const week = calendarFormat('en-US', { dateStyle: 'medium' }).range('2026-11-16', '2026-11-22');
    expect(week).toBe('Nov 16 – 22, 2026');
  });

  it('names an ISO weekday', () => {
    const weekday = calendarFormat('pl', { weekday: 'long' });
    expect([1, 7].map(weekday.weekday)).toEqual(['poniedziałek', 'niedziela']);
  });
});

describe('weekdaysFrom', () => {
  it('wraps a week that opens on Sunday back to Saturday', () => {
    expect(weekdaysFrom(7)).toEqual([7, 1, 2, 3, 4, 5, 6]);
  });
});

describe('standaloneDate', () => {
  it('capitalises a Polish date that stands alone', () => {
    expect(standaloneDate('sobota, 5 grudnia', 'pl')).toBe('Sobota, 5 grudnia');
    expect(standaloneDate('śr., 8:00–9:00', 'pl')).toBe('Śr., 8:00–9:00');
    expect(standaloneDate('grudzień 2026', 'pl')).toBe('Grudzień 2026');
  });

  it('leaves an English date as it is', () => {
    expect(standaloneDate('Saturday, December 5', 'en')).toBe('Saturday, December 5');
    expect(standaloneDate('Nov 30 – Dec 6, 2026', 'en')).toBe('Nov 30 – Dec 6, 2026');
  });
});

describe('weekdayAxisKey', () => {
  it('names each ISO weekday, Monday first', () => {
    expect([1, 7].map(weekdayAxisKey)).toEqual([
      'dashboard.heatmap.weekdayAxis.mon',
      'dashboard.heatmap.weekdayAxis.sun',
    ]);
  });
});
