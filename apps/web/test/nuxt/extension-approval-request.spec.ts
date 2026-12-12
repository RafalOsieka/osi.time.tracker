import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime';
import SyncDayRow from '../../app/components/sync/SyncDayRow.vue';
import SyncRowDetail from '../../app/components/sync/SyncRowDetail.vue';
import type { DestinationSelector } from '@osi/time-tracker-extension-protocol';
import {
  suggestionKey,
  type ExtensionSuggestionState,
} from '../../app/composables/use-extension-suggestion';
import type { ExtensionSuggestionOutcome } from '../../app/utils/remote/extension-suggestion';

interface FakeSuggestionState {
  outcome: ExtensionSuggestionOutcome;
  suggested: DestinationSelector[];
}

const state = vi.hoisted((): FakeSuggestionState => ({
  outcome: { status: 'queued' },
  suggested: [],
}));

// The composable's own behavior is unit-tested; here it records requests and replays an outcome.
mockNuxtImport('useExtensionSuggestion', () => (onAlreadyApproved: () => void) => {
  const states = ref<Record<string, ExtensionSuggestionState>>({});
  return {
    states,
    request: async (destination: DestinationSelector) => {
      state.suggested.push(destination);
      if (state.outcome.status === 'alreadyApproved') {
        onAlreadyApproved();
        return;
      }
      states.value = { ...states.value, [suggestionKey(destination)]: state.outcome };
    },
  };
});

mockNuxtImport('useI18n', () => () => ({ t: (key: string) => key }));

// oxlint-disable-next-line anti-slop/no-module-mocking -- Nuxt i18n is not injectable in this nuxt test
vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>();
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) };
});

const stubs = {
  UPopover: { template: '<div><slot /><slot name="content" /></div>' },
  UTooltip: { template: '<span><slot /></span>' },
};

describe('request approval in the extension', () => {
  beforeEach(() => {
    state.suggested = [];
    state.outcome = { status: 'queued' };
  });

  it('offers the request next to recheck when sync fails on an unapproved tracker', async () => {
    const wrapper = await mountSuspended(SyncRowDetail, {
      props: {
        taskId: 'task',
        entries: [],
        showRemoteLogs: true,
        remoteLogs: [],
        remoteLogsLoading: false,
        remoteLogsErrorKey: 'error.extensionDestinationUnapproved',
        remoteLogsLoaded: true,
        exportRecords: [],
        trackerId: 'cfg',
        trackerDestination: { provider: 'redmine', baseUrl: 'https://rm.example.com' },
        canReconcile: false,
        busy: false,
        formatEntryStart: (iso: string) => iso,
        formatEntryStop: (iso: string) => iso,
      },
      global: { stubs },
    });
    expect(wrapper.find('[data-testid="remote-sync-remote-logs-retry-task"]').exists()).toBe(true);
    await wrapper.get('[data-testid="remote-sync-remote-logs-request-task"]').trigger('click');
    await flushPromises();
    expect(state.suggested).toEqual([{ provider: 'redmine', baseUrl: 'https://rm.example.com' }]);

    await wrapper.setProps({ remoteLogsErrorKey: 'error.extensionIncompatible' });
    expect(wrapper.find('[data-testid="remote-sync-remote-logs-request-task"]').exists()).toBe(
      false,
    );
  });

  it('offers the request on a day row whose activity fetch hit an unapproved tracker', async () => {
    const config = {
      id: 'cfg',
      name: '',
      systemType: 'redmine' as const,
      baseUrl: 'https://rm.example.com',
      directBrowserAccess: false,
      roundingRule: 'none' as const,
      createdAt: '',
      updatedAt: '',
    };
    const wrapper = await mountSuspended(SyncDayRow, {
      props: {
        row: {
          taskId: 'task',
          taskName: 'Task',
          projectName: 'Project',
          trackerName: 'Tracker',
          remoteProjectId: null,
          remoteProjectTitle: null,
          totalSeconds: 60,
          config: null,
          issueRef: { trackerId: 'tracker-1', remoteIssueId: '42', cachedTitle: 'Linked' },
          entries: [],
          exports: [],
        },
        expanded: false,
        canEdit: false,
        showEditors: false,
        kindLabel: 'Needs attention',
        kind: 'blocked',
        reason: '',
        issueTitle: 'Linked',
        issueId: '42',
        showLinkPicker: false,
        pickerConfig: config,
        comment: '',
        editingTitle: false,
        trackedLabel: '1m',
        toSendLabel: '1m',
        deltaLabel: '0m',
        editingToSend: false,
        toSendInput: '',
        activityLoading: false,
        activityError: true,
        activityErrorKey: 'error.extensionDestinationUnapproved',
        activityOptions: [],
        selectedActivityId: undefined,
        noActivity: false,
      },
      global: { stubs },
    });
    await wrapper.get('[data-testid="remote-sync-activity-request-task"]').trigger('click');
    await flushPromises();
    expect(state.suggested).toEqual([{ provider: 'redmine', baseUrl: 'https://rm.example.com' }]);
    expect(wrapper.find('[data-testid="remote-sync-activity-request-task-queued"]').exists()).toBe(
      true,
    );
  });
});
