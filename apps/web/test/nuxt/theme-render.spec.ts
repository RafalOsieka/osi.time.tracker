import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime';
import AppRoot from '../../app/app.vue';

type HeadOptions = {
  htmlAttrs?: { lang?: unknown };
  titleTemplate?: (title?: string) => string;
};

const { useHeadMock, localeState } = vi.hoisted(() => ({
  useHeadMock: vi.fn<(opts: HeadOptions) => void>(),
  localeState: { value: 'en' },
}));

// oxlint-disable-next-line anti-slop/no-module-mocking -- Nuxt i18n is not injectable in this nuxt test
vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>();

  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => key,
      locale: localeState,
    }),
  };
});

mockNuxtImport('useHead', () => useHeadMock);

async function mountAppRoot() {
  return mountSuspended(AppRoot, {
    global: {
      stubs: {
        UApp: { template: '<div><slot /></div>' },
        NuxtLayout: { template: '<div><slot /></div>' },
        NuxtPage: { template: '<div />' },
        NuxtRouteAnnouncer: { template: '<div />' },
        NuxtLoadingIndicator: { template: '<div />' },
      },
    },
  });
}

describe('theme UI and SSR head wiring', () => {
  beforeEach(() => {
    localeState.value = 'en';
    useHeadMock.mockClear();
  });

  it('binds document lang from i18n and appends the brand to the page title', async () => {
    await mountAppRoot();

    expect(useHeadMock).toHaveBeenCalled();
    const headArg = useHeadMock.mock.calls[0]?.[0];
    expect(headArg?.htmlAttrs?.lang).toBe(localeState);
    const resolveTitle = headArg?.titleTemplate;
    expect(resolveTitle?.('Timer')).toBe('Timer | layout.title');
    expect(resolveTitle?.('')).toBe('layout.title');
    expect(resolveTitle?.(undefined)).toBe('layout.title');
  });
});
