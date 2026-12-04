<script setup lang="ts">
import {
  CalendarDate,
  parseDate,
  Time,
  toCalendarDateTime,
  toZoned,
} from '@internationalized/date';
import type { TitleProject, TitleTask } from '../utils/title-mention';

const { t } = useI18n();
const { running, elapsedSeconds, loading, start, stop, updateTitle, updateStartedAt } = useTimer();
const { effective } = useProfile();

const title = ref('');
const editedTitle = ref('');
/** Suggestion bound to the title text, if any. */
const boundTask = ref<TitleTask | null>(null);
/** Project chip. */
const chipProject = ref<TitleProject | null>(null);
const titleInput = useTemplateRef('titleInput');
const starting = ref(false);
const stopping = ref(false);

const startEditorOpen = ref(false);
const startCalendarOpen = ref(false);
const startDate = shallowRef<CalendarDate | null>(null);
const startTime = shallowRef<Time | null>(null);
const startEditorError = ref('');
const savingStartedAt = ref(false);
const timerPill = useTemplateRef<HTMLElement>('timerPill');
/** The gap between the top bar's bottom edge and the start editor. */
const START_EDITOR_GAP_PX = 8;
/** The start editor's distance from the timer's pill: down past the top bar, then the gap. */
const startEditorOffset = shallowRef(START_EDITOR_GAP_PX);

const isRunning = computed(() => running.value !== null);
/**
 * Below `sm` a running timer with a Project takes two lines: the Task and elapsed time, then the
 * Project with its remove control, Stop centred on both. From `sm` (and idle, or without a
 * Project) the pill is one line.
 */
const twoLine = computed(() => isRunning.value && chipProject.value !== null);
const isLoading = computed(() => loading.value);

/** The running entry's title while a timer runs, the draft otherwise. */
const inputText = computed({
  get: () => (isRunning.value ? editedTitle.value : title.value),
  set: (value: string) => {
    if (isRunning.value) {
      editedTitle.value = value;
    } else {
      title.value = value;
    }
  },
});

watch(
  () => running.value?.taskName ?? null,
  (taskName) => {
    editedTitle.value = taskName ?? '';
    const taskId = running.value?.taskId;
    boundTask.value = taskId && taskName ? { id: taskId, name: taskName } : null;
  },
  { immediate: true },
);

// The chip follows the running entry's project and resets when the timer stops.
watch(
  () => running.value,
  (entry) => {
    chipProject.value =
      entry?.projectId && entry.projectName
        ? { id: entry.projectId, name: entry.projectName }
        : null;
  },
  { immediate: true },
);

// Close start editor if the timer stops while the popover is open.
watch(isRunning, (running) => {
  if (!running) {
    startEditorOpen.value = false;
  }
});

function onPickProject(project: TitleProject, strippedText: string) {
  // Untitled entries cannot carry a project: keep the chip locally.
  if (isRunning.value && strippedText.trim()) {
    void updateTitle(strippedText, null, project.id);
  }
}

function onRemoveProject() {
  if (isRunning.value && editedTitle.value.trim()) {
    boundTask.value = null;
    void updateTitle(editedTitle.value, null, null);
  }
}

function onPickTask(task: TitleTask) {
  if (isRunning.value) {
    void updateTitle(task.name, task.id);
  }
}

const elapsedLabel = computed(() => formatDuration(elapsedSeconds.value));

async function onToggle() {
  if (isRunning.value) {
    stopping.value = true;
    try {
      await stop();
    } finally {
      stopping.value = false;
    }
  } else {
    starting.value = true;
    try {
      const commit = titleInput.value?.resolveCommit();
      if (!commit) return;
      await start(commit.title || undefined, commit.projectId, commit.taskId);
      title.value = '';
    } finally {
      starting.value = false;
    }
  }
}

/** Commits the running entry's title with the chip's project, sent explicitly. */
async function commitRunningTitle() {
  const commit = titleInput.value?.resolveCommit();
  if (!commit) return;
  if (commit.taskId) {
    await updateTitle(editedTitle.value, commit.taskId);
    return;
  }
  if (commit.resolved) {
    chipProject.value = commit.resolved;
    editedTitle.value = commit.title;
  }
  await updateTitle(commit.title, null, commit.title ? (commit.projectId ?? null) : undefined);
}

async function onBlur() {
  if (isRunning.value) {
    await commitRunningTitle();
  }
}

async function onEnter() {
  if (isRunning.value) {
    await commitRunningTitle();
  } else if (!loading.value) {
    await onToggle();
  }
}

/** Measures how far the top bar reaches below the pill, so the editor opens below the bar. */
function measureStartEditorOffset() {
  const anchor = timerPill.value;
  const bar = anchor?.closest('[data-testid="app-topbar"]');
  const inset =
    anchor && bar ? bar.getBoundingClientRect().bottom - anchor.getBoundingClientRect().bottom : 0;
  startEditorOffset.value = Math.max(0, inset) + START_EDITOR_GAP_PX;
}

const coarse = useCoarsePointer();
const startEditorGroup = useTemplateRef<HTMLElement>('startEditorGroup');

/**
 * Under a coarse pointer the start editor opens with the focus on itself, not on the date: a
 * focused field would bring up the on-screen keyboard over it before a field is tapped.
 */
function onStartEditorAutoFocus(event: Event) {
  if (!coarse.value) return;
  event.preventDefault();
  startEditorGroup.value?.focus();
}

function openStartEditor() {
  if (!running.value) return;
  measureStartEditorOffset();
  const current = instantToZoned(running.value.startedAt, effective.value.timeZone);
  startDate.value = parseDate(current.toPlainDate().toString());
  startTime.value = new Time(current.hour, current.minute);
  startEditorError.value = '';
  startEditorOpen.value = true;
}

function onSelectStartDate(value: CalendarDate | null) {
  startCalendarOpen.value = false;
  if (value) {
    startDate.value = value;
  }
}

function combineStartedAt(): string | null {
  if (!startDate.value || !startTime.value) return null;
  const combined = toZoned(
    toCalendarDateTime(startDate.value, startTime.value),
    effective.value.timeZone,
    'compatible',
  );
  return combined.toDate().toISOString();
}

/**
 * The effective timezone with its offset at the chosen start, so the wall-clock values are
 * unambiguous: shown as the zone after a globe glyph, read out with its "Time zone:" prefix.
 */
const startTimeZone = computed(() => {
  const at = combineStartedAt() ?? running.value?.startedAt;
  return at ? timeZoneLabel(effective.value.timeZone, at) : '';
});

async function onSaveStartedAt() {
  const combined = combineStartedAt();
  if (!combined) return;
  if (new Date(combined).getTime() > Date.now()) {
    startEditorError.value = t('error.timeEntryStartedAtInFuture');
    return;
  }
  savingStartedAt.value = true;
  try {
    await updateStartedAt(combined);
    startEditorOpen.value = false;
  } catch (err) {
    startEditorError.value = t(extractCaughtMessageKey(err, 'error.unexpected'));
  } finally {
    savingStartedAt.value = false;
  }
}
</script>

<template>
  <div
    ref="timerPill"
    class="w-full min-w-0 items-center gap-2.5 bg-default ps-4 ring ring-inset transition-colors focus-within:ring-2 focus-within:ring-primary"
    :class="[
      isRunning ? 'ring-default' : 'ring-accented',
      twoLine
        ? 'max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] max-sm:gap-x-2 max-sm:gap-y-0 max-sm:rounded-3xl max-sm:py-0.5 max-sm:pe-4 sm:flex sm:h-10 sm:rounded-full sm:pe-1 sm:pointer-coarse:h-12 sm:pointer-coarse:pe-0.5'
        : 'flex h-10 rounded-full pe-1 pointer-coarse:h-12 pointer-coarse:pe-0.5',
    ]"
    data-testid="app-timer"
  >
    <!--
      One pill frames the whole timer, its round start or stop nested in the right cap. Idle: a
      field with the 3:1 outline. Running: calm, the card surface with a hairline edge, emerald only
      on the dot and Stop; the Task in medium weight, its Project as muted text after a " · ", the
      elapsed time in the highlighted text colour. On a phone, with a Project, it takes two lines
      whose 44px bands meet, both running to 8px before Stop, which stays centred on the pill's
      height, as far in from its end as the dot from its start: line 1 the dot and the Task; line
      2, from the dot's edge, the Project and its remove control, then the elapsed time. Line 1's
      text sits low in its band and line 2's high, so the two read as one block, about 28px apart.
    -->
    <span
      v-if="isRunning"
      class="size-2 shrink-0 rounded-full bg-primary"
      :class="twoLine && 'max-sm:col-start-1 max-sm:row-start-1 max-sm:mb-3 max-sm:self-end'"
      aria-hidden="true"
    />
    <div class="flex min-w-0 flex-1 self-stretch" :class="twoLine && 'max-sm:contents'">
      <TaskTitleInput
        ref="titleInput"
        v-model:text="inputText"
        v-model:project="chipProject"
        v-model:task="boundTask"
        :disabled="isLoading"
        :placeholder="isRunning ? undefined : t('timer.titlePlaceholder')"
        :aria-label="t('timer.titleLabel')"
        bare
        :strong="isRunning"
        :stacked="isRunning"
        chip-testid="timer-project"
        data-testid="timer-title-input"
        @pick-project="onPickProject"
        @remove-project="onRemoveProject"
        @pick-task="onPickTask"
        @blur="onBlur"
        @enter="onEnter"
      />
    </div>

    <!--
      Always UButton for a consistent size, with tabular figures so a ticking time never shifts.
      Idle: disabled (no popover), its zeros dimmed. Running: opens the start-time editor below the
      top bar, 8px under it, its end edge on the pill's outer edge (the line of the cards' right
      edge), so the whole bar stays in view and the editor covers the page header's button whole.
    -->
    <UPopover
      v-model:open="startEditorOpen"
      :reference="timerPill ?? undefined"
      :content="{
        side: 'bottom',
        align: 'end',
        sideOffset: startEditorOffset,
        collisionPadding: { top: 8, right: 16, bottom: 16, left: 16 },
        onOpenAutoFocus: onStartEditorAutoFocus,
      }"
    >
      <UButton
        color="neutral"
        variant="link"
        class="h-7 min-w-[5.5rem] justify-center rounded-md text-sm font-semibold tabular-nums disabled:opacity-100"
        :class="[
          twoLine &&
            'max-sm:col-start-3 max-sm:row-start-2 max-sm:h-11 max-sm:min-w-0 max-sm:items-start max-sm:justify-self-end max-sm:px-0 max-sm:pt-0.5 max-sm:pb-0',
          isRunning
            ? 'text-highlighted hover:text-highlighted active:text-highlighted'
            : 'text-dimmed disabled:text-dimmed',
          startEditorOpen && 'bg-wash',
        ]"
        role="timer"
        :label="elapsedLabel"
        :aria-label="isRunning ? t('timer.editStartLabel') : t('timer.elapsedLabel')"
        :disabled="!isRunning"
        data-testid="timer-elapsed"
        @click="openStartEditor"
      />
      <template #content>
        <div
          ref="startEditorGroup"
          role="group"
          tabindex="-1"
          aria-labelledby="timer-start-editor-heading"
          class="grid w-[22rem] grid-cols-[minmax(0,1fr)_6.5rem] gap-3 p-4 outline-none"
          data-testid="timer-start-editor-popover"
        >
          <!-- The heading, Date and Time on one row, the zone of the clock times under them, then
               Cancel and Save alone on a row at the end. -->
          <h3
            id="timer-start-editor-heading"
            class="col-span-full m-0 text-sm font-semibold text-highlighted"
          >
            {{ t('timer.startEditor.heading') }}
          </h3>
          <UFormField :label="t('timer.startEditor.dateLabel')" name="startDate">
            <UInputDate
              v-model="startDate"
              class="w-full"
              :ui="{ segment: 'data-[segment=literal]:text-current' }"
              :aria-label="t('timer.startEditor.dateLabel')"
              data-testid="timer-start-editor-date-input"
            >
              <template #trailing>
                <UPopover v-model:open="startCalendarOpen">
                  <UButton
                    color="neutral"
                    variant="link"
                    size="sm"
                    icon="i-lucide-calendar"
                    class="px-0"
                    :aria-label="t('common.openCalendar')"
                    data-testid="timer-start-editor-calendar-button"
                  />
                  <template #content>
                    <div data-testid="timer-start-editor-calendar">
                      <UCalendar
                        class="p-2"
                        :model-value="startDate"
                        :aria-label="t('timer.startEditor.dateLabel')"
                        @update:model-value="
                          (value) => onSelectStartDate(value instanceof CalendarDate ? value : null)
                        "
                      />
                    </div>
                  </template>
                </UPopover>
              </template>
            </UInputDate>
          </UFormField>
          <UFormField :label="t('timer.startEditor.timeLabel')" name="startTime">
            <TimeField
              v-model="startTime"
              class="w-full"
              :label="t('timer.startEditor.timeLabel')"
              testid="timer-start-editor-time-input"
            />
          </UFormField>
          <p
            v-if="startEditorError"
            class="col-span-full m-0 text-sm text-error"
            role="alert"
            data-testid="timer-start-editor-error"
          >
            {{ startEditorError }}
          </p>
          <div class="col-span-full -mt-2 min-w-0">
            <TimeZoneNote :zone="startTimeZone" testid="timer-start-editor-time-zone" />
          </div>
          <div class="col-span-full flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="outline"
              :class="DIALOG_ACTION_CLASS"
              :label="t('common.cancel')"
              data-testid="timer-start-editor-cancel-button"
              @click="startEditorOpen = false"
            />
            <UButton
              :class="DIALOG_PRIMARY_ACTION_CLASS"
              :label="t('common.save')"
              :loading="savingStartedAt"
              :disabled="!startDate || !startTime"
              data-testid="timer-start-editor-save-button"
              @click="onSaveStartedAt"
            />
          </div>
        </div>
      </template>
    </UPopover>

    <!--
      A 32px round solid primary control, the Timer view's running-row Stop, in the 40px pill: the
      same 4px inset from its top, bottom and right edges, running (stop) or idle (play). Under a
      coarse pointer it is 44px (the theme's touch size, as on the running row) in a 48px pill,
      2px in; on a phone's two-line pill it stays centred on both lines, 16px from the pill's end. Stopping is not
      destructive, so it is never red.
    -->
    <UTooltip :text="isRunning ? t('timer.stop') : t('timer.start')" :content="{ side: 'top' }">
      <UButton
        square
        size="md"
        variant="solid"
        class="size-8 justify-center rounded-full"
        :class="
          twoLine && 'max-sm:col-start-4 max-sm:row-span-2 max-sm:row-start-1 max-sm:self-center'
        "
        :ui="{ leadingIcon: 'size-4' }"
        :icon="isRunning ? undefined : 'i-lucide-play'"
        :aria-label="isRunning ? t('timer.stop') : t('timer.start')"
        color="primary"
        :loading="starting || stopping"
        :disabled="isLoading"
        :aria-pressed="isRunning"
        data-testid="timer-toggle-button"
        @click="onToggle"
      >
        <template v-if="isRunning && !starting && !stopping" #leading>
          <StopGlyph />
        </template>
      </UButton>
    </UTooltip>
  </div>
</template>
