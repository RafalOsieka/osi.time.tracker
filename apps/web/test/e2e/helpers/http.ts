import { url } from './url';
import type { CookieJar } from './auth';
import type { CreateTrackerDto } from '../../../shared/types/tracker';
import type { JsonObject } from '@osi/time-tracker-remote-trackers/contracts';

/** A mutating request with the session cookie and the CSRF token it needs. */
export function send(
  jar: CookieJar,
  token: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: JsonObject,
): Promise<Response> {
  return fetch(url(path), {
    method,
    headers: {
      ...(body && { 'content-type': 'application/json' }),
      'csrf-token': token,
      cookie: jar.header(),
    },
    body: body && JSON.stringify(body),
  });
}

function trackerSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/^-|-$/g, '') || 'tracker'
  );
}

export async function createTracker(
  jar: CookieJar,
  token: string,
  name: string,
  overrides: Partial<CreateTrackerDto> = {},
): Promise<{ id: string; name: string }> {
  const res = await send(jar, token, 'POST', '/api/trackers', {
    name,
    systemType: 'openproject',
    baseUrl: `https://${trackerSlug(name)}.example.com`,
    directBrowserAccess: true,
    roundingRule: 'none',
    ...overrides,
  });
  return jsonBody(res);
}

export async function createProject(
  jar: CookieJar,
  token: string,
  name: string,
  trackerId?: string | null,
  overrides: JsonObject = {},
): Promise<{
  id: string;
  name: string;
  trackerId: string | null;
  remoteProjectId: string | null;
  remoteProjectTitle: string | null;
}> {
  const res = await send(jar, token, 'POST', '/api/projects', {
    ...(trackerId === undefined ? { name } : { name, trackerId }),
    ...overrides,
  });
  return jsonBody(res);
}

export async function startEntry(
  jar: CookieJar,
  token: string,
  body: JsonObject = {},
): Promise<Response> {
  return send(jar, token, 'POST', '/api/time-entries', body);
}

export async function patchEntry(
  jar: CookieJar,
  token: string,
  id: string,
  body: JsonObject,
): Promise<Response> {
  return send(jar, token, 'PATCH', `/api/time-entries/${id}`, body);
}

/** Moves Time entries to another Task: renamed, in another Project, or linked to a Remote issue. */
export async function reassignEntries(
  jar: CookieJar,
  token: string,
  body: JsonObject,
): Promise<Response> {
  return send(jar, token, 'POST', '/api/time-entries/reassign', body);
}

/**
 * The JSON body of `res` as `T`. E2e tests name the shape a route answers with here, once, and
 * assert on its values.
 */
export async function jsonBody<T>(res: Response): Promise<T> {
  const body: T = await res.json();
  return body;
}
