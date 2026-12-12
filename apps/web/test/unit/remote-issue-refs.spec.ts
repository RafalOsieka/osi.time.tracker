import { describe, expect, it } from 'vitest';
import { activeIssueUrl, taskRowToRemoteIssueRefDto } from '../../server/utils/remote-issue-refs';

const linkedRow = {
  id: 'task-1',
  userId: 'user-1',
  trackerId: 'tracker-1',
  remoteIssueId: '42',
  remoteIssueCachedTitle: 'Fix login',
  remoteIssueCachedProjectTitle: null,
  remoteIssueCreatedAt: new Date('2026-03-01T10:00:00.000Z'),
  remoteIssueUpdatedAt: new Date('2026-03-01T10:00:00.000Z'),
};

const activeTracker = {
  baseUrl: 'https://op.example.com',
  systemType: 'openproject',
  deletedAt: null,
};

describe('activeIssueUrl', () => {
  it.each([
    ['openproject', 'https://op.example.com/work_packages/42'],
    ['redmine', 'https://op.example.com/issues/42'],
  ])('addresses the issue in an active %s Tracker', (systemType, expected) => {
    expect(activeIssueUrl({ ...activeTracker, systemType }, '42')).toBe(expected);
  });

  it.each([
    ['a deleted Tracker', { ...activeTracker, deletedAt: new Date('2026-03-02T10:00:00.000Z') }],
    ['an unknown Tracker', null],
    ['a Tracker without an address', { ...activeTracker, baseUrl: null }],
    ['a Tracker of an unsupported type', { ...activeTracker, systemType: 'jira' }],
  ])('has no address in %s', (_, tracker) => {
    expect(activeIssueUrl(tracker, '42')).toBeUndefined();
  });
});

describe('taskRowToRemoteIssueRefDto', () => {
  it('maps a linked Task with the address of its active Tracker', () => {
    expect(taskRowToRemoteIssueRefDto(linkedRow, activeTracker)).toEqual({
      id: 'task-1',
      taskId: 'task-1',
      userId: 'user-1',
      trackerId: 'tracker-1',
      remoteIssueId: '42',
      cachedTitle: 'Fix login',
      cachedRemoteProjectTitle: undefined,
      url: 'https://op.example.com/work_packages/42',
      createdAt: '2026-03-01T10:00:00.000Z',
      updatedAt: '2026-03-01T10:00:00.000Z',
    });
  });

  it('keeps the cached issue but drops the address once the Tracker is deleted', () => {
    const dto = taskRowToRemoteIssueRefDto(linkedRow, { ...activeTracker, deletedAt: new Date() });
    expect(dto).toMatchObject({ remoteIssueId: '42', cachedTitle: 'Fix login' });
    expect(dto?.url).toBeUndefined();
  });

  it('has no reference for an unlinked Task', () => {
    expect(
      taskRowToRemoteIssueRefDto(
        {
          ...linkedRow,
          trackerId: null,
          remoteIssueId: null,
          remoteIssueCachedTitle: null,
          remoteIssueCreatedAt: null,
          remoteIssueUpdatedAt: null,
        },
        activeTracker,
      ),
    ).toBeNull();
  });

  it('exposes a cached remote project title when present', () => {
    const dto = taskRowToRemoteIssueRefDto(
      { ...linkedRow, remoteIssueCachedProjectTitle: '  Acme Intranet  ' },
      activeTracker,
    );
    expect(dto?.cachedRemoteProjectTitle).toBe('Acme Intranet');
  });

  it('omits a blank cached remote project title', () => {
    expect(
      taskRowToRemoteIssueRefDto(
        { ...linkedRow, remoteIssueCachedProjectTitle: '   ' },
        activeTracker,
      )?.cachedRemoteProjectTitle,
    ).toBeUndefined();
  });
});
