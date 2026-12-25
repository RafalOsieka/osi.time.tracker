import {
  EXTENSION_ERROR_MESSAGE_KEYS,
  ExtensionProtocolError,
} from '@osi/time-tracker-extension-protocol';
import type {
  DestinationSelector,
  ExtensionOperationName,
  OperationRequest,
} from '@osi/time-tracker-extension-protocol';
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
  TrackerSystemType,
} from '@osi/time-tracker-remote-trackers/contracts';
import type { ExtensionBridgeOptions, ExtensionDocumentBridge } from './extension-bridge';
import { openExtensionBridge } from './extension-availability';
import { extensionOperationGate } from './extension-operation-gate';
import type { ExtensionOperationGate } from './extension-operation-gate';

/** What an operation needs from the document bridge; tests pass a fake Browser extension. */
export type ExtensionOperationBridge = Pick<
  ExtensionDocumentBridge,
  'handshake' | 'request' | 'close'
>;

export interface ExtensionExecutionAdapterOptions {
  isClient?: boolean;
  openBridge?: (options?: Partial<ExtensionBridgeOptions>) => ExtensionOperationBridge;
  bridgeOptions?: Partial<ExtensionBridgeOptions>;
  /** Overrides the shared page-wide admission gate (tests only). */
  gate?: ExtensionOperationGate;
}

function unavailableError(): ExtensionProtocolError {
  return new ExtensionProtocolError('unavailable', EXTENSION_ERROR_MESSAGE_KEYS.unavailable);
}

function permissionError(messageKey = EXTENSION_ERROR_MESSAGE_KEYS.destinationUnapproved) {
  return new ExtensionProtocolError('permission', messageKey);
}

/**
 * `extension` execution-mode adapter: handshakes without a secret, refuses an
 * operation the handshake does not advertise, then forwards the nine contract
 * operations through the document bridge. The Tracker connection makes sure an
 * API key exists before it builds one.
 */
export class ExtensionExecutionAdapter implements RemoteTrackerAdapter {
  constructor(
    private readonly config: { systemType: TrackerSystemType; baseUrl: string },
    private readonly secret: string,
    private readonly options: ExtensionExecutionAdapterOptions = {},
  ) {}

  async searchIssues(
    query: string,
    scope?: RemoteIssueScope,
  ): Promise<Array<RemoteIssueSearchResult>> {
    return this.invoke('searchIssues', scope ? { query, scope } : { query });
  }

  async getIssueById(
    remoteIssueId: string,
    scope?: RemoteIssueScope,
  ): Promise<RemoteIssueLookup | null> {
    return this.invoke('getIssueById', scope ? { remoteIssueId, scope } : { remoteIssueId });
  }

  async listProjects(): Promise<Array<RemoteProjectDto>> {
    return this.invoke('listProjects', null);
  }

  async getActivityOptions(remoteIssueId: string): Promise<Array<RemoteFieldOption>> {
    return this.invoke('getActivityOptions', remoteIssueId);
  }

  async getCurrentAccount(): Promise<RemoteAccount> {
    return this.invoke('getCurrentAccount', null);
  }

  async fetchTimeLogs(input: {
    spentOn: string;
    workPackageIds: Array<string>;
    userId?: string;
  }): Promise<Array<RemoteTimeLogDto>> {
    return this.invoke('fetchTimeLogs', input);
  }

  async fetchTimeLogsInRange(input: {
    from: string;
    to: string;
    userId?: string;
  }): Promise<Array<RemoteTimeLogDto>> {
    return this.invoke('fetchTimeLogsInRange', input);
  }

  async createTimeEntry(input: {
    remoteIssueId: string;
    spentOn: string;
    durationSeconds: number;
    activityId: string;
    comment?: string;
  }): Promise<{ remoteLogId: string }> {
    return this.invoke('createTimeEntry', input);
  }

  async deleteTimeEntry(remoteLogId: string): Promise<RemoteTimeEntryDeleteOutcome> {
    return this.invoke('deleteTimeEntry', remoteLogId);
  }

  private destination(): DestinationSelector {
    return { provider: this.config.systemType, baseUrl: this.config.baseUrl };
  }

  private async invoke<T>(
    operation: ExtensionOperationName,
    payload: OperationRequest['input'],
  ): Promise<T> {
    const isClient = this.options.isClient ?? import.meta.client;
    if (!isClient) {
      throw unavailableError();
    }

    const gate = this.options.gate ?? extensionOperationGate;
    return gate.run(async () => {
      const bridge = (this.options.openBridge ?? openExtensionBridge)(this.options.bridgeOptions);
      try {
        const handshake = await bridge.handshake(this.destination());
        if (handshake.destinationApproved !== true) {
          throw permissionError();
        }
        if (!handshake.supportedOperations.includes(operation)) {
          throw new ExtensionProtocolError(
            'incompatible',
            EXTENSION_ERROR_MESSAGE_KEYS.incompatible,
          );
        }
        const result = await bridge.request({
          operation,
          provider: this.config.systemType,
          baseUrl: this.config.baseUrl,
          secret: this.secret,
          payload,
        });
        // SAFETY: protocol result schema for `operation` matches T at each call site.
        return result as T;
      } finally {
        bridge.close();
      }
    });
  }
}
