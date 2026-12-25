import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime';
import { ref } from 'vue';
import TaskTitleInput from '../../app/components/TaskTitleInput.vue';
import { EMPTY_TITLE_DRAFT } from '../../app/utils/title-draft';
import type { TitleDraft } from '../../app/utils/title-draft';
import { emitFrom } from '../support/emit-from';

/** Matches `SUGGESTION_DEBOUNCE_MS` in `use-task-suggestions.ts`. */
const SUGGESTION_DEBOUNCE_MS = 200;

async function settleSuggestions() {
  await vi.advanceTimersByTimeAsync(SUGGESTION_DEBOUNCE_MS);
  await flushPromises();
}

const fetchMock = vi.hoisted(() => vi.fn());

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>();
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) };
});

mockNuxtImport('$fetch', () => fetchMock);

type MenuRow = {
  id: string;
  name: string;
  label: string;
  type?: string;
  onSelect: () => void;
};

const InputMenuStub = {
  inheritAttrs: false,
  template: `
    <div>
      <input
        v-bind="$attrs"
        :value="modelValue"
        @input="$emit('update:modelValue', $event.target.value); $emit('update:searchTerm', $event.target.value)"
        @focus="$emit('focus')"
        @blur="$emit('blur')"
        @keydown.enter="$emit('keydown', $event)"
      />
      <slot name="leading" />
    </div>
  `,
  props: ['modelValue', 'searchTerm', 'items', 'disabled', 'placeholder', 'mode', 'open', 'ui'],
  emits: ['update:modelValue', 'update:searchTerm', 'update:open', 'focus', 'blur', 'keydown'],
};
const ButtonStub = {
  template:
    '<button :data-testid="$attrs[\'data-testid\']" :aria-label="$attrs[\'aria-label\']" @click="$emit(\'click\')" />',
  emits: ['click'],
};

const helios = {
  id: 'p-helios',
  name: 'Helios',
  trackerId: null,
  trackerName: 'Acme',
  remoteProjectId: null,
  remoteProjectTitle: null,
  recentTrackedSeconds: 100,
  createdAt: '',
};
const nordwind = { ...helios, id: 'p-nord', name: 'Nordwind', trackerName: null };
const suggestion = {
  id: 'task-7',
  name: 'fix login',
  projectId: 'p-nord',
  projectName: 'Nordwind',
  createdAt: '',
};

/** Mounts the input with its draft held in a ref, like a real caller. */
async function mountInput(tasks: Array<unknown> = [], projects = [helios, nordwind]) {
  fetchMock.mockImplementation(async (path: string) =>
    path === '/api/projects' ? projects : tasks,
  );
  const draft = ref<TitleDraft>(EMPTY_TITLE_DRAFT);
  const events = {
    pickProject: vi.fn(),
    removeProject: vi.fn(),
    pickTask: vi.fn(),
    blur: vi.fn(),
    enter: vi.fn(),
  };
  const wrapper = await mountSuspended(TaskTitleInput, {
    props: {
      chipTestid: 'chip',
      modelValue: draft.value,
      'onUpdate:modelValue': (value: TitleDraft) => (draft.value = value),
      onPickProject: events.pickProject,
      onRemoveProject: events.removeProject,
      onPickTask: events.pickTask,
      onBlur: events.blur,
      onEnter: events.enter,
    },
    global: { stubs: { UInputMenu: InputMenuStub, UButton: ButtonStub } },
  });
  // Keep the prop in sync with the ref the way a parent's v-model would.
  const sync = async () => {
    await wrapper.setProps({ modelValue: draft.value });
    await flushPromises();
  };
  const setDraft = async (fields: Partial<TitleDraft>) => {
    draft.value = { ...EMPTY_TITLE_DRAFT, ...fields };
    await sync();
  };
  const menu = wrapper.findComponent(InputMenuStub);
  await emitFrom(menu, 'focus');
  await flushPromises();
  // SAFETY: the stubbed menu receives the items built by buildTaskTitleMenuItems.
  const rows = () => menu.props('items') as Array<MenuRow>;
  const type = async (value: string) => {
    await wrapper.find('input').setValue(value);
    await sync();
  };
  /** Picks a row the way UInputMenu does: the row's onSelect, then the model update. */
  const pick = async (row: MenuRow) => {
    row.onSelect();
    await emitFrom(menu, 'update:modelValue', row.name);
    await sync();
  };
  return { wrapper, menu, rows, type, pick, sync, setDraft, draft, events };
}

describe('TaskTitleInput', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('switches to project mode for @, shows tracker context, and falls back when nothing matches', async () => {
    const { rows, type } = await mountInput();

    await type('fix login @hel');
    expect(rows().map((r) => r.label)).toEqual(['timer.mention.projectsLabel', 'Helios · Acme']);
    expect(rows()[1]?.name).toBe('fix login');
    expect(rows().some((r) => r.id === '__create_new_task__')).toBe(false);

    await type('fix login @zzz');
    expect(rows().some((r) => r.id === '__create_new_task__')).toBe(true);
    expect(rows().some((r) => r.type === 'label')).toBe(false);

    await type('mail jan@firma.pl');
    expect(rows().some((r) => r.type === 'label')).toBe(false);
  });

  it('picking a project strips the token, sets the chip and reports it', async () => {
    const { wrapper, rows, type, pick, draft, events } = await mountInput();

    await type('fix login @hel');
    await pick(rows()[1]!);

    expect(draft.value).toMatchObject({
      text: 'fix login',
      project: { id: 'p-helios', name: 'Helios' },
    });
    expect(events.pickProject).toHaveBeenCalledTimes(1);
    expect(wrapper.find('[data-testid="chip-chip"]').text()).toContain('Helios');
  });

  it('removing the chip clears the project and reports it', async () => {
    const { wrapper, setDraft, draft, events } = await mountInput();
    await setDraft({ text: 'fix', project: { id: 'p-helios', name: 'Helios' } });

    const remove = wrapper.find('[data-testid="chip-chip-remove"]');
    expect(remove.attributes('aria-label')).toBe('timer.mention.removeProject');
    await remove.trigger('click');

    expect(draft.value.project).toBeNull();
    expect(events.removeProject).toHaveBeenCalledTimes(1);
  });

  it('restricts suggestions to the chip project and names it in the create row', async () => {
    const { rows, type, setDraft } = await mountInput();
    await setDraft({ project: { id: 'p-helios', name: 'Helios' } });
    fetchMock.mockClear();

    await type('fix');
    await settleSuggestions();

    expect(fetchMock).toHaveBeenCalledWith('/api/tasks', {
      query: { search: 'fix', projectId: 'p-helios' },
    });
    expect(rows()[0]?.label).toBe('timer.createOptionInProject');
  });

  it('picking a suggestion binds it with its project and reports it', async () => {
    const { rows, type, pick, draft, events } = await mountInput([suggestion]);

    await type('fix');
    await settleSuggestions();
    await pick(rows().find((r) => r.id === 'task-7')!);

    expect(draft.value).toMatchObject({
      text: 'fix login',
      task: { id: 'task-7', name: 'fix login' },
      project: { id: 'p-nord', name: 'Nordwind' },
    });
    expect(events.pickTask).toHaveBeenCalledTimes(1);
  });

  it('the create option marks the title created and closes the overlay', async () => {
    const { menu, rows, type, sync, draft } = await mountInput([suggestion]);

    await type('Sprint planning');
    await settleSuggestions();
    await emitFrom(menu, 'update:open', true);
    rows()[0]?.onSelect();
    await sync();

    expect(draft.value).toMatchObject({ text: 'Sprint planning', createdTitle: 'Sprint planning' });
    expect(menu.props('open')).toBe(false);
  });

  it('opens the project list without an @ and keeps the title after a pick', async () => {
    const { wrapper, menu, rows, type, pick, draft } = await mountInput();

    await type('Sprint planning');
    await wrapper.vm.openProjectList();
    await flushPromises();
    expect(menu.props('open')).toBe(true);
    expect(rows().map((r) => r.label)).toEqual([
      'timer.mention.projectsLabel',
      'Helios · Acme',
      'Nordwind',
    ]);

    await pick(rows()[2]!);
    expect(draft.value).toMatchObject({
      text: 'Sprint planning',
      project: { id: 'p-nord', name: 'Nordwind' },
    });
  });

  it('only emits enter when the overlay is closed', async () => {
    const { wrapper, menu, events } = await mountInput();
    const input = wrapper.find('input');

    await emitFrom(menu, 'update:open', true);
    await input.trigger('keydown.enter');
    expect(events.enter).not.toHaveBeenCalled();

    await emitFrom(menu, 'update:open', false);
    await input.trigger('keydown.enter');
    expect(events.enter).toHaveBeenCalledTimes(1);
  });

  it('keeps @ literal when the project list fails to load', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    const wrapper = await mountSuspended(TaskTitleInput, {
      props: { chipTestid: 'chip', modelValue: EMPTY_TITLE_DRAFT },
      global: { stubs: { UInputMenu: InputMenuStub, UButton: ButtonStub } },
    });
    const menu = wrapper.findComponent(InputMenuStub);
    await emitFrom(menu, 'focus');
    await flushPromises();
    await wrapper.find('input').setValue('fix @helios');
    await flushPromises();

    // SAFETY: the stubbed menu receives the items built by buildTaskTitleMenuItems.
    const rows = menu.props('items') as Array<MenuRow>;
    expect(rows.some((r) => r.type === 'label')).toBe(false);
  });

  it('commits with the loaded projects, so a typed mention resolves into the draft', async () => {
    const { wrapper, type, draft } = await mountInput();
    await type('fix login @helios');

    expect(wrapper.vm.commit('new')).toEqual({ title: 'fix login', projectId: 'p-helios' });
    expect(draft.value).toMatchObject({
      text: 'fix login',
      project: { id: 'p-helios', name: 'Helios' },
    });
  });
});
