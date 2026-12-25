import type { RemoteFieldOption } from '../contracts/remote-field-option.js';
import type { RemoteAccount } from '../contracts/remote-account.js';
import type { RemoteIssueScope, RemoteIssueSearchResult } from '../contracts/remote-issue.js';
import type { RemoteProjectDto } from '../contracts/remote-project.js';
import { z } from 'zod';
import type { Transport } from '../contracts/remote-adapter.js';
import { normalizeBaseUrl } from '../contracts/normalize-base-url.js';
import { coerceRemoteId } from '../internal/remote-id.js';
import { hrefId, parseOpenProjectDuration, formatOpenProjectDuration } from './utils.js';

/** Fixed upper bound on title-search results, regardless of what the backend returns. */
export const OPENPROJECT_TITLE_SEARCH_MAX_RESULTS = 25;

/** Fixed upper bound on time-log pages fetched per `fetchTimeLogs` call. */
export const OPENPROJECT_TIME_LOGS_MAX_PAGES = 50;

/**
 * Builds the OpenProject Basic-auth token: username `apikey`, password the
 * secret, per OpenProject's REST API v3 convention.
 */
function encodeBasicAuth(secret: string): string {
  const bytes = new TextEncoder().encode(`apikey:${secret}`);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** Builds the Authorization header map for one request, or `undefined` when no secret. */
function authHeaders(secret: string | null): Record<string, string> | undefined {
  if (!secret) {
    return undefined;
  }
  return { Authorization: `Basic ${encodeBasicAuth(secret)}` };
}

export interface OpenProjectTimeLogEntry {
  remoteLogId: string;
  remoteIssueId: string;
  spentOn: string;
  durationSeconds: number;
  activityId: string | null;
  activityName: string | null;
  comment: string | null;
  remoteUserId: string | null;
  /** Present only when the payload's `_links.project` supplies it. */
  remoteProjectId?: string;
  remoteProjectTitle?: string;
  /**
   * From the entity/work-package link title, which OpenProject sets even for
   * work packages the account can no longer see; `null` when the link has
   * none. Never looked up separately: the work-package `id` filter
   * rejects the whole request when any listed id is missing or hidden, so it
   * cannot serve as a batched title lookup.
   */
  remoteIssueTitle: string | null;
}

export interface OpenProjectTimeLogsPageResult {
  status: number;
  logs: Array<OpenProjectTimeLogEntry>;
  nextPageUrl: string | null;
}

interface OpenProjectHalLink {
  href?: string;
  title?: string;
}

interface OpenProjectWorkPackageElement {
  id?: string | number;
  subject?: string;
  _links?: {
    project?: OpenProjectHalLink;
  };
}

interface OpenProjectCollectionPayload {
  _embedded?: { elements?: Array<OpenProjectWorkPackageElement> };
}

interface OpenProjectSchemaAllowedValue {
  id?: string | number;
  name?: string;
}

interface OpenProjectSchemaFieldPayload {
  _embedded?: { allowedValues?: Array<OpenProjectSchemaAllowedValue> };
}

interface OpenProjectTimeEntrySchemaPayload {
  activity?: OpenProjectSchemaFieldPayload;
}

interface OpenProjectTimeEntryFormPayload {
  _embedded?: { schema?: OpenProjectTimeEntrySchemaPayload };
}

interface OpenProjectTimeEntryElement {
  id?: string | number;
  spentOn?: string;
  hours?: string;
  comment?: { raw?: string } | string;
  _links?: {
    /** Current OpenProject link for the logged entity (work package or meeting). */
    entity?: OpenProjectHalLink;
    /** Deprecated alias retained for older OpenProject responses. */
    workPackage?: OpenProjectHalLink;
    activity?: OpenProjectHalLink;
    user?: OpenProjectHalLink;
    self?: OpenProjectHalLink;
    project?: OpenProjectHalLink;
  };
}

interface OpenProjectTimeEntryCollection {
  _embedded?: { elements?: Array<OpenProjectTimeEntryElement> };
  _links?: { next?: OpenProjectHalLink };
}

interface OpenProjectAccountPayload {
  id?: string | number;
  name?: string;
}

interface OpenProjectProjectElement {
  id?: string | number;
  name?: string;
  _links?: {
    parent?: OpenProjectHalLink;
  };
}

interface OpenProjectProjectsCollectionPayload {
  total?: number;
  count?: number;
  pageSize?: number;
  offset?: number;
  _embedded?: { elements?: Array<OpenProjectProjectElement> };
}

const openProjectCollectionPayloadSchema = z.custom<OpenProjectCollectionPayload>(
  (value) => value instanceof Object && !Array.isArray(value),
);
const openProjectWorkPackageElementSchema = z.custom<OpenProjectWorkPackageElement>(
  (value) => value instanceof Object && !Array.isArray(value),
);
const openProjectTimeEntryFormPayloadSchema = z.custom<OpenProjectTimeEntryFormPayload>(
  (value) => value instanceof Object && !Array.isArray(value),
);
const openProjectAccountPayloadSchema = z.custom<OpenProjectAccountPayload>(
  (value) => value instanceof Object && !Array.isArray(value),
);
const openProjectTimeEntryCollectionSchema = z.custom<OpenProjectTimeEntryCollection>(
  (value) => value instanceof Object && !Array.isArray(value),
);
const openProjectTimeEntryElementSchema = z.custom<OpenProjectTimeEntryElement>(
  (value) => value instanceof Object && !Array.isArray(value),
);
const openProjectProjectsCollectionSchema = z.custom<OpenProjectProjectsCollectionPayload>(
  (value) => value instanceof Object && !Array.isArray(value),
);

export interface OpenProjectFetchTimeLogsPageInput {
  /** Local calendar day `YYYY-MM-DD`. */
  spentOn: string;
  /** Linked work-package ids to include. */
  workPackageIds: Array<string>;
  /** When set, restricts results to this remote user id (current account). */
  userId?: string;
  /** Absolute next-page URL from a previous collection response. */
  nextPageUrl?: string;
  pageSize?: number;
}

export interface OpenProjectFetchTimeLogsRangePageInput {
  from: string;
  to: string;
  userId?: string;
  nextPageUrl?: string;
  pageSize?: number;
}

export interface OpenProjectCreateTimeEntryInput {
  remoteIssueId: string;
  /** Local calendar day `YYYY-MM-DD`. */
  spentOn: string;
  /** Exact export duration in whole seconds. */
  durationSeconds: number;
  activityId: string;
  comment?: string;
}

/**
 * L3: one method roughly equal to one OpenProject REST v3 endpoint. Folds in
 * the request-building/response-parsing logic previously duplicated across
 * browser transports, and builds Basic auth
 * headers (`apikey:<secret>`) in exactly one place. Speaks HTTP status +
 * OpenProject-shaped payloads; quirk interpretation lives in
 * `OpenProjectAdapter`, one layer up.
 */
export class OpenProjectClient {
  constructor(
    private readonly transport: Transport,
    private readonly baseUrl: string,
  ) {}

  async searchByTitle(
    title: string,
    secret: string | null,
    scope?: RemoteIssueScope,
  ): Promise<{ status: number; results: Array<RemoteIssueSearchResult> }> {
    const filters = JSON.stringify([{ subject: { operator: '~', values: [title] } }]);
    const params = new URLSearchParams({
      filters,
      pageSize: String(OPENPROJECT_TITLE_SEARCH_MAX_RESULTS),
    });
    const { status, payload } = await this.transport.execute(
      {
        url: `${this.base()}${this.workPackagesPath(scope)}?${params.toString()}`,
        method: 'GET',
        headers: authHeaders(secret),
      },
      openProjectCollectionPayloadSchema,
    );
    return { status, results: parseTitleSearchResults(payload) };
  }

  async getIssueById(
    remoteIssueId: string,
    secret: string | null,
  ): Promise<{ status: number; result: RemoteIssueSearchResult | null }> {
    const { status, payload } = await this.transport.execute(
      {
        url: `${this.base()}/api/v3/work_packages/${encodeURIComponent(remoteIssueId)}`,
        method: 'GET',
        headers: authHeaders(secret),
      },
      openProjectWorkPackageElementSchema,
    );
    return { status, result: parseIssueByIdResult(payload, status) };
  }

  /**
   * Looks up one work-package id within a project scope. The project-scoped
   * work-packages endpoint (`/projects/{id}/work_packages`) already includes
   * descendant projects, confirmed against a live instance — no additional
   * subproject filter is needed. A `status` of 404/403 means the scoped
   * project itself is gone or inaccessible — distinct from a 200 with an
   * empty list, which means the work package exists but is outside scope.
   */
  async findIssueInScope(
    remoteIssueId: string,
    scope: RemoteIssueScope,
    secret: string | null,
  ): Promise<{ status: number; result: RemoteIssueSearchResult | null }> {
    const filters = JSON.stringify([{ id: { operator: '=', values: [remoteIssueId] } }]);
    const params = new URLSearchParams({ filters });
    const { status, payload } = await this.transport.execute(
      {
        url: `${this.base()}${this.workPackagesPath(scope)}?${params.toString()}`,
        method: 'GET',
        headers: authHeaders(secret),
      },
      openProjectCollectionPayloadSchema,
    );
    const results = parseTitleSearchResults(payload);
    return { status, result: results[0] ?? null };
  }

  /**
   * One page of the remote project catalog, `pageSize`/`offset`
   * paginated. OpenProject's `offset` here is a 1-based page number, not an
   * item offset.
   */
  async listProjectsPage(
    input: { offset?: number; pageSize?: number },
    secret: string | null,
  ): Promise<{ status: number; projects: Array<RemoteProjectDto>; total: number }> {
    const pageSize = input.pageSize ?? 100;
    const offset = input.offset ?? 1;
    const params = new URLSearchParams({ pageSize: String(pageSize), offset: String(offset) });
    const { status, payload } = await this.transport.execute(
      {
        url: `${this.base()}/api/v3/projects?${params.toString()}`,
        method: 'GET',
        headers: authHeaders(secret),
      },
      openProjectProjectsCollectionSchema,
    );
    const parsed = parseProjectsCollection(payload);
    return { status, projects: parsed.projects, total: parsed.total };
  }

  async getActivityOptions(
    remoteIssueId: string,
    secret: string | null,
  ): Promise<{ status: number; options: Array<RemoteFieldOption> }> {
    const { status, payload } = await this.transport.execute(
      {
        url: `${this.base()}/api/v3/time_entries/form`,
        method: 'POST',
        headers: authHeaders(secret),
        body: {
          _links: {
            workPackage: { href: `/api/v3/work_packages/${encodeURIComponent(remoteIssueId)}` },
          },
        },
      },
      openProjectTimeEntryFormPayloadSchema,
    );
    return { status, options: parseTimeEntryActivitiesResults(payload) };
  }

  async getCurrentAccount(
    secret: string | null,
  ): Promise<{ status: number; account: RemoteAccount | null }> {
    const { status, payload } = await this.transport.execute(
      {
        url: `${this.base()}/api/v3/users/me`,
        method: 'GET',
        headers: authHeaders(secret),
      },
      openProjectAccountPayloadSchema,
    );
    return { status, account: parseCurrentAccountResult(payload) };
  }

  async fetchTimeLogsPage(
    input: OpenProjectFetchTimeLogsPageInput,
    secret: string | null,
  ): Promise<OpenProjectTimeLogsPageResult> {
    return this.executeTimeLogsPage(
      input.nextPageUrl,
      this.buildTimeLogsQuery(input).toString(),
      secret,
    );
  }

  async fetchTimeLogsRangePage(
    input: OpenProjectFetchTimeLogsRangePageInput,
    secret: string | null,
  ): Promise<OpenProjectTimeLogsPageResult> {
    return this.executeTimeLogsPage(
      input.nextPageUrl,
      this.buildTimeLogsRangeQuery(input).toString(),
      secret,
    );
  }

  async createTimeEntry(
    input: OpenProjectCreateTimeEntryInput,
    secret: string | null,
  ): Promise<{ status: number; result: { remoteLogId: string } | null }> {
    const { status, payload } = await this.transport.execute(
      {
        url: `${this.base()}/api/v3/time_entries`,
        method: 'POST',
        headers: authHeaders(secret),
        body: input.comment
          ? {
              spentOn: input.spentOn,
              hours: formatOpenProjectDuration(input.durationSeconds),
              comment: { raw: input.comment },
              _links: {
                entity: {
                  href: `/api/v3/work_packages/${encodeURIComponent(input.remoteIssueId)}`,
                },
                activity: {
                  href: `/api/v3/time_entries/activities/${encodeURIComponent(input.activityId)}`,
                },
              },
            }
          : {
              spentOn: input.spentOn,
              hours: formatOpenProjectDuration(input.durationSeconds),
              _links: {
                entity: {
                  href: `/api/v3/work_packages/${encodeURIComponent(input.remoteIssueId)}`,
                },
                activity: {
                  href: `/api/v3/time_entries/activities/${encodeURIComponent(input.activityId)}`,
                },
              },
            },
      },
      openProjectTimeEntryElementSchema,
    );
    return { status, result: parseCreateTimeEntryResult(payload) };
  }

  async deleteTimeEntry(remoteLogId: string, secret: string | null): Promise<{ status: number }> {
    const { status } = await this.transport.execute(
      {
        url: `${this.base()}/api/v3/time_entries/${encodeURIComponent(remoteLogId)}`,
        method: 'DELETE',
        headers: authHeaders(secret),
      },
      z.unknown(),
    );
    return { status };
  }

  private base(): string {
    return normalizeBaseUrl(this.baseUrl);
  }

  /** Tracker-wide or project-scoped work-packages path, per `scope`. */
  private workPackagesPath(scope: RemoteIssueScope | undefined): string {
    return scope
      ? `/api/v3/projects/${encodeURIComponent(scope.remoteProjectId)}/work_packages`
      : '/api/v3/work_packages';
  }

  private async executeTimeLogsPage(
    nextPageUrl: string | undefined,
    query: string,
    secret: string | null,
  ): Promise<OpenProjectTimeLogsPageResult> {
    const request = nextPageUrl
      ? { url: nextPageUrl, method: 'GET' as const, headers: authHeaders(secret) }
      : {
          url: `${this.base()}/api/v3/time_entries?${query}`,
          method: 'GET' as const,
          headers: authHeaders(secret),
        };
    const { status, payload } = await this.transport.execute(
      request,
      openProjectTimeEntryCollectionSchema,
    );
    const parsed = parseTimeLogsPage(payload);
    return { status, logs: parsed.logs, nextPageUrl: parsed.nextPageUrl };
  }

  private buildTimeLogsQuery(input: OpenProjectFetchTimeLogsPageInput): URLSearchParams {
    const filters: Array<Record<string, { operator: string; values: Array<string> }>> = [
      { spent_on: { operator: '=d', values: [input.spentOn] } },
      // OpenProject 14+ models time entries against a polymorphic entity.
      { entity_type: { operator: '=', values: ['WorkPackage'] } },
    ];
    if (input.workPackageIds.length > 0) {
      filters.push({ entity_id: { operator: '=', values: input.workPackageIds } });
    }
    // Prefer an explicit account id; fall back to OpenProject's `me` sentinel.
    filters.push({ user_id: { operator: '=', values: [input.userId ?? 'me'] } });

    return new URLSearchParams({
      filters: JSON.stringify(filters),
      pageSize: String(input.pageSize ?? 100),
    });
  }

  private buildTimeLogsRangeQuery(input: OpenProjectFetchTimeLogsRangePageInput): URLSearchParams {
    const filters: Array<Record<string, { operator: string; values: Array<string> }>> = [
      { spent_on: { operator: '<>d', values: [input.from, input.to] } },
      { entity_type: { operator: '=', values: ['WorkPackage'] } },
      { user_id: { operator: '=', values: [input.userId ?? 'me'] } },
    ];
    return new URLSearchParams({
      filters: JSON.stringify(filters),
      pageSize: String(input.pageSize ?? 100),
    });
  }
}

/**
 * Parses an OpenProject HAL+JSON work-packages collection response into a
 * bounded, adapter-neutral result list. Malformed/unexpected payload shapes
 * (missing `_embedded`, non-array `elements`, missing `id`/`subject`) are
 * handled by skipping the offending element rather than throwing.
 */
function parseTitleSearchResults(
  payload: OpenProjectCollectionPayload | null,
): Array<RemoteIssueSearchResult> {
  const elements = payload?._embedded?.elements;
  if (!elements) {
    return [];
  }

  const results: Array<RemoteIssueSearchResult> = [];
  for (const element of elements) {
    if (results.length >= OPENPROJECT_TITLE_SEARCH_MAX_RESULTS) {
      break;
    }
    if (
      element.id === null ||
      element.id === undefined ||
      element.subject === null ||
      element.subject === undefined
    ) {
      continue;
    }
    results.push(toSearchResult(element));
  }

  return results;
}

/**
 * Parses an OpenProject single work-package response for an exact-ID
 * lookup. Returns `null` when `httpStatus` indicates a 404 (not found)
 * instead of throwing. Regardless of the work package's own OpenProject
 * `status` field, a resolvable payload is always returned.
 */
function parseIssueByIdResult(
  payload: OpenProjectWorkPackageElement | null,
  httpStatus: number,
): RemoteIssueSearchResult | null {
  if (httpStatus === 404) {
    return null;
  }

  const element = payload;
  if (
    element?.id === null ||
    element?.id === undefined ||
    element.subject === null ||
    element.subject === undefined
  ) {
    return null;
  }

  return toSearchResult(element);
}

function remoteProjectTitleFromWorkPackage(
  element: OpenProjectWorkPackageElement,
): string | undefined {
  const title = element._links?.project?.title;
  if (title === null || title === undefined) {
    return undefined;
  }
  const trimmed = title.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function toSearchResult(element: OpenProjectWorkPackageElement): RemoteIssueSearchResult {
  const remoteProjectTitle = remoteProjectTitleFromWorkPackage(element);
  const result: RemoteIssueSearchResult = {
    remoteIssueId: String(element.id),
    title: String(element.subject),
  };
  if (remoteProjectTitle) {
    result.remoteProjectTitle = remoteProjectTitle;
  }
  return result;
}

/**
 * Parses an OpenProject project-scoped time-entry form response into the
 * `activity` field's adapter-neutral allowed-value options. Malformed/
 * unexpected shapes (missing `schema`/`activity`, missing
 * `_embedded.allowedValues`, non-array values, elements missing `id`/`name`)
 * are handled by skipping rather than throwing.
 */
function parseTimeEntryActivitiesResults(
  payload: OpenProjectTimeEntryFormPayload | null,
): Array<RemoteFieldOption> {
  const activity = payload?._embedded?.schema?.activity;
  const allowedValues = activity?._embedded?.allowedValues;
  if (!allowedValues) {
    return [];
  }

  const options: Array<RemoteFieldOption> = [];
  for (const value of allowedValues) {
    if (
      value.id === null ||
      value.id === undefined ||
      value.name === null ||
      value.name === undefined
    ) {
      continue;
    }
    options.push({ id: String(value.id), name: value.name });
  }

  return options;
}

/**
 * Parses `/api/v3/users/me` into an adapter-neutral account identity.
 * Returns `null` for malformed payloads.
 */
function parseCurrentAccountResult(
  payload: OpenProjectAccountPayload | null,
): RemoteAccount | null {
  const row = payload;
  if (row?.id === null || row?.id === undefined || row.name === null || row.name === undefined) {
    return null;
  }
  return { id: String(row.id), name: row.name };
}

/**
 * Parses one page of OpenProject time entries into adapter-neutral logs and
 * the optional next-page URL. Malformed elements are skipped.
 */
type OpenProjectTimeLogsPage = {
  logs: Array<OpenProjectTimeLogEntry>;
  nextPageUrl: string | null;
};

function parseTimeLogsPage(
  payload: OpenProjectTimeEntryCollection | null,
): OpenProjectTimeLogsPage {
  const collection = payload;
  const elements = collection?._embedded?.elements;
  const logs: Array<OpenProjectTimeLogEntry> = [];

  if (elements) {
    for (const element of elements) {
      const remoteLogId = coerceRemoteId(element.id) ?? hrefId(element._links?.self?.href);
      const remoteIssueId =
        hrefId(element._links?.entity?.href) ?? hrefId(element._links?.workPackage?.href);
      const spentOn = element.spentOn ?? null;
      const durationSeconds = parseOpenProjectDuration(element.hours);
      if (
        !remoteLogId ||
        !remoteIssueId ||
        !spentOn ||
        durationSeconds === null ||
        durationSeconds === undefined
      ) {
        continue;
      }

      const entry: OpenProjectTimeLogEntry = {
        remoteLogId,
        remoteIssueId,
        spentOn,
        durationSeconds,
        activityId: hrefId(element._links?.activity?.href),
        activityName: element._links?.activity?.title ?? null,
        comment: timeEntryComment(element.comment),
        remoteUserId: hrefId(element._links?.user?.href),
        remoteIssueTitle:
          element._links?.entity?.title || element._links?.workPackage?.title || null,
      };
      const remoteProjectId = hrefId(element._links?.project?.href);
      if (remoteProjectId) {
        entry.remoteProjectId = remoteProjectId;
      }
      const remoteProjectTitle = element._links?.project?.title;
      if (remoteProjectTitle) {
        entry.remoteProjectTitle = remoteProjectTitle;
      }

      logs.push(entry);
    }
  }

  const nextHref = collection?._links?.next?.href;
  return {
    logs,
    nextPageUrl: nextHref && nextHref.length > 0 ? nextHref : null,
  };
}

function timeEntryComment(comment: OpenProjectTimeEntryElement['comment']): string | null {
  if (comment === null || comment === undefined) {
    return null;
  }
  if (comment instanceof Object) {
    return comment.raw ?? null;
  }
  return comment;
}

/**
 * Parses a create-time-entry response into the remote log id. Returns `null`
 * when the payload is malformed.
 */
function parseCreateTimeEntryResult(
  payload: OpenProjectTimeEntryElement | null,
): { remoteLogId: string } | null {
  const row = payload;
  if (!row) {
    return null;
  }
  const fromId = coerceRemoteId(row.id);
  if (fromId) {
    return { remoteLogId: fromId };
  }
  const fromSelf = hrefId(row._links?.self?.href);
  return fromSelf ? { remoteLogId: fromSelf } : null;
}

/**
 * Parses one page of the OpenProject project catalog into adapter-neutral
 * entries and the reported total. Malformed elements are skipped.
 */
type OpenProjectProjectsPage = {
  projects: Array<RemoteProjectDto>;
  total: number;
};

function parseProjectsCollection(
  payload: OpenProjectProjectsCollectionPayload | null,
): OpenProjectProjectsPage {
  const elements = payload?._embedded?.elements;
  const projects: Array<RemoteProjectDto> = [];

  if (elements) {
    for (const element of elements) {
      if (
        element.id === null ||
        element.id === undefined ||
        element.name === null ||
        element.name === undefined
      ) {
        continue;
      }
      const dto: RemoteProjectDto = { remoteProjectId: String(element.id), title: element.name };
      const parentId = hrefId(element._links?.parent?.href);
      if (parentId) {
        dto.parentId = parentId;
      }
      projects.push(dto);
    }
  }

  const total =
    payload?.total !== null && payload?.total !== undefined && Number.isFinite(payload.total)
      ? payload.total
      : projects.length;

  return { projects, total };
}
