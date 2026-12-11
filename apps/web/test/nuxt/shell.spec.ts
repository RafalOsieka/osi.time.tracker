import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime';
import DefaultLayout from '../../app/layouts/default.vue';
import AppSidebar from '../../app/components/AppSidebar.vue';
import type { TimeEntryDto } from '../../shared/types/time-entry';

const fetchMock = vi.hoisted(() => vi.fn().mockResolvedValue(null));
const seedRunningMock = vi.hoisted(() => vi.fn());
const resumeTickerMock = vi.hoisted(() => vi.fn());
const routePath = vi.hoisted(() => ({ current: '/timer' }));

mockNuxtImport('useRequestFetch', () => () => fetchMock);
type AsyncDataValue = TimeEntryDto | null;
mockNuxtImport('useAsyncData', () => {
  // Match Nuxt's awaitable useAsyncData: resolve the fetcher before setup continues.
  return async (_key: string, fetcher: () => Promise<AsyncDataValue>) => {
    const data = ref<AsyncDataValue>(null);
    try {
      data.value = await fetcher();
    } catch {
      data.value = null;
    }
    return { data, pending: ref(false), refresh: vi.fn() };
  };
});
mockNuxtImport('useRoute', () => () => ({
  path: routePath.current,
  fullPath: routePath.current,
  query: {},
  params: {},
}));
mockNuxtImport('useTimer', () => () => ({
  seedRunning: seedRunningMock,
  resumeTickerIfNeeded: resumeTickerMock,
  fetchRunning: vi.fn(),
  running: { value: null },
  elapsedSeconds: { value: 0 },
  loading: { value: false },
  start: vi.fn(),
  stop: vi.fn(),
  updateTitle: vi.fn(),
  updateStartedAt: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockResolvedValue(null);
  routePath.current = '/timer';
});

const topBarStub = {
  template:
    '<header data-testid="app-topbar">' +
    '<slot name="left" />' +
    '<slot />' +
    '<slot name="right" />' +
    '</header>',
};

const sidebarStub = {
  props: ['collapsed', 'iconOnly'],
  template: '<nav />',
};

const userFooterStub = {
  props: ['collapsed'],
  template: '<div data-testid="app-user-footer" />',
};

const appTimerStub = { template: '<div data-testid="app-timer" />' };

type VueTestStub = {
  template?: string;
  props?: readonly string[];
};
type StubMap = { [name: string]: VueTestStub };

async function mountShell(overrideStubs: StubMap = {}) {
  return mountSuspended(DefaultLayout, {
    global: {
      stubs: {
        UDashboardGroup: { template: '<div><slot /></div>' },
        UDashboardSidebar: {
          props: ['collapsed', 'open'],
          template:
            '<aside data-testid="app-sidebar" :data-collapsed="collapsed">' +
            '<slot name="header" :collapsed="collapsed" />' +
            '<slot :collapsed="collapsed" />' +
            '<slot name="footer" :collapsed="collapsed" />' +
            '</aside>',
        },
        UDashboardPanel: {
          template:
            '<div data-testid="app-content"><slot name="header" /><slot name="body" /></div>',
        },
        UDashboardNavbar: topBarStub,
        UDashboardSidebarCollapse: {
          template: '<button data-testid="sidebar-collapse" />',
        },
        AppSidebar: sidebarStub,
        ExtensionStatusFooter: {
          template: '<div data-testid="extension-status-footer" />',
        },
        AppUserFooter: userFooterStub,
        AppTimer: appTimerStub,
        NuxtPage: { template: '<div>page</div>' },
        ...overrideStubs,
      },
    },
  });
}

describe('shell regions', () => {
  it('SSR-seeds running timer state without a client-only mount fetch', async () => {
    fetchMock.mockResolvedValueOnce({
      id: 'entry-1',
      taskId: null,
      taskName: 'SSR Running',
      projectId: null,
      projectName: null,
      startedAt: new Date().toISOString(),
      stoppedAt: null,
    });

    await mountShell();
    await vi.waitFor(() => {
      expect(seedRunningMock).toHaveBeenCalled();
    });
    expect(seedRunningMock).toHaveBeenCalledWith(
      expect.objectContaining({ taskName: 'SSR Running' }),
    );
  });
});

describe('sidebar nav skeleton', () => {
  it('sidebar lists every destination in order', async () => {
    const wrapper = await mountSuspended(AppSidebar, {
      global: {
        stubs: {
          UNavigationMenu: {
            props: ['items'],
            template: `
              <div>
                <template v-for="item in items" :key="item.label">
                  <a v-if="item.to" :href="item.to">{{ item.label }}</a>
                  <a
                    v-for="child in item.children ?? []"
                    :key="child.to"
                    :href="child.to"
                  >{{ child.label }}</a>
                </template>
              </div>
            `,
          },
          UIcon: true,
          NuxtLink: {
            props: ['to'],
            template: '<a :href="to" v-bind="$attrs"><slot /></a>',
          },
        },
      },
    });
    const links = wrapper.findAll('a');
    const hrefs = links.map((l) => l.attributes('href'));
    expect(hrefs).toEqual([
      '/',
      '/timer',
      '/trackers',
      '/projects',
      '/reports/monthly',
      '/reports/client',
    ]);
  });

  it('does not mark the Reports group as active when Monthly is current', async () => {
    routePath.current = '/reports/monthly';
    const wrapper = await mountSuspended(AppSidebar, {
      global: {
        stubs: {
          UNavigationMenu: {
            props: ['items'],
            template: `
              <div
                :data-reports-active="String(items.find((item) => item.children)?.active)"
                :data-monthly-active="String(
                  items.find((item) => item.children)?.children?.find((child) => child.to === '/reports/monthly')?.active
                )"
              />
            `,
          },
          UIcon: true,
        },
      },
    });
    expect(wrapper.find('[data-reports-active]').attributes('data-reports-active')).toBe('false');
    expect(wrapper.find('[data-monthly-active]').attributes('data-monthly-active')).toBe('true');
  });
});

describe('Dashboard and Timer item selection', () => {
  async function sidebarItem(href: string, path: string) {
    routePath.current = path;
    const wrapper = await mountSuspended(AppSidebar, {
      global: {
        stubs: {
          UNavigationMenu: {
            props: ['items'],
            template: `
              <div>
                <a
                  v-for="item in items.filter((item) => item.to)"
                  :key="item.to"
                  :href="item.to"
                  :class="item.class"
                  :data-active="String(item.active)"
                />
              </div>
            `,
          },
          UIcon: true,
        },
      },
    });
    return wrapper.get(`a[href="${href}"]`);
  }

  it.each([
    ['/', 'true'],
    ['/timer', 'false'],
    ['/sync/2026-08-03', 'false'],
  ])('on %s the Dashboard is the current item: %s', async (path, active) => {
    const item = await sidebarItem('/', path);
    expect(item.attributes('data-active')).toBe(active);
  });

  it('is the current item on /timer', async () => {
    const item = await sidebarItem('/timer', '/timer');
    expect(item.attributes('data-active')).toBe('true');
  });

  it('keeps the selected look on Remote Sync without being the current item', async () => {
    const item = await sidebarItem('/timer', '/sync/2026-08-03');
    expect(item.attributes('data-active')).toBe('false');
    expect(item.classes()).toContain('text-primary');
  });

  it('is not selected on another page', async () => {
    const item = await sidebarItem('/timer', '/trackers');
    expect(item.attributes('data-active')).toBe('false');
    expect(item.classes()).not.toContain('text-primary');
  });
});

describe('desktop rail toggle', () => {
  it('rail starts expanded (collapsed owned by UDashboard storage)', async () => {
    const wrapper = await mountShell();
    expect(wrapper.find('[data-testid="app-sidebar"]').attributes('data-collapsed')).toBe('false');
  });

  it('desktop collapse control is present in the top bar', async () => {
    const wrapper = await mountShell();
    const topbar = wrapper.find('[data-testid="app-topbar"]');
    expect(topbar.find('[data-testid="sidebar-collapse"]').exists()).toBe(true);
  });

  it('expanded brand shows the mark beside the full title', async () => {
    const wrapper = await mountShell();
    const brand = wrapper.find('[data-testid="app-sidebar-brand"]');
    expect(brand.find('[data-testid="app-brand-mark"]').exists()).toBe(true);
    expect(brand.text()).toContain('OSI Time Tracker');
    expect(brand.find('[data-testid="app-brand-mark"]').attributes('aria-hidden')).toBe('true');
  });

  it('collapsed brand shows the mark only, named with the full title', async () => {
    const wrapper = await mountShell({
      UDashboardSidebar: {
        props: ['collapsed', 'open'],
        template:
          '<aside data-testid="app-sidebar" data-collapsed="true">' +
          '<slot name="header" :collapsed="true" />' +
          '<slot :collapsed="true" />' +
          '<slot name="footer" :collapsed="true" />' +
          '</aside>',
      },
    });
    const brand = wrapper.find('[data-testid="app-sidebar-brand"]');
    const mark = brand.find('[data-testid="app-brand-mark"]');
    expect(mark.exists()).toBe(true);
    expect(brand.text()).not.toContain('OSI Time Tracker');
    expect(brand.text().trim()).not.toBe('OSI');
    expect(mark.attributes('aria-label')).toBe('OSI Time Tracker');
    expect(mark.attributes('role')).toBe('img');
  });
});

describe('timer lives in the navbar', () => {
  it('inline timer region is mounted inside the top bar', async () => {
    const wrapper = await mountShell();
    const topbar = wrapper.find('[data-testid="app-topbar"]');
    expect(topbar.exists()).toBe(true);
    expect(topbar.find('[data-testid="timer-region-inline"]').exists()).toBe(true);
    expect(topbar.find('[data-testid="app-timer"]').exists()).toBe(true);
  });
});

describe('sidebar footer account menu', () => {
  it('places extension status below the user menu', async () => {
    const wrapper = await mountShell();
    const sidebar = wrapper.find('[data-testid="app-sidebar"]').element;
    const status = sidebar.querySelector('[data-testid="extension-status-footer"]');
    const user = sidebar.querySelector('[data-testid="app-user-footer"]');
    expect(status).not.toBeNull();
    expect(user).not.toBeNull();
    expect(
      Boolean(
        user && status && user.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });
});

describe('accessible shell navigation', () => {
  it('sidebar has an aria-label for navigation', async () => {
    const wrapper = await mountSuspended(AppSidebar, {
      global: {
        stubs: {
          UNavigationMenu: { template: '<div><slot /></div>' },
          UIcon: true,
          NuxtLink: {
            props: ['to'],
            template: '<a :href="to" v-bind="$attrs"><slot /></a>',
          },
        },
      },
    });
    expect(wrapper.html()).toContain('aria-label="Main navigation"');
  });

  it('enables tooltips when navigation is collapsed', async () => {
    let capturedTooltip: unknown;
    await mountSuspended(AppSidebar, {
      props: { collapsed: true },
      global: {
        stubs: {
          UNavigationMenu: {
            props: ['items', 'collapsed', 'tooltip'],
            template: '<div data-testid="nav-menu" />',
            created(this: { tooltip?: unknown }) {
              capturedTooltip = this.tooltip;
            },
          },
        },
      },
    });
    expect(capturedTooltip).toBe(true);
  });
});
