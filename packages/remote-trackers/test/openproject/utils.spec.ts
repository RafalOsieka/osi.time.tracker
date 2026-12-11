import { describe, expect, it } from 'vite-plus/test';
import {
  formatOpenProjectDuration,
  hrefId,
  parseOpenProjectDuration,
} from '@osi/time-tracker-remote-trackers/openproject';

describe('formatOpenProjectDuration', () => {
  it.each<[number, string]>([
    [5445, 'PT1H30M45S'],
    [3600, 'PT1H'],
    [1800, 'PT30M'],
    [45, 'PT45S'],
    [0, 'PT0S'],
    // Fractional seconds round down; negative durations clamp to zero.
    [90.9, 'PT1M30S'],
    [-100, 'PT0S'],
  ])('formats %d seconds as %s', (seconds, duration) => {
    expect(formatOpenProjectDuration(seconds)).toBe(duration);
  });
});

describe('parseOpenProjectDuration', () => {
  it.each<[string | null | undefined, number | null]>([
    ['PT1H30M45S', 5445],
    ['PT1H', 3600],
    ['PT30M', 1800],
    ['PT45S', 45],
    ['pt1h30m', 5400],
    ['  PT1H  ', 3600],
    ['PT', 0],
    ['not-a-duration', null],
    [null, null],
    [undefined, null],
  ])('parses %j as %j', (duration, seconds) => {
    expect(parseOpenProjectDuration(duration)).toBe(seconds);
  });

  it('round-trips through formatOpenProjectDuration', () => {
    const seconds = 7384;
    expect(parseOpenProjectDuration(formatOpenProjectDuration(seconds))).toBe(seconds);
  });
});

describe('hrefId', () => {
  it.each<[string | null | undefined, string | null]>([
    ['/api/v3/work_packages/42', '42'],
    ['/api/v3/work_packages/42?foo=bar', '42'],
    ['/api/v3/work_packages/', null],
    [null, null],
    [undefined, null],
  ])('reads the trailing id of %j as %j', (href, id) => {
    expect(hrefId(href)).toBe(id);
  });
});
