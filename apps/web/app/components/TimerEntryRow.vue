<script setup lang="ts">
import type { ZonedDateTime } from '@internationalized/date';
import type { TimeEntryDto } from '../../shared/types/time-entry';
import type { ColumnDefinition } from './ColumnList.vue';

const {
  entry,
  now,
  timeZone = 'UTC',
  columns,
} = defineProps<{
  columns: ReadonlyArray<
    ColumnDefinition<'toggle' | 'count' | 'title' | 'project' | 'issue' | 'duration' | 'action'>
  >;
  entry: TimeEntryDto;
  now: number;
  timeZone?: string;
}>();

const emit = defineEmits<{ changed: []; deleted: [] }>();

const { t } = useI18n();
const toast = useAppToast();
const confirm = useAppConfirm();
const { $csrfFetch } = useNuxtApp();

const editingField = ref<'title' | null>(null);
const titleValue = ref(entry.taskName ?? '');
const deleting = ref(false);

type EntryTimes = { start: ZonedDateTime; end: ZonedDateTime | undefined };

function deriveTimesFromEntry(): EntryTimes {
  return {
    start: instantToZonedDateTime(entry.startedAt, timeZone),
    end: entry.stoppedAt ? instantToZonedDateTime(entry.stoppedAt, timeZone) : undefined,
  };
}

// The field's own live draft; resynced from the entry whenever the parent
// refreshes it (a successful commit, or a revert after a failed one).
const timesModel = shallowRef<EntryTimes>(deriveTimesFromEntry());

watch(
  () => [entry.startedAt, entry.stoppedAt, timeZone],
  () => {
    timesModel.value = deriveTimesFromEntry();
  },
);

// The running entry keeps its ticking seconds, like the top bar; a stopped one reads `H:MM`.
const durationLabel = computed(() =>
  entry.stoppedAt
    ? formatReportDuration(entryDurationSeconds(entry, now))
    : formatDuration(entryDurationSeconds(entry, now)),
);
/** Invisible text that gives the running entry's "now" the width of an HH:mm end time. */
const TIME_SIZER = '00:00';

/**
 * The times read as plain tabular text in a quiet row field (`row-field`), as wide as its text, which
 * is the same in every row (tabular figures, "now" in an end time's width), so every row's range has
 * one width. The digits sit 12px from both ends (11px plus a segment's 1px pad). A stopped entry's
 * range field is the frame; a running entry's frame holds its start field and "now".
 */
const TIME_FRAME = 'row-field flex h-8 w-full items-center ps-2.75 pe-2.75';
// `md:text-sm` outranks the field size's own `md:text-xs`.
const TIME_TEXT = 'text-sm md:text-sm text-default tabular-nums';
/** Tight segments like a plain "08:00 – 08:30" label; each keeps a small hover/focus pad. */
const TIME_SEGMENT = 'px-px data-[segment=literal]:px-0 not-data-[segment=literal]:w-auto';

const rangeFieldUi = {
  base: `gap-0 ${TIME_FRAME} ${TIME_TEXT}`,
  segment: TIME_SEGMENT,
};
const startFieldUi = { base: `gap-0 p-0 ${TIME_TEXT}`, segment: TIME_SEGMENT };

/** Opens the inline title editor in the row; the Task's title is the group's, so it rests hidden. */
async function startEditTitle() {
  editingField.value = null;
  titleValue.value = entry.taskName ?? '';
  editingField.value = 'title';
  await nextTick();
  document
    .querySelector<HTMLInputElement>(`[data-testid="timer-entry-title-input-${entry.id}"]`)
    ?.focus();
}

/** Escape closes the editor and hands the focus back to its trigger. */
async function cancelEdit() {
  editingField.value = null;
  await nextTick();
  document.querySelector<HTMLElement>(`[data-testid="timer-entry-title-${entry.id}"]`)?.focus();
}

async function commitTitle() {
  if (editingField.value !== 'title') {
    return;
  }
  editingField.value = null;
  const trimmed = titleValue.value.trim();
  const normalized = trimmed.length > 0 ? trimmed : null;
  if (normalized === (entry.taskName ?? null)) {
    return;
  }
  try {
    const updated = await $csrfFetch<TimeEntryDto>(`/api/time-entries/${entry.id}`, {
      method: 'PATCH',
      body: { title: normalized },
    });
    if (updated.taskId !== entry.taskId) {
      emit('changed');
    }
  } catch (err) {
    const key = extractCaughtMessageKey(err, 'error.unexpected');
    toast.error(t(key));
    titleValue.value = entry.taskName ?? '';
  }
}

/**
 * Sends only the bound(s) that actually changed from the entry's stored
 * instants; `TimeField` already reports an unchanged commit by not firing at
 * all, so reaching here means at least one side moved.
 */
type TimeEntryTimesPatch = Partial<Pick<TimeEntryDto, 'startedAt' | 'stoppedAt'>>;

async function commitTimes() {
  if (!timesModel.value.start) {
    return;
  }
  const patch: TimeEntryTimesPatch = {};
  const startedAt = zonedDateTimeToInstant(timesModel.value.start);
  if (startedAt !== entry.startedAt) {
    patch.startedAt = startedAt;
  }
  if (timesModel.value.end) {
    const stoppedAt = zonedDateTimeToInstant(timesModel.value.end);
    if (stoppedAt !== entry.stoppedAt) {
      patch.stoppedAt = stoppedAt;
    }
  }
  if (Object.keys(patch).length === 0) {
    return;
  }

  try {
    await $csrfFetch<TimeEntryDto>(`/api/time-entries/${entry.id}`, {
      method: 'PATCH',
      body: patch,
    });
    emit('changed');
  } catch (err) {
    const key = extractCaughtMessageKey(err, 'error.unexpected');
    toast.error(t(key));
    // KNOWN LIMITATION (accepted, not fixed): this correctly resets the
    // underlying value, but reka-ui 2.10.4's range TimeRangeFieldRoot seeds
    // its rendered segments from an internal ref once at mount and never
    // re-syncs them from a later external modelValue change (unlike its
    // single-value TimeFieldRoot, which is a properly controlled component).
    // So a stopped entry's row keeps showing the rejected value until it
    // remounts, even though `timesModel` (and the entry's stored instants)
    // are correct.
    timesModel.value = deriveTimesFromEntry();
  }
}

async function onDelete() {
  const accepted = await confirm({
    title: t('timerView.entryRow.deleteConfirmHeader'),
    description: t('timerView.entryRow.deleteConfirmMessage'),
    confirmLabel: t('timerView.entryRow.deleteConfirmAccept'),
    cancelLabel: t('common.cancel'),
  });
  if (!accepted) {
    return;
  }
  deleting.value = true;
  try {
    await $csrfFetch(`/api/time-entries/${entry.id}`, { method: 'DELETE' });
    emit('deleted');
  } catch (err) {
    const key = extractCaughtMessageKey(err, 'error.unexpected');
    toast.error(t(key));
  } finally {
    deleting.value = false;
  }
}
</script>

<template>
  <!--
    On a phone the entry keeps one line on tracks of its own: a lead lane as wide as the group's
    chevron and count lanes less the field's 12px text inset, so the times' text starts on the
    Task text's edge; the times and the title pencil; the duration ending on the groups' duration
    lane; then Delete in the action lane.
  -->
  <ColumnRow
    kind="sub"
    class="py-1 [--narrow-cols:2.5rem_minmax(0,1fr)_auto_max(2rem,var(--touch-target-min))]"
    :data-testid="`timer-entry-${entry.id}`"
  >
    <!--
      The row leads with its times, the frame starting on the Task title's text edge, so the
      entries read as nested under their group: a stopped entry's range field, or a running entry's
      start field with a separator and "now" centred in a box sized by an invisible `00:00`, so
      starts, dashes and ends line up. The title editor's pencil follows the times, and while the
      title is edited, its editor follows the pencil.
    -->
    <ColumnCell
      :columns="columns"
      col="title"
      to="project"
      :narrow="{ col: [2, 3], row: 1 }"
      class="flex min-w-0 items-center gap-2"
    >
      <div data-entry-times-slot class="flex w-fit shrink-0">
        <TimeField
          v-if="entry.stoppedAt"
          v-model="timesModel"
          range
          clamp-seconds
          size="sm"
          variant="none"
          :ui="rangeFieldUi"
          :separator="t('timerView.entryRow.separator')"
          :label="t('timerView.entryRow.timesLabel')"
          :testid="`timer-entry-times-${entry.id}`"
          class="w-full"
          @commit="commitTimes"
        />
        <div v-else :class="[TIME_FRAME, TIME_TEXT]">
          <TimeField
            v-model="timesModel.start"
            size="sm"
            variant="none"
            :ui="startFieldUi"
            :label="t('timerView.entryRow.startLabel')"
            :testid="`timer-entry-times-${entry.id}`"
            class="w-auto shrink-0"
            @commit="commitTimes"
          />
          <span class="px-1.5 text-muted" aria-hidden="true">
            {{ t('timerView.entryRow.separator') }}
          </span>
          <!-- No padding: the end field's 1px segment pads go under its ":" (pulled 2px into
               them), so its width is the digits' and the ":"'s alone, as the sizer's. -->
          <span class="relative inline-block">
            <span class="invisible" aria-hidden="true">{{ TIME_SIZER }}</span>
            <span class="absolute inset-0 text-center text-primary">
              {{ t('timerView.entryRow.nowLabel') }}
            </span>
          </span>
        </div>
      </div>
      <!-- The title editor's quiet trigger, right after the times it belongs with; under a coarse
           pointer a 44px target, 8px clear of the 44px times field. -->
      <UTooltip :text="t('timerView.entryRow.editTitleLabel')" :content="{ side: 'top' }">
        <UButton
          icon="i-lucide-pencil"
          variant="ghost"
          square
          size="sm"
          color="neutral"
          class="size-7 shrink-0 justify-center text-muted hover:text-primary focus-visible:text-primary pointer-coarse:size-11"
          :ui="{ leadingIcon: 'size-4' }"
          :aria-label="t('timerView.entryRow.editTitleLabel')"
          :aria-pressed="editingField === 'title'"
          :data-testid="`timer-entry-title-${entry.id}`"
          @click="startEditTitle"
        />
      </UTooltip>
      <InlineEditText
        v-if="editingField === 'title'"
        v-model="titleValue"
        editing
        class="flex-1"
        :display-value="entry.taskName ?? ''"
        :placeholder="t('timerView.noTask')"
        :field-label="t('timerView.entryRow.titleLabel')"
        :display-testid="`timer-entry-title-display-${entry.id}`"
        :input-testid="`timer-entry-title-input-${entry.id}`"
        @commit="commitTitle"
        @cancel="cancelEdit"
      />
    </ColumnCell>

    <ColumnCell
      :columns="columns"
      col="duration"
      align="end"
      :narrow="{ col: [3, 4], row: 1 }"
      class="text-sm tabular-nums"
      :class="entry.stoppedAt ? 'text-muted' : 'font-medium text-primary'"
      :data-testid="`timer-entry-duration-${entry.id}`"
    >
      {{ durationLabel }}
    </ColumnCell>

    <ColumnCell
      :columns="columns"
      col="action"
      :narrow="{ col: [4, 5], row: 1 }"
      class="flex justify-center"
    >
      <UTooltip :text="t('timerView.entryRow.deleteLabel')" :content="{ side: 'top' }">
        <!--
          A quiet 28px round ghost icon, the denser size of the row actions for the expanded block:
          neutral at rest, red on hover and focus.
        -->
        <UButton
          icon="i-lucide-trash-2"
          variant="ghost"
          square
          size="sm"
          color="neutral"
          class="size-7 justify-center text-muted hover:bg-error/10 hover:text-error focus-visible:text-error"
          :ui="{ leadingIcon: 'size-4' }"
          :aria-label="t('timerView.entryRow.deleteLabel')"
          :loading="deleting"
          :data-testid="`timer-entry-delete-${entry.id}`"
          @click="onDelete"
        />
      </UTooltip>
    </ColumnCell>
  </ColumnRow>
</template>
