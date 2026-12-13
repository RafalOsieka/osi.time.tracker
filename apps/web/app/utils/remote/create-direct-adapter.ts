import { OpenProjectAdapter } from '@osi/time-tracker-remote-trackers/openproject';
import { RedmineAdapter } from '@osi/time-tracker-remote-trackers/redmine';
import type { RemoteTrackerAdapter } from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerDto } from '../../../shared/types/tracker';
import { clientFetchTransport } from './client-fetch-transport';

/** Direct browser access: the provider adapter for the Tracker's `systemType`. */
export function createDirectAdapter(tracker: TrackerDto, apiKey: string): RemoteTrackerAdapter {
  switch (tracker.systemType) {
    case 'openproject':
      return new OpenProjectAdapter(clientFetchTransport, tracker.baseUrl, apiKey);
    case 'redmine':
      return new RedmineAdapter(clientFetchTransport, tracker.baseUrl, apiKey);
  }
}
