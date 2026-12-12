import { OpenProjectAdapter } from '@osi/time-tracker-remote-trackers/openproject';
import { RedmineAdapter } from '@osi/time-tracker-remote-trackers/redmine';
import type { RemoteTrackerAdapter } from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerDto } from '../../../shared/types/tracker';
import { clientFetchTransport } from './client-fetch-transport';
import { ExtensionExecutionAdapter } from './extension-execution-adapter';

/** Direct browser access: the provider adapter for the Tracker's `systemType`. */
export function createDirectAdapter(tracker: TrackerDto, apiKey: string): RemoteTrackerAdapter {
  switch (tracker.systemType) {
    case 'openproject':
      return new OpenProjectAdapter(clientFetchTransport, tracker.baseUrl, apiKey);
    case 'redmine':
      return new RedmineAdapter(clientFetchTransport, tracker.baseUrl, apiKey);
  }
}

/**
 * Builds the adapter for one call from the Tracker's stored Direct browser access, with no
 * fallback. The Monthly timesheet and the Client report still use it with an API key they looked
 * up themselves; everything else connects through `useTrackerConnection()`.
 */
export function createRemoteAdapter(config: TrackerDto, secret: string): RemoteTrackerAdapter {
  return config.directBrowserAccess
    ? createDirectAdapter(config, secret)
    : new ExtensionExecutionAdapter(config, secret);
}
