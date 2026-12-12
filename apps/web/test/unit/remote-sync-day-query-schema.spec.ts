import { describe, expect, it } from 'vitest';
import { remoteSyncDayQuerySchema } from '../../shared/types/remote-sync-day';

// Queries as h3's getQuery hands them over: a repeated key arrives as an array.
describe('remoteSyncDayQuerySchema', () => {
  it.each(['2026-03-15', '2028-02-29'])('accepts the day %s', (date) => {
    expect(remoteSyncDayQuerySchema.parse({ date })).toEqual({ date });
  });

  it.each([
    [{}, 'error.remoteSyncDateRequired'],
    [{ date: '' }, 'error.remoteSyncDateInvalid'],
    [{ date: 'not-a-date' }, 'error.remoteSyncDateInvalid'],
    [{ date: '2026-3-15' }, 'error.remoteSyncDateInvalid'],
    [{ date: '2026-03-15T00:00:00Z' }, 'error.remoteSyncDateInvalid'],
    [{ date: '2026-13-01' }, 'error.remoteSyncDateInvalid'],
    [{ date: '2026-02-29' }, 'error.remoteSyncDateInvalid'],
    [{ date: '2026-04-31' }, 'error.remoteSyncDateInvalid'],
    [{ date: ['2026-03-15', '2026-03-16'] }, 'error.remoteSyncDateInvalid'],
  ])('rejects %o with %s', (query, messageKey) => {
    const result = remoteSyncDayQuerySchema.safeParse(query);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(messageKey);
  });
});
