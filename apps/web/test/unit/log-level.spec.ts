import { describe, it, expect } from 'vitest';
import { ensureFiniteLogLevel, DEFAULT_LOG_LEVEL } from '../../server/utils/log-level';

describe('ensureFiniteLogLevel', () => {
  // 0 is a valid but falsy level.
  it.each([4, 0])('leaves the numeric level %d untouched', (level) => {
    const instance = { level };
    ensureFiniteLogLevel(instance);
    expect(instance.level).toBe(level);
  });

  // NaN is what consola parses from a non-numeric CONSOLA_LEVEL such as "debug".
  it.each([Number.NaN, Number.POSITIVE_INFINITY])('resets %d to the default', (level) => {
    const instance = { level };
    ensureFiniteLogLevel(instance);
    expect(instance.level).toBe(DEFAULT_LOG_LEVEL);
  });
});
