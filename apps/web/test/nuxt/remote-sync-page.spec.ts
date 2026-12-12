import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { locks } from 'node:worker_threads';
import { flushPromises } from '@vue/test-utils';
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime';
import { createI18n } from 'vue-i18n';
import { CalendarDate } from '@internationalized/date';
import RemoteSyncPage from '../../app/pages/sync/[date].vue';
import SyncDayHeader from '../../app/components/sync/SyncDayHeader.vue';
import SyncExportDialog from '../../app/components/sync/SyncExportDialog.vue';
import type {
  RemoteSyncDayDto,
  RemoteSyncDayEntryDto,
  RemoteSyncExportProvenanceDto,
} from '../../shared/types/remote-sync-day';
import type { AppConfirmOptions } from '../../app/composables/use-app-confirm';
import type { TimeEntryDto } from '../../shared/types/time-entry';

const csrfFetchMock = vi.hoisted(() => vi.fn());
const dollarFetchMock = vi.hoisted(() => vi.fn());
const fetchMock = vi.fn();
const confirmMock = vi.hoisted(() => vi.fn(async () => true));
const toastSuccessMock = vi.hoisted(() => vi.fn());
const toastErrorMock = vi.hoisted(() => vi.fn());
const toastWarningMock = vi.hoisted(() => vi.fn());
const createTimeEntryMock = vi.hoisted(() => vi.fn().mockResolvedValue({ remoteLogId: '9001' }));
const deleteTimeEntryMock = vi.hoisted(() => vi.fn().mockResolvedValue({ status: 'deleted' }));
const fetchTimeLogsMock = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const invalidateCachesMock = vi.hoisted(() => vi.fn());
const validateExistingTimeLogMock = vi.hoisted(() => vi.fn());

// oxlint-disable-next-line anti-slop/no-module-mocking -- `$fetch`/`ofetch` is a Nuxt global without a project DI port
vi.mock('ofetch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ofetch')>();
  return { ...actual, $fetch: Object.assign(csrfFetchMock, { create: () => csrfFetchMock }) };
});
// oxlint-disable-next-line anti-slop/no-module-mocking -- remote client factory is not injectable here
vi.mock('../../app/composables/use-remote-sync-client', () => ({
  useRemoteSyncClient: () => ({
    fetchTimeLogs: fetchTimeLogsMock,
    fetchTimeLogsInRange: vi.fn().mockResolvedValue([]),
    createTimeEntry: createTimeEntryMock,
    deleteTimeEntry: deleteTimeEntryMock,
    validateExistingTimeLog: validateExistingTimeLogMock,
    invalidateCaches: invalidateCachesMock,
  }),
  mapRemoteSyncClientError: (_err: Error, fallback: string) => fallback,
}));

mockNuxtImport('useRoute', () => () => ({ params: { date: '2026-03-15' } }));
mockNuxtImport('$fetch', () => dollarFetchMock);
mockNuxtImport('useAppConfirm', () => () => confirmMock);
mockNuxtImport('useAppToast', () => () => ({
  success: toastSuccessMock,
  error: toastErrorMock,
  warning: toastWarningMock,
}));
mockNuxtImport('useProfile', () => () => ({
  effective: { value: { timeZone: 'UTC' } },
}));

let dayData: RemoteSyncDayDto;

mockNuxtImport('useAsyncData', () => {
  return (_key: string, fetcher: () => Promise<RemoteSyncDayDto>) => {
    const data = ref<RemoteSyncDayDto | null>(null);
    const pending = ref(true);
    const error = ref<unknown>(null);
    const refresh = vi.fn(async () => {
      data.value = await fetcher();
    });
    fetcher()
      .then((result) => {
        data.value = result;
      })
      .catch((err) => {
        error.value = err;
      })
      .finally(() => {
        pending.value = false;
      });
    return { data, pending, error, refresh };
  };
});

function installFakeLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    },
  });
}

const InputTextStub = {
  template:
    '<input v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" @blur="$emit(\'blur\', $event)" @keydown="$emit(\'keydown\', $event)" />',
  props: ['modelValue'],
  emits: ['update:modelValue', 'blur', 'keydown'],
};
const SelectStub = {
  template: `
    <select v-bind="$attrs" :value="modelValue ?? ''" :disabled="disabled" @change="$emit('update:modelValue', $event.target.value || null)">
      <option value="">(none)</option>
      <option v-for="option in items || []" :key="option.id" :value="option.id">{{ option.name }}</option>
    </select>
  `,
  props: [
    'modelValue',
    'items',
    'labelKey',
    'valueKey',
    'placeholder',
    'disabled',
    'loading',
    'ui',
  ],
  emits: ['update:modelValue'],
};
const CheckboxStub = {
  template:
    '<input type="checkbox" v-bind="$attrs" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" />',
  props: ['modelValue', 'binary'],
  emits: ['update:modelValue'],
};
const ButtonStub = {
  template:
    '<button v-bind="$attrs" :disabled="disabled" @click="$emit(\'click\', $event)"><slot />{{ label }}</button>',
  props: ['label', 'disabled', 'text', 'size', 'loading', 'icon', 'variant', 'color'],
  emits: ['click'],
};
const RemoteIssuePickerStub = {
  template:
    "<button v-bind=\"$attrs\" @click=\"$emit('link', { remoteIssueId: '9', cachedTitle: 'Stub Issue' })\" />",
  props: ['config'],
  emits: ['link'],
  inheritAttrs: false,
};
const BadgeStub = {
  template: '<span v-bind="$attrs">{{ label }}<slot /></span>',
  props: ['label', 'color', 'variant', 'icon'],
};
const TooltipStub = {
  name: 'UTooltip',
  template: '<div v-bind="$attrs" :data-tooltip-text="text"><slot /></div>',
  props: ['text', 'content', 'ui', 'arrow', 'portal', 'disabled'],
};
const PopoverStub = {
  props: ['open', 'modal', 'content'],
  emits: ['update:open'],
  template: `
    <div>
      <div @click="$emit('update:open', true)"><slot /></div>
      <slot name="content" />
    </div>
  `,
};
const IconStub = {
  template: '<span v-bind="$attrs" />',
  props: ['name'],
};
// Stands in for Nuxt UI's `UCalendar`: tests drive it directly via
// `vm.$emit('update:modelValue', ...)` rather than clicking calendar cells
// (that grid interaction is covered by the Playwright journey instead).
const CalendarStub = {
  name: 'UCalendar',
  props: ['modelValue', 'ariaLabel'],
  emits: ['update:modelValue'],
  template: '<div data-testid="remote-sync-calendar-grid-stub" />',
};
const ModalStub = {
  template:
    '<div v-if="open" v-bind="$attrs"><slot /><slot name="body" /><slot name="footer" /></div>',
  props: ['open', 'title', 'dismissible', 'close', 'ui'],
  emits: ['update:open'],
};

const AlertStub = {
  template:
    '<div v-bind="$attrs"><slot /><slot name="description" /><slot name="actions" /><slot name="close" /></div>',
  props: ['title', 'color', 'variant', 'icon', 'close'],
  emits: ['update:open'],
};

const stubs = {
  UInput: InputTextStub,
  USelect: SelectStub,
  UCheckbox: CheckboxStub,
  UButton: ButtonStub,
  UBadge: BadgeStub,
  UTooltip: TooltipStub,
  UPopover: PopoverStub,
  UCalendar: CalendarStub,
  UIcon: IconStub,
  UModal: ModalStub,
  UAlert: AlertStub,
  RemoteIssuePicker: RemoteIssuePickerStub,
};

function testI18n() {
  return createI18n({
    legacy: false,
    locale: 'en',
    messages: { en: {}, pl: {} },
    missingWarn: false,
    fallbackWarn: false,
  });
}

const baseConfig = {
  id: 'config-1',
  systemType: 'openproject' as const,
  baseUrl: 'https://op.example.com',
  directBrowserAccess: true,
  roundingRule: 'up_15m' as const,
};

function entry(partial: Partial<RemoteSyncDayEntryDto> & { id: string }): RemoteSyncDayEntryDto {
  return {
    startedAt: '2026-03-15T10:00:00.000Z',
    stoppedAt: '2026-03-15T10:50:00.000Z',
    durationSeconds: 50 * 60,
    previouslyExported: false,
    ...partial,
  };
}

function priorExport(
  activityId: string,
  overrides: Partial<RemoteSyncExportProvenanceDto> = {},
): RemoteSyncExportProvenanceDto {
  return {
    exportId: 'exp-prior',
    trackerId: 'config-1',
    remoteLogId: '8000',
    remoteIssueId: '42',
    exportDurationSeconds: 3600,
    requiredFieldValues: { activity: activityId },
    entryIds: [],
    createdAt: '2026-03-14T12:00:00.000Z',
    ...overrides,
  };
}

function makeDay(overrides: Partial<RemoteSyncDayDto> = {}): RemoteSyncDayDto {
  return {
    date: '2026-03-15',
    rows: [],
    untitledTotalSeconds: 0,
    ...overrides,
  };
}

function activitiesPayload(
  options: Array<{ id: number; name: string }> = [{ id: 1, name: 'Dev' }],
) {
  return {
    ok: true,
    json: async () => ({
      _embedded: {
        schema: {
          activity: {
            _embedded: { allowedValues: options },
          },
        },
      },
    }),
  };
}

async function mount() {
  const wrapper = await mountSuspended(RemoteSyncPage, {
    global: { plugins: [testI18n()], stubs },
  });
  await flushPromises();
  await flushPromises();
  return wrapper;
}

async function chooseActivity(
  wrapper: Awaited<ReturnType<typeof mount>>,
  taskId: string,
  optionId: string,
) {
  await wrapper.find(`[data-testid="remote-sync-activity-select-${taskId}"]`).trigger('click');
  await flushPromises();
  const option = wrapper.find(`[data-testid="remote-sync-activity-option-${taskId}-${optionId}"]`);
  expect(option.exists()).toBe(true);
  await option.trigger('click');
  await flushPromises();
}

async function expandRow(wrapper: Awaited<ReturnType<typeof mount>>, taskId: string) {
  const toggle = wrapper.find(`[data-testid="remote-sync-expand-${taskId}"]`);
  expect(toggle.exists()).toBe(true);
  await toggle.trigger('click');
  await flushPromises();
}

describe('RemoteSync page', () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    csrfFetchMock.mockReset();
    dollarFetchMock.mockReset();
    fetchMock.mockReset();
    confirmMock.mockReset();
    confirmMock.mockImplementation(async (options?: AppConfirmOptions) => {
      await options?.onConfirm?.();
      return true;
    });
    createTimeEntryMock.mockReset();
    createTimeEntryMock.mockResolvedValue({ remoteLogId: '9001' });
    deleteTimeEntryMock.mockReset();
    deleteTimeEntryMock.mockResolvedValue({ status: 'deleted' });
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
    toastWarningMock.mockReset();
    validateExistingTimeLogMock.mockReset();
    validateExistingTimeLogMock.mockResolvedValue(undefined);
    fetchTimeLogsMock.mockReset();
    fetchTimeLogsMock.mockResolvedValue([]);
    invalidateCachesMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    installFakeLocalStorage();
    vi.stubGlobal('navigator', { locks });
    try {
      Object.assign(useNuxtApp(), { $csrfFetch: csrfFetchMock });
    } catch {
      // ignore
    }
  });

  it('renders a read-only row with its reason for a task with no tracker', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-1',
          taskName: 'Local Project Task',
          projectName: 'Local Project',
          trackerName: null,
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 600,
          config: null,
          issueRef: null,
          entries: [],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);

    const wrapper = await mount();
    expect(
      wrapper
        .find('[data-testid="remote-sync-prev-day"]')
        .element.closest('[data-tooltip-text]')
        ?.getAttribute('data-tooltip-text'),
    ).toBe('remoteSync.prevDay');
    expect(
      wrapper
        .find('[data-testid="remote-sync-next-day"]')
        .element.closest('[data-tooltip-text]')
        ?.getAttribute('data-tooltip-text'),
    ).toBe('remoteSync.nextDay');
    expect(wrapper.find('[data-testid="remote-sync-heading"]').text()).toBe('remoteSync.pageTitle');
    expect(wrapper.find('[data-testid="remote-sync-date-label"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-today"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-pick-date"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-include-all"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-exclude-all"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-export-button"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-calendar"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-calendar"] input[type="date"]').exists()).toBe(
      false,
    );
    expect(wrapper.findComponent(CalendarStub).exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-table"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-include-task-1"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-state-task-1"]').text()).toBe(
      'remoteSync.kind.excluded',
    );
    // Outside the export: a dash for its Export duration, named, and no delta.
    const toSend = wrapper.find('[data-testid="remote-sync-to-send-task-1"]');
    expect(toSend.find('[aria-hidden="true"]').text()).toBe('remoteSync.emptyCell');
    expect(toSend.find('.sr-only').text()).toBe('remoteSync.notInExport');
    expect(wrapper.find('[data-testid="remote-sync-row-delta-task-1"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-expand-task-1"]').attributes('aria-label')).toBe(
      'remoteSync.expandRow',
    );
    await expandRow(wrapper, 'task-1');
    expect(wrapper.find('[data-testid="remote-sync-detail-task-1"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-rounded-duration-task-1"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="remote-sync-entry-check-entry-1"]').exists()).toBe(false);
  });

  it('shows tracked and rounded to-send on the collapsed Ready row', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-2',
          taskName: 'Manageable Task',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 50 * 60,
          config: baseConfig,
          issueRef: { trackerId: baseConfig.id, remoteIssueId: '42', cachedTitle: 'Fix bug' },
          entries: [entry({ id: 'entry-2' })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Dev' }]));

    const wrapper = await mount();
    expect(wrapper.find('[data-testid="remote-sync-tracked-task-2"]').text()).toContain('0:50');
    expect(wrapper.find('[data-testid="remote-sync-to-send-task-2"]').text()).toContain('1:00');
    expect(wrapper.find('[data-testid="remote-sync-row-duration-task-2"]').text()).not.toContain(
      '(+0:10)',
    );
    expect(wrapper.find('[data-testid="remote-sync-row-delta-task-2"]').text()).toContain('+0:10');
    expect(
      wrapper
        .find('[data-testid="remote-sync-row-duration-task-2"]')
        .element.closest('[data-tooltip-text]')
        ?.getAttribute('data-tooltip-text'),
    ).toBe('remoteSync.rowDeltaTooltip');
    expect(wrapper.find('[data-testid="remote-sync-include-task-2"]').exists()).toBe(false);
    await expandRow(wrapper, 'task-2');
    expect(wrapper.find('[data-testid="remote-sync-entry-check-entry-2"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-comment-task-2"]').exists()).toBe(false);
  });

  it('shows a Loading badge and editor chrome while activities are in flight', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-load',
          taskName: 'Loading Task',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 50 * 60,
          config: baseConfig,
          issueRef: { trackerId: baseConfig.id, remoteIssueId: '42', cachedTitle: 'Fix bug' },
          entries: [entry({ id: 'entry-load' })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockReturnValue(new Promise(() => {}));

    const wrapper = await mount();
    expect(wrapper.find('[data-testid="remote-sync-state-task-load"]').text()).toBe(
      'remoteSync.kind.loading',
    );
    expect(wrapper.find('[data-testid="remote-sync-activity-loading-task-load"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="remote-sync-to-send-task-load"]').text()).toContain('1:00');
    expect(wrapper.find('[data-testid="remote-sync-task-name-task-load"]').exists()).toBe(true);
  });

  it('lets manageable rows edit to-send inline without expanding', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-inline',
          taskName: 'Inline Edit Task',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 50 * 60,
          config: { ...baseConfig },
          issueRef: { trackerId: baseConfig.id, remoteIssueId: '42', cachedTitle: 'Fix bug' },
          entries: [entry({ id: 'entry-inline' })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Dev' }]));

    const wrapper = await mount();
    await chooseActivity(wrapper, 'task-inline', '1');
    const toSendButton = wrapper.find('[data-testid="remote-sync-to-send-task-inline"]');
    expect(toSendButton.exists()).toBe(true);
    expect(toSendButton.text()).toContain('1:00');
    expect(wrapper.find('[data-testid="remote-sync-tracked-task-inline"]').text()).toContain(
      '0:50',
    );

    await toSendButton.trigger('click');
    await flushPromises();
    const inlineInput = wrapper.find<HTMLInputElement>(
      '[data-testid="remote-sync-to-send-input-task-inline"]',
    );
    expect(inlineInput.exists()).toBe(true);
    expect(inlineInput.element.value).toBe('1:00');

    await inlineInput.setValue('0:45');
    await inlineInput.trigger('blur');
    await flushPromises();
    expect(wrapper.find('[data-testid="remote-sync-to-send-input-task-inline"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="remote-sync-to-send-task-inline"]').text()).toContain(
      '0:45',
    );
    expect(wrapper.find('[data-testid="remote-sync-total-in-tracker-parts"]').text()).toContain(
      '0:45',
    );
  });

  it('shows a Sent row as read-only and keeps extra local time unsent', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-3',
          taskName: 'Already Sent',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 5400,
          config: { ...baseConfig, id: 'config-3' },
          issueRef: { trackerId: 'config-3', remoteIssueId: '1', cachedTitle: 'Issue' },
          entries: [entry({ id: 'entry-3', durationSeconds: 5400 })],
          exports: [priorExport('2', { exportDurationSeconds: 3600 })],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(
      activitiesPayload([
        { id: 1, name: 'Development' },
        { id: 2, name: 'Management' },
      ]),
    );

    const wrapper = await mount();
    expect(wrapper.find('[data-testid="remote-sync-state-task-3"]').text()).toBe(
      'remoteSync.kind.sent',
    );
    expect(wrapper.find('[data-testid="remote-sync-to-send-input-task-3"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-to-send-task-3"]').text()).toContain('1:00');
    expect(wrapper.find('[data-testid="remote-sync-tracked-task-3"]').text()).toContain('1:30');
    expect(wrapper.find('[data-testid="remote-sync-row-delta-task-3"]').text()).toContain('−0:30');
    expect(
      wrapper.find('[data-testid="remote-sync-export-button"]').attributes('disabled'),
    ).toBeDefined();
  });

  it('leaves the activity unselected when there is no last-export match', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-3b',
          taskName: 'No Provenance Activity',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: { ...baseConfig, id: 'config-3b' },
          issueRef: { trackerId: 'config-3b', remoteIssueId: '1', cachedTitle: 'Issue' },
          entries: [entry({ id: 'entry-3b', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(
      activitiesPayload([
        { id: 1, name: 'Development' },
        { id: 2, name: 'Management' },
      ]),
    );

    const wrapper = await mount();
    expect(wrapper.find('[data-testid="remote-sync-activity-select-task-3b"]').text()).toContain(
      'remoteSync.activityEmptyOption',
    );
  });

  it('shows extension-unavailable on a mobile-sized viewport and does not fall back to direct fetch', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    vi.useFakeTimers();
    window.localStorage.setItem('rsc:config-ext', 'secret-value');
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-ext',
          taskName: 'Extension Task',
          projectName: 'Project',
          trackerName: 'Extension Tracker',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: { ...baseConfig, id: 'config-ext', directBrowserAccess: false },
          issueRef: { trackerId: 'config-ext', remoteIssueId: '1', cachedTitle: 'Issue' },
          entries: [entry({ id: 'entry-ext', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);

    try {
      const wrapper = await mount();
      await vi.advanceTimersByTimeAsync(2_000);
      await flushPromises();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(
        csrfFetchMock.mock.calls.some((call) => String(call[0]).includes('/api/remote/')),
      ).toBe(false);
      expect(wrapper.find('[data-testid="remote-sync-activity-error-task-ext"]').exists()).toBe(
        true,
      );
      expect(wrapper.find('[data-testid="remote-sync-activity-error-task-ext"]').text()).toContain(
        'error.extensionUnavailable',
      );
    } finally {
      vi.useRealTimers();
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth });
    }
  });

  it('fetches activities once for rows sharing the same resolved config and work package', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-6a',
          taskName: 'Shared Scope A',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 1800,
          config: { ...baseConfig, id: 'config-6' },
          issueRef: { trackerId: 'config-6', remoteIssueId: '7', cachedTitle: 'Shared Issue' },
          entries: [entry({ id: 'e6a', durationSeconds: 1800 })],
          exports: [],
        },
        {
          taskId: 'task-6b',
          taskName: 'Shared Scope B',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 900,
          config: { ...baseConfig, id: 'config-6' },
          issueRef: { trackerId: 'config-6', remoteIssueId: '7', cachedTitle: 'Shared Issue' },
          entries: [entry({ id: 'e6b', durationSeconds: 900 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(activitiesPayload());

    await mount();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shares one activity fetch across different work packages on a Redmine tracker', async () => {
    const redmineConfig = {
      ...baseConfig,
      id: 'config-redmine-scope',
      systemType: 'redmine' as const,
      baseUrl: 'https://rm.example.com',
    };
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-rm-a',
          taskName: 'Redmine Scope A',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 1800,
          config: redmineConfig,
          issueRef: { trackerId: redmineConfig.id, remoteIssueId: '7', cachedTitle: 'Issue Seven' },
          entries: [entry({ id: 'e-rm-a', durationSeconds: 1800 })],
          exports: [],
        },
        {
          taskId: 'task-rm-b',
          taskName: 'Redmine Scope B',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 900,
          config: redmineConfig,
          issueRef: { trackerId: redmineConfig.id, remoteIssueId: '8', cachedTitle: 'Issue Eight' },
          entries: [entry({ id: 'e-rm-b', durationSeconds: 900 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ time_entry_activities: [{ id: 9, name: 'Development' }] }),
    });

    const wrapper = await mount();
    // Redmine activities are a global enumeration: two different work
    // packages on the same tracker share one fetch rather than one each.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await chooseActivity(wrapper, 'task-rm-a', '9');
    await chooseActivity(wrapper, 'task-rm-b', '9');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retrying a shared activity scope clears the error for every row sharing it', async () => {
    const redmineConfig = {
      ...baseConfig,
      id: 'config-redmine-retry',
      systemType: 'redmine' as const,
      baseUrl: 'https://rm.example.com',
    };
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-rm-retry-a',
          taskName: 'Redmine Retry A',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 1800,
          config: redmineConfig,
          issueRef: { trackerId: redmineConfig.id, remoteIssueId: '7', cachedTitle: 'Issue Seven' },
          entries: [entry({ id: 'e-rm-retry-a', durationSeconds: 1800 })],
          exports: [],
        },
        {
          taskId: 'task-rm-retry-b',
          taskName: 'Redmine Retry B',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 900,
          config: redmineConfig,
          issueRef: { trackerId: redmineConfig.id, remoteIssueId: '8', cachedTitle: 'Issue Eight' },
          entries: [entry({ id: 'e-rm-retry-b', durationSeconds: 900 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValue({
      ok: true,
      json: async () => ({ time_entry_activities: [{ id: 9, name: 'Development' }] }),
    });

    const wrapper = await mount();
    expect(
      wrapper.find('[data-testid="remote-sync-activity-error-task-rm-retry-a"]').exists(),
    ).toBe(true);
    expect(
      wrapper.find('[data-testid="remote-sync-activity-error-task-rm-retry-b"]').exists(),
    ).toBe(true);

    await wrapper
      .find('[data-testid="remote-sync-activity-retry-task-rm-retry-a"]')
      .trigger('click');
    await flushPromises();

    expect(
      wrapper.find('[data-testid="remote-sync-activity-error-task-rm-retry-a"]').exists(),
    ).toBe(false);
    expect(
      wrapper.find('[data-testid="remote-sync-activity-error-task-rm-retry-b"]').exists(),
    ).toBe(false);
    // One retry for the shared scope, not one per row.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows a translated error and retry control when the activities fetch fails', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-4',
          taskName: 'Fetch Fails',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: { ...baseConfig, id: 'config-4' },
          issueRef: { trackerId: 'config-4', remoteIssueId: '1', cachedTitle: 'Issue' },
          entries: [entry({ id: 'entry-4', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue({ ok: false, status: 500 });

    const wrapper = await mount();
    expect(wrapper.find('[data-testid="remote-sync-activity-error-task-4"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-activity-retry-task-4"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-state-task-4"]').text()).toBe(
      'remoteSync.kind.blocked',
    );
  });

  it('leaves a failed activity load to the page alert when its tracker did not answer', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-down',
          taskName: 'Tracker Down',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: { ...baseConfig, id: 'config-down' },
          issueRef: { trackerId: 'config-down', remoteIssueId: '1', cachedTitle: 'Issue' },
          entries: [entry({ id: 'entry-down', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    fetchTimeLogsMock.mockRejectedValueOnce(new Error('down'));

    const wrapper = await mount();
    expect(wrapper.find('[data-testid="remote-sync-total-in-tracker-unavailable"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="remote-sync-retry-failed"]').exists()).toBe(true);
    // The alert tells the failure and retries it: the row has a dash, no retry and no mark.
    expect(wrapper.get('[data-testid="remote-sync-activity-error-task-down"]').text()).toContain(
      'remoteSync.emptyCell',
    );
    expect(wrapper.find('[data-testid="remote-sync-activity-retry-task-down"]').exists()).toBe(
      false,
    );
    expect(wrapper.get('[data-testid="remote-sync-state-task-down"]').classes()).toContain(
      'sr-only',
    );
    // The Export duration comes from local time alone, so it stays, read-only.
    expect(wrapper.get('[data-testid="remote-sync-to-send-task-down"]').text()).toBe('1:00');
  });

  it('renders no-activity stated reason for a successful empty activity response', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-empty',
          taskName: 'No Activity',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 600,
          config: { ...baseConfig, id: 'config-empty' },
          issueRef: { trackerId: 'config-empty', remoteIssueId: '1', cachedTitle: 'Issue' },
          entries: [entry({ id: 'entry-empty', durationSeconds: 600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(activitiesPayload([]));

    const wrapper = await mount();
    expect(wrapper.find('[data-testid="remote-sync-no-activity-task-empty"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-state-task-empty"]').text()).toBe(
      'remoteSync.kind.excluded',
    );
  });

  it('links an unlinked row inline and flips it toward manageable after activities load', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-5',
          taskName: 'Unlinked Task',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 1200,
          config: { ...baseConfig, id: 'config-5' },
          issueRef: null,
          entries: [entry({ id: 'entry-5', durationSeconds: 1200 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockImplementation(async () => dayData);
    csrfFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/time-entries/reassign') {
        dayData = makeDay({
          rows: [
            {
              taskId: 'task-5-linked',
              taskName: 'Unlinked Task',
              projectName: 'Project',
              trackerName: 'Client',
              remoteProjectId: null,
              remoteProjectTitle: null,
              totalSeconds: 1200,
              config: { ...baseConfig, id: 'config-5' },
              issueRef: { trackerId: 'config-5', remoteIssueId: '9', cachedTitle: 'Stub Issue' },
              entries: [entry({ id: 'entry-5', durationSeconds: 1200 })],
              exports: [],
            },
          ],
        });
        return [
          {
            id: 'entry-5',
            taskId: 'task-5-linked',
            remoteIssueRef: {
              remoteIssueId: '9',
              cachedTitle: 'Stub Issue',
            },
          },
        ];
      }
      return {};
    });
    fetchMock.mockResolvedValue(activitiesPayload());

    const wrapper = await mount();
    // The "Link issue" picker shows the gap, so the row carries no state mark.
    // No visible mark: the gap shows in the row's own field; screen readers still get the state.
    expect(wrapper.find('[data-testid="remote-sync-state-task-5"]').classes()).toContain('sr-only');
    expect(wrapper.find('[data-testid="remote-sync-link-task-5"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-activity-loading-task-5"]').exists()).toBe(
      false,
    );
    await wrapper.find('[data-testid="remote-sync-link-task-5"]').trigger('click');
    await flushPromises();
    await flushPromises();

    expect(csrfFetchMock).toHaveBeenCalledWith('/api/time-entries/reassign', {
      method: 'POST',
      body: {
        ids: ['entry-5'],
        remoteIssueId: '9',
        cachedTitle: 'Stub Issue',
      },
    });
    // Manageable now, but its activity is still to choose: the empty Activity field shows it.
    // No visible mark: the gap shows in the row's own field; screen readers still get the state.
    expect(wrapper.find('[data-testid="remote-sync-state-task-5-linked"]').classes()).toContain(
      'sr-only',
    );
    expect(wrapper.find('[data-testid="remote-sync-activity-select-task-5-linked"]').text()).toBe(
      'remoteSync.activityEmptyOption',
    );
  });

  it('names the needs-attention kind on a row without a Project', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-6',
          taskName: 'Projectless Task',
          projectName: null,
          trackerName: null,
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 1200,
          config: null,
          issueRef: null,
          entries: [entry({ id: 'entry-6', durationSeconds: 1200 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);

    const wrapper = await mount();
    const state = wrapper.get('[data-testid="remote-sync-state-task-6"]');
    expect(state.text()).toBe('remoteSync.kind.blocked');
    expect(state.attributes('aria-label')).toMatch(/^remoteSync\.kind\.blocked: \S/);
    expect(wrapper.get('[data-testid="remote-sync-state-title-task-6"]').text()).toBe(
      'remoteSync.kind.blocked',
    );
    expect(wrapper.get('[data-testid="remote-sync-state-reason-task-6"]').text()).toBe(
      'remoteSync.state.noProject',
    );
  });

  it('keeps a Task linked in another Tracker than its Project’s out of the export, with its reason', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-moved',
          taskName: 'Moved Task',
          projectName: 'Project',
          trackerName: 'Current client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 1200,
          config: baseConfig,
          issueRef: { trackerId: 'tracker-previous', remoteIssueId: '42', cachedTitle: 'Old' },
          entries: [entry({ id: 'entry-moved', durationSeconds: 1200 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);

    const wrapper = await mount();
    expect(wrapper.get('[data-testid="remote-sync-state-task-moved"]').text()).toBe(
      'remoteSync.kind.blocked',
    );
    expect(wrapper.get('[data-testid="remote-sync-state-reason-task-moved"]').text()).toBe(
      'remoteSync.state.issueInOtherTracker',
    );
    // The issue lives in another Tracker, so it is neither shown under this one nor read from it.
    expect(wrapper.find('[data-testid="remote-sync-issue-task-moved"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="remote-sync-issue-reason-task-moved"]').text()).toBe(
      'remoteSync.shortReason.issueInOtherTracker',
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fetchTimeLogsMock).not.toHaveBeenCalled();

    await wrapper.find('[data-testid="remote-sync-export-button"]').trigger('click');
    await flushPromises();
    expect(wrapper.findComponent(SyncExportDialog).props('excluded')).toEqual({
      count: 1,
      reasons: ['remoteSync.exportDialog.excluded.issueInOtherTracker'],
    });
  });

  it('fetches same-day remote logs for a linked Redmine row', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-redmine-logs',
          taskName: 'Redmine Task',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: {
            ...baseConfig,
            id: 'config-redmine',
            systemType: 'redmine',
            baseUrl: 'https://rm.example.com',
            directBrowserAccess: true,
          },
          issueRef: {
            trackerId: 'config-redmine',
            remoteIssueId: '42',
            cachedTitle: 'Remote issue',
          },
          entries: [entry({ id: 'entry-redmine', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchTimeLogsMock.mockResolvedValue([
      {
        remoteLogId: '11',
        remoteIssueId: '42',
        spentOn: '2026-03-15',
        durationSeconds: 3600,
        activityId: '9',
        activityName: 'Development',
        comment: 'Redmine Task',
        remoteUserId: '7',
      },
    ]);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 9, name: 'Development' }]));

    const wrapper = await mount();
    await expandRow(wrapper, 'task-redmine-logs');

    expect(fetchTimeLogsMock).toHaveBeenCalledWith({
      spentOn: '2026-03-15',
      workPackageIds: ['42'],
    });
    expect(wrapper.find('[data-testid="remote-sync-remote-logs-task-redmine-logs"]').exists()).toBe(
      true,
    );
    expect(
      wrapper.find('[data-testid="remote-sync-remote-logs-empty-task-redmine-logs"]').exists(),
    ).toBe(false);
    // The heading row captions the Remote logs' durations, so they never read as Export durations.
    expect(
      wrapper
        .get('[data-testid="remote-sync-remote-logs-duration-caption-task-redmine-logs"]')
        .text(),
    ).toBe('remoteSync.remoteLogsDurationCaption');
    const comment = wrapper.find('[data-testid="remote-sync-remote-log-comment-11"]');
    expect(comment.text()).toContain('Redmine Task');
    expect(comment.attributes('title')).toBeUndefined();
    expect(comment.element.closest('[data-overflow-tooltip]')).not.toBeNull();
    expect(
      wrapper.find('[data-testid="remote-sync-duplicate-warning-task-redmine-logs"]').exists(),
    ).toBe(false);
    expect(wrapper.get('[data-testid="remote-sync-remote-log-state-11"]').text()).toMatch(
      /Unlinked|Niepowiązany/,
    );
    await wrapper.get('[data-testid="remote-sync-link-entry-11"]').trigger('click');
    await flushPromises();
    expect(confirmMock).toHaveBeenCalled();
    expect(csrfFetchMock).toHaveBeenCalledWith(
      '/api/sync/link',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({
          remoteLogId: '11',
          exportDurationSeconds: 3600,
        }),
      }),
    );
  });

  it('deletes a linked remote entry after confirmation', async () => {
    const sentRow = {
      taskId: 'task-del',
      taskName: 'Exported Task',
      projectName: 'Project',
      trackerName: 'Client',
      remoteProjectId: null,
      remoteProjectTitle: null,
      totalSeconds: 3600,
      config: { ...baseConfig, id: 'config-1' },
      issueRef: { trackerId: 'config-1', remoteIssueId: '42', cachedTitle: 'Remote issue' },
      entries: [entry({ id: 'entry-del', durationSeconds: 3600 })],
      exports: [priorExport('1', { remoteLogId: '11' })],
    };
    dayData = makeDay({ rows: [sentRow] });
    dollarFetchMock.mockImplementation(async () => dayData);
    fetchTimeLogsMock.mockResolvedValue([
      {
        remoteLogId: '11',
        remoteIssueId: '42',
        spentOn: '2026-03-15',
        durationSeconds: 3600,
        activityId: '1',
        activityName: 'Development',
        comment: null,
        remoteUserId: '7',
      },
    ]);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Development' }]));
    csrfFetchMock.mockResolvedValue({ exportId: 'exp-prior', cleaned: true });
    deleteTimeEntryMock.mockImplementation(async () => {
      dayData = makeDay({
        rows: [{ ...sentRow, exports: [] }],
      });
      fetchTimeLogsMock.mockResolvedValue([]);
      return { status: 'deleted' };
    });

    const wrapper = await mount();
    await expandRow(wrapper, 'task-del');
    await wrapper.get('[data-testid="remote-sync-delete-entry-11"]').trigger('click');
    await flushPromises();
    expect(deleteTimeEntryMock).toHaveBeenCalledWith('11');
    expect(csrfFetchMock).toHaveBeenCalledWith(
      '/api/sync/export',
      expect.objectContaining({ method: 'DELETE', body: { exportId: 'exp-prior' } }),
    );
    expect(invalidateCachesMock).toHaveBeenCalled();
    expect(wrapper.find('[data-testid="remote-sync-remote-log-11"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-remote-logs-empty-task-del"]').exists()).toBe(
      true,
    );
  });

  it('shows Delete for a local export missing from the tracker list', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-orphan',
          taskName: 'Exported Task',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: { ...baseConfig, id: 'config-1' },
          issueRef: { trackerId: 'config-1', remoteIssueId: '42', cachedTitle: 'Remote issue' },
          entries: [entry({ id: 'entry-orphan', durationSeconds: 3600 })],
          exports: [priorExport('1', { remoteLogId: '11' })],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchTimeLogsMock.mockResolvedValue([]);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Development' }]));

    const wrapper = await mount();
    await expandRow(wrapper, 'task-orphan');

    expect(wrapper.find('[data-testid="remote-sync-remote-logs-empty-task-orphan"]').exists()).toBe(
      false,
    );
    expect(wrapper.get('[data-testid="remote-sync-remote-log-state-11"]').text()).toMatch(
      /Linked|Powiązany/,
    );
    expect(wrapper.find('[data-testid="remote-sync-delete-entry-11"]').exists()).toBe(true);
  });

  it('counts the Tasks left out of the export by reason', async () => {
    const ready = (taskId: string, issueId: string) => ({
      taskId,
      taskName: taskId,
      projectName: 'Project',
      trackerName: 'Client',
      remoteProjectId: null,
      remoteProjectTitle: null,
      totalSeconds: 3600,
      config: { ...baseConfig, id: 'config-excluded' },
      issueRef: { trackerId: 'config-excluded', remoteIssueId: issueId, cachedTitle: 'Issue' },
      entries: [entry({ id: `entry-${taskId}`, durationSeconds: 3600 })],
      exports: [],
    });
    dayData = makeDay({
      rows: [
        ready('task-going', '42'),
        ready('task-no-activity', '43'),
        { ...ready('task-unlinked', '44'), issueRef: null },
        { ...ready('task-local', '45'), trackerName: null, config: null, issueRef: null },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Dev' }]));

    const wrapper = await mount();
    await chooseActivity(wrapper, 'task-going', '1');
    await wrapper.find('[data-testid="remote-sync-export-button"]').trigger('click');
    await flushPromises();
    // Fixable reasons first, then the deliberate exclusions; each counted once.
    expect(wrapper.findComponent(SyncExportDialog).props('excluded')).toEqual({
      count: 3,
      reasons: [
        'remoteSync.exportDialog.excluded.noActivityChosen',
        'remoteSync.exportDialog.excluded.unlinked',
        'remoteSync.exportDialog.excluded.localProject',
      ],
    });
    expect(wrapper.get('[data-testid="remote-sync-state-task-local"]').text()).toBe(
      'remoteSync.kind.excluded',
    );
    // A missing activity or issue shows in its own field, with no state mark; the chosen one is
    // Ready.
    // No visible mark: the gap shows in the row's own field; screen readers still get the state.
    expect(wrapper.find('[data-testid="remote-sync-state-task-no-activity"]').classes()).toContain(
      'sr-only',
    );
    expect(wrapper.get('[data-testid="remote-sync-state-task-going"]').text()).toBe(
      'remoteSync.kind.ready',
    );
    // No visible mark: the gap shows in the row's own field; screen readers still get the state.
    expect(wrapper.find('[data-testid="remote-sync-state-task-unlinked"]').classes()).toContain(
      'sr-only',
    );
  });

  it('exports with the local task title as the OpenProject comment', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-export',
          taskName: 'Ship feature X',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: {
            ...baseConfig,
            id: 'config-export',
          },
          issueRef: {
            trackerId: 'config-export',
            remoteIssueId: '42',
            cachedTitle: 'Remote issue',
          },
          entries: [entry({ id: 'entry-export', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    csrfFetchMock.mockResolvedValue({
      exportId: 'exp-1',
      remoteLogId: '9001',
      taskId: 'task-export',
      localDate: '2026-03-15',
    });
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Dev' }]));

    const wrapper = await mount();
    await chooseActivity(wrapper, 'task-export', '1');
    await wrapper.find('[data-testid="remote-sync-export-button"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="remote-sync-export-dialog"]').exists()).toBe(true);
    expect(createTimeEntryMock).not.toHaveBeenCalled();
    await wrapper.find('[data-testid="remote-sync-export-confirm"]').trigger('click');
    await flushPromises();
    await flushPromises();

    expect(createTimeEntryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        remoteIssueId: '42',
        spentOn: '2026-03-15',
        activityId: '1',
        comment: 'Ship feature X',
      }),
    );
    expect(createTimeEntryMock).toHaveBeenCalledTimes(1);
    expect(csrfFetchMock).toHaveBeenCalledWith(
      '/api/sync/export',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({
          taskId: 'task-export',
          remoteLogId: '9001',
          entryIds: ['entry-export'],
        }),
      }),
    );
    expect(toastSuccessMock).toHaveBeenCalled();
    expect(wrapper.find('[data-testid="remote-sync-export-dialog"]').exists()).toBe(false);
    // Post-finalize refresh refetches that tracker's day logs and
    // nothing else: the mocked client exposes no account-resolution call to
    // make in the first place.
    expect(fetchTimeLogsMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('does not reassign the local task when title-to-send is edited', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-title',
          taskName: 'Original name',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: { ...baseConfig, id: 'config-title' },
          issueRef: { trackerId: 'config-title', remoteIssueId: '42', cachedTitle: 'Issue' },
          entries: [entry({ id: 'entry-title', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Dev' }]));

    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-sync-task-name-task-title"]').trigger('click');
    await flushPromises();
    const input = wrapper.find<HTMLInputElement>('[data-testid="remote-sync-comment-task-title"]');
    expect(input.exists()).toBe(true);
    await input.setValue('Comment for tracker');
    await input.trigger('blur');
    await flushPromises();
    expect(csrfFetchMock).not.toHaveBeenCalledWith('/api/time-entries/reassign', expect.anything());
  });

  it('shows the overridden comment in the export confirmation', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-comment-dialog',
          taskName: 'Original name',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: { ...baseConfig, id: 'config-comment-dialog' },
          issueRef: {
            trackerId: 'config-comment-dialog',
            remoteIssueId: '42',
            cachedTitle: 'Issue',
          },
          entries: [entry({ id: 'entry-comment-dialog', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Dev' }]));

    const wrapper = await mount();
    await wrapper
      .find('[data-testid="remote-sync-task-name-task-comment-dialog"]')
      .trigger('click');
    await flushPromises();
    const input = wrapper.find<HTMLInputElement>(
      '[data-testid="remote-sync-comment-task-comment-dialog"]',
    );
    await input.setValue('Comment for tracker');
    await input.trigger('blur');
    await flushPromises();
    await chooseActivity(wrapper, 'task-comment-dialog', '1');
    await wrapper.find('[data-testid="remote-sync-export-button"]').trigger('click');
    await flushPromises();

    const row = wrapper.get('[data-testid="remote-sync-export-row-task-comment-dialog"]');
    expect(row.text()).toContain('Comment for tracker');
    expect(row.text()).not.toContain('Original name');
  });

  it('restores the last committed title-to-send when edit is cancelled', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-title-esc',
          taskName: 'Original name',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: { ...baseConfig, id: 'config-title-esc' },
          issueRef: { trackerId: 'config-title-esc', remoteIssueId: '42', cachedTitle: 'Issue' },
          entries: [entry({ id: 'entry-title-esc', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Dev' }]));

    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-sync-task-name-task-title-esc"]').trigger('click');
    await flushPromises();
    let input = wrapper.find<HTMLInputElement>(
      '[data-testid="remote-sync-comment-task-title-esc"]',
    );
    await input.setValue('Committed comment');
    await input.trigger('blur');
    await flushPromises();
    expect(
      wrapper.find<HTMLInputElement>('[data-testid="remote-sync-task-name-task-title-esc"]').element
        .value,
    ).toContain('Committed comment');

    await wrapper.find('[data-testid="remote-sync-task-name-task-title-esc"]').trigger('click');
    await flushPromises();
    input = wrapper.find<HTMLInputElement>('[data-testid="remote-sync-comment-task-title-esc"]');
    await input.setValue('Accidental edit');
    await input.trigger('keydown.esc');
    await flushPromises();
    expect(
      wrapper.find<HTMLInputElement>('[data-testid="remote-sync-task-name-task-title-esc"]').element
        .value,
    ).toContain('Committed comment');
  });

  it('renders the empty state when there are no entries for the day', async () => {
    dayData = makeDay();
    dollarFetchMock.mockResolvedValue(dayData);

    const wrapper = await mount();
    expect(wrapper.find('[data-testid="remote-sync-empty-state"]').exists()).toBe(true);
  });

  it('renders the read-only untitled bucket separately from task rows', async () => {
    dayData = makeDay({ untitledTotalSeconds: 900 });
    dollarFetchMock.mockResolvedValue(dayData);

    const wrapper = await mount();
    expect(wrapper.find('[data-testid="remote-sync-untitled-row"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-untitled-duration"]').text()).toContain('0:15');
  });

  it('shows the day total and an in-tracker estimate without counting blocked and untitled time for export', async () => {
    dayData = makeDay({
      untitledTotalSeconds: 300,
      rows: [
        {
          taskId: 'task-sum-ok',
          taskName: 'Ready',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: { ...baseConfig, id: 'config-sum' },
          issueRef: { trackerId: 'config-sum', remoteIssueId: '1', cachedTitle: 'Issue' },
          entries: [entry({ id: 'e-sum-ok', durationSeconds: 3600 })],
          exports: [],
        },
        {
          taskId: 'task-sum-blocked',
          taskName: 'Blocked',
          projectName: 'Local Project',
          trackerName: null,
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 600,
          config: null,
          issueRef: null,
          entries: [entry({ id: 'e-sum-blocked', durationSeconds: 600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Dev' }]));

    const wrapper = await mount();
    await chooseActivity(wrapper, 'task-sum-ok', '1');
    expect(wrapper.find('[data-testid="remote-sync-total-day"]').text()).toContain('1:15');
    expect(wrapper.find('[data-testid="remote-sync-total-in-tracker-parts"]').text()).toContain(
      '1:00',
    );
    expect(wrapper.find('[data-testid="remote-sync-untitled-duration"]').text()).toContain('0:05');
    expect(wrapper.find('[data-testid="remote-sync-state-task-sum-blocked"]').text()).toContain(
      'remoteSync.kind.excluded',
    );

    expect(wrapper.find('[data-testid="remote-sync-total-in-tracker"]').exists()).toBe(true);
  });

  it('adds the running entry to the day total and splits the caption into completed and running', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-running',
          taskName: 'Running',
          projectName: 'Local Project',
          trackerName: null,
          remoteProjectId: null,
          remoteProjectTitle: null,
          // The server counts the running entry into the task's total; only completed entries
          // are listed.
          totalSeconds: 3600 + 1800,
          config: null,
          issueRef: null,
          entries: [entry({ id: 'e-running-done', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    const running = useState<TimeEntryDto | null>('timer-running-entry');
    const elapsed = useState<number>('timer-elapsed-seconds');
    running.value = {
      id: 'e-running-now',
      taskId: 'task-running',
      taskName: 'Running',
      projectId: null,
      projectName: null,
      startedAt: '2026-03-15T10:00:00.000Z',
      stoppedAt: null,
    };
    elapsed.value = 1800;
    try {
      const wrapper = await mount();
      expect(wrapper.find('[data-testid="remote-sync-total-day"]').text()).toContain('1:30');
      const parts = wrapper.get('[data-testid="remote-sync-total-day-parts"]').text();
      expect(parts).toContain('1:00');
      expect(parts).toContain('0:30');
      expect(wrapper.get('[data-testid="remote-sync-tracked-task-running"]').text()).toBe('1:00');
    } finally {
      running.value = null;
      elapsed.value = 0;
    }
  });

  it('keeps the day total while the day reloads after its running entry stops', async () => {
    const runningRow = (completedSeconds: number, entries: RemoteSyncDayEntryDto[]) => ({
      taskId: 'task-running',
      taskName: 'Running',
      projectName: 'Local Project',
      trackerName: null,
      remoteProjectId: null,
      remoteProjectTitle: null,
      totalSeconds: completedSeconds,
      config: null,
      issueRef: null,
      entries,
      exports: [],
    });
    dayData = makeDay({
      rows: [runningRow(3600 + 1800, [entry({ id: 'e-done', durationSeconds: 3600 })])],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    const running = useState<TimeEntryDto | null>('timer-running-entry');
    const elapsed = useState<number>('timer-elapsed-seconds');
    running.value = {
      id: 'e-running-now',
      taskId: 'task-running',
      taskName: 'Running',
      projectId: null,
      projectName: null,
      startedAt: '2026-03-15T10:00:00.000Z',
      stoppedAt: null,
    };
    elapsed.value = 1800;
    try {
      const wrapper = await mount();
      const total = () => wrapper.get('[data-testid="remote-sync-total-day"]').text();
      expect(total()).toContain('1:30');

      // Stop: the timer clears at once, the reloaded day arrives later.
      let resolveReload: (day: RemoteSyncDayDto) => void = () => {};
      dollarFetchMock.mockImplementation(
        () => new Promise<RemoteSyncDayDto>((resolve) => (resolveReload = resolve)),
      );
      running.value = null;
      elapsed.value = 0;
      await flushPromises();
      expect(total()).toContain('1:30');

      resolveReload(
        makeDay({
          rows: [
            runningRow(5400, [
              entry({ id: 'e-done', durationSeconds: 3600 }),
              entry({ id: 'e-running-now', durationSeconds: 1800 }),
            ]),
          ],
        }),
      );
      await flushPromises();
      await flushPromises();
      expect(total()).toContain('1:30');
      expect(wrapper.get('[data-testid="remote-sync-tracked-task-running"]').text()).toBe('1:30');
    } finally {
      running.value = null;
      elapsed.value = 0;
    }
  });

  it('counts a Ready row in the in-tracker estimate before its activity is chosen', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-no-activity-yet',
          taskName: 'Ready',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: { ...baseConfig, id: 'config-no-activity-yet' },
          issueRef: {
            trackerId: 'config-no-activity-yet',
            remoteIssueId: '1',
            cachedTitle: 'Issue',
          },
          entries: [entry({ id: 'e-no-activity-yet', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Dev' }]));

    const wrapper = await mount();
    await flushPromises();
    expect(wrapper.find('[data-testid="remote-sync-to-send-task-no-activity-yet"]').text()).toBe(
      '1:00',
    );
    // The forecast names the time awaiting an activity and what the trackers hold once exported.
    const parts = wrapper.find('[data-testid="remote-sync-total-in-tracker-parts"]').text();
    expect(parts).toMatch(/1:00\s+remoteSync\.inTrackerAwaitingActivity/);
    expect(parts).toMatch(/1:00\s+remoteSync\.inTrackerIfExported/);
    expect(parts).not.toContain('remoteSync.inTrackerToSend');
  });

  it('shows a no-comment placeholder for remote logs without comments', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-comment',
          taskName: 'Comment Task',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 1800,
          config: { ...baseConfig, id: 'config-comment' },
          issueRef: { trackerId: 'config-comment', remoteIssueId: '55', cachedTitle: 'Issue' },
          entries: [entry({ id: 'entry-comment', durationSeconds: 1800 })],
          exports: [],
        },
      ],
    });
    dollarFetchMock.mockResolvedValue(dayData);
    fetchTimeLogsMock.mockResolvedValue([
      {
        remoteLogId: 'log-empty-comment',
        remoteIssueId: '55',
        spentOn: '2026-03-15',
        durationSeconds: 900,
        activityId: '1',
        activityName: 'Dev',
        comment: null,
        remoteUserId: '7',
      },
    ]);
    fetchMock.mockResolvedValue(activitiesPayload([{ id: 1, name: 'Dev' }]));

    const wrapper = await mount();
    await expandRow(wrapper, 'task-comment');
    expect(
      wrapper.find('[data-testid="remote-sync-remote-log-comment-log-empty-comment"]').text(),
    ).toBe('remoteSync.remoteLogNoComment');
  });
});

describe('SyncDayHeader', () => {
  function mountHeader() {
    return mountSuspended(SyncDayHeader, {
      props: {
        date: '2026-03-15',
        dateLabel: 'Sunday, March 15, 2026',
        dateLabelShort: 'Sun, Mar 15, 2026',
        exportLabel: 'Export',
        exportDisabled: false,
      },
      global: {
        stubs: {
          UPopover: PopoverStub,
          UButton: ButtonStub,
          UTooltip: TooltipStub,
          UCalendar: CalendarStub,
        },
      },
    });
  }

  it('emits navigate for a different picked day and closes without emitting for the same day', async () => {
    const wrapper = await mountHeader();
    const calendar = wrapper.findComponent(CalendarStub);

    await calendar.vm.$emit('update:modelValue', new CalendarDate(2026, 3, 15));
    expect(wrapper.emitted('navigate')).toBeUndefined();

    await calendar.vm.$emit('update:modelValue', new CalendarDate(2026, 3, 20));
    expect(wrapper.emitted('navigate')).toEqual([['2026-03-20']]);
  });
});
