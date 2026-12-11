import { describe, expect, it } from 'vitest';
import { dashboardQuerySchema } from '../../shared/types/dashboard';

// Queries as h3's getQuery hands them over: a repeated key arrives as an array.
describe('dashboardQuerySchema', () => {
  it.each([{}, { period: 'year', date: '0002-01-01' }, { period: 'week', date: '9998-12-31' }])(
    'accepts %o',
    (query) => {
      expect(dashboardQuerySchema.parse(query)).toEqual(query);
    },
  );

  it.each([
    [{ period: 'day' }, 'error.dashboardPeriodInvalid'],
    [{ period: '' }, 'error.dashboardPeriodInvalid'],
    [{ period: ['week', 'month'] }, 'error.dashboardPeriodInvalid'],
    [{ date: '2026-02-30' }, 'error.dashboardDateInvalid'],
    [{ date: '2026-02' }, 'error.dashboardDateInvalid'],
    [{ date: '' }, 'error.dashboardDateInvalid'],
    [{ period: 'year', date: '0000-01-01' }, 'error.dashboardDateInvalid'],
    [{ period: 'week', date: '9999-12-31' }, 'error.dashboardDateInvalid'],
  ])('rejects %o with %s', (query, messageKey) => {
    const result = dashboardQuerySchema.safeParse(query);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(messageKey);
  });
});
