import type { Page } from 'playwright-core';
import {
  EXTENSION_PROTOCOL_VERSION,
  EXTENSION_RESOURCE_LIMITS,
} from '@osi/time-tracker-extension-protocol';

const CHANNEL = 'osi-extension-protocol';
const PROTOCOL_VERSION = EXTENSION_PROTOCOL_VERSION;
const SUPPORTED_OPERATIONS = [
  'searchIssues',
  'getIssueById',
  'listProjects',
  'getActivityOptions',
  'getCurrentAccount',
  'fetchTimeLogs',
  'fetchTimeLogsInRange',
  'createTimeEntry',
  'deleteTimeEntry',
] as const;

export interface FakeExtensionState {
  creates: number;
  seenSecrets: Array<string>;
  /** Highest number of operations this fake ever had open at once. */
  maxConcurrent: number;
  /** Requests this fake rejected with the extension's own in-flight limit. */
  limitErrors: number;
}

declare global {
  interface Window {
    __osiFakeExtension?: FakeExtensionState;
  }
}

const DEFAULT_STATE: FakeExtensionState = {
  creates: 0,
  seenSecrets: [],
  maxConcurrent: 0,
  limitErrors: 0,
};

/**
 * Page-side protocol stub that rejects every handshake as unavailable.
 * Used for web UI journeys that must not wait for the 130s operation deadline.
 */
export async function installUnavailableExtension(page: Page): Promise<void> {
  await page.addInitScript(
    ({ channel }) => {
      window.addEventListener('message', (event) => {
        if (event.source !== window) {
          return;
        }
        // SAFETY: the page bridge posts `{ channel, type: 'connect' }` on this channel.
        const data = event.data as { channel?: string; type?: string };
        if (data.channel !== channel || data.type !== 'connect') {
          return;
        }
        const port = event.ports[0];
        if (!port) {
          return;
        }
        port.start();
        port.addEventListener('message', (message) => {
          // SAFETY: handshake requests are `{ type: 'handshake' }`.
          const payload = message.data as { type?: string };
          if (payload.type === 'handshake') {
            port.postMessage({
              kind: 'unavailable',
              messageKey: 'error.extensionUnavailable',
            });
          }
        });
      });
    },
    { channel: CHANNEL },
  );
}

/**
 * Page-side protocol stub that completes handshake, serves read operations,
 * POSTs a create to the tracker, then returns unknown-create instead of the id.
 */
export async function installLostCreateExtension(page: Page): Promise<void> {
  await page.addInitScript(
    ({ channel, protocolVersion, operations }) => {
      window.__osiFakeExtension = {
        creates: 0,
        seenSecrets: [],
        maxConcurrent: 0,
        limitErrors: 0,
      };
      window.addEventListener('message', (event) => {
        if (event.source !== window) {
          return;
        }
        // SAFETY: the page bridge posts `{ channel, type: 'connect' }` on this channel.
        const data = event.data as { channel?: string; type?: string };
        if (data.channel !== channel || data.type !== 'connect') {
          return;
        }
        const port = event.ports[0];
        if (!port) {
          return;
        }
        port.start();
        port.addEventListener('message', (message) => {
          // SAFETY: protocol envelopes are JSON objects with type/operation fields.
          const payload = message.data as {
            type?: string;
            requestId?: string;
            operation?: string;
            baseUrl?: string;
            secret?: string;
          };
          void handlePortMessage(port, payload);
        });
      });

      function succeed(
        port: MessagePort,
        requestId: string,
        operation: string,
        result:
          | Array<{ id: string; name: string }>
          | { id: string; name: string }
          | { status: string }
          | Array<{ remoteProjectId: string; title: string }>
          | null,
      ) {
        port.postMessage({ type: 'operation-result', requestId, operation, ok: true, result });
      }

      async function handlePortMessage(
        port: MessagePort,
        payload: {
          type?: string;
          requestId?: string;
          operation?: string;
          baseUrl?: string;
          secret?: string;
        },
      ): Promise<void> {
        const requestId = payload.requestId;
        const operation = payload.operation;
        const baseUrl = payload.baseUrl;
        const secret = payload.secret;
        if (payload.type === 'handshake') {
          port.postMessage({
            type: 'handshake-result',
            protocolVersion,
            supportedOperations: operations,
            destinationApproved: true,
          });
          return;
        }
        if (payload.type !== 'operation' || !requestId || !operation) {
          return;
        }
        if (secret) {
          window.__osiFakeExtension?.seenSecrets.push(secret);
        }
        if (operation === 'getActivityOptions') {
          succeed(port, requestId, operation, [{ id: '1', name: 'Development' }]);
          return;
        }
        if (operation === 'getCurrentAccount') {
          succeed(port, requestId, operation, { id: '7', name: 'Ada' });
          return;
        }
        if (
          operation === 'fetchTimeLogs' ||
          operation === 'fetchTimeLogsInRange' ||
          operation === 'searchIssues'
        ) {
          succeed(port, requestId, operation, []);
          return;
        }
        if (operation === 'getIssueById') {
          succeed(port, requestId, operation, null);
          return;
        }
        if (operation === 'listProjects') {
          succeed(port, requestId, operation, []);
          return;
        }
        if (operation === 'deleteTimeEntry') {
          succeed(port, requestId, operation, { status: 'deleted' });
          return;
        }
        if (operation === 'createTimeEntry') {
          const state = window.__osiFakeExtension;
          if (state) {
            state.creates += 1;
          }
          if (baseUrl) {
            await fetch(`${baseUrl.replace(/\/+$/, '')}/api/v3/time_entries`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ hours: 0.5 }),
            }).catch(() => undefined);
          }
          port.postMessage({
            type: 'operation-result',
            requestId,
            operation,
            ok: false,
            error: {
              kind: 'unknown-create',
              messageKey: 'error.extensionUnknownCreate',
            },
          });
        }
      }
    },
    { channel: CHANNEL, protocolVersion: PROTOCOL_VERSION, operations: [...SUPPORTED_OPERATIONS] },
  );
}

export async function readFakeExtensionState(page: Page): Promise<FakeExtensionState> {
  return page.evaluate((fallback) => window.__osiFakeExtension ?? fallback, DEFAULT_STATE);
}

/** Fixture shape for a fake `RemoteTimeLogDto`, including the optional remote project and issue title fields. */
export interface FakeRemoteTimeLog {
  remoteLogId: string;
  remoteIssueId: string;
  spentOn: string;
  durationSeconds: number;
  activityId?: string | null;
  activityName?: string | null;
  comment?: string | null;
  remoteUserId?: string | null;
  remoteProjectId?: string;
  remoteProjectTitle?: string;
  /** Required by the bridge schema; `null` when the issue is not disclosed. */
  remoteIssueTitle: string | null;
}

export interface InstallExtensionOptions {
  /** Neutral activity options returned for `getActivityOptions` (default: one). */
  activities?: Array<{ id: string; name: string }>;
  /** In-flight cap this fake enforces, mirroring the real worker's limit. */
  limit?: number;
  /** Milliseconds an operation stays "open" before replying, so a burst genuinely overlaps. */
  responseDelayMs?: number;
  /** Logs returned for every `fetchTimeLogs` (same-day) call (default: none). */
  timeLogs?: Array<FakeRemoteTimeLog>;
  /** Logs returned for every `fetchTimeLogsInRange` call (default: none). */
  timeLogsInRange?: Array<FakeRemoteTimeLog>;
  /** Remote project catalog returned for `listProjects` (default: none). */
  projects?: Array<{ remoteProjectId: string; title: string; parentId?: string }>;
}

/**
 * Full page-side protocol stub used to exercise the in-flight bound: unconditionally
 * approves the destination, serves every read operation and creates, and
 * enforces the same per-document in-flight cap the real extension worker
 * does, rejecting the overflow with the `limit` wire
 * error rather than queueing it. Every served operation is counted by name,
 * and the highest concurrent count observed is tracked, so a caller can
 * assert both "nothing hit the limit" and "no more calls than expected".
 */
export async function installExtension(
  page: Page,
  options: InstallExtensionOptions = {},
): Promise<void> {
  await page.addInitScript(
    ({
      channel,
      protocolVersion,
      operations,
      activities,
      limit,
      responseDelayMs,
      timeLogs,
      timeLogsInRange,
      projects,
    }) => {
      window.__osiFakeExtension = {
        creates: 0,
        seenSecrets: [],
        maxConcurrent: 0,
        limitErrors: 0,
      };
      let active = 0;

      window.addEventListener('message', (event) => {
        if (event.source !== window) {
          return;
        }
        // SAFETY: the page bridge posts `{ channel, type: 'connect' }` on this channel.
        const data = event.data as { channel?: string; type?: string };
        if (data.channel !== channel || data.type !== 'connect') {
          return;
        }
        const port = event.ports[0];
        if (!port) {
          return;
        }
        port.start();
        port.addEventListener('message', (message) => {
          // SAFETY: protocol envelopes are JSON objects with type/operation fields.
          const payload = message.data as {
            type?: string;
            requestId?: string;
            operation?: string;
            baseUrl?: string;
            secret?: string;
          };
          void handlePortMessage(port, payload);
        });
      });

      function succeed(
        port: MessagePort,
        requestId: string,
        operation: string,
        result:
          | Array<{ id: string; name: string }>
          | { id: string; name: string }
          | { status: string }
          | { remoteLogId: string }
          | Array<FakeRemoteTimeLog>
          | Array<{ remoteProjectId: string; title: string; parentId?: string }>
          | null,
      ) {
        port.postMessage({ type: 'operation-result', requestId, operation, ok: true, result });
      }

      function respond(port: MessagePort, requestId: string, operation: string) {
        const state = window.__osiFakeExtension!;
        switch (operation) {
          case 'getActivityOptions':
            succeed(port, requestId, operation, activities);
            return;
          case 'getCurrentAccount':
            succeed(port, requestId, operation, { id: '7', name: 'Ada' });
            return;
          case 'fetchTimeLogs':
            succeed(port, requestId, operation, timeLogs);
            return;
          case 'fetchTimeLogsInRange':
            succeed(port, requestId, operation, timeLogsInRange);
            return;
          case 'listProjects':
            succeed(port, requestId, operation, projects);
            return;
          case 'searchIssues':
            succeed(port, requestId, operation, []);
            return;
          case 'getIssueById':
            succeed(port, requestId, operation, null);
            return;
          case 'deleteTimeEntry':
            succeed(port, requestId, operation, { status: 'deleted' });
            return;
          case 'createTimeEntry':
            state.creates += 1;
            succeed(port, requestId, operation, { remoteLogId: `fake-${state.creates}` });
            return;
          default:
            return;
        }
      }

      async function handlePortMessage(
        port: MessagePort,
        payload: {
          type?: string;
          requestId?: string;
          operation?: string;
          baseUrl?: string;
          secret?: string;
        },
      ): Promise<void> {
        const requestId = payload.requestId;
        const operation = payload.operation;
        const secret = payload.secret;
        if (payload.type === 'handshake') {
          port.postMessage({
            type: 'handshake-result',
            protocolVersion,
            supportedOperations: operations,
            destinationApproved: true,
          });
          return;
        }
        if (payload.type !== 'operation' || !requestId || !operation) {
          return;
        }

        const state = window.__osiFakeExtension!;
        // Mirror the worker's own check-then-admit ordering exactly.
        if (active >= limit) {
          state.limitErrors += 1;
          port.postMessage({
            type: 'operation-result',
            requestId,
            operation,
            ok: false,
            error: { kind: 'limit', messageKey: 'error.extensionLimitExceeded' },
          });
          return;
        }
        active += 1;
        state.maxConcurrent = Math.max(state.maxConcurrent, active);
        if (secret) {
          state.seenSecrets.push(secret);
        }
        try {
          if (responseDelayMs > 0) {
            await new Promise((resolve) => {
              setTimeout(resolve, responseDelayMs);
            });
          }
          respond(port, requestId, operation);
        } finally {
          active -= 1;
        }
      }
    },
    {
      channel: CHANNEL,
      protocolVersion: PROTOCOL_VERSION,
      operations: [...SUPPORTED_OPERATIONS],
      activities: options.activities ?? [{ id: '1', name: 'Development' }],
      limit: options.limit ?? EXTENSION_RESOURCE_LIMITS.maxInFlightOperationsPerDocument,
      responseDelayMs: options.responseDelayMs ?? 20,
      timeLogs: options.timeLogs ?? [],
      timeLogsInRange: options.timeLogsInRange ?? [],
      projects: options.projects ?? [],
    },
  );
}

declare global {
  interface Window {
    /** Destination suggestions the fake extension received, in order. */
    __osiFakeSuggestions?: Array<{ provider: string; baseUrl: string }>;
  }
}

/** Handshake reply of the suggesting stub; types only, so it survives init-script serialization. */
interface FakeHandshakeResult {
  type: 'handshake-result';
  protocolVersion: number;
  supportedOperations: Array<string>;
  destinationApproved?: boolean;
}

/**
 * Page-side stub of an extension that has approved this website but no tracker destination yet,
 * and queues destination suggestions instead of approving them.
 */
export async function installSuggestingExtension(page: Page): Promise<void> {
  await page.addInitScript(
    ({ channel, protocolVersion, operations }) => {
      window.__osiFakeSuggestions = [];
      window.addEventListener('message', (event) => {
        if (event.source !== window) {
          return;
        }
        // SAFETY: the page bridge posts `{ channel, type: 'connect' }` on this channel.
        const data = event.data as { channel?: string; type?: string };
        if (data.channel !== channel || data.type !== 'connect') {
          return;
        }
        const port = event.ports[0];
        if (!port) {
          return;
        }
        port.start();
        port.addEventListener('message', (message) => {
          // SAFETY: protocol envelopes are JSON objects with these optional fields.
          const payload = message.data as {
            type?: string;
            requestId?: string;
            provider?: string;
            baseUrl?: string;
            destination?: unknown;
          };
          if (payload.type === 'handshake') {
            const result: FakeHandshakeResult = {
              type: 'handshake-result',
              protocolVersion,
              supportedOperations: operations,
            };
            // A destination handshake reports the tracker as not approved yet.
            if (payload.destination) {
              result.destinationApproved = false;
            }
            port.postMessage(result);
            return;
          }
          if (payload.type === 'suggest-destination' && payload.requestId) {
            window.__osiFakeSuggestions?.push({
              provider: payload.provider ?? '',
              baseUrl: payload.baseUrl ?? '',
            });
            port.postMessage({
              type: 'suggest-destination-result',
              requestId: payload.requestId,
              ok: true,
              status: 'queued',
            });
          }
        });
      });
    },
    { channel: CHANNEL, protocolVersion: PROTOCOL_VERSION, operations: [...SUPPORTED_OPERATIONS] },
  );
}
