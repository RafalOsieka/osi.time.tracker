import { describe, expect, it } from 'vitest';
import {
  deriveRemoteSyncRowState,
  isImplementedTrackerSystemType,
} from '../../shared/utils/remote-sync-row-state';

describe('isImplementedTrackerSystemType', () => {
  it('accepts openproject and redmine', () => {
    expect(isImplementedTrackerSystemType('openproject')).toBe(true);
    expect(isImplementedTrackerSystemType('redmine')).toBe(true);
  });

  it('rejects unknown system types', () => {
    expect(isImplementedTrackerSystemType('jira')).toBe(false);
  });
});

describe('deriveRemoteSyncRowState', () => {
  it('returns no_project when the Task has no Project', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: false,
        hasTracker: false,
        config: null,
        issueTrackerId: null,
      }),
    ).toBe('no_project');
  });

  it('returns no_tracker when the Project has no active tracker', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: true,
        hasTracker: false,
        config: null,
        issueTrackerId: null,
      }),
    ).toBe('no_tracker');
  });

  it('returns no_tracker when tracker is present but config surface is missing', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: true,
        hasTracker: true,
        config: null,
        issueTrackerId: null,
      }),
    ).toBe('no_tracker');
  });

  it.each(['openproject', 'redmine'] as const)(
    'returns unlinked when the %s tracker is usable but there is no issue ref',
    (systemType) => {
      expect(
        deriveRemoteSyncRowState({
          hasProject: true,
          hasTracker: true,
          config: { id: 'tracker-1', systemType },
          issueTrackerId: null,
        }),
      ).toBe('unlinked');
    },
  );

  it('returns sent when the task/date already has finalized exports', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: true,
        hasTracker: true,
        config: { id: 'tracker-1', systemType: 'openproject' },
        issueTrackerId: 'tracker-1',
        hasExports: true,
      }),
    ).toBe('sent');
  });

  it('keeps a sent row sent even when later local time exists', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: true,
        hasTracker: true,
        config: { id: 'tracker-1', systemType: 'openproject' },
        issueTrackerId: 'tracker-1',
        hasExports: true,
        activityStatus: 'available',
      }),
    ).toBe('sent');
  });

  it('returns manageable when all prerequisites are met', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: true,
        hasTracker: true,
        config: { id: 'tracker-1', systemType: 'openproject' },
        issueTrackerId: 'tracker-1',
      }),
    ).toBe('manageable');
  });

  it('returns activity_loading while activities are in flight', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: true,
        hasTracker: true,
        config: { id: 'tracker-1', systemType: 'openproject' },
        issueTrackerId: 'tracker-1',
        activityStatus: 'loading',
      }),
    ).toBe('activity_loading');
  });

  it('returns activity_error for a retryable transport failure', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: true,
        hasTracker: true,
        config: { id: 'tracker-1', systemType: 'openproject' },
        issueTrackerId: 'tracker-1',
        activityStatus: 'error',
      }),
    ).toBe('activity_error');
  });

  it('returns no_activity for a successful empty activity response', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: true,
        hasTracker: true,
        config: { id: 'tracker-1', systemType: 'openproject' },
        issueTrackerId: 'tracker-1',
        activityStatus: 'empty',
      }),
    ).toBe('no_activity');
  });

  it('gives no_project precedence over activity outcomes', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: false,
        hasTracker: true,
        config: { id: 'tracker-1', systemType: 'openproject' },
        issueTrackerId: 'tracker-1',
        activityStatus: 'available',
      }),
    ).toBe('no_project');
  });

  it('returns issue_in_other_tracker when the Task is linked in another Tracker than its Project’s', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: true,
        hasTracker: true,
        config: { id: 'tracker-1', systemType: 'openproject' },
        issueTrackerId: 'tracker-0',
        hasExports: true,
        activityStatus: 'available',
      }),
    ).toBe('issue_in_other_tracker');
  });

  it('gives unlinked precedence over activity outcomes', () => {
    expect(
      deriveRemoteSyncRowState({
        hasProject: true,
        hasTracker: true,
        config: { id: 'tracker-1', systemType: 'openproject' },
        issueTrackerId: null,
        activityStatus: 'empty',
      }),
    ).toBe('unlinked');
  });
});
