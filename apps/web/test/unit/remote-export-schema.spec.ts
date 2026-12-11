import { describe, expect, it } from 'vitest';
import { finalizeRemoteExportSchema } from '../../shared/types/remote-export';
import { mapZodError } from '../../server/utils/zod-error';

describe('finalizeRemoteExportSchema', () => {
  const valid = {
    taskId: '01900000-0000-7000-8000-000000000001',
    localDate: '2026-03-15',
    remoteIssueId: '42',
    remoteLogId: '9001',
    exportDurationSeconds: 3600,
    requiredFieldValues: { activity: '1' },
    entryIds: ['01900000-0000-7000-8000-0000000000aa'],
    exportRequestKey: 'er1|task|2026-03-15|entry|3600',
  };

  it('defaults requiredFieldValues to an empty object', () => {
    const { requiredFieldValues: _ignored, ...rest } = valid;
    const result = finalizeRemoteExportSchema.parse(rest);
    expect(result).toEqual({ ...valid, requiredFieldValues: {} });
  });

  it.each([
    { field: 'taskId', value: 'nope', messageKey: 'error.remoteExportTaskIdInvalid' },
    { field: 'localDate', value: '15-03-2026', messageKey: 'error.remoteSyncDateInvalid' },
    { field: 'remoteLogId', value: '', messageKey: 'error.remoteExportRemoteLogIdRequired' },
    { field: 'exportDurationSeconds', value: 0, messageKey: 'error.remoteExportDurationInvalid' },
    { field: 'entryIds', value: [], messageKey: 'error.remoteExportEntryIdsInvalid' },
  ])('maps $field $value to $messageKey', ({ field, value, messageKey }) => {
    const result = finalizeRemoteExportSchema.safeParse({ ...valid, [field]: value });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(mapZodError(result.error).messageKey).toBe(messageKey);
    }
  });
});
