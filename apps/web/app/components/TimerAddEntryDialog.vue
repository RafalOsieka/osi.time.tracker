<script setup lang="ts">
import { CalendarDate, parseDate, parseTime, type Time } from '@internationalized/date';
import type { FormErrorEvent } from '@nuxt/ui';
import type {
  StartTimeEntryDto,
  TimeEntryDto,
  TimerAddEntryFormDto,
} from '~~/shared/types/time-entry';
import type { TitleProject, TitleTask } from '../utils/title-mention';

const { visible, timeZone } = defineProps<{
  visible: boolean;
  timeZone: string;
}>();

const emit = defineEmits<{ 'update:visible': [boolean]; added: [TimeEntryDto] }>();

const { t } = useI18n();
const toast = useAppToast();
const { $csrfFetch } = useNuxtApp();

const open = computed({
  get: () => visible,
  set: (value: boolean) => emit('update:visible', value),
});

function todayKey(): string {
  return localDayKeyFromInstant(new Date().toISOString(), timeZone);
}

const state = reactive<TimerAddEntryFormDto>({
  title: '',
  date: todayKey(),
  startTime: '09:00',
  endTime: '10:00',
});
const titleInput = useTemplateRef('titleInput');
const chipProject = ref<TitleProject | null>(null);
/** Suggestion picked from the overlay; binds the entry by identity until the text is edited. */
const pickedTask = ref<TitleTask | null>(null);
const rangeError = ref('');
const saving = ref(false);
const calendarOpen = ref(false);

// `state.date` stays the schema-validated `YYYY-MM-DD` string; the date field
// works in `CalendarDate` and converts at this boundary.
const dateValue = computed<CalendarDate | null>({
  get: () => (state.date ? parseDate(state.date) : null),
  set: (value) => {
    state.date = value ? value.toString() : '';
  },
});

function onSelectDate(value: CalendarDate | null) {
  calendarOpen.value = false;
  if (value) {
    dateValue.value = value;
  }
}

/** `HH:mm` bridge to `Time`, mirroring `dateValue` above (`state` keeps the schema-validated strings). */
const timesValue = computed<{ start: Time | undefined; end: Time | undefined }>({
  get: () => ({
    start: state.startTime ? parseTime(state.startTime) : undefined,
    end: state.endTime ? parseTime(state.endTime) : undefined,
  }),
  set: (value) => {
    state.startTime = value.start ? value.start.toString().slice(0, 5) : '';
    state.endTime = value.end ? value.end.toString().slice(0, 5) : '';
  },
});

const HH_MM = /^\d{2}:\d{2}$/;

/**
 * The entry's length for a complete, non-inverted range (wall clock on the chosen day), else null.
 * One of the cues that say what the entry will be.
 */
const previewDuration = computed(() => {
  if (!state.date || !HH_MM.test(state.startTime) || !HH_MM.test(state.endTime)) return null;
  const startedAt = Date.parse(wallClockToInstant(state.date, state.startTime, timeZone));
  const stoppedAt = Date.parse(wallClockToInstant(state.date, state.endTime, timeZone));
  if (!(stoppedAt >= startedAt)) return null;
  // The app's `h:mm`, as every duration it shows.
  return formatReportDuration(Math.floor((stoppedAt - startedAt) / 1000));
});

/** Whether the title came from the create-new-task option, for the "new Task" cue. */
const isNewTask = ref(false);

/** The timezone with its offset on the chosen date and start (DST applies), e.g. UTC+01:00. */
const zoneWithOffset = computed(() => {
  const time = HH_MM.test(state.startTime) ? state.startTime : '12:00';
  const at = state.date ? wallClockToInstant(state.date, time, timeZone) : new Date().toISOString();
  return timeZoneLabel(timeZone, at);
});

watch(
  () => visible,
  (visible) => {
    if (visible) {
      chipProject.value = null;
      pickedTask.value = null;
      state.title = '';
      state.date = todayKey();
      state.startTime = '09:00';
      state.endTime = '10:00';
      rangeError.value = '';
    }
  },
);

function close() {
  open.value = false;
}

function onError(event: FormErrorEvent) {
  const range = event.errors.find(
    (error) => error.name === 'endTime' || error.name === 'startTime' || error.name === 'date',
  );
  if (range?.message) {
    rangeError.value = t(range.message);
    return;
  }
  rangeError.value = '';
}

async function onSave() {
  rangeError.value = '';

  const commit = titleInput.value?.resolveCommit();
  if (!commit) return;

  const startedAt = wallClockToInstant(state.date, state.startTime, timeZone);
  const stoppedAt = wallClockToInstant(state.date, state.endTime, timeZone);

  saving.value = true;
  try {
    const body: StartTimeEntryDto = { startedAt, stoppedAt };
    if (commit.taskId) {
      body.taskId = commit.taskId;
    } else {
      body.title = commit.title || null;
      if (commit.projectId) body.projectId = commit.projectId;
    }
    const created = await $csrfFetch<TimeEntryDto>('/api/time-entries', {
      method: 'POST',
      body,
    });
    toast.success(t('timerView.addEntry.toastSuccessSummary'));
    close();
    emit('added', created);
  } catch (err) {
    const key = extractCaughtMessageKey(err, 'error.unexpected');
    toast.error(t(key));
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t('timerView.addEntry.dialogTitle')">
    <template #body>
      <UForm
        :schema="timerAddEntryFormSchema"
        :state="state"
        data-testid="add-entry-dialog"
        class="grid min-w-80 gap-4 max-sm:pointer-coarse:[&>[data-form-dialog-footer]]:mt-0"
        @submit="onSave"
        @error="onError"
      >
        <!--
          The help line says a new title is as welcome as an existing Task; once the create option
          is picked it says so ("Nowe zadanie") and names the entry's Project, or that it has none
          and how to pick one.
        -->
        <UFormField
          :label="t('timerView.addEntry.titleLabel')"
          :hint="t('common.optional')"
          :ui="{ help: 'mt-1.5 text-sm text-muted pointer-coarse:mt-2.5' }"
        >
          <template #help>
            <span
              v-if="isNewTask"
              class="flex flex-wrap items-center gap-x-2 gap-y-1"
              data-testid="add-entry-new-task"
            >
              <!-- A passive mark, so neutral; on the dialog's elevated dark surface it takes the
                   accented fill, since the soft fill is the surface's own. -->
              <UBadge
                color="neutral"
                variant="soft"
                size="md"
                class="rounded-full dark:bg-accented"
                :label="t('timerView.addEntry.newTaskBadge')"
              />
              <span v-if="chipProject">
                {{ t('timerView.addEntry.newTaskProject', { project: chipProject.name }) }}
              </span>
              <template v-else>
                <span class="pointer-coarse:hidden">
                  {{ t('timerView.addEntry.newTaskNoProject') }}
                </span>
                <!-- A touch keyboard keeps "@" on a second layer: under a coarse pointer "Pick
                     one" is a link, in the link tone, that opens the Project list the "@" opens.
                     The line sits 8px under the field there, room for the link's 44px target.
                -->
                <span class="hidden pointer-coarse:inline">
                  {{ t('timerView.addEntry.newTaskNoProjectTouch') }}
                  <UButton
                    color="neutral"
                    variant="link"
                    class="p-0 text-sm font-normal text-primary underline underline-offset-4"
                    :label="t('timerView.addEntry.newTaskPickOne')"
                    :aria-label="t('timerView.addEntry.newTaskPickProject')"
                    data-testid="add-entry-pick-project"
                    @click="titleInput?.openProjectList()"
                  />
                </span>
              </template>
            </span>
            <template v-else>{{ t('timerView.addEntry.titleHelp') }}</template>
          </template>
          <TaskTitleInput
            ref="titleInput"
            v-model:text="state.title"
            v-model:project="chipProject"
            v-model:task="pickedTask"
            v-model:new-task="isNewTask"
            class="w-full"
            eager
            chip-testid="add-entry-project"
            data-testid="add-entry-title-input"
          />
        </UFormField>

        <!--
          Date and range share the row 1:1, like the top bar's start editor, so neither field runs
          long for its short value. Under them, on one line 8px below the fields, both muted
          captions: under the date, the timezone the times are in; under the range, a mistyped
          range, else the entry's length it gives (caught before saving).
        -->
        <div class="grid grid-cols-2 gap-x-3 gap-y-2">
          <UFormField :label="t('timerView.addEntry.dateLabel')">
            <UInputDate
              v-model="dateValue"
              class="w-full"
              :ui="{ segment: 'data-[segment=literal]:text-current' }"
              :aria-label="t('timerView.addEntry.dateLabel')"
              data-testid="add-entry-date-input"
            >
              <template #trailing>
                <UPopover v-model:open="calendarOpen">
                  <UButton
                    color="neutral"
                    variant="link"
                    size="sm"
                    icon="i-lucide-calendar"
                    class="px-0"
                    :aria-label="t('common.openCalendar')"
                    data-testid="add-entry-calendar-button"
                  />
                  <template #content>
                    <div data-testid="add-entry-calendar">
                      <UCalendar
                        class="p-2"
                        :model-value="dateValue"
                        :aria-label="t('timerView.addEntry.dateLabel')"
                        @update:model-value="
                          (value) => onSelectDate(value instanceof CalendarDate ? value : null)
                        "
                      />
                    </div>
                  </template>
                </UPopover>
              </template>
            </UInputDate>
          </UFormField>
          <!-- Under a coarse pointer 16px clear on each side of the dash keep the start and the
               end two targets. On a phone the half-width field has no room for that: the dash
               keeps 12px each side and takes whatever space is left, centred, so the end time
               ends 12px from the edge as the start time starts. -->
          <UFormField :label="t('timerView.addEntry.timesLabel')">
            <TimeField
              v-model="timesValue"
              range
              :ui="{
                separator:
                  'pointer-coarse:px-4 max-sm:pointer-coarse:flex-1 max-sm:pointer-coarse:px-3 max-sm:pointer-coarse:text-center',
              }"
              :label="t('timerView.addEntry.timesLabel')"
              :invalid="!!rangeError"
              :describedby="rangeError ? 'add-entry-range-error' : undefined"
              testid="add-entry-time-input"
            />
          </UFormField>
          <!-- On a phone the two captions share one line under both fields, the zone at its start
               (wrapping rather than cut short) and the length at its end. -->
          <div
            class="col-span-2 row-start-2 grid grid-cols-subgrid max-sm:flex max-sm:items-start max-sm:justify-between max-sm:gap-x-3"
          >
            <div class="col-start-1 row-start-1 min-w-0 self-start">
              <TimeZoneNote :zone="zoneWithOffset" testid="add-entry-time-zone" />
            </div>
            <p
              v-if="rangeError"
              id="add-entry-range-error"
              class="col-start-2 row-start-1 m-0 self-start text-sm text-error"
              role="alert"
              data-testid="add-entry-range-error"
            >
              {{ rangeError }}
            </p>
            <p
              v-else-if="previewDuration"
              class="col-start-2 row-start-1 m-0 self-start text-xs/4 text-muted max-sm:shrink-0"
            >
              {{ t('timerView.addEntry.durationHint') }}
              <span class="ms-1 tabular-nums text-default" data-testid="add-entry-duration">
                {{ previewDuration }}
              </span>
            </p>
          </div>
        </div>

        <FormDialogFooter
          :cancel-label="t('common.cancel')"
          :save-label="t('timerView.addEntry.saveButton')"
          :saving="saving"
          @cancel="close"
        />
      </UForm>
    </template>
  </UModal>
</template>
