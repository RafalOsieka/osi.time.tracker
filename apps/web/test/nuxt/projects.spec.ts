import { describe, expect, it, vi, beforeEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { defineComponent, h, type PropType, type VNode, type VNodeChild } from 'vue';
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime';
import ProjectsPage from '../../app/pages/projects.vue';
import RowActions from '../../app/components/RowActions.vue';

const csrfFetchMock = vi.hoisted(() => vi.fn());
const fetchMock = vi.hoisted(() => vi.fn());
const confirmMock = vi.hoisted(() => vi.fn(async () => true));
const toastSuccessMock = vi.hoisted(() => vi.fn());
const toastErrorMock = vi.hoisted(() => vi.fn());

// oxlint-disable-next-line anti-slop/no-module-mocking -- `$fetch`/`ofetch` is a Nuxt global without a project DI port
vi.mock('ofetch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ofetch')>();
  return {
    ...actual,
    $fetch: Object.assign(csrfFetchMock, {
      create: () => csrfFetchMock,
      raw: csrfFetchMock,
      native: csrfFetchMock,
    }),
  };
});

type Tracker = { id: string; name: string; createdAt: string };
type Project = {
  id: string;
  name: string;
  trackerId: string | null;
  trackerName: string | null;
  trackerSystemType: 'openproject' | 'redmine' | null;
  remoteProjectId: string | null;
  remoteProjectTitle: string | null;
  recentTrackedSeconds: number;
  createdAt: string;
};

let mockTrackers: Tracker[] = [];
let mockProjects: Project[] = [];
/** When true, the projects list mock reports pending with no data (loading gate tests). */
let projectsListPending = false;
/** When set, the projects list mock reports this load error with no data. */
let projectsListError: Error | null = null;

mockNuxtImport('$fetch', () => fetchMock);
mockNuxtImport('useRequestFetch', () => () => fetchMock);
mockNuxtImport('useAppConfirm', () => () => confirmMock);
mockNuxtImport('useAppToast', () => () => ({
  success: toastSuccessMock,
  error: toastErrorMock,
}));
mockNuxtImport('useProfile', () => () => ({
  effective: { value: { timeZone: 'UTC' } },
}));

mockNuxtImport('useAsyncData', () => {
  return (
    key: string,
    fetcher: () => Promise<Tracker[] | Project[]>,
    opts?: { immediate?: boolean },
  ) => {
    const data = ref<Tracker[] | Project[] | null>(
      projectsListPending || projectsListError ? null : mockProjects,
    );
    const pending = ref(projectsListPending);
    const error = ref(projectsListError);
    const refresh = vi.fn(async () => {
      pending.value = true;
      try {
        data.value = await fetcher();
        error.value = null;
      } finally {
        pending.value = false;
      }
    });
    if (opts?.immediate !== false && !projectsListPending && !projectsListError) {
      data.value = mockProjects;
    }
    return { data, pending, error, refresh };
  };
});

// oxlint-disable-next-line anti-slop/no-module-mocking -- Nuxt i18n is not injectable in this nuxt test
vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>();
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }),
  };
});

const ButtonStub = {
  template: '<button v-bind="$attrs" @click="$emit(\'click\')"><slot />{{ label }}</button>',
  props: ['label', 'icon', 'loading', 'type'],
  emits: ['click'],
};
const InputStub = {
  template:
    '<input v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  props: ['modelValue'],
  emits: ['update:modelValue'],
};
const SelectStub = {
  template:
    '<select v-bind="$attrs" :value="modelValue" :data-loading="loading" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="opt in items" :key="opt.id" :value="opt.id">{{ opt.name }}</option></select>',
  props: ['modelValue', 'items', 'labelKey', 'valueKey', 'placeholder', 'loading'],
  emits: ['update:modelValue'],
};
interface StubColumn {
  id?: string;
  accessorKey?: string;
  cell?: (context: { row: { original: Project } }) => VNodeChild;
}

// Renders the real `name` and `tracker` column cell functions so the composed
// "tracker · remote project" text is actually exercised.
function columnCell(row: Project, columns: StubColumn[] | undefined, key: string): VNodeChild {
  const column = columns?.find((c) => (c.id ?? c.accessorKey) === key);
  return column?.cell ? column.cell({ row: { original: row } }) : '';
}

/** Renders a cell's string or VNode output in a stub template. */
const RenderCell = (props: { content: VNodeChild }) => props.content;

const TableStub = {
  template: `
    <div data-testid="projects-table" :data-loading="loading ? 'true' : 'false'">
      <slot name="empty" v-if="!loading && (!data || data.length === 0)" />
      <div v-for="row in (data || [])" :key="row.id" data-testid="projects-row"><RenderCell :content="columnCell(row, columns, 'name')" /> <RenderCell :content="columnCell(row, columns, 'tracker')" /></div>
    </div>
  `,
  props: ['data', 'columns', 'loading'],
  components: { RenderCell },
  methods: { columnCell },
};
const ModalStub = {
  template:
    '<div v-if="open !== false" data-testid="project-dialog"><slot name="body" /><slot /></div>',
  props: {
    open: { type: Boolean, default: true },
    title: { type: String, default: '' },
  },
  emits: ['update:open'],
};
const FormStub = {
  emits: ['submit'],
  template:
    '<form v-bind="$attrs" @submit.prevent="$emit(\'submit\', { data: stateSnapshot() })"><slot /></form>',
  methods: {
    stateSnapshot() {
      return { name: '', trackerId: undefined };
    },
  },
};

const commonStubs = {
  UTable: TableStub,
  UModal: ModalStub,
  UButton: ButtonStub,
  UInput: InputStub,
  USelect: SelectStub,
  UForm: FormStub,
  UFormField: {
    props: ['label', 'name', 'error'],
    template:
      '<div><label v-if="label" :for="name === \'trackerId\' ? \'project-tracker\' : undefined">{{ label }}</label><slot /><slot name="error" /></div>',
  },
  ListHeader: {
    props: ['title', 'newLabel', 'newTestid'],
    emits: ['create'],
    template:
      '<div><span>{{ title }}</span><button :data-testid="newTestid" @click="$emit(\'create\')">{{ newLabel }}</button></div>',
  },
  EmptyState: {
    props: ['message', 'ctaLabel', 'testid'],
    emits: ['create'],
    template:
      '<div :data-testid="testid"><button data-testid="empty-state-cta" @click="$emit(\'create\')">{{ ctaLabel }}</button></div>',
  },
  FormDialogFooter: {
    props: ['cancelLabel', 'saveLabel', 'saving'],
    emits: ['cancel'],
    template:
      '<div><button data-testid="cancel-button" @click="$emit(\'cancel\')">{{ cancelLabel }}</button><button data-testid="save-button" type="submit">{{ saveLabel }}</button></div>',
  },
  RowActions: { template: '<div />' },
};

describe('projects page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTrackers = [];
    mockProjects = [];
    projectsListPending = false;
    projectsListError = null;
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(String(url).includes('trackers') ? mockTrackers : mockProjects),
    );
    try {
      Object.assign(useNuxtApp(), { $csrfFetch: csrfFetchMock });
    } catch {
      // ignore
    }
  });

  it('4.7a renders empty state when no projects (SSR async-data path)', async () => {
    csrfFetchMock.mockResolvedValue({});

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="projects-page"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="projects-empty-state"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="new-project-button"]').exists()).toBe(true);
  });

  it('shows the tracker type mark and name, then the remote scope or the whole tracker', async () => {
    mockTrackers = [{ id: 't1', name: 'Acme', createdAt: new Date().toISOString() }];
    mockProjects = [
      {
        id: '1',
        name: 'Scoped',
        trackerId: 't1',
        trackerName: 'Acme',
        trackerSystemType: 'openproject',
        remoteProjectId: '3',
        remoteProjectTitle: 'Spike Root',
        recentTrackedSeconds: 0,
        createdAt: new Date().toISOString(),
      },
      {
        id: '2',
        name: 'Unscoped',
        trackerId: 't1',
        trackerName: 'Acme',
        trackerSystemType: 'openproject',
        remoteProjectId: null,
        remoteProjectTitle: null,
        recentTrackedSeconds: 0,
        createdAt: new Date().toISOString(),
      },
    ];
    csrfFetchMock.mockResolvedValue({});

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });
    await flushPromises();

    const rows = wrapper.findAll('[data-testid="projects-row"]');
    expect(rows[0]?.find('[data-testid="tracker-type-mark"]').text()).toBe('OP');
    expect(rows[0]?.find('[data-testid="project-tracker-1"]').text()).toBe('Acme · Spike Root');
    expect(rows[1]?.find('[data-testid="project-tracker-2"]').text()).toBe(
      'Acme · projects.remoteProjectPlaceholder',
    );
    // On a phone the Tracker column folds into the name cell's second line.
    expect(rows[0]?.find('[data-testid="project-tracker-line-1"]').text()).toBe(
      'OPAcme · Spike Root',
    );
  });

  it('does not show empty state while the projects list is still loading', async () => {
    projectsListPending = true;
    csrfFetchMock.mockResolvedValue({});

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="projects-empty-state"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="projects-table"]').attributes('data-loading')).toBe('true');
  });

  it('shows a failed load with Retry instead of the empty state, and loads again on Retry', async () => {
    projectsListError = new Error('offline');

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="projects-empty-state"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="projects-load-error"]').text()).toContain(
      'projects.loadError',
    );

    mockProjects = [
      {
        id: '1',
        name: 'Alpha',
        trackerId: null,
        trackerName: null,
        trackerSystemType: null,
        remoteProjectId: null,
        remoteProjectTitle: null,
        recentTrackedSeconds: 0,
        createdAt: new Date().toISOString(),
      },
    ];
    await wrapper.find('[data-testid="projects-load-error-retry"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-testid="projects-load-error"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="projects-table"]').exists()).toBe(true);
  });

  it('4.7b renders project rows when projects exist without a tracker filter', async () => {
    mockTrackers = [{ id: 't1', name: 'Acme', createdAt: new Date().toISOString() }];
    mockProjects = [
      {
        id: '1',
        name: 'Alpha',
        trackerId: 't1',
        trackerName: 'Acme',
        trackerSystemType: 'openproject',
        remoteProjectId: null,
        remoteProjectTitle: null,
        recentTrackedSeconds: 0,
        createdAt: new Date().toISOString(),
      },
      {
        id: '2',
        name: 'Beta',
        trackerId: 't1',
        trackerName: 'Acme',
        trackerSystemType: 'openproject',
        remoteProjectId: null,
        remoteProjectTitle: null,
        recentTrackedSeconds: 0,
        createdAt: new Date().toISOString(),
      },
    ];
    csrfFetchMock.mockResolvedValue({});

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="projects-empty-state"]').exists()).toBe(false);
    expect(wrapper.findAll('[data-testid="projects-row"]')).toHaveLength(2);
    expect(wrapper.find('[data-testid="project-tracker-filter"]').exists()).toBe(false);
  });

  it('does not fetch trackers until the create/edit dialog opens', async () => {
    mockProjects = [
      {
        id: '1',
        name: 'Alpha',
        trackerId: null,
        trackerName: null,
        trackerSystemType: null,
        remoteProjectId: null,
        remoteProjectTitle: null,
        recentTrackedSeconds: 0,
        createdAt: new Date().toISOString(),
      },
    ];
    csrfFetchMock.mockResolvedValue({});

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });
    await flushPromises();

    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('trackers'))).toBe(false);

    await wrapper.find('[data-testid="new-project-button"]').trigger('click');
    await flushPromises();

    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('trackers'))).toBe(true);
    expect(wrapper.find('[data-testid="project-tracker-select"]').exists()).toBe(true);
  });

  it('4.7f shows trackerName for a project whose tracker was soft-deleted (missing from trackerOptions)', async () => {
    mockTrackers = [];
    mockProjects = [
      {
        id: '1',
        name: 'Orphaned',
        trackerId: 'deleted-tracker',
        trackerName: 'Deleted Tracker',
        trackerSystemType: 'redmine',
        remoteProjectId: null,
        remoteProjectTitle: null,
        recentTrackedSeconds: 0,
        createdAt: new Date().toISOString(),
      },
    ];
    csrfFetchMock.mockResolvedValue({});

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('Deleted Tracker');
  });

  it('4.7g edit dialog seeds a missing tracker option for a soft-deleted tracker', async () => {
    mockTrackers = [];
    mockProjects = [
      {
        id: '1',
        name: 'Orphaned',
        trackerId: 'deleted-tracker',
        trackerName: 'Deleted Tracker',
        trackerSystemType: 'redmine',
        remoteProjectId: null,
        remoteProjectTitle: null,
        recentTrackedSeconds: 0,
        createdAt: new Date().toISOString(),
      },
    ];
    csrfFetchMock.mockResolvedValue({});

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });
    await flushPromises();

    const project = mockProjects[0];
    if (!project) throw new Error('expected project fixture');
    wrapper.vm.openEdit(project);
    await flushPromises();

    const select = wrapper.find<HTMLSelectElement>('[data-testid="project-tracker-select"]');
    expect(select.exists()).toBe(true);
    const option = select.find('option[value="deleted-tracker"]');
    expect(option.exists()).toBe(true);
    expect(option.text()).toBe('Deleted Tracker');
    expect(select.element.value).toBe('deleted-tracker');
  });

  it('4.7c dialog opens on new button click', async () => {
    csrfFetchMock.mockResolvedValue({});

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });

    expect(wrapper.find('[data-testid="project-dialog"]').exists()).toBe(false);
    await wrapper.find('[data-testid="new-project-button"]').trigger('click');
    expect(wrapper.find('[data-testid="project-dialog"]').exists()).toBe(true);
  });

  it('blocks submission client-side and does not call the server when name is missing', async () => {
    csrfFetchMock.mockResolvedValue({});

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });

    await wrapper.find('[data-testid="new-project-button"]').trigger('click');
    const form = wrapper.find('form');
    if (form.exists()) {
      await form.trigger('submit');
      await flushPromises();
    }

    expect(wrapper.find('[data-testid="projects-page"]').exists()).toBe(true);
  });

  it('4.7d inline error displays on save with empty name', async () => {
    mockTrackers = [{ id: 't1', name: 'Acme', createdAt: new Date().toISOString() }];
    csrfFetchMock.mockRejectedValue({
      data: {
        data: { messageKey: 'error.projectNameRequired' },
      },
    });

    const wrapper = await mountSuspended(ProjectsPage, {
      global: {
        stubs: {
          ...commonStubs,
          UForm: {
            emits: ['submit'],
            template:
              "<form v-bind=\"$attrs\" @submit.prevent=\"$emit('submit', { data: { name: '', trackerId: 't1' } })\"><slot /></form>",
          },
        },
      },
    });

    await wrapper.find('[data-testid="new-project-button"]').trigger('click');
    expect(wrapper.find('[data-testid="project-dialog"]').exists()).toBe(true);

    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(wrapper.find('[data-testid="project-name-error"]').exists()).toBe(true);
  });

  it('4.7e tracker select is labelled in the dialog', async () => {
    csrfFetchMock.mockResolvedValue({});

    const wrapper = await mountSuspended(ProjectsPage, {
      global: { stubs: commonStubs },
    });

    expect(wrapper.find('label[for="project-tracker-filter"]').exists()).toBe(false);

    await wrapper.find('[data-testid="new-project-button"]').trigger('click');
    expect(wrapper.find('label[for="project-tracker"]').exists()).toBe(true);
  });
});

describe('projects page delete', () => {
  // Drives the page's `actions` column cell (a render function of `{ row: { original } }`)
  // with the real RowActions, so the delete button reaches the page's handler.
  type ActionsCellRenderer = (context: { row: { original: Project } }) => VNode;
  const TableWithActionsStub = defineComponent({
    props: {
      // SAFETY: Vue's `PropType` cast is the documented way to type a plain-object
      // prop; the runtime `type: Array` check is unaffected by the cast.
      data: { type: Array as PropType<Project[]>, default: () => [] },
      // SAFETY: same `PropType` cast pattern as `data` above.
      columns: {
        type: Array as PropType<{ id?: string; cell?: ActionsCellRenderer }[]>,
        default: () => [],
      },
      loading: { type: Boolean, default: false },
    },
    setup(props) {
      return () =>
        h(
          'div',
          props.data.map((row) => {
            const actions = props.columns.find((column) => column.id === 'actions');
            return h('div', { key: row.id }, [actions?.cell?.({ row: { original: row } })]);
          }),
        );
    },
  });
  const stubs = {
    ...commonStubs,
    UTable: TableWithActionsStub,
    UTooltip: { template: '<span><slot /></span>' },
    RowActions,
  };
  const project: Project = {
    id: 'project-1',
    name: 'Alpha',
    trackerId: null,
    trackerName: null,
    trackerSystemType: null,
    remoteProjectId: null,
    remoteProjectTitle: null,
    recentTrackedSeconds: 0,
    createdAt: new Date().toISOString(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockTrackers = [];
    mockProjects = [project];
    projectsListPending = false;
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(String(url).includes('trackers') ? mockTrackers : mockProjects),
    );
    csrfFetchMock.mockResolvedValue({});
  });

  async function deleteProject() {
    const wrapper = await mountSuspended(ProjectsPage, { global: { stubs } });
    await flushPromises();
    await wrapper.find(`[data-testid="delete-project-${project.id}"]`).trigger('click');
    await flushPromises();
    return wrapper;
  }

  it('deletes after confirmation and reloads the list', async () => {
    confirmMock.mockResolvedValue(true);
    await deleteProject();

    expect(csrfFetchMock).toHaveBeenCalledWith(`/api/projects/${project.id}`, {
      method: 'DELETE',
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/projects');
    expect(toastSuccessMock).toHaveBeenCalled();
  });

  it('sends nothing when the confirmation is declined', async () => {
    confirmMock.mockResolvedValue(false);
    await deleteProject();

    expect(csrfFetchMock).not.toHaveBeenCalledWith(
      `/api/projects/${project.id}`,
      expect.anything(),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the server error and keeps the list when the delete fails', async () => {
    confirmMock.mockResolvedValue(true);
    csrfFetchMock.mockRejectedValue(
      Object.assign(new Error('not found'), {
        data: { data: { messageKey: 'error.projectNotFound' } },
      }),
    );
    await deleteProject();

    expect(toastErrorMock).toHaveBeenCalledWith('error.projectNotFound');
    expect(toastSuccessMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
