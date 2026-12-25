import {
  EXTENSION_ERROR_MESSAGE_KEYS,
  EXTENSION_OPERATION_NAMES,
  EXTENSION_RESOURCE_LIMITS,
  ExtensionProtocolError,
  parseHandshakeRequest,
  parseOperationRequest,
  parseSuggestDestinationRequest,
  parseMatchedOperationResult,
  reconstructProtocolError,
  serializeAdapterError,
  serializeProtocolError,
} from '@osi/time-tracker-extension-protocol';
import type {
  HandshakeResult,
  OperationFailure,
  OperationRequest,
  OperationResult,
  SafeWireError,
  SuggestDestinationResult,
} from '@osi/time-tracker-extension-protocol';
import { RemoteAdapterError } from '@osi/time-tracker-remote-trackers/contracts';
import type {
  JsonValue,
  RemoteTrackerAdapter,
  TrackerSystemType,
  Transport,
} from '@osi/time-tracker-remote-trackers/contracts';
import type { ActivityStore } from '../activity/activity-store.js';
import type { ApprovalService, DestinationApproval } from '../approvals/approvals.js';
import { CanonicalizationError } from '../security/canonicalize.js';
import type { SuggestionService } from '../suggestions/suggestions.js';
import { createProviderAdapter } from '../providers.js';
import { createGuardedTransport } from '../transport/guarded-transport.js';
import { documentKey, isTrustedDocumentSender } from './sender.js';
import type { RuntimeSender } from './sender.js';

export type CreateProviderAdapter = (
  provider: TrackerSystemType,
  transport: Transport,
  baseUrl: string,
  secret: string,
) => RemoteTrackerAdapter;

const inFlightByDocument = new Map<string, number>();

const permissionError: SafeWireError = {
  kind: 'permission',
  messageKey: EXTENSION_ERROR_MESSAGE_KEYS.originUnapproved,
};

function toWireError(
  error: RemoteAdapterError | ExtensionProtocolError | CanonicalizationError,
): SafeWireError {
  if (error instanceof RemoteAdapterError) {
    return serializeAdapterError(error);
  }
  if (error instanceof ExtensionProtocolError) {
    return serializeProtocolError(error);
  }
  if (error.messageKey === 'error.extensionPermissionRequired') {
    return { kind: 'permission', messageKey: error.messageKey };
  }
  if (error.messageKey === 'error.extensionOriginUnapproved') {
    return { kind: 'permission', messageKey: error.messageKey };
  }
  return { kind: 'permission', messageKey: 'error.extensionDestinationUnapproved' };
}

function failure(request: OperationRequest, error: SafeWireError): OperationFailure {
  return {
    type: 'operation-result',
    requestId: request.requestId,
    operation: request.operation,
    ok: false,
    error,
  };
}

async function executeOperation(
  adapter: RemoteTrackerAdapter,
  request: OperationRequest,
): Promise<OperationResult> {
  switch (request.operation) {
    case 'searchIssues': {
      const result = await adapter.searchIssues(request.input.query, request.input.scope);
      return {
        type: 'operation-result',
        requestId: request.requestId,
        operation: 'searchIssues',
        ok: true,
        result,
      };
    }
    case 'getIssueById': {
      const result = await adapter.getIssueById(request.input.remoteIssueId, request.input.scope);
      return {
        type: 'operation-result',
        requestId: request.requestId,
        operation: 'getIssueById',
        ok: true,
        result,
      };
    }
    case 'listProjects': {
      const result = await adapter.listProjects();
      return {
        type: 'operation-result',
        requestId: request.requestId,
        operation: 'listProjects',
        ok: true,
        result,
      };
    }
    case 'getActivityOptions': {
      const result = await adapter.getActivityOptions(request.input);
      return {
        type: 'operation-result',
        requestId: request.requestId,
        operation: 'getActivityOptions',
        ok: true,
        result,
      };
    }
    case 'getCurrentAccount': {
      const result = await adapter.getCurrentAccount();
      return {
        type: 'operation-result',
        requestId: request.requestId,
        operation: 'getCurrentAccount',
        ok: true,
        result,
      };
    }
    case 'fetchTimeLogs': {
      const result = await adapter.fetchTimeLogs(request.input);
      return {
        type: 'operation-result',
        requestId: request.requestId,
        operation: 'fetchTimeLogs',
        ok: true,
        result,
      };
    }
    case 'fetchTimeLogsInRange': {
      const result = await adapter.fetchTimeLogsInRange(request.input);
      return {
        type: 'operation-result',
        requestId: request.requestId,
        operation: 'fetchTimeLogsInRange',
        ok: true,
        result,
      };
    }
    case 'createTimeEntry': {
      const result = await adapter.createTimeEntry(request.input);
      return {
        type: 'operation-result',
        requestId: request.requestId,
        operation: 'createTimeEntry',
        ok: true,
        result,
      };
    }
    case 'deleteTimeEntry': {
      const result = await adapter.deleteTimeEntry(request.input);
      return {
        type: 'operation-result',
        requestId: request.requestId,
        operation: 'deleteTimeEntry',
        ok: true,
        result,
      };
    }
    default: {
      const _exhaustive: never = request;
      return _exhaustive;
    }
  }
}

async function approvedOrigins(approvals: ApprovalService): Promise<Array<string>> {
  const listed = await approvals.list();
  return listed.websites.map((item) => item.origin);
}

/**
 * Queues a tracker destination suggested by an approved website. The website is the
 * verified sender origin, never a message field, and nothing here contacts the tracker.
 */
export async function handleSuggestion(options: {
  sender: RuntimeSender;
  expectedExtensionId: string;
  value: JsonValue;
  approvals: ApprovalService;
  suggestions: SuggestionService;
}): Promise<SuggestDestinationResult | SafeWireError> {
  const parsed = parseSuggestDestinationRequest(options.value);
  if (!parsed.success) {
    return parsed.error;
  }
  const request = parsed.data;
  const rejected = (error: SafeWireError): SuggestDestinationResult => ({
    type: 'suggest-destination-result',
    requestId: request.requestId,
    ok: false,
    error,
  });
  const origins = await approvedOrigins(options.approvals);
  const senderOrigin = options.sender.origin;
  if (
    !senderOrigin ||
    !isTrustedDocumentSender(options.sender, options.expectedExtensionId, origins)
  ) {
    return rejected(permissionError);
  }
  try {
    const status = await options.suggestions.suggest(
      senderOrigin,
      request.provider,
      request.baseUrl,
    );
    return { type: 'suggest-destination-result', requestId: request.requestId, ok: true, status };
  } catch (err) {
    if (err instanceof ExtensionProtocolError) {
      return rejected(serializeProtocolError(err));
    }
    if (
      err instanceof CanonicalizationError &&
      err.messageKey === EXTENSION_ERROR_MESSAGE_KEYS.originUnapproved
    ) {
      return rejected(permissionError);
    }
    return rejected({ kind: 'malformed', messageKey: EXTENSION_ERROR_MESSAGE_KEYS.malformed });
  }
}

export async function handleHandshake(options: {
  sender: RuntimeSender;
  expectedExtensionId: string;
  value: JsonValue;
  approvals: ApprovalService;
  onAuthorized?: (approval: DestinationApproval) => void;
}): Promise<HandshakeResult | SafeWireError> {
  const parsed = parseHandshakeRequest(options.value);
  if (!parsed.success) {
    return parsed.error;
  }
  const origins = await approvedOrigins(options.approvals);
  if (!isTrustedDocumentSender(options.sender, options.expectedExtensionId, origins)) {
    return permissionError;
  }
  const senderOrigin = options.sender.origin;
  if (!senderOrigin) {
    return permissionError;
  }
  let destinationApproved: boolean | undefined;
  if (parsed.data.destination) {
    try {
      const approval = await options.approvals.authorizedDestination(
        senderOrigin,
        parsed.data.destination.provider,
        parsed.data.destination.baseUrl,
      );
      options.onAuthorized?.(approval);
      destinationApproved = true;
    } catch {
      destinationApproved = false;
    }
  }
  return {
    type: 'handshake-result',
    protocolVersion: parsed.data.protocolVersion,
    supportedOperations: [...EXTENSION_OPERATION_NAMES],
    destinationApproved,
  };
}

export interface HandleOperationOptions {
  sender: RuntimeSender;
  expectedExtensionId: string;
  value: JsonValue;
  approvals: ApprovalService;
  onAuthorized?: (approval: DestinationApproval) => void;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  createAdapter?: CreateProviderAdapter;
  operationTimeoutMs?: number;
  /** Receives the outcome of every operation that reached an approved destination. */
  activity?: ActivityStore;
}

/**
 * Validates, authorizes and executes one tracker operation. Once a destination is authorized, its
 * outcome is recorded as that destination's latest activity; requests rejected before
 * authorization leave no record.
 */
export async function handleOperation(
  options: HandleOperationOptions,
): Promise<OperationResult | SafeWireError> {
  const progress: DispatchProgress = { timedOut: false };
  const result = await dispatchOperation(options, progress);
  if (progress.authorized && options.activity && 'ok' in result) {
    // Providers report a network timeout as a generic adapter failure; the extension knows
    // its own operation deadline fired, so the activity names it.
    const outcome = result.ok ? 'ok' : progress.timedOut ? 'timeout' : result.error.kind;
    await options.activity
      .record(progress.authorized, {
        at: new Date().toISOString(),
        operation: result.operation,
        outcome,
      })
      .catch(() => {
        // Activity is diagnostic only; losing a record must not change the operation result.
      });
  }
  return result;
}

/** What `dispatchOperation` learned on the way, for recording activity after it settles. */
interface DispatchProgress {
  authorized?: DestinationApproval;
  timedOut: boolean;
}

async function dispatchOperation(
  options: HandleOperationOptions,
  progress: DispatchProgress,
): Promise<OperationResult | SafeWireError> {
  const parsed = parseOperationRequest(options.value);
  if (!parsed.success) {
    return parsed.error;
  }
  const request = parsed.data;
  const origins = await approvedOrigins(options.approvals);
  if (!isTrustedDocumentSender(options.sender, options.expectedExtensionId, origins)) {
    return failure(request, permissionError);
  }
  const senderOrigin = options.sender.origin;
  if (!senderOrigin) {
    return failure(request, permissionError);
  }

  const key = documentKey(options.sender);
  const current = inFlightByDocument.get(key) ?? 0;
  if (current >= EXTENSION_RESOURCE_LIMITS.maxInFlightOperationsPerDocument) {
    return failure(request, {
      kind: 'limit',
      messageKey: EXTENSION_ERROR_MESSAGE_KEYS.limit,
    });
  }
  inFlightByDocument.set(key, current + 1);
  const controller = new AbortController();
  const timeout = AbortSignal.timeout(
    options.operationTimeoutMs ?? EXTENSION_RESOURCE_LIMITS.operationTimeoutMs,
  );
  const combined = AbortSignal.any(
    options.signal ? [options.signal, controller.signal, timeout] : [controller.signal, timeout],
  );
  let unregister: (() => void) | undefined;
  let writeDispatched = false;
  try {
    const approval = await options.approvals.authorizedDestination(
      senderOrigin,
      request.provider,
      request.baseUrl,
    );
    progress.authorized = approval;
    options.onAuthorized?.(approval);
    unregister = options.approvals.registerInFlight(approval, {
      abort: () => controller.abort(),
    });
    const transport = createGuardedTransport({
      approval,
      approvals: options.approvals,
      fetchImpl: options.fetchImpl,
      signal: combined,
      onWriteOutcome: (outcome) => {
        writeDispatched = outcome === 'dispatched';
      },
    });
    const adapter = (options.createAdapter ?? createProviderAdapter)(
      request.provider,
      transport,
      request.baseUrl,
      request.secret,
    );
    const result = await executeOperation(adapter, request);
    const validated = parseMatchedOperationResult(request.operation, result);
    if (!validated.success) {
      throw reconstructProtocolError(validated.error);
    }
    return validated.data;
  } catch (err) {
    // Provider error mapping loses transport details. Retain dispatch state outside
    // the adapter until a validated success or definite rejection is available.
    if (request.operation === 'createTimeEntry' && writeDispatched) {
      return failure(request, {
        kind: 'unknown-create',
        messageKey: EXTENSION_ERROR_MESSAGE_KEYS.unknownCreate,
      });
    }
    if (
      err instanceof RemoteAdapterError ||
      err instanceof ExtensionProtocolError ||
      err instanceof CanonicalizationError
    ) {
      return failure(request, toWireError(err));
    }
    return failure(request, {
      kind: 'malformed',
      messageKey: EXTENSION_ERROR_MESSAGE_KEYS.malformed,
    });
  } finally {
    progress.timedOut = timeout.aborted;
    unregister?.();
    const remaining = (inFlightByDocument.get(key) ?? 1) - 1;
    if (remaining <= 0) {
      inFlightByDocument.delete(key);
    } else {
      inFlightByDocument.set(key, remaining);
    }
  }
}

export function resetDispatchState(): void {
  inFlightByDocument.clear();
}
