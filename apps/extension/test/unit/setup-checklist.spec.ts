// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vite-plus/test';
import webEn from '../../../web/i18n/locales/en.json';
import webPl from '../../../web/i18n/locales/pl.json';
import SetupChecklist from '../../src/ui/SetupChecklist.vue';
import { useExtensionI18n } from '../../src/composables/use-extension-i18n.js';
import { byTestId, renderElementWithUi, textOf } from './render-with-ui.js';

vi.hoisted(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
  });
});

/** The web app's tracker settings, whose direct access label the checklist quotes. */
const webAppCatalogs = { en: webEn, pl: webPl };

describe('setup checklist', () => {
  it('starts at the website step on a fresh install, with the action for that step', async () => {
    useExtensionI18n().setLocale('en');
    const root = await renderElementWithUi(SetupChecklist, {
      websiteDone: false,
      trackerDone: false,
      mode: 'popup',
    });
    expect(byTestId(root, 'checklist-website')?.dataset.state).toBe('current');
    expect(byTestId(root, 'checklist-tracker')?.dataset.state).toBe('todo');
    expect(byTestId(root, 'checklist-direct')?.dataset.state).toBe('info');
    // The popup names the step by its subject and keeps the verb for the button.
    expect(textOf(byTestId(root, 'checklist-website'))).toMatch(/Current step: ?Time tracker app/);
    expect(textOf(byTestId(root, 'checklist-action-website'))).toBe('Approve time tracker app');
    expect(byTestId(root, 'checklist-action-tracker')).toBeNull();
    expect(textOf(root)).toContain('connects OSI to your trackers through this browser');
    // While the tracker step waits, its OSI note says what to do, not when.
    expect(textOf(byTestId(root, 'checklist-direct'))).toMatch(/^In OSI: clear /);
  });

  it('moves to the tracker step once a website is approved', async () => {
    useExtensionI18n().setLocale('pl');
    const root = await renderElementWithUi(SetupChecklist, {
      websiteDone: true,
      trackerDone: false,
      mode: 'setup',
    });
    const tracker = byTestId(root, 'checklist-tracker');
    expect(byTestId(root, 'checklist-website')?.dataset.state).toBe('done');
    expect(tracker?.dataset.state).toBe('current');
    expect(tracker?.getAttribute('aria-current')).toBe('step');
    expect(textOf(byTestId(root, 'checklist-action-tracker'))).toContain('Tracker');
    // What to do in OSI is the tracker step's second line, not a note of its own.
    const direct = tracker && byTestId(tracker, 'checklist-direct');
    expect(direct).not.toBeNull();
    // The current step says what to have ready before its note says, with "then", what follows.
    expect(textOf(tracker)).toMatch(/Przygotuj URL trackera\..*Potem w OSI odznacz/);
    expect(textOf(direct)).toContain(
      'Potem w OSI odznacz „Bezpośrednie połączenie z przeglądarki”',
    );
    // The approved list sits right under the checklist, so the done step names no address.
    expect(byTestId(root, 'checklist-website-link')).toBeNull();
  });

  it('makes the popup offer for the open tab the website step itself', async () => {
    useExtensionI18n().setLocale('en');
    const root = await renderElementWithUi(SetupChecklist, {
      websiteDone: false,
      trackerDone: false,
      mode: 'popup',
      offer: 'https://time.example.com',
    });
    expect(byTestId(root, 'checklist-action-website')).toBeNull();
    // The open tab's address titles the step, above a short "Approve time tracker app" button.
    expect(textOf(byTestId(root, 'current-website-host'))).toBe('time.example.com');
    expect(byTestId(root, 'current-website-offer')?.getAttribute('aria-label')).toBe(
      'Approve time tracker app time.example.com',
    );
  });

  it('names the approved website in the done step', async () => {
    useExtensionI18n().setLocale('en');
    const root = await renderElementWithUi(SetupChecklist, {
      websiteDone: true,
      trackerDone: false,
      mode: 'popup',
      website: 'https://time.example.com',
    });
    expect(textOf(byTestId(root, 'checklist-website'))).toContain('Time tracker app approved');
    expect(textOf(byTestId(root, 'checklist-website-link'))).toBe('time.example.com');
  });

  it.each(['en', 'pl'] as const)(
    'quotes the OSI setting exactly as the web app labels it (%s)',
    async (locale) => {
      useExtensionI18n().setLocale(locale);
      const root = await renderElementWithUi(SetupChecklist, {
        websiteDone: false,
        trackerDone: false,
        mode: 'setup',
      });
      const label = webAppCatalogs[locale].trackers.directBrowserAccessLabel;
      expect(textOf(byTestId(root, 'checklist-direct'))).toContain(label.replaceAll('\u00a0', ' '));
    },
  );
});
