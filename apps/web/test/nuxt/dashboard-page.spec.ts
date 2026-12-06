import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Router } from 'vue-router';
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime';
import { Temporal } from 'temporal-polyfill';
import DashboardPage from '../../app/pages/index.vue';
import type {
  DashboardDto,
  DashboardPastYearDto,
  DashboardWeekdayHoursDto,
} from '../../shared/types/dashboard';

/** The Dashboard page for given API answers; the numbers are the API suite's. */
interface DashboardHarness {
  query: Record<string, string | null | string[]>;
}
const harness = vi.hoisted(() => ({ fetch: vi.fn() }));
const route = reactive<DashboardHarness>({ query: {} });

mockNuxtImport('useRoute', () => () => route);
mockNuxtImport('useRequestFetch', () => () => harness.fetch);

/** The year up to 2026-11-24, a Tuesday, with time on the given days. */
function pastYear(seconds: Record<string, number> = {}): DashboardPastYearDto {
  const firstDay = Temporal.PlainDate.from('2025-11-25');
  return {
    firstDay: firstDay.toString(),
    lastDay: '2026-11-24',
    daySeconds: Array.from(
      { length: 365 },
      (_, index) => seconds[firstDay.add({ days: index }).toString()] ?? 0,
    ),
  };
}

/** The 12 weeks before 2026-11-24 with time in the given `ISO weekday/hour` cells. */
function weekdayHours(seconds: Record<string, number> = {}): DashboardWeekdayHoursDto {
  return {
    firstDay: '2026-09-01',
    lastDay: '2026-11-23',
    hourSeconds: Array.from({ length: 7 }, (_, row) =>
      Array.from({ length: 24 }, (_, hour) => seconds[`${row + 1}/${hour}`] ?? 0),
    ),
  };
}

const november: DashboardDto = {
  period: { kind: 'month', firstDay: '2026-11-01', lastDay: '2026-11-30' },
  today: '2026-11-24',
  timezone: 'UTC',
  firstDayOfWeek: 1,
  hasEntries: true,
  summary: { totalSeconds: 27_000, daysWithEntries: 4, averageSeconds: 6750 },
  buckets: [],
  groups: {
    project: [
      {
        kind: 'project',
        id: 'p1',
        name: 'Site',
        deleted: true,
        totalSeconds: 13_500,
        bucketSeconds: [],
        colorSlot: 0,
      },
      { kind: 'noProject', totalSeconds: 9000, bucketSeconds: [], colorSlot: null },
      {
        kind: 'project',
        id: 'p2',
        name: 'Site',
        deleted: false,
        totalSeconds: 4500,
        bucketSeconds: [],
        colorSlot: 1,
      },
    ],
    tracker: [
      {
        kind: 'tracker',
        id: 't1',
        name: 'Redmine',
        deleted: false,
        totalSeconds: 13_500,
        bucketSeconds: [],
        colorSlot: 0,
      },
      { kind: 'noProject', totalSeconds: 9000, bucketSeconds: [], colorSlot: null },
      { kind: 'local', totalSeconds: 4500, bucketSeconds: [], colorSlot: 1 },
    ],
  },
  topTasks: [
    {
      id: 'k1',
      name: 'Checkout',
      project: { id: 'p1', name: 'Site', deleted: true },
      remoteIssue: { id: '42', title: 'Fix the checkout', url: 'https://op.example.com/wp/42' },
      totalSeconds: 9000,
    },
    {
      id: 'k2',
      name: 'Checkout',
      project: { id: 'p2', name: 'Site', deleted: false },
      remoteIssue: null,
      totalSeconds: 5400,
    },
    {
      id: 'k3',
      name: 'Admin',
      project: null,
      remoteIssue: { id: '7', title: 'Bookkeeping', url: null },
      totalSeconds: 1800,
    },
  ],
  exportBacklog: ['2026-10-30', '2026-11-12'],
  pastYear: pastYear({ '2026-11-02': 3600 }),
  weekdayHours: weekdayHours({ '1/9': 2520 }),
};
const march: DashboardDto = {
  ...november,
  period: { kind: 'month', firstDay: '2026-03-01', lastDay: '2026-03-31' },
};
const emptyNovember: DashboardDto = {
  ...november,
  summary: { totalSeconds: 0, daysWithEntries: 0, averageSeconds: 0 },
  groups: { project: [], tracker: [] },
  topTasks: [],
};

const WEEK_BUCKETS = [
  '2026-11-16',
  '2026-11-17',
  '2026-11-18',
  '2026-11-19',
  '2026-11-20',
  '2026-11-21',
  '2026-11-22',
];
/** Seconds on the first days of the week, zero on the rest. */
function weekSeconds(...seconds: number[]): number[] {
  return WEEK_BUCKETS.map((_, index) => seconds[index] ?? 0);
}
const week: DashboardDto = {
  ...november,
  period: { kind: 'week', firstDay: '2026-11-16', lastDay: '2026-11-22' },
  summary: { totalSeconds: 18_000, daysWithEntries: 3, averageSeconds: 6000 },
  buckets: WEEK_BUCKETS,
  groups: {
    project: [
      {
        kind: 'project',
        id: 'p1',
        name: 'Site',
        deleted: false,
        totalSeconds: 12_600,
        bucketSeconds: weekSeconds(7200, 5400),
        colorSlot: 3,
      },
      {
        kind: 'noProject',
        totalSeconds: 3600,
        bucketSeconds: weekSeconds(1800, 0, 1800),
        colorSlot: null,
      },
      {
        kind: 'project',
        id: 'p2',
        name: 'Shop',
        deleted: false,
        totalSeconds: 1800,
        bucketSeconds: weekSeconds(1800),
        colorSlot: 0,
      },
    ],
    tracker: [],
  },
};

// Tooltips need the `UApp` provider, so they pass their trigger through and show their content
// only while open.
const stubs = {
  UTooltip: {
    props: ['open'],
    template: '<span><slot /><span v-if="open"><slot name="content" /></span></span>',
  },
};

let push: MockInstance<Router['push']>;
let wrapper: VueWrapper;

async function mountPage(): Promise<VueWrapper> {
  // Attached, so that focus moves between the chart's columns.
  wrapper = await mountSuspended(DashboardPage, { global: { stubs }, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

function byTestId(id: string) {
  return wrapper.find(`[data-testid="${id}"]`);
}

/** Leaves the next request pending until the returned function answers it. */
function holdAnswer() {
  let answer = (_dashboard: DashboardDto) => {};
  harness.fetch.mockReturnValue(
    new Promise<DashboardDto>((resolve) => {
      answer = resolve;
    }),
  );
  return answer;
}

/** The table's text, one list of cells per row, the headings first. */
function tableText() {
  return byTestId('dashboard-groups-table')
    .findAll('tr')
    .filter((row) => row.find('th, td').exists())
    .map((row) => row.findAll('th, td').map((cell) => cell.text()));
}

const STATES = ['loading', 'error', 'summary', 'empty-period', 'empty-account'] as const;

function visibleStates() {
  return STATES.filter((state) => byTestId(`dashboard-${state}`).exists());
}

beforeEach(() => {
  vi.restoreAllMocks();
  push = vi.spyOn(useRouter(), 'push').mockResolvedValue(undefined);
  route.query = {};
  harness.fetch.mockReset().mockResolvedValue(november);
});

afterEach(() => {
  wrapper.unmount();
  clearNuxtData();
});

describe('Dashboard states', () => {
  it('shows the loading state until the answer arrives', async () => {
    const answer = holdAnswer();
    await mountPage();
    expect(visibleStates()).toEqual(['loading']);
    expect(byTestId('dashboard-loading').attributes('aria-busy')).toBe('true');

    answer(november);
    await flushPromises();
    expect(visibleStates()).toEqual(['summary']);
  });

  it('shows the total, the days with entries and the average of the period', async () => {
    await mountPage();
    expect(byTestId('dashboard-total').text()).toBe('7:30');
    expect(byTestId('dashboard-days').text()).toBe('4');
    expect(byTestId('dashboard-average').text()).toBe('1:52');
  });

  it('shows zeros and a message for a period without entries', async () => {
    harness.fetch.mockResolvedValue(emptyNovember);
    await mountPage();
    expect(visibleStates()).toEqual(['summary', 'empty-period']);
    expect(byTestId('dashboard-total').text()).toBe('0:00');
    expect(byTestId('dashboard-days').text()).toBe('0');
    expect(byTestId('dashboard-average').text()).toBe('0:00');
    expect(byTestId('dashboard-tasks').exists()).toBe(false);
  });

  it('points an account without entries to the Timer', async () => {
    harness.fetch.mockResolvedValue({ ...emptyNovember, hasEntries: false });
    await mountPage();
    expect(visibleStates()).toEqual(['empty-account']);

    await byTestId('empty-state-cta').trigger('click');
    expect(push).toHaveBeenLastCalledWith('/timer');
  });

  it('shows the translated reason when the period in the URL is invalid', async () => {
    route.query = { period: 'decade' };
    const invalid = Object.assign(new Error('422'), {
      statusCode: 422,
      data: { data: { messageKey: 'error.dashboardPeriodInvalid' } },
    });
    harness.fetch.mockRejectedValue(invalid);
    await mountPage();
    expect(visibleStates()).toEqual(['error']);
    expect(byTestId('dashboard-error').find('[data-slot="title"]').text()).toBe(
      'Choose a week, a month or a year.',
    );
    expect(byTestId('dashboard-error').attributes('role')).toBe('alert');
    // Loading the same URL again cannot fix it, so there is nothing to retry.
    expect(byTestId('dashboard-error-retry').exists()).toBe(false);
  });

  it('shows a general error when the load fails', async () => {
    harness.fetch.mockRejectedValue(new Error('boom'));
    await mountPage();
    expect(visibleStates()).toEqual(['error']);
    expect(byTestId('dashboard-error').find('[data-slot="title"]').text()).toBe(
      'The dashboard could not be loaded.',
    );
    expect(byTestId('dashboard-groups').exists()).toBe(false);
    expect(byTestId('dashboard-tasks').exists()).toBe(false);

    const calls = harness.fetch.mock.calls.length;
    await byTestId('dashboard-error-retry').trigger('click');
    expect(harness.fetch.mock.calls.length).toBe(calls + 1);
  });
});

describe('Dashboard while another period loads', () => {
  it('replaces the previous error with the loading state', async () => {
    route.query = { period: 'decade' };
    harness.fetch.mockRejectedValue(new Error('422'));
    await mountPage();
    expect(visibleStates()).toEqual(['error']);

    const answer = holdAnswer();
    route.query = { period: 'month' };
    await flushPromises();
    expect(visibleStates()).toEqual(['loading']);

    answer(november);
    await flushPromises();
    expect(visibleStates()).toEqual(['summary']);
  });

  it('keeps the period label and switches the kind around the asked day', async () => {
    await mountPage();
    holdAnswer();
    route.query = { period: 'month', date: '2026-10-31' };
    await flushPromises();
    expect(byTestId('dashboard-period-label').text()).toBe('November 2026');

    await byTestId('dashboard-kind-week').trigger('click');
    expect(push).toHaveBeenLastCalledWith({
      path: '/',
      query: { period: 'week', date: '2026-10-31' },
    });
  });

  it('ignores a step until the shown period is the asked one', async () => {
    await mountPage();
    holdAnswer();
    route.query = { period: 'month', date: '2026-10-31' };
    await flushPromises();

    await byTestId('dashboard-prev').trigger('click');
    expect(push).not.toHaveBeenCalled();
  });
});

describe('Dashboard time per group', () => {
  it('lists every Project with its time and share', async () => {
    await mountPage();
    expect(tableText()).toEqual([
      ['Project', 'Time', 'Share'],
      ['Site deleted', '3:45', '50%'],
      ['No project', '2:30', '33%'],
      ['Site', '1:15', '17%'],
    ]);
    const table = byTestId('dashboard-groups-table');
    expect(table.find('caption').text()).toBe('Time by project');
    expect(table.findAll('[scope="row"]').map((header) => header.text())).toEqual([
      'Site deleted',
      'No project',
      'Site',
    ]);
  });

  it('switches to the Trackers without a request or a new address', async () => {
    await mountPage();
    const project = byTestId('dashboard-grouping-project');
    const tracker = byTestId('dashboard-grouping-tracker');
    expect(project.attributes('aria-pressed')).toBe('true');
    expect(tracker.attributes('aria-pressed')).toBe('false');
    expect(byTestId('dashboard-groups-hint').text()).toBe('Time per day, by project.');

    await tracker.trigger('click');
    expect(byTestId('dashboard-groups-hint').text()).toBe('Time per day, by tracker.');
    expect(tableText()).toEqual([
      ['Tracker', 'Time', 'Share'],
      ['Redmine', '3:45', '50%'],
      ['No project', '2:30', '33%'],
      ['Local', '1:15', '17%'],
    ]);
    expect(byTestId('dashboard-groups-table').find('caption').text()).toBe('Time by tracker');
    expect(byTestId('dashboard-grouping-project').attributes('aria-pressed')).toBe('false');
    expect(byTestId('dashboard-grouping-tracker').attributes('aria-pressed')).toBe('true');
    expect(harness.fetch).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
  });

  it('names the months of a year in its hint', async () => {
    harness.fetch.mockResolvedValue({ ...november, period: { ...november.period, kind: 'year' } });
    await mountPage();
    expect(byTestId('dashboard-groups-hint').text()).toBe('Time per month, by project.');
  });

  it('lists every group of a long period', async () => {
    const project = Array.from({ length: 12 }, (_, index) => ({
      kind: 'project' as const,
      id: `p${index}`,
      name: `Project ${index}`,
      deleted: false,
      totalSeconds: 2250,
      bucketSeconds: [],
      colorSlot: index < 6 ? index : null,
    }));
    harness.fetch.mockResolvedValue({ ...november, groups: { project, tracker: [] } });
    await mountPage();
    expect(tableText()).toHaveLength(13);
  });

  it('reads naturally in Polish', async () => {
    const { $i18n } = useNuxtApp();
    await $i18n.setLocale('pl');
    try {
      await mountPage();
      await byTestId('dashboard-grouping-tracker').trigger('click');
      expect(tableText()).toEqual([
        ['Tracker', 'Czas', 'Udział'],
        ['Redmine', '3:45', '50%'],
        ['Bez projektu', '2:30', '33%'],
        ['Lokalne', '1:15', '17%'],
      ]);
      await byTestId('dashboard-grouping-project').trigger('click');
      expect(tableText()[1]).toEqual(['Site usunięty', '3:45', '50%']);
    } finally {
      await $i18n.setLocale('en');
    }
  });

  it('shows placeholders while another period loads and keeps the grouping', async () => {
    await mountPage();
    await byTestId('dashboard-grouping-tracker').trigger('click');

    const answer = holdAnswer();
    route.query = { period: 'month', date: '2026-03-31' };
    await flushPromises();
    expect(byTestId('dashboard-groups-table').exists()).toBe(false);
    expect(byTestId('dashboard-groups').attributes('aria-busy')).toBe('true');

    answer(march);
    await flushPromises();
    expect(tableText()[0]).toEqual(['Tracker', 'Time', 'Share']);
    expect(byTestId('dashboard-groups').attributes('aria-busy')).toBe('false');
  });

  it('keeps the grouping across an empty period', async () => {
    await mountPage();
    await byTestId('dashboard-grouping-tracker').trigger('click');

    harness.fetch.mockResolvedValue(emptyNovember);
    route.query = { period: 'week' };
    await flushPromises();
    expect(byTestId('dashboard-groups').exists()).toBe(false);

    harness.fetch.mockResolvedValue(november);
    route.query = {};
    await flushPromises();
    expect(tableText()[0]).toEqual(['Tracker', 'Time', 'Share']);
  });
});

describe('Dashboard top Tasks', () => {
  /** The text a screen reader gets, its blocks apart, without what is hidden from it. */
  function spokenText(element: Element): string {
    const texts: string[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement?.closest('[aria-hidden="true"]')) texts.push(node.textContent ?? '');
    }
    return texts.join(' ').replace(/\s+/g, ' ').trim();
  }

  /** Each Task row as its cells' spoken text, the headings first. */
  function tasksText() {
    return byTestId('dashboard-tasks-table')
      .findAll('tr')
      .map((row) => row.findAll('th, td').map((cell) => spokenText(cell.element)));
  }

  it('lists each Task with its Project, Remote issue and time', async () => {
    await mountPage();
    expect(tasksText()).toEqual([
      ['Task', 'Issue', 'Time'],
      ['Checkout Site deleted', '#42: Fix the checkout', '2:30'],
      ['Checkout Site', 'No remote issue', '1:30'],
      ['Admin No project', '#7: Bookkeeping', '0:30'],
    ]);
    const table = byTestId('dashboard-tasks-table');
    expect(table.find('caption').text()).toBe(
      'Tasks with the most time in the period, with their project, remote issue and time',
    );
    expect(table.findAll('[scope="row"]').map((header) => spokenText(header.element))).toEqual([
      'Checkout Site deleted',
      'Checkout Site',
      'Admin No project',
    ]);
  });

  it('links a Task to its Remote issue only when the issue has an address', async () => {
    await mountPage();
    const issues = wrapper.findAll('[data-testid="dashboard-task-issue"]');
    expect(issues.map((issue) => issue.find('[aria-hidden="true"]').text())).toEqual(['#42', '#7']);
    const links = byTestId('dashboard-tasks-table').findAll('a');
    expect(links).toHaveLength(1);
    expect(links[0]?.attributes('href')).toBe('https://op.example.com/wp/42');
    expect(links[0]?.attributes('target')).toBe('_blank');
    expect(issues[1]?.attributes('tabindex')).toBe('0');
  });

  it('shows a muted dash for a Task without a Remote issue', async () => {
    await mountPage();
    const empty = byTestId('dashboard-task-no-issue');
    expect(empty.classes()).toContain('text-muted');
    expect(empty.find('[aria-hidden="true"]').text()).toBe('–');
  });

  it('says so instead of an empty list when the period has no Task', async () => {
    harness.fetch.mockResolvedValue({ ...november, topTasks: [] });
    await mountPage();
    expect(byTestId('dashboard-tasks-table').exists()).toBe(false);
    expect(byTestId('dashboard-tasks-empty').text()).toBe('No tasks in this period.');
  });

  it('shows placeholders while another period loads', async () => {
    await mountPage();
    const answer = holdAnswer();
    route.query = { period: 'month', date: '2026-03-31' };
    await flushPromises();
    expect(byTestId('dashboard-tasks-table').exists()).toBe(false);
    expect(byTestId('dashboard-tasks-empty').exists()).toBe(false);
    expect(byTestId('dashboard-tasks').attributes('aria-busy')).toBe('true');

    answer(march);
    await flushPromises();
    expect(tasksText()).toHaveLength(4);
    expect(byTestId('dashboard-tasks').attributes('aria-busy')).toBe('false');
  });

  it('reads naturally in Polish', async () => {
    const { $i18n } = useNuxtApp();
    await $i18n.setLocale('pl');
    try {
      await mountPage();
      expect(byTestId('dashboard-tasks').find('h2').text()).toBe(
        'Najbardziej czasochłonne zadania',
      );
      expect(tasksText()).toEqual([
        ['Zadanie', 'Zgłoszenie', 'Czas'],
        ['Checkout Site usunięty', '#42: Fix the checkout', '2:30'],
        ['Checkout Site', 'Brak zgłoszenia', '1:30'],
        ['Admin Bez projektu', '#7: Bookkeeping', '0:30'],
      ]);
    } finally {
      await $i18n.setLocale('en');
    }
  });
});

describe('Dashboard Export backlog', () => {
  function backlogLinks() {
    return byTestId('dashboard-export-backlog')
      .findAll('a')
      .map((link) => [link.text(), link.attributes('href')]);
  }

  /** The list's accessible name, from the visible label. */
  function backlogLabel() {
    const id = byTestId('dashboard-export-backlog').find('ul').attributes('aria-labelledby');
    return document.getElementById(id ?? '')?.textContent?.trim();
  }

  it('lists each day of the Export backlog with a link to its Remote Sync page', async () => {
    await mountPage();
    expect(backlogLabel()).toBe('Export backlog:');
    expect(backlogLinks()).toEqual([
      ['Oct 30', '/sync/2026-10-30'],
      ['Nov 12', '/sync/2026-11-12'],
    ]);
  });

  it('is absent when no day is waiting', async () => {
    harness.fetch.mockResolvedValue({ ...november, exportBacklog: [] });
    await mountPage();
    expect(visibleStates()).toEqual(['summary']);
    expect(byTestId('dashboard-export-backlog').exists()).toBe(false);
  });

  it('stays in a period without entries, since it does not depend on the period', async () => {
    harness.fetch.mockResolvedValue(emptyNovember);
    await mountPage();
    expect(backlogLinks()).toHaveLength(2);
  });

  it('is absent when the load fails', async () => {
    harness.fetch.mockRejectedValue(new Error('boom'));
    await mountPage();
    expect(byTestId('dashboard-export-backlog').exists()).toBe(false);
  });

  it('reads naturally in Polish', async () => {
    const { $i18n } = useNuxtApp();
    await $i18n.setLocale('pl');
    try {
      await mountPage();
      expect(backlogLabel()).toBe('Zaległy eksport:');
      expect(backlogLinks().map(([text]) => text)).toEqual(['30 paź', '12 lis']);
    } finally {
      await $i18n.setLocale('en');
    }
  });
});

describe('Dashboard chart', () => {
  function columns() {
    return wrapper.findAll('[data-testid="dashboard-chart-column"]');
  }

  function segmentColors(column: number) {
    return columns()
      [column]!.findAll('[data-testid="dashboard-chart-segment"]')
      .map((segment) => segment.classes().find((name) => name.startsWith('bg-chart-')));
  }

  function tooltip() {
    return byTestId('dashboard-chart-tooltip');
  }

  /** The tooltip's lines, the heading first, its parts split by a space. */
  function tooltipLines() {
    return tooltip()
      .findAll('p, li')
      .map((line) =>
        line
          .findAll('span')
          .map((part) => part.text())
          .filter(Boolean)
          .join(' '),
      );
  }

  it('stacks each day by group and names its breakdown', async () => {
    harness.fetch.mockResolvedValue(week);
    await mountPage();
    expect(columns().map((column) => column.text())).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    expect(columns()[0]!.attributes('aria-label')).toBe(
      'Mon, Nov 16: 3:00, of which Site 2:00, Shop 0:30, No project 0:30',
    );
    expect(columns()[3]!.attributes('aria-label')).toBe('Thu, Nov 19: 0:00');
    expect(segmentColors(0)).toEqual(['bg-chart-4', 'bg-chart-1', 'bg-chart-no-project']);
    expect(segmentColors(3)).toEqual([]);
    expect(
      wrapper.findAll('[data-testid="dashboard-chart-tick"]').map((tick) => tick.text()),
    ).toEqual(['0 h', '1 h', '2 h', '3 h']);
    expect(byTestId('dashboard-chart').find('[role="grid"]').attributes('aria-label')).toBe(
      'Time by project per day',
    );
  });

  it('marks a deleted group in the breakdown, beside one of the same name', async () => {
    const [site, noProject, shop] = week.groups.project;
    if (site?.kind !== 'project' || shop?.kind !== 'project' || !noProject) {
      throw new Error('The week has Site, No project and Shop');
    }
    harness.fetch.mockResolvedValue({
      ...week,
      groups: {
        project: [{ ...site, deleted: true }, noProject, { ...shop, name: 'Site' }],
        tracker: [],
      },
    });
    await mountPage();
    expect(columns()[0]!.attributes('aria-label')).toBe(
      'Mon, Nov 16: 3:00, of which Site (deleted) 2:00, Site 0:30, No project 0:30',
    );
    await columns()[0]!.trigger('mouseover');
    expect(tooltipLines().slice(1)).toEqual([
      'No project 0:30',
      'Site 0:30',
      'Site (deleted) 2:00',
    ]);
  });

  it('colors the six largest groups and folds the rest into Other, before No project', async () => {
    const project = Array.from({ length: 8 }, (_, index) => ({
      kind: 'project' as const,
      id: `p${index}`,
      name: `Project ${index}`,
      deleted: false,
      totalSeconds: (8 - index) * 600,
      bucketSeconds: weekSeconds((8 - index) * 600),
      colorSlot: index < 6 ? (index + 2) % 6 : null,
    }));
    const noProject = {
      kind: 'noProject' as const,
      totalSeconds: 60,
      bucketSeconds: weekSeconds(60),
      colorSlot: null,
    };
    harness.fetch.mockResolvedValue({
      ...week,
      groups: { project: [...project, noProject], tracker: [] },
    });
    await mountPage();

    const colored = ['bg-chart-3', 'bg-chart-4', 'bg-chart-5', 'bg-chart-6', 'bg-chart-1'];
    expect(segmentColors(0)).toEqual([
      ...colored,
      'bg-chart-2',
      'bg-chart-other',
      'bg-chart-no-project',
    ]);
    const swatches = wrapper.findAll('[data-testid="dashboard-group-swatch"]');
    expect(
      swatches.map((swatch) => swatch.classes().find((name) => name.startsWith('bg-'))),
    ).toEqual([
      ...colored,
      'bg-chart-2',
      'bg-chart-other',
      'bg-chart-other',
      'bg-chart-no-project',
    ]);

    await columns()[0]!.trigger('mouseover');
    expect(tooltipLines().slice(1, 4)).toEqual(['No project 0:01', 'Other 0:30', 'Project 5 0:30']);
  });

  it('labels the months of a year and the chart by month', async () => {
    const buckets = Array.from({ length: 12 }, (_, index) => {
      return `2026-${String(index + 1).padStart(2, '0')}-01`;
    });
    harness.fetch.mockResolvedValue({
      ...week,
      period: { kind: 'year', firstDay: '2026-01-01', lastDay: '2026-12-31' },
      buckets,
      groups: {
        project: [
          {
            kind: 'project',
            id: 'p1',
            name: 'Site',
            deleted: false,
            totalSeconds: 540_000,
            bucketSeconds: buckets.map((_, index) => (index === 7 ? 540_000 : 0)),
            colorSlot: 0,
          },
        ],
        tracker: [],
      },
    });
    await mountPage();
    expect(columns().map((column) => column.text())).toEqual([
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ]);
    expect(columns()[7]!.attributes('aria-label')).toBe(
      'August 2026: 150:00, of which Site 150:00',
    );
    expect(
      wrapper.findAll('[data-testid="dashboard-chart-tick"]').map((tick) => tick.text()),
    ).toEqual(['0 h', '50 h', '100 h', '150 h']);
    expect(byTestId('dashboard-chart').find('[role="grid"]').attributes('aria-label')).toBe(
      'Time by project per month',
    );
  });

  it('is one tab stop that arrow keys, Home and End move through', async () => {
    harness.fetch.mockResolvedValue(week);
    await mountPage();
    const tabStops = () => columns().map((column) => column.attributes('tabindex'));
    expect(tabStops()).toEqual(['0', '-1', '-1', '-1', '-1', '-1', '-1']);

    const first = columns()[0]!.element;
    if (!(first instanceof HTMLElement)) throw new Error('A column is an element');
    first.focus();
    await columns()[0]!.trigger('keydown', { key: 'ArrowRight' });
    expect(document.activeElement).toBe(columns()[1]!.element);
    expect(tabStops()).toEqual(['-1', '0', '-1', '-1', '-1', '-1', '-1']);

    await columns()[1]!.trigger('keydown', { key: 'End' });
    expect(document.activeElement).toBe(columns()[6]!.element);
    await columns()[6]!.trigger('keydown', { key: 'ArrowRight' });
    expect(document.activeElement).toBe(columns()[6]!.element);
    await columns()[6]!.trigger('keydown', { key: 'Home' });
    expect(document.activeElement).toBe(columns()[0]!.element);
    await columns()[0]!.trigger('keydown', { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(columns()[0]!.element);
  });

  it('shows the breakdown of a column on hover and on focus', async () => {
    harness.fetch.mockResolvedValue(week);
    await mountPage();
    expect(tooltip().exists()).toBe(false);

    await columns()[1]!.trigger('mouseover');
    expect(tooltipLines()).toEqual(['Tue, Nov 17 1:30', 'Site 1:30']);
    await tooltip().trigger('pointerover');
    expect(tooltip().exists()).toBe(true);
    await byTestId('dashboard-total').trigger('pointerover');
    expect(tooltip().exists()).toBe(false);

    await columns()[0]!.trigger('focusin');
    expect(tooltipLines()).toEqual([
      'Mon, Nov 16 3:00',
      'No project 0:30',
      'Shop 0:30',
      'Site 2:00',
    ]);
    await columns()[0]!.trigger('keydown', { key: 'Escape' });
    expect(tooltip().exists()).toBe(false);
    await columns()[2]!.trigger('mouseover');
    await byTestId('dashboard-grouping-tracker').trigger('keydown', { key: 'Escape' });
    expect(tooltip().exists()).toBe(false);
    await byTestId('dashboard-total').trigger('pointerover');
    await columns()[0]!.trigger('focusout');
    await columns()[0]!.trigger('focusin');
    expect(tooltip().exists()).toBe(true);
    await columns()[0]!.trigger('focusout');
    expect(tooltip().exists()).toBe(false);
  });

  it('reads naturally in Polish', async () => {
    const { $i18n } = useNuxtApp();
    await $i18n.setLocale('pl');
    try {
      harness.fetch.mockResolvedValue(week);
      await mountPage();
      expect(columns()[0]!.attributes('aria-label')).toBe(
        'pon., 16 lis: 3:00, w\u00a0tym Site 2:00, Shop 0:30 i Bez projektu 0:30',
      );
      expect(byTestId('dashboard-chart').find('[role="grid"]').attributes('aria-label')).toBe(
        'Czas według projektów w\u00a0podziale na\u00a0dni',
      );
    } finally {
      await $i18n.setLocale('en');
    }
  });
});

describe('Dashboard past year', () => {
  function days() {
    return wrapper.findAll('[data-testid="dashboard-past-year-cell"]');
  }

  /** The day cell whose name starts with the date. */
  function day(date: string) {
    const found = days().find((cell) => cell.attributes('aria-label')?.startsWith(`${date}:`));
    if (!found) throw new Error(`No day ${date}`);
    return found;
  }

  function texts(id: string) {
    return wrapper.findAll(`[data-testid="${id}"]`).map((element) => element.text());
  }

  function focused() {
    return document.activeElement?.getAttribute('aria-label');
  }

  async function press(key: string) {
    const cell = days().find((candidate) => candidate.element === document.activeElement);
    await cell?.trigger('keydown', { key });
  }

  it('names the first column by its month when no month starts near it', async () => {
    harness.fetch.mockResolvedValue({
      ...november,
      pastYear: {
        firstDay: '2025-12-04',
        lastDay: '2026-12-03',
        daySeconds: Array.from({ length: 365 }, () => 0),
      },
    });
    await mountPage();
    const months = byTestId('dashboard-past-year-columns').findAll(
      '[data-testid="dashboard-past-year-column-label"]',
    );
    const full = (month: (typeof months)[number] | undefined) =>
      month?.get('[data-testid="dashboard-past-year-column-label-full"]').text();
    const short = (month: (typeof months)[number] | undefined) =>
      month?.get('[data-testid="dashboard-past-year-column-label-short"]').text();
    // The first and the last label carry their year; a section narrower than the desktop's shows
    // every label without it, and the line under the title opens with the range they span.
    expect(full(months[0])).toBe('Dec 2025');
    expect(short(months[0])).toBe('Dec');
    expect(months[1]?.text()).toBe('Jan');
    expect(full(months.at(-1))).toBe('Dec 2026');
    expect(short(months.at(-1))).toBe('Dec');
    expect(byTestId('dashboard-past-year-hint-lead').text()).toBe('Dec 2025 – Dec 2026');
    // Under touch on a phone, where the grid scrolls, the hint says so first.
    const swipe = byTestId('dashboard-past-year-swipe-hint');
    expect(swipe.text()).toBe('Swipe for earlier months.');
    expect(swipe.classes()).toEqual(
      expect.arrayContaining(['hidden', 'max-sm:pointer-coarse:inline']),
    );
    expect(byTestId('dashboard-past-year-hint-lead').classes()).toEqual(
      expect.arrayContaining(['hidden', '@max-[52rem]/heatmap:inline']),
    );
    // The first track holds the row labels, so the first week is grid column 2.
    expect(months[0]?.attributes('style')).toContain('--label-col: 2 /');
  });

  it('shows every day of the year up to today in weekday rows, with a legend', async () => {
    harness.fetch.mockResolvedValue({
      ...november,
      pastYear: pastYear({
        '2026-11-24': 7260,
        '2026-11-23': 7200,
        '2026-11-20': 14_400,
        '2026-11-19': 28_800,
        '2026-11-18': 28_860,
      }),
    });
    await mountPage();
    expect(days()).toHaveLength(365);
    expect(texts('dashboard-past-year-row')).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    // Row by row: Monday's first day is in the second week, Tuesday's in the first. Days of
    // today's year are named without it.
    expect(days()[0]!.attributes('aria-label')).toBe('Mon, Dec 1, 2025: 0:00');
    expect(days()[52]!.attributes('aria-label')).toBe('Tue, Nov 25, 2025: 0:00');
    const months = byTestId('dashboard-past-year-columns').findAll(
      '[data-testid="dashboard-past-year-column-label-full"], [data-testid="dashboard-past-year-column-label"]:not(:has(span))',
    );
    expect(months.map((month) => month.text())).toEqual([
      'Dec 2025',
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov 2026',
    ]);

    const level = (date: string) =>
      day(date)
        .classes()
        .find((name) => name.startsWith('bg-heat-'));
    expect(
      [
        'Tue, Nov 17',
        'Mon, Nov 23',
        'Tue, Nov 24',
        'Fri, Nov 20',
        'Thu, Nov 19',
        'Wed, Nov 18',
      ].map((date) => level(date)),
    ).toEqual(['bg-heat-0', 'bg-heat-1', 'bg-heat-2', 'bg-heat-2', 'bg-heat-3', 'bg-heat-4']);
    expect(day('Thu, Nov 19').attributes('aria-label')).toBe('Thu, Nov 19: 8:00');
    expect(
      byTestId('dashboard-past-year-legend')
        .findAll('li')
        .map((item) => item.text()),
    ).toEqual(['No time', 'Up to 2 h', 'Up to 4 h', 'Up to 8 h', 'Over 8 h']);
    expect(byTestId('dashboard-past-year').find('[role="grid"]').attributes('aria-label')).toBe(
      'Time per day over the last 12 months',
    );
  });

  it('starts its rows on the first day of the week', async () => {
    harness.fetch.mockResolvedValue({ ...november, firstDayOfWeek: 7 });
    await mountPage();
    expect(texts('dashboard-past-year-row')).toEqual([
      'Sun',
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
    ]);
    expect(days()[0]!.attributes('aria-label')).toBe('Sun, Nov 30, 2025: 0:00');
  });

  it('is one tab stop, on today, that arrow keys, Home and End move by day and week', async () => {
    await mountPage();
    const tabStops = days().filter((cell) => cell.attributes('tabindex') === '0');
    expect(tabStops.map((cell) => cell.attributes('aria-label'))).toEqual(['Tue, Nov 24: 0:00']);

    const today = tabStops[0]!.element;
    if (!(today instanceof HTMLElement)) throw new Error('A day is an element');
    today.focus();
    await press('ArrowUp');
    expect(focused()).toBe('Mon, Nov 23: 0:00');
    await press('ArrowLeft');
    expect(focused()).toBe('Mon, Nov 16: 0:00');
    await press('ArrowRight');
    await press('ArrowDown');
    expect(focused()).toBe('Tue, Nov 24: 0:00');
    await press('ArrowDown');
    await press('ArrowRight');
    expect(focused()).toBe('Tue, Nov 24: 0:00');
    await press('Home');
    expect(focused()).toBe('Tue, Nov 25, 2025: 0:00');
    await press('ArrowUp');
    await press('ArrowLeft');
    expect(focused()).toBe('Tue, Nov 25, 2025: 0:00');
    await press('End');
    expect(focused()).toBe('Tue, Nov 24: 0:00');
  });

  it('shows the date and time of a day on hover and on focus', async () => {
    await mountPage();
    const tooltip = () => byTestId('dashboard-past-year-tooltip');
    expect(tooltip().exists()).toBe(false);

    await day('Mon, Nov 2').trigger('mouseover');
    const parts = tooltip().findAll('span');
    expect(parts.map((part) => part.text())).toEqual(['Mon, Nov 2', '1:00']);
    await byTestId('dashboard-total').trigger('pointerover');
    expect(tooltip().exists()).toBe(false);

    await day('Tue, Nov 3').trigger('focusin');
    expect(tooltip().text()).toContain('Tue, Nov 3');
    await day('Tue, Nov 3').trigger('keydown', { key: 'Escape' });
    expect(tooltip().exists()).toBe(false);
  });

  it.each([
    ['a click', (cell: ReturnType<typeof day>) => cell.trigger('click')],
    ['Enter', (cell: ReturnType<typeof day>) => cell.trigger('keydown', { key: 'Enter' })],
    ['Space', (cell: ReturnType<typeof day>) => cell.trigger('keydown', { key: ' ' })],
  ])('opens the week of a day on %s and goes back to the top', async (_label, activate) => {
    await mountPage();
    // The router takes the page to the week.
    push.mockImplementation(async () => {
      route.query = { period: 'week', date: '2026-11-19' };
    });
    const scroller = wrapper.element.parentElement;
    if (!scroller) throw new Error('The page is attached');
    scroller.scrollTop = 500;

    const cell = day('Thu, Nov 19');
    if (!(cell.element instanceof HTMLElement)) throw new Error('A day is an element');
    cell.element.focus();
    await activate(cell);
    expect(push).toHaveBeenLastCalledWith({
      path: '/',
      query: { period: 'week', date: '2026-11-19' },
    });
    expect(scroller.scrollTop).toBe(0);
    await flushPromises();
    expect(document.activeElement?.getAttribute('data-testid')).toBe('dashboard-kind-week');
  });

  it('on a tap under a coarse pointer, selects the day in a popover that opens its week', async () => {
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = matchMedia(query);
      Object.defineProperty(list, 'matches', { value: query === '(pointer: coarse)' });
      return list;
    });
    await mountPage();
    const popover = () =>
      document.body.querySelector('[data-testid="dashboard-past-year-popover"]');

    await day('Thu, Nov 19').trigger('click');
    await flushPromises();
    expect(push).not.toHaveBeenCalled();
    expect(popover()?.textContent).toContain('Thu, Nov 19');
    expect(byTestId('dashboard-past-year-tooltip').exists()).toBe(false);

    const open = document.body.querySelector(
      '[data-testid="dashboard-past-year-popover-activate"]',
    );
    if (!(open instanceof HTMLElement)) throw new Error('The popover has its action');
    expect(open.textContent?.trim()).toBe('Open week');
    open.click();
    await flushPromises();
    expect(push).toHaveBeenLastCalledWith({
      path: '/',
      query: { period: 'week', date: '2026-11-19' },
    });
    expect(popover()).toBeNull();
  });

  it('words its hint for each pointer, shown by the pointer', async () => {
    await mountPage();
    const hint = byTestId('dashboard-past-year-hint');
    const fineHint = hint.findAll('span').find((span) => span.classes('pointer-coarse:hidden'));
    expect(fineHint?.text()).toBe('Select a day to open its week.');
    const touchHint = byTestId('dashboard-past-year-touch-hint');
    expect(touchHint.text()).toBe('Tap a day, then open its week.');
    expect(touchHint.classes()).toEqual(
      expect.arrayContaining(['hidden', 'pointer-coarse:inline']),
    );
  });

  it('stays in a period without entries and while another period loads', async () => {
    harness.fetch.mockResolvedValue(emptyNovember);
    await mountPage();
    expect(days()).toHaveLength(365);

    holdAnswer();
    route.query = { period: 'week', date: '2026-11-02' };
    await flushPromises();
    expect(visibleStates()).toEqual(['loading']);
    expect(day('Mon, Nov 2').attributes('aria-label')).toBe('Mon, Nov 2: 1:00');
  });

  it('is absent when the load fails and for an account without entries', async () => {
    harness.fetch.mockRejectedValue(new Error('boom'));
    await mountPage();
    expect(byTestId('dashboard-past-year').exists()).toBe(false);
    wrapper.unmount();
    clearNuxtData();

    harness.fetch.mockResolvedValue({ ...emptyNovember, hasEntries: false });
    await mountPage();
    expect(byTestId('dashboard-past-year').exists()).toBe(false);
  });

  it('reads naturally in Polish', async () => {
    const { $i18n } = useNuxtApp();
    await $i18n.setLocale('pl');
    try {
      await mountPage();
      expect(texts('dashboard-past-year-row')[0]).toBe('pn');
      expect(day('Wt., 24 lis').attributes('tabindex')).toBe('0');
      expect(
        byTestId('dashboard-past-year-legend')
          .findAll('li')
          .map((item) => item.text()),
      ).toEqual(['Brak czasu', 'Do\u00a02 h', 'Do\u00a04 h', 'Do\u00a08 h', 'Ponad 8 h']);
    } finally {
      await $i18n.setLocale('en');
    }
  });
});

describe('Dashboard weekday-by-hour heatmap', () => {
  function cells() {
    return wrapper.findAll('[data-testid="dashboard-weekday-hours-cell"]');
  }

  /** The cell whose name starts with the weekday and hours. */
  function cell(hours: string) {
    const found = cells().find((element) =>
      element.attributes('aria-label')?.startsWith(`${hours}:`),
    );
    if (!found) throw new Error(`No hour ${hours}`);
    return found;
  }

  function texts(id: string) {
    return wrapper.findAll(`[data-testid="${id}"]`).map((element) => element.text());
  }

  function focused() {
    return document.activeElement?.getAttribute('aria-label');
  }

  async function press(key: string) {
    const current = cells().find((candidate) => candidate.element === document.activeElement);
    await current?.trigger('keydown', { key });
  }

  it('labels every 6 hours on a phone, each label centred on its column', async () => {
    harness.fetch.mockResolvedValue({ ...november, weekdayHours: weekdayHours({}) });
    await mountPage();
    const labels = byTestId('dashboard-weekday-hours-columns').findAll(
      '[data-testid="dashboard-weekday-hours-column-label"]',
    );
    const onPhone = labels.filter((label) => !label.classes().includes('max-sm:hidden'));
    expect(onPhone.map((label) => label.text())).toEqual(['0:00', '6:00', '12:00', '18:00']);
    expect(onPhone[1]?.classes()).toContain('max-sm:justify-self-center');
    // 6:00 is column 7, the row labels holding the first track.
    expect(onPhone[1]?.attributes('style')).toContain('--label-phone-col: 8 / 9');
  });

  it('shows every hour of each weekday in rows, with a legend', async () => {
    harness.fetch.mockResolvedValue({
      ...november,
      weekdayHours: weekdayHours({
        '1/9': 900,
        '1/10': 960,
        '1/11': 1800,
        '1/12': 2700,
        '1/13': 2760,
        '1/14': 959,
        '1/15': 59,
        '5/23': 3600,
      }),
    });
    await mountPage();
    expect(cells()).toHaveLength(7 * 24);
    expect(texts('dashboard-weekday-hours-row')).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    const hours = byTestId('dashboard-weekday-hours-columns').findAll('span');
    expect(hours.map((hour) => hour.text()).filter(Boolean)).toEqual([
      '0:00',
      '3:00',
      '6:00',
      '9:00',
      '12:00',
      '15:00',
      '18:00',
      '21:00',
    ]);
    expect(cells()[0]!.attributes('aria-label')).toBe('Mon, 0:00–1:00: 0:00');
    expect(cells()[24]!.attributes('aria-label')).toBe('Tue, 0:00–1:00: 0:00');
    expect(cell('Fri, 23:00–0:00').attributes('aria-label')).toBe('Fri, 23:00–0:00: 1:00');

    const level = (hours: string) =>
      cell(hours)
        .classes()
        .find((name) => name.startsWith('bg-heat-'));
    expect(
      [
        'Mon, 8:00–9:00',
        'Mon, 9:00–10:00',
        'Mon, 10:00–11:00',
        'Mon, 11:00–12:00',
        'Mon, 12:00–13:00',
        'Mon, 13:00–14:00',
        'Fri, 23:00–0:00',
        // Shown as 0:15 and 0:00: the level follows the time shown.
        'Mon, 14:00–15:00',
        'Mon, 15:00–16:00',
      ].map(level),
    ).toEqual([
      'bg-heat-0',
      'bg-heat-1',
      'bg-heat-2',
      'bg-heat-2',
      'bg-heat-3',
      'bg-heat-4',
      'bg-heat-4',
      'bg-heat-1',
      'bg-heat-0',
    ]);
    expect(
      byTestId('dashboard-weekday-hours-legend')
        .findAll('li')
        .map((item) => item.text()),
    ).toEqual(['No time', 'Up to 15 min', 'Up to 30 min', 'Up to 45 min', 'Up to 60 min']);
    const grid = byTestId('dashboard-weekday-hours').find('[role="grid"]');
    expect(grid.attributes('aria-label')).toBe('Average time per weekday and hour');
    expect(byTestId('dashboard-weekday-hours').text()).toContain(
      'Average time per hour over the last 12 weeks, today left out.',
    );
  });

  it('starts its rows on the first day of the week', async () => {
    harness.fetch.mockResolvedValue({ ...november, firstDayOfWeek: 7 });
    await mountPage();
    expect(texts('dashboard-weekday-hours-row')).toEqual([
      'Sun',
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
    ]);
    expect(cells()[0]!.attributes('aria-label')).toBe('Sun, 0:00–1:00: 0:00');
    expect(cells()[24 + 9]!.attributes('aria-label')).toBe('Mon, 9:00–10:00: 0:42');
  });

  it('is one tab stop that arrow keys, Home and End move by hour and weekday', async () => {
    await mountPage();
    const tabStops = cells().filter((element) => element.attributes('tabindex') === '0');
    expect(tabStops.map((element) => element.attributes('aria-label'))).toEqual([
      'Mon, 0:00–1:00: 0:00',
    ]);

    const first = tabStops[0]!.element;
    if (!(first instanceof HTMLElement)) throw new Error('An hour is an element');
    first.focus();
    await press('ArrowUp');
    await press('ArrowLeft');
    expect(focused()).toBe('Mon, 0:00–1:00: 0:00');
    await press('ArrowRight');
    expect(focused()).toBe('Mon, 1:00–2:00: 0:00');
    await press('ArrowDown');
    expect(focused()).toBe('Tue, 1:00–2:00: 0:00');
    await press('ArrowLeft');
    await press('ArrowLeft');
    expect(focused()).toBe('Mon, 23:00–0:00: 0:00');
    await press('End');
    expect(focused()).toBe('Sun, 23:00–0:00: 0:00');
    await press('ArrowRight');
    await press('ArrowDown');
    expect(focused()).toBe('Sun, 23:00–0:00: 0:00');
    await press('Home');
    expect(focused()).toBe('Mon, 0:00–1:00: 0:00');

    await press('Enter');
    await cell('Mon, 0:00–1:00').trigger('click');
    expect(push).not.toHaveBeenCalled();
  });

  it('shows the hours and time of a tapped cell in a popover under a coarse pointer', async () => {
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = matchMedia(query);
      Object.defineProperty(list, 'matches', { value: query === '(pointer: coarse)' });
      return list;
    });
    await mountPage();
    const popover = () =>
      document.body.querySelector('[data-testid="dashboard-weekday-hours-popover"]');

    await cell('Mon, 9:00–10:00').trigger('click');
    await flushPromises();
    expect(
      [...(popover()?.querySelectorAll('p > span') ?? [])].map((part) => part.textContent),
    ).toEqual(['Mon, 9:00–10:00', '0:42']);
    // A cell has nothing to open: no action, and the tooltip stays away.
    expect(popover()?.querySelector('button')).toBeNull();
    expect(byTestId('dashboard-weekday-hours-tooltip').exists()).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it('shows the hours and time of a cell on hover and on focus', async () => {
    await mountPage();
    const tooltip = () => byTestId('dashboard-weekday-hours-tooltip');
    expect(tooltip().exists()).toBe(false);

    await cell('Mon, 9:00–10:00').trigger('mouseover');
    const parts = tooltip().findAll('span');
    expect(parts.map((part) => part.text())).toEqual(['Mon, 9:00–10:00', '0:42']);
    await byTestId('dashboard-total').trigger('pointerover');
    expect(tooltip().exists()).toBe(false);

    await cell('Tue, 15:00–16:00').trigger('focusin');
    expect(tooltip().text()).toContain('Tue, 15:00–16:00');
    await cell('Tue, 15:00–16:00').trigger('keydown', { key: 'Escape' });
    expect(tooltip().exists()).toBe(false);
  });

  it('stays in a period without entries and while another period loads', async () => {
    harness.fetch.mockResolvedValue(emptyNovember);
    await mountPage();
    expect(byTestId('dashboard-tasks').exists()).toBe(false);
    expect(cells()).toHaveLength(7 * 24);

    holdAnswer();
    route.query = { period: 'week', date: '2026-11-02' };
    await flushPromises();
    expect(visibleStates()).toEqual(['loading']);
    expect(cells()[9]!.attributes('aria-label')).toBe('Mon, 9:00–10:00: 0:42');
  });

  it('is absent when the load fails and for an account without entries', async () => {
    harness.fetch.mockRejectedValue(new Error('boom'));
    await mountPage();
    expect(byTestId('dashboard-weekday-hours').exists()).toBe(false);
    wrapper.unmount();
    clearNuxtData();

    harness.fetch.mockResolvedValue({ ...emptyNovember, hasEntries: false });
    await mountPage();
    expect(byTestId('dashboard-weekday-hours').exists()).toBe(false);
  });

  it('reads naturally in Polish', async () => {
    const { $i18n } = useNuxtApp();
    await $i18n.setLocale('pl');
    try {
      await mountPage();
      expect(texts('dashboard-weekday-hours-row')[0]).toBe('pn');
      expect(cells()[9]!.attributes('aria-label')).toBe('Pon., 9:00–10:00: 0:42');
      expect(
        byTestId('dashboard-weekday-hours-legend')
          .findAll('li')
          .map((item) => item.text()),
      ).toEqual([
        'Brak czasu',
        'Do\u00a015 min',
        'Do\u00a030 min',
        'Do\u00a045 min',
        'Do\u00a060 min',
      ]);
    } finally {
      await $i18n.setLocale('en');
    }
  });
});

describe('Dashboard period', () => {
  it('asks for exactly what the URL says, repeated values included', async () => {
    route.query = { period: ['week', 'month'], date: '2026-08-05', other: 'x' };
    await mountPage();
    expect(harness.fetch).toHaveBeenCalledExactlyOnceWith('/api/dashboard', {
      query: { period: ['week', 'month'], date: '2026-08-05' },
    });
  });

  it.each<[string, DashboardDto['period'], string]>([
    ['month', november.period, 'November 2026'],
    ['year', { kind: 'year', firstDay: '2026-01-01', lastDay: '2026-12-31' }, '2026'],
    [
      'week',
      { kind: 'week', firstDay: '2026-12-28', lastDay: '2027-01-03' },
      'Dec 28, 2026 – Jan 3, 2027',
    ],
  ])('labels a %s', async (kind, period, label) => {
    route.query = { period: kind };
    harness.fetch.mockResolvedValue({ ...november, period });
    await mountPage();
    expect(byTestId('dashboard-period-label').text()).toBe(label);
    const pressed = wrapper.findAll('[data-testid^="dashboard-kind-"][aria-pressed="true"]');
    expect(pressed.map((button) => button.attributes('data-testid'))).toEqual([
      `dashboard-kind-${kind}`,
    ]);
  });

  it('steps to the previous and the next period', async () => {
    route.query = { date: '2026-03-17' };
    harness.fetch.mockResolvedValue(march);
    await mountPage();

    await byTestId('dashboard-next').trigger('click');
    expect(push).toHaveBeenLastCalledWith({
      path: '/',
      query: { period: 'month', date: '2026-04-01' },
    });
    await byTestId('dashboard-prev').trigger('click');
    expect(push).toHaveBeenLastCalledWith({
      path: '/',
      query: { period: 'month', date: '2026-02-28' },
    });
  });

  it.each<[string, Partial<DashboardDto>, boolean]>([
    ['the current period', {}, true],
    ['a period ending today', { today: '2026-11-30' }, true],
    ['the period before the current one', { today: '2026-12-01' }, false],
    ['a future period', { today: '2026-05-01' }, true],
  ])('%s has the next step unavailable: %s', async (_label, overrides, unavailable) => {
    harness.fetch.mockResolvedValue({ ...november, ...overrides });
    await mountPage();
    expect(byTestId('dashboard-next').attributes('disabled') !== undefined).toBe(unavailable);
    expect(byTestId('dashboard-prev').attributes('disabled')).toBeUndefined();
  });

  it('switches from the current period to the one containing today', async () => {
    route.query = { date: '2026-11-01' };
    await mountPage();
    await byTestId('dashboard-kind-week').trigger('click');
    expect(push).toHaveBeenLastCalledWith({
      path: '/',
      query: { period: 'week', date: '2026-11-24' },
    });
  });

  it('keeps the asked day when switching away from a past period', async () => {
    route.query = { date: '2026-03-17' };
    harness.fetch.mockResolvedValue(march);
    await mountPage();
    await byTestId('dashboard-kind-week').trigger('click');
    expect(push).toHaveBeenLastCalledWith({
      path: '/',
      query: { period: 'week', date: '2026-03-17' },
    });
  });

  it('leads out of an invalid date', async () => {
    route.query = { period: 'month', date: 'yesterday' };
    harness.fetch.mockRejectedValue(new Error('422'));
    await mountPage();
    expect(byTestId('dashboard-prev').attributes('disabled')).toBeDefined();
    expect(byTestId('dashboard-next').attributes('disabled')).toBeDefined();

    await byTestId('dashboard-kind-month').trigger('click');
    expect(push).toHaveBeenLastCalledWith({ path: '/', query: { period: 'month' } });
  });
});
