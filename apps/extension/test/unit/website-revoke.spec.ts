// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from 'vite-plus/test';
import { flushPromises, mount } from '@vue/test-utils';
import type { VueWrapper } from '@vue/test-utils';
import { h } from 'vue';
import ui from '@nuxt/ui/vue-plugin';
import ExtensionApp from '../../src/ui/ExtensionApp.vue';
import WebsiteApprovals from '../../src/ui/WebsiteApprovals.vue';
import { useExtensionI18n } from '../../src/composables/use-extension-i18n.js';
import type { DestinationApproval } from '../../src/approvals/approvals.js';

const website = 'https://time.example.com';
const tracker = (websiteOrigin: string, basePath: string): DestinationApproval => ({
  websiteOrigin,
  provider: 'redmine',
  origin: 'https://tracker.example.com',
  basePath,
});

let wrapper: VueWrapper | undefined;
let revoked: Array<string> = [];

function mountPanel(destinations: Array<DestinationApproval>) {
  wrapper = mount(
    () =>
      h(ExtensionApp, null, {
        default: () =>
          h(WebsiteApprovals, {
            websites: [{ origin: website }, { origin: 'https://other.example.com' }],
            destinations,
            origin: '',
            open: false,
            handedOff: false,
            disabled: false,
            errorKey: null,
            missingOrigins: [],
            rowRestore: false,
            onRevoke: (origin: string) => revoked.push(origin),
          }),
      }),
    { global: { plugins: [ui] }, attachTo: document.body },
  );
}

/** Nuxt UI teleports the modal to <body>, outside the wrapper's root. */
function byTestId(testId: string): HTMLElement | null {
  return document.body.querySelector(`[data-testid="${testId}"]`);
}

async function click(testId: string): Promise<void> {
  byTestId(testId)!.click();
  await flushPromises();
}

beforeEach(() => {
  useExtensionI18n().setLocale('en');
  revoked = [];
});

afterEach(() => {
  wrapper?.unmount();
  document.body.innerHTML = '';
});

it('asks before removing a website that still has trackers and names the trackers', async () => {
  mountPanel([
    tracker(website, '/a'),
    tracker(website, '/b'),
    tracker('https://other.example.com', ''),
  ]);
  await click(`revoke-website-${website}`);

  expect(revoked).toEqual([]);
  expect(document.body.textContent).toContain('Remove time tracker app?');
  // The address carries its own weight inside the description.
  expect(byTestId('revoke-website-description')?.querySelector('strong')?.textContent).toBe(
    'time.example.com',
  );
  expect(byTestId('revoke-website-description')?.textContent).toBe(
    'The extension will stop acting for time.example.com and remove the approval of its 2 trackers:',
  );
  expect(
    [...byTestId('revoke-website-trackers')!.querySelectorAll('li')].map((item) =>
      item.textContent?.replaceAll(/\s+/g, ''),
    ),
  ).toEqual(['RMtracker.example.com/a', 'RMtracker.example.com/b']);

  await click('revoke-website-confirm-action');
  expect(revoked).toEqual([website]);
  expect(byTestId('revoke-website-confirm')).toBeNull();
});

it('keeps everything when the confirmation is cancelled', async () => {
  mountPanel([tracker(website, '/a')]);
  await click(`revoke-website-${website}`);
  await click('revoke-website-cancel');

  expect(revoked).toEqual([]);
  expect(byTestId('revoke-website-confirm')).toBeNull();
});

it('removes a website without trackers directly', async () => {
  mountPanel([tracker('https://other.example.com', '')]);
  await click(`revoke-website-${website}`);

  expect(revoked).toEqual([website]);
  expect(byTestId('revoke-website-confirm')).toBeNull();
});
