import { describe, expect, it } from 'vitest';
import { RemoteAdapterError } from '@osi/time-tracker-remote-trackers/contracts';
import { useRemoteIssueSearch } from '../../app/composables/use-remote-issue-search';
import type { TrackerDto } from '../../shared/types/tracker';
import { FakeTracker, connectionFailures } from '../support/fake-tracker';
import { installFakeTracker } from '../support/install-fake-tracker';

const config: TrackerDto = {
  id: 'config-1',
  name: 'Tracker 1',
  systemType: 'openproject',
  baseUrl: 'https://op.example.com',
  directBrowserAccess: true,
  roundingRule: 'none',
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
};

const scope = { remoteProjectId: '3' };

function setup() {
  const tracker = new FakeTracker({
    projects: [
      { remoteProjectId: '3', title: 'Root' },
      { remoteProjectId: '4', title: 'Other' },
    ],
    issues: [
      { remoteIssueId: '1', title: 'Fix bug', remoteProjectId: '3' },
      { remoteIssueId: '39', title: 'Unrelated', remoteProjectId: '4' },
    ],
  });
  installFakeTracker(tracker);
  return tracker;
}

describe('useRemoteIssueSearch', () => {
  it.each([
    [
      'a too-short title',
      { mode: 'title' as const, query: 'ab' },
      'error.remoteIssueSearchTitleTooShort',
    ],
    ['an empty id', { mode: 'id' as const, query: '   ' }, 'error.remoteIssueSearchIdInvalid'],
  ])('refuses %s without calling the Tracker', async (_case, input, key) => {
    const tracker = setup();
    const { search, errorKey, results } = useRemoteIssueSearch(config);

    await search(input);

    expect(errorKey.value).toBe(key);
    expect(results.value).toEqual([]);
    expect(tracker.calls).toEqual([]);
  });

  it('finds issues by title within the scope', async () => {
    const tracker = setup();
    const { search, results, outOfScopeId } = useRemoteIssueSearch(config, () => scope);

    await search({ mode: 'title', query: ' fix ' });

    expect(results.value).toEqual([{ remoteIssueId: '1', title: 'Fix bug' }]);
    expect(outOfScopeId.value).toBeNull();
    expect(tracker.calls).toEqual([{ operation: 'searchIssues', args: ['fix', scope] }]);
  });

  it('searches the whole Tracker when the scope is not applied', async () => {
    const tracker = setup();
    const { search } = useRemoteIssueSearch(config, () => scope);

    await search({ mode: 'title', query: 'Unrelated' }, false);

    expect(tracker.calls).toEqual([{ operation: 'searchIssues', args: ['Unrelated', undefined] }]);
  });

  it('keeps an id result outside the scope and flags it', async () => {
    setup();
    const { search, results, outOfScopeId, errorKey } = useRemoteIssueSearch(config, () => scope);

    await search({ mode: 'id', query: '39' });

    expect(results.value).toEqual([{ remoteIssueId: '39', title: 'Unrelated' }]);
    expect(outOfScopeId.value).toBe('39');
    expect(errorKey.value).toBeNull();
  });

  it('does not flag an id result inside the scope', async () => {
    setup();
    const { search, outOfScopeId } = useRemoteIssueSearch(config, () => scope);

    await search({ mode: 'id', query: '1' });

    expect(outOfScopeId.value).toBeNull();
  });

  it('reports an unknown id as not found', async () => {
    setup();
    const { search, results, errorKey } = useRemoteIssueSearch(config);

    await search({ mode: 'id', query: '999' });

    expect(results.value).toEqual([]);
    expect(errorKey.value).toBe('error.remoteIssueSearchNotFound');
  });

  it("shows a Tracker failure's message key, or the search fallback", async () => {
    const tracker = setup();
    const { search, errorKey } = useRemoteIssueSearch(config);

    tracker.failNext('searchIssues', new RemoteAdapterError('error.remoteTrackerConnectionFailed'));
    await search({ mode: 'title', query: 'anything' });
    expect(errorKey.value).toBe('error.remoteTrackerConnectionFailed');

    tracker.failNext('searchIssues', new Error('unexpected'));
    await search({ mode: 'title', query: 'anything' });
    expect(errorKey.value).toBe('error.remoteIssueSearchFailed');
  });

  it('ignores a response that arrives after a newer search', async () => {
    const tracker = setup();
    const { search, results, outOfScopeId } = useRemoteIssueSearch(config, () => scope);
    const release = tracker.hold('getIssueById');

    const stale = search({ mode: 'id', query: '39' });
    await search({ mode: 'title', query: 'Fix' });
    release();
    await stale;

    expect(results.value).toEqual([{ remoteIssueId: '1', title: 'Fix bug' }]);
    expect(outOfScopeId.value).toBeNull();
  });

  it.each(connectionFailures)(
    'reports $name with the connection error',
    async ({ arrange, messageKey }) => {
      const tracker = setup();
      arrange(tracker);
      const { search, errorKey } = useRemoteIssueSearch({ ...config, directBrowserAccess: false });

      await search({ mode: 'title', query: 'Fix bug' });

      expect(errorKey.value).toBe(messageKey);
      expect(tracker.calls).toEqual([]);
    },
  );
});
