// Every screen the capture can take, in two sets: `pages` (each page as it opens, with its main
// state) and `features` (what a page opens or turns into: dialogs, popovers, menus, empty and
// error states). Screens run as one of three users: a signed-out `visitor`, the `busy` user with
// the seeded data (`seed.ts`), or a `new` user with nothing tracked yet.
import type { Page } from 'playwright';
import type { Themes } from './screen-list.js';
import { TRACKERS, syncDay } from './seed.js';
import { failTrackers } from './trackers.js';

export type ScreenSet = 'pages' | 'features';
export type Persona = 'visitor' | 'busy' | 'new';

export type Screen = {
  id: string;
  title: string;
  /** One line for the brief: what the screen shows. */
  shows: string;
  themes: Themes;
  as: Persona;
  path: string;
  /** Shown once this selector is on the page. */
  ready: string;
  /** Runs before the page loads, e.g. to make a tracker fail. */
  before?: (page: Page) => Promise<void>;
  /** Puts the page into the state the screen shows. */
  prepare?: (page: Page) => Promise<void>;
  /** A dialog, popover or menu: captured at viewport height, not grown to the page behind it. */
  overlay?: true;
  /** Exists only under a touch pointer (a tap popover), so a desktop capture skips it. */
  touchOnly?: true;
  /** A state only a phone has (the running pill's focused Project), so larger sizes skip it. */
  phoneOnly?: true;
};

declare global {
  /** What Nuxt exposes on `window` in the browser, as far as `hydrated` reads it. */
  interface Window {
    useNuxtApp?: () => { isHydrating: boolean };
  }
}

/**
 * Waits until Nuxt has hydrated the page; a click before that is lost. A function, not a string:
 * the app's CSP forbids evaluating strings.
 */
export async function hydrated(page: Page): Promise<void> {
  await page.waitForFunction(() => window.useNuxtApp?.().isHydrating === false);
}

/**
 * The busy user's Timer view once its Trackers and Projects have loaded: a linked issue number is
 * on screen. Until then every Issue cell is the disabled placeholder, and the groups' own
 * selectors are already there, so waiting on those alone can catch the page half loaded.
 */
const TIMER_SETTLED =
  '[data-testid^="timer-group-remote-issue-link-"], [data-testid^="timer-group-remote-issue-cached-"]';

/** Expands the first group holding more than one entry, so the shot has open and closed groups. */
async function expandFirstTimerGroup(page: Page): Promise<void> {
  // A group's key is its Task, so the same key repeats on every day; go by the row instead.
  const manyEntries = page.locator('[data-testid^="timer-group-count-"]', {
    hasText: /^\s*([2-9]|\d{2,})\s*$/,
  });
  await page
    .locator('[role="row"]', { has: manyEntries })
    .first()
    .locator('[data-testid^="timer-group-toggle-"]')
    .click();
}

/** Below the desktop breakpoint the sidebar is a drawer behind the top bar's toggle: opens it. */
async function showSidebar(page: Page): Promise<void> {
  if (await page.locator('[data-testid="sidebar-collapse"]').isVisible()) {
    return;
  }
  await page.locator('[data-testid="app-topbar"] [data-slot="toggle"]').click();
  await page.locator('[data-testid="app-user-footer"]:visible').waitFor();
}

/** The web app's browser store of unsettled Export attempts (`export-attempts.ts`). */
const EXPORT_ATTEMPTS_KEY = 'osi:pending-creates';

/**
 * Turns the day's first Ready row into an Unverified Export: records a lost Export attempt for
 * it in this browser, the way a lost Export leaves one, and reloads the day.
 */
async function loseFirstExport(page: Page): Promise<void> {
  await page.evaluate(
    async ({ day, key }) => {
      type Row = {
        taskId: string;
        taskName: string;
        config: { id: string; systemType: string; baseUrl: string; roundingRule: string } | null;
        issueRef: { remoteIssueId: string } | null;
        entries: Array<{ id: string; durationSeconds: number }>;
        exports: Array<unknown>;
      };
      const response = await fetch(`/api/sync/day?date=${day}`);
      // SAFETY: the day route answers with the Remote sync day's rows.
      const { rows } = (await response.json()) as { rows: Array<Row> };
      const row = rows.find(
        (candidate) => candidate.config && candidate.issueRef && !candidate.exports.length,
      );
      if (!row?.config || !row.issueRef) {
        throw new Error('No Ready row to lose an Export of');
      }
      const entryIds = row.entries.map((entry) => entry.id);
      const exportRequestKey = `screenshot-${row.taskId}`;
      const marker = {
        trackerId: row.config.id,
        taskId: row.taskId,
        spentOn: day,
        exportRequestKey,
        entryIds,
        recovery: {
          attemptId: crypto.randomUUID(),
          status: 'unknown',
          config: {
            ...row.config,
            name: 'Tracker',
            directBrowserAccess: true,
            createdAt: '',
            updatedAt: '',
          },
          payload: {
            taskId: row.taskId,
            localDate: day,
            remoteIssueId: row.issueRef.remoteIssueId,
            exportDurationSeconds: row.entries.reduce(
              (sum, entry) => sum + entry.durationSeconds,
              0,
            ),
            requiredFieldValues: { activity: '1' },
            entryIds,
            exportRequestKey,
            comment: row.taskName,
          },
        },
      };
      window.localStorage.setItem(key, JSON.stringify([marker]));
    },
    { day: syncDay(), key: EXPORT_ATTEMPTS_KEY },
  );
  await page.reload();
  await hydrated(page);
  await page.locator('[data-testid^="remote-sync-export-again-"]').first().waitFor();
}

/** Picks the first offered activity on the first Remote sync row. */
async function chooseFirstActivity(page: Page): Promise<void> {
  await page.locator('[data-testid^="remote-sync-activity-select-"]').first().click();
  await page.getByRole('option').first().click();
}

const PAGES: Array<Screen> = [
  {
    id: 'p01-login',
    title: 'Sign in',
    themes: 'both',
    shows: 'The sign-in form a signed-out visitor gets.',
    as: 'visitor',
    path: '/login',
    ready: '[data-testid="login-button"]',
  },
  {
    id: 'p02-timer-view',
    title: 'Timer view',
    themes: 'both',
    shows:
      'The running timer in the top bar and four days of Time entries grouped by Task, one group expanded to its entries, the rest collapsed.',
    as: 'busy',
    path: '/timer',
    ready: TIMER_SETTLED,
    prepare: expandFirstTimerGroup,
  },
  {
    id: 'p03-projects',
    title: 'Projects',
    themes: 'both',
    shows: 'The Projects list: three bound to a Tracker and one local.',
    as: 'busy',
    path: '/projects',
    ready: '[data-testid="projects-table"]',
  },
  {
    id: 'p04-trackers',
    title: 'Trackers',
    themes: 'both',
    shows: 'The Trackers list: one OpenProject and one Redmine connection.',
    as: 'busy',
    path: '/trackers',
    ready: '[data-testid="trackers-table"]',
  },
  {
    id: 'p05-remote-sync',
    title: 'Remote sync',
    themes: 'both',
    shows:
      "Yesterday's Remote sync: Tasks with their linked issues, activities and time to send, one row expanded to its details, the rest collapsed, and the day's totals including what the trackers already hold.",
    as: 'busy',
    path: `/sync/${syncDay()}`,
    ready: '[data-testid^="remote-sync-expand-"]',
    prepare: async (page) => {
      await page.locator('[data-testid^="remote-sync-expand-"]').first().click();
    },
  },
  {
    id: 'p06-monthly-report',
    title: 'Monthly report',
    themes: 'both',
    shows: "This month's report: hours per day, per Tracker.",
    as: 'busy',
    path: '/reports/monthly',
    ready: '[data-testid="reports-monthly"]',
  },
  {
    id: 'p07-client-report',
    title: 'Client report',
    themes: 'both',
    shows:
      'The client report form for this month, filled in with a client, contractor details and both Trackers selected.',
    as: 'busy',
    path: '/reports/client',
    ready: '[data-testid="client-report-form"]',
    prepare: async (page) => {
      await page.fill('input[data-testid="client-report-client-name"]', 'Acme Corporation');
      await page.fill(
        'textarea[data-testid="client-report-contractor-details"]',
        'Ada Kowalska\nVAT ID: PL1234567890\nul. Długa 1, 00-001 Warszawa',
      );
      for (const { name } of Object.values(TRACKERS)) {
        await page.getByRole('checkbox', { name }).click();
      }
    },
  },
  {
    id: 'p08-profile',
    title: 'Profile',
    themes: 'both',
    shows: 'The Profile page: display name, timezone and preferences.',
    as: 'busy',
    path: '/profile',
    ready: '[data-testid="page-profile"]',
  },
  {
    id: 'p09-dashboard',
    title: 'Dashboard',
    themes: 'both',
    shows:
      "This month's Dashboard: the period controls, the summary, the time per Project as a chart and a table, the top Tasks beside the daily rhythm, and the 12-month heatmap.",
    as: 'busy',
    path: '/',
    ready: '[data-testid="dashboard-summary"]',
  },
];

const FEATURES: Array<Screen> = [
  {
    id: 'f01-timer-start-editor',
    title: 'Timer start editor',
    themes: 'light',
    shows: "The popover that moves the running timer's start: date and time.",
    as: 'busy',
    path: '/timer',
    ready: TIMER_SETTLED,
    overlay: true,
    prepare: async (page) => {
      await page.click('[data-testid="timer-elapsed"]');
      await page.waitForSelector('[data-testid="timer-start-editor-popover"]');
    },
  },
  {
    id: 'f23-running-pill-focused',
    title: 'Running pill, Task field focused',
    themes: 'light',
    shows:
      'The running pill in the top bar with its Task field focused: the state in which a phone shows its Project, hidden at rest.',
    as: 'busy',
    path: '/timer',
    ready: TIMER_SETTLED,
    overlay: true,
    phoneOnly: true,
    prepare: async (page) => {
      await page
        .locator('[data-testid="timer-title-input"] input, input[data-testid="timer-title-input"]')
        .first()
        .tap();
      // The focus un-hides the chip; a long Task may still leave it no room, so wait for the
      // focused state rather than a visible chip.
      await page
        .locator(String.raw`[data-testid="timer-project-chip"]:not(.max-sm\:hidden)`)
        .waitFor({ state: 'attached' });
    },
  },
  {
    id: 'f02-add-entry',
    title: 'Add time entry',
    themes: 'both',
    shows: 'The dialog for a manual Time entry, with a new Task typed in as its title.',
    as: 'busy',
    path: '/timer',
    ready: TIMER_SETTLED,
    overlay: true,
    prepare: async (page) => {
      await page.click('[data-testid="timer-view-add-entry"]');
      await page.waitForSelector('[data-testid="add-entry-dialog"]');
      await page
        .locator(
          '[data-testid="add-entry-title-input"] input, input[data-testid="add-entry-title-input"]',
        )
        .first()
        .fill('Sprint planning');
      // Picks the "new task" suggestion, which closes the list over the date field.
      await page.keyboard.press('Enter');
    },
  },
  {
    id: 'f03-issue-picker',
    title: 'Remote issue picker',
    themes: 'both',
    shows: 'Linking a Task to a remote issue from the Timer view: the search and its results.',
    as: 'busy',
    path: '/timer',
    ready: '[data-testid^="timer-group-remote-issue-unlinked-"]',
    overlay: true,
    prepare: async (page) => {
      await page.locator('[data-testid^="timer-group-remote-issue-unlinked-"]').first().click();
      await page.click('[data-testid="remote-issue-picker-mode-title"]');
      await page.fill('[data-testid="remote-issue-picker-query"]', 'release');
      await page.click('[data-testid="remote-issue-picker-submit"]');
      await page.waitForSelector('[data-testid="remote-issue-picker-results"]');
      // The popover may flip once results arrive, leaving the pointer over another row's issue
      // menu; park it on the empty canvas below the sidebar's navigation.
      await page.mouse.move(130, 700);
    },
  },
  {
    id: 'f04-timer-empty',
    title: 'Timer view, first visit',
    themes: 'light',
    shows: 'The Timer view of a user who has never tracked time.',
    as: 'new',
    path: '/timer',
    ready: '[data-testid="timer-view-never-tracked"]',
  },
  {
    id: 'f05-project-new',
    title: 'New Project',
    themes: 'light',
    shows: 'The dialog that creates a Project.',
    as: 'busy',
    path: '/projects',
    ready: '[data-testid="new-project-button"]',
    overlay: true,
    prepare: async (page) => {
      await page.click('[data-testid="new-project-button"]');
      await page.waitForSelector('[data-testid="project-dialog"]');
    },
  },
  {
    id: 'f06-project-edit',
    title: 'Edit Project',
    themes: 'light',
    shows: 'The dialog that edits a Project bound to a Tracker.',
    as: 'busy',
    path: '/projects',
    ready: '[data-testid^="edit-project-"]',
    overlay: true,
    prepare: async (page) => {
      await page.locator('[data-testid^="edit-project-"]').first().click();
      await page.waitForSelector('[data-testid="project-dialog"]');
    },
  },
  {
    id: 'f07-project-delete',
    title: 'Delete Project',
    themes: 'both',
    shows: 'The confirmation before a Project with Time entries is deleted.',
    as: 'busy',
    path: '/projects',
    ready: '[data-testid^="delete-project-"]',
    overlay: true,
    prepare: async (page) => {
      await page.locator('[data-testid^="delete-project-"]').first().click();
      await page.waitForSelector('[data-testid="confirm-modal"]');
    },
  },
  {
    id: 'f08-projects-empty',
    title: 'Projects, none yet',
    themes: 'light',
    shows: 'The Projects page before any Project exists.',
    as: 'new',
    path: '/projects',
    ready: '[data-testid="projects-empty-state"]',
  },
  {
    id: 'f09-tracker-new',
    title: 'New Tracker',
    themes: 'light',
    shows: 'The dialog that connects a Tracker: type, base URL, API secret, rounding.',
    as: 'busy',
    path: '/trackers',
    ready: '[data-testid="new-tracker-button"]',
    overlay: true,
    prepare: async (page) => {
      await page.click('[data-testid="new-tracker-button"]');
      await page.waitForSelector('[data-testid="tracker-dialog"]');
    },
  },
  {
    id: 'f10-tracker-import',
    title: 'Import from a Tracker',
    themes: 'light',
    shows: "The import dialog's first step: the date range and the remote projects to scan.",
    as: 'busy',
    path: '/trackers',
    ready: '[data-testid*="import-tracker-"]:visible',
    overlay: true,
    prepare: async (page) => {
      await page.locator('[data-testid*="import-tracker-"]:visible').first().click();
      await page.waitForSelector('[data-testid="tracker-import-dialog"]');
    },
  },
  {
    id: 'f11-trackers-empty',
    title: 'Trackers, none yet',
    themes: 'light',
    shows: 'The Trackers page before any Tracker is connected.',
    as: 'new',
    path: '/trackers',
    ready: '[data-testid="trackers-empty-state"]',
  },
  {
    id: 'f12-sync-activity-picker',
    title: 'Remote sync, activity picker',
    themes: 'both',
    shows: "A Remote sync row's activity list open, with the tracker's activities.",
    as: 'busy',
    path: `/sync/${syncDay()}`,
    ready: '[data-testid^="remote-sync-activity-select-"]',
    overlay: true,
    prepare: async (page) => {
      await page.locator('[data-testid^="remote-sync-activity-select-"]').first().click();
      await page.getByRole('option').first().waitFor();
    },
  },
  {
    id: 'f13-sync-export-review',
    title: 'Remote sync, export review',
    themes: 'light',
    shows: 'The review before sending time to the trackers: what will be sent, per Task.',
    as: 'busy',
    path: `/sync/${syncDay()}`,
    ready: '[data-testid^="remote-sync-activity-select-"]',
    overlay: true,
    prepare: async (page) => {
      await chooseFirstActivity(page);
      await page.click('[data-testid="remote-sync-export-button"]');
      await page.waitForSelector('[data-testid="remote-sync-export-dialog-body"]');
    },
  },
  {
    id: 'f14-sync-tracker-down',
    title: 'Remote sync, tracker unreachable',
    themes: 'light',
    shows:
      'Remote sync while both trackers fail: activities and the logs already in the tracker cannot load.',
    as: 'busy',
    path: `/sync/${syncDay()}`,
    ready: '[data-testid="remote-sync-page"]',
    before: failTrackers,
  },
  {
    id: 'f18-sync-last-expanded',
    title: 'Remote sync, last Task expanded',
    themes: 'light',
    shows:
      "Remote sync with the list's last Task expanded: its detail block ends cleanly above the card's bottom edge.",
    as: 'busy',
    path: `/sync/${syncDay()}`,
    ready: '[data-testid^="remote-sync-expand-"]',
    prepare: async (page) => {
      const expand = page.locator('[data-testid^="remote-sync-expand-"]').last();
      await expand.click();
      await page.waitForSelector('[data-testid^="remote-sync-expand-"][aria-expanded="true"]');
    },
  },
  {
    id: 'f24-sync-unverified-export',
    title: 'Remote sync, Unverified Export',
    themes: 'light',
    shows:
      'A Remote sync row whose last Export result was lost: it needs attention, says why under the row with Export again, and opens on the remote logs it can be matched to.',
    as: 'busy',
    path: `/sync/${syncDay()}`,
    ready: '[data-testid^="remote-sync-expand-"]',
    prepare: loseFirstExport,
  },
  {
    id: 'f15-navigation',
    title: 'Navigation',
    themes: 'light',
    shows:
      'The navigation in its other form: the collapsed rail on desktop, the open drawer on narrower screens.',
    as: 'busy',
    path: '/timer',
    ready: TIMER_SETTLED,
    prepare: async (page) => {
      const collapse = page.locator('[data-testid="sidebar-collapse"]');
      if (await collapse.isVisible()) {
        await collapse.click();
      } else {
        await showSidebar(page);
      }
    },
  },
  {
    id: 'f16-user-menu',
    title: 'User menu',
    themes: 'both',
    shows: "The user menu open from the sidebar's footer.",
    as: 'busy',
    path: '/timer',
    ready: TIMER_SETTLED,
    overlay: true,
    prepare: async (page) => {
      await showSidebar(page);
      await page.locator('[data-testid="app-user-footer-trigger"]:visible').first().click();
      await page.getByRole('menu').waitFor();
    },
  },
  {
    id: 'f17-extension-status',
    title: 'Extension status',
    themes: 'light',
    shows: "The browser extension's status details, open from the sidebar's footer.",
    as: 'busy',
    path: '/timer',
    ready: TIMER_SETTLED,
    overlay: true,
    prepare: async (page) => {
      await showSidebar(page);
      // `force`: in the phone drawer the trigger never settles for Playwright's stability check.
      await page
        .locator('[data-testid="extension-status-trigger"]:visible')
        .first()
        .click({ force: true });
      await page.waitForSelector('[data-testid="extension-status-popover"]');
    },
  },
  {
    id: 'f19-flagged-value-tap',
    title: 'Monthly report, flagged value tapped',
    themes: 'light',
    shows: 'A flagged timesheet value tapped on a touch screen: its reason in a popover.',
    as: 'busy',
    path: '/reports/monthly',
    ready: '[data-testid^="reports-warning-"]',
    overlay: true,
    touchOnly: true,
    prepare: async (page) => {
      await page.locator('[data-testid^="reports-warning-"]').first().tap();
      await page.waitForSelector('[data-testid^="reports-warning-"][data-testid$="-reason"]');
    },
  },
  {
    id: 'f20-heatmap-day-tap',
    title: 'Dashboard, 12-month day tapped',
    themes: 'light',
    shows:
      'A day of the 12-month heatmap tapped on a touch screen: its date, time and an action that opens its week.',
    as: 'busy',
    path: '/',
    ready: '[data-testid="dashboard-past-year-cell"].bg-heat-3',
    overlay: true,
    touchOnly: true,
    prepare: async (page) => {
      const cell = page.locator('[data-testid="dashboard-past-year-cell"].bg-heat-3').last();
      await cell.scrollIntoViewIfNeeded();
      await cell.tap();
      await page.waitForSelector('[data-testid="dashboard-past-year-popover"]');
    },
  },
  {
    id: 'f21-daily-rhythm-tap',
    title: 'Dashboard, Daily rhythm cell tapped',
    themes: 'light',
    shows:
      'A Daily rhythm cell tapped on a touch screen: its weekday, hour and average in a popover.',
    as: 'busy',
    path: '/',
    ready: '[data-testid="dashboard-weekday-hours-cell"]:not(.bg-heat-0)',
    overlay: true,
    touchOnly: true,
    prepare: async (page) => {
      const cell = page
        .locator('[data-testid="dashboard-weekday-hours-cell"]:not(.bg-heat-0)')
        .first();
      await cell.scrollIntoViewIfNeeded();
      await cell.tap();
      await page.waitForSelector('[data-testid="dashboard-weekday-hours-popover"]');
    },
  },
  {
    id: 'f22-sync-state-tap',
    title: 'Remote sync, row state tapped',
    themes: 'light',
    shows:
      "A Remote sync row's state mark tapped on a touch screen: the state and its reason in a popover.",
    as: 'busy',
    path: `/sync/${syncDay()}`,
    ready: 'button[data-testid^="remote-sync-state-"]',
    overlay: true,
    touchOnly: true,
    prepare: async (page) => {
      await page.locator('button[data-testid^="remote-sync-state-"]').first().tap();
      await page.waitForSelector('[data-testid^="remote-sync-state-reason-"]');
    },
  },
];

export const SCREENS = { pages: PAGES, features: FEATURES } satisfies Record<
  ScreenSet,
  Array<Screen>
>;
