<script setup lang="ts">
import { Fragment } from 'vue';
import type { TableColumn } from '@nuxt/ui';

const { t } = useI18n();
usePageTitle(() => t('projects.pageTitle'));
const toast = useAppToast();
const confirm = useAppConfirm();
const { $csrfFetch } = useNuxtApp();
// Forwards the incoming request cookies during SSR so the list is authenticated.
const requestFetch = useRequestFetch();

const {
  data: projectsData,
  pending: projectsPending,
  error: projectsError,
  refresh: fetchProjects,
} = useAsyncData('projects', () => requestFetch<Array<ProjectDto>>('/api/projects'));

const projects = computed(() => projectsData.value ?? []);
// The last error stays until the next answer, so a retry keeps it on screen while it loads.
const loadErrorKey = computed(() =>
  projectsError.value ? extractCaughtMessageKey(projectsError.value, 'projects.loadError') : null,
);
// Only once the list has loaded, so the empty state never flashes while it is in flight, and
// never for a list that failed to load.
const isEmpty = computed(
  () => !projectsPending.value && !loadErrorKey.value && projects.value.length === 0,
);
const dialogOpen = ref(false);
const editingProject = ref<ProjectDto | null>(null);
/** The row tile whose dialog is open, so it shows as pressed behind the scrim. */
const pressedAction = ref<{ id: string; action: 'edit' | 'delete' } | null>(null);

function openCreate() {
  editingProject.value = null;
  dialogOpen.value = true;
}

function openEdit(project: ProjectDto) {
  editingProject.value = project;
  pressedAction.value = { id: project.id, action: 'edit' };
  dialogOpen.value = true;
}

watch(dialogOpen, (open) => {
  if (!open) {
    pressedAction.value = null;
  }
});

async function onDelete(project: Pick<ProjectDto, 'id' | 'name'>) {
  pressedAction.value = { id: project.id, action: 'delete' };
  const accepted = await confirm({
    title: t('projects.deleteConfirmHeader'),
    description: t('projects.deleteConfirmMessage', { name: project.name }),
    emphasis: project.name,
    confirmLabel: t('projects.deleteConfirmAccept'),
    cancelLabel: t('common.cancel'),
  }).finally(() => {
    pressedAction.value = null;
  });
  if (!accepted) {
    return;
  }

  try {
    await $csrfFetch(`/api/projects/${project.id}`, { method: 'DELETE' });
    await fetchProjects();
    toast.success(t('projects.toastDeletedSummary'), t('projects.toastDeletedDetail'));
  } catch (err) {
    const key = extractCaughtMessageKey(err, 'error.unexpected');
    toast.error(t(key));
  }
}

/**
 * A wrapping item of the Tracker cell below `lg`: one that is too long still truncates; on a phone
 * it wraps to a second line first, under the mark's hanging indent.
 */
const SCOPE_ITEM =
  'max-lg:max-w-full max-lg:truncate max-lg:ps-4 max-sm:line-clamp-2 max-sm:whitespace-normal';
/** The " · " before the scope, in the scope's start inset below `lg`. */
const SCOPE_SEPARATOR = 'max-lg:absolute max-lg:start-0 max-lg:w-4 max-lg:text-center';

/**
 * A Project's Tracker: its type mark, then its name and remote scope, or "Local project". The
 * Tracker column shows it; on a phone it is the Name cell's muted second line instead.
 */
function trackerLabel(project: ProjectDto, testid?: string) {
  const { trackerName, trackerSystemType, remoteProjectTitle } = project;
  // Local Projects get the same stone chip, so every label starts on one edge.
  if (!trackerName || !trackerSystemType) {
    return h('span', { class: 'flex min-w-0 items-center gap-2 text-muted' }, [
      h(resolveComponent('TrackerTypeMark'), { systemType: null }),
      h('span', { class: 'truncate' }, t('projects.localTrackerLabel')),
    ]);
  }
  // The Tracker's type mark, as on Trackers, then its remote scope in a quieter
  // tone, or "whole tracker" when unscoped, so a missing scope never looks like missing data.
  // From `lg` the name and scope are one truncating line. Below it the scope that does not
  // fit moves whole to a second line under the name: the name and the scope are wrapping
  // items shifted 16px past a clipping edge, and the " · " sits in the scope's start inset,
  // so it shows between them on one line and is clipped away at the start of the next.
  return h('span', { class: 'flex min-w-0 items-center gap-2 max-lg:items-start' }, [
    h(resolveComponent('TrackerTypeMark'), { systemType: trackerSystemType }),
    h('span', { class: 'truncate', 'data-testid': testid }, [
      h('span', { class: 'lg:contents max-lg:-ms-4 max-lg:flex max-lg:flex-wrap' }, [
        h('span', { class: SCOPE_ITEM }, trackerName),
        h('span', { class: `${SCOPE_ITEM} max-lg:relative text-muted` }, [
          h('span', { class: SCOPE_SEPARATOR }, ' · '),
          remoteProjectTitle ?? t('projects.remoteProjectPlaceholder'),
        ]),
      ]),
    ]),
  ]);
}

const columns = computed<Array<TableColumn<ProjectDto>>>(() => {
  // Read here, not only inside a cell callback, so the actions cells rebuild when it changes.
  const pressed = pressedAction.value;
  return [
    {
      accessorKey: 'name',
      header: t('projects.columnName'),
      // On a phone the name wraps to two lines before it truncates, and the Tracker follows as a
      // muted caption line, the Tracker column folded away.
      cell: ({ row }) =>
        h(Fragment, [
          h(
            'span',
            { class: 'font-medium text-highlighted max-sm:line-clamp-2 max-sm:whitespace-normal' },
            row.original.name,
          ),
          h(
            'span',
            {
              class: 'mt-1 hidden text-caption text-muted max-sm:block',
              'data-testid': `project-tracker-line-${row.original.id}`,
            },
            [trackerLabel(row.original)],
          ),
        ]),
      // Below `lg` the name gives the Tracker column room for its name and scope; on a phone it
      // takes what the figures and actions leave.
      meta: { class: { th: 'w-[34%] max-lg:w-[24%] max-sm:w-auto', td: 'truncate max-sm:pe-0' } },
    },
    {
      id: 'tracker',
      header: t('projects.columnTracker'),
      cell: ({ row }) => trackerLabel(row.original, `project-tracker-${row.original.id}`),
      meta: { class: { th: 'max-sm:hidden', td: 'max-sm:hidden' } },
    },
    {
      // Time tracked in the last 30 days, so Projects in use stand out.
      accessorKey: 'recentTrackedSeconds',
      header: t('projects.columnRecent'),
      cell: ({ row }) => {
        const seconds = row.original.recentTrackedSeconds;
        return h(
          'span',
          { class: seconds > 0 ? 'text-default' : 'text-dimmed' },
          formatReportDuration(seconds),
        );
      },
      // Below `lg` sized to its caption and figures and set against the actions, so the figure
      // stands about 24px from Edit and the Tracker column takes the rest. On a phone sized to
      // its caption on two lines ("Last 30" over "days"), so the name cell's lines run to 8px
      // before the figures, and on the name's first line, as on the Timer.
      meta: {
        class: {
          th: 'w-36 max-lg:w-26 max-lg:pe-0 text-end max-sm:w-14 max-sm:ps-2',
          td: 'text-end tabular-nums max-lg:pe-0 max-sm:ps-2 max-sm:align-top',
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
          // Fixed widths (the table is fixed-layout): two 32px icons plus the cell padding; under
          // a coarse pointer two 44px targets 8px apart.
          th: 'w-28 pointer-coarse:w-32 text-end max-sm:pointer-coarse:w-30',
          // The end inset leaves the last icon's glyph 16px from the card's edge, as Name's text
          // starts 16px from the other one (the icon button pads its glyph by 8px). On a phone the
          // start inset is 8px and the last target ends on the card's 16px inset, and the targets
          // centre on the name's first line (its 12px padding plus half a line): 6px down from
          // the row's top for 32px icons, none for 44px targets.
          td: 'whitespace-nowrap py-1.5 pe-2 text-end max-sm:ps-2 max-sm:pe-4 max-sm:align-top max-sm:pointer-coarse:pt-0',
        },
      },
      cell: ({ row }) =>
        h(resolveComponent('RowActions'), {
          editLabel: t('common.edit'),
          deleteLabel: t('common.delete'),
          editTestid: `edit-project-${row.original.id}`,
          deleteTestid: `delete-project-${row.original.id}`,
          pressed: pressed?.id === row.original.id ? pressed.action : undefined,
          onEdit: () => openEdit(row.original),
          onDelete: () => onDelete(row.original),
        }),
    },
  ];
});
</script>

<template>
  <div data-testid="projects-page" class="space-y-6">
    <!--
      In the empty state the card's call to action is the page's one primary button; it names the
      action exactly as the quiet header button does. The chip reuses the navigation's glyph.
    -->
    <ListHeader
      :title="t('projects.pageTitle')"
      :new-label="t('projects.newButton')"
      new-testid="new-project-button"
      :quiet="isEmpty"
      :pressed="dialogOpen && !editingProject"
      @create="openCreate"
    />

    <LoadError
      v-if="loadErrorKey"
      :message="t(loadErrorKey)"
      :retrying="projectsPending"
      testid="projects-load-error"
      @retry="fetchProjects()"
    />

    <EmptyState
      v-else-if="isEmpty"
      icon="i-lucide-briefcase"
      :title="t('projects.emptyStateTitle')"
      :message="t('projects.emptyState')"
      :cta-label="t('projects.newButton')"
      testid="projects-empty-state"
      @create="openCreate"
    />

    <UTable
      v-else
      :data="projects"
      :columns="columns"
      :loading="projectsPending"
      data-testid="projects-table"
      class="w-full"
      :ui="{
        root: 'panel',
        base: 'w-full table-fixed',
      }"
    >
      <!-- While the list loads it shows no "no data" text; the empty state replaces the table. -->
      <template #empty><span /></template>
    </UTable>

    <ProjectFormDialog v-model:open="dialogOpen" :project="editingProject" @saved="fetchProjects" />
  </div>
</template>
