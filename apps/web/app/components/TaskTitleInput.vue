<script setup lang="ts">
import type { ModelRef } from 'vue';
import {
  findMentionAtCaret,
  rankMentionProjects,
  removeMention,
  resolveTypedMention,
  type TitleProject,
  type TitleTask,
} from '../utils/title-mention';

/**
 * Time-entry title autocomplete shared by the top-bar timer and the add-entry
 * dialog: task suggestions, the create-new-task row, `@project` mentions
 * and the project chip. Callers own the commit
 * (start / PATCH / POST) and call `resolveCommit()` to learn what to send;
 * `openProjectList()` opens the mention's Project list without an "@".
 *
 * Extra attributes (`id`, `aria-label`, `data-testid`, `class`) go to the
 * underlying `UInputMenu`.
 */
defineOptions({ inheritAttrs: false });

const {
  eager = false,
  placeholder = undefined,
  disabled = false,
  bare = false,
  chipTestid,
  strong = false,
} = defineProps<{
  /** Load the mention project list on mount instead of on first focus. */
  eager?: boolean;
  placeholder?: string;
  disabled?: boolean;
  /**
   * The top-bar timer's form: no outline or dropdown chevron of its own (the caller frames the
   * field), and the Project chip after the text rather than before it.
   */
  bare?: boolean;
  /** Prefix for the chip's test ids: `${chipTestid}-chip` and `${chipTestid}-chip-remove`. */
  chipTestid: string;
  /** The bare field's text in medium weight, its sizing copy too (the top bar's running Task). */
  strong?: boolean;
}>();

/**
 * A parent-controlled model only updates after the parent re-renders, but UInputMenu fires
 * an item's onSelect, its model update, and a following blur back to back. Mirror the model
 * locally so reads right after a write (and `resolveCommit()`) see the new value.
 */
function useLocalModel<T>(model: ModelRef<T>) {
  const local = shallowRef(model.value);
  watch(model, (value) => {
    local.value = value;
  });
  return computed({
    get: () => local.value,
    set: (value: T) => {
      local.value = value;
      model.value = value;
    },
  });
}

/** The live title text, with a picked mention token already removed. */
const textModel = defineModel<string>('text', { default: '' });
/** Project chip: set by a pick, a typed mention or a picked suggestion. */
const projectModel = defineModel<TitleProject | null>('project', { default: null });
/** Suggestion bound to the text by identity; cleared as soon as the text is edited. */
const taskModel = defineModel<TitleTask | null>('task', { default: null });
const text = useLocalModel(textModel);
const project = useLocalModel(projectModel);
const task = useLocalModel(taskModel);

const emit = defineEmits<{
  /** A project was picked from the mention list; `strippedText` is the new title text. */
  pickProject: [project: TitleProject, strippedText: string];
  removeProject: [];
  /** A task suggestion was committed as the model value. */
  pickTask: [task: TitleTask];
  blur: [];
  /** Enter was pressed while the overlay is closed. */
  enter: [];
  /** The focus entered or left the field and its chip (`focusWithin`). */
  focusWithin: [focused: boolean];
}>();

const { t } = useI18n();
const { suggestions, search: searchSuggestions } = useTaskSuggestions();
const { projects: mentionProjects, load: loadMentionProjects } = useMentionProjects();

const overlayOpen = ref(false);
const caret = ref(0);
const menuRef = useTemplateRef('menuRef');

onMounted(() => {
  if (eager) void loadMentionProjects();
});

function syncCaret() {
  caret.value = menuRef.value?.inputRef?.selectionStart ?? text.value.length;
}

/**
 * The Project list opened without an "@" (`openProjectList`), for a touch keyboard that keeps
 * "@" on a second layer. It lasts until the overlay closes or the text changes.
 */
const projectListRequested = shallowRef(false);
watch(overlayOpen, (open) => {
  if (!open) projectListRequested.value = false;
});

watch([text, () => project.value?.id], ([query, projectId]) => {
  projectListRequested.value = false;
  syncCaret();
  searchSuggestions(query, projectId);
  // Editing the text after a pick unbinds the suggestion.
  if (task.value && query !== task.value.name) {
    task.value = null;
  }
});

/**
 * Mention token under the caret, when it matches at least one project; a requested Project list is
 * an empty mention after the whole text.
 */
const mention = computed(() => {
  if (projectListRequested.value) {
    const projects = rankMentionProjects(mentionProjects.value, '');
    return projects.length > 0 ? { projects, textWithoutToken: text.value } : null;
  }
  const token = findMentionAtCaret(text.value, Math.min(caret.value, text.value.length));
  if (!token) return null;
  const projects = rankMentionProjects(mentionProjects.value, token.query);
  if (projects.length === 0) return null;
  return {
    projects,
    textWithoutToken: removeMention(text.value, token.start, token.end),
  };
});

/** A fully typed `@Project name` that would resolve on commit. */
const typedResolution = computed(() => resolveTypedMention(text.value, mentionProjects.value));

function onSelectProject(picked: TitleProject) {
  const stripped = mention.value?.textWithoutToken ?? '';
  project.value = { id: picked.id, name: picked.name };
  task.value = null;
  text.value = stripped;
  emit('pickProject', picked, stripped);
}

/**
 * Menu items use a string `name` as the model value (autocomplete mode
 * stringifies objects to "[object Object]"). `onSelect` captures the
 * concrete task before the model update lands.
 */
const menuItems = computed(() =>
  buildTaskTitleMenuItems({
    suggestions: suggestions.value,
    // The create row previews a typed mention's resolution: title and project.
    searchText: typedResolution.value?.title ?? text.value,
    noProjectLabel: t('timer.noTask'),
    createOptionLabel: (typed) => t('timer.createOption', { title: typed }),
    createProjectName: (typedResolution.value?.project ?? project.value)?.name,
    createOptionLabelWithProject: (typed, projectName) =>
      t('timer.createOptionInProject', { title: typed, project: projectName }),
    mention: mention.value
      ? {
          projects: mention.value.projects,
          textWithoutToken: mention.value.textWithoutToken,
          groupLabel: t('timer.mention.projectsLabel'),
          onSelectProject,
        }
      : undefined,
    onSelectTask: (picked) => {
      task.value = { id: picked.id, name: picked.name };
      project.value =
        picked.projectId && picked.projectName
          ? { id: picked.projectId, name: picked.projectName }
          : null;
      text.value = picked.name;
    },
    onSelectCreate: (typed) => {
      // Clear any previously captured task identity so the commit is freeform.
      task.value = null;
      if (typedResolution.value) {
        project.value = {
          id: typedResolution.value.project.id,
          name: typedResolution.value.project.name,
        };
      }
      text.value = typed;
      createdTitle.value = typed;
      overlayOpen.value = false;
    },
  }),
);

/** The title the create-new-task option committed; it stays "new" until the text changes. */
const createdTitle = ref<string | null>(null);
/**
 * Whether the text is a title from the create-new-task option, for a "new Task" cue.
 * It reflects the user's choice, not server state: a same-named Task may still be matched.
 */
const isNewTask = computed(
  () => !task.value && !!createdTitle.value && createdTitle.value === text.value,
);
/** Read-only for callers: mirrors `isNewTask` so a form can show a "new Task" cue. */
const newTaskModel = defineModel<boolean>('newTask', { default: false });
watch(isNewTask, (value) => (newTaskModel.value = value), { immediate: true });

function onModelUpdate(value: string | null | undefined) {
  const next = value ?? '';
  // Selection path: the item's onSelect already stashed the task for this name.
  const bound = task.value;
  if (bound && bound.name === next) {
    task.value = bound;
    text.value = next;
    emit('pickTask', bound);
    return;
  }
  task.value = null;
  text.value = next;
}

function onSearchTerm(value: string | null | undefined) {
  text.value = value ?? '';
}

function onEnter() {
  if (overlayOpen.value) return;
  emit('enter');
}

function removeChip() {
  project.value = null;
  emit('removeProject');
}

/**
 * The bare field's padding matches its sizing copy (`ps-2.5 pe-1`, no room for the hidden chevron),
 * and the copy repeats the input's type size (16px, 14px from `md`), so with the chip's 2px the
 * chip's "·" lands 6px after the last letter, the 6px it keeps before the Project, as the tables'
 * padded " · "; the overlay keeps a usable width however short the title is. A title with no
 * room left ends in an ellipsis at rest rather than a glyph cut in half. On a phone, while the
 * Project shows beside it (`phoneChipShown`), the field ends 8px before the Project's "·", so a
 * Task cut short while it is edited never touches the separator.
 */
const bareUi = computed(() => ({
  trailing: 'hidden',
  base: `w-full pe-1 text-ellipsis max-sm:ps-1 ${phoneChipShown.value ? 'max-sm:pe-2' : ''} ${strong ? 'font-medium' : ''}`,
  content: 'min-w-80',
}));

/**
 * Whether the focus is in the field or its chip: below `sm` the top bar's Project chip shows only
 * then (while the Task is edited or an "@" mention picks a Project), so at rest the phone's pill is
 * the Task alone. Emitted, so the top bar gives the chip the elapsed time's room meanwhile.
 */
const root = useTemplateRef<HTMLElement>('root');
const focusWithin = shallowRef(false);
watch(focusWithin, (focused) => emit('focusWithin', focused));
/** The top bar's Project chip shows on a phone: the focus is in the field and a Project is set. */
const phoneChipShown = computed(() => bare && focusWithin.value && !!project.value);

/**
 * The phone's focused pill shares its text room, the Task a little ahead. The chip takes at most
 * 45% of what the field's 12px of padding, its "·" (about 10px), its 44px remove lane and the
 * spacer's 4px leave (`0.45 * (100% - 70px)` plus its 54px of fixed parts), and the Task's field
 * takes the rest (55% when both are cut), so the Project always ends one remove lane and 8px (the
 * spacer and the pill's gap) before Stop's target, and a short Project leaves its room to the Task.
 */
const PHONE_CHIP = {
  field: 'max-sm:flex-1',
  chip: 'max-sm:ms-0 max-sm:max-w-[calc(45%+1.40625rem)] max-sm:shrink-0',
  spacer: 'max-sm:w-1 max-sm:min-w-0 max-sm:flex-none',
};

function onFocusOut(event: FocusEvent) {
  const next = event.relatedTarget;
  focusWithin.value = next instanceof Node && !!root.value?.contains(next);
}

/** The free space after a bare field's text and chip still belongs to the field. */
function focusInput() {
  menuRef.value?.inputRef?.focus();
}

/** Opens the Project list an "@" opens, without typing one; picking keeps the title as it is. */
async function openProjectList() {
  if (mentionProjects.value.length === 0) await loadMentionProjects();
  projectListRequested.value = true;
  focusInput();
  overlayOpen.value = true;
}

export interface TitleCommit {
  /** Trimmed title with a resolved typed mention removed; empty for an untitled entry. */
  title: string;
  /** Chip or resolved project; `undefined` for a bound task or an untitled entry. */
  projectId: string | undefined;
  /** Bound suggestion, sent instead of title + project. */
  taskId: string | null;
  /** Project a typed mention resolved to, when it did. */
  resolved: TitleProject | null;
}

/** What to send when committing the current text. */
function resolveCommit(): TitleCommit {
  let title = text.value.trim();
  const bound = task.value && task.value.name === title ? task.value : null;
  if (bound) {
    return { title, projectId: undefined, taskId: bound.id, resolved: null };
  }
  let projectId = project.value?.id;
  let resolved: TitleProject | null = null;
  const typed = resolveTypedMention(title, mentionProjects.value);
  if (typed) {
    title = typed.title;
    projectId = typed.project.id;
    resolved = { id: typed.project.id, name: typed.project.name };
  }
  // A project belongs to a task, so an untitled entry cannot carry one.
  if (!title) projectId = undefined;
  return { title, projectId, taskId: null, resolved };
}

defineExpose({ resolveCommit, openProjectList });
</script>

<template>
  <!--
    With a chip the wrapper draws the input's outline and the inner input drops its own,
    so the chip is ordinary flow content: no widths to guess or measure, nothing shifts.
  -->
  <div
    ref="root"
    class="flex min-w-0 flex-1 items-center self-stretch"
    :class="
      project &&
      !bare &&
      'rounded-md bg-default ring ring-inset ring-accented focus-within:ring-2 focus-within:ring-primary'
    "
    @focusin="focusWithin = true"
    @focusout="onFocusOut"
  >
    <TaskProjectChip
      v-if="project && !bare"
      class="ms-2.5"
      :name="project.name"
      :testid="chipTestid"
      @remove="removeChip"
    />
    <!--
      The top-bar timer reads "Task, then its Project": the bare field hugs its text (an invisible
      copy of the text sizes the shared grid cell, shrinking when space runs out), so the chip
      sits right after the title, and the free space after both still focuses the field. The
      menu's root is `w-0 min-w-full` so only the copy sizes the cell: the input's default width
      (about 20 characters) would otherwise hold the track open after a short title.
    -->
    <div
      :class="
        bare
          ? ['grid min-w-0 grid-cols-[minmax(0,auto)]', phoneChipShown && PHONE_CHIP.field]
          : 'contents'
      "
    >
      <span
        v-if="bare"
        class="invisible col-start-1 row-start-1 min-w-12 overflow-hidden ps-2.5 pe-1 max-sm:ps-1 text-base/5 whitespace-pre md:text-sm/5"
        :class="[strong && 'font-medium', phoneChipShown && 'max-sm:pe-2']"
        aria-hidden="true"
      >
        {{ text || placeholder }}
      </span>
      <UInputMenu
        v-bind="$attrs"
        ref="menuRef"
        v-model:open="overlayOpen"
        :model-value="text"
        :search-term="text"
        :items="menuItems"
        value-key="name"
        label-key="label"
        :variant="project || bare ? 'none' : 'outline'"
        :disabled="disabled"
        :placeholder="placeholder"
        mode="autocomplete"
        ignore-filter
        :class="bare ? 'col-start-1 row-start-1 w-0 min-w-full' : 'min-w-0 flex-1'"
        :ui="bare ? bareUi : undefined"
        @update:model-value="onModelUpdate"
        @update:search-term="onSearchTerm"
        @focus="loadMentionProjects"
        @blur="emit('blur')"
        @keydown.enter="onEnter"
        @keyup="syncCaret"
        @click="syncCaret"
      />
    </div>
    <!-- When the bar is short of room the Project truncates before the Task does. On a phone it
         shows only while the focus is in the field (`focusWithin`), then the Task and the
         Project share the text room (`PHONE_CHIP`), its name ending in an ellipsis, and its
         remove target stays 8px clear of Stop. -->
    <TaskProjectChip
      v-if="project && bare"
      class="ms-0.5 min-w-0 shrink-1000"
      :class="phoneChipShown ? PHONE_CHIP.chip : 'max-sm:hidden'"
      plain
      :name="project.name"
      :testid="chipTestid"
      @remove="removeChip"
    />
    <div
      v-if="bare"
      class="min-w-4 flex-1 self-stretch cursor-text"
      :class="phoneChipShown ? PHONE_CHIP.spacer : 'max-sm:min-w-0'"
      aria-hidden="true"
      @click="focusInput"
    />
  </div>
</template>
