import { describe, expect, it } from 'vitest';
import { createTrackerSchema } from '../../shared/types/tracker';
import { mapZodError } from '../../server/utils/zod-error';

describe('tracker connection field schemas', () => {
  const valid = {
    name: 'My Tracker',
    systemType: 'redmine',
    baseUrl: 'https://redmine.example.com',
    directBrowserAccess: true,
    roundingRule: 'none',
  };

  it('parses a valid tracker body and trims the name', () => {
    const result = createTrackerSchema.parse({ ...valid, name: '  My Tracker  ' });
    expect(result).toEqual(valid);
  });

  it('defaults directBrowserAccess to true when omitted and keeps an explicit false', () => {
    const { directBrowserAccess: _ignored, ...rest } = valid;
    expect(createTrackerSchema.parse(rest).directBrowserAccess).toBe(true);
    expect(
      createTrackerSchema.parse({ ...valid, directBrowserAccess: false }).directBrowserAccess,
    ).toBe(false);
  });

  it('strips a secret field submitted alongside a valid body', () => {
    const result = createTrackerSchema.parse({
      ...valid,
      apiKey: 'super-secret',
      secret: 'super-secret',
    });
    expect('apiKey' in result).toBe(false);
    expect('secret' in result).toBe(false);
  });

  it.each([
    { field: 'name', value: '   ', messageKey: 'error.trackerNameRequired' },
    { field: 'baseUrl', value: undefined, messageKey: 'error.trackerBaseUrlRequired' },
    { field: 'baseUrl', value: 'not-a-url', messageKey: 'error.trackerBaseUrlInvalid' },
    { field: 'systemType', value: 'jira', messageKey: 'error.trackerSystemTypeRequired' },
    {
      field: 'directBrowserAccess',
      value: 'true',
      messageKey: 'error.trackerDirectBrowserAccessInvalid',
    },
    {
      field: 'roundingRule',
      value: 'bankers_15m',
      messageKey: 'error.trackerRoundingRuleRequired',
    },
  ])('maps $field $value to $messageKey', ({ field, value, messageKey }) => {
    const result = createTrackerSchema.safeParse({ ...valid, [field]: value });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(mapZodError(result.error).messageKey).toBe(messageKey);
    }
  });
});
