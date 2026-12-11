import { defineComponent, h, ref } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime';
import { usePageTitle } from '../../app/composables/use-page-title';

const { useHeadMock } = vi.hoisted(() => ({
  useHeadMock: vi.fn<(payload: { title?: { value: string } }) => void>(),
}));

mockNuxtImport('useHead', () => useHeadMock);

function titleFromHead(): string {
  return useHeadMock.mock.calls.at(-1)?.[0]?.title?.value ?? '';
}

describe('document title page segment', () => {
  beforeEach(() => {
    useHeadMock.mockClear();
  });

  it('sets the page segment from the getter and follows its changes', async () => {
    const title = ref('Timer');
    const Page = defineComponent({
      setup() {
        usePageTitle(() => title.value);
        return () => h('div');
      },
    });
    await mountSuspended(Page);
    expect(titleFromHead()).toBe('Timer');

    title.value = 'Stoper';
    expect(titleFromHead()).toBe('Stoper');
  });
});
