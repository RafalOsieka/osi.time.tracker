import { describe, expect, it } from 'vitest';
import { taskNameFromComment } from '../../server/utils/task-name-from-comment';

describe('taskNameFromComment', () => {
  it('uses the trimmed comment as the task name', () => {
    expect(taskNameFromComment('  Fix invoice rounding  ')).toBe('Fix invoice rounding');
  });

  it.each([null, '   ', ''])('falls back to "empty" for the comment %j', (comment) => {
    expect(taskNameFromComment(comment)).toBe('empty');
  });
});
