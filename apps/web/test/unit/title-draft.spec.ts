import { describe, expect, it } from 'vitest';
import {
  commitTitleDraft,
  EMPTY_TITLE_DRAFT,
  isNewTaskTitle,
  nextTitleDraft,
  titleDraftOf,
} from '../../app/utils/title-draft';
import type { TitleDraft } from '../../app/utils/title-draft';

const helios = { id: 'p-helios', name: 'Helios', recentTrackedSeconds: 0 };
const nordwind = { id: 'p-nord', name: 'Nordwind', recentTrackedSeconds: 0 };
const projects = [helios, nordwind];
const fixLogin = { id: 'task-7', name: 'fix login', projectId: 'p-nord', projectName: 'Nordwind' };

function draft(fields: Partial<TitleDraft>): TitleDraft {
  return { ...EMPTY_TITLE_DRAFT, ...fields };
}

describe('titleDraftOf', () => {
  it('binds the entry title to its Task and puts its Project on the chip', () => {
    expect(
      titleDraftOf({
        taskId: 'task-1',
        taskName: 'fix login',
        projectId: 'p-helios',
        projectName: 'Helios',
      }),
    ).toEqual({
      text: 'fix login',
      task: { id: 'task-1', name: 'fix login' },
      project: { id: 'p-helios', name: 'Helios' },
      createdTitle: null,
    });
  });

  it('is empty for an untitled entry and for no entry', () => {
    const untitled = { taskId: null, taskName: null, projectId: null, projectName: null };
    expect(titleDraftOf(untitled)).toEqual(EMPTY_TITLE_DRAFT);
    expect(titleDraftOf(null)).toEqual(EMPTY_TITLE_DRAFT);
  });
});

describe('nextTitleDraft', () => {
  it('typing keeps the chip and unbinds a picked Task once the text differs from it', () => {
    const picked = nextTitleDraft(EMPTY_TITLE_DRAFT, { type: 'pickTask', task: fixLogin });

    expect(nextTitleDraft(picked, { type: 'type', text: 'fix login' }).task).toEqual({
      id: 'task-7',
      name: 'fix login',
    });
    expect(nextTitleDraft(picked, { type: 'type', text: 'fix login again' })).toEqual({
      text: 'fix login again',
      task: null,
      project: { id: 'p-nord', name: 'Nordwind' },
      createdTitle: null,
    });
  });

  it('picking a Task takes its name and its Project, or clears the chip when it has none', () => {
    const start = draft({ text: 'fix', project: { id: 'p-helios', name: 'Helios' } });

    expect(nextTitleDraft(start, { type: 'pickTask', task: fixLogin })).toEqual({
      text: 'fix login',
      task: { id: 'task-7', name: 'fix login' },
      project: { id: 'p-nord', name: 'Nordwind' },
      createdTitle: null,
    });
    const local = { ...fixLogin, projectId: null, projectName: null };
    expect(nextTitleDraft(start, { type: 'pickTask', task: local }).project).toBeNull();
  });

  it('picking a Project sets the chip, takes the text without the mention and unbinds the Task', () => {
    const picked = nextTitleDraft(EMPTY_TITLE_DRAFT, { type: 'pickTask', task: fixLogin });

    expect(
      nextTitleDraft(
        { ...picked, text: 'fix login @hel' },
        { type: 'pickProject', project: helios, text: 'fix login' },
      ),
    ).toEqual({
      text: 'fix login',
      task: null,
      project: { id: 'p-helios', name: 'Helios' },
      createdTitle: null,
    });
  });

  it('removing the chip clears the Project and unbinds the Task that brought it', () => {
    const picked = nextTitleDraft(EMPTY_TITLE_DRAFT, { type: 'pickTask', task: fixLogin });

    expect(nextTitleDraft(picked, { type: 'removeProject' })).toEqual({
      text: 'fix login',
      task: null,
      project: null,
      createdTitle: null,
    });
  });

  it('creating a Task keeps the chip and marks the title new until the text changes', () => {
    const typed = draft({ text: 'Sprint planning', project: { id: 'p-nord', name: 'Nordwind' } });
    const created = nextTitleDraft(typed, { type: 'create', projects });

    expect(created).toEqual({ ...typed, createdTitle: 'Sprint planning' });
    expect(isNewTaskTitle(typed)).toBe(false);
    expect(isNewTaskTitle(created)).toBe(true);
    expect(isNewTaskTitle(nextTitleDraft(created, { type: 'type', text: 'Sprint' }))).toBe(false);
    expect(
      isNewTaskTitle(
        nextTitleDraft(created, { type: 'pickProject', project: helios, text: 'Sprint planning' }),
      ),
    ).toBe(true);
  });

  it('creating a Task resolves a fully typed mention into the chip and unbinds a picked Task', () => {
    const picked = nextTitleDraft(EMPTY_TITLE_DRAFT, { type: 'pickTask', task: fixLogin });
    const typed = nextTitleDraft(picked, { type: 'type', text: 'review @helios' });

    expect(nextTitleDraft(typed, { type: 'create', projects })).toEqual({
      text: 'review',
      task: null,
      project: { id: 'p-helios', name: 'Helios' },
      createdTitle: 'review',
    });
  });

  it('a picked Task is never a new one, even under its created title', () => {
    const created = nextTitleDraft(draft({ text: 'fix login' }), { type: 'create', projects });

    expect(isNewTaskTitle(nextTitleDraft(created, { type: 'pickTask', task: fixLogin }))).toBe(
      false,
    );
  });
});

describe('commitTitleDraft', () => {
  const chip = { id: 'p-nord', name: 'Nordwind' };
  const bound = draft({
    text: 'fix login',
    task: { id: 'task-7', name: 'fix login' },
    project: chip,
  });

  describe('for a new entry (start a timer, create an entry)', () => {
    it('sends only the Task when a picked Task is still bound', () => {
      expect(commitTitleDraft(bound, 'new', projects).payload).toEqual({ taskId: 'task-7' });
      const spaced = { ...bound, text: '  fix login  ' };
      expect(commitTitleDraft(spaced, 'new', projects).payload).toEqual({ taskId: 'task-7' });
    });

    it("sends the trimmed title with the chip's Project, or leaves the Project out", () => {
      const titled = draft({ text: '  fix login  ', project: chip });
      expect(commitTitleDraft(titled, 'new', projects).payload).toEqual({
        title: 'fix login',
        projectId: 'p-nord',
      });
      expect(commitTitleDraft(draft({ text: 'fix login' }), 'new', projects).payload).toEqual({
        title: 'fix login',
      });
    });

    it('sends a null title without the chip for an untitled entry', () => {
      expect(commitTitleDraft(draft({ text: '  ', project: chip }), 'new', projects)).toEqual({
        payload: { title: null },
        draft: draft({ text: '  ', project: chip }),
      });
    });

    it('resolves a fully typed mention over the chip and shows it in the draft', () => {
      const typed = draft({ text: 'fix login @helios', project: chip });

      expect(commitTitleDraft(typed, 'new', projects)).toEqual({
        payload: { title: 'fix login', projectId: 'p-helios' },
        draft: { ...typed, text: 'fix login', project: { id: 'p-helios', name: 'Helios' } },
      });
    });

    it('keeps a partial mention literal', () => {
      const typed = draft({ text: 'fix login @hel' });
      expect(commitTitleDraft(typed, 'new', projects)).toEqual({
        payload: { title: 'fix login @hel' },
        draft: typed,
      });
    });

    it('sends a mention alone as an untitled entry', () => {
      expect(commitTitleDraft(draft({ text: '@helios' }), 'new', projects).payload).toEqual({
        title: null,
      });
    });
  });

  describe('for a rename of an existing entry', () => {
    it('sends only the Task when a picked Task is still bound', () => {
      expect(commitTitleDraft(bound, 'rename', projects).payload).toEqual({ taskId: 'task-7' });
    });

    it("sends the chip's Project explicitly, null once the chip is removed", () => {
      const titled = draft({ text: 'fix login', project: chip });
      expect(commitTitleDraft(titled, 'rename', projects).payload).toEqual({
        title: 'fix login',
        projectId: 'p-nord',
      });

      const removed = nextTitleDraft(bound, { type: 'removeProject' });
      expect(commitTitleDraft(removed, 'rename', projects).payload).toEqual({
        title: 'fix login',
        projectId: null,
      });
    });

    it('sends a null title and leaves the Project out when the title is cleared', () => {
      const cleared = nextTitleDraft(bound, { type: 'type', text: '' });
      expect(commitTitleDraft(cleared, 'rename', projects).payload).toEqual({ title: null });
    });

    it('moves the entry to the Project a fully typed mention names', () => {
      const typed = draft({ text: 'fix login @helios', project: chip });

      expect(commitTitleDraft(typed, 'rename', projects)).toEqual({
        payload: { title: 'fix login', projectId: 'p-helios' },
        draft: { ...typed, text: 'fix login', project: { id: 'p-helios', name: 'Helios' } },
      });
    });
  });
});
