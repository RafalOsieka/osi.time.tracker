import { describe, expect, it } from 'vitest';
import {
  createProjectSchema,
  PROJECT_NAME_MAX_LENGTH,
  PROJECT_REMOTE_PROJECT_ID_MAX_LENGTH,
  PROJECT_REMOTE_PROJECT_TITLE_MAX_LENGTH,
} from '../../shared/types/project';
import { mapZodError } from '../../server/utils/zod-error';

const validTrackerId = '018f2f8a-1234-7abc-8def-123456789abc';

describe('createProjectSchema', () => {
  it('parses valid body, trims whitespace, and strips unknown keys', () => {
    const input = {
      name: '  Website Redesign  ',
      trackerId: validTrackerId,
      extraKey: 'should-be-removed',
    };
    const result = createProjectSchema.parse(input);
    expect(result).toEqual({
      name: 'Website Redesign',
      trackerId: validTrackerId,
    });
    expect('extraKey' in result).toBe(false);
  });

  it.each([
    { name: '', messageKey: 'error.projectNameRequired', params: { min: 1 } },
    { name: '   ', messageKey: 'error.projectNameRequired', params: { min: 1 } },
    {
      name: 'a'.repeat(PROJECT_NAME_MAX_LENGTH + 1),
      messageKey: 'error.projectNameTooLong',
      params: { max: PROJECT_NAME_MAX_LENGTH },
    },
  ])('maps the name "$name" to $messageKey', ({ name, messageKey, params }) => {
    const result = createProjectSchema.safeParse({ name, trackerId: validTrackerId });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(mapZodError(result.error)).toEqual({ messageKey, params });
    }
  });

  it('maps an invalid trackerId to error.projectTrackerInvalid', () => {
    const result = createProjectSchema.safeParse({ name: 'Valid Name', trackerId: 'not-a-uuid' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(mapZodError(result.error)).toEqual({ messageKey: 'error.projectTrackerInvalid' });
    }
  });

  it('accepts a valid remote project scope pair', () => {
    const result = createProjectSchema.parse({
      name: 'Scoped',
      trackerId: validTrackerId,
      remoteProjectId: '  3  ',
      remoteProjectTitle: '  Spike Root  ',
    });
    expect(result.remoteProjectId).toBe('3');
    expect(result.remoteProjectTitle).toBe('Spike Root');
  });

  it('accepts no scope (both omitted or both null)', () => {
    expect(
      createProjectSchema.parse({ name: 'Unscoped', trackerId: validTrackerId }).remoteProjectId,
    ).toBeUndefined();
    const result = createProjectSchema.parse({
      name: 'Unscoped',
      trackerId: validTrackerId,
      remoteProjectId: null,
      remoteProjectTitle: null,
    });
    expect(result.remoteProjectId).toBeNull();
    expect(result.remoteProjectTitle).toBeNull();
  });

  it.each([
    { remoteProjectId: '3' },
    { remoteProjectTitle: 'Spike Root' },
    { remoteProjectId: '   ', remoteProjectTitle: 'Spike Root' },
    {
      remoteProjectId: '3'.repeat(PROJECT_REMOTE_PROJECT_ID_MAX_LENGTH + 1),
      remoteProjectTitle: 'Spike Root',
    },
    {
      remoteProjectId: '3',
      remoteProjectTitle: 'a'.repeat(PROJECT_REMOTE_PROJECT_TITLE_MAX_LENGTH + 1),
    },
  ])(
    'rejects a half-set or over-long scope %o with error.projectRemoteScopeIncomplete',
    (scope) => {
      const result = createProjectSchema.safeParse({
        name: 'Half',
        trackerId: validTrackerId,
        ...scope,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(mapZodError(result.error).messageKey).toBe('error.projectRemoteScopeIncomplete');
      }
    },
  );
});
