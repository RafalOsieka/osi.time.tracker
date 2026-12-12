import { describe, expect, it, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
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
import {
  PENDING_CREATE_STORAGE_KEY,
  type PendingCreateMarker,
} from '../../app/utils/remote/pending-creates';
import type { TimeEntryDto } from '../../shared/types/time-entry';
import { FakeTracker } from '../support/fake-tracker';
import { installFakeTracker } from '../support/install-fake-tracker';

const csrfFetchMock = vi.hoisted(() => vi.fn());
const dollarFetchMock = vi.hoisted(() => vi.fn());
const confirmMock = vi.hoisted(() => vi.fn(async () => true));
const toastSuccessMock = vi.hoisted(() => vi.fn());
const toastErrorMock = vi.hoisted(() => vi.fn());
const toastWarningMock = vi.hoisted(() => vi.fn());

// oxlint-disable-next-line anti-slop/no-module-mocking -- `$fetch`/`ofetch` is a Nuxt global without a project DI port
vi.mock('ofetch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ofetch')>();
  return { ...actual, $fetch: Object.assign(csrfFetchMock, { create: () => csrfFetchMock }) };
});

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

/** The Activities the fake Tracker offers, written the way the old fixtures listed them. */
function activityOptions(options: Array<{ id: number; name: string }> = [{ id: 1, name: 'Dev' }]) {
  return options.map(({ id, name }) => ({ id: String(id), name }));
}

async function mount() {
  const wrapper = await mountSuspended(RemoteSyncPage, {
    global: { plugins: [testI18n()], stubs },
  });
  onTestFinished(() => {
    wrapper.unmount();
    clearNuxtData();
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
  let remote: FakeTracker;

  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    remote = new FakeTracker({ activities: activityOptions() });
    installFakeTracker(remote);
    csrfFetchMock.mockReset();
    dollarFetchMock.mockReset();
    confirmMock.mockReset();
    confirmMock.mockImplementation(async (options?: AppConfirmOptions) => {
      await options?.onConfirm?.();
      return true;
    });
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
    toastWarningMock.mockReset();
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
    remote.activities = activityOptions([{ id: 1, name: 'Dev' }]);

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
    remote.hold('getActivityOptions');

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
    remote.activities = activityOptions([{ id: 1, name: 'Dev' }]);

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
    remote.failNext('getActivityOptions', new Error('down'));

    const wrapper = await mount();
    expect(wrapper.find('[data-testid="remote-sync-activity-error-task-4"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-activity-retry-task-4"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-state-task-4"]').text()).toBe(
      'remoteSync.kind.blocked',
    );

    await wrapper.find('[data-testid="remote-sync-activity-retry-task-4"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="remote-sync-activity-error-task-4"]').exists()).toBe(false);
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
    remote.failNext('getActivityOptions', new Error('down'));
    remote.failNext('fetchTimeLogs', new Error('down'));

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

    await wrapper.find('[data-testid="remote-sync-retry-failed"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="remote-sync-total-in-tracker-unavailable"]').exists()).toBe(
      false,
    );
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
    remote.activities = activityOptions([]);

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
    remote.activities = activityOptions();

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
    expect(remote.calls).toEqual([]);

    await wrapper.find('[data-testid="remote-sync-export-button"]').trigger('click');
    await flushPromises();
    expect(wrapper.findComponent(SyncExportDialog).props('excluded')).toEqual({
      count: 1,
      reasons: ['remoteSync.exportDialog.excluded.issueInOtherTracker'],
    });
  });

  it('lists the day’s Remote logs of a linked row and matches one after confirmation', async () => {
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
    remote.logs = [
      {
        remoteLogId: '11',
        remoteIssueId: '42',
        spentOn: '2026-03-15',
        durationSeconds: 3600,
        activityId: '9',
        activityName: 'Development',
        comment: 'Redmine Task',
        remoteUserId: '7',
        remoteIssueTitle: null,
      },
    ];
    remote.activities = activityOptions([{ id: 9, name: 'Development' }]);

    const wrapper = await mount();
    await expandRow(wrapper, 'task-redmine-logs');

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
    remote.logs = [
      {
        remoteLogId: '11',
        remoteIssueId: '42',
        spentOn: '2026-03-15',
        durationSeconds: 3600,
        activityId: '1',
        activityName: 'Development',
        comment: null,
        remoteUserId: '7',
        remoteIssueTitle: null,
      },
    ];
    remote.activities = activityOptions([{ id: 1, name: 'Development' }]);
    // Removing the Export record on the server leaves the day without it.
    csrfFetchMock.mockImplementation(async () => {
      dayData = makeDay({ rows: [{ ...sentRow, exports: [] }] });
      return { exportId: 'exp-prior', cleaned: true };
    });

    const wrapper = await mount();
    await expandRow(wrapper, 'task-del');
    await wrapper.get('[data-testid="remote-sync-delete-entry-11"]').trigger('click');
    await flushPromises();
    expect(remote.calls).toContainEqual({ operation: 'deleteTimeEntry', args: ['11'] });
    expect(csrfFetchMock).toHaveBeenCalledWith(
      '/api/sync/export',
      expect.objectContaining({ method: 'DELETE', body: { exportId: 'exp-prior' } }),
    );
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
    remote.logs = [];
    remote.activities = activityOptions([{ id: 1, name: 'Development' }]);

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
    remote.activities = activityOptions([{ id: 1, name: 'Dev' }]);

    const wrapper = await mount();
    await chooseActivity(wrapper, 'task-export', '1');
    await wrapper.find('[data-testid="remote-sync-export-button"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="remote-sync-export-dialog"]').exists()).toBe(true);
    expect(remote.callsOf('createTimeEntry')).toEqual([]);
    await wrapper.find('[data-testid="remote-sync-export-confirm"]').trigger('click');
    await flushPromises();
    await flushPromises();

    expect(remote.callsOf('createTimeEntry').map((call) => call.args[0])).toEqual([
      expect.objectContaining({
        remoteIssueId: '42',
        spentOn: '2026-03-15',
        activityId: '1',
        comment: 'Ship feature X',
      }),
    ]);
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
  });

  it('shows an Unverified Export with its reason and exports it again only after a warning', async () => {
    dayData = makeDay({
      rows: [
        {
          taskId: 'task-lost',
          taskName: 'Lost export',
          projectName: 'Project',
          trackerName: 'Client',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 3600,
          config: baseConfig,
          issueRef: { trackerId: baseConfig.id, remoteIssueId: '42', cachedTitle: 'Issue' },
          entries: [entry({ id: 'entry-lost', durationSeconds: 3600 })],
          exports: [],
        },
      ],
    });
    const lost: PendingCreateMarker = {
      trackerId: baseConfig.id,
      taskId: 'task-lost',
      spentOn: '2026-03-15',
      exportRequestKey: 'lost-key',
      entryIds: ['entry-lost'],
      recovery: {
        attemptId: 'lost-attempt',
        status: 'unknown',
        config: { ...baseConfig, name: 'Client', createdAt: '', updatedAt: '' },
        payload: {
          taskId: 'task-lost',
          localDate: '2026-03-15',
          remoteIssueId: '42',
          exportDurationSeconds: 3600,
          requiredFieldValues: { activity: '1' },
          entryIds: ['entry-lost'],
          exportRequestKey: 'lost-key',
          comment: 'Lost export',
        },
      },
    };
    window.localStorage.setItem(PENDING_CREATE_STORAGE_KEY, JSON.stringify([lost]));
    dollarFetchMock.mockResolvedValue(dayData);
    csrfFetchMock.mockResolvedValue({ exportId: 'exp-again', remoteLogId: '9001' });

    const wrapper = await mount();

    // The browser's store answers behind a Web Lock, after the day has rendered.
    await vi.waitFor(() =>
      expect(wrapper.find('[data-testid="remote-sync-state-task-lost"]').text()).toBe(
        'remoteSync.kind.blocked',
      ),
    );
    expect(wrapper.find('[data-testid="remote-sync-notice-text-task-lost"]').text()).toBe(
      'remoteSync.state.unverified',
    );
    // It opens on the day's Remote logs, where the lost Export's one can be matched.
    expect(wrapper.find('[data-testid="remote-sync-detail-task-lost"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-sync-export-button"]').attributes()).toHaveProperty(
      'disabled',
    );

    confirmMock.mockImplementationOnce(async () => false);
    await wrapper.find('[data-testid="remote-sync-export-again-task-lost"]').trigger('click');
    await flushPromises();
    expect(remote.callsOf('createTimeEntry')).toEqual([]);

    await wrapper.find('[data-testid="remote-sync-export-again-task-lost"]').trigger('click');
    await flushPromises();

    expect(confirmMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'remoteSync.exportAgainConfirmTitle',
        confirmLabel: 'remoteSync.exportAgain',
      }),
    );
    expect(remote.callsOf('createTimeEntry')).toHaveLength(1);
    expect(toastSuccessMock).toHaveBeenCalledWith('remoteSync.exportAgainSuccessToast');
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
    remote.activities = activityOptions([{ id: 1, name: 'Dev' }]);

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
    remote.activities = activityOptions([{ id: 1, name: 'Dev' }]);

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
    remote.activities = activityOptions([{ id: 1, name: 'Dev' }]);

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
    remote.activities = activityOptions([{ id: 1, name: 'Dev' }]);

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
    remote.logs = [
      {
        remoteLogId: 'log-empty-comment',
        remoteIssueId: '55',
        spentOn: '2026-03-15',
        durationSeconds: 900,
        activityId: '1',
        activityName: 'Dev',
        comment: null,
        remoteUserId: '7',
        remoteIssueTitle: null,
      },
    ];
    remote.activities = activityOptions([{ id: 1, name: 'Dev' }]);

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
