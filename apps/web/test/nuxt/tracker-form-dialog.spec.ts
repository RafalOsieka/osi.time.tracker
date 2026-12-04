import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime';
import TrackerFormDialog from '../../app/components/TrackerFormDialog.vue';
import { TOUCH_PHONE_MEDIA_QUERY } from '../../app/composables/use-media-query';
import type { TrackerDto } from '../../shared/types/tracker';

const csrfFetchMock = vi.hoisted(() => vi.fn());
const toastSuccessMock = vi.hoisted(() => vi.fn());
const toastErrorMock = vi.hoisted(() => vi.fn());
const getSecretMock = vi.hoisted(() => vi.fn(() => ''));
const setSecretMock = vi.hoisted(() => vi.fn());
const putTrackerMock = vi.hoisted(() => vi.fn());

// oxlint-disable-next-line anti-slop/no-module-mocking -- `$csrfFetch` wraps the Nuxt `$fetch` global without a project DI port
vi.mock('ofetch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ofetch')>();
  return {
    ...actual,
    $fetch: Object.assign(csrfFetchMock, {
      create: () => csrfFetchMock,
      raw: csrfFetchMock,
      native: csrfFetchMock,
    }),
  };
});

mockNuxtImport('useAppToast', () => () => ({
  success: toastSuccessMock,
  error: toastErrorMock,
}));
mockNuxtImport('useTrackerSecret', () => () => ({
  get: getSecretMock,
  set: setSecretMock,
  clear: vi.fn(),
}));
mockNuxtImport('useActiveTrackers', () => () => ({ putTracker: putTrackerMock }));

// oxlint-disable-next-line anti-slop/no-module-mocking -- Nuxt i18n is not injectable in this nuxt test
vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>();
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }),
  };
});

const SelectStub = {
  props: ['modelValue', 'items'],
  emits: ['update:modelValue'],
  template: `
    <select
      v-bind="$attrs"
      :value="modelValue"
      @change="$emit('update:modelValue', $event.target.value)"
    >
      <option v-for="item in items" :key="item.value" :value="item.value">{{ item.label }}</option>
    </select>
  `,
};

const stubs = {
  UModal: {
    props: {
      open: { type: Boolean, default: true },
      title: { type: String, default: '' },
      content: { type: Object, default: undefined },
    },
    template: '<div v-if="open !== false" data-testid="tracker-dialog"><slot name="body" /></div>',
  },
  // inheritAttrs off: the parent's @submit listener would otherwise also fire on the native event.
  UForm: {
    inheritAttrs: false,
    template: '<form @submit.prevent="$emit(\'submit\')"><slot /></form>',
  },
  // Renders the help line, so a test can find a field's visible help next to its control.
  UFormField: {
    props: ['help'],
    template:
      '<div><slot /><p v-if="help" data-testid="field-help">{{ help }}</p><slot name="error" /></div>',
  },
  USelect: SelectStub,
  UCheckbox: {
    props: ['modelValue', 'label'],
    emits: ['update:modelValue'],
    template: `
      <label>
        <input
          type="checkbox"
          v-bind="$attrs"
          :checked="modelValue"
          @change="$emit('update:modelValue', $event.target.checked)"
        />
        {{ label }}
      </label>
    `,
  },
  UTooltip: {
    props: ['text'],
    template: '<span :data-tooltip-text="text"><slot /></span>',
  },
  UButton: {
    template: '<button type="button" v-bind="$attrs"><slot /></button>',
  },
  // Renders the trailing slot too, where the API key keeps its show/hide toggle.
  UInput: {
    inheritAttrs: false,
    props: ['modelValue', 'type'],
    emits: ['update:modelValue'],
    template:
      '<span><input v-bind="$attrs" :type="type" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /><slot name="trailing" /></span>',
  },
  FormDialogFooter: {
    template: '<button type="submit" data-testid="save-button">Save</button>',
  },
};

const existingTracker: TrackerDto = {
  id: 'tracker-1',
  name: 'Existing Tracker',
  systemType: 'redmine',
  baseUrl: 'https://rm.example.com',
  directBrowserAccess: false,
  roundingRule: 'up_15m',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

async function openDialog(tracker: TrackerDto | null) {
  const wrapper = await mountSuspended(TrackerFormDialog, {
    props: { open: false, tracker },
    global: { stubs },
  });
  await wrapper.setProps({ open: true, tracker });
  await flushPromises();
  return wrapper;
}

describe('TrackerFormDialog direct browser access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    try {
      Object.assign(useNuxtApp(), { $csrfFetch: csrfFetchMock });
    } catch {
      // ignore
    }
  });

  it('seeds create with the checkbox enabled and its help visible beside it', async () => {
    const wrapper = await openDialog(null);
    const checkbox = wrapper.find('[data-testid="tracker-direct-browser-access"] input');
    expect(checkbox.element).toBeInstanceOf(HTMLInputElement);
    if (!(checkbox.element instanceof HTMLInputElement)) throw new Error('checkbox');
    expect(checkbox.element.checked).toBe(true);
    // The explanation is a visible help line in the checkbox's own field, not a tooltip.
    const field = checkbox.element.closest('div');
    expect(field?.querySelector('[data-testid="field-help"]')?.textContent).toBe(
      'trackers.directBrowserAccessHelp',
    );
    expect(wrapper.find('[data-testid="tracker-extension-status"]').exists()).toBe(false);
  });

  it('shows the API key as text while its toggle is pressed', async () => {
    const wrapper = await openDialog(null);
    const secret = () => wrapper.get('[data-testid="tracker-secret-input"]');
    const toggle = wrapper.get('[data-testid="tracker-secret-visibility-toggle"]');

    expect(secret().attributes('type')).toBe('password');
    expect(toggle.attributes('aria-label')).toBe('trackers.showSecret');
    expect(toggle.attributes('aria-pressed')).toBe('false');

    await toggle.trigger('click');
    expect(secret().attributes('type')).toBe('text');
    expect(toggle.attributes('aria-pressed')).toBe('true');
  });

  it('seeds edit with persisted false and no extension readiness panel', async () => {
    getSecretMock.mockReturnValue('browser-secret');
    const wrapper = await openDialog(existingTracker);
    const checkbox = wrapper.find('[data-testid="tracker-direct-browser-access"] input');
    expect(checkbox.element).toBeInstanceOf(HTMLInputElement);
    if (!(checkbox.element instanceof HTMLInputElement)) throw new Error('checkbox');
    expect(checkbox.element.checked).toBe(false);
    expect(wrapper.find('[data-testid="tracker-extension-status"]').exists()).toBe(false);
  });

  it('lets the form stay savable when the extension is required and unavailable', async () => {
    const wrapper = await openDialog(null);
    await wrapper.find('[data-testid="tracker-direct-browser-access"] input').setValue(false);
    const checkbox = wrapper.find('[data-testid="tracker-direct-browser-access"] input');
    expect(checkbox.element).toBeInstanceOf(HTMLInputElement);
    if (!(checkbox.element instanceof HTMLInputElement)) throw new Error('checkbox');
    expect(checkbox.element.checked).toBe(false);
    expect(wrapper.find('[data-testid="tracker-extension-status"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="save-button"]').exists()).toBe(true);
  });
});

/** An ofetch-shaped failure carrying a server `messageKey`. */
function serverError(messageKey: string) {
  return Object.assign(new Error(messageKey), { data: { data: { messageKey } } });
}

async function fillAndSubmit(
  wrapper: Awaited<ReturnType<typeof openDialog>>,
  values: { name?: string; baseUrl?: string; secret?: string } = {},
) {
  if (values.name !== undefined) {
    await wrapper.get('[data-testid="tracker-name-input"]').setValue(values.name);
  }
  if (values.baseUrl !== undefined) {
    await wrapper.get('[data-testid="tracker-base-url-input"]').setValue(values.baseUrl);
  }
  if (values.secret !== undefined) {
    await wrapper.get('[data-testid="tracker-secret-input"]').setValue(values.secret);
  }
  await wrapper.get('form').trigger('submit');
  await flushPromises();
}

describe('TrackerFormDialog save', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSecretMock.mockReturnValue('');
  });

  it('creates a tracker, keeps the entered secret in the browser and closes', async () => {
    const created: TrackerDto = { ...existingTracker, id: 'tracker-new', name: 'New Tracker' };
    csrfFetchMock.mockResolvedValue(created);
    const wrapper = await openDialog(null);

    await fillAndSubmit(wrapper, {
      name: 'New Tracker',
      baseUrl: 'https://op.example.com',
      secret: 'api-key',
    });

    expect(csrfFetchMock).toHaveBeenCalledWith('/api/trackers', {
      method: 'POST',
      body: expect.objectContaining({
        name: 'New Tracker',
        baseUrl: 'https://op.example.com',
        directBrowserAccess: true,
      }),
    });
    const [, request] = csrfFetchMock.mock.calls[0] ?? [];
    expect(JSON.stringify(request)).not.toContain('api-key');
    expect(setSecretMock).toHaveBeenCalledWith('tracker-new', 'api-key');
    expect(putTrackerMock).toHaveBeenCalledWith(created);
    expect(toastSuccessMock).toHaveBeenCalled();
    expect(wrapper.emitted('saved')).toHaveLength(1);
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('does not store an empty secret', async () => {
    csrfFetchMock.mockResolvedValue({ ...existingTracker, id: 'tracker-new' });
    const wrapper = await openDialog(null);

    await fillAndSubmit(wrapper, { name: 'New Tracker', baseUrl: 'https://op.example.com' });

    expect(csrfFetchMock).toHaveBeenCalledTimes(1);
    expect(setSecretMock).not.toHaveBeenCalled();
  });

  it('updates an existing tracker by id', async () => {
    const updated: TrackerDto = { ...existingTracker, name: 'Renamed' };
    csrfFetchMock.mockResolvedValue(updated);
    const wrapper = await openDialog(existingTracker);

    await fillAndSubmit(wrapper, { name: 'Renamed' });

    expect(csrfFetchMock).toHaveBeenCalledWith(`/api/trackers/${existingTracker.id}`, {
      method: 'PATCH',
      body: expect.objectContaining({ name: 'Renamed', baseUrl: existingTracker.baseUrl }),
    });
    expect(putTrackerMock).toHaveBeenCalledWith(updated);
    expect(wrapper.emitted('saved')).toHaveLength(1);
  });

  it.each([
    ['error.trackerNameDuplicate', 'tracker-name-error'],
    ['error.trackerNameTooLong', 'tracker-name-error'],
    ['error.trackerBaseUrlInvalid', 'tracker-base-url-error'],
    ['error.trackerSystemTypeRequired', 'tracker-system-type-error'],
  ])('shows the server error %s under its field and stays open', async (key, testId) => {
    csrfFetchMock.mockRejectedValue(serverError(key));
    const wrapper = await openDialog(null);

    await fillAndSubmit(wrapper, { name: 'New Tracker', baseUrl: 'https://op.example.com' });

    expect(wrapper.get(`[data-testid="${testId}"]`).text()).toBe(key);
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(wrapper.emitted('saved')).toBeUndefined();
    expect(putTrackerMock).not.toHaveBeenCalled();
  });

  it('shows any other server error as a toast', async () => {
    csrfFetchMock.mockRejectedValue(serverError('error.unexpected'));
    const wrapper = await openDialog(null);

    await fillAndSubmit(wrapper, { name: 'New Tracker', baseUrl: 'https://op.example.com' });

    expect(toastErrorMock).toHaveBeenCalledWith('error.unexpected');
    expect(wrapper.find('[data-testid="tracker-name-error"]').exists()).toBe(false);
    expect(wrapper.emitted('saved')).toBeUndefined();
  });

  it('never calls the server when the re-parsed form is invalid', async () => {
    const wrapper = await openDialog(null);

    await fillAndSubmit(wrapper, { name: 'New Tracker', baseUrl: 'not a url' });

    expect(csrfFetchMock).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="tracker-base-url-error"]').exists()).toBe(true);
  });
});

describe('TrackerFormDialog first focus', () => {
  type AutoFocusContent = { onOpenAutoFocus: (event: Event) => void };

  /** Opens the dialog as the modal's focus scope does: the auto-focus event on the dialog. */
  async function openAndAutoFocus(tracker: TrackerDto | null, touchPhone: boolean) {
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = matchMedia(query);
      Object.defineProperty(list, 'matches', {
        value: touchPhone && query === TOUCH_PHONE_MEDIA_QUERY,
      });
      return list;
    });
    const dialog = document.createElement('div');
    dialog.tabIndex = -1;
    document.body.append(dialog);
    const wrapper = await mountSuspended(TrackerFormDialog, {
      props: { open: true, tracker },
      global: { stubs },
      attachTo: dialog,
    });
    await flushPromises();
    // SAFETY: the modal stub declares `content`, which the dialog passes as its UModal content props.
    const content = wrapper.findComponent(stubs.UModal).props('content') as AutoFocusContent;
    const event = new CustomEvent('focusScope.autoFocusOnMount', { cancelable: true });
    dialog.addEventListener('focusScope.autoFocusOnMount', content.onOpenAutoFocus);
    dialog.dispatchEvent(event);
    return { wrapper, dialog, event };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('opens Edit tracker on a touch phone with the focus on the dialog, no field focused', async () => {
    const { dialog, event } = await openAndAutoFocus(existingTracker, true);

    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(dialog);
  });

  it('opens New tracker on a touch phone on its name', async () => {
    await openAndAutoFocus(null, true);

    expect(document.activeElement?.id).toBe('tracker-name');
  });

  it('opens Edit tracker on its name away from a touch phone', async () => {
    await openAndAutoFocus(existingTracker, false);

    expect(document.activeElement?.id).toBe('tracker-name');
  });
});
