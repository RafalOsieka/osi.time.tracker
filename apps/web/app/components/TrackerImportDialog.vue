<script setup lang="ts">
import { Temporal } from 'temporal-polyfill';
import { parseDate } from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';

interface DateRangeValue {
  start: CalendarDate | undefined;
  end: CalendarDate | undefined;
}

const { open, tracker } = defineProps<{
  open: boolean;
  tracker: TrackerDto;
}>();

const emit = defineEmits<{ 'update:open': [boolean] }>();

const { t } = useI18n();
const { $csrfFetch } = useNuxtApp();
const { effective } = useProfile();
const requestFetch = useRequestFetch();

const dialogOpen = computed({
  get: () => open,
  set: (value: boolean) => emit('update:open', value),
});

const projects = ref<Array<ProjectDto>>([]);
const projectsLoaded = ref(false);
const range = shallowRef<DateRangeValue | null>(null);
const rangeCalendarOpen = ref(false);
const rangeError = ref('');
const advancingToPreview = ref(false);

function defaultRange() {
  const today = localDayKeyFromInstant(new Date().toISOString(), effective.value.timeZone);
  const fiveYearsAgo = Temporal.PlainDate.from(today).subtract({ years: 5 }).toString();
  range.value = { start: parseDate(fiveYearsAgo), end: parseDate(today) };
}

// Close the range calendar once both ends are picked; a click on only one
// end (start or end) keeps it open for the second pick.
watch(range, (value) => {
  if (value?.start && value?.end) {
    rangeCalendarOpen.value = false;
  }
});

async function importLogs(body: ImportRemoteLogsDto): Promise<ImportRemoteLogsResultDto> {
  return $csrfFetch<ImportRemoteLogsResultDto>(`/api/trackers/${tracker.id}/import`, {
    method: 'POST',
    body,
  });
}

const importState = useRemoteLogImport({
  config: tracker,
  get projects() {
    return projects.value;
  },
  importLogs,
});
const {
  phase,
  scannedMonths,
  importedMonths,
  totalMonths,
  mappingRows,
  preview,
  missingProjectIdHint,
} = importState;
const { hasNothingToImport, result, errorState } = importState;

const STEP_TITLE_KEYS = [
  'trackerImport.stepRangeTitle',
  'trackerImport.stepMappingTitle',
  'trackerImport.stepPreviewTitle',
  'trackerImport.stepDoneTitle',
] as const;

// Drives the step caption only; scanning/importing/error are sub-states
// rendered inside the neighboring step's body (see phase blocks below), so
// they don't get their own step.
const stepIndex = computed<number>(() => {
  if (phase.value === 'error') {
    return errorState.value?.stage === 'import' ? 2 : errorState.value?.stage === 'mapping' ? 1 : 0;
  }
  return { range: 0, scanning: 0, mapping: 1, preview: 2, importing: 2, done: 3 }[phase.value];
});

const scopedProjects = computed(() => projects.value.filter((p) => p.remoteProjectId));
const unscopedProjects = computed(() => projects.value.filter((p) => !p.remoteProjectId));
/** With no Project scoped at all, one warning replaces the list that would say so on every row. */
const allUnscoped = computed(
  () => unscopedProjects.value.length > 0 && scopedProjects.value.length === 0,
);

/** Where the dialog is, under its title: "Step 1 of 4 · Period". */
const stepCaption = computed(() =>
  t('trackerImport.stepCaption', {
    step: stepIndex.value + 1,
    total: STEP_TITLE_KEYS.length,
    title: t(STEP_TITLE_KEYS[stepIndex.value] ?? STEP_TITLE_KEYS[0]),
  }),
);

function projectName(projectId: string): string {
  return projects.value.find((p) => p.id === projectId)?.name ?? projectId;
}

// Reka UI's underlying SelectItem forbids an empty-string value (reserved
// internally to mean "cleared"), so the "leave this remote project
// unassigned" choice needs a real, non-empty sentinel item instead (same
// pattern as `WHOLE_TRACKER_VALUE` in ProjectFormDialog).
const DO_NOT_IMPORT_VALUE = '__do-not-import__';

interface MappingTargetItem {
  value: string;
  label: string;
}

const mappingTargetItems = computed<Array<MappingTargetItem>>(() => [
  { value: DO_NOT_IMPORT_VALUE, label: t('trackerImport.doNotImportOption') },
  ...projects.value.map((project) => ({ value: project.id, label: project.name })),
]);

function mappingSelection(remoteProjectId: string | null): string {
  return importState.getMapping(remoteProjectId) ?? DO_NOT_IMPORT_VALUE;
}

function setMappingSelection(remoteProjectId: string | null, value: string): void {
  importState.setMapping(remoteProjectId, value === DO_NOT_IMPORT_VALUE ? null : value);
}

interface PreviewRow {
  key: string;
  remoteProjectTitle: string | null;
  localProjectName: string;
  wouldImport: number;
  skippedExisting: number;
}

const previewRows = computed<Array<PreviewRow>>(() =>
  preview.value.matched.map((row): PreviewRow => ({
    key: row.projectId,
    remoteProjectTitle:
      row.remoteProjectTitles.length > 0 ? row.remoteProjectTitles.join(', ') : null,
    localProjectName: projectName(row.projectId),
    wouldImport: row.wouldImport,
    skippedExisting: row.skippedExisting,
  })),
);

const totalWouldImport = computed(() =>
  preview.value.matched.reduce((sum, row) => sum + row.wouldImport, 0),
);
const totalSkippedExisting = computed(() =>
  preview.value.matched.reduce((sum, row) => sum + row.skippedExisting, 0),
);
const totalUnassigned = computed(() => preview.value.unassignedCount);

async function loadProjects() {
  projectsLoaded.value = false;
  projects.value = await requestFetch<Array<ProjectDto>>('/api/projects', {
    query: { trackerId: tracker.id },
  });
  projectsLoaded.value = true;
}

watch(
  () => open,
  (isOpen) => {
    if (!isOpen) {
      return;
    }
    importState.reset();
    defaultRange();
    rangeError.value = '';
    void loadProjects();
  },
  // The page mounts this dialog via `v-if` only once a tracker is chosen, so
  // it is created already `open: true` - a plain (non-immediate) watch would
  // never see a false->true transition to seed the form on first open.
  { immediate: true },
);

function submitRange() {
  rangeError.value = '';
  const start = range.value?.start;
  const end = range.value?.end;
  if (!start || !end) {
    rangeError.value = t('trackerImport.rangeRequired');
    return;
  }
  if (Temporal.PlainDate.compare(start.toString(), end.toString()) > 0) {
    rangeError.value = t('trackerImport.rangeInverted');
    return;
  }
  void importState.startScan({ from: start.toString(), to: end.toString() });
}

async function continueToPreview() {
  advancingToPreview.value = true;
  try {
    await importState.advanceToPreview();
  } finally {
    advancingToPreview.value = false;
  }
}

function confirmImport() {
  void importState.startImport();
}

function backToRange() {
  importState.reset();
  defaultRange();
}

function closeDialog() {
  dialogOpen.value = false;
}
</script>

<template>
  <UModal
    v-model:open="dialogOpen"
    :title="t('trackerImport.dialogTitle', { name: tracker.name })"
    :description="stepCaption"
    :dismissible="phase !== 'scanning' && phase !== 'importing'"
    :close="phase !== 'scanning' && phase !== 'importing'"
    :ui="{ content: 'sm:max-w-lg', description: 'text-caption' }"
  >
    <!-- On a phone the Tracker's name moves to the next line whole when the title wraps, and wraps
         inside itself only when it alone is longer than a line. -->
    <template #title>
      <i18n-t keypath="trackerImport.dialogTitle">
        <template #name>
          <span class="max-sm:inline-block" data-testid="tracker-import-title-name">
            {{ tracker.name }}
          </span>
        </template>
      </i18n-t>
    </template>
    <template #body>
      <!--
            The testid lives on this inner element, not on `UModal` itself:
            `UModal`'s template has two sibling root nodes (`DialogTrigger` +
            `DialogPortal`), so Vue disables automatic `$attrs` fallthrough and a
            `data-testid` passed to `UModal` is silently dropped in a real
            browser - every other dialog in this codebase follows the same rule
            (`TrackerFormDialog`, `TimerAddEntryDialog`, …).
          -->
      <div class="grid gap-4" data-testid="tracker-import-dialog">
        <!-- Range phase -->
        <div v-if="phase === 'range'" class="grid gap-4" data-testid="tracker-import-range">
          <!-- On a phone a line break in the copy starts its second clause on a line of its own. -->
          <p class="m-0 text-sm text-muted max-sm:whitespace-pre-line">
            {{ t('trackerImport.description') }}
          </p>

          <UFormField
            :label="t('trackerImport.rangeLabel')"
            :help="t('trackerImport.scanNote')"
            :ui="{ help: 'mt-1' }"
            name="range"
            :error="rangeError || undefined"
          >
            <UInputDate
              id="tracker-import-range"
              v-model="range"
              range
              class="w-full"
              :aria-label="t('trackerImport.rangeLabel')"
              data-testid="tracker-import-range-input"
            >
              <!-- The same en dash as every other range field, not the framework's wide minus;
                   under a coarse pointer 16px clear on each side keep the two dates two targets. -->
              <template #separator>
                <span class="px-1.5 text-muted pointer-coarse:px-4" aria-hidden="true">
                  {{ t('timerView.entryRow.separator') }}
                </span>
              </template>
              <template #trailing>
                <UPopover v-model:open="rangeCalendarOpen">
                  <UButton
                    color="neutral"
                    variant="link"
                    size="sm"
                    icon="i-lucide-calendar"
                    class="px-0"
                    :aria-label="t('common.openCalendar')"
                    data-testid="tracker-import-range-calendar-button"
                  />
                  <template #content>
                    <div data-testid="tracker-import-range-calendar">
                      <UCalendar
                        v-model="range"
                        range
                        class="p-2"
                        :aria-label="t('trackerImport.rangeLabel')"
                      />
                    </div>
                  </template>
                </UPopover>
              </template>
            </UInputDate>
            <template v-if="rangeError" #error>
              <span
                id="tracker-import-range-error"
                role="alert"
                data-testid="tracker-import-range-error"
              >
                {{ rangeError }}
              </span>
            </template>
          </UFormField>

          <!--
                With no Project scoped, one warning says so instead of a list repeating it on
                every row. As in the description, a `\n` in its help starts a line on a phone.
              -->
          <UAlert
            v-if="projectsLoaded && allUnscoped"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="t('trackerImport.allUnscopedWarning')"
            :description="t('trackerImport.allUnscopedHelp')"
            :ui="{ description: 'max-sm:whitespace-pre-line' }"
            :actions="[
              {
                label: t('trackerImport.setLinksButton'),
                to: '/projects',
                color: 'neutral',
                variant: 'outline',
                size: 'md',
                class: TOUCH_PILL_CLASS,
              },
            ]"
            data-testid="tracker-import-unscoped-help"
          />
          <!--
                Otherwise each target Project with its Remote project scope: a plain list on the
                dialog surface, flush with the fields, under captions in the table-header style
                (12px medium, muted). An unscoped Project reads "Whole tracker", muted.
              -->
          <div
            v-else-if="projectsLoaded && projects.length > 0"
            class="grid gap-1"
            data-testid="tracker-import-project-scopes"
          >
            <p class="m-0 flex items-baseline justify-between gap-3 text-xs font-medium text-muted">
              <span>{{ t('trackerImport.columnProject') }}</span>
              <span>{{ t('trackerImport.columnScope') }}</span>
            </p>
            <ul class="m-0 list-none divide-y divide-default p-0 text-sm">
              <li
                v-for="project in scopedProjects"
                :key="project.id"
                class="flex items-center justify-between gap-3 py-2"
              >
                <span class="truncate text-highlighted">{{ project.name }}</span>
                <span class="truncate text-default">{{ project.remoteProjectTitle }}</span>
              </li>
              <li
                v-for="project in unscopedProjects"
                :key="project.id"
                class="flex items-center justify-between gap-3 py-2"
                :data-testid="`tracker-import-unscoped-${project.id}`"
              >
                <span class="truncate text-highlighted">{{ project.name }}</span>
                <span class="shrink-0 text-muted">{{ t('trackerImport.wholeTracker') }}</span>
              </li>
            </ul>
            <p
              v-if="unscopedProjects.length > 0"
              class="m-0 mt-1 text-sm text-muted"
              data-testid="tracker-import-unscoped-note"
            >
              {{ t('trackerImport.unscopedHelp') }}
            </p>
          </div>
        </div>

        <!-- Scanning phase -->
        <div
          v-else-if="phase === 'scanning'"
          class="grid gap-2"
          data-testid="tracker-import-scanning"
        >
          <div role="status" aria-live="polite" class="text-sm font-medium">
            {{
              t('trackerImport.scanningProgress', {
                completed: scannedMonths,
                total: totalMonths,
              })
            }}
          </div>
          <UProgress :model-value="scannedMonths" :max="totalMonths || 1" />
        </div>

        <!-- Mapping phase -->
        <div
          v-else-if="phase === 'mapping'"
          class="grid gap-3"
          data-testid="tracker-import-mapping"
        >
          <p class="text-sm text-muted">{{ t('trackerImport.mappingDescription') }}</p>

          <p
            v-if="missingProjectIdHint"
            role="status"
            class="m-0 text-sm text-warning"
            data-testid="tracker-import-missing-project-id-hint"
          >
            {{ t('trackerImport.missingProjectIdHint') }}
          </p>

          <p
            v-if="mappingRows.length === 0"
            class="m-0 text-sm text-muted"
            data-testid="tracker-import-mapping-empty"
          >
            {{ t('trackerImport.mappingEmptyState') }}
          </p>

          <table v-else class="w-full text-sm" data-testid="tracker-import-mapping-table">
            <thead>
              <tr class="text-left text-muted">
                <th scope="col" class="py-1.5 pe-3">
                  {{ t('trackerImport.columnRemoteProject') }}
                </th>
                <th scope="col" class="py-1.5 pe-3 text-end">
                  {{ t('trackerImport.columnLogCount') }}
                </th>
                <th scope="col" class="py-1.5">{{ t('trackerImport.columnTarget') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in mappingRows"
                :key="row.remoteProjectId ?? 'none'"
                :data-testid="`tracker-import-mapping-row-${row.remoteProjectId ?? 'none'}`"
              >
                <td class="py-1.5 pe-3">
                  {{
                    row.remoteProjectId === null
                      ? t('trackerImport.noRemoteProjectIdLabel')
                      : (row.remoteProjectTitle ?? t('trackerImport.unknownRemoteProject'))
                  }}
                </td>
                <td class="py-1.5 pe-3 text-end tabular-nums">{{ row.logCount }}</td>
                <td class="py-1.5">
                  <USelect
                    :model-value="mappingSelection(row.remoteProjectId)"
                    :items="mappingTargetItems"
                    value-key="value"
                    label-key="label"
                    class="w-full"
                    :aria-label="`${t('trackerImport.columnTarget')}: ${
                      row.remoteProjectTitle ?? t('trackerImport.unknownRemoteProject')
                    }`"
                    :data-testid="`tracker-import-mapping-select-${row.remoteProjectId ?? 'none'}`"
                    @update:model-value="
                      (value) => setMappingSelection(row.remoteProjectId, value as string)
                    "
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Preview phase -->
        <div
          v-else-if="phase === 'preview'"
          class="grid gap-3"
          data-testid="tracker-import-preview"
        >
          <table class="w-full table-fixed text-sm" data-testid="tracker-import-preview-table">
            <thead>
              <tr class="text-left text-muted">
                <th scope="col" class="w-2/5 py-1.5 pe-3">
                  {{ t('trackerImport.columnRemoteProject') }}
                </th>
                <th scope="col" class="w-2/5 py-1.5 pe-3">
                  {{ t('trackerImport.columnLocalProject') }}
                </th>
                <th scope="col" class="w-1/10 py-1.5 pe-3 text-end">
                  {{ t('trackerImport.columnNew') }}
                </th>
                <th scope="col" class="w-1/10 py-1.5 text-end">
                  {{ t('trackerImport.columnLinked') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in previewRows"
                :key="row.key"
                :data-testid="`tracker-import-preview-row-${row.key}`"
              >
                <td class="truncate py-1.5 pe-3" :title="row.remoteProjectTitle ?? undefined">
                  {{ row.remoteProjectTitle ?? '-' }}
                </td>
                <td class="truncate py-1.5 pe-3" :title="row.localProjectName">
                  {{ row.localProjectName }}
                </td>
                <td class="py-1.5 pe-3 text-end tabular-nums">{{ row.wouldImport }}</td>
                <td class="py-1.5 text-end tabular-nums">{{ row.skippedExisting }}</td>
              </tr>
            </tbody>
          </table>

          <div
            class="flex justify-between text-sm font-medium"
            data-testid="tracker-import-preview-totals"
          >
            <span>{{ t('trackerImport.totalLabel') }}</span>
            <span>
              {{
                t('trackerImport.totalCounts', {
                  new: totalWouldImport,
                  linked: totalSkippedExisting,
                })
              }}
            </span>
          </div>

          <p
            v-if="totalUnassigned > 0"
            role="status"
            class="m-0 text-sm text-warning"
            data-testid="tracker-import-unmatched-hint"
          >
            {{ t('trackerImport.unmatchedHint', { count: totalUnassigned }) }}
          </p>

          <p
            v-if="hasNothingToImport"
            class="m-0 text-sm text-muted"
            data-testid="tracker-import-nothing-to-import"
          >
            {{ t('trackerImport.nothingToImport') }}
          </p>
        </div>

        <!-- Importing phase -->
        <div
          v-else-if="phase === 'importing'"
          class="grid gap-2"
          data-testid="tracker-import-importing"
        >
          <div role="status" aria-live="polite" class="text-sm font-medium">
            {{
              t('trackerImport.importingProgress', {
                completed: importedMonths,
                total: totalMonths,
              })
            }}
          </div>
          <UProgress :model-value="importedMonths" :max="totalMonths || 1" />
        </div>

        <!-- Done phase -->
        <div
          v-else-if="phase === 'done' && result"
          class="grid gap-2"
          data-testid="tracker-import-done"
        >
          <p role="status" class="m-0 flex items-center gap-2 font-medium">
            <UIcon name="i-lucide-check-circle" class="text-success" />
            {{ t('trackerImport.doneHeading') }}
          </p>
          <dl class="m-0 grid gap-1 text-sm">
            <div class="flex justify-between">
              <dt>{{ t('trackerImport.doneImportedLabel') }}</dt>
              <dd class="tabular-nums" data-testid="tracker-import-done-imported">
                {{ result.totalImported }}
              </dd>
            </div>
            <div class="flex justify-between">
              <dt>{{ t('trackerImport.doneLinkedLabel') }}</dt>
              <dd class="tabular-nums" data-testid="tracker-import-done-linked">
                {{ result.totalSkippedExisting }}
              </dd>
            </div>
            <div class="flex justify-between">
              <dt>{{ t('trackerImport.doneUnmatchedLabel') }}</dt>
              <dd class="tabular-nums" data-testid="tracker-import-done-unmatched">
                {{ result.totalUnmatched }}
              </dd>
            </div>
          </dl>
          <p class="m-0 text-sm text-muted">{{ t('trackerImport.syntheticTimesNote') }}</p>
        </div>

        <!-- Error phase -->
        <div
          v-else-if="phase === 'error' && errorState"
          class="grid gap-2"
          data-testid="tracker-import-error"
        >
          <p role="alert" class="m-0 flex items-center gap-2 text-error">
            <UIcon name="i-lucide-alert-triangle" />
            {{ t(errorState.messageKey) }}
          </p>
          <p class="m-0 text-sm text-muted" data-testid="tracker-import-committed-months">
            {{
              errorState.stage === 'import'
                ? t('trackerImport.errorCommittedMonthsImport', {
                    completed: errorState.monthsCompleted,
                    total: errorState.totalMonths,
                  })
                : t('trackerImport.errorCommittedMonthsScan')
            }}
          </p>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <template v-if="phase === 'range'">
          <UButton
            color="neutral"
            variant="outline"
            :class="DIALOG_ACTION_CLASS"
            :label="t('common.cancel')"
            data-testid="tracker-import-cancel"
            @click="closeDialog"
          />
          <UButton
            color="primary"
            :class="DIALOG_PRIMARY_ACTION_CLASS"
            :disabled="!projectsLoaded"
            :label="t('trackerImport.scanButton')"
            data-testid="tracker-import-scan"
            @click="submitRange"
          />
        </template>

        <template v-else-if="phase === 'scanning'">
          <UButton
            color="neutral"
            variant="outline"
            :class="DIALOG_ACTION_CLASS"
            :label="t('common.cancel')"
            data-testid="tracker-import-cancel-scan"
            @click="importState.cancelScan()"
          />
        </template>

        <template v-else-if="phase === 'mapping'">
          <UButton
            color="neutral"
            variant="outline"
            :class="DIALOG_ACTION_CLASS"
            :label="t('trackerImport.backButton')"
            data-testid="tracker-import-mapping-back"
            @click="backToRange"
          />
          <UButton
            color="primary"
            :class="DIALOG_PRIMARY_ACTION_CLASS"
            :loading="advancingToPreview"
            :label="t('trackerImport.continueButton')"
            data-testid="tracker-import-mapping-continue"
            @click="continueToPreview"
          />
        </template>

        <template v-else-if="phase === 'preview'">
          <UButton
            color="neutral"
            variant="outline"
            :class="DIALOG_ACTION_CLASS"
            :label="t('trackerImport.backButton')"
            data-testid="tracker-import-back"
            @click="importState.backToMapping()"
          />
          <UButton
            color="primary"
            :class="DIALOG_PRIMARY_ACTION_CLASS"
            :disabled="hasNothingToImport"
            :label="t('trackerImport.importButton', { count: totalWouldImport })"
            data-testid="tracker-import-confirm"
            @click="confirmImport"
          />
        </template>

        <template v-else-if="phase === 'done'">
          <UButton
            color="primary"
            :class="DIALOG_PRIMARY_ACTION_CLASS"
            :label="t('common.close')"
            data-testid="tracker-import-close"
            @click="closeDialog"
          />
        </template>

        <template v-else-if="phase === 'error'">
          <UButton
            color="neutral"
            variant="outline"
            :class="DIALOG_ACTION_CLASS"
            :label="t('common.close')"
            data-testid="tracker-import-error-close"
            @click="closeDialog"
          />
          <UButton
            color="primary"
            :class="DIALOG_PRIMARY_ACTION_CLASS"
            :label="t('common.retry')"
            data-testid="tracker-import-retry"
            @click="importState.retry()"
          />
        </template>
      </div>
    </template>
  </UModal>
</template>
