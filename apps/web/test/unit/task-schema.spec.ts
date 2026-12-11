import { describe, expect, it } from 'vitest';
import {
  updateTaskSchema,
  listTasksQuerySchema,
  TASK_NAME_MAX_LENGTH,
  TASK_LIST_DEFAULT_LIMIT,
  TASK_LIST_MAX_LIMIT,
} from '../../shared/types/task';
import { mapZodError } from '../../server/utils/zod-error';

const validProjectId = '018f2f8a-1234-7abc-8def-123456789abc';

describe('updateTaskSchema', () => {
  it('parses valid body, trims whitespace, and strips unknown keys', () => {
    const input = {
      name: '  Fix the bug  ',
      projectId: validProjectId,
      extraKey: 'should-be-removed',
    };
    const result = updateTaskSchema.parse(input);
    expect(result).toEqual({
      name: 'Fix the bug',
      projectId: validProjectId,
    });
    expect('extraKey' in result).toBe(false);
  });

  it.each([
    { name: '', messageKey: 'error.taskNameRequired', params: { min: 1 } },
    { name: '   ', messageKey: 'error.taskNameRequired', params: { min: 1 } },
    {
      name: 'a'.repeat(TASK_NAME_MAX_LENGTH + 1),
      messageKey: 'error.taskNameTooLong',
      params: { max: TASK_NAME_MAX_LENGTH },
    },
  ])('maps the name "$name" to $messageKey', ({ name, messageKey, params }) => {
    const result = updateTaskSchema.safeParse({ name });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(mapZodError(result.error)).toEqual({ messageKey, params });
    }
  });

  it('maps missing name to error.taskNameRequired via mapZodError', () => {
    const result = updateTaskSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      const mapped = mapZodError(result.error);
      expect(mapped).toEqual({
        messageKey: 'error.taskNameRequired',
        params: { expected: 'string' },
      });
      expect(mapped.params).not.toHaveProperty('received');
    }
  });

  it('maps an invalid projectId to error.taskProjectInvalid via mapZodError', () => {
    const result = updateTaskSchema.safeParse({ name: 'Valid Name', projectId: 'not-a-uuid' });
    expect(result.success).toBe(false);
    if (!result.success) {
      const mapped = mapZodError(result.error);
      expect(mapped).toEqual({ messageKey: 'error.taskProjectInvalid' });
    }
  });
});

describe('listTasksQuerySchema', () => {
  it('accepts an empty query and applies the default limit', () => {
    expect(listTasksQuerySchema.parse({})).toEqual({ limit: TASK_LIST_DEFAULT_LIMIT });
  });

  it('trims search and treats blank search as absent', () => {
    expect(listTasksQuerySchema.parse({ search: '  fix  ' }).search).toBe('fix');
    expect(listTasksQuerySchema.parse({ search: '' }).search).toBeUndefined();
    expect(listTasksQuerySchema.parse({ search: '   ' }).search).toBeUndefined();
  });

  it('coerces a query-string limit', () => {
    expect(listTasksQuerySchema.parse({ limit: '5' }).limit).toBe(5);
  });

  it.each(['0', 'abc', String(TASK_LIST_MAX_LIMIT + 1), '1.5', '-1'])(
    'maps the limit %s to error.taskLimitInvalid',
    (limit) => {
      const result = listTasksQuerySchema.safeParse({ limit });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(mapZodError(result.error).messageKey).toBe('error.taskLimitInvalid');
      }
    },
  );
});
