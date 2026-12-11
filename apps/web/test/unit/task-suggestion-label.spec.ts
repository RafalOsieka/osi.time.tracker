import { describe, expect, it } from 'vitest';
import { formatTaskSuggestionLabel } from '../../app/utils/task-suggestion-label';
import type { TaskDto } from '../../shared/types/task';

function task(overrides: Partial<TaskDto> = {}): TaskDto {
  return {
    id: 'task-1',
    name: 'Fix login',
    projectId: null,
    projectName: null,
    createdAt: '',
    ...overrides,
  };
}

describe('formatTaskSuggestionLabel', () => {
  it('includes project context when present', () => {
    expect(formatTaskSuggestionLabel(task({ projectName: 'Portal' }), '(no project)')).toBe(
      'Fix login · Portal',
    );
  });

  it('falls back to the no-project label when the task has no project', () => {
    expect(formatTaskSuggestionLabel(task(), '(no project)')).toBe('Fix login · (no project)');
  });

  it('appends the remote issue id when present', () => {
    expect(
      formatTaskSuggestionLabel(
        task({
          projectName: 'Portal',
          remoteIssueRef: {
            id: 'ref-1',
            taskId: 'task-1',
            userId: 'user-1',
            trackerId: 'cfg-1',
            remoteIssueId: '42',
            cachedTitle: 'Fix login',
            createdAt: '',
            updatedAt: '',
          },
        }),
        '(no project)',
      ),
    ).toBe('Fix login · Portal #42');
  });
});
