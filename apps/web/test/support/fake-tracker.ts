import {
  EXTENSION_ERROR_MESSAGE_KEYS,
  EXTENSION_OPERATION_NAMES,
  EXTENSION_PROTOCOL_VERSION,
  ExtensionProtocolError,
  operationRequestSchema,
} from '@osi/time-tracker-extension-protocol';
import type { ExtensionOperationName, HandshakeResult } from '@osi/time-tracker-extension-protocol';
import { mapTimeEntryDeleteFailure } from '@osi/time-tracker-remote-trackers/contracts';
import type {
  RemoteAccount,
  RemoteFieldOption,
  RemoteIssueLookup,
  RemoteIssueScope,
  RemoteIssueSearchResult,
  RemoteProjectDto,
  RemoteTimeEntryDeleteOutcome,
  RemoteTimeLogDto,
  RemoteTrackerAdapter,
} from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerDto } from '../../shared/types/tracker';
import { ExtensionExecutionAdapter } from '../../app/utils/remote/extension-execution-adapter';
import type { ExtensionOperationBridge } from '../../app/utils/remote/extension-execution-adapter';
import type { TrackerRoutes } from '../../app/utils/remote/tracker-connection';

/** A Remote issue the fake Tracker holds, with the remote project it sits in. */
export interface FakeIssue extends RemoteIssueSearchResult {
  remoteProjectId?: string;
}

/** One operation call the fake Tracker received, with its arguments. */
export type FakeTrackerCall = {
  [Operation in ExtensionOperationName]: {
    operation: Operation;
    args: Parameters<RemoteTrackerAdapter[Operation]>;
  };
}[ExtensionOperationName];

export interface FakeTrackerSeed {
  issues?: Array<FakeIssue>;
  projects?: Array<RemoteProjectDto>;
  activities?: Array<RemoteFieldOption>;
  logs?: Array<RemoteTimeLogDto>;
  account?: RemoteAccount;
}

/**
 * In-memory Tracker for client tests. It answers the nine Remote adapter operations from its
 * own state, records each call it gets, and is reachable the way a real Tracker is: directly, or
 * through a fake Browser extension that advertises `extensionOperations`. The rules in between
 * (API key lookup, route choice, the extension's handshake) stay production code, so tests
 * install it with `fakeTrackerRoutes` or, in the nuxt suite, `installFakeTracker`.
 */
export class FakeTracker implements RemoteTrackerAdapter {
  /** The API key this browser holds for the Tracker; null means none was entered. */
  apiKey: string | null = 'fake-api-key';
  /** Operations the fake Browser extension advertises in its handshake. */
  extensionOperations: Array<ExtensionOperationName> = [...EXTENSION_OPERATION_NAMES];
  /** Whether the fake Browser extension answers the handshake at all. */
  extensionAvailable = true;

  readonly calls: Array<FakeTrackerCall> = [];
  issues: Array<FakeIssue>;
  projects: Array<RemoteProjectDto>;
  activities: Array<RemoteFieldOption>;
  logs: Array<RemoteTimeLogDto>;
  account: RemoteAccount;

  private nextLogId = 9001;
  /** Errors by operation, keyed by the ordinal of the call they fail. */
  private readonly failures = new Map<ExtensionOperationName, Map<number, Error>>();
  private readonly holds = new Map<ExtensionOperationName, Promise<void>>();

  constructor(seed: FakeTrackerSeed = {}) {
    this.issues = seed.issues ?? [];
    this.projects = seed.projects ?? [];
    this.activities = seed.activities ?? [{ id: '1', name: 'Development' }];
    this.logs = seed.logs ?? [];
    this.account = seed.account ?? { id: '7', name: 'Fake User' };
  }

  /**
   * Makes the next call of `operation` that is not failing yet reject with `error`, after
   * `after` calls that succeed. `deleteTimeEntry` answers with the outcome the real adapters
   * map `error` to instead.
   */
  failNext(operation: ExtensionOperationName, error: Error, { after = 0 } = {}): void {
    const failures = this.failures.get(operation) ?? new Map<number, Error>();
    let ordinal = this.callsOf(operation).length + 1 + after;
    while (failures.has(ordinal)) {
      ordinal += 1;
    }
    failures.set(ordinal, error);
    this.failures.set(operation, failures);
  }

  /** Keeps every call of `operation` pending until the returned release function runs. */
  hold(operation: ExtensionOperationName): () => void {
    let release!: () => void;
    this.holds.set(
      operation,
      new Promise<void>((resolve) => {
        release = () => {
          this.holds.delete(operation);
          resolve();
        };
      }),
    );
    return release;
  }

  /** The calls of one operation, in order. */
  callsOf<Operation extends ExtensionOperationName>(
    operation: Operation,
  ): Array<Extract<FakeTrackerCall, { operation: Operation }>> {
    return this.calls.filter(
      (call): call is Extract<FakeTrackerCall, { operation: Operation }> =>
        call.operation === operation,
    );
  }

  async searchIssues(
    query: string,
    scope?: RemoteIssueScope,
  ): Promise<Array<RemoteIssueSearchResult>> {
    await this.receive({ operation: 'searchIssues', args: [query, scope] });
    const needle = query.toLowerCase();
    return this.issues
      .filter((issue) => issue.title.toLowerCase().includes(needle) && this.inScope(issue, scope))
      .map(toSearchResult);
  }

  async getIssueById(
    remoteIssueId: string,
    scope?: RemoteIssueScope,
  ): Promise<RemoteIssueLookup | null> {
    await this.receive({ operation: 'getIssueById', args: [remoteIssueId, scope] });
    const issue = this.issues.find((candidate) => candidate.remoteIssueId === remoteIssueId);
    return issue ? { result: toSearchResult(issue), inScope: this.inScope(issue, scope) } : null;
  }

  async listProjects(): Promise<Array<RemoteProjectDto>> {
    await this.receive({ operation: 'listProjects', args: [] });
    return [...this.projects];
  }

  async getActivityOptions(remoteIssueId: string): Promise<Array<RemoteFieldOption>> {
    await this.receive({ operation: 'getActivityOptions', args: [remoteIssueId] });
    return [...this.activities];
  }

  async getCurrentAccount(): Promise<RemoteAccount> {
    await this.receive({ operation: 'getCurrentAccount', args: [] });
    return this.account;
  }

  async fetchTimeLogs(input: {
    spentOn: string;
    workPackageIds: Array<string>;
    userId?: string;
  }): Promise<Array<RemoteTimeLogDto>> {
    await this.receive({ operation: 'fetchTimeLogs', args: [input] });
    return this.logs.filter(
      (log) => log.spentOn === input.spentOn && input.workPackageIds.includes(log.remoteIssueId),
    );
  }

  async fetchTimeLogsInRange(input: {
    from: string;
    to: string;
    userId?: string;
  }): Promise<Array<RemoteTimeLogDto>> {
    await this.receive({ operation: 'fetchTimeLogsInRange', args: [input] });
    return this.logs.filter((log) => log.spentOn >= input.from && log.spentOn <= input.to);
  }

  async createTimeEntry(input: {
    remoteIssueId: string;
    spentOn: string;
    durationSeconds: number;
    activityId: string;
    comment?: string;
  }): Promise<{ remoteLogId: string }> {
    await this.receive({ operation: 'createTimeEntry', args: [input] });
    const remoteLogId = String(this.nextLogId++);
    this.logs.push({
      remoteLogId,
      remoteIssueId: input.remoteIssueId,
      spentOn: input.spentOn,
      durationSeconds: input.durationSeconds,
      activityId: input.activityId,
      activityName:
        this.activities.find((activity) => activity.id === input.activityId)?.name ?? null,
      comment: input.comment ?? null,
      remoteUserId: this.account.id,
      remoteIssueTitle:
        this.issues.find((issue) => issue.remoteIssueId === input.remoteIssueId)?.title ?? null,
    });
    return { remoteLogId };
  }

  /** Like the real adapters, a failed delete is an outcome, not an error. */
  async deleteTimeEntry(remoteLogId: string): Promise<RemoteTimeEntryDeleteOutcome> {
    try {
      await this.receive({ operation: 'deleteTimeEntry', args: [remoteLogId] });
    } catch (err) {
      if (err instanceof Error) {
        return mapTimeEntryDeleteFailure(err);
      }
      throw err;
    }
    const before = this.logs.length;
    this.logs = this.logs.filter((log) => log.remoteLogId !== remoteLogId);
    return this.logs.length < before ? { status: 'deleted' } : { status: 'not_found' };
  }

  /**
   * The fake Browser extension's document bridge: a handshake that approves the Tracker URL and
   * advertises `extensionOperations`, and requests validated against the protocol schema the
   * real extension uses before they reach this Tracker.
   */
  bridge(): ExtensionOperationBridge {
    return {
      handshake: async (): Promise<HandshakeResult> => {
        if (!this.extensionAvailable) {
          throw new ExtensionProtocolError('unavailable', EXTENSION_ERROR_MESSAGE_KEYS.unavailable);
        }
        const [first = 'searchIssues', ...rest] = this.extensionOperations;
        return {
          type: 'handshake-result',
          protocolVersion: EXTENSION_PROTOCOL_VERSION,
          supportedOperations: [first, ...rest],
          destinationApproved: true,
        };
      },
      request: async ({ operation, provider, baseUrl, secret, payload }) => {
        const request = operationRequestSchema.parse({
          type: 'operation',
          requestId: 'fake',
          operation,
          provider,
          baseUrl,
          secret,
          input: payload,
        });
        switch (request.operation) {
          case 'searchIssues':
            return this.searchIssues(request.input.query, request.input.scope);
          case 'getIssueById':
            return this.getIssueById(request.input.remoteIssueId, request.input.scope);
          case 'listProjects':
            return this.listProjects();
          case 'getActivityOptions':
            return this.getActivityOptions(request.input);
          case 'getCurrentAccount':
            return this.getCurrentAccount();
          case 'fetchTimeLogs':
            return this.fetchTimeLogs(request.input);
          case 'fetchTimeLogsInRange':
            return this.fetchTimeLogsInRange(request.input);
          case 'createTimeEntry':
            return this.createTimeEntry(request.input);
          case 'deleteTimeEntry':
            return this.deleteTimeEntry(request.input);
        }
      },
      close: () => {},
    };
  }

  private async receive(call: FakeTrackerCall): Promise<void> {
    this.calls.push(call);
    const ordinal = this.callsOf(call.operation).length;
    await this.holds.get(call.operation);
    const failure = this.failures.get(call.operation)?.get(ordinal);
    if (!failure) {
      return;
    }
    this.failures.get(call.operation)?.delete(ordinal);
    throw failure;
  }

  /** Whether `issue` sits in the scope's remote project or one of its descendants. */
  private inScope(issue: FakeIssue, scope: RemoteIssueScope | undefined): boolean {
    if (!scope) {
      return true;
    }
    let projectId = issue.remoteProjectId;
    while (projectId) {
      if (projectId === scope.remoteProjectId) {
        return true;
      }
      projectId = this.projects.find((project) => project.remoteProjectId === projectId)?.parentId;
    }
    return false;
  }
}

function toSearchResult({ remoteIssueId, title, remoteProjectTitle }: FakeIssue) {
  return remoteProjectTitle
    ? { remoteIssueId, title, remoteProjectTitle }
    : { remoteIssueId, title };
}

/**
 * Routes a Tracker connection to fake Trackers: `trackers` answers for every Tracker, or a record
 * picks the fake by Tracker id. The extension route runs the real `ExtensionExecutionAdapter`
 * over the fake's bridge.
 */
export function fakeTrackerRoutes(
  trackers: FakeTracker | Record<string, FakeTracker>,
): TrackerRoutes {
  function fakeFor(trackerId: string): FakeTracker {
    if (trackers instanceof FakeTracker) {
      return trackers;
    }
    const fake = trackers[trackerId];
    if (!fake) {
      throw new Error(`No fake Tracker installed for Tracker ${trackerId}`);
    }
    return fake;
  }
  return {
    apiKey: (trackerId) => fakeFor(trackerId).apiKey,
    direct: (tracker: TrackerDto) => fakeFor(tracker.id),
    extension: (tracker: TrackerDto, apiKey: string) =>
      new ExtensionExecutionAdapter(tracker, apiKey, {
        isClient: true,
        openBridge: () => fakeFor(tracker.id).bridge(),
      }),
  };
}

/**
 * The two failures the Tracker connection reports the same way on every page, for a Tracker
 * reached through the Browser extension: `arrange` puts a fake Tracker into that state.
 */
export const connectionFailures = [
  {
    name: 'a missing API key',
    arrange: (tracker: FakeTracker) => {
      tracker.apiKey = null;
    },
    messageKey: 'error.remoteTrackerSecretRequired',
  },
  {
    name: 'an operation the extension does not support',
    arrange: (tracker: FakeTracker) => {
      tracker.extensionOperations = ['getCurrentAccount'];
    },
    messageKey: EXTENSION_ERROR_MESSAGE_KEYS.incompatible,
  },
];
