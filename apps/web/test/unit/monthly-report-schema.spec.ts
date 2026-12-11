import { describe, expect, it } from 'vitest';
import { monthlyReportQuerySchema } from '../../shared/types/report';
import { mapZodError } from '../../server/utils/zod-error';

describe('monthlyReportQuerySchema', () => {
  it('accepts a valid calendar month', () => {
    expect(monthlyReportQuerySchema.parse({ month: '2026-08' })).toEqual({ month: '2026-08' });
  });

  it('accepts an omitted month', () => {
    expect(monthlyReportQuerySchema.parse({})).toEqual({});
  });

  it.each(['2026-13', '2026-00', '2026-8', 'august'])(
    'maps month %s to error.reportMonthInvalid',
    (month) => {
      const result = monthlyReportQuerySchema.safeParse({ month });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(mapZodError(result.error).messageKey).toBe('error.reportMonthInvalid');
      }
    },
  );
});
