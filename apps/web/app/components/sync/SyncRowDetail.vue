<script setup lang="ts">
import { EXTENSION_ERROR_MESSAGE_KEYS } from '@osi/time-tracker-extension-protocol';
import type { DestinationSelector } from '@osi/time-tracker-extension-protocol';
import type {
  RemoteSyncDayEntryDto,
  RemoteSyncExportProvenanceDto,
} from '~~/shared/types/remote-sync-day';
import type { RemoteTimeLogDto } from '@osi/time-tracker-remote-trackers/contracts';
import type { ColumnDefinition } from '../ColumnList.vue';

const {
  columns = [
    { key: 'expand', track: '1.5rem' },
    { key: 'state', track: '1.5rem' },
    { key: 'title', track: '8rem' },
    { key: 'issue', track: '6rem' },
    { key: 'activity', track: '6rem' },
    { key: 'tracked', track: '5rem' },
    { key: 'toSend', track: '6rem' },
    { key: 'actions', track: '1.5rem' },
  ],
  taskId,
  entries,
  exportRecords,
  trackerId,
  trackerDestination = null,
  showRemoteLogs,
  remoteLogs,
  remoteLogsLoading,
  remoteLogsErrorKey,
  remoteLogsLoaded,
  canReconcile,
  busy,
  formatEntryStart,
  formatEntryStop,
} = defineProps<{
  columns?: ReadonlyArray<ColumnDefinition>;
  taskId: string;
  entries: Array<RemoteSyncDayEntryDto>;
  exportRecords: Array<RemoteSyncExportProvenanceDto>;
  trackerId: string | null;
  /** Provider and base URL of the row's tracker, for asking the extension to approve it. */
  trackerDestination?: DestinationSelector | null;
  showRemoteLogs: boolean;
  remoteLogs: Array<RemoteTimeLogDto>;
  remoteLogsLoading: boolean;
  remoteLogsErrorKey: string | null;
  remoteLogsLoaded: boolean;
  canReconcile: boolean;
  busy: boolean;
  formatEntryStart: (iso: string) => string;
  formatEntryStop: (iso: string) => string;
}>();

const emit = defineEmits<{
  retryRemoteLogs: [];
  link: [log: RemoteTimeLogDto];
  delete: [log: RemoteTimeLogDto, exportId: string];
}>();

const { t } = useI18n();
const extensionLogsErrorKey = computed(() =>
  Object.values(EXTENSION_ERROR_MESSAGE_KEYS).find((key) => key === remoteLogsErrorKey),
);
const unapprovedDestination = computed(() =>
  extensionLogsErrorKey.value === EXTENSION_ERROR_MESSAGE_KEYS.destinationUnapproved
    ? trackerDestination
    : null,
);
const suggestion = useExtensionSuggestion(() => emit('retryRemoteLogs'));

function commentText(log: RemoteTimeLogDto): string {
  const comment = log.comment?.trim();
  return comment && comment.length > 0 ? comment : t('remoteSync.remoteLogNoComment');
}

function linkedExport(log: RemoteTimeLogDto): RemoteSyncExportProvenanceDto | undefined {
  if (!trackerId) {
    return undefined;
  }
  return exportRecords.find(
    (record) => record.trackerId === trackerId && record.remoteLogId === log.remoteLogId,
  );
}

function isLinked(log: RemoteTimeLogDto): boolean {
  return !!linkedExport(log);
}

/** The log's link state with what it means for this task, for the tooltip and assistive tech. */
function linkStateText(log: RemoteTimeLogDto): string {
  return isLinked(log)
    ? t('remoteSync.remoteLogLinkedHint')
    : t('remoteSync.remoteLogUnlinkedHint');
}

function emitDelete(log: RemoteTimeLogDto) {
  const record = linkedExport(log);
  if (!record) {
    return;
  }
  emit('delete', log, record.exportId);
}

const hasFinalizedExport = computed(() => exportRecords.length > 0);

/** Latest first, the order the Timer view's expanded Task lists its entries in. */
const entriesLatestFirst = computed(() =>
  entries.toSorted((a, b) => b.startedAt.localeCompare(a.startedAt)),
);

function logFromProvenance(record: RemoteSyncExportProvenanceDto): RemoteTimeLogDto {
  return {
    remoteLogId: record.remoteLogId,
    remoteIssueId: record.remoteIssueId,
    spentOn: '',
    durationSeconds: record.exportDurationSeconds,
    activityId: record.requiredFieldValues.activity ?? null,
    activityName: null,
    comment: null,
    remoteUserId: null,
    // The tracker did not return this log, so its issue title is not known here.
    remoteIssueTitle: null,
  };
}

/** Local provenance with no matching tracker log still needs Delete (orphan / stale cache). */
const displayedRemoteLogs = computed(() => {
  if (!remoteLogsLoaded || remoteLogsErrorKey) {
    return remoteLogs;
  }
  const known = new Set(remoteLogs.map((log) => log.remoteLogId));
  const missing = exportRecords
    .filter(
      (record) => (!trackerId || record.trackerId === trackerId) && !known.has(record.remoteLogId),
    )
    .map(logFromProvenance);
  return [...remoteLogs, ...missing];
});
</script>

<template>
  <!-- The block ends 16px below its last line, the inset of a regular row's text, also where it
       is the card's last item. On a phone it starts on the Export comment's edge, past the chevron
       lane only (a Remote log's state mark sits in that lane), so a time range, a caption and a
       comment have room. -->
  <ColumnDetail
    :id="`remote-sync-detail-${taskId}`"
    class="pb-2.5"
    :data-testid="`remote-sync-detail-${taskId}`"
  >
    <ColumnRow kind="label">
      <ColumnCell
        :columns="columns"
        col="title"
        to="actions"
        :narrow="{ col: [2, 5], row: 1 }"
        :data-testid="`remote-sync-entries-${taskId}`"
      >
        {{ t('remoteSync.entriesHeading') }}
      </ColumnCell>
    </ColumnRow>
    <ColumnRow
      v-for="entry in entriesLatestFirst"
      :key="entry.id"
      kind="sub"
      class="py-1"
      :data-testid="`remote-sync-entry-${entry.id}`"
    >
      <!-- The entry's clock range leads on the title edge, under its section label, set like the
           Timer view's entry rows (body text, tabular, the same row height); its duration sits in
           the tracked column in the muted tone of the Timer's stopped entries, so a child never
           reads stronger than its parent. -->
      <ColumnCell
        :columns="columns"
        col="title"
        :narrow="{ col: [2, 3], row: 1 }"
        class="tabular-nums text-default @max-[40rem]/list:whitespace-nowrap"
      >
        {{ formatEntryStart(entry.startedAt) }}
        <span class="px-0.5">{{ t('timerView.entryRow.separator') }}</span>
        {{ formatEntryStop(entry.stoppedAt) }}
      </ColumnCell>
      <ColumnCell
        :columns="columns"
        col="tracked"
        :narrow="{ col: [3, 4], row: 1 }"
        align="end"
        class="tabular-nums text-muted"
      >
        {{ formatReportDuration(entry.durationSeconds) }}
      </ColumnCell>
    </ColumnRow>
    <template v-if="showRemoteLogs">
      <!-- A hairline from the title edge, like the block's own opening line, parts the two
           sections. Over the Remote logs' durations, on the Export duration edge, a caption says
           they are time already logged, not time to export. -->
      <ColumnRow
        kind="label"
        class="relative mt-1.5 before:absolute before:start-(--text-start) before:end-0 before:top-0 before:border-t before:border-default @max-[40rem]/list:before:start-0"
        :data-testid="`remote-sync-remote-logs-${taskId}`"
      >
        <ColumnCell
          :columns="columns"
          col="title"
          to="tracked"
          :narrow="{ col: [2, 3], row: 1 }"
          class="@max-[40rem]/list:whitespace-nowrap"
        >
          {{ t('remoteSync.remoteLogsHeading') }}
        </ColumnCell>
        <ColumnCell
          :columns="columns"
          col="toSend"
          :narrow="{ col: [3, 4], row: 1 }"
          align="end"
          :data-testid="`remote-sync-remote-logs-duration-caption-${taskId}`"
        >
          {{ t('remoteSync.remoteLogsDurationCaption') }}
        </ColumnCell>
      </ColumnRow>
      <ColumnRow v-if="remoteLogsLoading" kind="sub">
        <ColumnCell
          :columns="columns"
          col="title"
          to="actions"
          :narrow="{ col: [2, 5], row: 1 }"
          class="flex items-center gap-1.5 text-xs"
          role="status"
          aria-live="polite"
          :data-testid="`remote-sync-remote-logs-loading-${taskId}`"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-3.5 shrink-0 animate-spin text-dimmed"
            aria-hidden="true"
          />
          {{ t('remoteSync.remoteLogsLoading') }}
        </ColumnCell>
      </ColumnRow>
      <ColumnRow v-else-if="remoteLogsErrorKey" kind="sub">
        <ColumnCell
          :columns="columns"
          col="title"
          to="actions"
          :narrow="{ col: [2, 5], row: 1 }"
          class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
        >
          <span
            class="inline-flex items-center gap-1.5"
            role="alert"
            :data-testid="`remote-sync-remote-logs-error-${taskId}`"
          >
            <UIcon
              name="i-lucide-circle-alert"
              class="size-3.5 shrink-0 text-error"
              aria-hidden="true"
            />
            {{ t(extensionLogsErrorKey ?? 'remoteSync.remoteLogsError') }}
          </span>
          <span v-if="extensionLogsErrorKey">{{ t('trackers.extensionSetupGuidance') }}</span>
          <UButton
            color="neutral"
            variant="outline"
            size="xs"
            icon="i-lucide-refresh-cw"
            :class="TOUCH_PILL_CLASS"
            :label="t(extensionLogsErrorKey ? 'trackers.extensionRecheckButton' : 'common.retry')"
            :aria-label="extensionLogsErrorKey ? undefined : t('remoteSync.remoteLogsRetry')"
            :data-testid="`remote-sync-remote-logs-retry-${taskId}`"
            @click="emit('retryRemoteLogs')"
          />
          <ExtensionApprovalRequest
            v-if="unapprovedDestination"
            :state="suggestion.states.value[suggestionKey(unapprovedDestination)]"
            :test-id="`remote-sync-remote-logs-request-${taskId}`"
            @request="suggestion.request(unapprovedDestination)"
          />
        </ColumnCell>
      </ColumnRow>
      <ColumnRow v-else-if="remoteLogsLoaded && displayedRemoteLogs.length === 0" kind="sub">
        <ColumnCell
          :columns="columns"
          col="title"
          to="actions"
          :narrow="{ col: [2, 5], row: 1 }"
          class="text-xs"
          :data-testid="`remote-sync-remote-logs-empty-${taskId}`"
        >
          {{ t('remoteSync.remoteLogsEmpty') }}
        </ColumnCell>
      </ColumnRow>
      <ColumnRow
        v-for="log in !remoteLogsLoading && !remoteLogsErrorKey ? displayedRemoteLogs : []"
        :key="log.remoteLogId"
        kind="sub"
        :data-testid="`remote-sync-remote-log-${log.remoteLogId}`"
      >
        <!-- Centred like the rows' state marks in the medium layout's wider column. -->
        <ColumnCell
          :columns="columns"
          col="state"
          :narrow="{ col: [1, 2], row: 1 }"
          class="@max-[52rem]/list:flex @max-[52rem]/list:justify-center @max-[40rem]/list:block"
        >
          <!-- A Matched log carries a cloud with a check in the success colour (counted as this
               Task's export). An Unmatched one leaves the slot empty: its Match action at the end
               already says it is not counted yet, and its state is told to assistive tech. -->
          <UTooltip v-if="isLinked(log)" :text="linkStateText(log)" :content="{ side: 'top' }">
            <span
              tabindex="0"
              class="inline-flex size-6 items-center justify-center"
              :data-testid="`remote-sync-remote-log-state-${log.remoteLogId}`"
            >
              <UIcon name="i-lucide-cloud-check" class="size-4 text-success" aria-hidden="true" />
              <span class="sr-only">{{ linkStateText(log) }}</span>
            </span>
          </UTooltip>
          <span
            v-else
            class="sr-only"
            :data-testid="`remote-sync-remote-log-state-${log.remoteLogId}`"
          >
            {{ linkStateText(log) }}
          </span>
        </ColumnCell>
        <!-- The log's comment is the same kind of text as a title to send, so it sits on the
             title edge, after the log's own number; the issue it was logged on is the row's. On a
             phone the number and the comment are one block of text, a word space apart, wrapping
             back to the number's edge as the row's issue does. -->
        <ColumnCell
          :columns="columns"
          col="title"
          to="issue"
          :narrow="{ col: [2, 3], row: 1 }"
          class="flex min-w-0 items-baseline gap-1.5 @max-[40rem]/list:block @max-[40rem]/list:text-pretty"
        >
          <span class="shrink-0 text-xs tabular-nums @max-[40rem]/list:me-1">
            {{ `#${log.remoteLogId}` }}
          </span>
          <OverflowTooltip :text="commentText(log)" class="@max-[40rem]/list:inline">
            <span
              class="block min-w-0 truncate @max-[40rem]/list:inline @max-[40rem]/list:whitespace-normal @max-[40rem]/list:break-words @max-[40rem]/list:text-pretty"
              :aria-label="commentText(log)"
              :data-testid="`remote-sync-remote-log-comment-${log.remoteLogId}`"
            >
              {{ commentText(log) }}
            </span>
          </OverflowTooltip>
        </ColumnCell>
        <ColumnCell
          :columns="columns"
          col="activity"
          :narrow="{ col: [2, 3], row: 2 }"
          :medium="SYNC_MEDIUM.activity"
          class="truncate text-muted"
        >
          {{ log.activityName ?? t('remoteSync.emptyCell') }}
        </ColumnCell>
        <!-- Time already in the tracker sits on the Export duration edge in the row's one muted
             tone, under its "Logged" caption; the cell's accessible name carries the scope. -->
        <ColumnCell
          :columns="columns"
          col="toSend"
          :narrow="{ col: [3, 4], row: 1 }"
          align="end"
          class="whitespace-nowrap"
          :aria-label="`${t('remoteSync.remoteLogDurationLabel')}: ${formatReportDuration(log.durationSeconds)}`"
          :data-testid="`remote-sync-remote-log-duration-${log.remoteLogId}`"
        >
          <span class="tabular-nums">{{ formatReportDuration(log.durationSeconds) }}</span>
        </ColumnCell>
        <!-- The denser rows' quiet 28px round icon, like every row action: neutral at rest, the
             match turning primary and the delete red on hover and focus. -->
        <ColumnCell
          :columns="columns"
          col="actions"
          :narrow="{ col: [4, 5], row: 1 }"
          class="flex justify-end pointer-coarse:justify-center"
        >
          <UTooltip
            v-if="canReconcile && !isLinked(log) && !hasFinalizedExport"
            :text="t('remoteSync.linkRemoteEntry')"
            :content="{ side: 'top' }"
          >
            <UButton
              icon="i-lucide-link"
              color="neutral"
              variant="ghost"
              square
              size="sm"
              class="size-7 justify-center text-muted hover:text-primary focus-visible:text-primary"
              :ui="{ leadingIcon: 'size-4' }"
              :disabled="busy"
              :aria-label="t('remoteSync.linkRemoteEntry')"
              :data-testid="`remote-sync-link-entry-${log.remoteLogId}`"
              @click="emit('link', log)"
            />
          </UTooltip>
          <UTooltip
            v-if="canReconcile && isLinked(log) && linkedExport(log)"
            :text="t('remoteSync.deleteRemoteEntry')"
            :content="{ side: 'top' }"
          >
            <UButton
              icon="i-lucide-trash-2"
              color="neutral"
              variant="ghost"
              square
              size="sm"
              class="size-7 justify-center text-muted hover:bg-error/10 hover:text-error focus-visible:text-error"
              :ui="{ leadingIcon: 'size-4' }"
              :disabled="busy"
              :aria-label="t('remoteSync.deleteRemoteEntry')"
              :data-testid="`remote-sync-delete-entry-${log.remoteLogId}`"
              @click="emitDelete(log)"
            />
          </UTooltip>
        </ColumnCell>
      </ColumnRow>
    </template>
  </ColumnDetail>
</template>
