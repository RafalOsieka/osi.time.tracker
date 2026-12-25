import { defineComponent, h } from 'vue';
import { describe, expect, it } from 'vitest';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import AuthLayout from '../../app/layouts/auth.vue';
type PageMeta = { layout?: string; public?: boolean };

async function routeMeta() {
  let routes: Array<{ path: string; meta: PageMeta }> = [];
  const Probe = defineComponent({
    setup() {
      const router = useRouter();
      routes = router.getRoutes().map((r) => ({
        path: r.path,
        meta: {
          layout:
            r.meta.layout === null || r.meta.layout === undefined || r.meta.layout === false
              ? undefined
              : String(r.meta.layout),
          public: r.meta.public === true ? true : undefined,
        },
      }));
      return () => h('div');
    },
  });
  await mountSuspended(Probe);
  return routes;
}

describe('layout selection per page', () => {
  it('maps /login to the auth layout and marks it public', async () => {
    const routes = await routeMeta();
    const login = routes.find((r) => r.path === '/login');
    expect(login).toBeTruthy();
    expect(login?.meta.layout).toBe('auth');
    expect(login?.meta.public).toBe(true);
  });

  it.each(['/', '/timer'])(
    'leaves %s on the default layout (no explicit layout meta, not public)',
    async (path) => {
      const routes = await routeMeta();
      const route = routes.find((r) => r.path === path);
      expect(route).toBeTruthy();
      expect(route?.meta.layout).toBeUndefined();
      expect(route?.meta.public).toBeUndefined();
    },
  );
});

describe('auth layout', () => {
  it('auth layout has no logout control and no theme toggle', async () => {
    const wrapper = await mountSuspended(AuthLayout, {
      slots: { default: () => h('p', { 'data-testid': 'slotted' }, 'content') },
    });
    expect(wrapper.find('[data-testid="logout-button"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="theme-toggle-group"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="slotted"]').exists()).toBe(true);
  });

  it('auth layout heading shows the brand mark beside the title', async () => {
    const wrapper = await mountSuspended(AuthLayout, {
      slots: { default: () => h('p', { 'data-testid': 'slotted' }, 'content') },
    });
    const heading = wrapper.get('h1');
    expect(heading.find('[data-testid="app-brand-mark"]').exists()).toBe(true);
    expect(heading.text()).toContain('OSI Time Tracker');
    expect(heading.find('[data-testid="app-brand-mark"]').attributes('aria-hidden')).toBe('true');
  });
});
