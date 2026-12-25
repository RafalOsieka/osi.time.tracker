<script setup lang="ts">
import type { TimerViewGroup } from '~/utils/timer-view-grouping';
import type { RemoteIssueScope } from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerDto } from '../../shared/types/tracker';
import type { ColumnDefinition } from './ColumnList.vue';

const {
  group,
  isLive,
  now,
  timeZone,
  editorKey,
  activeEditorKey = null,
  projectOptions = [],
  tracker = null,
  scope = null,
  dayLabel = undefined,
  columns,
} = defineProps<{
  columns: ReadonlyArray<
    ColumnDefinition<'toggle' | 'count' | 'title' | 'project' | 'issue' | 'duration' | 'action'>
  >;
  group: TimerViewGroup;
  isLive: boolean;
  /** Current time for the running entry's live duration; constant for groups without one. */
  now: number;
  timeZone: string;
  editorKey: string;
  activeEditorKey?: string | null;
  projectOptions?: Array<ProjectDto>;
  tracker?: TrackerDto | null;
  /** The owning project's remote project scope, if any. */
  scope?: (RemoteIssueScope & { remoteProjectTitle: string }) | null;
  /** The group's day in words, named by the issue picker as the day a link applies to. */
  dayLabel?: string;
}>();

const emit = defineEmits<{
  continue: [];
  stop: [];
  'entry-changed': [];
  'entry-deleted': [];
  'editing-started': [];
}>();

const { t } = useI18n();
const toast = useAppToast();
const { $csrfFetch } = useNuxtApp();

const expanded = ref(false);
const entriesId = computed(() => `timer-group-entries-${group.key}`);
/** The duration cell: the issue picker lines its popover up with this column's end. */
const durationCell = useTemplateRef<HTMLElement>('durationCell');
const editingTitle = ref(false);
const titleValue = ref('');
const projectSelectOpen = ref(false);
watch(
  () => activeEditorKey,
  (activeKey) => {
    if (activeKey === editorKey) {
      return;
    }
    editingTitle.value = false;
    projectSelectOpen.value = false;
  },
);

const contextLabel = computed(() => group.projectName ?? null);

const projectSelectOptions = computed(() => {
  if (!group.projectId || projectOptions.some((p) => p.id === group.projectId)) {
    return projectOptions;
  }
  return [
    ...projectOptions,
    {
      id: group.projectId,
      name: group.projectName ?? '',
      trackerId: null,
      trackerName: null,
      remoteProjectId: null,
      remoteProjectTitle: null,
      createdAt: '',
    },
  ];
});

async function beginTitleEdit() {
  emit('editing-started');
  projectSelectOpen.value = false;
  titleValue.value = group.taskName ?? '';
  editingTitle.value = true;
  await nextTick();
  document
    .querySelector<HTMLInputElement>(`[data-testid="timer-group-title-input-${group.key}"]`)
    ?.focus();
}

function cancelTitleEdit() {
  editingTitle.value = false;
}

async function commitTitle() {
  if (!editingTitle.value) {
    return;
  }
  editingTitle.value = false;
  const name = titleValue.value.trim();
  if (!name || name === (group.taskName ?? '')) {
    return;
  }
  const ids = group.entries.map((entry) => entry.id);
  if (ids.length === 0) {
    return;
  }
  try {
    await $csrfFetch('/api/time-entries/reassign', {
      method: 'POST',
      body: { ids, name },
    });
    emit('entry-changed');
  } catch (err) {
    toast.error(t(extractCaughtMessageKey(err, 'error.unexpected')));
  }
}

function onProjectOpen(open: boolean) {
  if (open && !canAssignProject.value) {
    projectSelectOpen.value = false;
    return;
  }
  projectSelectOpen.value = open;
  if (open) {
    emit('editing-started');
    editingTitle.value = false;
  }
}

async function commitProject(value: string | null) {
  projectSelectOpen.value = false;
  if (value === group.projectId) {
    return;
  }
  if (!group.taskId && !group.taskName) {
    return;
  }
  const ids = group.entries.map((entry) => entry.id);
  if (ids.length === 0) {
    return;
  }
  try {
    await $csrfFetch('/api/time-entries/reassign', {
      method: 'POST',
      body: { ids, projectId: value ?? null },
    });
    emit('entry-changed');
  } catch (err) {
    toast.error(t(extractCaughtMessageKey(err, 'error.unexpected')));
  }
}

const titleDisplayValue = computed(() => group.taskName ?? t('timerView.noTask'));
const projectDisplayValue = computed(() => contextLabel.value ?? t('timerView.noProject'));
const canAssignProject = computed(() => !!(group.taskId || group.taskName));

const entryCount = computed(() => group.entries.length);
/** The toggle's name carries the entry count, which shows only from two entries up. */
const toggleLabel = computed(() => {
  const count = entryCount.value;
  return expanded.value
    ? t('timerView.collapseEntriesLabel', { count }, count)
    : t('timerView.expandEntriesLabel', { count }, count);
});
const countDisplay = computed(() => (entryCount.value > 9 ? '9+' : String(entryCount.value)));

const actionLabel = computed(() => (isLive ? t('timer.stop') : t('timerView.continueLabel')));
function onActionClick() {
  if (isLive) {
    emit('stop');
    return;
  }
  emit('continue');
}

/**
 * Line 1's chevron, count, duration and action on a phone: centred on the name's text, which sits
 * 22px down its lane under a coarse pointer (the lane is that air, the name's lines and 2px), so
 * 10px below the lane's centre whether the name takes one line or two.
 */
const NAME_BLOCK_CENTRE =
  '@max-[40rem]/list:self-center @max-[40rem]/list:pointer-coarse:translate-y-2.5';

const showRemoteIssueControl = computed(() => !!tracker && !!group.taskId);
const remoteIssueRef = computed(() => group.remoteIssueRef);
const remoteIssueUnavailableLabel = computed(() =>
  group.projectId
    ? t('timerView.remoteIssue.unavailableNoTracker')
    : t('timerView.remoteIssue.unavailableNoProject'),
);

async function linkRemoteIssue(payload: {
  remoteIssueId: string;
  cachedTitle: string;
  cachedRemoteProjectTitle?: string;
}) {
  if (!group.taskId) {
    return;
  }
  const ids = group.entries.map((entry) => entry.id);
  if (ids.length === 0) {
    return;
  }
  try {
    await $csrfFetch('/api/time-entries/reassign', {
      method: 'POST',
      body: {
        ids,
        remoteIssueId: payload.remoteIssueId,
        cachedTitle: payload.cachedTitle,
        cachedRemoteProjectTitle: payload.cachedRemoteProjectTitle,
      },
    });
    emit('entry-changed');
  } catch (err) {
    toast.error(t(extractCaughtMessageKey(err, 'error.unexpected')));
  }
}

async function unlinkRemoteIssue() {
  if (!group.taskId) {
    return;
  }
  const ids = group.entries.map((entry) => entry.id);
  if (ids.length === 0) {
    return;
  }
  try {
    await $csrfFetch('/api/time-entries/reassign', {
      method: 'POST',
      body: { ids, remoteIssueId: null },
    });
    emit('entry-changed');
  } catch (err) {
    toast.error(t(extractCaughtMessageKey(err, 'error.unexpected')));
  }
}
</script>

<template>
  <!--
    On a phone the row's two lines keep their 44px lanes, but the name sits at the bottom of line 1's
    (a second name line grows the lane, the air above the first kept), the chevron, count, duration
    and action centred on it (`NAME_BLOCK_CENTRE`), and line 2 at the top of its own, so the name and
    its Project line read as one block in every row. The row has no padding of its own there: its
    height is its two lanes.
  -->
  <ColumnRow
    :data-testid="`timer-group-${group.key}`"
    :joined="expanded"
    class="@max-[40rem]/list:py-0!"
  >
    <ColumnCell
      :columns="columns"
      col="toggle"
      :narrow="{ col: [1, 2], row: 1 }"
      :class="NAME_BLOCK_CENTRE"
    >
      <UTooltip
        :text="expanded ? t('timerView.collapseLabel') : t('timerView.expandLabel')"
        :content="{ side: 'top' }"
      >
        <UButton
          :icon="expanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
          variant="ghost"
          color="neutral"
          square
          size="xs"
          :aria-label="toggleLabel"
          :aria-expanded="expanded"
          :aria-controls="entriesId"
          :data-testid="`timer-group-toggle-${group.key}`"
          @click="expanded = !expanded"
        />
      </UTooltip>
    </ColumnCell>
    <ColumnCell
      :columns="columns"
      col="count"
      :narrow="{ col: [2, 3], row: 1 }"
      :class="NAME_BLOCK_CENTRE"
    >
      <!--
        Small muted figures, no box: the count is context, not a control. A single entry shows none,
        and the toggle's name says the count, so the figure is hidden from assistive technology. On a
        phone it starts on its lane's edge, the edge the expanded entries' times start on.
      -->
      <span
        v-if="entryCount > 1"
        class="block w-5 text-center text-xs tabular-nums text-muted @max-[40rem]/list:text-start"
        aria-hidden="true"
        :data-testid="`timer-group-count-${group.key}`"
      >
        {{ countDisplay }}
      </span>
    </ColumnCell>
    <ColumnCell :columns="columns" col="title" :narrow="{ col: [3, 4], row: 1 }">
      <InlineEditText
        v-model="titleValue"
        wrap
        :editing="editingTitle"
        :display-value="titleDisplayValue"
        :field-label="t('common.edit')"
        :display-testid="`timer-group-title-${group.key}`"
        :input-testid="`timer-group-title-input-${group.key}`"
        :placeholder="t('timerView.noTask')"
        :display-class="group.taskName ? 'font-medium text-highlighted' : 'text-dimmed'"
        @edit="beginTitleEdit"
        @commit="commitTitle"
        @cancel="cancelTitleEdit"
      />
    </ColumnCell>

    <!--
      On a phone the Project and the issue share line 2, from the Task name's start to the
      duration's end: the Project as wide as its name, truncating only when the line is full, then
      the issue. The gap keeps their 44px targets 8px apart (the issue's hit area reaches a few px
      past its key), and under a coarse pointer the issue's control is its own 44px box, its text
      at the top like the Project's. Elsewhere the wrapper is not drawn and both stay in their
      columns.
    -->
    <div
      role="none"
      class="contents @max-[40rem]/list:col-[3/5] @max-[40rem]/list:row-2 @max-[40rem]/list:flex @max-[40rem]/list:min-w-0 @max-[40rem]/list:items-start @max-[40rem]/list:gap-3"
    >
      <ColumnCell :columns="columns" col="project" :narrow="{ col: [3, 4], row: 2 }">
        <div class="min-w-0">
          <UTooltip
            v-if="!canAssignProject"
            :text="t('timerView.projectRequiresTitle')"
            :content="{ side: 'top' }"
          >
            <span tabindex="0" class="inline-flex w-full min-w-0">
              <UButton
                variant="ghost"
                color="neutral"
                size="xs"
                disabled
                class="-ms-2 w-[calc(100%+0.5rem)] max-w-[calc(100%+0.5rem)] justify-start truncate rounded-lg text-caption font-normal text-muted pointer-coarse:min-h-11 disabled:opacity-40 @max-[40rem]/list:items-start"
                :label="projectDisplayValue"
                :aria-label="t('timerView.projectRequiresTitle')"
                :data-testid="`timer-group-project-${group.key}`"
              />
            </span>
          </UTooltip>
          <UPopover
            v-else
            :open="projectSelectOpen"
            :modal="false"
            :content="{ side: 'bottom', align: 'start', sideOffset: 4 }"
            @update:open="onProjectOpen"
          >
            <OverflowTooltip class="w-full" :text="projectDisplayValue">
              <UButton
                variant="ghost"
                color="neutral"
                size="xs"
                class="-ms-2 w-[calc(100%+0.5rem)] max-w-[calc(100%+0.5rem)] justify-start truncate rounded-lg text-caption font-normal text-muted pointer-coarse:min-h-11 @max-[40rem]/list:items-start"
                :label="projectDisplayValue"
                :aria-label="t('timerView.editor.projectLabel')"
                :data-testid="`timer-group-project-${group.key}`"
              />
            </OverflowTooltip>
            <template #content>
              <div
                class="flex max-h-60 min-w-48 flex-col overflow-auto p-1"
                role="listbox"
                :aria-label="t('timerView.editor.projectLabel')"
                :data-testid="`timer-group-project-select-${group.key}`"
              >
                <UButton
                  variant="ghost"
                  color="neutral"
                  class="w-full justify-start pointer-coarse:min-h-11"
                  role="option"
                  :label="t('timerView.noProject')"
                  data-testid="timer-group-project-option-none"
                  @click.stop="commitProject(null)"
                />
                <UButton
                  v-for="option in projectSelectOptions"
                  :key="option.id"
                  variant="ghost"
                  color="neutral"
                  class="w-full justify-start pointer-coarse:min-h-11"
                  role="option"
                  :label="option.name"
                  :data-testid="`timer-group-project-option-${option.id}`"
                  @click.stop="commitProject(option.id)"
                />
              </div>
            </template>
          </UPopover>
        </div>
      </ColumnCell>

      <ColumnCell
        :columns="columns"
        col="issue"
        :narrow="{ col: [4, 5], row: 2 }"
        class="@max-[40rem]/list:shrink-0 @max-[40rem]/list:pointer-coarse:[&>span>[data-slot=base]]:h-11 @max-[40rem]/list:pointer-coarse:[&>span>[data-slot=base]]:items-start"
      >
        <RemoteIssuePicker
          v-if="showRemoteIssueControl"
          :config="tracker!"
          :current-ref="remoteIssueRef"
          :scope="scope"
          :context-label="group.taskName ?? undefined"
          :day-label="dayLabel"
          :align-to="durationCell"
          class="min-w-0"
          :link-testid="`timer-group-remote-issue-link-${group.key}`"
          :cached-testid="`timer-group-remote-issue-cached-${group.key}`"
          :unlinked-testid="`timer-group-remote-issue-unlinked-${group.key}`"
          :data-testid="`timer-group-remote-issue-picker-${group.key}`"
          @link="linkRemoteIssue"
          @unlink="unlinkRemoteIssue"
        />
        <!--
        A Local project's Task (or one in a Project without a Tracker) has no Remote issue to link:
        a muted dash, with the reason in a tooltip and in visually hidden text. On a phone, under a
        coarse pointer, the dash heads a 44px target of its own.
      -->
        <UTooltip v-else :text="remoteIssueUnavailableLabel" :content="{ side: 'top' }">
          <span
            tabindex="0"
            class="inline-flex rounded-sm text-sm text-muted focus-visible:outline-2 focus-visible:outline-primary @max-[40rem]/list:items-start @max-[40rem]/list:pointer-coarse:min-h-11 @max-[40rem]/list:pointer-coarse:min-w-11 @max-[40rem]/list:pointer-coarse:pt-1"
            :data-testid="`timer-group-remote-issue-disabled-${group.key}`"
          >
            <span aria-hidden="true">{{ t('timerView.remoteIssue.none') }}</span>
            <span class="sr-only">{{ remoteIssueUnavailableLabel }}</span>
          </span>
        </UTooltip>
      </ColumnCell>
    </div>

    <ColumnCell
      :columns="columns"
      col="duration"
      align="end"
      :narrow="{ col: [4, 5], row: 1 }"
      :class="NAME_BLOCK_CENTRE"
    >
      <!-- Neutral on the running group too: emerald marks only the running entry and Stop. -->
      <span
        ref="durationCell"
        class="block text-right text-sm tabular-nums text-default"
        :data-testid="`timer-group-total-${group.key}`"
      >
        {{ formatReportDuration(group.totalSeconds + liveSeconds(group.liveStartedAt, now)) }}
      </span>
    </ColumnCell>

    <ColumnCell
      :columns="columns"
      col="action"
      :narrow="{ col: [5, 6], row: 1 }"
      class="flex justify-center"
      :class="NAME_BLOCK_CENTRE"
    >
      <!--
        A 32px round action: continue is a quiet neutral ghost icon that turns primary on hover and
        focus; the running group's stop is a solid primary button with the shell timer's animated
        stop glyph.
      -->
      <UTooltip :text="actionLabel" :content="{ side: 'top' }">
        <UButton
          :icon="isLive ? undefined : 'i-lucide-play'"
          :variant="isLive ? 'solid' : 'ghost'"
          square
          size="md"
          :color="isLive ? 'primary' : 'neutral'"
          class="size-8 justify-center"
          :class="!isLive && 'text-muted hover:text-primary focus-visible:text-primary'"
          :ui="{ leadingIcon: 'size-4' }"
          :aria-label="actionLabel"
          :aria-pressed="isLive"
          :data-testid="`timer-group-continue-${group.key}`"
          @click="onActionClick"
        >
          <template v-if="isLive" #leading>
            <StopGlyph />
          </template>
        </UButton>
      </UTooltip>
    </ColumnCell>
  </ColumnRow>

  <ColumnDetail v-if="expanded" :id="entriesId" :data-testid="`timer-group-entries-${group.key}`">
    <TimerEntryRow
      v-for="entry in group.entries"
      :key="entry.id"
      :columns="columns"
      :entry="entry"
      :now="entry.stoppedAt ? 0 : now"
      :time-zone="timeZone"
      @changed="emit('entry-changed')"
      @deleted="emit('entry-deleted')"
    />
  </ColumnDetail>
</template>
