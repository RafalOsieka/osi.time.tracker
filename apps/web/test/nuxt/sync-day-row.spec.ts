import { describe, expect, it, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime';
import SyncDayRow from '../../app/components/sync/SyncDayRow.vue';
import { PHONE_MEDIA_QUERY } from '../../app/composables/use-media-query';

mockNuxtImport('useI18n', () => () => ({ t: (key: string) => key }));

type RowProps = InstanceType<typeof SyncDayRow>['$props'];

/** A Local project's row: nothing to link, no Activity, no Export duration. */
const localRow = {
  row: {
    taskId: 'task',
    taskName: 'Code review',
    projectName: 'Internal',
    trackerName: null,
    remoteProjectId: null,
    remoteProjectTitle: null,
    totalSeconds: 2700,
    config: null,
    issueRef: null,
    entries: [],
    exports: [],
  },
  expanded: false,
  canEdit: false,
  showEditors: false,
  kindLabel: 'Not exported',
  kind: 'excluded',
  reason: '',
  issueTitle: null,
  issueId: null,
  issueReason: 'Local project',
  showLinkPicker: false,
  pickerConfig: null,
  comment: '',
  editingTitle: false,
  trackedLabel: '0:45',
  toSendLabel: '0:00',
  deltaLabel: '0:00',
  editingToSend: false,
  toSendInput: '',
  activityLoading: false,
  activityError: false,
  activityOptions: [],
  selectedActivityId: undefined,
  noActivity: false,
} satisfies RowProps;

async function mountRow(props: RowProps) {
  return mountSuspended(SyncDayRow, {
    props,
    global: { stubs: { UTooltip: { template: '<span><slot /></span>' } } },
  });
}

/** The line-3 cells: the Activity and the Export duration. */
function lineThree(wrapper: Awaited<ReturnType<typeof mountRow>>) {
  return [
    wrapper.get('[data-testid="remote-sync-activity-select-task"]'),
    wrapper.get('[data-testid="remote-sync-row-duration-task"]'),
  ].map((element) => element.element.closest('[role="cell"]'));
}

describe('SyncDayRow on a phone', () => {
  it('runs the issue across to Tracked time, which it shows on its first line', async () => {
    const wrapper = await mountRow({
      ...localRow,
      kind: 'pending',
      showEditors: true,
      canEdit: true,
      issueTitle: 'Invoice list',
      issueId: '4821',
      issueReason: null,
    });
    const issueCell = wrapper
      .get('[data-testid="remote-sync-issue-task"]')
      .element.closest('[role="cell"]');
    expect(issueCell?.getAttribute('style')).toContain('--narrow-col: 2 / 4');
    const shown = issueCell?.querySelector('[aria-hidden="true"]');
    expect(shown?.textContent?.trim()).toBe('0:45');
    // The Tracked time cell stays for screen readers only there.
    const trackedCell = wrapper
      .get('[data-testid="remote-sync-tracked-task"]')
      .element.closest('[role="cell"]');
    expect(trackedCell?.classList.contains('@max-[40rem]/list:sr-only')).toBe(true);
  });

  it('leaves out line 3 when the row has nothing to set, keeping it for screen readers', async () => {
    const wrapper = await mountRow(localRow);
    for (const cell of lineThree(wrapper)) {
      expect(cell?.classList.contains('@max-[40rem]/list:sr-only')).toBe(true);
    }
  });

  it('keeps line 3 on a row with an Activity to set', async () => {
    const wrapper = await mountRow({
      ...localRow,
      kind: 'pending',
      showEditors: true,
      canEdit: true,
      issueTitle: 'Invoice list',
      issueId: '4821',
      issueReason: null,
      activityOptions: [{ id: 'dev', name: 'Development' }],
    });
    for (const cell of lineThree(wrapper)) {
      expect(cell?.classList.contains('@max-[40rem]/list:sr-only')).toBe(false);
    }
  });

  it('shows the short placeholder in an empty Activity, which keeps its full name', async () => {
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = matchMedia(query);
      Object.defineProperty(list, 'matches', { value: query === PHONE_MEDIA_QUERY });
      return list;
    });
    try {
      const wrapper = await mountRow({
        ...localRow,
        kind: 'blocked',
        showEditors: true,
        canEdit: true,
        issueTitle: 'Invoice list',
        issueId: '4821',
        issueReason: null,
        activityOptions: [{ id: 'dev', name: 'Development' }],
      });
      const field = wrapper.get('[data-testid="remote-sync-activity-select-task"]');
      expect(field.text()).toBe('remoteSync.activityEmptyOptionShort');
      expect(field.attributes('aria-label')).toBe('remoteSync.activityLabel');
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('SyncDayRow state', () => {
  it('opens the state’s explanation on a tap under a coarse pointer', async () => {
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = matchMedia(query);
      Object.defineProperty(list, 'matches', { value: query === '(pointer: coarse)' });
      return list;
    });
    const wrapper = await mountRow({ ...localRow, kindLabel: 'Excluded', reason: 'Local project' });
    const text = (testid: string) =>
      document.body.querySelector(`[data-testid="${testid}"]`)?.textContent?.trim();
    await flushPromises();
    expect(text('remote-sync-state-reason-task')).toBeUndefined();

    await wrapper.get('[data-testid="remote-sync-state-task"]').trigger('click');
    await flushPromises();
    // The state is the popover's title, the reason its own sentence under it.
    expect(text('remote-sync-state-title-task')).toBe('Excluded');
    expect(text('remote-sync-state-reason-task')).toBe('Local project');
    wrapper.unmount();
    vi.restoreAllMocks();
  });
});
