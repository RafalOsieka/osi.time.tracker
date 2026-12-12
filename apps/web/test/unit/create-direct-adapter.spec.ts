import { describe, expect, it } from 'vitest';
import { createDirectAdapter } from '../../app/utils/remote/create-direct-adapter';
import { OpenProjectAdapter } from '@osi/time-tracker-remote-trackers/openproject';
import { RedmineAdapter } from '@osi/time-tracker-remote-trackers/redmine';
import type { TrackerDto } from '../../shared/types/tracker';

const baseConfig: TrackerDto = {
  id: 'config-1',
  name: 'OpenProject',
  systemType: 'openproject',
  baseUrl: 'https://op.example.com',
  directBrowserAccess: true,
  roundingRule: 'none',
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
};

describe('createDirectAdapter', () => {
  it('selects the OpenProject adapter', () => {
    expect(createDirectAdapter(baseConfig, 'secret')).toBeInstanceOf(OpenProjectAdapter);
  });

  it('selects the Redmine adapter', () => {
    const adapter = createDirectAdapter({ ...baseConfig, systemType: 'redmine' }, 'secret');
    expect(adapter).toBeInstanceOf(RedmineAdapter);
  });
});
