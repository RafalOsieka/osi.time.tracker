import { describe, expect, it } from 'vite-plus/test';
import { destinationAllowsUrl } from '../../src/approvals/approvals.js';
import {
  CanonicalizationError,
  canonicalizeDestination,
  canonicalizeRequestUrl,
  canonicalizeWebsiteOrigin,
} from '../../src/security/canonicalize.js';

const website = 'http://localhost:3000';

/** The guarded transport's gate: a request URL must canonicalize and stay inside the approval. */
function trackerUrlAllowed(destination: string, requestUrl: string): boolean {
  const { origin, pathname: basePath } = canonicalizeDestination(destination);
  const approval = { websiteOrigin: website, provider: 'openproject' as const, origin, basePath };
  try {
    return destinationAllowsUrl(approval, canonicalizeRequestUrl(requestUrl));
  } catch (err) {
    if (err instanceof CanonicalizationError) {
      return false;
    }
    throw err;
  }
}

describe('Tracker URL gate', () => {
  const mounted = 'https://op.example.com/openproject';

  it.each([
    ['a path inside the base path', mounted, `${mounted}/api/v3/work_packages`, true],
    ['the base path itself', mounted, mounted, true],
    ['a query string', mounted, `${mounted}/api/v3/work_packages?filters=%5B%5D`, true],
    [
      'a sibling base path sharing a prefix',
      mounted,
      'https://op.example.com/openprojectx/api',
      false,
    ],
    ['a path outside the base path', mounted, 'https://op.example.com/other/api/v3', false],
    ['another origin', mounted, 'https://evil.example.com/openproject/api/v3', false],
    ['another port', mounted, 'https://op.example.com:8443/openproject/api/v3', false],
    ['an encoded slash', mounted, `${mounted}/api%2fv3`, false],
    ['an encoded slash in upper case', mounted, `${mounted}/api%2Fv3`, false],
    ['an encoded backslash', mounted, `${mounted}/api%5Cv3`, false],
    ['a backslash', mounted, `${mounted}/api\\v3`, false],
    ['a backslash traversal inside the base path', mounted, `${mounted}/api\\..\\other`, false],
    ['a backslash traversal out of the base path', mounted, `${mounted}\\..\\secret`, false],
    [
      'a backslash in the host part',
      mounted,
      String.raw`https://op.example.com\openproject/api`,
      false,
    ],
    ['a dot-dot segment', mounted, `${mounted}/api/../other`, false],
    ['an encoded dot-dot segment', mounted, `${mounted}/%2e%2e/secret`, false],
    ['a dot segment', mounted, `${mounted}/./api`, false],
    ['a fragment', mounted, `${mounted}/api#section`, false],
    ['an empty fragment', mounted, `${mounted}/api#`, false],
    ['credentials', mounted, 'https://user:secret@op.example.com/openproject/api', false],
    ['an unsupported scheme', mounted, 'ftp://op.example.com/openproject/api', false],
    ['an IPv6 loopback Tracker', 'http://[::1]:8080', 'http://[::1]:8080/api/v3', true],
    ['another IPv6 loopback port', 'http://[::1]:8080', 'http://[::1]:8081/api/v3', false],
    [
      'a 127.0.0.1 Tracker',
      'http://127.0.0.1:8080/redmine',
      'http://127.0.0.1:8080/redmine/issues.json',
      true,
    ],
    [
      'localhost for a 127.0.0.1 Tracker',
      'http://127.0.0.1:8080',
      'http://localhost:8080/issues.json',
      false,
    ],
  ])('%s: %s + %s -> %s', (_case, destination, requestUrl, allowed) => {
    expect(trackerUrlAllowed(destination, requestUrl)).toBe(allowed);
  });
});

describe('Tracker URL approval', () => {
  it.each([
    ['https://op.example.com/openproject/', 'https://op.example.com/openproject'],
    ['https://op.example.com', 'https://op.example.com'],
    ['http://[::1]:8080/openproject', 'http://[::1]:8080/openproject'],
  ])('normalizes %s to %s', (raw, href) => {
    expect(canonicalizeDestination(raw).href).toBe(href);
  });

  it.each([
    ['a traversal', 'https://op.example.com/openproject/../secret'],
    ['an encoded slash', 'https://op.example.com/open%2fproject'],
    ['a backslash', String.raw`https://op.example.com/open\project`],
    ['a query', 'https://op.example.com/openproject?x=1'],
    ['a fragment', 'https://op.example.com/openproject#x'],
    ['an empty fragment', 'https://op.example.com/openproject#'],
    ['credentials', 'https://user@op.example.com/openproject'],
  ])('rejects %s', (_case, raw) => {
    expect(() => canonicalizeDestination(raw)).toThrow(CanonicalizationError);
  });
});

describe('Time Tracker App origin approval', () => {
  it.each([
    ['http://localhost:3000/', 'http://localhost:3000'],
    ['http://LOCALHOST:3000', 'http://localhost:3000'],
    ['http://127.0.0.1:3000', 'http://127.0.0.1:3000'],
    ['http://[::1]:3000', 'http://[::1]:3000'],
    ['https://time.example.com', 'https://time.example.com'],
  ])('accepts %s as %s', (raw, origin) => {
    expect(canonicalizeWebsiteOrigin(raw).origin).toBe(origin);
  });

  it.each([
    ['non-loopback http', 'http://example.com'],
    ['a loopback look-alike host', 'http://localhost.example.com'],
    ['another 127/8 address', 'http://127.0.0.2:3000'],
    ['another IPv6 address', 'http://[::2]:3000'],
    ['a path', 'https://time.example.com/app'],
  ])('rejects %s', (_case, raw) => {
    expect(() => canonicalizeWebsiteOrigin(raw)).toThrow(CanonicalizationError);
  });
});
