<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui';
import { TRACKER_SYSTEM_TYPE_LABELS } from '@osi/time-tracker-remote-trackers/contracts';

const { t } = useI18n();
usePageTitle(() => t('trackers.pageTitle'));
const toast = useAppToast();
const confirm = useAppConfirm();
const { $csrfFetch } = useNuxtApp();
// Forwards the incoming request cookies during SSR so the list is authenticated.
const requestFetch = useRequestFetch();

const { get: getSecret, clear: clearSecret } = useTrackerSecret();
const { dropTracker } = useActiveTrackers();

// `getSecret` reads localStorage, which SSR cannot see (it always returns
// null there). Rendering the import action's disabled state from `getSecret`
// directly would disagree between the server-rendered HTML and the first
// client render (before hydration finishes), causing a hydration mismatch.
// Stay in the SSR-safe "disabled" state until mounted, then recompute once
// client-side data is actually available.
const secretsReady = ref(false);
onMounted(() => {
  secretsReady.value = true;
});

const {
  data: trackersData,
  pending: trackersPending,
  error: trackersError,
  refresh: fetchTrackers,
} = useAsyncData('trackers', () => requestFetch<Array<TrackerDto>>('/api/trackers'));

const trackers = computed(() => trackersData.value ?? []);
// The last error stays until the next answer, so a retry keeps it on screen while it loads.
const loadErrorKey = computed(() =>
  trackersError.value ? extractCaughtMessageKey(trackersError.value, 'trackers.loadError') : null,
);
// Only once the list has loaded, so the empty state never flashes while it is in flight, and
// never for a list that failed to load.
const isEmpty = computed(
  () => !trackersPending.value && !loadErrorKey.value && trackers.value.length === 0,
);
const dialogOpen = ref(false);
const editingTracker = ref<TrackerDto | null>(null);
const importDialogOpen = ref(false);
const importingTracker = ref<TrackerDto | null>(null);
/** The row tile whose dialog is open, so it shows as pressed behind the scrim. */
const pressedAction = ref<{ id: string; action: 'extra' | 'edit' | 'delete' } | null>(null);

function openCreate() {
  editingTracker.value = null;
  dialogOpen.value = true;
}

function openEdit(tracker: TrackerDto) {
  editingTracker.value = tracker;
  pressedAction.value = { id: tracker.id, action: 'edit' };
  dialogOpen.value = true;
}

function openImport(tracker: TrackerDto) {
  importingTracker.value = tracker;
  pressedAction.value = { id: tracker.id, action: 'extra' };
  importDialogOpen.value = true;
}

watch([dialogOpen, importDialogOpen], ([editOpen, importOpen]) => {
  if (!editOpen && !importOpen) {
    pressedAction.value = null;
  }
});

async function onDelete(tracker: Pick<TrackerDto, 'id' | 'name'>) {
  pressedAction.value = { id: tracker.id, action: 'delete' };
  const accepted = await confirm({
    title: t('trackers.deleteConfirmHeader'),
    description: t('trackers.deleteConfirmMessage', { name: tracker.name }),
    emphasis: tracker.name,
    confirmLabel: t('trackers.deleteConfirmAccept'),
    cancelLabel: t('common.cancel'),
  }).finally(() => {
    pressedAction.value = null;
  });
  if (!accepted) {
    return;
  }

  try {
    await $csrfFetch(`/api/trackers/${tracker.id}`, { method: 'DELETE' });
    clearSecret(tracker.id);
    dropTracker(tracker.id);
    await fetchTrackers();
    toast.success(t('trackers.toastDeletedSummary'), t('trackers.toastDeletedDetail'));
  } catch (err) {
    const key = extractCaughtMessageKey(err, 'error.unexpected');
    toast.error(t(key));
  }
}

/** A Tracker's address as shown: its URL without the scheme. */
function displayAddress(baseUrl: string) {
  return baseUrl.replace(/^https?:\/\//, '');
}

/** The " · " before the access on a phone, in the access's 16px start inset. */
const KIND_SEPARATOR = 'absolute start-0 w-4 text-center';

/** How the browser reaches a Tracker, as an icon: a globe, or the extension's puzzle piece. */
function accessIcon(tracker: Pick<TrackerDto, 'directBrowserAccess'>): string {
  return tracker.directBrowserAccess ? 'i-lucide-globe' : 'i-lucide-puzzle';
}

/** How the browser reaches a Tracker, in words: directly, or through the OSI extension. */
function accessLabel(tracker: Pick<TrackerDto, 'directBrowserAccess'>): string {
  return tracker.directBrowserAccess ? t('trackers.accessDirect') : t('trackers.accessExtension');
}

const columns = computed<Array<TableColumn<TrackerDto>>>(() => {
  // Read at the top level so this computed re-evaluates (and rebuilds the
  // `actions` cell closures below) once `secretsReady` flips post-mount -
  // reading it only inside the nested `cell` callback would not register as
  // a dependency of this computed, since that callback runs later, outside
  // this function's own reactive tracking.
  const ready = secretsReady.value;
  const pressed = pressedAction.value;
  const hasSecretFor = (tracker: TrackerDto) => ready && Boolean(getSecret(tracker.id));

  /**
   * The "Import history" pill on a phone, where it starts the Name cell's last line: the row
   * actions' extra action, the same look, name, touch padding and pressed fill.
   */
  function importPill(tracker: TrackerDto) {
    const hasSecret = hasSecretFor(tracker);
    const label = hasSecret ? t('trackers.importButton') : t('trackers.importNoSecretHint');
    return h(
      resolveComponent('UTooltip'),
      {
        text: label,
        disabled: label === t('trackers.importButton'),
        content: { side: 'top' },
      },
      () =>
        h(resolveComponent('UButton'), {
          icon: 'i-lucide-import',
          label: t('trackers.importButton'),
          color: 'neutral',
          variant: 'soft',
          size: 'sm',
          class: [
            'text-default',
            TOUCH_PILL_CLASS,
            pressed?.id === tracker.id &&
              pressed.action === 'extra' &&
              'bg-accented text-highlighted',
          ],
          disabled: !hasSecret,
          'aria-label': label,
          'data-testid': `phone-import-tracker-${tracker.id}`,
          onClick: () => openImport(tracker),
        }),
    );
  }

  return [
    {
      accessorKey: 'name',
      header: t('trackers.columnName'),
      // Led by the type mark, as on Projects. Below `lg`, where the Tracker URL column is left
      // out, the address is a second line under the name in the smaller caption size: a link to
      // the Tracker in the link style it has on the desktop (muted on a phone), with the external
      // arrow trailing it; a long address truncates inside the cell (`min-w-0`: a grid
      // item otherwise grows to its whole text). Under a coarse pointer its target runs from the
      // name's baseline to the row's bottom edge across the cell (positioned), never over the name.
      // On a phone the cell holds the whole row, the other columns folded away, its text at the
      // card's full width: the name (wrapping before it truncates); tight under it, as the name's
      // own second line, the Tracker type and access joined by " · "; the address, its 44px target
      // its own box, bordering no other text; then, 8px below, the "Import history" pill under the
      // name with Edit and Delete at the card's inner edge.
      cell: ({ row }) =>
        h('span', { class: 'flex min-w-0 items-center gap-2 max-lg:items-start' }, [
          h(resolveComponent('TrackerTypeMark'), { systemType: row.original.systemType }),
          h('span', { class: 'grid min-w-0 max-sm:flex-1' }, [
            h(
              'span',
              {
                class:
                  'truncate font-medium text-highlighted max-sm:line-clamp-2 max-sm:whitespace-normal',
              },
              row.original.name,
            ),
            h(
              resolveComponent('ULink'),
              {
                to: row.original.baseUrl,
                target: '_blank',
                external: true,
                class:
                  'inline-flex max-w-full min-w-0 items-center gap-0.5 justify-self-start rounded-sm pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:top-9 pointer-coarse:after:bottom-0 max-lg:pointer-coarse:mt-1 max-sm:order-2 max-sm:mt-1 max-sm:pointer-coarse:relative max-sm:pointer-coarse:min-h-11 max-sm:pointer-coarse:after:top-1/2 max-sm:pointer-coarse:after:bottom-auto max-sm:pointer-coarse:after:h-11 max-sm:pointer-coarse:after:-translate-y-1/2 text-caption text-muted hover:text-highlighted hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-primary sm:text-primary sm:hover:text-primary lg:hidden',
                'data-testid': `tracker-address-${row.original.id}`,
              },
              () => [
                h('span', { class: 'min-w-0 truncate' }, displayAddress(row.original.baseUrl)),
                h(resolveComponent('UIcon'), {
                  name: 'i-lucide-arrow-up-right',
                  class: 'size-3.5 shrink-0',
                  'aria-hidden': 'true',
                }),
              ],
            ),
            // The type and the access as wrapping items shifted 16px past a clipping edge, the
            // " · " in the access's start inset, as on Projects: a line break drops the separator.
            // On a phone it follows the name (`order`).
            h(
              'span',
              { class: 'hidden overflow-hidden max-sm:order-1 max-sm:mt-0.5 max-sm:block' },
              [
                h(
                  'span',
                  {
                    class: '-ms-4 flex flex-wrap whitespace-normal text-caption text-muted',
                    'data-testid': `tracker-kind-${row.original.id}`,
                  },
                  [
                    h(
                      'span',
                      { class: 'ps-4' },
                      TRACKER_SYSTEM_TYPE_LABELS[row.original.systemType],
                    ),
                    h('span', { class: 'relative flex min-w-0 items-center gap-1 ps-4' }, [
                      h('span', { class: KIND_SEPARATOR, 'aria-hidden': 'true' }, ' · '),
                      h(resolveComponent('UIcon'), {
                        name: accessIcon(row.original),
                        class: 'size-3.5 shrink-0',
                        'aria-hidden': 'true',
                      }),
                      h('span', { class: 'min-w-0' }, accessLabel(row.original)),
                    ]),
                  ],
                ),
              ],
            ),
            // The last line: the "Import history" pill under the name, Edit and Delete at the
            // card's inner edge.
            h(
              'span',
              {
                class: 'mt-2 hidden items-center justify-between gap-2 max-sm:order-3 max-sm:flex',
              },
              [
                importPill(row.original),
                h(resolveComponent('RowActions'), {
                  editLabel: t('common.edit'),
                  deleteLabel: t('common.delete'),
                  editTestid: `phone-edit-tracker-${row.original.id}`,
                  deleteTestid: `phone-delete-tracker-${row.original.id}`,
                  pressed:
                    pressed?.id === row.original.id && pressed.action !== 'extra'
                      ? pressed.action
                      : undefined,
                  onEdit: () => openEdit(row.original),
                  onDelete: () => onDelete(row.original),
                }),
              ],
            ),
          ]),
        ]),
      // Below `lg` the column takes the room the Tracker URL column leaves, and its caption sits
      // on the first lane of the two-line caption band. Under a coarse pointer there the text
      // cells grow evenly and the address stands 4px off the name, so its target, from under the
      // name's glyphs to the row's bottom, is 44px tall while the two text cells stay level.
      meta: {
        class: {
          th: 'w-[12.25rem] max-lg:w-auto max-lg:align-top',
          td: 'pointer-coarse:relative max-lg:pointer-coarse:py-5',
        },
      },
    },
    {
      accessorKey: 'systemType',
      // Below `lg` the Access column folds in as this column's second line, as the address does
      // under the name, so each row reads name over address beside type over access.
      header: () =>
        h('span', { class: 'grid' }, [
          t('trackers.columnSystemType'),
          h('span', { class: 'lg:hidden' }, t('trackers.columnAccess')),
        ]),
      cell: ({ row }) =>
        h('span', { class: 'grid min-w-0' }, [
          h('span', { class: 'truncate' }, TRACKER_SYSTEM_TYPE_LABELS[row.original.systemType]),
          h(
            'span',
            { class: 'text-caption text-muted lg:hidden max-lg:pointer-coarse:mt-1' },
            accessLabel(row.original),
          ),
        ]),
      meta: {
        class: {
          th: 'w-28 max-lg:w-44 max-sm:hidden',
          td: 'truncate max-lg:pointer-coarse:py-5 max-sm:hidden',
        },
      },
    },
    {
      accessorKey: 'baseUrl',
      header: t('trackers.columnBaseUrl'),
      // The column takes the room the others spare, so the longest host shows whole at desktop
      // width. The arrow sits outside the truncating text and always shows; a longer address loses
      // its end (a path before the host) to an ellipsis, with the full URL in a tooltip.
      cell: ({ row }) =>
        h(
          resolveComponent('OverflowTooltip'),
          { text: row.original.baseUrl },
          {
            default: () =>
              h(
                resolveComponent('ULink'),
                {
                  to: row.original.baseUrl,
                  target: '_blank',
                  external: true,
                  // Reads as a link: primary with the external arrow, underlined on hover and
                  // focus.
                  class:
                    'inline-flex max-w-full items-center gap-0.5 rounded-sm align-middle text-primary hover:text-primary hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-primary',
                  'data-testid': `tracker-base-url-${row.original.id}`,
                },
                {
                  default: () => [
                    h(
                      'span',
                      { class: 'min-w-0 truncate', 'data-overflow-text': '' },
                      displayAddress(row.original.baseUrl),
                    ),
                    h(resolveComponent('UIcon'), {
                      name: 'i-lucide-arrow-up-right',
                      class: 'size-3.5 shrink-0',
                      'aria-hidden': 'true',
                    }),
                  ],
                },
              ),
          },
        ),
      // An 8px end inset: the Access icon after it still stands 24px off. Left out below `lg`,
      // where the address is the Name cell's second line.
      meta: { class: { th: 'pe-2 max-lg:hidden', td: 'pe-2 max-lg:hidden' } },
    },
    {
      // How the browser reaches the tracker: directly, or through the OSI extension. Left out below
      // `lg`, where it is the Tracker type cell's second line.
      accessorKey: 'directBrowserAccess',
      header: t('trackers.columnAccess'),
      // A muted value beside the emerald link, its icon in the same tone.
      cell: ({ row }) =>
        h('span', { class: 'flex min-w-0 items-center gap-2 text-muted' }, [
          h(resolveComponent('UIcon'), {
            name: accessIcon(row.original),
            class: 'size-4 shrink-0',
            'aria-hidden': 'true',
          }),
          h('span', { class: 'min-w-0' }, accessLabel(row.original)),
        ]),
      // Wide enough for "Direct browser access"; the longer Polish label wraps instead of hiding.
      meta: {
        class: {
          th: 'w-[12.5rem] max-lg:hidden',
          td: 'whitespace-normal max-lg:hidden',
        },
      },
    },
    {
      id: 'actions',
      // Empty header: buttons already expose accessible names; keeps the column tight.
      header: '',
      enableSorting: false,
      meta: {
        class: {
          // Fixed widths (the table is fixed-layout): the import pill and two 32px icons plus the
          // cell padding, under a coarse pointer the 44px pill and targets 8px apart; the rest
          // goes to the Tracker URL column. Below `lg` 40px more, so Tracker type sits nearer the
          // names and the pill stands further from Access.
          th: 'w-[13.25rem] pointer-coarse:w-64 max-lg:w-63 max-lg:pointer-coarse:w-74 max-sm:hidden text-end',
          // The end inset leaves the last icon's glyph 16px from the card's edge, as Name's text
          // starts 16px from the other one (the icon button pads its glyph by 8px); the start
          // inset gives the pill a 24px gutter after Access. On a phone the actions are the Name
          // cell's last line instead.
          td: 'whitespace-nowrap py-1.5 ps-2 pe-2 text-end max-sm:hidden',
        },
      },
      cell: ({ row }) => {
        const hasSecret = hasSecretFor(row.original);
        return h(resolveComponent('RowActions'), {
          editLabel: t('common.edit'),
          deleteLabel: t('common.delete'),
          editTestid: `edit-tracker-${row.original.id}`,
          deleteTestid: `delete-tracker-${row.original.id}`,
          pressed: pressed?.id === row.original.id ? pressed.action : undefined,
          extraText: t('trackers.importButton'),
          extraIcon: 'i-lucide-import',
          extraLabel: hasSecret ? t('trackers.importButton') : t('trackers.importNoSecretHint'),
          extraTestid: `import-tracker-${row.original.id}`,
          extraDisabled: !hasSecret,
          onEdit: () => openEdit(row.original),
          onDelete: () => onDelete(row.original),
          onExtra: () => openImport(row.original),
        });
      },
    },
  ];
});
</script>

<template>
  <div data-testid="trackers-page" class="space-y-6">
    <!--
      In the empty state the card's call to action is the page's one primary button; it names the
      action exactly as the quiet header button does. The chip reuses the navigation's glyph.
    -->
    <ListHeader
      :title="t('trackers.pageTitle')"
      :new-label="t('trackers.newButton')"
      new-testid="new-tracker-button"
      :quiet="isEmpty"
      :pressed="dialogOpen && !editingTracker"
      @create="openCreate"
    />

    <LoadError
      v-if="loadErrorKey"
      :message="t(loadErrorKey)"
      :retrying="trackersPending"
      testid="trackers-load-error"
      @retry="fetchTrackers()"
    />

    <EmptyState
      v-else-if="isEmpty"
      icon="i-lucide-cable"
      :title="t('trackers.emptyStateTitle')"
      :message="t('trackers.emptyState')"
      :cta-label="t('trackers.newButton')"
      testid="trackers-empty-state"
      @create="openCreate"
    />

    <UTable
      v-else
      :data="trackers"
      :columns="columns"
      :loading="trackersPending"
      data-testid="trackers-table"
      class="w-full"
      :ui="{
        root: 'panel',
        base: 'w-full table-fixed',
      }"
    >
      <!-- While the list loads it shows no "no data" text; the empty state replaces the table. -->
      <template #empty><span /></template>
    </UTable>

    <TrackerFormDialog v-model:open="dialogOpen" :tracker="editingTracker" @saved="fetchTrackers" />
    <!--
      `:key` forces a fresh component instance per tracker: `v-if` alone stays
      continuously true across two different trackers (both truthy), so the
      same instance - and its `useRemoteLogImport` composable, which captures
      `tracker` once at setup - would otherwise persist stale state (and the
      wrong tracker's adapter) from one tracker into the next.
    -->
    <TrackerImportDialog
      v-if="importingTracker"
      :key="importingTracker.id"
      v-model:open="importDialogOpen"
      :tracker="importingTracker"
    />
  </div>
</template>
