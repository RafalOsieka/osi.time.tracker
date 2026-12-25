<script setup lang="ts">
/**
 * The Export review, a confirmation in the compact shell (`CONFIRM_DIALOG_UI`): the title asks
 * about the Tasks, the description says what gets created where and for which day, then each
 * Task as a plain row on the dialog surface, a total when more than one goes out, and the Tasks
 * left out in one muted line.
 */

/** The day's other Tasks left out of the export (Sent ones aside): how many, and each reason
 * with its count ("3 without an activity"), without listing them. */
export interface ExportDialogExcluded {
  count: number;
  reasons: Array<string>;
}

/** One task in the export review: the title it sends, its duration and where it goes. */
export interface ExportDialogIncludedRow {
  taskId: string;
  comment: string;
  toSendSeconds: number;
  /** The facts under the comment, one muted caption: Tracker, issue and activity. */
  trackerName: string | null;
  issueId: string | null;
  activityName: string | null;
}

const {
  open,
  dateLabel,
  included,
  toSendSeconds,
  excluded = undefined,
  isRunning,
  completedCount,
  totalCount,
} = defineProps<{
  open: boolean;
  /** The exported day without its weekday ("December 3"). */
  dateLabel: string;
  included: Array<ExportDialogIncludedRow>;
  toSendSeconds: number;
  excluded?: ExportDialogExcluded;
  isRunning: boolean;
  completedCount: number;
  totalCount: number;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  confirm: [];
  cancel: [];
}>();

const { t, locale } = useI18n();

const dialogOpen = computed({
  get: () => open,
  set: (value: boolean) => {
    if (!value && isRunning) {
      return;
    }
    emit('update:open', value);
    if (!value) {
      emit('cancel');
    }
  },
});

const title = computed(() =>
  isRunning
    ? t('remoteSync.exportDialog.titleRunning')
    : t('remoteSync.exportDialog.titleReview', { count: included.length }, included.length),
);

/** The Trackers the Remote logs go to, each once, joined as a sentence ("A and B"). */
const trackersLabel = computed(() => {
  const names = [...new Set(included.flatMap((item) => item.trackerName ?? []))];
  return new Intl.ListFormat(locale.value, { type: 'conjunction' }).format(names);
});

const description = computed(() =>
  t(
    'remoteSync.exportDialog.description',
    { count: included.length, trackers: trackersLabel.value, date: dateLabel },
    included.length,
  ),
);

/** The facts as separate pieces (Tracker, issue, activity), joined by " · " in one caption. */
function factsOf(item: ExportDialogIncludedRow) {
  const parts: Array<{ key: 'tracker' | 'issue' | 'activity'; text: string; figure: boolean }> = [];
  if (item.trackerName) {
    parts.push({ key: 'tracker', text: item.trackerName, figure: false });
  }
  if (item.issueId) {
    parts.push({ key: 'issue', text: `#${item.issueId}`, figure: true });
  }
  if (item.activityName) {
    parts.push({ key: 'activity', text: item.activityName, figure: false });
  }
  return parts;
}
</script>

<template>
  <UModal
    v-model:open="dialogOpen"
    :title="title"
    :description="description"
    :dismissible="!isRunning"
    :close="false"
    :ui="CONFIRM_DIALOG_UI"
    data-testid="remote-sync-export-dialog"
  >
    <template #body>
      <div class="grid gap-4" data-testid="remote-sync-export-dialog-body">
        <div
          v-if="isRunning"
          role="status"
          aria-live="polite"
          class="text-sm font-medium"
          data-testid="remote-sync-export-progress"
        >
          {{
            t(
              'remoteSync.exportDialog.progress',
              { completed: completedCount, total: totalCount },
              totalCount,
            )
          }}
        </div>

        <!-- A plain list on the dialog surface, a hairline between rows: the Export comment and
             its Export duration, the facts quietly below. -->
        <div>
          <ul class="m-0 divide-y divide-default p-0" data-testid="remote-sync-export-included">
            <li
              v-for="item in included"
              :key="item.taskId"
              class="grid list-none grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 py-2.5 first:pt-0 last:pb-0"
              :data-testid="`remote-sync-export-row-${item.taskId}`"
            >
              <span class="min-w-0 truncate text-sm font-medium text-highlighted">
                {{ item.comment }}
              </span>
              <span class="text-sm tabular-nums text-highlighted">
                {{ formatReportDuration(item.toSendSeconds) }}
              </span>
              <span
                v-if="factsOf(item).length"
                class="col-span-2 min-w-0 truncate text-caption text-muted"
                :data-testid="`remote-sync-export-destination-${item.taskId}`"
              >
                <span
                  v-for="part in factsOf(item)"
                  :key="part.key"
                  class="not-first:before:mx-1.5 not-first:before:content-['·']"
                  :class="part.figure && 'tabular-nums'"
                  :data-testid="`remote-sync-export-destination-${part.key}-${item.taskId}`"
                >
                  {{ part.text }}
                </span>
              </span>
            </li>
          </ul>

          <!-- A total only adds something when more than one Task goes out. -->
          <div
            v-if="included.length > 1"
            class="mt-2.5 flex items-baseline justify-between border-t border-default pt-2.5 text-sm font-semibold text-highlighted"
            data-testid="remote-sync-export-dialog-to-send"
          >
            <span>{{ t('remoteSync.toSendLabel') }}</span>
            <span class="tabular-nums">{{ formatReportDuration(toSendSeconds) }}</span>
          </div>
        </div>

        <!-- The Tasks left out: how many, then each reason with its count on its own muted
             line (each row states its own reason on the page). -->
        <div
          v-if="excluded && excluded.count > 0 && !isRunning"
          class="grid gap-0.5 text-sm"
          data-testid="remote-sync-export-not-ready"
        >
          <p class="m-0 font-medium text-toned">
            {{
              t(
                'remoteSync.exportDialog.excludedHeading',
                { count: excluded.count },
                excluded.count,
              )
            }}
          </p>
          <p v-for="reason in excluded.reasons" :key="reason" class="m-0 text-muted">
            {{ reason }}
          </p>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex justify-end gap-2">
        <UButton
          color="neutral"
          variant="outline"
          :class="DIALOG_ACTION_CLASS"
          :disabled="isRunning"
          :label="t('common.cancel')"
          data-testid="remote-sync-export-cancel"
          @click="dialogOpen = false"
        />
        <UButton
          color="primary"
          :class="DIALOG_PRIMARY_ACTION_CLASS"
          :loading="isRunning"
          :label="t('remoteSync.exportDialog.confirm')"
          data-testid="remote-sync-export-confirm"
          @click="emit('confirm')"
        />
      </div>
    </template>
  </UModal>
</template>
