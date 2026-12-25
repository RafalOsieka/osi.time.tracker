import type {
  CleanupRemoteExportResultDto,
  FinalizeRemoteExportResultDto,
  LinkRemoteEntryDto,
} from '../../shared/types/remote-export';
import type {
  RemoteSyncDayDto,
  RemoteSyncDayRowDto,
  RemoteSyncExportProvenanceDto,
} from '../../shared/types/remote-sync-day';
import type { ReassignTimeEntriesDto, TimeEntryDto } from '../../shared/types/time-entry';
import type { RemoteSyncDayServer } from '../../app/composables/use-remote-sync-day';
import type { FinalizeExportBody } from '../../app/composables/use-sync-export';

type Route = keyof RemoteSyncDayServer;

/** One request the fake server received, with its body. */
export type FakeRemoteSyncServerCall =
  | { route: 'loadDay'; body: string }
  | { route: 'reassignEntries'; body: ReassignTimeEntriesDto }
  | { route: 'finalizeExport'; body: FinalizeExportBody }
  | { route: 'linkRemoteLog'; body: LinkRemoteEntryDto }
  | { route: 'deleteExport'; body: string };

/**
 * In-memory stand-in for the server routes of a Remote Sync day, for session tests. It serves
 * `day` and applies writes to it the way the server does: an Export or a match adds an Export
 * record to the Task's row (the row is Sent on the next load), deleting one removes it, and
 * linking a Remote issue moves the entries onto a linked Task `linked-<remoteIssueId>`.
 */
export class FakeRemoteSyncServer implements RemoteSyncDayServer {
  readonly calls: Array<FakeRemoteSyncServerCall> = [];
  private nextExportId = 1;
  private readonly failures = new Map<Route, Error>();
  private readonly holds = new Map<Route, Promise<void>>();

  constructor(public day: RemoteSyncDayDto) {}

  /** Makes the next request to `route` reject with `error`. */
  failNext(route: Route, error: Error): void {
    this.failures.set(route, error);
  }

  /** Keeps requests to `route` pending until the returned release function runs. */
  hold(route: Route): () => void {
    let release!: () => void;
    this.holds.set(
      route,
      new Promise<void>((resolve) => {
        release = () => {
          this.holds.delete(route);
          resolve();
        };
      }),
    );
    return release;
  }

  callsTo<R extends Route>(route: R): Array<Extract<FakeRemoteSyncServerCall, { route: R }>> {
    return this.calls.filter(
      (call): call is Extract<FakeRemoteSyncServerCall, { route: R }> => call.route === route,
    );
  }

  async loadDay(date: string): Promise<RemoteSyncDayDto> {
    await this.receive({ route: 'loadDay', body: date });
    return structuredClone(
      this.day.date === date ? this.day : { date, rows: [], untitledTotalSeconds: 0 },
    );
  }

  async reassignEntries(body: ReassignTimeEntriesDto): Promise<Array<TimeEntryDto>> {
    await this.receive({ route: 'reassignEntries', body });
    const row = this.day.rows.find((candidate) =>
      candidate.entries.some((entry) => body.ids.includes(entry.id)),
    );
    if (row?.config && body.remoteIssueId && body.cachedTitle) {
      row.taskId = `linked-${body.remoteIssueId}`;
      row.issueRef = {
        trackerId: row.config.id,
        remoteIssueId: body.remoteIssueId,
        cachedTitle: body.cachedTitle,
      };
    }
    return [];
  }

  async finalizeExport(body: FinalizeExportBody): Promise<FinalizeRemoteExportResultDto> {
    await this.receive({ route: 'finalizeExport', body });
    const record = this.addExport(body.taskId, {
      remoteLogId: body.remoteLogId,
      remoteIssueId: body.remoteIssueId,
      exportDurationSeconds: body.exportDurationSeconds,
      requiredFieldValues: body.requiredFieldValues,
      entryIds: body.entryIds,
    });
    return {
      ...record,
      taskId: body.taskId,
      localDate: body.localDate,
      exportRequestKey: body.exportRequestKey,
      replayed: false,
    };
  }

  async linkRemoteLog(body: LinkRemoteEntryDto): Promise<FinalizeRemoteExportResultDto> {
    await this.receive({ route: 'linkRemoteLog', body });
    const record = this.addExport(body.taskId, {
      remoteLogId: body.remoteLogId,
      remoteIssueId: body.remoteIssueId,
      exportDurationSeconds: body.exportDurationSeconds,
      requiredFieldValues: body.requiredFieldValues,
      entryIds: [],
    });
    return {
      ...record,
      taskId: body.taskId,
      localDate: body.localDate,
      exportRequestKey: null,
      replayed: false,
    };
  }

  async deleteExport(exportId: string): Promise<CleanupRemoteExportResultDto> {
    await this.receive({ route: 'deleteExport', body: exportId });
    for (const row of this.day.rows) {
      row.exports = row.exports.filter((record) => record.exportId !== exportId);
    }
    return { exportId, cleaned: true as const };
  }

  private addExport(
    taskId: string,
    fields: Omit<RemoteSyncExportProvenanceDto, 'exportId' | 'trackerId' | 'createdAt'>,
  ): RemoteSyncExportProvenanceDto {
    const row: RemoteSyncDayRowDto | undefined = this.day.rows.find(
      (candidate) => candidate.taskId === taskId,
    );
    if (!row?.config) {
      throw new Error(`No exportable row for Task ${taskId}`);
    }
    const record = {
      exportId: `export-${this.nextExportId++}`,
      trackerId: row.config.id,
      createdAt: '2026-03-15T18:00:00.000Z',
      ...fields,
    };
    row.exports = [record, ...row.exports];
    return record;
  }

  private async receive(call: FakeRemoteSyncServerCall): Promise<void> {
    this.calls.push(call);
    await this.holds.get(call.route);
    const failure = this.failures.get(call.route);
    if (!failure) {
      return;
    }
    this.failures.delete(call.route);
    throw failure;
  }
}
