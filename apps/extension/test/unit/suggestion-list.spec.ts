// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vite-plus/test';
import SuggestionList from '../../src/ui/SuggestionList.vue';
import { useExtensionI18n } from '../../src/composables/use-extension-i18n.js';
import { suggestionId } from '../../src/suggestions/suggestions.js';
import type { DestinationSuggestion } from '../../src/suggestions/suggestions.js';
import { currentWebsiteOffer, readSetupFocus } from '../../src/ui/open-setup.js';
import { byTestId, renderElementWithUi, renderWithUi, textOf } from './render-with-ui.js';

vi.hoisted(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
  });
});

const suggestion = (origin: string): DestinationSuggestion => ({
  websiteOrigin: 'https://time.example.com',
  provider: 'redmine',
  origin,
  basePath: '/team',
  suggestedAt: '2026-10-05T10:00:00.000Z',
});

describe('suggestion list', () => {
  it('lets the setup page approve in place and warns about plain HTTP trackers', async () => {
    useExtensionI18n().setLocale('en');
    const plain = suggestion('http://rm.internal');
    const secure = suggestion('https://rm.example.com');
    const root = await renderElementWithUi(SuggestionList, {
      suggestions: [plain, secure],
      disabled: false,
      mode: 'setup',
      highlightId: suggestionId(plain),
    });
    const plainRow = byTestId(root, `suggestion-${suggestionId(plain)}`);
    const secureRow = byTestId(root, `suggestion-${suggestionId(secure)}`);
    expect(textOf(byTestId(root, `approve-suggestion-${suggestionId(plain)}`))).toBe(
      'Approve despite HTTP',
    );
    // Both come from one website, so the section names it once instead of every row.
    expect(textOf(byTestId(root, 'suggestions-website'))).toMatch(
      /^time\.example\.com asks for access to these trackers/,
    );
    expect(root.querySelectorAll('[data-testid^="http-suggestion-"]')).toHaveLength(1);
    expect(textOf(byTestId(root, `http-suggestion-${suggestionId(plain)}`))).toContain(
      'API key travels unencrypted',
    );
    // A plain-HTTP suggestion keeps its scheme in sight; an HTTPS one shows the bare host.
    expect(textOf(plainRow)).toMatch(/http:\/\/rm\.internal\/team ?\(Redmine\)/);
    expect(textOf(secureRow)).toMatch(/rm\.example\.com\/team ?\(Redmine\)/);
    expect(textOf(secureRow)).not.toContain('https://');
    // The row the popup sent the user to review is marked, also for a screen reader.
    expect(plainRow?.dataset.highlighted).toBe('true');
    expect(secureRow?.dataset.highlighted).toBeUndefined();
    expect(plainRow && byTestId(plainRow, 'suggestion-reviewed')).not.toBeNull();
    expect(textOf(byTestId(root, 'suggestions-count'))).toBe('2');
  });

  it('leaves out the count while one tracker waits', async () => {
    useExtensionI18n().setLocale('en');
    const html = await renderWithUi(SuggestionList, {
      suggestions: [suggestion('https://rm.example.com')],
      disabled: false,
      mode: 'setup',
    });
    expect(html).not.toContain('data-testid="suggestions-count"');
  });

  it('names the HTTP approve action by its visible label', async () => {
    useExtensionI18n().setLocale('en');
    const plain = suggestion('http://rm.internal');
    const secure = suggestion('https://rm.example.com');
    const root = await renderElementWithUi(SuggestionList, {
      suggestions: [plain, secure],
      disabled: false,
      mode: 'setup',
    });
    const ariaLabelOf = (item: DestinationSuggestion) =>
      byTestId(root, `approve-suggestion-${suggestionId(item)}`)?.getAttribute('aria-label');
    expect(ariaLabelOf(plain)).toMatch(/^Approve despite HTTP .*rm\.internal/);
    expect(ariaLabelOf(secure)).toMatch(/^Approve .*rm\.example\.com/);
  });

  it('only dismisses or hands over to setup in the popup, flagging plain HTTP', async () => {
    useExtensionI18n().setLocale('pl');
    const item = suggestion('https://rm.example.com');
    const plain = suggestion('http://rm.internal');
    const html = await renderWithUi(SuggestionList, {
      suggestions: [item, plain],
      disabled: false,
      mode: 'popup',
    });
    expect(html).not.toContain('data-testid="approve-suggestion-');
    expect(html).toContain(`data-testid="review-suggestion-${suggestionId(item)}"`);
    expect(html).toContain('Przejrzyj');
    expect(html).toContain(`data-testid="http-suggestion-${suggestionId(plain)}"`);
    expect(html).not.toContain(`data-testid="http-suggestion-${suggestionId(item)}"`);
    expect(html).toContain('Nieszyfrowane');
  });

  it('renders nothing without suggestions', async () => {
    const html = await renderWithUi(SuggestionList, {
      suggestions: [],
      disabled: false,
      mode: 'popup',
    });
    expect(html).not.toContain('data-testid="suggestions"');
  });

  it('reads the focus the popup put in the setup URL', () => {
    expect(readSetupFocus('?suggestion=a%7Cb')).toEqual({ suggestion: 'a|b', website: undefined });
    expect(readSetupFocus('')).toEqual({ website: undefined, suggestion: undefined });
  });
});

describe('current website offer', () => {
  const approved = ['https://time.example.com'];

  it('offers an unapproved HTTPS origin, without its path', () => {
    expect(currentWebsiteOffer('https://new.example.com/timer?x=1', approved)).toBe(
      'https://new.example.com',
    );
  });

  it('offers loopback HTTP for local development', () => {
    expect(currentWebsiteOffer('http://localhost:3000/', approved)).toBe('http://localhost:3000');
  });

  it.each([
    ['an approved origin', 'https://time.example.com/reports'],
    ['a browser page', 'chrome://extensions/'],
    ['a file', 'file:///C:/notes.html'],
    ['non-loopback HTTP', 'http://time.internal/'],
    ['no readable address', undefined],
  ])('makes no offer for %s', (_name, url) => {
    expect(currentWebsiteOffer(url, approved)).toBeNull();
  });
});
