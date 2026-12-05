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
/** Below `sm` the elapsed time gives its room to the Project while the Task field has the focus. */
const titleFocused = shallowRef(false);
const phone = useMediaQuery(PHONE_MEDIA_QUERY);
/**
 * The idle field's placeholder: on a phone at rest the question alone, which fits the pill; the
 * "@" hint joins it once the empty field has the focus.
 */
const idlePlaceholder = computed(() =>
  phone.value && !titleFocused.value
    ? t('timer.titlePlaceholderShort')
    : t('timer.titlePlaceholder'),
);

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
    class="flex h-10 w-full min-w-0 items-center gap-2.5 max-sm:gap-1 rounded-full bg-default ps-4 pe-1 ring pointer-coarse:h-12 pointer-coarse:pe-0.5 ring-inset transition-colors focus-within:ring-2 focus-within:ring-primary"
    :class="isRunning ? 'ring-default' : 'ring-accented'"
    data-testid="app-timer"
  >
    <!--
      One pill frames the whole timer, its round start or stop nested in the right cap. Idle: a
      field with the 3:1 outline. Running: calm, the card surface with a hairline edge, emerald only
      on the dot and Stop; the Task in medium weight, its Project as muted text after a " · ", the
      elapsed time in the highlighted text colour. On a phone the Project shows only while the field
      has the focus, so at rest the pill is the dot, the Task, the elapsed time and Stop, on one
      rhythm: 8px from the dot to the Task, 12px to the time, 8px to Stop. While the field has the
      focus the elapsed time steps aside for the Project (dot, Task, Project, Stop), and an idle
      pill leaves out its dimmed zeros, so the placeholder reads whole.
    -->
    <span v-if="isRunning" class="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
    <div class="flex min-w-0 flex-1 self-stretch">
      <TaskTitleInput
        ref="titleInput"
        v-model:text="inputText"
        v-model:project="chipProject"
        v-model:task="boundTask"
        :disabled="isLoading"
        :placeholder="isRunning ? undefined : idlePlaceholder"
        :aria-label="t('timer.titleLabel')"
        bare
        :strong="isRunning"
        chip-testid="timer-project"
        data-testid="timer-title-input"
        @pick-project="onPickProject"
        @remove-project="onRemoveProject"
        @pick-task="onPickTask"
        @blur="onBlur"
        @enter="onEnter"
        @focus-within="titleFocused = $event"
      />
    </div>

    <!--
      Always UButton for a consistent size, with tabular figures so a ticking time never shifts.
      Idle: disabled (no popover), its zeros dimmed. Running: opens the start-time editor below the
      top bar, 8px under it, its end edge on the pill's outer edge (the line of the cards' right
      edge), so the whole bar stays in view and the editor covers the page header's button whole.
      On a phone it runs the gutter, 16px from both screen edges.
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
        class="h-7 min-w-[5.5rem] justify-center max-sm:min-w-0 max-sm:px-1 rounded-md text-sm font-semibold tabular-nums disabled:opacity-100"
        :class="[
          isRunning
            ? 'text-highlighted hover:text-highlighted active:text-highlighted'
            : 'text-dimmed disabled:text-dimmed',
          startEditorOpen && 'bg-wash',
          (!isRunning || titleFocused) && 'max-sm:hidden',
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
          class="grid w-[22rem] grid-cols-[minmax(0,1fr)_6.5rem] gap-3 p-4 outline-none max-sm:w-[calc(100vw-2rem)]"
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
          <!-- 16px under the zone line, a popover's step before its actions row. -->
          <div class="col-span-full mt-1 flex justify-end gap-2">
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
      2px in. Stopping is not destructive, so it is never red.
    -->
    <UTooltip :text="isRunning ? t('timer.stop') : t('timer.start')" :content="{ side: 'top' }">
      <UButton
        square
        size="md"
        variant="solid"
        class="size-8 justify-center rounded-full"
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
