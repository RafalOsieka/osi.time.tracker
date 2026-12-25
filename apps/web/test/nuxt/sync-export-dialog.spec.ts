import { describe, expect, it } from 'vitest';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import SyncExportDialog from '../../app/components/sync/SyncExportDialog.vue';
import type { ExportDialogIncludedRow } from '../../app/components/sync/SyncExportDialog.vue';

function item(
  taskId: string,
  comment: string,
  toSendSeconds: number,
  destination: Partial<ExportDialogIncludedRow> = {},
): ExportDialogIncludedRow {
  return {
    taskId,
    comment,
    toSendSeconds,
    trackerName: null,
    issueId: null,
    activityName: null,
    ...destination,
  };
}

/** The dialog's own parts: its description (a prop), body and footer. */
const MODAL_STUB = {
  props: ['description'],
  template:
    '<div><p data-testid="modal-description">{{ description }}</p><slot name="body" /><slot name="footer" /></div>',
};

describe('SyncExportDialog', () => {
  it('lists comments, durations, destinations and the batch total', async () => {
    const wrapper = await mountSuspended(SyncExportDialog, {
      props: {
        open: true,
        dateLabel: 'December 3',
        included: [
          item('a', 'Override for Alpha', 1800, {
            trackerName: 'Acme OpenProject',
            issueId: '4821',
            activityName: 'Development',
          }),
          item('b', 'Beta', 900, { trackerName: 'Globex Redmine' }),
          item('c', 'Gamma', 600, { trackerName: 'Acme OpenProject' }),
        ],
        toSendSeconds: 3300,
        isRunning: false,
        completedCount: 0,
        totalCount: 3,
      },
      global: { stubs: { UModal: MODAL_STUB } },
    });
    // The description counts the Remote logs and names each Tracker once.
    expect(wrapper.get('[data-testid="modal-description"]').text()).toBe(
      'Creates 3 remote logs in Acme OpenProject and Globex Redmine for December 3.',
    );
    expect(wrapper.get('[data-testid="remote-sync-export-row-a"]').text()).toContain(
      'Override for Alpha',
    );
    expect(wrapper.get('[data-testid="remote-sync-export-row-a"]').text()).toContain('0:30');
    // The facts read as separate pieces: Tracker, issue and activity.
    expect(wrapper.get('[data-testid="remote-sync-export-destination-tracker-a"]').text()).toBe(
      'Acme OpenProject',
    );
    expect(wrapper.get('[data-testid="remote-sync-export-destination-issue-a"]').text()).toBe(
      '#4821',
    );
    expect(wrapper.get('[data-testid="remote-sync-export-destination-activity-a"]').text()).toBe(
      'Development',
    );
    expect(wrapper.find('[data-testid="remote-sync-export-destination-issue-b"]').exists()).toBe(
      false,
    );
    expect(wrapper.get('[data-testid="remote-sync-export-dialog-to-send"]').text()).toContain(
      '0:55',
    );
    expect(wrapper.find('[data-testid="remote-sync-export-not-ready"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="remote-sync-export-confirm"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('counts the tasks left out by reason without listing them', async () => {
    const wrapper = await mountSuspended(SyncExportDialog, {
      props: {
        open: true,
        dateLabel: 'December 3',
        included: [item('a', 'Alpha', 1800, { trackerName: 'Acme OpenProject' })],
        toSendSeconds: 1800,
        excluded: { count: 4, reasons: ['3 without an activity', '1 in a local project'] },
        isRunning: false,
        completedCount: 0,
        totalCount: 1,
      },
      global: { stubs: { UModal: MODAL_STUB } },
    });
    // How many are left out, then one line per reason.
    const leftOut = wrapper.get('[data-testid="remote-sync-export-not-ready"]').findAll('p');
    expect(leftOut.map((line) => line.text())).toEqual([
      '4 tasks won’t be exported',
      '3 without an activity',
      '1 in a local project',
    ]);
    // One Task: the description speaks of it in the singular.
    expect(wrapper.get('[data-testid="modal-description"]').text()).toBe(
      'Creates 1 remote log in Acme OpenProject for December 3.',
    );
    expect(wrapper.findAll('[data-testid^="remote-sync-export-row-"]')).toHaveLength(1);
    // One Task: its row already shows the duration, so no separate total repeats it.
    expect(wrapper.find('[data-testid="remote-sync-export-dialog-to-send"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('keeps footer actions while running, with confirm loading and cancel disabled', async () => {
    const wrapper = await mountSuspended(SyncExportDialog, {
      props: {
        open: true,
        dateLabel: 'December 3',
        included: [item('a', 'Alpha', 1800)],
        toSendSeconds: 1800,
        isRunning: true,
        completedCount: 0,
        totalCount: 1,
      },
      global: {
        stubs: {
          UModal: MODAL_STUB,
          UButton: {
            props: ['label', 'loading', 'disabled'],
            emits: ['click'],
            template:
              '<button v-bind="$attrs" :disabled="disabled || loading" :data-loading="loading ? \'true\' : undefined" @click="$emit(\'click\')">{{ label }}</button>',
          },
        },
      },
    });
    expect(wrapper.find('[data-testid="remote-sync-export-progress"]').exists()).toBe(true);
    expect(
      wrapper.get('[data-testid="remote-sync-export-confirm"]').attributes('data-loading'),
    ).toBe('true');
    expect(
      wrapper.get('[data-testid="remote-sync-export-cancel"]').attributes('disabled'),
    ).toBeDefined();
    wrapper.unmount();
  });
});
