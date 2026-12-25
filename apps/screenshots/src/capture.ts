// The app's screenshot set for design reviews (`AGENTS.md`, Design reviews). One run takes one
// slice: one screen size, one set of screens (`screens.ts`), one language, each screen in the
// themes it lists. It seeds fresh users into a running app, then writes `<outDir>/<theme>-<id>.png`
// and the screen list `<outDir>/screens.json` (`screen-list.ts`). One folder holds one slice.
//
//   pnpm --filter @osi/time-tracker-screenshots capture <outDir>
//     [--viewport desktop|tablet|phone] [--set pages|features] [--locale en|pl]
//     [--base-url http://localhost:3000]
//
// Defaults: desktop, pages, en. Needs the app running (`pnpm dev`) against the database in
// `DATABASE_URL` (read from the repo's `.env`), where the users are inserted. Capture from a
// freshly started app: a dev server started before a change may serve stale icons or styles.
// Trackers are faked in the browser (`trackers.ts`), so no tracker needs to run. Tall pages are
// captured whole: the viewport grows to the height of the page's scroll area. Dialogs, popovers
// and menus are captured at viewport height. Every size is at most 1280 px wide, so no shot is
// wider than the 1568 px a review model reads without downscaling.
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import type { Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright';
import { z } from 'zod';
import { THEMES, writeScreenList } from './screen-list.js';
import { SCREENS, hydrated } from './screens.js';
import type { Persona } from './screens.js';
import { TIME_ZONE, createUser, seedData, syncDay } from './seed.js';
import type { ScreenshotUser } from './seed.js';
import { mockTrackers } from './trackers.js';

const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  tablet: {
    viewport: { width: 834, height: 1112 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  },
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
} as const satisfies Record<string, BrowserContextOptions>;

/** The browser language that goes with each app locale. */
const LANGUAGES = { en: 'en-US', pl: 'pl-PL' } as const;

const argsSchema = z.object({
  out: z.string({ error: 'Usage: capture <outDir> [--viewport …] (see capture.ts)' }),
  viewport: z.enum(['desktop', 'tablet', 'phone']),
  set: z.enum(['pages', 'features']),
  locale: z.enum(['en', 'pl']),
  baseUrl: z.url(),
});
type Slice = z.infer<typeof argsSchema>;

function readArgs(): Slice {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      viewport: { type: 'string', default: 'desktop' },
      set: { type: 'string', default: 'pages' },
      locale: { type: 'string', default: 'en' },
      'base-url': { type: 'string', default: 'http://localhost:3000' },
    },
  });
  return argsSchema.parse({ ...values, out: positionals[0], baseUrl: values['base-url'] });
}

function readDatabaseUrl(): string {
  const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set. Define it in .env (see .env.example).');
  }
  return databaseUrl;
}

type SignedInState = Awaited<ReturnType<BrowserContext['storageState']>>;

/**
 * Signs `user` in and returns the session every capture context starts from. With `seed`, it
 * also seeds the user's data and stores each Tracker's API secret in the browser, as the Trackers
 * page would.
 */
async function signIn(
  browser: Browser,
  baseUrl: string,
  user: ScreenshotUser,
  seed: boolean,
): Promise<SignedInState> {
  const context = await browser.newContext({ baseURL: baseUrl, timezoneId: TIME_ZONE });
  try {
    const page = await context.newPage();
    await page.goto('/login');
    await hydrated(page);
    await page
      .locator('[data-testid="email"] input, input[data-testid="email"]')
      .first()
      .fill(user.email);
    await page
      .locator('[data-testid="password"] input, input[data-testid="password"]')
      .first()
      .fill(user.password);
    await page.click('[data-testid="login-button"]');
    await page.waitForSelector('[data-testid="app-topbar"]');
    if (seed) {
      const token = await page.locator('meta[name="csrf-token"]').getAttribute('content');
      if (!token) {
        throw new Error('No CSRF token on the page after signing in.');
      }
      const trackerIds = Object.values(await seedData(context.request, token));
      await page.evaluate((ids) => {
        for (const id of ids) {
          window.localStorage.setItem(`rsc:${id}`, 'screenshot-secret');
        }
      }, trackerIds);
    }
    return await context.storageState();
  } finally {
    await context.close();
  }
}

/** Grows the viewport to the tallest scroll area, so the shot holds the whole page. */
async function shoot(page: Page, file: string, grow: boolean): Promise<void> {
  const size = page.viewportSize();
  if (!size) {
    throw new Error('The page has no viewport.');
  }
  if (grow) {
    const overflow = await page.evaluate(() => {
      const scrollers = [...document.querySelectorAll('*')].filter((el) =>
        ['auto', 'scroll'].includes(getComputedStyle(el).overflowY),
      );
      const root = document.scrollingElement;
      return Math.max(
        0,
        ...[...scrollers, ...(root ? [root] : [])].map((el) => el.scrollHeight - el.clientHeight),
      );
    });
    if (overflow > 0) {
      await page.setViewportSize({ ...size, height: size.height + overflow });
    }
  }
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // The dev server's devtools (Nuxt's pill, and the Vite DevTools dock that newer Nuxt devtools
  // add) are not part of the app. A dialog's scrim gets its own compositing layer: on an idle page
  // Chromium paints the raster tiles that hold only the scrim as one solid colour, a level off the
  // others, which leaves lighter rectangles on the scrim.
  const style =
    '#nuxt-devtools-container, devframes-dock-embedded, devframes-dock-standalone { display: none !important; } [data-slot="overlay"] { will-change: opacity; }';
  await page.screenshot({ path: file, animations: 'disabled', style });
}

async function main(): Promise<void> {
  const slice = readArgs();
  const databaseUrl = readDatabaseUrl();
  const touch = slice.viewport !== 'desktop';
  const screens = SCREENS[slice.set].filter(
    (screen) => (touch || !screen.touchOnly) && (slice.viewport === 'phone' || !screen.phoneOnly),
  );
  const needs = (persona: Persona) => screens.some((screen) => screen.as === persona);
  mkdirSync(slice.out, { recursive: true });

  const browser = await chromium.launch();
  try {
    // Each persona's session, signed in once; the visitor has none.
    const sessions: Partial<Record<Persona, SignedInState>> = {};
    for (const persona of ['busy', 'new'] as const) {
      if (!needs(persona)) {
        continue;
      }
      const user = await createUser(databaseUrl);
      console.log(`Signing in ${user.email} (${persona}) at ${slice.baseUrl}`);
      sessions[persona] = await signIn(browser, slice.baseUrl, user, persona === 'busy');
    }

    const day = syncDay();
    for (const screen of screens) {
      for (const theme of THEMES[screen.themes]) {
        // A context per screen, so state one screen leaves (a collapsed sidebar) never leaks.
        const context = await browser.newContext({
          ...VIEWPORTS[slice.viewport],
          baseURL: slice.baseUrl,
          colorScheme: theme,
          timezoneId: TIME_ZONE,
          locale: LANGUAGES[slice.locale],
          storageState: sessions[screen.as],
        });
        try {
          await context.addCookies([
            { name: 'i18n_locale', value: slice.locale, url: slice.baseUrl },
          ]);
          await mockTrackers(context, day);
          const page = await context.newPage();
          await screen.before?.(page);
          await page.goto(screen.path);
          await hydrated(page);
          await page.waitForSelector(screen.ready);
          await screen.prepare?.(page);
          // A page shot shows the page at rest, not the hover state of the control `prepare`
          // clicked. Overlays may open on hover, so they keep the pointer where it is.
          if (!screen.overlay) {
            await page.mouse.move(0, 0);
          }
          await page.waitForLoadState('networkidle');
          const file = join(slice.out, `${theme}-${screen.id}.png`);
          await shoot(page, file, !screen.overlay);
          console.log(file);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }

  writeScreenList(slice.out, screens);
  const shots = screens.reduce((sum, screen) => sum + THEMES[screen.themes].length, 0);
  console.log(`${shots} screenshots and screens.json in ${slice.out}`);
}

await main();
