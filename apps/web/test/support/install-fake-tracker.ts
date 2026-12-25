import { onTestFinished } from 'vitest';
import { useNuxtApp } from '#imports';
import { createTrackerConnection } from '../../app/utils/remote/tracker-connection';
import { fakeTrackerRoutes } from './fake-tracker';
import type { FakeTracker } from './fake-tracker';

/**
 * Points `useTrackerConnection()` at fake Trackers until the current test ends (nuxt suite). The
 * connection's own rules stay in place: only the API key lookup and the two routes are faked.
 * Call it in the test or its `beforeEach`, before mounting.
 */
export function installFakeTracker(trackers: FakeTracker | Record<string, FakeTracker>): void {
  const connection = useNuxtApp().$trackerConnection;
  const original = connection.connect;
  connection.connect = createTrackerConnection(fakeTrackerRoutes(trackers)).connect;
  onTestFinished(() => {
    connection.connect = original;
  });
}
