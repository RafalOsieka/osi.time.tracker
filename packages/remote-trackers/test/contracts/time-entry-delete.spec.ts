import { describe, expect, it } from 'vite-plus/test';
import {
  mapTimeEntryDeleteFailure,
  mapTimeEntryDeleteStatus,
  RemoteAdapterError,
  UpstreamHttpError,
} from '@osi/time-tracker-remote-trackers/contracts';
import type { RemoteTimeEntryDeleteOutcome } from '@osi/time-tracker-remote-trackers/contracts';

const deleted: RemoteTimeEntryDeleteOutcome = { status: 'deleted' };
const notFound: RemoteTimeEntryDeleteOutcome = { status: 'not_found' };
const unknown: RemoteTimeEntryDeleteOutcome = {
  status: 'unknown',
  messageKey: 'error.remoteExportDeleteUnknown',
};
const authRejected: RemoteTimeEntryDeleteOutcome = {
  status: 'rejected',
  messageKey: 'error.remoteTrackerAuthRejected',
};
const deleteRejected: RemoteTimeEntryDeleteOutcome = {
  status: 'rejected',
  messageKey: 'error.remoteExportDeleteRejected',
};

describe('time entry delete outcome', () => {
  it.each([
    { name: 'status 200', settle: () => mapTimeEntryDeleteStatus(200), outcome: deleted },
    { name: 'status 204', settle: () => mapTimeEntryDeleteStatus(204), outcome: deleted },
    { name: 'status 404', settle: () => mapTimeEntryDeleteStatus(404), outcome: notFound },
    { name: 'status 0 (no response)', settle: () => mapTimeEntryDeleteStatus(0), outcome: unknown },
    { name: 'status 401', settle: () => mapTimeEntryDeleteStatus(401), outcome: authRejected },
    { name: 'status 403', settle: () => mapTimeEntryDeleteStatus(403), outcome: authRejected },
    { name: 'status 422', settle: () => mapTimeEntryDeleteStatus(422), outcome: deleteRejected },
    { name: 'status 500', settle: () => mapTimeEntryDeleteStatus(500), outcome: deleteRejected },
    {
      name: 'thrown HTTP 404',
      settle: () => mapTimeEntryDeleteFailure(new UpstreamHttpError(404)),
      outcome: notFound,
    },
    {
      name: 'thrown HTTP 403',
      settle: () => mapTimeEntryDeleteFailure(new UpstreamHttpError(403)),
      outcome: authRejected,
    },
    {
      name: 'thrown HTTP 500',
      settle: () => mapTimeEntryDeleteFailure(new UpstreamHttpError(500)),
      outcome: deleteRejected,
    },
    {
      name: 'thrown adapter error',
      settle: () =>
        mapTimeEntryDeleteFailure(new RemoteAdapterError('error.remoteTrackerUrlRejected')),
      outcome: { status: 'rejected', messageKey: 'error.remoteTrackerUrlRejected' },
    },
    {
      name: 'thrown network error',
      settle: () => mapTimeEntryDeleteFailure(new Error('ECONNRESET')),
      outcome: unknown,
    },
  ])('maps $name', ({ settle, outcome }) => {
    expect(settle()).toEqual(outcome);
  });
});
