<script setup lang="ts">
import { EXTENSION_ERROR_MESSAGE_KEYS } from '@osi/time-tracker-extension-protocol';
import type { RemoteSyncDayRowDto } from '~~/shared/types/remote-sync-day';
import type {
  RemoteFieldOption,
  RemoteIssueScope,
} from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerDto } from '~~/shared/types/tracker';
import type { ColumnDefinition } from '../ColumnList.vue';

/**
 * A row's state kind: Ready, Sent, Loading while activities load, blocked by something the user
 * can fix (no Project, a failed load, an Unverified Export), excluded by design (a local Project),
 * or pending: a gap its own field already shows (the "Link issue" picker, an empty Activity) or
 * the page's alert tells (a failed load it retries), which needs no state mark.
 */
export type SyncRowKind = 'ready' | 'sent' | 'loading' | 'blocked' | 'excluded' | 'pending';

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
  row,
  expanded,
  canEdit,
  showEditors,
  kindLabel,
  kind,
  reason,
  issueTitle,
  issueId,
  issueReason = null,
  showLinkPicker,
  pickerConfig,
  pickerScope = null,
  dayLabel = undefined,
  comment,
  editingTitle,
  trackedLabel,
  toSendLabel,
  deltaLabel,
  editingToSend,
  toSendInput,
  readOnlyToSend = false,
  activityLoading,
  activityError,
  activityErrorKey = null,
  activityErrorCovered = false,
  activityOptions,
  selectedActivityId,
  noActivity,
} = defineProps<{
  columns?: readonly ColumnDefinition[];
  row: RemoteSyncDayRowDto;
  expanded: boolean;
  canEdit: boolean;
  showEditors: boolean;
  kindLabel: string;
  kind: SyncRowKind;
  reason: string;
  issueTitle: string | null;
  issueId: string | null;
  /** A short read-only reason ("Local project") shown in the issue cell instead of a bare dash. */
  issueReason?: string | null;
  showLinkPicker: boolean;
  pickerConfig: TrackerDto | null;
  /** The owning project's remote project scope, if any. */
  pickerScope?: (RemoteIssueScope & { remoteProjectTitle: string }) | null;
  /** The reviewed day without its weekday ("7 listopada 2026"), named by the picker's context. */
  dayLabel?: string;
  comment: string;
  editingTitle: boolean;
  trackedLabel: string;
  toSendLabel: string;
  deltaLabel: string;
  editingToSend: boolean;
  toSendInput: string;
  /**
   * The Export duration shows as read-only text though the row has no editors: its activities
   * failed to load, but the duration comes from local time and the Rounding rule alone.
   */
  readOnlyToSend?: boolean;
  activityLoading: boolean;
  activityError: boolean;
  activityErrorKey?: string | null;
  /**
   * The failed activity load is told and retried by the page's alert: the cell shows a dimmed
   * dash, with no icon and no retry of its own.
   */
  activityErrorCovered?: boolean;
  activityOptions: RemoteFieldOption[];
  selectedActivityId: string | undefined;
  noActivity: boolean;
}>();

const emit = defineEmits<{
  toggle: [];
  link: [
    payload: {
      remoteIssueId: string;
      cachedTitle: string;
      cachedRemoteProjectTitle?: string;
    },
  ];
  'edit-title': [];
  'update:comment': [value: string];
  'commit-title': [];
  'cancel-title': [];
  'edit-to-send': [];
  'update:to-send': [value: string | undefined];
  'commit-to-send': [];
  'cancel-to-send': [];
  'update:activity': [value: string | undefined];
  'retry-activity': [];
}>();

const { t } = useI18n();
/**
 * The state and activity-error explanations open on hover for a mouse and on a tap under a coarse
 * pointer; the popover is rebuilt when the pointer kind is known (its mode is read once).
 */
const coarse = useCoarsePointer();
const explainMode = computed(() => (coarse.value ? 'click' : 'hover'));
const phone = useMediaQuery(PHONE_MEDIA_QUERY);
/** The side the open state popover takes under a coarse pointer (`fitStatePopover`). */
const stateSide = shallowRef<'bottom' | 'top'>('bottom');
/**
 * The state's explanation: above the mark for a mouse; under a coarse pointer a tap popover below
 * the mark, so it leaves the row's Task readable, or above it when only that leaves the controls
 * under it whole (`fitStatePopover`): starting at the mark on a tablet, and on a phone running the
 * page gutter.
 */
const stateExplainContent = computed(() => {
  if (!coarse.value) return { side: 'top' as const };
  if (phone.value) {
    return {
      ...TAP_POPOVER_CONTENT,
      side: stateSide.value,
      collisionPadding: TAP_POPOVER_PHONE_COLLISION_PADDING,
    };
  }
  return { side: stateSide.value, align: 'start' as const, ...TAP_POPOVER_CONTENT };
});

/** The open state popover's size under a coarse pointer (`fitStatePopover`). */
const stateBoxStyle = shallowRef<{ maxWidth?: string; width?: string; minHeight?: string }>({});
const statePopover = useTemplateRef<HTMLElement>('statePopover');
/** What a finger can hit in the list: the controls a tap popover covers whole or clears. */
const LIST_CONTROLS = 'button, input, textarea, a[href], [role="combobox"]';

function onStateOpen(open: boolean) {
  stateSide.value = 'bottom';
  stateBoxStyle.value = {};
  if (open && coarse.value) void fitStatePopover();
}

/** Each rendered line's width of an element's text, undoing the open animation's scale. */
function lineWidths(element: HTMLElement): number[] {
  const scale = element.getBoundingClientRect().width / element.offsetWidth || 1;
  const range = document.createRange();
  range.selectNodeContents(element);
  return Array.from(range.getClientRects(), (rect) => rect.width / scale);
}

/**
 * Sizes and places the state popover once it is laid out. On a tablet it starts at the mark, ends
 * 8px before the row's Issue column, where a Link issue pill sits, and is as wide as its balanced
 * text; on a phone it runs the gutters. At every size it then covers each control under it whole
 * or clears it by 8px (`fitTapPopover`): below the mark, above it, or below and grown, its title
 * and reason centred in the grown box.
 */
async function fitStatePopover() {
  const mark = document.querySelector(`[data-testid="remote-sync-state-${row.taskId}"]`);
  const list = mark?.closest('[role="table"]');
  if (!mark || !list) return;
  const markRect = mark.getBoundingClientRect();
  if (!phone.value) {
    const issue = mark.closest('[role="row"]')?.querySelector('[data-row-issue]');
    const room = issue
      ? issue.getBoundingClientRect().left - TAP_POPOVER_CLEARANCE_PX - markRect.left
      : 0;
    if (room > 0) stateBoxStyle.value = { maxWidth: `min(20rem, ${room}px)` };
  }
  // The content mounts on the next tick and is placed in the frame after.
  await nextTick();
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  const box = statePopover.value;
  if (!box) return;
  if (!phone.value) {
    const style = getComputedStyle(box);
    const insets = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const widest = Math.max(...Array.from(box.querySelectorAll('p'), lineWidths).flat());
    if (widest > 0) {
      stateBoxStyle.value = { ...stateBoxStyle.value, width: `${Math.ceil(widest + insets)}px` };
    }
    await nextTick();
    // Closed meanwhile: the content is gone.
    if (!box.isConnected) return;
  }
  const height = box.offsetHeight;
  const placed = box.closest('[data-reka-popper-content-wrapper]')?.getBoundingClientRect();
  if (!placed) return;
  const offset = TAP_POPOVER_CONTENT.sideOffset;
  const below = { top: markRect.bottom + offset, bottom: markRect.bottom + offset + height };
  const aboveTop = markRect.top - offset - height;
  const topBar = document.querySelector('[data-testid="app-topbar"]')?.getBoundingClientRect();
  const above =
    aboveTop >= (topBar?.bottom ?? 0) + offset
      ? { top: aboveTop, bottom: markRect.top - offset }
      : null;
  const controls = Array.from(list.querySelectorAll(LIST_CONTROLS), (control) =>
    control.getBoundingClientRect(),
  ).filter(
    (rect) =>
      rect.width > 1 &&
      rect.height > 1 &&
      rect.left < placed.right &&
      rect.right > placed.left &&
      (rect.bottom <= markRect.top || rect.top >= markRect.bottom),
  );
  const fit = fitTapPopover(below, above, controls);
  stateSide.value = fit.side;
  if (fit.minHeight !== undefined) {
    stateBoxStyle.value = { ...stateBoxStyle.value, minHeight: `${Math.ceil(fit.minHeight)}px` };
  }
}

/**
 * Line 1's lane in the medium layout: a field's height (44px under a coarse pointer) at the line's
 * end, its content centred, so the chevron, the state and the Export comment, a field or plain
 * text, centre on the "Link issue" pill or the comment field beside them. The narrow layout drops
 * it (`LINE_ONE_LANE`), except on the Export comment's line.
 */
const LINE_ONE_MEDIUM =
  '@max-[52rem]/list:flex @max-[52rem]/list:min-h-8 @max-[52rem]/list:items-center @max-[52rem]/list:self-end @max-[52rem]/list:pointer-coarse:min-h-11';
const LINE_ONE_LANE = `${LINE_ONE_MEDIUM} @max-[40rem]/list:block @max-[40rem]/list:min-h-0 @max-[40rem]/list:self-auto @max-[40rem]/list:pointer-coarse:min-h-0`;
/**
 * The state mark on a phone: in the chevron's lane on line 2, its 44px target (under a coarse
 * pointer) 8px under the chevron's, which takes line 1's 44px.
 */
const STATE_NARROW =
  '@max-[40rem]/list:mt-2 @max-[40rem]/list:min-h-6 @max-[40rem]/list:self-start @max-[40rem]/list:justify-start @max-[40rem]/list:pointer-coarse:w-11 @max-[40rem]/list:pointer-coarse:justify-center';
/**
 * Line 2's text beside a state mark on a phone: lowered to the mark's centre line (the mark's box
 * stands 8px under the chevron's, 24px or, under a coarse pointer, 44px tall).
 */
const STATE_LINE = '@max-[40rem]/list:pt-2.5 @max-[40rem]/list:pointer-coarse:pt-5';
/**
 * The chevron on a phone: under a coarse pointer its lane is a whole 44px target, centred on line
 * 1, 8px before the Export comment's field.
 */
const CHEVRON_NARROW =
  '@max-[40rem]/list:pointer-coarse:flex @max-[40rem]/list:pointer-coarse:w-11 @max-[40rem]/list:pointer-coarse:justify-center';
/** The Link issue pill stands on line 2, so the Tracked time beside it centres on it. */
const linkPillShown = computed(
  () => !(issueTitle && issueId) && showLinkPicker && pickerConfig !== null,
);
const extensionActivityErrorKey = computed(() =>
  Object.values(EXTENSION_ERROR_MESSAGE_KEYS).find((key) => key === activityErrorKey),
);
/** The tracker this row exports to, when the extension has not approved it yet. */
const unapprovedDestination = computed(() =>
  extensionActivityErrorKey.value === EXTENSION_ERROR_MESSAGE_KEYS.destinationUnapproved &&
  pickerConfig
    ? { provider: pickerConfig.systemType, baseUrl: pickerConfig.baseUrl }
    : null,
);
const suggestion = useExtensionSuggestion(() => emit('retry-activity'));
/** Extension guidance does not fit a cell: a full-width line under the row, shown collapsed too. */
const hasGuidance = computed(() => activityError && !!extensionActivityErrorKey.value);

/**
 * Ready export comments read as body text in the quiet editable frame the Timer's time editors
 * use, so they look editable at rest. While activities load they keep that shape, inactive.
 */
const titleDisplayClass = computed(() => (canEdit ? 'text-highlighted' : 'text-default'));
/**
 * Export durations sit at the body weight and tone, editable or not (valid data, never
 * disabled-looking), so none reads like a total. Only a zero, an export that cannot happen, recedes.
 */
const toSendClass = computed(() =>
  toSendLabel === formatReportDuration(0) ? 'text-dimmed' : 'text-default',
);
/**
 * The Export duration at rest: a quiet row field (`row-field`) like the Export comment, sized like
 * the duration field it turns into, so the value does not move when editing starts.
 */
const TO_SEND_FRAME =
  'row-field w-[calc(8ch+1rem)] px-2 py-2 @max-[40rem]/list:w-auto @max-[40rem]/list:min-w-[calc(4ch+1rem)]';
/**
 * The Activity select's trigger as a row field: the button's pill corner, hover fill and focus
 * outline give way to the field's 12px corner, hairline, outline and ring.
 */
const ACTIVITY_FIELD =
  'row-field rounded-lg hover:bg-transparent active:bg-transparent focus-visible:outline-none';

/**
 * A row outside the export (a local Project's, an unlinked one, any other that cannot go) has no
 * Export duration: a muted dash named "not in this export", with no delta. A read-only one
 * (`readOnlyToSend`) is not outside it.
 */
const outsideExport = computed(() => !showEditors && kind !== 'sent' && !readOnlyToSend);
const rowDeltaTooltip = computed(() =>
  outsideExport.value
    ? t('remoteSync.notInExport')
    : t('remoteSync.rowDeltaTooltip', { delta: deltaLabel }),
);
/**
 * A distinct shape per kind, so states never rely on color alone. Each kind also carries its
 * meaning color: primary for Ready (it can go) and Sent (a different glyph, the same emerald), amber
 * only for what the user can fix;
 * Loading and a deliberate exclusion (a local Project) are neutral.
 */
const stateIcons = {
  ready: { icon: 'i-lucide-circle-arrow-up', color: 'primary', iconClass: '' },
  sent: { icon: 'i-lucide-check-check', color: 'success', iconClass: '' },
  loading: {
    icon: 'i-lucide-loader-circle',
    color: 'neutral',
    iconClass: 'animate-spin text-dimmed',
  },
  blocked: { icon: 'i-lucide-circle-alert', color: 'warning', iconClass: '' },
  excluded: { icon: 'i-lucide-circle-minus', color: 'neutral', iconClass: 'text-dimmed' },
} as const satisfies Record<
  Exclude<SyncRowKind, 'pending'>,
  { icon: string; color: 'primary' | 'neutral' | 'success' | 'warning'; iconClass: string }
>;
const activityOpen = ref(false);
const selectedActivityName = computed(
  () => activityOptions.find((option) => option.id === selectedActivityId)?.name,
);
/**
 * Nothing to set on line 3 (a Local project's row, one without a linked issue): an empty Activity
 * and no Export duration. A phone leaves the line out, so the row is two lines.
 */
const nothingToSet = computed(
  () =>
    outsideExport.value &&
    !activityError &&
    !noActivity &&
    selectedActivityName.value === undefined,
);
/** On a phone an empty field takes the short placeholder, which its narrow column fits whole. */
const activityDisplayValue = computed(() => {
  if (activityLoading) return t('remoteSync.activityLoading');
  return (
    selectedActivityName.value ??
    t(phone.value ? 'remoteSync.activityEmptyOptionShort' : 'remoteSync.activityEmptyOption')
  );
});

/**
 * The option the keyboard is on: a quiet tonal fill (as in the issue picker), so the open
 * trigger's primary ring stays the only frame; picked by Enter. A tap opens the list with none:
 * a finger picks by tapping, so no option is singled out before it does.
 */
const activeOptionId = ref<string | null>(null);

function onActivityOpen(open: boolean) {
  if (open && (!canEdit || activityLoading)) {
    activityOpen.value = false;
    return;
  }
  if (open) {
    activeOptionId.value = coarse.value
      ? null
      : (selectedActivityId ?? activityOptions[0]?.id ?? null);
  }
  activityOpen.value = open;
}

const activityList = useTemplateRef<HTMLElement>('activityList');

function activityOptionElements(): HTMLElement[] {
  return [...(activityList.value?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
}

/**
 * Opening the menu focuses the chosen activity (else the first), as a native select does; under a
 * coarse pointer the list itself, so no option takes the focus fill (the arrow keys still reach
 * them).
 */
function onActivityMenuAutoFocus(event: Event) {
  event.preventDefault();
  if (coarse.value) {
    activityList.value?.focus();
    return;
  }
  const options = activityOptionElements();
  (
    options.find((option) => option.getAttribute('aria-selected') === 'true') ?? options[0]
  )?.focus();
}

/**
 * The menu opens 8px under its field, as every overlay does, and on a phone it is kept inside
 * the card's content edge (the 16px gutter and the card's 16px inset).
 */
const activityMenuContent = computed(() => ({
  side: 'bottom' as const,
  align: 'start' as const,
  sideOffset: 8,
  ...(phone.value && { collisionPadding: 32 }),
  onOpenAutoFocus: onActivityMenuAutoFocus,
}));

/** The listbox keys: arrows, Home and End move between options; Enter and Space pick one. */
function onActivityListKeydown(event: KeyboardEvent) {
  const options = activityOptionElements();
  if (options.length === 0) return;
  const current = options.findIndex((option) => option === document.activeElement);
  const last = options.length - 1;
  let next: number;
  switch (event.key) {
    case 'ArrowDown':
      next = current < 0 ? 0 : Math.min(current + 1, last);
      break;
    case 'ArrowUp':
      next = current < 0 ? last : Math.max(current - 1, 0);
      break;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = last;
      break;
    default:
      return;
  }
  event.preventDefault();
  options[next]?.focus();
}

function commitActivity(id: string) {
  activityOpen.value = false;
  if (!canEdit) return;
  emit('update:activity', id);
}

function onEditToSend() {
  if (!canEdit) return;
  emit('edit-to-send');
}
</script>

<template>
  <!-- In the list's medium layout a Task takes two lines (`SYNC_MEDIUM`) inside an 8px inset.
       The chevron, the state and the Export comment share a lane at the end of line 1, as tall as
       a field (`LINE_ONE_LANE`), so they centre on each other and the comment stands 8px above the
       Activity whatever the Issue's height. -->
  <ColumnRow
    :data-testid="`remote-sync-row-${row.taskId}`"
    :joined="expanded || hasGuidance || !!$slots.notice"
    class="@max-[52rem]/list:gap-y-2 @max-[52rem]/list:py-2"
  >
    <ColumnCell
      :columns="columns"
      col="expand"
      :narrow="SYNC_NARROW.expand"
      :class="[LINE_ONE_LANE, CHEVRON_NARROW]"
    >
      <!-- The Timer's toggle: a plain ghost chevron. No hover/active tile, so a row never looks
           selected while the pointer rests on it; the glyph darkens instead. -->
      <UButton
        :icon="expanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
        color="neutral"
        variant="ghost"
        square
        size="xs"
        :aria-label="t(expanded ? 'remoteSync.collapseRow' : 'remoteSync.expandRow')"
        :aria-expanded="expanded"
        :aria-controls="`remote-sync-detail-${row.taskId}`"
        :data-testid="`remote-sync-expand-${row.taskId}`"
        @click="emit('toggle')"
      />
    </ColumnCell>
    <!-- Centred in its wider medium column, so its target keeps 8px from the chevron's; on a
         phone under the chevron (`STATE_NARROW`). -->
    <ColumnCell
      :columns="columns"
      col="state"
      :narrow="SYNC_NARROW.state"
      :class="[LINE_ONE_MEDIUM, '@max-[52rem]/list:justify-center', STATE_NARROW]"
    >
      <!-- The state is the explanation's title and the reason its own muted sentence under it.
           Under a coarse pointer it is a tap popover (`TAP_POPOVER_CONTENT`) starting at the mark,
           sized and placed once open (`fitStatePopover`), and the open mark sits on the touch
           pressed fill (`bg-touch-pressed`). On a phone the reason fills the gutters' width. -->
      <UPopover
        v-if="kind !== 'pending'"
        :key="explainMode"
        :mode="explainMode"
        :content="stateExplainContent"
        @update:open="onStateOpen"
      >
        <UButton
          :icon="stateIcons[kind].icon"
          :color="stateIcons[kind].color"
          variant="ghost"
          square
          size="xs"
          class="pointer-coarse:aria-expanded:bg-touch-pressed"
          :ui="{ leadingIcon: stateIcons[kind].iconClass }"
          :aria-label="`${kindLabel}: ${reason}`"
          :data-testid="`remote-sync-state-${row.taskId}`"
        >
          <span class="sr-only">{{ kindLabel }}</span>
        </UButton>
        <template #content>
          <div
            ref="statePopover"
            class="grid max-w-xs content-center gap-0.5 p-2 text-xs pointer-coarse:gap-1 pointer-coarse:p-4 pointer-coarse:text-sm"
            :class="TAP_POPOVER_PHONE_CLASS"
            :style="stateBoxStyle"
          >
            <p
              class="m-0 font-semibold text-highlighted"
              :data-testid="`remote-sync-state-title-${row.taskId}`"
            >
              {{ kindLabel }}
            </p>
            <p
              class="m-0 text-balance text-muted max-sm:text-pretty"
              :data-testid="`remote-sync-state-reason-${row.taskId}`"
            >
              {{ reason }}
            </p>
          </div>
        </template>
      </UPopover>
      <!-- A pending row shows its gap in its own field, so it has no visible mark; screen
           readers still get its state and reason in this cell. -->
      <span
        v-else
        role="img"
        class="sr-only"
        :aria-label="`${kindLabel}: ${reason}`"
        :data-testid="`remote-sync-state-${row.taskId}`"
      >
        {{ kindLabel }}
      </span>
    </ColumnCell>
    <ColumnCell
      :columns="columns"
      col="title"
      :narrow="SYNC_NARROW.title"
      :class="[LINE_ONE_MEDIUM, '@max-[40rem]/list:-me-2']"
    >
      <!-- On a phone the Export comment ends on the Export duration field's edge, which hangs 8px
           past the column, and keeps the field's lane when it is read-only text, so every row's
           first line sits at one height. -->
      <InlineEditText
        v-if="showEditors"
        :model-value="comment"
        :editing="editingTitle"
        :disabled="!canEdit"
        :field-label="t('remoteSync.titleToSendLabel')"
        :display-testid="`remote-sync-task-name-${row.taskId}`"
        :input-testid="`remote-sync-comment-${row.taskId}`"
        :display-class="titleDisplayClass"
        framed
        @edit="emit('edit-title')"
        @update:model-value="(value) => emit('update:comment', value)"
        @commit="emit('commit-title')"
        @cancel="emit('cancel-title')"
      />
      <!-- A row without editors names its Task in body weight; a Local project's row, which never
           exports, is muted like its other cells. -->
      <span
        v-else
        class="block truncate text-sm"
        :class="kind === 'excluded' ? 'text-muted' : 'text-default'"
        :data-testid="`remote-sync-task-name-${row.taskId}`"
      >
        {{ row.taskName }}
      </span>
    </ColumnCell>

    <ColumnCell
      :columns="columns"
      col="issue"
      :narrow="SYNC_NARROW.issue"
      :medium="SYNC_MEDIUM.issue"
      data-row-issue
      class="@max-[40rem]/list:self-start @max-[40rem]/list:py-2"
      :class="kind !== 'pending' && STATE_LINE"
    >
      <!-- On a phone the issue runs to 8px before Tracked time, shown here on the issue's first
           line (or centred on the Link issue pill); the Tracked time cell keeps its place for
           screen readers. Beside a state mark its first line is on the mark's centre line. -->
      <div
        class="@max-[40rem]/list:flex @max-[40rem]/list:gap-2"
        :class="linkPillShown ? '@max-[40rem]/list:items-center' : '@max-[40rem]/list:items-start'"
      >
        <div class="min-w-0 @max-[40rem]/list:flex-1">
          <!-- The issue, then the Tracker it lives in as a quiet second line: two connections of
           one type stay distinguishable, and the two lines fit the 44px row. -->
          <div v-if="issueTitle && issueId" class="grid min-w-0">
            <UTooltip
              :text="`#${issueId} ${issueTitle}`"
              :content="{ side: 'top', align: 'start' }"
            >
              <!-- The number leads and never truncates; the title gives way. -->
              <!-- On a phone the number and the title are one block of text, a word space apart,
               the title's second line running under the number. Balanced, since Chromium's
               `pretty` leaves a two-line block's last word alone. -->
              <span
                class="flex min-w-0 items-baseline gap-1.5 text-sm/5 @max-[40rem]/list:line-clamp-2 @max-[40rem]/list:gap-0 @max-[40rem]/list:text-balance"
                :data-testid="`remote-sync-issue-${row.taskId}`"
              >
                <span class="shrink-0 text-xs tabular-nums text-muted @max-[40rem]/list:me-1">
                  #{{ issueId }}
                </span>
                <!-- Below the desktop width the title has room to wrap to a second line. -->
                <span
                  class="truncate text-default @max-[52rem]/list:line-clamp-2 @max-[52rem]/list:whitespace-normal @max-[40rem]/list:inline"
                >
                  {{ issueTitle }}
                </span>
              </span>
            </UTooltip>
            <span
              v-if="row.trackerName"
              class="truncate text-xs/4 text-muted"
              :data-testid="`remote-sync-destination-${row.taskId}`"
            >
              {{ row.trackerName }}
            </span>
          </div>
          <!-- A flex host, so the inline trigger centres on the row like the issue text does. -->
          <div v-else-if="showLinkPicker && pickerConfig" class="flex items-center">
            <RemoteIssuePicker
              :config="pickerConfig"
              :scope="pickerScope"
              :day-label="dayLabel"
              pill
              :data-testid="`remote-sync-link-${row.taskId}`"
              @link="(payload) => emit('link', payload)"
            />
          </div>
          <span
            v-else-if="issueReason"
            class="block truncate text-sm text-dimmed"
            :data-testid="`remote-sync-issue-reason-${row.taskId}`"
          >
            {{ issueReason }}
          </span>
          <span v-else class="text-sm text-dimmed">{{ t('remoteSync.emptyCell') }}</span>
        </div>
        <span
          class="hidden shrink-0 text-sm/5 tabular-nums text-default @max-[40rem]/list:block"
          aria-hidden="true"
        >
          {{ trackedLabel }}
        </span>
      </div>
    </ColumnCell>

    <ColumnCell
      :columns="columns"
      col="activity"
      :narrow="SYNC_NARROW.activity"
      :medium="SYNC_MEDIUM.activity"
      :class="nothingToSet && '@max-[40rem]/list:sr-only'"
    >
      <!-- Under the Export comment (medium layout) its frame starts on the comment's frame, and a
           value shown as text keeps the fields' 8px text inset. -->
      <div class="min-w-0 @max-[52rem]/list:-ms-2 @max-[52rem]/list:w-[calc(100%+0.5rem)]">
        <!-- The failure stays inside the cell, an icon carrying the message (muted: the
             row's state icon is its one amber mark) and a compact retry, so a day of failed rows
             stays calm. -->
        <span
          v-if="activityError && activityErrorCovered"
          class="block text-sm text-dimmed @max-[52rem]/list:ps-2"
          :data-testid="`remote-sync-activity-error-${row.taskId}`"
        >
          <span aria-hidden="true">{{ t('remoteSync.emptyCell') }}</span>
          <span class="sr-only">{{ t('remoteSync.activityFetchError') }}</span>
        </span>
        <template v-else-if="activityError">
          <div class="-ms-1 flex min-w-0 items-center gap-0.5 pointer-coarse:gap-5">
            <UPopover :key="explainMode" :mode="explainMode" :content="{ side: 'top' }">
              <UButton
                icon="i-lucide-unplug"
                color="neutral"
                variant="ghost"
                size="xs"
                square
                class="shrink-0 text-muted"
                :aria-label="t(extensionActivityErrorKey ?? 'remoteSync.activityFetchError')"
                :data-testid="`remote-sync-activity-error-${row.taskId}`"
              >
                <span class="sr-only">
                  {{ t(extensionActivityErrorKey ?? 'remoteSync.activityFetchError') }}
                </span>
              </UButton>
              <template #content>
                <p class="max-w-xs p-2 text-xs text-balance">
                  {{ t(extensionActivityErrorKey ?? 'remoteSync.activityFetchError') }}
                </p>
              </template>
            </UPopover>
            <!-- The extension check keeps its labelled button; the plain retry is a quiet row
                 action, a round 28px ghost icon named by its tooltip, so a day of failed rows does
                 not repeat "Ponów" down the column. -->
            <UButton
              v-if="extensionActivityErrorKey"
              color="neutral"
              variant="outline"
              size="xs"
              icon="i-lucide-refresh-cw"
              class="min-w-0"
              :class="TOUCH_PILL_CLASS"
              :ui="{ label: 'truncate', leadingIcon: 'size-3.5' }"
              :label="t('trackers.extensionRecheckButton')"
              :data-testid="`remote-sync-activity-retry-${row.taskId}`"
              @click="emit('retry-activity')"
            />
            <UTooltip v-else :text="t('remoteSync.activityRetry')" :content="{ side: 'top' }">
              <UButton
                color="neutral"
                variant="ghost"
                square
                icon="i-lucide-refresh-cw"
                class="size-7 justify-center text-muted hover:text-primary focus-visible:text-primary"
                :ui="{ leadingIcon: 'size-4' }"
                :aria-label="t('remoteSync.activityRetry')"
                :data-testid="`remote-sync-activity-retry-${row.taskId}`"
                @click="emit('retry-activity')"
              />
            </UTooltip>
          </div>
        </template>
        <span
          v-else-if="noActivity"
          class="block truncate text-sm text-muted @max-[52rem]/list:ps-2"
          :data-testid="`remote-sync-no-activity-${row.taskId}`"
        >
          {{ t('remoteSync.noActivityReason') }}
        </span>
        <UTooltip v-else-if="showEditors && !canEdit" :text="reason" :content="{ side: 'top' }">
          <span tabindex="0" class="flex w-full min-w-0">
            <UButton
              variant="ghost"
              color="neutral"
              size="xs"
              disabled
              trailing-icon="i-lucide-chevron-down"
              class="h-8 w-full justify-between text-sm font-normal text-dimmed disabled:opacity-100"
              :class="ACTIVITY_FIELD"
              :ui="{ label: 'truncate', trailingIcon: 'size-3.5 text-dimmed' }"
              :label="activityDisplayValue"
              :loading="activityLoading"
              :aria-label="t('remoteSync.activityLabel')"
              :aria-busy="activityLoading"
              :data-testid="
                activityLoading
                  ? `remote-sync-activity-loading-${row.taskId}`
                  : `remote-sync-activity-select-${row.taskId}`
              "
            />
          </span>
        </UTooltip>
        <UPopover
          v-else-if="showEditors"
          :open="activityOpen"
          :modal="false"
          :content="activityMenuContent"
          @update:open="onActivityOpen"
        >
          <OverflowTooltip :text="activityDisplayValue">
            <!-- A quiet row field (`row-field`) like the Export comment and Export duration beside
                 it, filling its column at their 32px height (inside it, so the issue column keeps
                 the full 12px gutter), with a muted placeholder until an activity is chosen; the
                 field's primary ring shows while it has focus or its menu is open (under a coarse
                 pointer, the open field's pressed fill instead). -->
            <UButton
              variant="ghost"
              color="neutral"
              size="xs"
              trailing-icon="i-lucide-chevron-down"
              class="h-8 w-full max-w-full justify-between text-sm font-normal"
              :class="[
                ACTIVITY_FIELD,
                selectedActivityName ? 'text-default' : 'text-dimmed',
                activityOpen && 'pointer-coarse:text-default',
              ]"
              :ui="{
                label: 'truncate',
                trailingIcon: `size-3.5 text-dimmed transition-transform ${activityOpen ? 'rotate-180 pointer-coarse:text-default' : ''}`,
              }"
              :label="activityDisplayValue"
              :aria-label="t('remoteSync.activityLabel')"
              :aria-expanded="activityOpen"
              :data-testid="`remote-sync-activity-select-${row.taskId}`"
            />
          </OverflowTooltip>
          <!-- The menu starts at the trigger's start edge and grows past its width to fit the
               longest option, up to 280px (on a phone up to the card's content width, wrapping an
               option only beyond it). The options are one Tracker's activities, so no group
               caption names it. An option's text starts on the trigger's (the list's 4px and its
               own 4px), and under a coarse pointer no option takes a hover fill, so none opens
               highlighted. -->
          <template #content>
            <div
              ref="activityList"
              tabindex="-1"
              class="flex max-h-60 w-max max-w-70 min-w-(--reka-popover-trigger-width) flex-col overflow-auto p-1 outline-none max-sm:max-w-[calc(100vw-4rem)]"
              role="listbox"
              :aria-label="t('remoteSync.activityLabel')"
              :data-testid="`remote-sync-activity-list-${row.taskId}`"
              @keydown="onActivityListKeydown"
            >
              <UButton
                v-for="option in activityOptions"
                :key="option.id"
                variant="ghost"
                color="neutral"
                class="w-full justify-start rounded-md ps-1 font-normal hover:bg-elevated pointer-coarse:min-h-11 pointer-coarse:hover:bg-transparent dark:hover:bg-accented/60 dark:pointer-coarse:hover:bg-transparent"
                :class="[
                  option.id === selectedActivityId && 'text-highlighted',
                  option.id === activeOptionId && 'bg-elevated dark:bg-accented/60',
                ]"
                :ui="{
                  label: 'truncate max-sm:whitespace-normal max-sm:text-start',
                  trailingIcon: 'ms-auto size-4 text-primary',
                }"
                role="option"
                :aria-selected="option.id === selectedActivityId"
                :trailing-icon="option.id === selectedActivityId ? 'i-lucide-check' : undefined"
                :label="option.name"
                :data-active="option.id === activeOptionId || undefined"
                :data-testid="`remote-sync-activity-option-${row.taskId}-${option.id}`"
                @focus="activeOptionId = option.id"
                @click.stop="commitActivity(option.id)"
              />
            </div>
          </template>
        </UPopover>
        <span
          v-else
          class="block truncate text-sm @max-[52rem]/list:ps-2"
          :class="selectedActivityName ? 'text-muted' : 'text-dimmed'"
          :data-testid="`remote-sync-activity-select-${row.taskId}`"
        >
          {{ selectedActivityName ?? t('remoteSync.emptyCell') }}
        </span>
      </div>
    </ColumnCell>

    <ColumnCell
      :columns="columns"
      col="tracked"
      align="end"
      :narrow="SYNC_NARROW.tracked"
      :medium="SYNC_MEDIUM.tracked"
      class="@max-[40rem]/list:sr-only"
    >
      <!-- Tracked time is valid local data on every row, never shown as disabled: the body tone,
           a step below the editable export duration. On a phone the issue cell shows it. -->
      <span
        class="text-sm tabular-nums text-default"
        :data-testid="`remote-sync-tracked-${row.taskId}`"
      >
        {{ trackedLabel }}
      </span>
    </ColumnCell>
    <ColumnCell
      :columns="columns"
      col="toSend"
      align="end"
      :narrow="SYNC_NARROW.toSend"
      :medium="SYNC_MEDIUM.toSend"
      :class="nothingToSet && '@max-[40rem]/list:sr-only'"
    >
      <UTooltip :text="rowDeltaTooltip" :disabled="editingToSend" :content="{ side: 'top' }">
        <div
          class="flex w-full items-baseline justify-end gap-1 text-sm tabular-nums"
          :class="toSendClass"
          :data-testid="`remote-sync-row-duration-${row.taskId}`"
        >
          <span aria-hidden="true" class="hidden @max-[40rem]/list:inline">
            {{ t('remoteSync.trackedToSendArrow') }}
          </span>
          <DurationInput
            v-if="showEditors && editingToSend"
            class="-me-2"
            :model-value="toSendInput"
            :label="t('remoteSync.roundedDurationLabel')"
            :testid="`remote-sync-to-send-input-${row.taskId}`"
            @update:model-value="(value) => emit('update:to-send', value ?? undefined)"
            @commit="emit('commit-to-send')"
            @cancel="emit('cancel-to-send')"
          />
          <!-- The frame holds a fixed width (an `H:MM:SS` value fits), so the frames line up down
               the column. Its padding hangs past the column edge, so the digits keep the edge the
               other rows' values sit on. -->
          <button
            v-else-if="showEditors"
            type="button"
            class="-me-2 shrink-0 text-end font-[inherit] text-[length:inherit] leading-4"
            :class="[TO_SEND_FRAME, canEdit ? 'cursor-pointer' : 'cursor-default']"
            :disabled="!canEdit"
            :aria-label="t('remoteSync.roundedDurationLabel')"
            :data-testid="`remote-sync-to-send-${row.taskId}`"
            @click="onEditToSend"
          >
            {{ toSendLabel }}
          </button>
          <span
            v-else-if="outsideExport"
            tabindex="0"
            class="rounded-sm text-muted focus-visible:outline-2 focus-visible:outline-primary"
            :data-testid="`remote-sync-to-send-${row.taskId}`"
          >
            <span aria-hidden="true">{{ t('remoteSync.emptyCell') }}</span>
            <span class="sr-only">{{ t('remoteSync.notInExport') }}</span>
          </span>
          <span v-else :data-testid="`remote-sync-to-send-${row.taskId}`">
            {{ toSendLabel }}
          </span>
          <span
            v-if="!outsideExport"
            class="sr-only"
            :data-testid="`remote-sync-row-delta-${row.taskId}`"
          >
            {{ t('remoteSync.deltaLabel') }}: {{ deltaLabel }}
          </span>
        </div>
      </UTooltip>
    </ColumnCell>
    <ColumnCell :columns="columns" col="actions" :narrow="SYNC_NARROW.actions" />
  </ColumnRow>
  <ColumnRow
    v-if="hasGuidance"
    kind="sub"
    :class="!expanded && !$slots.notice && 'border-b border-default pb-2'"
    :data-testid="`remote-sync-activity-guidance-${row.taskId}`"
  >
    <ColumnCell
      :columns="columns"
      col="title"
      to="actions"
      :narrow="{ col: [2, 5], row: 1 }"
      class="text-xs text-muted"
    >
      {{ t('trackers.extensionSetupGuidance') }}
      <ExtensionApprovalRequest
        v-if="unapprovedDestination"
        :state="suggestion.states.value[suggestionKey(unapprovedDestination)]"
        :test-id="`remote-sync-activity-request-${row.taskId}`"
        @request="suggestion.request(unapprovedDestination)"
      />
    </ColumnCell>
  </ColumnRow>
  <!-- The `notice` slot: what the row needs before it can be exported (an Unverified Export)
       and its action, full width under the row like the extension guidance, collapsed too. -->
  <ColumnRow
    v-if="$slots.notice"
    kind="sub"
    :class="!expanded && 'border-b border-default pb-2'"
    :data-testid="`remote-sync-notice-${row.taskId}`"
  >
    <ColumnCell
      :columns="columns"
      col="title"
      to="actions"
      :narrow="{ col: [2, 5], row: 1 }"
      class="text-xs text-muted"
    >
      <slot name="notice" />
    </ColumnCell>
  </ColumnRow>
  <slot v-if="expanded" name="detail" />
</template>
