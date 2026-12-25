<script setup lang="ts">
import { REMOTE_ISSUE_SEARCH_MODE_ORDER } from '@osi/time-tracker-remote-trackers/contracts';
import type {
  RemoteIssueScope,
  RemoteIssueSearchMode,
  RemoteIssueSearchResult,
} from '@osi/time-tracker-remote-trackers/contracts';
import type { RemoteIssueRefDto } from '../../shared/types/remote-issue-ref';
import type { TrackerDto } from '../../shared/types/tracker';
import {
  PHONE_PICKER_GAP_PX,
  coverRow,
  placePhonePicker,
  wholeItemsHeight,
} from '~/utils/phone-picker-placement';

defineOptions({ inheritAttrs: false });

const {
  config,
  currentRef = undefined,
  scope = null,
  linkTestid = undefined,
  cachedTestid = undefined,
  unlinkedTestid = undefined,
  pill = false,
  contextLabel = undefined,
  dayLabel = undefined,
  alignTo = null,
} = defineProps<{
  config: TrackerDto;
  currentRef?: RemoteIssueRefDto;
  /** The owning project's remote project scope, if any. */
  scope?: (RemoteIssueScope & { remoteProjectTitle: string }) | null;
  linkTestid?: string;
  cachedTestid?: string;
  unlinkedTestid?: string;
  /**
   * The unlinked trigger as an outlined pill (Remote Sync) instead of a quiet text action (the
   * Timer); both say "Link issue".
   */
  pill?: boolean;
  /** What is being linked (the Task title), on its own line under the popover's heading. */
  contextLabel?: string;
  /**
   * The day whose entries a link moves, e.g. "7 listopada 2026", named with the
   * Tracker in the popover's context line.
   */
  dayLabel?: string;
  /**
   * An element the popover's end edge lines up with, below its row, instead of opening from the
   * trigger: the Timer passes its duration cell, so the popover stays inside the list and clear
   * of the row-action column (the running row's stop).
   */
  alignTo?: HTMLElement | null;
}>();

const emit = defineEmits<{
  link: [
    {
      remoteIssueId: string;
      cachedTitle: string;
      cachedRemoteProjectTitle?: string;
    },
  ];
  unlink: [];
}>();

const { t } = useI18n();
const { search, results, outOfScopeId, loading, errorKey } = useRemoteIssueSearch(
  config,
  () => scope ?? undefined,
);

const headingId = useId();
const open = shallowRef(false);
const hasSearched = shallowRef(false);
// On by default whenever a scope exists; reset on every popover open.
const applyScope = shallowRef(true);
const rootEl = useTemplateRef<HTMLElement>('rootEl');
const queryInput = useTemplateRef('queryInput');
/** The last submitted title query, highlighted inside the result titles. */
const highlightQuery = shallowRef('');
/** The scoped project's title when the last search ran inside the scope, else empty. */
const searchedScopeTitle = shallowRef('');
const state = reactive<{ mode: RemoteIssueSearchMode; query: string }>({
  mode: REMOTE_ISSUE_SEARCH_MODE_ORDER[0],
  query: '',
});

const showEditMenu = computed(() => !!currentRef && !open.value);
/**
 * The linked issue's Edit / Unlink menu, under the issue on hover or focus. At rest it is not
 * rendered as a box at all (`hidden`), not merely transparent: hanging below the last row of a
 * page, a transparent menu would still lengthen the page's scroll past its bottom padding.
 */
const editMenuClass = computed(() => [
  'absolute top-full right-0 z-20 hidden pt-1',
  'group-hover/ri:block group-focus-within/ri:block',
]);

const searchModeLabelKeys = {
  title: 'remoteIssuePicker.modeTitle',
  id: 'remoteIssuePicker.modeId',
} as const satisfies Record<RemoteIssueSearchMode, string>;

const queryPlaceholderKey = computed(() =>
  state.mode === 'id'
    ? 'remoteIssuePicker.queryPlaceholderId'
    : 'remoteIssuePicker.queryPlaceholderTitle',
);

const modeOptions = computed(() =>
  REMOTE_ISSUE_SEARCH_MODE_ORDER.map((value) => ({
    label: t(searchModeLabelKeys[value]),
    value,
    testid: `remote-issue-picker-mode-${value}`,
  })),
);

const statusMessage = computed(() => {
  if (loading.value) {
    return t('remoteIssuePicker.loading');
  }
  if (!hasSearched.value) {
    return '';
  }
  if (errorKey.value) {
    return t(errorKey.value);
  }
  if (results.value.length === 0) {
    return t('remoteIssuePicker.emptyResults');
  }
  const count = t(
    'remoteIssuePicker.resultCount',
    { count: results.value.length },
    results.value.length,
  );
  return outOfScopeId.value ? `${count} ${t('remoteIssuePicker.outOfScopeHint')}` : count;
});

const scopeToggleLabel = computed(() =>
  scope ? t('remoteIssuePicker.scopeToggleLabel', { title: scope.remoteProjectTitle }) : '',
);

function linkedTooltip(ref: RemoteIssueRefDto): string {
  const base = `${t('timerView.remoteIssue.linkedTooltipPrefix')} #${ref.remoteIssueId}: ${ref.cachedTitle}`;
  return ref.cachedRemoteProjectTitle ? `${base} · ${ref.cachedRemoteProjectTitle}` : base;
}

function resultAccessibleName(result: RemoteIssueSearchResult): string {
  const base = result.remoteProjectTitle
    ? `#${result.remoteIssueId} ${result.title} ${result.remoteProjectTitle}`
    : `#${result.remoteIssueId} ${result.title}`;
  return result.remoteIssueId === outOfScopeId.value
    ? `${base} ${t('remoteIssuePicker.outOfScopeHint')}`
    : base;
}

/** A result title split around the searched text, so the match can be marked. */
function titleParts(title: string): Array<{ text: string; match: boolean }> {
  const query = highlightQuery.value;
  const at = query ? title.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) {
    return [{ text: title, match: false }];
  }
  return [
    { text: title.slice(0, at), match: false },
    { text: title.slice(at, at + query.length), match: true },
    { text: title.slice(at + query.length), match: false },
  ].filter((part) => part.text);
}

/**
 * A result's remote project, shown unless it is the scope the search ran in: there every row
 * would repeat it, so only subprojects are named. It stays in the accessible name either way.
 */
function visibleProjectTitle(result: RemoteIssueSearchResult): string | undefined {
  return result.remoteProjectTitle === searchedScopeTitle.value
    ? undefined
    : result.remoteProjectTitle;
}

/** The query keeps the initial focus, though the mode control comes first. */
function focusQueryInput(event?: Event) {
  event?.preventDefault();
  // The input by its id: the popover content is teleported, and the component ref's exposed
  // `inputRef` is not reliably an element by the time this runs.
  const exposed = queryInput.value?.inputRef;
  const input =
    exposed instanceof HTMLElement ? exposed : document.getElementById('remote-issue-query');
  input?.focus();
}

// Shared by every path that opens the popover (the unlinked trigger, the Edit
// menu item, and the popover's own controlled reopen) so state — including
// the scope toggle — resets the same way regardless of entry point.
async function resetForOpen() {
  state.mode = REMOTE_ISSUE_SEARCH_MODE_ORDER[0];
  applyScope.value = true;
  hasSearched.value = false;
  await nextTick();
  focusQueryInput();
}

/** Room the popover needs below its row: header, mode, query and a full results list. */
const POPOVER_ROOM_PX = 440;

/** The nearest ancestor that scrolls vertically, or the page. */
function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node;
    }
  }
  return document.scrollingElement instanceof HTMLElement ? document.scrollingElement : null;
}

/**
 * Scrolls the trigger's row up until the popover fits below it, so it opens below rather than
 * flipping over the rows above (the running row, a day's total). Flipping stays the last resort,
 * when the page cannot scroll that far.
 */
function makeRoomBelow() {
  const element = rootEl.value;
  if (!element) {
    return;
  }
  const missing = POPOVER_ROOM_PX - (window.innerHeight - element.getBoundingClientRect().bottom);
  if (missing > 0) {
    scrollParent(element)?.scrollBy({ top: missing, behavior: 'instant' });
  }
}

const coarse = useCoarsePointer();
/**
 * Below its row, or above it under a coarse pointer, where the on-screen keyboard the focused query
 * brings up would cover a picker below it; the popover flips below only when it does not fit above.
 */
const side = shallowRef<'top' | 'bottom'>('bottom');

function sideForOpen(): 'top' | 'bottom' {
  return coarse.value ? 'top' : 'bottom';
}

/** The gap between the popover and the row it belongs to, the same 4px as the start editor's. */
const POPOVER_GAP_PX = 4;
/** How far the quiet trigger's touch pressed fill reaches past its text (its 0.375rem spread). */
const PRESSED_FILL_SPREAD_PX = 6;
/**
 * The popover's distance from its reference: 4px, or with `alignTo` (a cell inside the row) the
 * distance from that cell's edge to the row's edge on the popover's side plus 4px, so the popover
 * starts just past the row and the row keeps its divider. From the quiet Link issue trigger, below
 * or above the row (a coarse pointer), it starts 8px from the trigger's pressed fill instead, as a
 * select list does from its trigger, so the gap reads from the pressed trigger, not from the row.
 */
const sideOffset = shallowRef(POPOVER_GAP_PX);
/**
 * With `alignTo`, above its row (a coarse pointer): how far the popover's end edge goes past the
 * `alignTo` cell's, out to the page content's end edge (the list card's), so it covers the page
 * header's action whole instead of cutting across it. Zero below the row.
 */
const alignOffset = shallowRef(0);

function measureSideOffset() {
  const row = alignTo?.closest('[role="row"]');
  alignOffset.value = 0;
  if (alignTo && side.value === 'top') {
    // The page content ends where the list card does.
    const page = alignTo.closest('[data-testid="timer-view-page"]');
    // `alignOffset` on an end-aligned popover counts towards the start, so a shift towards the
    // page's end edge is negative.
    if (page) {
      alignOffset.value = Math.min(
        0,
        alignTo.getBoundingClientRect().right - page.getBoundingClientRect().right,
      );
    }
  }
  if (!alignTo || !row) {
    sideOffset.value = POPOVER_GAP_PX;
    return;
  }
  const rowBox = row.getBoundingClientRect();
  const cellBox = alignTo.getBoundingClientRect();
  // The button itself: the root is taller than it under a fine pointer.
  const trigger = rootEl.value?.querySelector('button');
  if (!currentRef && !pill && trigger) {
    const triggerBox = trigger.getBoundingClientRect();
    sideOffset.value =
      (side.value === 'top'
        ? cellBox.top - (triggerBox.top - PRESSED_FILL_SPREAD_PX)
        : triggerBox.bottom + PRESSED_FILL_SPREAD_PX - cellBox.bottom) +
      TAP_POPOVER_CONTENT.sideOffset;
    return;
  }
  const inset = side.value === 'top' ? cellBox.top - rowBox.top : rowBox.bottom - cellBox.bottom;
  sideOffset.value = Math.max(0, inset) + POPOVER_GAP_PX;
}

const phone = useMediaQuery(PHONE_MEDIA_QUERY);
const appConfig = useAppConfig();
/** The page's side gutter on a phone, which the picker runs along. */
const PHONE_GUTTER_PX = 16;
/**
 * Where the picker opens on a phone (`placePhonePicker`), whatever row opened it: under the top
 * bar, so its focused query sits near the top and the on-screen keyboard leaves its results in
 * view, ending 8px above its trigger's row; or, when that leaves it too short, covering that row
 * whole (`rows`, the trigger row and the row after it, for `coverRow`). `reference` is the top bar;
 * null away from a phone.
 */
const phonePlacement = shallowRef<{
  reference: HTMLElement;
  top: number;
  bottom: number | null;
  rows: ReadonlyArray<Element>;
} | null>(null);

function placeOnPhone(): boolean {
  phonePlacement.value = null;
  const bar = phone.value ? document.querySelector('[data-testid="app-topbar"]') : null;
  const root = rootEl.value;
  if (!(bar instanceof HTMLElement) || !root) {
    return false;
  }
  const row = root.closest('[role="row"]');
  const allRows = Array.from(document.querySelectorAll('[role="row"]'));
  const index = row ? allRows.indexOf(row) : -1;
  // The row's first line (the Timer's Task name, duration and play) sits above the trigger.
  const rowTop = (row ?? root).getBoundingClientRect().top;
  phonePlacement.value = {
    reference: bar,
    ...placePhonePicker(bar.getBoundingClientRect().bottom, rowTop),
    rows: index < 0 ? [] : allRows.slice(index, index + 2),
  };
  return true;
}

const popoverContent = computed(() =>
  phonePlacement.value
    ? {
        side: 'bottom' as const,
        align: 'start' as const,
        sideOffset: PHONE_PICKER_GAP_PX,
        alignOffset: PHONE_GUTTER_PX,
        collisionPadding: PHONE_GUTTER_PX,
        onOpenAutoFocus: focusQueryInput,
      }
    : {
        side: side.value,
        align: alignTo ? ('end' as const) : ('start' as const),
        sideOffset: sideOffset.value,
        alignOffset: alignOffset.value,
        collisionPadding: 16,
        onOpenAutoFocus: focusQueryInput,
      },
);

/**
 * On a phone, the height a picker the row set no bottom edge for grows to so it covers its row
 * whole (`coverRow`, measured in `snapResults`). Null when it ends where its content does.
 */
const rowCoverHeight = shallowRef<number | null>(null);

/**
 * On a phone the picker ends 16px above the bottom of the visible area (above the on-screen
 * keyboard, `useVisibleViewport`), and either 8px above its trigger's row or, grown, on a row's
 * bottom divider; only its results scroll.
 */
const phoneHeightStyle = computed(() => {
  const placed = phonePlacement.value;
  if (!placed) {
    return undefined;
  }
  const visible = `calc(var(--visible-top, 0px) + var(--visible-height, 100dvh) - ${placed.top + PHONE_GUTTER_PX}px)`;
  return {
    maxHeight:
      placed.bottom === null ? visible : `min(${visible}, ${placed.bottom - placed.top}px)`,
    minHeight: rowCoverHeight.value === null ? undefined : `${rowCoverHeight.value}px`,
  };
});

async function onTriggerClick() {
  if (!placeOnPhone()) {
    side.value = sideForOpen();
    if (side.value === 'bottom') {
      makeRoomBelow();
    }
    measureSideOffset();
  }
  open.value = true;
  await resetForOpen();
}

async function onOpenChange(value: boolean) {
  open.value = value;
  if (!value) {
    hasSearched.value = false;
    return;
  }
  await resetForOpen();
}

function onClose() {
  open.value = false;
  hasSearched.value = false;
}

/** What the shown results answer, so Enter on an unchanged query picks instead of re-searching. */
const searchedKey = shallowRef('');
const currentKey = computed(() => `${state.mode}\n${applyScope.value}\n${state.query}`);
/** The result Enter picks: the first after every search, moved by the arrow keys. */
const activeIndex = shallowRef(0);
const resultsList = useTemplateRef<HTMLElement>('resultsList');
const pickerEl = useTemplateRef<HTMLElement>('pickerEl');

/**
 * On a phone, the results list's height while it scrolls, snapped to the bottom of the last result
 * that fits whole (`wholeItemsHeight`): no strip of a cut result shows, and the picker shrinks by
 * the remainder. Null when every result fits, and away from a phone.
 */
const resultsSnapHeight = shallowRef<number | null>(null);

/**
 * Measures the list at its unsnapped height and snaps it; then a picker the row set no bottom
 * edge for grows from where its content ends to cover its row whole (`coverRow`).
 */
async function snapResults() {
  resultsSnapHeight.value = null;
  rowCoverHeight.value = null;
  const placed = open.value ? phonePlacement.value : null;
  if (!placed) {
    return;
  }
  await nextTick();
  const list = resultsList.value;
  if (list && list.scrollHeight > list.clientHeight) {
    const contentTop = list.getBoundingClientRect().top - list.scrollTop;
    const bottoms = Array.from(
      list.children,
      (item) => item.getBoundingClientRect().bottom - contentTop,
    );
    resultsSnapHeight.value = wholeItemsHeight(list.clientHeight, bottoms);
    await nextTick();
  }
  const picker = pickerEl.value;
  if (placed.bottom !== null || !picker) {
    return;
  }
  const viewport = window.visualViewport;
  const limit =
    (viewport ? viewport.offsetTop + viewport.height : window.innerHeight) - PHONE_GUTTER_PX;
  const box = picker.getBoundingClientRect();
  const rows = placed.rows.map((row) => row.getBoundingClientRect());
  const bottom = coverRow(box.bottom, rows, limit);
  rowCoverHeight.value = bottom > box.bottom ? bottom - box.top : null;
}

watch([open, phonePlacement, results], snapResults, { flush: 'post' });

const resnap = () => void snapResults();

// The on-screen keyboard changes the room the picker has (`useVisibleViewport`), so the list snaps
// again; that listener was added first, so the picker's height already follows when this runs.
watch(
  () => open.value && phonePlacement.value !== null,
  (active, _previous, onCleanup) => {
    const viewport = window.visualViewport;
    if (!active || !viewport) {
      return;
    }
    viewport.addEventListener('resize', resnap);
    onCleanup(() => viewport.removeEventListener('resize', resnap));
  },
);

/**
 * Not awaited by the form: an awaited submit makes UForm disable its fields until the search
 * ends, which drops the query's focus. The search's own loading state shows progress instead.
 */
function submit() {
  const active = results.value[activeIndex.value];
  if (hasSearched.value && !loading.value && active && searchedKey.value === currentKey.value) {
    selectResult(active);
    return;
  }
  hasSearched.value = true;
  activeIndex.value = 0;
  searchedKey.value = currentKey.value;
  highlightQuery.value = state.mode === 'title' ? state.query.trim() : '';
  searchedScopeTitle.value = scope && applyScope.value ? scope.remoteProjectTitle : '';
  void search({ mode: state.mode, query: state.query }, applyScope.value);
}

// Typing goes on in the query (its focus ring shows where), also after a click on the search
// icon: focus returns to it as soon as a search's results or error render.
watch(
  [results, errorKey],
  () => {
    if (open.value && hasSearched.value) {
      focusQueryInput();
    }
  },
  { flush: 'post' },
);

/** Arrow keys move between the query and the results; the focused result becomes the active one. */
function moveActive(step: 1 | -1) {
  const buttons = resultsList.value?.querySelectorAll('button') ?? [];
  const focusedIndex = Array.from<Element | null>(buttons).indexOf(document.activeElement);
  const next = focusedIndex < 0 ? (step === 1 ? activeIndex.value : -1) : focusedIndex + step;
  if (next < 0) {
    focusQueryInput();
    return;
  }
  const target = buttons[Math.min(next, buttons.length - 1)];
  target?.focus();
}

function selectResult(result: RemoteIssueSearchResult) {
  emit('link', {
    remoteIssueId: result.remoteIssueId,
    cachedTitle: result.title,
    cachedRemoteProjectTitle: result.remoteProjectTitle,
  });
  onClose();
}

function unlink() {
  emit('unlink');
  onClose();
}

onBeforeUnmount(() => {
  open.value = false;
});
</script>

<template>
  <span
    ref="rootEl"
    v-bind="$attrs"
    class="group/ri relative inline-flex h-7 min-w-7 items-center justify-start pointer-coarse:h-auto"
  >
    <UTooltip
      v-if="currentRef && currentRef.url"
      :text="linkedTooltip(currentRef)"
      :content="{ side: 'top' }"
    >
      <UButton
        :to="currentRef.url"
        target="_blank"
        external
        variant="link"
        color="neutral"
        size="xs"
        class="h-6 min-h-6 min-w-6 justify-start px-0 text-caption font-normal leading-none tabular-nums text-default hover:text-primary hover:underline focus-visible:text-primary"
        :label="`#${currentRef.remoteIssueId}`"
        :aria-label="linkedTooltip(currentRef)"
        :data-testid="linkTestid"
      />
    </UTooltip>
    <UTooltip v-else-if="currentRef" :text="linkedTooltip(currentRef)" :content="{ side: 'top' }">
      <span
        tabindex="0"
        class="inline-flex h-6 min-h-6 min-w-6 items-center justify-start text-caption leading-none tabular-nums text-default"
        :data-testid="cachedTestid"
      >
        #{{ currentRef.remoteIssueId }}
      </span>
    </UTooltip>

    <div v-if="showEditMenu" :class="editMenuClass" data-testid="remote-issue-picker-edit-menu">
      <div class="grid gap-0.5 rounded-md bg-default p-1 shadow-lg ring ring-default">
        <UButton
          icon="i-lucide-pencil"
          color="neutral"
          variant="ghost"
          class="w-full justify-start pointer-coarse:min-h-11"
          :label="t('common.edit')"
          :aria-label="t('timerView.remoteIssue.editLabel')"
          data-testid="remote-issue-picker-trigger"
          @click.stop="onTriggerClick"
        />
        <UButton
          icon="i-lucide-unlink"
          color="error"
          variant="ghost"
          class="w-full justify-start pointer-coarse:min-h-11"
          :label="t('remoteIssuePicker.unlinkButton')"
          :aria-label="t('remoteIssuePicker.unlinkButton')"
          data-testid="remote-issue-picker-unlink"
          @click.stop="unlink"
        />
      </div>
    </div>
    <UButton
      v-else-if="!currentRef && pill"
      icon="i-lucide-link"
      color="neutral"
      variant="outline"
      size="xs"
      :active="open"
      active-variant="soft"
      class="text-sm font-normal"
      :class="TOUCH_PILL_CLASS"
      :label="t('remoteIssuePicker.linkAction')"
      :aria-label="t('remoteIssuePicker.linkActionLabel')"
      :data-testid="unlinkedTestid ?? 'remote-issue-picker-trigger'"
      @click.stop="onTriggerClick"
    />
    <!--
      A quiet text action in the issue numbers' size: muted at rest, emerald and underlined on
      hover and on focus. While its picker is open it looks pressed, as every open trigger does:
      the pressed fill (`bg-touch-pressed`) on a pill hugging the glyph and label, 6px past them,
      drawn as a spread shadow so nothing moves, the label in `text-highlighted` and only the
      glyph emerald, no underline. On a phone under a coarse pointer, where the row grows the
      trigger to its 44px lane with the text at the top, the fill is a 32px pill behind the glyph
      and label instead, 8px past them and centred on the text line (the button's 4px top padding
      plus half a line), so it stays inside the row; the hit area stays the whole lane.
    -->
    <UButton
      v-else-if="!currentRef"
      icon="i-lucide-link"
      color="neutral"
      variant="link"
      size="xs"
      class="h-6 gap-1 whitespace-nowrap px-0 text-caption font-normal pointer-fine:aria-expanded:bg-touch-pressed pointer-fine:aria-expanded:shadow-[0_0_0_0.375rem_var(--app-touch-pressed)] sm:pointer-coarse:aria-expanded:bg-touch-pressed sm:pointer-coarse:aria-expanded:shadow-[0_0_0_0.375rem_var(--app-touch-pressed)] max-sm:pointer-coarse:isolate max-sm:pointer-coarse:aria-expanded:before:absolute max-sm:pointer-coarse:aria-expanded:before:-inset-x-2 max-sm:pointer-coarse:aria-expanded:before:top-[calc(0.25rem+0.5lh-1rem)] max-sm:pointer-coarse:aria-expanded:before:-z-1 max-sm:pointer-coarse:aria-expanded:before:h-8 max-sm:pointer-coarse:aria-expanded:before:rounded-full max-sm:pointer-coarse:aria-expanded:before:bg-touch-pressed"
      :class="
        open
          ? 'text-highlighted'
          : 'text-muted hover:text-primary hover:underline focus-visible:text-primary focus-visible:underline'
      "
      :ui="{ leadingIcon: open ? 'size-3.5 text-primary' : 'size-3.5' }"
      :label="t('remoteIssuePicker.linkAction')"
      :aria-label="t('remoteIssuePicker.linkActionLabel')"
      :aria-expanded="open"
      :data-testid="unlinkedTestid ?? 'remote-issue-picker-trigger'"
      @click.stop="onTriggerClick"
    />

    <UPopover
      :open="open"
      :modal="false"
      :reference="phonePlacement?.reference ?? alignTo ?? rootEl ?? undefined"
      :content="popoverContent"
      @update:open="onOpenChange"
    >
      <template #content>
        <!--
          448px wide. With `alignTo` (the Timer's duration cell) its end edge lines up with that
          column's end, below the row (above it under a coarse pointer, clear of the on-screen
          keyboard), flipping only when there is no room: it stays inside the list, covers the Project,
          Issue and Time columns whole and leaves the Task column and the row tiles (the running
          row's stop) in view. Otherwise it opens from the trigger. On a phone it opens 8px under
          the top bar across the 16px gutters, ending 8px above its trigger's row (or, when that
          leaves it too short, covering that row whole), a column whose results list alone scrolls,
          showing only whole results.
        -->
        <div
          ref="pickerEl"
          role="group"
          :aria-labelledby="headingId"
          class="grid w-112 max-w-[calc(100vw-2rem)] gap-3 p-4 max-sm:flex max-sm:flex-col max-sm:overflow-y-auto"
          :style="phoneHeightStyle"
          data-testid="remote-issue-picker-popover"
        >
          <!--
            The action as the heading (in English its label; Polish names the issue there, as the
            row's short "Połącz" does not), then the Task being linked (when the caller
            knows it) on its own line, then where the link goes: the day whose entries move and
            the Tracker. On a phone the dialogs' quiet close X ends the header,
            centred on the heading's line, its 44px target 12px clear of the text (18px from the
            32px button).
          -->
          <div class="flex min-w-0 items-start gap-4.5">
            <div class="grid min-w-0 flex-1 gap-0.5">
              <h3 :id="headingId" class="m-0 text-sm font-semibold text-highlighted">
                {{ t('remoteIssuePicker.linkHeading') }}
              </h3>
              <p
                v-if="contextLabel"
                class="m-0 truncate text-sm text-default"
                data-testid="remote-issue-picker-context"
              >
                {{ contextLabel }}
              </p>
              <p
                class="m-0 truncate text-xs text-muted"
                data-testid="remote-issue-picker-destination"
              >
                <!-- The day whose entries a link moves, when known, then the Tracker it goes to,
                   parted by the app's padded separator, as in the result rows. -->
                <template v-if="dayLabel">
                  <span>{{ t('remoteIssuePicker.dayContext', { day: dayLabel }) }}</span>
                  <span class="before:mx-1.5 before:content-['·']">{{ config.name }}</span>
                </template>
                <template v-else>{{ config.name }}</template>
              </p>
            </div>
            <UButton
              v-if="phonePlacement"
              :icon="appConfig.ui.icons.close"
              color="neutral"
              variant="ghost"
              class="-mt-1.5 shrink-0"
              :aria-label="t('common.close')"
              data-testid="remote-issue-picker-close"
              @click="onClose"
            />
          </div>

          <UForm
            :schema="remoteIssuePickerFormSchema"
            :state="state"
            class="grid gap-2"
            @submit="submit"
          >
            <!--
              The search mode first, the app's segmented control, since it decides what the query
              means. The query still takes the popover's initial focus.
            -->
            <SegmentedControl
              class="w-fit"
              floating
              :options="modeOptions"
              :selected="state.mode"
              :label="t('remoteIssuePicker.modeLabel')"
              data-testid="remote-issue-picker-mode"
              @select="(mode) => (state.mode = mode)"
            />
            <!--
              The search submit is the input's own quiet leading icon. Enter searches, and on an
              unchanged query picks the active result; the down arrow moves into the results. Its
              primary ring shows on any focus, also when a search hands focus back to it.
            -->
            <UInput
              id="remote-issue-query"
              ref="queryInput"
              v-model="state.query"
              class="w-full"
              :ui="{ leading: 'ps-1', base: 'focus:ring-2 focus:ring-primary' }"
              :aria-label="t('remoteIssuePicker.queryLabel')"
              :placeholder="t(queryPlaceholderKey)"
              data-testid="remote-issue-picker-query"
              @keydown.down.prevent="moveActive(1)"
            >
              <template #leading>
                <UTooltip :text="t('remoteIssuePicker.submitButton')" :content="{ side: 'top' }">
                  <UButton
                    type="submit"
                    icon="i-lucide-search"
                    color="neutral"
                    variant="link"
                    size="xs"
                    square
                    class="text-dimmed hover:text-default"
                    :loading="loading"
                    :aria-label="t('remoteIssuePicker.submitButton')"
                    data-testid="remote-issue-picker-submit"
                  />
                </UTooltip>
              </template>
            </UInput>
          </UForm>

          <UCheckbox
            v-if="scope"
            id="remote-issue-picker-scope-toggle"
            v-model="applyScope"
            size="sm"
            :label="scopeToggleLabel"
            data-testid="remote-issue-picker-scope-toggle"
          />

          <!-- The search status (the result count, nothing found, an error) as a muted caption
               between the field and the results. -->
          <p
            class="m-0 -mt-1 text-caption text-muted empty:hidden"
            role="status"
            aria-live="polite"
            data-testid="remote-issue-picker-status"
          >
            {{ statusMessage }}
          </p>

          <!--
            Full-width option rows, aligned with the input: its edges and its text inset, 8px
            below it. The active row (the first after a search) carries a quiet tonal fill, no
            frame, so the query's primary focus ring stays the only one: Enter in the query picks
            it. Under a coarse pointer no row is filled until a finger presses it or the arrow keys
            reach it; Enter still picks the first.
          -->
          <ul
            v-if="hasSearched && results.length > 0"
            ref="resultsList"
            class="m-0 -mt-1 grid max-h-60 list-none gap-0.5 overflow-auto p-0 max-sm:min-h-0 max-sm:max-h-none"
            :style="
              resultsSnapHeight === null ? undefined : { maxHeight: `${resultsSnapHeight}px` }
            "
            :aria-label="t('remoteIssuePicker.resultsLabel')"
            data-testid="remote-issue-picker-results"
          >
            <li v-for="(result, index) in results" :key="result.remoteIssueId">
              <UButton
                type="button"
                color="neutral"
                variant="ghost"
                block
                class="h-auto justify-start rounded-md px-2.5 py-1 text-left pointer-coarse:min-h-11 hover:bg-elevated focus-visible:bg-elevated pointer-coarse:active:bg-elevated dark:hover:bg-accented/60 dark:focus-visible:bg-accented/60 dark:pointer-coarse:active:bg-accented/60"
                :class="index === activeIndex && !coarse && 'bg-elevated dark:bg-accented/60'"
                :data-active="index === activeIndex || undefined"
                :aria-label="resultAccessibleName(result)"
                :data-testid="`remote-issue-picker-result-${result.remoteIssueId}`"
                @click="selectResult(result)"
                @focus="activeIndex = index"
                @keydown.down.prevent="moveActive(1)"
                @keydown.up.prevent="moveActive(-1)"
              >
                <span class="flex min-w-0 flex-col items-start gap-0.5">
                  <!-- The searched text in the title is semibold, highlighted, with no wash. -->
                  <span class="w-full truncate text-sm font-normal text-default">
                    <template
                      v-for="(part, partIndex) in titleParts(result.title)"
                      :key="partIndex"
                    >
                      <mark v-if="part.match" class="bg-transparent font-semibold text-highlighted">
                        {{ part.text }}
                      </mark>
                      <template v-else>{{ part.text }}</template>
                    </template>
                  </span>
                  <!-- A regular-weight muted caption: the id with tabular figures, as in the rows,
                       then the remote project; one separator glyph (·) across the app. -->
                  <span
                    class="flex w-full min-w-0 items-baseline gap-1.5 text-caption font-normal text-muted"
                  >
                    <span class="shrink-0 tabular-nums">#{{ result.remoteIssueId }}</span>
                    <span
                      v-if="visibleProjectTitle(result)"
                      class="truncate before:me-1.5 before:content-['·']"
                    >
                      {{ visibleProjectTitle(result) }}
                    </span>
                  </span>
                  <span
                    v-if="result.remoteIssueId === outOfScopeId"
                    class="truncate text-caption font-normal text-warning"
                    data-testid="remote-issue-picker-out-of-scope-hint"
                  >
                    {{ t('remoteIssuePicker.outOfScopeHint') }}
                  </span>
                </span>
              </UButton>
            </li>
          </ul>
        </div>
      </template>
    </UPopover>
  </span>
</template>
