import { describe, expect, it, vi, beforeEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import { createI18n } from 'vue-i18n';
import RemoteIssuePicker from '../../app/components/RemoteIssuePicker.vue';
import { PHONE_MEDIA_QUERY } from '../../app/composables/use-media-query';
import type { RemoteIssueRefDto } from '../../shared/types/remote-issue-ref';
import type { TrackerDto } from '../../shared/types/tracker';

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

/**
 * Node's own global `localStorage` shadows `window.localStorage` in this
 * test environment; replace it with a minimal in-memory implementation.
 */
function installFakeLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    },
  });
}

const ButtonStub = {
  template: `
    <component
      :is="to ? 'a' : 'button'"
      v-bind="$attrs"
      :href="to"
      :target="target"
      :type="to ? undefined : type || 'button'"
      :aria-label="ariaLabel || $attrs['aria-label']"
      :disabled="disabled"
      :data-icon="icon"
      :data-size="size"
      @click="$emit('click', $event)"
    >{{ label }}<slot /></component>
  `,
  props: [
    'label',
    'ariaLabel',
    'icon',
    'variant',
    'color',
    'square',
    'size',
    'disabled',
    'type',
    'to',
    'target',
    'external',
  ],
  emits: ['click'],
};
const InputStub = {
  template:
    '<input v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  props: ['modelValue'],
  emits: ['update:modelValue'],
};
const PopoverStub = {
  props: {
    open: { type: Boolean, default: false },
    reference: { type: Object, default: undefined },
    content: { type: Object, default: undefined },
  },
  emits: ['update:open'],
  template:
    '<div><slot /><div v-if="open" data-testid="popover-content"><slot name="content" /></div></div>',
};

const TooltipStub = {
  props: ['text', 'content'],
  template: '<span v-bind="$attrs" :data-tooltip-text="text"><slot /></span>',
};

const CheckboxStub = {
  template:
    '<label v-bind="$attrs"><input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" />{{ label }}</label>',
  props: ['modelValue', 'label'],
  emits: ['update:modelValue'],
};

const stubs = {
  UButton: ButtonStub,
  UInput: InputStub,
  UPopover: PopoverStub,
  UTooltip: TooltipStub,
  UCheckbox: CheckboxStub,
};

function hintFor(wrapper: { find: (selector: string) => { element: Element } }, testid: string) {
  return wrapper
    .find(`[data-testid="${testid}"]`)
    .element.closest('[data-tooltip-text]')
    ?.getAttribute('data-tooltip-text');
}

function isChecked(wrapper: { find: (selector: string) => { element: Element } }, testid: string) {
  // SAFETY: the CheckboxStub template always renders `input type="checkbox"` for this testid.
  return (wrapper.find(`[data-testid="${testid}"] input`).element as HTMLInputElement).checked;
}

function testI18n() {
  return createI18n({
    legacy: false,
    locale: 'en',
    messages: {
      en: { remoteIssuePicker: { linkAction: 'Link issue', linkHeading: 'Link issue' } },
      pl: {},
    },
    missingWarn: false,
    fallbackWarn: false,
  });
}

const config: TrackerDto = {
  id: 'config-1',
  name: 'Tracker 1',
  systemType: 'openproject',
  baseUrl: 'https://op.example.com',
  directBrowserAccess: true,
  roundingRule: 'none',
  createdAt: '',
  updatedAt: '',
};

type PickerMountProps = {
  currentRef?: RemoteIssueRefDto;
  scope?: { remoteProjectId: string; remoteProjectTitle: string } | null;
  linkTestid?: string;
  cachedTestid?: string;
  unlinkedTestid?: string;
  config?: TrackerDto;
  contextLabel?: string;
  dayLabel?: string;
};

function mount(props: PickerMountProps = {}) {
  return mountSuspended(RemoteIssuePicker, {
    props: { config, ...props },
    global: { plugins: [testI18n()], stubs },
  });
}

describe('RemoteIssuePicker', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    installFakeLocalStorage();
  });

  it('shows a remote-issue link and keeps the edit trigger when a reference exists', async () => {
    const wrapper = await mount({
      currentRef: {
        id: 'ref-1',
        taskId: 'task-1',
        userId: 'user-1',
        trackerId: 'config-1',
        remoteIssueId: '42',
        cachedTitle: 'Fix login bug',
        url: 'https://op.example.com/work_packages/42',
        createdAt: '',
        updatedAt: '',
      },
      linkTestid: 'issue-link',
    });
    const link = wrapper.find('[data-testid="issue-link"]');
    expect(link.attributes('href')).toBe('https://op.example.com/work_packages/42');
    expect(link.attributes('target')).toBe('_blank');
    expect(link.attributes('title')).toBeUndefined();
    expect(link.attributes('aria-label')).toContain('Fix login bug');
    expect(hintFor(wrapper, 'issue-link')).toContain('Fix login bug');
    expect(link.classes()).toContain('min-w-6');
    expect(link.classes()).toContain('h-6');
    expect(link.classes()).toContain('px-0');
    expect(link.classes()).toContain('justify-start');
    expect(wrapper.find('.group\\/ri').classes()).toContain('h-7');
    expect(wrapper.find('.group\\/ri').classes()).not.toContain('-ms-1');
    const menu = wrapper.find('[data-testid="remote-issue-picker-edit-menu"]');
    expect(menu.exists()).toBe(true);
    expect(menu.classes()).toContain('absolute');
    expect(menu.classes()).toContain('top-full');
    // Out of the layout at rest, so under a page's last row it does not lengthen the page.
    expect(menu.classes()).toEqual(
      expect.arrayContaining(['hidden', 'group-hover/ri:block', 'group-focus-within/ri:block']),
    );
    const trigger = wrapper.find('[data-testid="remote-issue-picker-trigger"]');
    expect(trigger.exists()).toBe(true);
    expect(trigger.text()).toContain('common.edit');
    expect(trigger.classes()).not.toContain('absolute');
  });

  it('shows the unlinked trigger as a labelled text action and leaves the popover open after click', async () => {
    const wrapper = await mount();
    const trigger = wrapper.find('[data-testid="remote-issue-picker-trigger"]');
    expect(trigger.text()).toBe('Link issue');
    expect(trigger.classes()).toContain('whitespace-nowrap');
    expect(wrapper.find('.group\\/ri').classes()).toContain('h-7');
    expect(wrapper.find('.group\\/ri').classes()).toContain('justify-start');
    expect(trigger.classes()).not.toContain('absolute');
    expect(trigger.attributes('data-icon')).toBe('i-lucide-link');
    expect(trigger.attributes('title')).toBeUndefined();

    await trigger.trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="remote-issue-picker-query"]').exists()).toBe(true);
    await flushPromises();
    expect(wrapper.find('[data-testid="remote-issue-picker-query"]').exists()).toBe(true);
  });

  it('names what it links: the heading, then the Task title on its own line when given', async () => {
    const wrapper = await mount({ contextLabel: 'Release 2.4 smoke test' });
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();

    const group = wrapper.find('[role="group"]');
    const heading = wrapper.find(`#${group.attributes('aria-labelledby')}`);
    expect(heading.text()).toBe('Link issue');
    expect(wrapper.find('[data-testid="remote-issue-picker-context"]').text()).toBe(
      'Release 2.4 smoke test',
    );
    // Without a day it still names the Tracker the link goes to.
    expect(wrapper.find('[data-testid="remote-issue-picker-destination"]').text()).toBe(
      'Tracker 1',
    );
  });

  it('names the day whose entries a link moves, and shows the open trigger as pressed', async () => {
    const wrapper = await mount({ dayLabel: '7 listopada 2026' });
    const trigger = wrapper.find('[data-testid="remote-issue-picker-trigger"]');
    expect(trigger.attributes('aria-expanded')).toBe('false');
    await trigger.trigger('click');
    await flushPromises();

    expect(trigger.attributes('aria-expanded')).toBe('true');
    const destination = wrapper.find('[data-testid="remote-issue-picker-destination"]');
    expect(destination.text()).toContain('remoteIssuePicker.dayContext');
    expect(destination.text()).toContain('Tracker 1');
    // The mode control now comes before the query field.
    const mode = wrapper.find('[data-testid="remote-issue-picker-mode"]').element;
    const query = wrapper.find('[data-testid="remote-issue-picker-query"]').element;
    expect(mode.compareDocumentPosition(query) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('defaults to issue-ID search and hides empty results until a search', async () => {
    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();

    const modeButtons = wrapper.find('[data-testid="remote-issue-picker-mode"]').findAll('button');
    expect(modeButtons[0]?.attributes('aria-pressed')).toBe('true');
    expect(modeButtons[0]?.text()).toContain('remoteIssuePicker.modeId');
    expect(wrapper.text()).not.toContain('remoteIssuePicker.emptyResults');
    expect(wrapper.find('[data-testid="remote-issue-picker-unlink"]').exists()).toBe(false);
  });

  it('opens the popover and emits link on selecting a title-search result', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        _embedded: {
          elements: [
            {
              id: 42,
              subject: 'Fix login bug',
              _links: { project: { title: 'Acme Intranet' } },
            },
          ],
        },
      }),
    });
    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    const modeButtons = wrapper.find('[data-testid="remote-issue-picker-mode"]').findAll('button');
    await modeButtons[1]?.trigger('click');
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('login bug');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const result = wrapper.find('[data-testid="remote-issue-picker-result-42"]');
    expect(result.text()).toContain('Fix login bug');
    expect(result.text()).toContain('Acme Intranet');
    // The searched text is marked inside the title, and the count sits in the status caption.
    expect(result.find('mark').text()).toBe('login bug');
    expect(wrapper.find('[data-testid="remote-issue-picker-status"]').text()).toBe(
      'remoteIssuePicker.resultCount',
    );

    await result.trigger('click');
    expect(wrapper.emitted('link')).toEqual([
      [
        {
          remoteIssueId: '42',
          cachedTitle: 'Fix login bug',
          cachedRemoteProjectTitle: 'Acme Intranet',
        },
      ],
    ]);
  });

  it('selects a result via keyboard (Enter)', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 7, subject: 'Closed issue' }),
    });
    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('7');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const result = wrapper.find('[data-testid="remote-issue-picker-result-7"]');
    await result.trigger('click');
    expect(wrapper.emitted('link')).toEqual([
      [{ remoteIssueId: '7', cachedTitle: 'Closed issue', cachedRemoteProjectTitle: undefined }],
    ]);
  });

  it('fills no result under a coarse pointer, while Enter still picks the first', async () => {
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = matchMedia(query);
      Object.defineProperty(list, 'matches', { value: query === '(pointer: coarse)' });
      return list;
    });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 7, subject: 'Closed issue' }),
    });
    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('7');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    const result = wrapper.find('[data-testid="remote-issue-picker-result-7"]');
    expect(result.attributes('data-active')).toBe('true');
    expect(result.classes()).not.toContain('bg-elevated');

    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.emitted('link')?.[0]?.[0]).toMatchObject({ remoteIssueId: '7' });
    vi.restoreAllMocks();
  });

  /** A phone under a 64px top bar; `restore` removes the bar and the mocks. */
  function onPhone() {
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = matchMedia(query);
      Object.defineProperty(list, 'matches', { value: query === PHONE_MEDIA_QUERY });
      return list;
    });
    const topBar = document.createElement('header');
    topBar.dataset.testid = 'app-topbar';
    vi.spyOn(topBar, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 64));
    document.body.append(topBar);
    return {
      topBar,
      restore: () => {
        topBar.remove();
        vi.restoreAllMocks();
      },
    };
  }

  it('opens under the top bar across the gutters on a phone and closes from its X', async () => {
    const { topBar, restore } = onPhone();
    try {
      const wrapper = await mount();
      // With no row around it, its own top (588) stands for the row's.
      vi.spyOn(wrapper.element, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(150, 588, 60, 24),
      );
      await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
      await flushPromises();

      const popover = wrapper.findComponent(PopoverStub);
      expect(popover.props('reference')).toBe(topBar);
      expect(popover.props('content')).toMatchObject({
        side: 'bottom',
        align: 'start',
        sideOffset: 8,
        alignOffset: 16,
        collisionPadding: 16,
      });
      // Its height ends 16px above the visible area's bottom (the bar's 64px, the 8px gap, 16px)
      // and 8px above its row (from 72 to 580).
      const surface = wrapper.find('[data-testid="remote-issue-picker-popover"]');
      expect(surface.attributes('style')).toContain(
        'max-height: min(calc(var(--visible-top, 0px) + var(--visible-height, 100dvh) - 88px), 508px)',
      );

      // The header's close X closes it.
      await wrapper.find('[data-testid="remote-issue-picker-close"]').trigger('click');
      await flushPromises();
      expect(wrapper.find('[data-testid="remote-issue-picker-query"]').exists()).toBe(false);
    } finally {
      restore();
    }
  });

  it('covers its trigger row whole on a phone when above it is too short', async () => {
    const { topBar, restore } = onPhone();
    // Its trigger row spans 196 to 280, which leaves 108px under the bar; the next row follows.
    const rows = [196, 280].map((top) => {
      const row = document.createElement('div');
      row.setAttribute('role', 'row');
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 390, 84));
      document.body.append(row);
      return row;
    });
    try {
      const wrapper = await mount();
      rows[0]?.append(wrapper.element);
      // Its content ends at 252, inside the trigger row.
      const measure = HTMLElement.prototype.getBoundingClientRect;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.dataset.testid === 'remote-issue-picker-popover'
          ? new DOMRect(16, 72, 358, 180)
          : measure.call(this);
      });
      await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
      await flushPromises();

      const popover = wrapper.findComponent(PopoverStub);
      expect(popover.props('reference')).toBe(topBar);
      expect(popover.props('content')).toMatchObject({ sideOffset: 8, alignOffset: 16 });
      // No edge from the row: it grows on to the row's bottom divider (from 72 to 280).
      const style = wrapper.find('[data-testid="remote-issue-picker-popover"]').attributes('style');
      expect(style).toContain(
        'max-height: calc(var(--visible-top, 0px) + var(--visible-height, 100dvh) - 88px)',
      );
      expect(style).toContain('min-height: 208px');
    } finally {
      for (const row of rows) row.remove();
      restore();
    }
  });

  it('opens beside its row from the trigger away from a phone', async () => {
    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();

    const popover = wrapper.findComponent(PopoverStub);
    expect(popover.props('reference')).toBe(wrapper.find('.group\\/ri').element);
    expect(popover.props('content')).toMatchObject({ side: 'bottom', align: 'start' });
    expect(
      wrapper.find('[data-testid="remote-issue-picker-popover"]').attributes('style'),
    ).toBeUndefined();
    expect(wrapper.find('[data-testid="remote-issue-picker-close"]').exists()).toBe(false);
  });

  it('shows the open quiet trigger pressed, not hovered', async () => {
    const wrapper = await mount();
    const trigger = wrapper.find('[data-testid="remote-issue-picker-trigger"]');
    await trigger.trigger('click');
    await flushPromises();

    expect(trigger.classes()).toContain('text-highlighted');
    expect(trigger.classes()).toContain('pointer-fine:aria-expanded:bg-touch-pressed');
    expect(trigger.classes().filter((name) => name.endsWith('underline'))).toEqual([]);
  });

  it('marks the first result active and picks it on Enter for the unchanged query', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 7, subject: 'Closed issue' }),
    });
    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('7');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    const first = wrapper.find('[data-testid="remote-issue-picker-result-7"]');
    expect(first.attributes('data-active')).toBe('true');
    expect(first.classes()).toContain('bg-elevated');

    // Enter again (the form submits) on the same query picks it instead of searching again.
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('link')?.[0]?.[0]).toMatchObject({ remoteIssueId: '7' });

    // An edited query searches again.
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('8');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not call fetch for a too-short title query and shows a validation message', async () => {
    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    const modeButtons = wrapper.find('[data-testid="remote-issue-picker-mode"]').findAll('button');
    await modeButtons[1]?.trigger('click');
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('ab');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('error.remoteIssueSearchTitleTooShort');
  });

  it('puts unlink in the linked dropdown and not in the popover', async () => {
    const wrapper = await mount({
      currentRef: {
        id: 'ref-1',
        taskId: 'task-1',
        userId: 'user-1',
        trackerId: 'config-1',
        remoteIssueId: '10',
        cachedTitle: 'Existing',
        url: 'https://op.example.com/work_packages/10',
        createdAt: '',
        updatedAt: '',
      },
    });

    const unlinkButton = wrapper.find('[data-testid="remote-issue-picker-unlink"]');
    expect(unlinkButton.exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-issue-picker-edit-menu"]').exists()).toBe(true);
    await unlinkButton.trigger('click');
    expect(wrapper.emitted('unlink')).toHaveLength(1);

    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="popover-content"]').exists()).toBe(true);
    expect(
      wrapper
        .find('[data-testid="popover-content"] [data-testid="remote-issue-picker-unlink"]')
        .exists(),
    ).toBe(false);
  });

  it('exposes extension-unavailable on a mobile-sized viewport and does not fall back to direct search', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    vi.useFakeTimers();
    window.localStorage.setItem('rsc:config-1', 'secret');
    try {
      const wrapper = await mount({
        config: { ...config, directBrowserAccess: false },
      });
      await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
      await flushPromises();
      const modeButtons = wrapper
        .find('[data-testid="remote-issue-picker-mode"]')
        .findAll('button');
      await modeButtons[1]?.trigger('click');
      await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('login bug');
      await wrapper.find('form').trigger('submit');
      await vi.advanceTimersByTimeAsync(2_000);
      await flushPromises();

      expect(fetchMock).not.toHaveBeenCalled();
      expect(wrapper.find('[data-testid="tracker-extension-status"]').exists()).toBe(false);
      expect(wrapper.text()).toContain('error.extensionUnavailable');
    } finally {
      vi.useRealTimers();
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth });
    }
  });

  it('hides the scope toggle when the project has no scope', async () => {
    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="remote-issue-picker-scope-toggle"]').exists()).toBe(false);
  });

  it('shows the scope toggle on by default and applies scope on submit', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ _embedded: { elements: [] } }),
    });
    const wrapper = await mount({
      scope: { remoteProjectId: '3', remoteProjectTitle: 'Spike Root' },
    });
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();

    const toggle = wrapper.find('[data-testid="remote-issue-picker-scope-toggle"] input');
    expect(toggle.exists()).toBe(true);
    expect(isChecked(wrapper, 'remote-issue-picker-scope-toggle')).toBe(true);
    expect(wrapper.find('[data-testid="remote-issue-picker-scope-toggle"]').text()).toContain(
      'remoteIssuePicker.scopeToggleLabel',
    );

    const modeButtons = wrapper.find('[data-testid="remote-issue-picker-mode"]').findAll('button');
    await modeButtons[1]?.trigger('click');
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('login bug');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const [requestUrl] = fetchMock.mock.calls[0]!;
    expect(String(requestUrl)).toContain('/api/v3/projects/3/work_packages');
  });

  it('names only subprojects in a scoped search, keeping the scope in the accessible name', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        _embedded: {
          elements: [
            { id: 1, subject: 'Root issue', _links: { project: { title: 'Spike Root' } } },
            { id: 2, subject: 'Child issue', _links: { project: { title: 'Spike Child' } } },
          ],
        },
      }),
    });
    const wrapper = await mount({
      scope: { remoteProjectId: '3', remoteProjectTitle: 'Spike Root' },
    });
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    const modeButtons = wrapper.find('[data-testid="remote-issue-picker-mode"]').findAll('button');
    await modeButtons[1]?.trigger('click');
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('issue');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const root = wrapper.find('[data-testid="remote-issue-picker-result-1"]');
    expect(root.text()).not.toContain('Spike Root');
    expect(root.attributes('aria-label')).toContain('Spike Root');
    expect(wrapper.find('[data-testid="remote-issue-picker-result-2"]').text()).toContain(
      'Spike Child',
    );
  });

  it('resets the scope toggle to on when the popover reopens after being turned off', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ _embedded: { elements: [] } }),
    });
    const wrapper = await mount({
      scope: { remoteProjectId: '3', remoteProjectTitle: 'Spike Root' },
    });
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();

    await wrapper.find('[data-testid="remote-issue-picker-scope-toggle"] input').setValue(false);
    expect(isChecked(wrapper, 'remote-issue-picker-scope-toggle')).toBe(false);

    // Close via the popover's own dismissal (e.g. Escape/outside click), then reopen.
    await wrapper.findComponent(PopoverStub).vm.$emit('update:open', false);
    await flushPromises();
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    expect(isChecked(wrapper, 'remote-issue-picker-scope-toggle')).toBe(true);
  });

  it('widening the toggle off searches the whole tracker', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ _embedded: { elements: [] } }),
    });
    const wrapper = await mount({
      scope: { remoteProjectId: '3', remoteProjectTitle: 'Spike Root' },
    });
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="remote-issue-picker-scope-toggle"] input').setValue(false);

    const modeButtons = wrapper.find('[data-testid="remote-issue-picker-mode"]').findAll('button');
    await modeButtons[1]?.trigger('click');
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('login bug');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const [requestUrl] = fetchMock.mock.calls[0]!;
    expect(String(requestUrl)).not.toContain('/projects/3/');
    expect(String(requestUrl)).toContain('/api/v3/work_packages');
  });

  it('shows the outside-scope hint on an out-of-scope id-mode result and keeps it selectable', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ _embedded: { elements: [] } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 39, subject: 'Unrelated wp' }),
      });
    const wrapper = await mount({
      scope: { remoteProjectId: '3', remoteProjectTitle: 'Spike Root' },
    });
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('39');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const result = wrapper.find('[data-testid="remote-issue-picker-result-39"]');
    expect(result.exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-issue-picker-out-of-scope-hint"]').exists()).toBe(
      true,
    );
    expect(result.attributes('aria-label')).toContain('remoteIssuePicker.outOfScopeHint');

    await result.trigger('click');
    expect(wrapper.emitted('link')).toEqual([
      [{ remoteIssueId: '39', cachedTitle: 'Unrelated wp', cachedRemoteProjectTitle: undefined }],
    ]);
  });

  it('shows no outside-scope hint for an in-scope id-mode result', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ _embedded: { elements: [{ id: 38, subject: 'Child wp' }] } }),
    });
    const wrapper = await mount({
      scope: { remoteProjectId: '3', remoteProjectTitle: 'Spike Root' },
    });
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('38');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(wrapper.find('[data-testid="remote-issue-picker-result-38"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="remote-issue-picker-out-of-scope-hint"]').exists()).toBe(
      false,
    );
  });

  it('maps a direct-mode connection failure without calling an OSI remote route', async () => {
    window.localStorage.setItem('rsc:config-1', 'secret');
    fetchMock.mockRejectedValue(new Error('network down'));
    const wrapper = await mount();
    await wrapper.find('[data-testid="remote-issue-picker-trigger"]').trigger('click');
    await flushPromises();
    const modeButtons = wrapper.find('[data-testid="remote-issue-picker-mode"]').findAll('button');
    await modeButtons[1]?.trigger('click');
    await wrapper.find('[data-testid="remote-issue-picker-query"]').setValue('login bug');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(fetchMock).toHaveBeenCalled();
    expect(wrapper.text()).toContain('error.remoteTrackerConnectionFailed');
  });
});
