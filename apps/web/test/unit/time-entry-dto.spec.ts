import { describe, expect, it } from 'vitest';
import { timeEntryRowToDto } from '../../server/utils/time-entries';

const entry = {
  id: 'entry-1',
  startedAt: new Date('2026-03-15T08:00:00.000Z'),
  stoppedAt: new Date('2026-03-15T09:30:00.000Z'),
};

const unlinkedTask = {
  id: 'task-1',
  userId: 'user-1',
  name: 'Review',
  projectId: 'project-1',
  trackerId: null,
  remoteIssueId: null,
  remoteIssueCachedTitle: null,
  remoteIssueCachedProjectTitle: null,
  remoteIssueCreatedAt: null,
  remoteIssueUpdatedAt: null,
};

const linkedAt = new Date('2026-03-01T10:00:00.000Z');

describe('timeEntryRowToDto', () => {
  it('names the Task and Project of a stopped entry, with ISO times', () => {
    expect(
      timeEntryRowToDto({ ...entry, task: unlinkedTask, projectName: 'Site', tracker: null }),
    ).toEqual({
      id: 'entry-1',
      taskId: 'task-1',
      taskName: 'Review',
      projectId: 'project-1',
      projectName: 'Site',
      startedAt: '2026-03-15T08:00:00.000Z',
      stoppedAt: '2026-03-15T09:30:00.000Z',
      remoteIssueRef: undefined,
    });
  });

  it('has no stop time while the entry runs', () => {
    expect(
      timeEntryRowToDto({ ...entry, stoppedAt: null, task: null, projectName: null, tracker: null })
        .stoppedAt,
    ).toBeNull();
  });

  it('leaves an untitled entry without Task or Project', () => {
    expect(
      timeEntryRowToDto({ ...entry, task: null, projectName: null, tracker: null }),
    ).toMatchObject({
      taskId: null,
      taskName: null,
      projectId: null,
      projectName: null,
      remoteIssueRef: undefined,
    });
  });

  it('carries the Remote issue of a linked Task', () => {
    const dto = timeEntryRowToDto({
      ...entry,
      task: {
        ...unlinkedTask,
        trackerId: 'tracker-1',
        remoteIssueId: '42',
        remoteIssueCachedTitle: 'Fix login',
        remoteIssueCreatedAt: linkedAt,
        remoteIssueUpdatedAt: linkedAt,
      },
      projectName: 'Site',
      tracker: { baseUrl: 'https://op.example.com', systemType: 'openproject', deletedAt: null },
    });
    expect(dto.remoteIssueRef).toMatchObject({
      taskId: 'task-1',
      remoteIssueId: '42',
      cachedTitle: 'Fix login',
      url: 'https://op.example.com/work_packages/42',
    });
  });
});
