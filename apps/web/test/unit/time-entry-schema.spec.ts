import { describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';
import type { JsonObject } from '@osi/time-tracker-remote-trackers/contracts';
import {
  startTimeEntrySchema,
  listTimeEntriesQuerySchema,
  timerViewFeedQuerySchema,
  bulkAssignSchema,
  reassignTimeEntriesSchema,
} from '../../shared/types/time-entry';
import { mapZodError } from '../../server/utils/zod-error';

const validId = '018f2f8a-1234-7abc-8def-123456789abc';
const HOUR_MS = 60 * 60 * 1000;

/** The `messageKey` a client receives for a body the schema rejects. */
function messageKeyOf(schema: ZodType, body: JsonObject): string {
  const result = schema.safeParse(body);
  if (result.success) throw new Error('expected a validation error');
  return mapZodError(result.error).messageKey;
}

describe('startTimeEntrySchema', () => {
  it('trims the title', () => {
    const result = startTimeEntrySchema.parse({ title: '  Fix the bug  ' });
    expect(result.title).toBe('Fix the bug');
  });

  it('accepts a valid startedAt/stoppedAt pair', () => {
    const startedAt = new Date(Date.now() - HOUR_MS).toISOString();
    const stoppedAt = new Date().toISOString();
    const result = startTimeEntrySchema.parse({ startedAt, stoppedAt });
    expect(result.startedAt).toBe(startedAt);
    expect(result.stoppedAt).toBe(stoppedAt);
  });

  it.each([
    {
      name: 'an invalid projectId',
      body: () => ({ projectId: 'not-a-uuid' }),
      messageKey: 'error.timeEntryProjectInvalid',
    },
    {
      name: 'only startedAt',
      body: () => ({ startedAt: new Date(Date.now() - HOUR_MS).toISOString() }),
      messageKey: 'error.timeEntryManualPairIncomplete',
    },
    {
      name: 'only stoppedAt',
      body: () => ({ stoppedAt: new Date().toISOString() }),
      messageKey: 'error.timeEntryManualPairIncomplete',
    },
    {
      name: 'an inverted pair',
      body: () => ({
        startedAt: new Date().toISOString(),
        stoppedAt: new Date(Date.now() - HOUR_MS).toISOString(),
      }),
      messageKey: 'error.timeEntryStartAfterStop',
    },
    {
      name: 'a startedAt in the future',
      body: () => ({
        startedAt: new Date(Date.now() + HOUR_MS).toISOString(),
        stoppedAt: new Date(Date.now() + 2 * HOUR_MS).toISOString(),
      }),
      messageKey: 'error.timeEntryStartedAtInFuture',
    },
  ])('maps $name to $messageKey', ({ body, messageKey }) => {
    expect(messageKeyOf(startTimeEntrySchema, body())).toBe(messageKey);
  });
});

describe('listTimeEntriesQuerySchema', () => {
  const from = '2024-01-01T00:00:00.000Z';
  const to = '2024-01-02T00:00:00.000Z';

  it('accepts a valid from/to range', () => {
    const result = listTimeEntriesQuerySchema.parse({ from, to });
    expect(result).toEqual({ from, to });
  });

  it.each<{ name: string; body: JsonObject }>([
    { name: 'a missing from', body: { to } },
    { name: 'a missing to', body: { from } },
    { name: 'from after to', body: { from: to, to: from } },
    { name: 'from equal to to', body: { from, to: from } },
  ])('maps $name to error.timeEntryRangeInvalid', ({ body }) => {
    expect(messageKeyOf(listTimeEntriesQuerySchema, body)).toBe('error.timeEntryRangeInvalid');
  });
});

describe('timerViewFeedQuerySchema', () => {
  const instant = '2024-06-01T00:00:00+02:00';

  it('accepts no cursor, a before cursor, or a from range start', () => {
    expect(timerViewFeedQuerySchema.parse({})).toEqual({});
    expect(timerViewFeedQuerySchema.parse({ before: instant })).toEqual({ before: instant });
    expect(timerViewFeedQuerySchema.parse({ from: instant })).toEqual({ from: instant });
  });

  it('rejects a malformed from', () => {
    expect(messageKeyOf(timerViewFeedQuerySchema, { from: '2024-06-01' })).toBe(
      'error.timeEntryRangeInvalid',
    );
  });

  it('rejects before and from together', () => {
    expect(messageKeyOf(timerViewFeedQuerySchema, { before: instant, from: instant })).toBe(
      'error.timeEntryFeedCursorConflict',
    );
  });
});

describe('bulkAssignSchema', () => {
  it('trims the title', () => {
    const result = bulkAssignSchema.parse({ ids: [validId], title: '  Trimmed  ' });
    expect(result).toEqual({ ids: [validId], title: 'Trimmed' });
  });

  it.each<{ name: string; body: JsonObject; messageKey: string }>([
    {
      name: 'empty ids',
      body: { ids: [], title: 'Title' },
      messageKey: 'error.timeEntryIdsInvalid',
    },
    {
      name: 'an empty title',
      body: { ids: [validId], title: '' },
      messageKey: 'error.timeEntryTitleInvalid',
    },
    {
      name: 'a blank title',
      body: { ids: [validId], title: '   ' },
      messageKey: 'error.timeEntryTitleInvalid',
    },
    {
      name: 'a missing title',
      body: { ids: [validId] },
      messageKey: 'error.timeEntryTitleInvalid',
    },
  ])('maps $name to $messageKey', ({ body, messageKey }) => {
    expect(messageKeyOf(bulkAssignSchema, body)).toBe(messageKey);
  });
});

describe('reassignTimeEntriesSchema', () => {
  it('trims the name', () => {
    const result = reassignTimeEntriesSchema.parse({ ids: [validId], name: '  Renamed  ' });
    expect(result.name).toBe('Renamed');
  });

  it('requires a cached title when linking a remote issue', () => {
    expect(messageKeyOf(reassignTimeEntriesSchema, { ids: [validId], remoteIssueId: '4711' })).toBe(
      'error.remoteIssueTitleRequired',
    );
  });

  it('keeps a trimmed cached remote project title when linking', () => {
    const result = reassignTimeEntriesSchema.parse({
      ids: [validId],
      remoteIssueId: '4711',
      cachedTitle: 'Fix login',
      cachedRemoteProjectTitle: '  Acme Intranet  ',
    });
    expect(result.cachedRemoteProjectTitle).toBe('Acme Intranet');
  });

  it('omits a blank cached remote project title', () => {
    const result = reassignTimeEntriesSchema.parse({
      ids: [validId],
      remoteIssueId: '4711',
      cachedTitle: 'Fix login',
      cachedRemoteProjectTitle: '   ',
    });
    expect(result.cachedRemoteProjectTitle).toBeUndefined();
  });
});
