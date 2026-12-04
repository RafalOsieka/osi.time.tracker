import { describe, expect, it, vi, beforeEach } from 'vitest';
import { computed } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime';
import ExtensionStatusFooter from '../../app/components/ExtensionStatusFooter.vue';
import type {
  ExtensionAggregateState,
  ExtensionReadinessSnapshot,
} from '../../app/utils/remote/extension-readiness';

const state = vi.hoisted(() => {
  const snapshot: ExtensionReadinessSnapshot = {
    connection: 'ready',
    messageKey: 'layout.extensionStatus.notRequired',
    aggregate: 'neutral',
    trackers: [],
  };
  return { snapshot, recheck: vi.fn() };
});

mockNuxtImport('useExtensionReadiness', () => () => ({
  snapshot: computed(() => state.snapshot),
  aggregate: computed(() => state.snapshot.aggregate),
  recheck: state.recheck,
}));

// oxlint-disable-next-line anti-slop/no-module-mocking -- Nuxt i18n is not injectable in this nuxt test
vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>();
  return {
    ...actual,
    useI18n: () => ({ t: (key: string, params?: { status?: string }) => params?.status ?? key }),
  };
});

const PopoverStub = {
  props: {
    open: { type: Boolean, default: false },
    content: { type: Object, default: undefined },
  },
  emits: ['update:open'],
  template: `
    <div>
      <div
        data-testid="popover-trigger"
        @mouseenter="$emit('update:open', true)"
        @focusin="$emit('update:open', true)"
        @click="$emit('update:open', true)"
      >
        <slot />
      </div>
      <div
        v-if="open"
        data-testid="extension-status-popover-host"
        :data-side="content?.side"
        :data-align="content?.align"
      >
        <slot name="content" />
      </div>
    </div>
  `,
};

const stubs = {
  UPopover: PopoverStub,
  UButton: {
    props: ['label', 'icon', 'square', 'block', 'size', 'ui'],
    template:
      '<button type="button" v-bind="$attrs" @click="$emit(\'click\')" @focus="$emit(\'focus\')"><slot name="leading" />{{ label }}<slot /></button>',
  },
  UIcon: {
    props: ['name'],
    template: '<span v-bind="$attrs" :data-icon="name" />',
  },
};

const requiredTracker = {
  id: 'req',
  name: 'Required Tracker',
  systemType: 'openproject' as const,
  baseUrl: 'https://req.example.com',
  directBrowserAccess: false,
  destinationApproved: false,
};

const optionalTracker = {
  id: 'opt',
  name: 'Optional Tracker',
  systemType: 'redmine' as const,
  baseUrl: 'https://opt.example.com',
  directBrowserAccess: true,
  destinationApproved: false,
};

async function mountFooter(collapsed = false, attachTo?: HTMLElement) {
  return mountSuspended(ExtensionStatusFooter, {
    props: { collapsed },
    global: { stubs },
    attachTo,
  });
}

describe('ExtensionStatusFooter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.snapshot = {
      connection: 'ready',
      messageKey: 'layout.extensionStatus.notRequired',
      aggregate: 'neutral',
      trackers: [],
    };
  });

  it.each([
    ['neutral', 'layout.extensionStatus.notRequired', 'neutral', 'text-muted'],
    ['checking', 'layout.extensionStatus.checking', 'neutral', 'text-muted'],
    ['red', 'layout.extensionStatus.invalid', 'error', 'text-error'],
    ['orange', 'layout.extensionStatus.partial', 'warning', 'text-warning'],
    ['green', 'layout.extensionStatus.ready', 'success', 'text-success'],
  ] as const satisfies ReadonlyArray<
    readonly [ExtensionAggregateState, string, 'neutral' | 'error' | 'warning' | 'success', string]
  >)(
    'renders %s aggregate status with matching icon color',
    async (aggregateState, key, color, iconClass) => {
      state.snapshot = { ...state.snapshot, aggregate: aggregateState };
      const wrapper = await mountFooter();
      expect(wrapper.get('[data-testid="extension-status-label"]').text()).toBe(key);
      expect(wrapper.get('[data-testid="extension-status-semantics"]').text()).toBe(key);
      expect(
        wrapper.get('[data-testid="extension-status-semantics"]').attributes('data-state'),
      ).toBe(aggregateState);
      expect(
        wrapper.get('[data-testid="extension-status-semantics"]').attributes('data-color'),
      ).toBe(color);
      expect(wrapper.get('[data-testid="extension-status-icon"]').classes()).toContain(iconClass);
    },
  );

  it('keeps a collapsed icon trigger with an accessible status name', async () => {
    state.snapshot = { ...state.snapshot, aggregate: 'red' };
    const wrapper = await mountFooter(true);
    expect(wrapper.find('[data-testid="extension-status-label"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="extension-status-trigger"]').attributes('aria-label')).toBe(
      'layout.extensionStatus.invalid',
    );
    expect(wrapper.get('[data-testid="extension-status-trigger"]').classes()).toContain(
      'justify-center',
    );
  });

  it('aligns the expanded trigger with the account row', async () => {
    const wrapper = await mountFooter();
    expect(wrapper.get('[data-testid="extension-status-trigger"]').classes()).toContain(
      'justify-start',
    );
  });

  it('opens beside the desktop sidebar, and above its trigger in the drawer', async () => {
    const sidebar = document.createElement('div');
    sidebar.dataset.testid = 'app-sidebar';
    document.body.append(sidebar);
    const desktop = await mountFooter(false, sidebar);
    await desktop.get('[data-testid="extension-status-trigger"]').trigger('focus');
    await flushPromises();
    const desktopHost = desktop.get('[data-testid="extension-status-popover-host"]');
    expect(desktopHost.attributes('data-side')).toBe('right');
    desktop.unmount();
    sidebar.remove();

    const drawer = await mountFooter(false, document.body);
    await drawer.get('[data-testid="extension-status-trigger"]').trigger('focus');
    await flushPromises();
    const drawerHost = drawer.get('[data-testid="extension-status-popover-host"]');
    expect(drawerHost.attributes('data-side')).toBe('top');
    expect(drawerHost.attributes('data-align')).toBe('start');
    drawer.unmount();
  });

  it('stacks each Tracker’s access caption under its name in the drawer only', async () => {
    state.snapshot = { ...state.snapshot, trackers: [optionalTracker] };
    const captionBox = (wrapper: Awaited<ReturnType<typeof mountFooter>>) => {
      const caption = wrapper.get('[data-testid="extension-status-caption-opt"]');
      return {
        caption: caption.classes(),
        row: [...(caption.element.parentElement?.classList ?? [])],
      };
    };

    const sidebar = document.createElement('div');
    sidebar.dataset.testid = 'app-sidebar';
    document.body.append(sidebar);
    const desktop = await mountFooter(false, sidebar);
    await desktop.get('[data-testid="extension-status-trigger"]').trigger('focus');
    await flushPromises();
    const beside = captionBox(desktop);
    expect(beside.row).toContain('flex-wrap');
    expect(beside.row).not.toContain('flex-col');
    expect(beside.caption).toContain('ms-auto');
    desktop.unmount();
    sidebar.remove();

    const drawer = await mountFooter(false, document.body);
    await drawer.get('[data-testid="extension-status-trigger"]').trigger('focus');
    await flushPromises();
    const stacked = captionBox(drawer);
    expect(stacked.row).toContain('flex-col');
    expect(stacked.caption).not.toContain('ms-auto');
    drawer.unmount();
  });

  it('opens details from keyboard focus and lists required trackers first', async () => {
    state.snapshot = {
      connection: 'ready',
      messageKey: 'error.extensionUnavailable',
      aggregate: 'orange',
      trackers: [optionalTracker, requiredTracker],
    };
    const wrapper = await mountFooter();
    await wrapper.get('[data-testid="extension-status-trigger"]').trigger('focus');
    await flushPromises();
    const destinations = wrapper.findAll('[data-testid^="extension-status-destination-"]');
    expect(destinations[0]?.attributes('data-testid')).toBe('extension-status-destination-req');
    expect(destinations[0]?.attributes('data-required')).toBe('required');
    expect(destinations[1]?.attributes('data-required')).toBe('optional');
    expect(wrapper.get('[data-testid="extension-status-title"]').text()).toBe(
      'layout.extensionStatus.title',
    );
    expect(wrapper.get('[data-testid="extension-status-website"]').text()).toContain(
      'layout.extensionStatus.websiteApproved',
    );
    expect(destinations[0]?.text()).toContain('layout.extensionStatus.destinationUnapproved');
    expect(destinations[1]?.text()).toContain('layout.extensionStatus.destinationDirect');
  });

  it('says once that no tracker needs the extension and captions each row with its access', async () => {
    state.snapshot = { ...state.snapshot, trackers: [optionalTracker] };
    const wrapper = await mountFooter();
    await wrapper.get('[data-testid="extension-status-trigger"]').trigger('focus');
    await flushPromises();

    expect(wrapper.get('[data-testid="extension-status-website"]').text()).toBe(
      'layout.extensionStatus.notRequiredSummary',
    );
    const row = wrapper.get('[data-testid="extension-status-destination-opt"]');
    expect(row.text()).toContain('Optional Tracker');
    expect(wrapper.get('[data-testid="extension-status-caption-opt"]').text()).toBe(
      'layout.extensionStatus.destinationDirect',
    );
  });

  it('turns "Needs the extension" to the warning tone only while the extension is missing', async () => {
    state.snapshot = {
      connection: 'unavailable',
      messageKey: 'error.extensionUnavailable',
      aggregate: 'red',
      trackers: [requiredTracker, optionalTracker],
    };
    const wrapper = await mountFooter();
    await wrapper.get('[data-testid="extension-status-trigger"]').trigger('focus');
    await flushPromises();

    const required = wrapper.get('[data-testid="extension-status-caption-req"]');
    expect(required.text()).toBe('layout.extensionStatus.destinationNeedsExtension');
    expect(required.classes()).toContain('text-warning');
    expect(wrapper.get('[data-testid="extension-status-caption-opt"]').classes()).toContain(
      'text-muted',
    );
  });

  it('opens on tap/click and shows status without approve or recheck actions', async () => {
    state.snapshot = {
      connection: 'websiteUnapproved',
      messageKey: 'error.extensionOriginUnapproved',
      aggregate: 'red',
      trackers: [requiredTracker],
    };
    const wrapper = await mountFooter();
    await wrapper.get('[data-testid="popover-trigger"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-testid="extension-status-title"]').text()).toBe(
      'layout.extensionStatus.title',
    );
    expect(wrapper.get('[data-testid="extension-status-website"]').text()).toContain(
      'layout.extensionStatus.websiteUnapproved',
    );
    expect(wrapper.get('[data-testid="extension-status-destination-req"]').text()).toContain(
      'Required Tracker',
    );
    expect(wrapper.find('[data-testid="extension-status-approve-req"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="extension-status-recheck"]').exists()).toBe(false);
  });
});
