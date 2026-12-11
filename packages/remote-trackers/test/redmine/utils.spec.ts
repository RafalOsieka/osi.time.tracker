import { describe, expect, it } from 'vite-plus/test';
import {
  redmineHoursToSeconds,
  secondsToRedmineHours,
} from '@osi/time-tracker-remote-trackers/redmine';

describe('secondsToRedmineHours', () => {
  it.each<[number, number]>([
    [3600, 1],
    [900, 0.25],
    [36, 0.01],
    // 18 s is exactly halfway to 0.01 h and rounds half-up.
    [18, 0.01],
    [17, 0],
  ])('converts %d seconds to %d h', (seconds, hours) => {
    expect(secondsToRedmineHours(seconds)).toBe(hours);
  });
});

describe('redmineHoursToSeconds', () => {
  it.each<[number, number]>([
    [1, 3600],
    [0.25, 900],
    [0.01, 36],
  ])('converts %d h to %d seconds', (hours, seconds) => {
    expect(redmineHoursToSeconds(hours)).toBe(seconds);
  });
});

describe('Redmine hours round-trip', () => {
  it('is stable at 0.01 h granularity', () => {
    for (const hours of [0.01, 0.25, 0.5, 1, 1.75, 8.33]) {
      const seconds = redmineHoursToSeconds(hours);
      expect(secondsToRedmineHours(seconds)).toBe(hours);
    }
  });
});
