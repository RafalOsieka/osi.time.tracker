import { config } from 'dotenv';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROD_LOGIN_RATE_LIMIT, E2E_LOGIN_RATE_LIMIT } from './shared/config/rate-limit.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
config({ path: resolve(repoRoot, '.env') });

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: [
    '@nuxt/ui',
    '@nuxt/test-utils/module',
    '@nuxt/eslint',
    'nuxt-auth-utils',
    'nuxt-security',
    '@nuxtjs/i18n',
    'vite-doctor/nuxt',
  ],
  i18n: {
    strategy: 'no_prefix',
    defaultLocale: 'en',
    locales: [
      { code: 'en', language: 'en-US', file: 'en.json' },
      { code: 'pl', language: 'pl-PL', file: 'pl.json' },
    ],
    langDir: '../i18n/locales',
    vueI18n: '../i18n/i18n.config.ts',
    detectBrowserLanguage: {
      useCookie: true,
      cookieKey: 'i18n_locale',
      cookieSecure: process.env.NODE_ENV === 'production',
      cookieCrossOrigin: false,
      alwaysRedirect: false,
      redirectOn: 'root',
    },
  },
  css: ['~/assets/css/main.css'],
  // The app's own components, and the marks it shares with the extension.
  components: [
    '~/components',
    { path: resolve(repoRoot, 'packages/ui-theme/src'), pattern: '*.vue', pathPrefix: false },
  ],
  // Pre-bundle every Lucide icon referenced in app source so SSR does not need
  // a runtime `/api/_nuxt_icon` fetch (avoids "failed to load icon `lucide:…`"
  // warnings for sidebar/app icons that are outside Nuxt UI's own set).
  // Requires `@iconify-json/lucide` (devDependency). See Nuxt UI icons docs.
  icon: {
    clientBundle: {
      scan: true,
    },
  },
  // Bundled with @nuxt/ui; classSuffix '' (`.dark`) is set by the UI module.
  // Default preference is system so OS prefers-color-scheme is honored until overridden.
  colorMode: {
    preference: 'system',
    fallback: 'light',
  },
  sourcemap: process.env.NUXT_BUILD_SOURCEMAP === '1',
  compatibilityDate: '2025-07-15',
  devtools: { enabled: process.env.IS_E2E !== 'true' },
  experimental: {
    // Server code imports its helpers from `nuxt/server` or by path, as Nuxt 5 requires.
    nitroAutoImports: false,
    // Pages never change after the build, so the server builds its route matcher once instead
    // of per request. It also turns on `early404`: an address no page matches is answered with
    // the error page straight away. Both are off in dev.
    staticRoutes: true,
  },
  routeRules: {
    '/api/auth/login': {
      security: {
        rateLimiter:
          process.env.NODE_ENV === 'test' ||
          Boolean(process.env.VITEST) ||
          process.env.IS_E2E === 'true'
            ? E2E_LOGIN_RATE_LIMIT
            : PROD_LOGIN_RATE_LIMIT,
      },
    },
  },
  runtimeConfig: {
    // Server-only. Override at runtime with NUXT_DATABASE_URL or DATABASE_URL.
    databaseUrl: process.env.DATABASE_URL ?? '',
    // The Git commit the server was built from, which `/healthz` reports. The runtime image
    // sets it as `NUXT_COMMIT_SHA` from its `COMMIT_SHA` build argument.
    commitSha: 'dev',
    // Server-side session settings consumed by nuxt-auth-utils.
    // The cookie is sealed with a key derived from Nuxt's `appSecret`, which
    // arrives at runtime via NUXT_APP_SECRET (32+ chars) and is never baked in.
    session: {
      // Renamed from the default `nuxt-session` so sessions sealed before the
      // display name and timezone became required no longer authenticate.
      name: 'osi-session',
      // Fixed lifetime (no sliding expiry for the MVP): 1 week.
      maxAge: 60 * 60 * 24 * 7,
      cookie: {
        sameSite: 'lax',
        httpOnly: true,
        // HTTPS-only cookie in production; relaxed for local HTTP dev.
        secure: process.env.NODE_ENV === 'production',
      },
    },
  },
  security: {
    // Disabled: every API body is JSON, stored verbatim, and rendered through
    // Vue template interpolation (escaped) under the CSP below --
    // not through v-html. The xss-package heuristic this validator
    // uses rewrites any '<'/'>' in a JSON body, which false-positives on
    // ordinary free text ("List<T>", imported comments like "a > b") and
    // rejects it with a bare, undocumented HTTP 400 (see
    // docs/behavior/core-api-conventions.md). It adds no protection here, so it stays off entirely.
    xssValidator: false,
    // Disable the global rate limiter in development and E2E tests to prevent
    // ordinary application requests from exhausting the shared test bucket.
    // The login route keeps its dedicated limiter below for auth-specific tests.
    rateLimiter:
      process.env.NODE_ENV === 'development' || process.env.IS_E2E === 'true' ? false : undefined,
    // CSRF protection for state-changing requests. The underlying nuxt-csurf
    // module defaults to POST/PUT/PATCH; DELETE is added to satisfy the spec.
    csrf: {
      methodsToProtect: ['POST', 'PUT', 'PATCH', 'DELETE'],
    },
    headers: {
      // Baseline Content-Security-Policy; tighten iteratively post-MVP.
      contentSecurityPolicy: {
        'img-src': ["'self'", 'data:'],
        // Remote-issue-linking performs a *browser-side* fetch
        // straight to each user's own configured OpenProject/Redmine base
        // URL (never proxied through the server), so the exact origin
        // is not known at build time and cannot be enumerated per-request
        // with a static nuxt-security directive. As a pragmatic MVP
        // trade-off,
        // connect-src is broadened to any HTTP(S) origin rather than
        // implementing per-session dynamic CSP; 'data:'/other schemes stay
        // blocked, and all other directives remain at their strict default.
        'connect-src': ["'self'", 'https:', 'http:'],
      },
    },
  },
  vite: {
    server: {
      // Disable HMR in E2E tests to avoid flakiness when running against the dev server.
      hmr: process.env.IS_E2E === 'true' ? false : undefined,
    },
    optimizeDeps: {
      include: ['temporal-polyfill', 'zod'],
    },
  },
  typescript: {
    // Disabled rather than `true`: with Nuxt 4.5 (Vite 8), the in-dev live checker
    // (vite-plugin-checker) fails to resolve its runtime client under Nuxt's non-root
    // `/_nuxt/` base ("Failed to resolve import ... @vite-plugin-checker-runtime"), a
    // known upstream bug (fi3ework/vite-plugin-checker#661) unfixed as of v0.14.4.
    // `pnpm type-check` (run in CI) still performs the full `vue-tsc` type check.
    typeCheck: false,
    tsConfig: {
      // NOTE: nuxt tests are included by default
      include: ['../test/e2e/**/*', '../test/unit/*', '../test/support/*'],
    },
  },
});
