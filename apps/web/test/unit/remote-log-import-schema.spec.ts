import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  IMPORT_REMOTE_LOGS_MAX_PER_REQUEST,
  importRemoteLogsSchema,
} from '../../shared/types/remote-log-import';
import type { ImportRemoteLogDto } from '../../shared/types/remote-log-import';
import { mapZodError } from '../../server/utils/zod-error';

const projectId = '01900000-0000-7000-8000-000000000001';

function log(overrides: Partial<ImportRemoteLogDto> = {}): ImportRemoteLogDto {
  return {
    remoteLogId: '9001',
    remoteIssueId: '42',
    spentOn: '2026-03-15',
    durationSeconds: 3600,
    activityId: '1',
    comment: 'Fix rounding',
    ...overrides,
  };
}

function validBody(logs: Array<ImportRemoteLogDto> = [log()]) {
  return { dryRun: false, groups: [{ projectId, logs }] };
}

function logsOf(count: number): Array<ImportRemoteLogDto> {
  return Array.from({ length: count }, (_, i) => log({ remoteLogId: `l${i}` }));
}

/** The `messageKey` a client receives for a body the schema rejects. */
function messageKeyOf(body: z.input<typeof importRemoteLogsSchema>): string {
  const result = importRemoteLogsSchema.safeParse(body);
  if (result.success) {
    throw new Error('expected a validation error');
  }
  return mapZodError(result.error).messageKey;
}

describe('importRemoteLogsSchema', () => {
  it('parses a valid body', () => {
    const body = validBody();
    expect(importRemoteLogsSchema.parse(body)).toEqual(body);
  });

  it('accepts exactly the per-request log cap', () => {
    expect(
      importRemoteLogsSchema.safeParse(validBody(logsOf(IMPORT_REMOTE_LOGS_MAX_PER_REQUEST)))
        .success,
    ).toBe(true);
  });

  it.each([
    {
      name: 'one log over the cap',
      body: validBody(logsOf(IMPORT_REMOTE_LOGS_MAX_PER_REQUEST + 1)),
      messageKey: 'error.remoteLogImportTooManyLogs',
    },
    {
      name: 'duplicate remote log ids across groups',
      body: {
        dryRun: false,
        groups: [
          { projectId, logs: [log({ remoteLogId: 'x1' })] },
          { projectId: '01900000-0000-7000-8000-000000000002', logs: [log({ remoteLogId: 'x1' })] },
        ],
      },
      messageKey: 'error.remoteLogImportDuplicateRemoteLogId',
    },
    {
      name: 'empty groups',
      body: { dryRun: false, groups: [] },
      messageKey: 'error.remoteLogImportGroupsRequired',
    },
    {
      name: 'a group with no logs',
      body: validBody([]),
      messageKey: 'error.remoteLogImportLogsRequired',
    },
    {
      name: 'an invalid projectId',
      body: { dryRun: false, groups: [{ projectId: 'nope', logs: [log()] }] },
      messageKey: 'error.remoteLogImportProjectIdInvalid',
    },
    {
      name: 'a blank remoteLogId',
      body: validBody([log({ remoteLogId: '  ' })]),
      messageKey: 'error.remoteLogImportRemoteLogIdRequired',
    },
    {
      name: 'a non-positive duration',
      body: validBody([log({ durationSeconds: 0 })]),
      messageKey: 'error.remoteLogImportDurationInvalid',
    },
  ])('maps $name to $messageKey', ({ body, messageKey }) => {
    expect(messageKeyOf(body)).toBe(messageKey);
  });
});
