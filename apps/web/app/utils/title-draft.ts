import type { TaskDto } from '../../shared/types/task';
import type { TimeEntryDto } from '../../shared/types/time-entry';
import { resolveTypedMention } from './title-mention';
import type { MentionProject, TitleProject, TitleTask } from './title-mention';

/**
 * Title draft: what the title field of the top-bar timer and the add-entry dialog holds between
 * keystrokes, and the rules that turn it into a request. `TaskTitleInput` feeds it events;
 * `commitTitleDraft` gives its callers the payload to start, create or rename a Time entry.
 */
export interface TitleDraft {
  /** The text as typed, a picked mention token already removed. */
  readonly text: string;
  /** From a picked Task, a picked or typed Project mention, or the edited entry. */
  readonly project: TitleProject | null;
  /** A picked Task, bound to the text while the text still reads its name. */
  readonly task: TitleTask | null;
  /** The title the create-new-task option committed, for the "new Task" cue. */
  readonly createdTitle: string | null;
}

export const EMPTY_TITLE_DRAFT: TitleDraft = {
  text: '',
  project: null,
  task: null,
  createdTitle: null,
};

/** A Project the title can mention by name. */
export type TitleMentionProject = TitleProject & MentionProject;

export type TitleDraftEvent =
  | { type: 'type'; text: string }
  | { type: 'pickTask'; task: Pick<TaskDto, 'id' | 'name' | 'projectId' | 'projectName'> }
  /** `text` is the title without the mention token the Project was picked from. */
  | { type: 'pickProject'; project: TitleProject; text: string }
  | { type: 'removeProject' }
  | { type: 'create'; projects: ReadonlyArray<TitleMentionProject> };

/** The draft of an existing Time entry: its Task bound to its title, its Project on the chip. */
export function titleDraftOf(
  entry: Pick<TimeEntryDto, 'taskId' | 'taskName' | 'projectId' | 'projectName'> | null,
): TitleDraft {
  if (!entry) {
    return EMPTY_TITLE_DRAFT;
  }
  const { taskId, taskName, projectId, projectName } = entry;
  return {
    text: taskName ?? '',
    task: taskId && taskName ? { id: taskId, name: taskName } : null,
    project: projectId && projectName ? { id: projectId, name: projectName } : null,
    createdTitle: null,
  };
}

function chip(project: TitleProject): TitleProject {
  return { id: project.id, name: project.name };
}

export function nextTitleDraft(draft: TitleDraft, event: TitleDraftEvent): TitleDraft {
  switch (event.type) {
    case 'type':
      return {
        ...draft,
        text: event.text,
        task: draft.task?.name === event.text ? draft.task : null,
      };
    case 'pickTask': {
      const { id, name, projectId, projectName } = event.task;
      return {
        ...draft,
        text: name,
        task: { id, name },
        project: projectId && projectName ? { id: projectId, name: projectName } : null,
      };
    }
    case 'pickProject':
      return { ...draft, text: event.text, task: null, project: chip(event.project) };
    case 'removeProject':
      // A picked Task brought its Project; without the chip the text stands on its own.
      return { ...draft, task: null, project: null };
    case 'create': {
      const resolved = resolveTypedMention(draft.text, event.projects);
      const text = resolved?.title ?? draft.text;
      return {
        text,
        task: null,
        project: resolved ? chip(resolved.project) : draft.project,
        createdTitle: text,
      };
    }
  }
}

/**
 * Whether the text is a title from the create-new-task option. It reflects the user's choice,
 * not server state: a same-named Task may still be matched.
 */
export function isNewTaskTitle(draft: TitleDraft): boolean {
  return !draft.task && draft.createdTitle !== null && draft.createdTitle === draft.text;
}

/** The title fields of a new Time entry (`POST /api/time-entries`), started or created. */
export type NewEntryTitle = { taskId: string } | { title: string | null; projectId?: string };

/**
 * The title fields of a retitle (`PATCH /api/time-entries/[id]`). The Project is sent explicitly,
 * `null` for none; an untitled entry leaves it out, since a Project belongs to a Task.
 */
export type EntryRename =
  | { taskId: string }
  | { title: string; projectId: string | null }
  | { title: null };

/** The payload of each commit mode: a new entry (start a timer, create an entry) or a rename. */
export interface TitleDraftPayloads {
  new: NewEntryTitle;
  rename: EntryRename;
}

export type TitleDraftCommitMode = keyof TitleDraftPayloads;

/** The draft after a commit, and the payload of the request that carries it. */
export interface TitleDraftCommit<M extends TitleDraftCommitMode> {
  draft: TitleDraft;
  payload: TitleDraftPayloads[M];
}

/** The draft's title once a fully typed mention is resolved: free text, or the bound Task. */
type ResolvedTitle = { taskId: string } | { title: string; project: TitleProject | null };

type PayloadBuilders = {
  [M in TitleDraftCommitMode]: (title: ResolvedTitle) => TitleDraftPayloads[M];
};

const payloads: PayloadBuilders = {
  new: (resolved) => {
    if ('taskId' in resolved) {
      return { taskId: resolved.taskId };
    }
    if (!resolved.title) {
      return { title: null };
    }
    return resolved.project
      ? { title: resolved.title, projectId: resolved.project.id }
      : { title: resolved.title };
  },
  rename: (resolved) => {
    if ('taskId' in resolved) {
      return { taskId: resolved.taskId };
    }
    if (!resolved.title) {
      return { title: null };
    }
    return { title: resolved.title, projectId: resolved.project?.id ?? null };
  },
};

/**
 * Commits the draft: an unedited picked Task is sent alone; otherwise the trimmed title goes with
 * the chip's Project, or with the Project a fully typed `@mention` names, which also moves into
 * the returned draft (the mention leaves the text, its Project takes the chip).
 */
export function commitTitleDraft<M extends TitleDraftCommitMode>(
  draft: TitleDraft,
  mode: M,
  projects: ReadonlyArray<TitleMentionProject>,
): TitleDraftCommit<M> {
  const text = draft.text.trim();
  if (draft.task && draft.task.name === text) {
    return { draft, payload: payloads[mode]({ taskId: draft.task.id }) };
  }
  const typed = resolveTypedMention(text, projects);
  if (!typed) {
    return { draft, payload: payloads[mode]({ title: text, project: draft.project }) };
  }
  const project = chip(typed.project);
  return {
    draft: { ...draft, text: typed.title, project },
    payload: payloads[mode]({ title: typed.title, project }),
  };
}
