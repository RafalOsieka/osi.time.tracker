import { describe, expect, it } from 'vite-plus/test';
import {
  OpenProjectAdapter,
  OPENPROJECT_TIME_LOGS_MAX_PAGES,
} from '@osi/time-tracker-remote-trackers/openproject';
import type { ZodType } from 'zod';
import { RemoteAdapterError, UpstreamHttpError } from '@osi/time-tracker-remote-trackers/contracts';
import type {
  JsonObject,
  RemoteRequest,
  RemoteResponse,
  Transport,
} from '@osi/time-tracker-remote-trackers/contracts';

/** A `Transport` that throws for a status outside the 2xx range, mirroring a real transport's contract. */
function fakeTransport(
  handler: (request: RemoteRequest) => RemoteResponse | Promise<RemoteResponse>,
): Transport {
  return {
    async execute<T>(request: RemoteRequest, schema: ZodType<T>): Promise<RemoteResponse<T>> {
      const response = await handler(request);
      if (response.status >= 400 && response.status !== 403 && response.status !== 404) {
        throw new UpstreamHttpError(response.status);
      }
      const parsed = schema.safeParse(response.payload);
      return { status: response.status, payload: parsed.success ? parsed.data : null };
    },
  };
}

/** One OpenProject time entry on work package `workPackageId`, with a link title when given. */
function timeEntry(id: number, workPackageId: number, title?: string): JsonObject {
  const href = `/api/v3/work_packages/${workPackageId}`;
  return {
    id,
    spentOn: '2026-09-01',
    hours: 'PT1H',
    _links: { entity: title ? { href, title } : { href } },
  };
}

/** A single-page time-entries response. */
function timeEntriesPage(elements: Array<JsonObject>): RemoteResponse {
  return { status: 200, payload: { _embedded: { elements } } };
}

/** Whether `request` targets the work-packages collection (never used for titles). */
function isWorkPackageLookup(request: RemoteRequest): boolean {
  return new URL(request.url).pathname === '/api/v3/work_packages';
}

describe('OpenProjectAdapter', () => {
  it('follows time-log pagination across pages until nextPageUrl is absent', async () => {
    let calls = 0;
    const transport = fakeTransport((request) => {
      calls += 1;
      if (!request.url.includes('offset=2')) {
        return {
          status: 200,
          payload: {
            _embedded: {
              elements: [
                {
                  id: 1,
                  spentOn: '2026-03-15',
                  hours: 'PT1H',
                  _links: { entity: { href: '/api/v3/work_packages/42', title: 'Fix rounding' } },
                },
              ],
            },
            _links: { next: { href: 'https://op.example.com/api/v3/time_entries?offset=2' } },
          },
        };
      }
      return {
        status: 200,
        payload: {
          _embedded: {
            elements: [
              {
                id: 2,
                spentOn: '2026-03-15',
                hours: 'PT30M',
                _links: { entity: { href: '/api/v3/work_packages/42', title: 'Fix rounding' } },
              },
            ],
          },
          _links: { next: { href: '' } },
        },
      };
    });
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const logs = await adapter.fetchTimeLogs({ spentOn: '2026-03-15', workPackageIds: ['42'] });

    expect(calls).toBe(2);
    expect(logs.map((log) => log.remoteLogId)).toEqual(['1', '2']);
  });

  it('follows date-range pagination and includes logs on unlinked work packages', async () => {
    let calls = 0;
    const transport = fakeTransport((request) => {
      calls += 1;
      if (!request.url.includes('offset=2')) {
        return {
          status: 200,
          payload: {
            _embedded: {
              elements: [
                {
                  id: 1,
                  spentOn: '2026-08-03',
                  hours: 'PT1H',
                  _links: { entity: { href: '/api/v3/work_packages/99', title: 'Report' } },
                },
              ],
            },
            _links: { next: { href: 'https://op.example.com/api/v3/time_entries?offset=2' } },
          },
        };
      }
      return {
        status: 200,
        payload: {
          _embedded: {
            elements: [
              {
                id: 2,
                spentOn: '2026-08-12',
                hours: 'PT30M',
                _links: { entity: { href: '/api/v3/work_packages/99', title: 'Report' } },
              },
            ],
          },
          _links: { next: { href: '' } },
        },
      };
    });
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const logs = await adapter.fetchTimeLogsInRange({
      from: '2026-08-01',
      to: '2026-08-31',
    });

    expect(calls).toBe(2);
    expect(logs.map((log) => log.remoteLogId)).toEqual(['1', '2']);
    expect(logs[0]?.remoteIssueId).toBe('99');
  });

  it('maps a range-fetch upstream failure to RemoteAdapterError', async () => {
    const transport = fakeTransport(() => ({ status: 500, payload: {} }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    await expect(
      adapter.fetchTimeLogsInRange({ from: '2026-08-01', to: '2026-08-31' }),
    ).rejects.toMatchObject({ messageKey: 'error.remoteTimeLogsFetchFailed' });
  });

  it('takes issue titles from the time-entry links without a work-package request', async () => {
    const requests: Array<RemoteRequest> = [];
    const transport = fakeTransport((request) => {
      requests.push(request);
      return timeEntriesPage([timeEntry(1, 42, 'Fix rounding')]);
    });
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const logs = await adapter.fetchTimeLogsInRange({ from: '2026-09-01', to: '2026-09-30' });

    expect(logs[0]?.remoteIssueTitle).toBe('Fix rounding');
    expect(requests.filter(isWorkPackageLookup)).toHaveLength(0);
  });

  it('nulls the issue title of a title-less link without a work-package request', async () => {
    const requests: Array<RemoteRequest> = [];
    const transport = fakeTransport((request) => {
      requests.push(request);
      return timeEntriesPage([timeEntry(1, 42, 'Fix rounding'), timeEntry(2, 7)]);
    });
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const logs = await adapter.fetchTimeLogs({ spentOn: '2026-09-01', workPackageIds: [] });

    expect(logs.map((log) => log.remoteIssueTitle)).toEqual(['Fix rounding', null]);
    expect(requests.filter(isWorkPackageLookup)).toHaveLength(0);
  });

  it('treats a 403 activities response as empty rather than a hard failure', async () => {
    const transport = fakeTransport(() => ({ status: 403, payload: {} }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', 'secret');

    const options = await adapter.getActivityOptions('42');

    expect(options).toEqual([]);
  });

  it('resolves a 404 exact-id lookup to null rather than throwing', async () => {
    const transport = fakeTransport(() => ({ status: 404, payload: {} }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const result = await adapter.getIssueById('999');

    expect(result).toBeNull();
  });

  it('marks an unscoped lookup as in scope', async () => {
    const transport = fakeTransport(() => ({
      status: 200,
      payload: { id: 42, subject: 'Ship it' },
    }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const lookup = await adapter.getIssueById('42');

    expect(lookup).toEqual({ result: { remoteIssueId: '42', title: 'Ship it' }, inScope: true });
  });

  it('finds a scoped descendant work package without a second request', async () => {
    let calls = 0;
    const transport = fakeTransport(() => {
      calls += 1;
      return {
        status: 200,
        payload: { _embedded: { elements: [{ id: 38, subject: 'Child wp' }] } },
      };
    });
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const lookup = await adapter.getIssueById('38', { remoteProjectId: '3' });

    expect(calls).toBe(1);
    expect(lookup).toEqual({ result: { remoteIssueId: '38', title: 'Child wp' }, inScope: true });
  });

  it('falls back to the direct lookup and marks it outside scope', async () => {
    let calls = 0;
    const transport = fakeTransport((request) => {
      calls += 1;
      if (calls === 1) {
        expect(request.url).toContain('/api/v3/projects/3/work_packages');
        return { status: 200, payload: { _embedded: { elements: [] } } };
      }
      expect(request.url).toBe('https://op.example.com/api/v3/work_packages/39');
      return { status: 200, payload: { id: 39, subject: 'Unrelated wp' } };
    });
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const lookup = await adapter.getIssueById('39', { remoteProjectId: '3' });

    expect(calls).toBe(2);
    expect(lookup).toEqual({
      result: { remoteIssueId: '39', title: 'Unrelated wp' },
      inScope: false,
    });
  });

  it('resolves not-found when neither the scoped nor the direct lookup finds the work package', async () => {
    let calls = 0;
    const transport = fakeTransport(() => {
      calls += 1;
      return calls === 1
        ? { status: 200, payload: { _embedded: { elements: [] } } }
        : { status: 404, payload: {} };
    });
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const lookup = await adapter.getIssueById('999', { remoteProjectId: '3' });

    expect(lookup).toBeNull();
  });

  it('raises the search error when the scoped project is gone (404)', async () => {
    const transport = fakeTransport(() => ({ status: 404, payload: {} }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    await expect(adapter.getIssueById('38', { remoteProjectId: 'bogus' })).rejects.toMatchObject({
      messageKey: 'error.remoteIssueSearchFailed',
    });
  });

  it('raises the search error when the scoped project is forbidden (403)', async () => {
    const transport = fakeTransport(() => ({ status: 403, payload: {} }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    await expect(
      adapter.searchIssues('anything', { remoteProjectId: 'forbidden' }),
    ).rejects.toMatchObject({ messageKey: 'error.remoteIssueSearchFailed' });
  });

  it('lists projects across pages and stops at the pagination bound', async () => {
    let calls = 0;
    const transport = fakeTransport(() => {
      calls += 1;
      return {
        status: 200,
        payload: {
          total: 1_000_000,
          _embedded: { elements: [{ id: calls, name: `Project ${calls}` }] },
        },
      };
    });
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const projects = await adapter.listProjects();

    expect(calls).toBe(OPENPROJECT_TIME_LOGS_MAX_PAGES);
    expect(projects).toHaveLength(OPENPROJECT_TIME_LOGS_MAX_PAGES);
  });

  it('stops paginating the catalog once the reported total is reached', async () => {
    let calls = 0;
    const transport = fakeTransport(() => {
      calls += 1;
      return {
        status: 200,
        payload: {
          total: 1,
          _embedded: { elements: [{ id: 1, name: 'Only project' }] },
        },
      };
    });
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    const projects = await adapter.listProjects();

    expect(calls).toBe(1);
    expect(projects).toHaveLength(1);
  });

  it('maps a project-catalog failure to its own messageKey', async () => {
    const transport = fakeTransport(() => ({ status: 500, payload: {} }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    await expect(adapter.listProjects()).rejects.toMatchObject({
      messageKey: 'error.remoteProjectsFetchFailed',
    });
  });

  it('maps a rejected credential to a distinct auth-rejected messageKey', async () => {
    const transport = fakeTransport(() => ({ status: 401, payload: {} }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', 'bad-secret');

    await expect(adapter.searchIssues('anything')).rejects.toMatchObject({
      messageKey: 'error.remoteTrackerAuthRejected',
    });
  });

  it('maps a generic upstream failure to the operation-specific messageKey', async () => {
    const transport = fakeTransport(() => ({ status: 500, payload: {} }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    await expect(adapter.searchIssues('anything')).rejects.toMatchObject({
      messageKey: 'error.remoteIssueSearchFailed',
    });
  });

  it('maps a connection failure with no status to the connection-failed messageKey', async () => {
    const transport: Transport = {
      async execute<T>(_request: RemoteRequest, _schema: ZodType<T>): Promise<RemoteResponse<T>> {
        throw new Error('ECONNREFUSED');
      },
    };
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', null);

    await expect(adapter.getCurrentAccount()).rejects.toBeInstanceOf(RemoteAdapterError);
    await expect(adapter.getCurrentAccount()).rejects.toMatchObject({
      messageKey: 'error.remoteTrackerConnectionFailed',
    });
  });

  it('creates a time entry and returns the remote log id', async () => {
    const transport = fakeTransport(() => ({ status: 201, payload: { id: 99 } }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', 'secret');

    const result = await adapter.createTimeEntry({
      remoteIssueId: '42',
      spentOn: '2026-03-15',
      durationSeconds: 900,
      activityId: '5',
    });

    expect(result).toEqual({ remoteLogId: '99' });
  });

  it.each([
    {
      key: 'error.remoteAccountFetchFailed',
      response: { status: 200, payload: {} },
      call: (adapter: OpenProjectAdapter) => adapter.getCurrentAccount(),
    },
    {
      key: 'error.remoteExportCreateFailed',
      response: { status: 201, payload: {} },
      call: (adapter: OpenProjectAdapter) =>
        adapter.createTimeEntry({
          remoteIssueId: '42',
          spentOn: '2026-03-15',
          durationSeconds: 900,
          activityId: '5',
        }),
    },
    {
      key: 'error.remoteActivitiesFetchFailed',
      response: { status: 500, payload: {} },
      call: (adapter: OpenProjectAdapter) => adapter.getActivityOptions('42'),
    },
  ])(
    'fails with $key when the tracker answers $response.status without usable data',
    async ({ key, response, call }) => {
      const adapter = new OpenProjectAdapter(
        fakeTransport(() => response),
        'https://op.example.com',
        'secret',
      );

      await expect(call(adapter)).rejects.toMatchObject({ messageKey: key });
    },
  );

  it('deletes a time entry', async () => {
    const transport = fakeTransport(() => ({ status: 204, payload: null }));
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', 'secret');

    await expect(adapter.deleteTimeEntry('99')).resolves.toEqual({ status: 'deleted' });
  });

  it('maps a lost delete response to unknown', async () => {
    const transport: Transport = {
      async execute<T>(_request: RemoteRequest, _schema: ZodType<T>): Promise<RemoteResponse<T>> {
        throw new Error('ECONNRESET');
      },
    };
    const adapter = new OpenProjectAdapter(transport, 'https://op.example.com', 'secret');

    await expect(adapter.deleteTimeEntry('99')).resolves.toEqual({
      status: 'unknown',
      messageKey: 'error.remoteExportDeleteUnknown',
    });
  });
});
