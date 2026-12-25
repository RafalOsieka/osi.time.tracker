import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockNuxtImport } from '@nuxt/test-utils/runtime';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { RouteLocationRaw } from 'vue-router';

const { sessionState, navigateToMock } = vi.hoisted(() => ({
  sessionState: { loggedIn: { value: false } },
  navigateToMock: vi.fn((target: RouteLocationRaw) => target),
}));

mockNuxtImport('useUserSession', () => () => sessionState);
mockNuxtImport('navigateTo', () => navigateToMock);

// Imported after the mocks are registered so the middleware picks them up.
const { default: authGuard } = await import('../../app/middleware/auth.global');

// Resolves addresses the way the app router does, against a few stand-in pages.
const page = { render: () => null };
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', component: page },
    { path: '/login', component: page, meta: { public: true } },
    { path: '/trackers', component: page },
    { path: '/trackers/:id', component: page },
  ],
});

// `resolve()` reports an unnamed route as `null`, a normalized route as `undefined`.
function route(address: string) {
  const { name, ...location } = router.resolve(address);
  return { ...location, name: name ?? undefined };
}

const from = route('/');

beforeEach(() => {
  sessionState.loggedIn.value = false;
  navigateToMock.mockClear();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('auth.global middleware', () => {
  it('redirects an unauthenticated visitor on / to /login?redirect=/', () => {
    authGuard(route('/'), from);
    expect(navigateToMock).toHaveBeenCalledWith({ path: '/login', query: { redirect: '/' } });
  });

  it('preserves a deep link through the login round-trip', () => {
    // 1. Unauthenticated deep link is stashed on the login redirect.
    authGuard(route('/trackers/5'), from);
    expect(navigateToMock).toHaveBeenCalledWith({
      path: '/login',
      query: { redirect: '/trackers/5' },
    });

    // 2. After authentication, hitting /login with that redirect returns to it.
    navigateToMock.mockClear();
    sessionState.loggedIn.value = true;
    authGuard(route('/login?redirect=/trackers/5'), from);
    expect(navigateToMock).toHaveBeenCalledWith('/trackers/5');
  });

  it('redirects an authenticated user away from /login to / when no redirect is present', () => {
    sessionState.loggedIn.value = true;
    authGuard(route('/login'), from);
    expect(navigateToMock).toHaveBeenCalledWith('/');
  });

  it('rejects an open-redirect attempt and falls back to /', () => {
    sessionState.loggedIn.value = true;
    authGuard(route('/login?redirect=//evil.com'), from);
    expect(navigateToMock).toHaveBeenCalledWith('/');
  });

  it('lets an authenticated user reach a private route untouched', () => {
    sessionState.loggedIn.value = true;
    const result = authGuard(route('/trackers'), from);
    expect(navigateToMock).not.toHaveBeenCalled();
    expect(result).toBeUndefined();
  });

  it('lets an unauthenticated visitor reach a public route untouched', () => {
    const result = authGuard(route('/login'), from);
    expect(navigateToMock).not.toHaveBeenCalled();
    expect(result).toBeUndefined();
  });

  it('leaves an address no page matches to the not-found page', () => {
    const result = authGuard(route('/no-such-page'), from);
    expect(navigateToMock).not.toHaveBeenCalled();
    expect(result).toBeUndefined();
  });
});
