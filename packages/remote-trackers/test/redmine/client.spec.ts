import { describe, expect, it } from 'vite-plus/test';
import {
  RedmineClient,
  REDMINE_TIME_LOGS_PAGE_SIZE,
  REDMINE_TITLE_SEARCH_MAX_RESULTS,
} from '@osi/time-tracker-remote-trackers/redmine';
import type { ZodType } from 'zod';
import type {
  RemoteRequest,
  RemoteResponse,
  Transport,
} from '@osi/time-tracker-remote-trackers/contracts';

/** Records every request it is asked to execute and returns canned responses in order. */
function fakeTransport(
  responses: Array<RemoteResponse>,
): Transport & { requests: Array<RemoteRequest> } {
  const requests: Array<RemoteRequest> = [];
  let index = 0;
  return {
    requests,
    async execute<T>(request: RemoteRequest, schema: ZodType<T>): Promise<RemoteResponse<T>> {
      requests.push(request);
      const response = responses[Math.min(index, responses.length - 1)];
      index += 1;
      const parsed = schema.safeParse(response.payload);
      return { status: response.status, payload: parsed.success ? parsed.data : null };
    },
  };
}

describe('RedmineClient', () => {
  it('builds a title-search request with the API-key header and a bounded page size', async () => {
    const transport = fakeTransport([
      { status: 200, payload: { issues: [{ id: 1, subject: 'Fix bug' }] } },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com/');

    const { status, results } = await client.searchByTitle('Fix bug', 'secret-api-key');

    expect(status).toBe(200);
    expect(results).toEqual([{ remoteIssueId: '1', title: 'Fix bug' }]);
    const request = transport.requests[0];
    expect(request.method).toBe('GET');
    expect(request.headers?.['X-Redmine-API-Key']).toBe('secret-api-key');
    expect(request.headers?.Authorization).toBeUndefined();
    const url = new URL(request.url);
    expect(url.origin + url.pathname).toBe('https://rm.example.com/issues.json');
    expect(url.searchParams.get('limit')).toBe(String(REDMINE_TITLE_SEARCH_MAX_RESULTS));
    expect(url.searchParams.get('status_id')).toBe('*');
    expect(url.searchParams.get('subject')).toBe('~Fix bug');
  });

  it('sends no API-key header without a secret', async () => {
    const transport = fakeTransport([{ status: 200, payload: { issues: [] } }]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    await client.searchByTitle('Fix bug', null);

    expect(transport.requests[0].headers?.['X-Redmine-API-Key']).toBeUndefined();
  });

  it('maps the issue project name when present and omits ids', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          issues: [{ id: 1, subject: 'Fix bug', project: { id: 9, name: '  Acme Intranet  ' } }],
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { results } = await client.searchByTitle('Fix bug', null);

    expect(results).toEqual([
      { remoteIssueId: '1', title: 'Fix bug', remoteProjectTitle: 'Acme Intranet' },
    ]);
    expect(JSON.stringify(results)).not.toContain('"id":9');
  });

  it('omits a missing or blank project name from title search', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          issues: [
            { id: 2, subject: 'No project' },
            { id: 3, subject: 'Blank project', project: { id: 1, name: '   ' } },
          ],
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { results } = await client.searchByTitle('project', null);

    expect(results).toEqual([
      { remoteIssueId: '2', title: 'No project' },
      { remoteIssueId: '3', title: 'Blank project' },
    ]);
  });

  it('skips malformed title-search elements and caps results', async () => {
    const elements: Array<{ id: number; subject?: string }> = Array.from(
      { length: 30 },
      (_, i) => ({
        id: i + 1,
        subject: `Issue ${i + 1}`,
      }),
    );
    elements.push({ id: 99 });
    const transport = fakeTransport([{ status: 200, payload: { issues: elements } }]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { results } = await client.searchByTitle('Issue', null);

    expect(results).toHaveLength(REDMINE_TITLE_SEARCH_MAX_RESULTS);
    expect(results[0]).toEqual({ remoteIssueId: '1', title: 'Issue 1' });
  });

  it('scopes a title search to a remote project and forces descendants', async () => {
    const transport = fakeTransport([
      { status: 200, payload: { issues: [{ id: 1, subject: 'Fix bug' }] } },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    await client.searchByTitle('Fix bug', null, { remoteProjectId: '3' });

    const url = new URL(transport.requests[0].url);
    expect(url.searchParams.get('project_id')).toBe('3');
    expect(url.searchParams.get('subproject_id')).toBe('*');
  });

  it('omits the scope params when no scope is given', async () => {
    const transport = fakeTransport([{ status: 200, payload: { issues: [] } }]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    await client.searchByTitle('Fix bug', null);

    const url = new URL(transport.requests[0].url);
    expect(url.searchParams.get('project_id')).toBeNull();
    expect(url.searchParams.get('subproject_id')).toBeNull();
  });

  it('finds an issue within a scoped project via issue_id filter', async () => {
    const transport = fakeTransport([
      { status: 200, payload: { issues: [{ id: 8, subject: 'Child issue' }] } },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { status, result } = await client.findIssueInScope('8', { remoteProjectId: '3' }, null);

    expect(status).toBe(200);
    expect(result).toEqual({ remoteIssueId: '8', title: 'Child issue' });
    const url = new URL(transport.requests[0].url);
    expect(url.origin + url.pathname).toBe('https://rm.example.com/issues.json');
    expect(url.searchParams.get('project_id')).toBe('3');
    expect(url.searchParams.get('subproject_id')).toBe('*');
    expect(url.searchParams.get('issue_id')).toBe('8');
  });

  it('returns a null result for an issue outside the scoped project', async () => {
    const transport = fakeTransport([{ status: 200, payload: { issues: [] } }]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { status, result } = await client.findIssueInScope('9', { remoteProjectId: '3' }, null);

    expect(status).toBe(200);
    expect(result).toBeNull();
  });

  it('reports the upstream status when the scoped project is gone', async () => {
    const transport = fakeTransport([{ status: 404, payload: {} }]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { status, result } = await client.findIssueInScope(
      '8',
      { remoteProjectId: 'bogus' },
      null,
    );

    expect(status).toBe(404);
    expect(result).toBeNull();
  });

  it('looks up issue subjects by ids across every status', async () => {
    const transport = fakeTransport([
      { status: 200, payload: { issues: [{ id: 42, subject: 'Fix rounding' }, { id: 7 }] } },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { status, titles } = await client.getIssueTitlesByIds(['42', '7', '99'], 'key');

    expect(status).toBe(200);
    expect(titles).toEqual(new Map([['42', 'Fix rounding']]));
    const request = transport.requests[0];
    expect(request.headers?.['X-Redmine-API-Key']).toBe('key');
    const url = new URL(request.url);
    expect(url.pathname).toBe('/issues.json');
    expect(url.searchParams.get('issue_id')).toBe('42,7,99');
    expect(url.searchParams.get('status_id')).toBe('*');
    expect(url.searchParams.get('limit')).toBe('100');
  });

  it('reports a null title map when the lookup payload has no issues collection', async () => {
    const transport = fakeTransport([{ status: 200, payload: { error: 'nope' } }]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { titles } = await client.getIssueTitlesByIds(['42'], null);

    expect(titles).toBeNull();
  });

  it('lists a page of the project catalog with parent ids', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          projects: [
            { id: 3, name: 'Spike Root' },
            { id: 4, name: 'Spike Child', parent: { id: 3 } },
          ],
          total_count: 2,
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const page = await client.listProjectsPage({ offset: 0 }, null);

    expect(page.status).toBe(200);
    expect(page.projects).toEqual([
      { remoteProjectId: '3', title: 'Spike Root' },
      { remoteProjectId: '4', title: 'Spike Child', parentId: '3' },
    ]);
    expect(page.nextOffset).toBeNull();
    const url = new URL(transport.requests[0].url);
    expect(url.origin + url.pathname).toBe('https://rm.example.com/projects.json');
  });

  it('exposes the next offset when more project pages remain', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          projects: [{ id: 1, name: 'One' }],
          total_count: 150,
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const page = await client.listProjectsPage(
      { offset: 0, limit: REDMINE_TIME_LOGS_PAGE_SIZE },
      null,
    );

    expect(page.nextOffset).toBe(REDMINE_TIME_LOGS_PAGE_SIZE);
  });

  it('builds an exact-id lookup request and returns null for a 404 status', async () => {
    const transport = fakeTransport([{ status: 404, payload: {} }]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { status, result } = await client.getIssueById('42', null);

    expect(status).toBe(404);
    expect(result).toBeNull();
    expect(transport.requests[0].url).toBe('https://rm.example.com/issues/42.json');
  });

  it('parses a successful exact-id lookup', async () => {
    const transport = fakeTransport([
      { status: 200, payload: { issue: { id: 42, subject: 'Ship it' } } },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { result } = await client.getIssueById('42', 'secret');

    expect(result).toEqual({ remoteIssueId: '42', title: 'Ship it' });
  });

  it('maps the project name on exact-id lookup', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: { issue: { id: 42, subject: 'Ship it', project: { id: 3, name: 'Portal' } } },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { result } = await client.getIssueById('42', 'secret');

    expect(result).toEqual({
      remoteIssueId: '42',
      title: 'Ship it',
      remoteProjectTitle: 'Portal',
    });
  });

  it('fetches global time-entry activities and skips inactive entries', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          time_entry_activities: [
            { id: 1, name: 'Development', active: true },
            { id: 2, name: 'Retired', active: false },
            { id: 3, name: 'Design' },
            { id: 'bad' },
          ],
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { options } = await client.getActivityOptions('secret');

    expect(options).toEqual([
      { id: '1', name: 'Development' },
      { id: '3', name: 'Design' },
    ]);
    expect(transport.requests[0].url).toBe(
      'https://rm.example.com/enumerations/time_entry_activities.json',
    );
  });

  it('resolves the current account from /users/current.json', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: { user: { id: 7, firstname: 'Ada', lastname: 'Lovelace', login: 'ada' } },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { account } = await client.getCurrentAccount('secret');

    expect(account).toEqual({ id: '7', name: 'Ada Lovelace' });
    expect(transport.requests[0].url).toBe('https://rm.example.com/users/current.json');
  });

  it('falls back to login when firstname/lastname are empty', async () => {
    const transport = fakeTransport([
      { status: 200, payload: { user: { id: 7, firstname: '', lastname: '', login: 'ada' } } },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const { account } = await client.getCurrentAccount(null);

    expect(account).toEqual({ id: '7', name: 'ada' });
  });

  it('builds an offset/limit time-logs request and exposes the next offset', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          time_entries: [
            {
              id: 11,
              spent_on: '2026-03-15',
              hours: 1,
              comments: 'hello',
              issue: { id: 42 },
              activity: { id: 3, name: 'Dev' },
              user: { id: 7 },
            },
          ],
          total_count: 150,
          offset: 0,
          limit: REDMINE_TIME_LOGS_PAGE_SIZE,
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const page = await client.fetchTimeLogsPage(
      { spentOn: '2026-03-15', issueIds: ['42', '43'], userId: '7' },
      null,
    );

    expect(page.logs).toEqual([
      {
        remoteLogId: '11',
        remoteIssueId: '42',
        spentOn: '2026-03-15',
        durationSeconds: 3600,
        activityId: '3',
        activityName: 'Dev',
        comment: 'hello',
        remoteUserId: '7',
      },
    ]);
    expect(page.nextOffset).toBe(REDMINE_TIME_LOGS_PAGE_SIZE);
    expect(page.totalCount).toBe(150);

    const url = new URL(transport.requests[0].url);
    expect(url.origin + url.pathname).toBe('https://rm.example.com/time_entries.json');
    expect(url.searchParams.get('spent_on')).toBe('2026-03-15');
    expect(url.searchParams.get('user_id')).toBe('7');
    expect(url.searchParams.get('issue_id')).toBe('42,43');
    expect(url.searchParams.get('offset')).toBe('0');
    expect(url.searchParams.get('limit')).toBe(String(REDMINE_TIME_LOGS_PAGE_SIZE));
  });

  it('defaults the same-day time-log query to the current user when no userId is supplied', async () => {
    const transport = fakeTransport([
      { status: 200, payload: { time_entries: [], total_count: 0 } },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    await client.fetchTimeLogsPage({ spentOn: '2026-03-15', issueIds: ['42'] }, null);

    const url = new URL(transport.requests[0].url);
    expect(url.searchParams.get('user_id')).toBe('me');
  });

  it('builds a date-range time-log query without an issue filter', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          time_entries: [
            {
              id: 88,
              spent_on: '2026-08-12',
              hours: 2,
              issue: { id: 99 },
              user: { id: 7 },
            },
          ],
          total_count: 1,
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const page = await client.fetchTimeLogsRangePage(
      { from: '2026-08-01', to: '2026-08-31', userId: '7' },
      null,
    );

    expect(page.logs[0]).toMatchObject({
      remoteLogId: '88',
      remoteIssueId: '99',
      spentOn: '2026-08-12',
      durationSeconds: 7200,
    });
    const url = new URL(transport.requests[0].url);
    expect(url.searchParams.get('from')).toBe('2026-08-01');
    expect(url.searchParams.get('to')).toBe('2026-08-31');
    expect(url.searchParams.get('user_id')).toBe('7');
    expect(url.searchParams.get('issue_id')).toBeNull();
    expect(url.searchParams.get('spent_on')).toBeNull();
  });

  it('defaults the date-range time-log query to the current user when no userId is supplied', async () => {
    const transport = fakeTransport([
      { status: 200, payload: { time_entries: [], total_count: 0 } },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    await client.fetchTimeLogsRangePage({ from: '2026-08-01', to: '2026-08-31' }, null);

    const url = new URL(transport.requests[0].url);
    expect(url.searchParams.get('user_id')).toBe('me');
  });

  it('returns a null next offset when the page covers the total', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          time_entries: [
            {
              id: 1,
              spent_on: '2026-03-15',
              hours: '0.5',
              issue: { id: 42 },
            },
          ],
          total_count: 1,
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const page = await client.fetchTimeLogsPage({ spentOn: '2026-03-15', issueIds: ['42'] }, null);

    expect(page.logs[0].durationSeconds).toBe(1800);
    expect(page.nextOffset).toBeNull();
  });

  it('maps the remote project from the payload on a same-day page', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          time_entries: [
            {
              id: 11,
              spent_on: '2026-03-15',
              hours: 1,
              issue: { id: 42 },
              project: { id: 7, name: 'Internal' },
            },
          ],
          total_count: 1,
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const page = await client.fetchTimeLogsPage({ spentOn: '2026-03-15', issueIds: ['42'] }, null);

    expect(page.logs[0]).toMatchObject({ remoteProjectId: '7', remoteProjectTitle: 'Internal' });
  });

  it('maps the remote project from the payload on a date-range page', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          time_entries: [
            {
              id: 88,
              spent_on: '2026-08-12',
              hours: 2,
              issue: { id: 99 },
              project: { id: 12, name: 'Nordwind' },
            },
          ],
          total_count: 1,
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const page = await client.fetchTimeLogsRangePage(
      { from: '2026-08-01', to: '2026-08-31' },
      null,
    );

    expect(page.logs[0]).toMatchObject({ remoteProjectId: '12', remoteProjectTitle: 'Nordwind' });
  });

  it('omits the project fields when the payload has no project', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          time_entries: [{ id: 1, spent_on: '2026-03-15', hours: 1, issue: { id: 42 } }],
          total_count: 1,
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const page = await client.fetchTimeLogsPage({ spentOn: '2026-03-15', issueIds: ['42'] }, null);

    expect(page.logs[0]).not.toHaveProperty('remoteProjectId');
    expect(page.logs[0]).not.toHaveProperty('remoteProjectTitle');
  });

  it('drops a time entry with a project but no issue', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          time_entries: [
            { id: 1, spent_on: '2026-03-15', hours: 1, project: { id: 7, name: 'Internal' } },
          ],
          total_count: 1,
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const page = await client.fetchTimeLogsPage({ spentOn: '2026-03-15', issueIds: [] }, null);

    expect(page.logs).toHaveLength(0);
  });

  it('skips malformed time-entry elements rather than throwing', async () => {
    const transport = fakeTransport([
      {
        status: 200,
        payload: {
          time_entries: [
            null,
            { id: 1 }, // missing issue/spent_on/hours
            {
              id: 2,
              spent_on: '2026-03-15',
              hours: 1,
              issue: { id: 42 },
            },
          ],
          total_count: 2,
        },
      },
    ]);
    const client = new RedmineClient(transport, 'https://rm.example.com');

    const page = await client.fetchTimeLogsPage({ spentOn: '2026-03-15', issueIds: ['42'] }, null);

    expect(page.logs).toHaveLength(1);
    expect(page.logs[0].remoteLogId).toBe('2');
  });

  it('builds a create-time-entry request with decimal hours', async () => {
    const transport = fakeTransport([{ status: 201, payload: { time_entry: { id: 99 } } }]);
    const client = new RedmineClient(transport, 'https://rm.example.com/');

    const { result } = await client.createTimeEntry(
      {
        remoteIssueId: '42',
        spentOn: '2026-03-15',
        durationSeconds: 1800,
        activityId: '5',
        comment: 'shipped',
      },
      'secret',
    );

    expect(result).toEqual({ remoteLogId: '99' });
    const request = transport.requests[0];
    expect(request.method).toBe('POST');
    expect(request.url).toBe('https://rm.example.com/time_entries.json');
    expect(request.headers?.['X-Redmine-API-Key']).toBe('secret');
    expect(request.body).toEqual({
      time_entry: {
        issue_id: 42,
        spent_on: '2026-03-15',
        hours: 0.5,
        activity_id: 5,
        comments: 'shipped',
      },
    });
  });
});
