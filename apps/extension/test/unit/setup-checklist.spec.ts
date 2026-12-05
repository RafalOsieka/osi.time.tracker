import { describe, expect, it, vi } from 'vite-plus/test';
import SetupChecklist from '../../src/ui/SetupChecklist.vue';
import { useExtensionI18n } from '../../src/composables/use-extension-i18n.js';
import { renderWithUi } from './render-with-ui.js';

vi.hoisted(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
  });
});

function stepState(html: string, step: string): string | undefined {
  return new RegExp(`data-testid="checklist-${step}" data-state="(\\w+)"`).exec(html)?.[1];
}

describe('setup checklist', () => {
  it('starts at the website step on a fresh install, with the action for that step', async () => {
    useExtensionI18n().setLocale('en');
    const html = await renderWithUi(SetupChecklist, {
      websiteDone: false,
      trackerDone: false,
      mode: 'popup',
    });
    expect(stepState(html, 'website')).toBe('current');
    expect(stepState(html, 'tracker')).toBe('todo');
    expect(stepState(html, 'direct')).toBe('info');
    // The popup names the step by its subject and keeps the verb for the button.
    expect(html).toMatch(
      /Current step:<\/span>[\s\S]*?Time tracker app[\s\S]*?Approve time tracker app/,
    );
    expect(html).toContain('data-testid="checklist-action-website"');
    expect(html).not.toContain('data-testid="checklist-action-tracker"');
    expect(html).toContain('connects OSI to your trackers through this browser');
    // While the tracker step waits, its OSI note says what to do, not when.
    expect(html.replaceAll('\u00a0', ' ')).toMatch(
      /data-testid="checklist-direct"[^>]*>\s*<span>In OSI: clear /,
    );
  });

  it('moves to the tracker step once a website is approved', async () => {
    useExtensionI18n().setLocale('pl');
    const html = await renderWithUi(SetupChecklist, {
      websiteDone: true,
      trackerDone: false,
      mode: 'setup',
    });
    expect(stepState(html, 'website')).toBe('done');
    expect(stepState(html, 'tracker')).toBe('current');
    expect(html).toMatch(/data-testid="checklist-tracker"[^>]*aria-current="step"/);
    expect(html).toMatch(/data-testid="checklist-action-tracker"[\s\S]*?Tracker/);
    // What to do in OSI is the tracker step's second line, not a note of its own.
    expect(html).toMatch(/data-testid="checklist-tracker"[\s\S]*?data-testid="checklist-direct"/);
    // The current step says what to have ready before its note says what follows.
    expect(html.replaceAll('\u00a0', ' ')).toMatch(
      /Przygotuj URL trackera\.[\s\S]*?Potem w OSI odznacz/,
    );
    // The current step's note follows its action, so it says when.
    expect(html.replaceAll('\u00a0', ' ')).toContain('<span>Potem w OSI odznacz </span>');
    // The current step's note sets its quoted label apart.
    expect(html.replaceAll('\u00a0', ' ')).toContain(
      '<span class="text-highlighted">„Bezpośrednie połączenie z przeglądarki”</span>',
    );
    // The approved list sits right under the checklist, so the done step names no address.
    expect(html).not.toContain('data-testid="checklist-website-link"');
  });

  it('makes the popup offer for the open tab the website step itself', async () => {
    useExtensionI18n().setLocale('en');
    const html = await renderWithUi(SetupChecklist, {
      websiteDone: false,
      trackerDone: false,
      mode: 'popup',
      offer: 'https://time.example.com',
    });
    expect(html).not.toContain('data-testid="checklist-action-website"');
    // The open tab's address titles the step, above a short "Approve time tracker app" button.
    expect(html).toMatch(/data-testid="current-website-host"[^>]*>\s*time\.example\.com/);
    expect(html).toMatch(/aria-label="Approve time tracker app time\.example\.com"/);
  });

  it('names the approved website in the done step', async () => {
    useExtensionI18n().setLocale('en');
    const html = await renderWithUi(SetupChecklist, {
      websiteDone: true,
      trackerDone: false,
      mode: 'popup',
      website: 'https://time.example.com',
    });
    expect(html).toContain('Time tracker app approved');
    expect(html).toMatch(/data-testid="checklist-website-link"[\s\S]*?time\.example\.com/);
  });

  it('quotes the OSI setting exactly as the web app labels it', async () => {
    useExtensionI18n().setLocale('pl');
    const html = await renderWithUi(SetupChecklist, {
      websiteDone: false,
      trackerDone: false,
      mode: 'setup',
    });
    const text = html.replaceAll('\u00a0', ' ');
    expect(text).toContain('„Bezpośrednie połączenie z przeglądarki”');
    // While the tracker step waits, the label is as muted as the rest of the note.
    expect(text).not.toContain('class="text-highlighted">„Bezpośrednie');
  });
});
