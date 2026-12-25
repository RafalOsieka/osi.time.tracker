import {
  EXTENSION_RESOURCE_LIMITS,
  ExtensionProtocolError,
  EXTENSION_ERROR_MESSAGE_KEYS,
} from '@osi/time-tracker-extension-protocol';
import { UpstreamHttpError } from '@osi/time-tracker-remote-trackers/contracts';
import type {
  RemoteRequest,
  RemoteResponse,
  Transport,
} from '@osi/time-tracker-remote-trackers/contracts';
import type { ZodType } from 'zod';
import { destinationAllowsUrl } from '../approvals/approvals.js';
import type { ApprovalService, DestinationApproval } from '../approvals/approvals.js';
import { CanonicalizationError, canonicalizeRequestUrl } from '../security/canonicalize.js';

const ALLOWED_HEADERS = new Set(['accept', 'content-type', 'authorization', 'x-redmine-api-key']);

export interface GuardedTransportOptions {
  approval: DestinationApproval;
  approvals: ApprovalService;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  maxNetworkCalls?: number;
  maxResponseBytes?: number;
  timeoutMs?: number;
  onWriteOutcome?: (outcome: 'dispatched' | 'rejected') => void;
}

function assertAllowedHeaders(headers: Record<string, string> | undefined): void {
  if (!headers) {
    return;
  }
  for (const name of Object.keys(headers)) {
    if (!ALLOWED_HEADERS.has(name.toLowerCase())) {
      throw new CanonicalizationError('error.extensionDestinationUnapproved');
    }
  }
}

function mergeSignals(left?: AbortSignal, right?: AbortSignal): AbortSignal | undefined {
  if (!left) {
    return right;
  }
  if (!right) {
    return left;
  }
  return AbortSignal.any([left, right]);
}

async function readBoundedBody(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<string> {
  if (!response.body) {
    return '';
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    signal?.throwIfAborted();
    while (true) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) {
        return text + decoder.decode();
      }
      size += value.byteLength;
      if (size > maxBytes) {
        throw new ExtensionProtocolError('limit', EXTENSION_ERROR_MESSAGE_KEYS.limit);
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch (err) {
    cancel();
    throw err;
  } finally {
    signal?.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

/** Transport that refuses unapproved destinations, redirects, and oversized bodies. */
export function createGuardedTransport(options: GuardedTransportOptions): Transport {
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxNetworkCalls =
    options.maxNetworkCalls ?? EXTENSION_RESOURCE_LIMITS.maxNetworkCallsPerOperation;
  const maxResponseBytes =
    options.maxResponseBytes ?? EXTENSION_RESOURCE_LIMITS.maxResponseEnvelopeBytes;
  const timeoutMs = options.timeoutMs ?? EXTENSION_RESOURCE_LIMITS.networkRequestTimeoutMs;
  let networkCalls = 0;

  return {
    async execute<T>(request: RemoteRequest, schema: ZodType<T>): Promise<RemoteResponse<T>> {
      if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'DELETE') {
        throw new CanonicalizationError('error.extensionDestinationUnapproved');
      }
      const canonical = canonicalizeRequestUrl(request.url);
      if (!destinationAllowsUrl(options.approval, canonical)) {
        throw new CanonicalizationError('error.extensionDestinationUnapproved');
      }
      assertAllowedHeaders(request.headers);
      networkCalls += 1;
      if (networkCalls > maxNetworkCalls) {
        throw new ExtensionProtocolError('limit', EXTENSION_ERROR_MESSAGE_KEYS.limit);
      }

      const headers = new Headers({ Accept: 'application/json', ...request.headers });
      if (request.body !== undefined) {
        headers.set('Content-Type', 'application/json');
      }

      const timeout = AbortSignal.timeout(timeoutMs);
      const signal = mergeSignals(options.signal, timeout);
      await options.approvals.authorizedDestination(
        options.approval.websiteOrigin,
        options.approval.provider,
        `${options.approval.origin}${options.approval.basePath}`,
      );
      signal?.throwIfAborted();
      const body = request.body !== undefined ? JSON.stringify(request.body) : undefined;
      let response: Response;
      try {
        if (request.method === 'POST' || request.method === 'DELETE') {
          options.onWriteOutcome?.('dispatched');
        }
        response = await fetchImpl(request.url, {
          method: request.method,
          headers,
          body,
          redirect: 'error',
          credentials: 'omit',
          signal,
        });
      } catch {
        throw new UpstreamHttpError(0);
      }

      // A timeout or server failure can follow a committed write; ordinary client
      // rejections are definite even if their error body cannot be read.
      if (
        (request.method === 'POST' || request.method === 'DELETE') &&
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408
      ) {
        options.onWriteOutcome?.('rejected');
      }
      const text = await readBoundedBody(response, maxResponseBytes, signal);

      if (!response.ok && response.status !== 403 && response.status !== 404) {
        throw new UpstreamHttpError(response.status);
      }

      try {
        const parsed = schema.safeParse(JSON.parse(text));
        return { status: response.status, payload: parsed.success ? parsed.data : null };
      } catch {
        return { status: response.status, payload: null };
      }
    },
  };
}
