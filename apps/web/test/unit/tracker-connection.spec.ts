import { describe, expect, it } from 'vitest';
import {
  EXTENSION_ERROR_MESSAGE_KEYS,
  ExtensionProtocolError,
} from '@osi/time-tracker-extension-protocol';
import { RemoteAdapterError } from '@osi/time-tracker-remote-trackers/contracts';
import { createTrackerConnection } from '../../app/utils/remote/tracker-connection';
import type { TrackerDto } from '../../shared/types/tracker';
import { FakeTracker, fakeTrackerRoutes } from '../support/fake-tracker';

function tracker(directBrowserAccess: boolean): TrackerDto {
  return {
    id: 'tracker-1',
    name: 'Tracker 1',
    systemType: 'openproject',
    baseUrl: 'https://op.example.com',
    directBrowserAccess,
    roundingRule: 'none',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

const project = { remoteProjectId: '3', title: 'Spike Root' };

describe('createTrackerConnection', () => {
  it.each([
    ['Direct browser access', true],
    ['the Browser extension', false],
  ])('runs operations through %s', async (_route, directBrowserAccess) => {
    const fake = new FakeTracker({ projects: [project] });
    const connection = createTrackerConnection(fakeTrackerRoutes(fake));

    await expect(connection.connect(tracker(directBrowserAccess)).listProjects()).resolves.toEqual([
      project,
    ]);
    expect(fake.calls).toEqual([{ operation: 'listProjects', args: [] }]);
  });

  it.each([
    ['Direct browser access', true],
    ['the Browser extension', false],
  ])('refuses every operation without an API key through %s', async (_route, direct) => {
    const fake = new FakeTracker();
    fake.apiKey = null;
    const remote = createTrackerConnection(fakeTrackerRoutes(fake)).connect(tracker(direct));

    const error = await remote.listProjects().catch((err: unknown) => err);

    expect(error).toBeInstanceOf(RemoteAdapterError);
    expect(error).toMatchObject({ messageKey: 'error.remoteTrackerSecretRequired' });
    expect(fake.calls).toEqual([]);
  });

  it('reads the API key at each operation, so a key entered later is used', async () => {
    const fake = new FakeTracker();
    fake.apiKey = null;
    const remote = createTrackerConnection(fakeTrackerRoutes(fake)).connect(tracker(true));
    await expect(remote.getCurrentAccount()).rejects.toThrow(RemoteAdapterError);

    fake.apiKey = 'entered-later';

    await expect(remote.getCurrentAccount()).resolves.toEqual(fake.account);
  });

  it('refuses an operation the extension does not advertise, before the Tracker sees it', async () => {
    const fake = new FakeTracker();
    fake.extensionOperations = ['searchIssues', 'getIssueById'];
    const remote = createTrackerConnection(fakeTrackerRoutes(fake)).connect(tracker(false));

    const error = await remote.listProjects().catch((err: unknown) => err);

    expect(error).toBeInstanceOf(ExtensionProtocolError);
    expect(error).toMatchObject({ messageKey: EXTENSION_ERROR_MESSAGE_KEYS.incompatible });
    expect(fake.calls).toEqual([]);
  });

  it('never falls back to Direct browser access when the extension is unavailable', async () => {
    const fake = new FakeTracker();
    fake.extensionAvailable = false;
    const remote = createTrackerConnection(fakeTrackerRoutes(fake)).connect(tracker(false));

    await expect(remote.listProjects()).rejects.toMatchObject({
      messageKey: EXTENSION_ERROR_MESSAGE_KEYS.unavailable,
    });
    expect(fake.calls).toEqual([]);
  });
});
