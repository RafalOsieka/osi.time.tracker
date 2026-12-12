import { describe, expect, it } from 'vitest';
import { ExtensionProtocolError } from '@osi/time-tracker-extension-protocol';
import { useRemoteActivities } from '../../app/composables/use-remote-activities';
import type { TrackerDto } from '../../shared/types/tracker';
import { FakeTracker, connectionFailures } from '../support/fake-tracker';
import { installFakeTracker } from '../support/install-fake-tracker';

const config: TrackerDto = {
  id: 'cfg-1',
  name: 'Tracker 1',
  systemType: 'openproject',
  baseUrl: 'https://op.example.com',
  directBrowserAccess: true,
  roundingRule: 'none',
  createdAt: '',
  updatedAt: '',
};

const development = { id: 'a1', name: 'Development' };
const support = { id: 'a2', name: 'Support' };

function setup() {
  const tracker = new FakeTracker({ activities: [development] });
  installFakeTracker(tracker);
  return { tracker, ...useRemoteActivities() };
}

describe('useRemoteActivities', () => {
  it('loads options into a scope-keyed cache and exposes selectors', async () => {
    const { tracker, ensureLoaded, stateFor } = setup();

    expect(stateFor(config, '42').loaded).toBe(false);
    await ensureLoaded(config, '42');

    expect(stateFor(config, '42')).toEqual({
      options: [development],
      loading: false,
      errorKey: null,
      loaded: true,
    });
    expect(tracker.calls).toEqual([{ operation: 'getActivityOptions', args: ['42'] }]);
  });

  it('dedupes in-flight loads and skips already-loaded scopes', async () => {
    const { tracker, ensureLoaded } = setup();
    const release = tracker.hold('getActivityOptions');

    const both = Promise.all([ensureLoaded(config, '7'), ensureLoaded(config, '7')]);
    release();
    await both;
    await ensureLoaded(config, '7');

    expect(tracker.callsOf('getActivityOptions')).toHaveLength(1);
  });

  it('records errors and retries on force', async () => {
    const { tracker, ensureLoaded, retry, stateFor } = setup();
    tracker.failNext('getActivityOptions', new Error('boom'));

    await ensureLoaded(config, '9');
    expect(stateFor(config, '9')).toMatchObject({
      errorKey: 'error.remoteActivitiesFetchFailed',
      options: [],
    });

    await retry(config, '9');
    expect(stateFor(config, '9')).toMatchObject({ errorKey: null, options: [development] });
    expect(tracker.callsOf('getActivityOptions')).toHaveLength(2);
  });

  it('shares one fetch across different issues on a tracker-wide activity scope', async () => {
    const { tracker, ensureLoaded, stateFor } = setup();
    const redmine: TrackerDto = { ...config, systemType: 'redmine' };

    await ensureLoaded(redmine, '10');
    await ensureLoaded(redmine, '11');

    expect(tracker.callsOf('getActivityOptions')).toHaveLength(1);
    expect(stateFor(redmine, '11').options).toEqual([development]);
  });

  it('keeps a distinct scope per issue for a work-package-dependent provider', async () => {
    const { tracker, ensureLoaded, stateFor } = setup();

    await ensureLoaded(config, '10');
    tracker.activities = [support];
    await ensureLoaded(config, '11');

    expect(stateFor(config, '10').options).toEqual([development]);
    expect(stateFor(config, '11').options).toEqual([support]);
  });

  it('preserves extension failures for linked activity UI and clears them on recheck', async () => {
    const { tracker, ensureLoaded, retry, stateFor } = setup();
    const extensionConfig = { ...config, directBrowserAccess: false };
    tracker.failNext(
      'getActivityOptions',
      new ExtensionProtocolError('permission', 'error.extensionDestinationUnapproved'),
    );

    await ensureLoaded(extensionConfig, '42');
    expect(stateFor(config, '42').errorKey).toBe('error.extensionDestinationUnapproved');

    await retry(extensionConfig, '42');
    expect(stateFor(config, '42')).toMatchObject({ errorKey: null, loading: false, loaded: true });
  });

  it.each(connectionFailures)(
    'reports $name with the connection error',
    async ({ arrange, messageKey }) => {
      const { tracker, ensureLoaded, stateFor } = setup();
      arrange(tracker);

      await ensureLoaded({ ...config, directBrowserAccess: false }, '42');

      expect(stateFor(config, '42').errorKey).toBe(messageKey);
      expect(tracker.calls).toEqual([]);
    },
  );
});
