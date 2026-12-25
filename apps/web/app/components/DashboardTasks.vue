<script setup lang="ts">
import { DASHBOARD_TOP_TASKS } from '~~/shared/types/dashboard';
import type { DashboardTaskDto } from '~~/shared/types/dashboard';
import { formatReportDuration } from '~/utils/format-report-duration';

/** The Tasks that took the most time in the period, each with its Project and Remote issue. */
const { tasks, loading } = defineProps<{
  tasks: Array<DashboardTaskDto> | undefined;
  /** The Tasks belong to a period being left, so placeholders stand in for them. */
  loading: boolean;
}>();

const { t } = useI18n();

/** The issue's id with its cached title, for the tooltip and the screen reader. */
function issueName({ id, title }: NonNullable<DashboardTaskDto['remoteIssue']>): string {
  return `#${id}: ${title}`;
}
</script>

<template>
  <!-- The heading and its one-line hint sit on the canvas above the card, as every Dashboard
       section's. -->
  <section
    class="grid content-start items-start gap-3"
    aria-labelledby="dashboard-tasks-heading"
    :aria-busy="loading"
    data-testid="dashboard-tasks"
  >
    <div class="grid gap-0.5">
      <h2 id="dashboard-tasks-heading" class="m-0 text-base font-semibold text-highlighted">
        {{ t('dashboard.tasks.heading') }}
      </h2>
      <p
        class="m-0 text-sm text-pretty text-muted max-sm:text-balance"
        data-testid="dashboard-tasks-hint"
      >
        {{ t('dashboard.tasks.hint') }}
      </p>
    </div>

    <div v-if="loading || !tasks" class="panel grid gap-3 p-4" aria-hidden="true">
      <USkeleton v-for="row in DASHBOARD_TOP_TASKS" :key="row" class="h-9" />
    </div>
    <p
      v-else-if="!tasks.length"
      class="panel m-0 p-4 text-sm text-muted"
      data-testid="dashboard-tasks-empty"
    >
      {{ t('dashboard.tasks.empty') }}
    </p>
    <!-- A plain table like the groups table: the Task's name is its row's header, and its rules
         run edge to edge, as every table card's do; the cells hold the 16px inset. -->
    <div v-else class="panel pb-1.5">
      <table class="w-full table-fixed" data-testid="dashboard-tasks-table">
        <caption class="sr-only">
          {{ t('dashboard.tasks.caption') }}
        </caption>
        <thead class="text-xs text-muted">
          <tr class="*:py-2 *:font-medium">
            <th scope="col" class="ps-4 pe-2 text-start">
              {{ t('dashboard.tasks.columnTask') }}
            </th>
            <th scope="col" class="w-16 px-2 text-start">{{ t('dashboard.tasks.columnIssue') }}</th>
            <th scope="col" class="w-20 ps-2 pe-4 text-end">{{ t('dashboard.columnTime') }}</th>
          </tr>
        </thead>
        <tbody class="text-sm">
          <tr v-for="task in tasks" :key="task.id" class="border-t border-default *:py-2.5">
            <th scope="row" class="ps-4 pe-2 text-start font-normal wrap-anywhere">
              <!-- On a phone a wrapped name leaves no word alone on its last line. -->
              <span class="block font-medium text-highlighted max-sm:text-pretty">
                {{ task.name }}
              </span>
              <span class="block text-xs text-muted">
                {{ task.project?.name ?? t('dashboard.group.noProject') }}
                <UBadge
                  v-if="task.project?.deleted"
                  color="neutral"
                  variant="soft"
                  size="sm"
                  :label="t('dashboard.deleted')"
                />
              </span>
            </th>
            <td class="px-2 tabular-nums">
              <template v-if="task.remoteIssue">
                <UTooltip :text="issueName(task.remoteIssue)">
                  <ULink
                    v-if="task.remoteIssue.url"
                    :to="task.remoteIssue.url"
                    target="_blank"
                    external
                    class="text-default underline-offset-2 hover:text-primary hover:underline"
                    data-testid="dashboard-task-issue"
                  >
                    <span aria-hidden="true">#{{ task.remoteIssue.id }}</span>
                    <span class="sr-only">{{ issueName(task.remoteIssue) }}</span>
                  </ULink>
                  <!-- Focusable, so that the keyboard reaches the tooltip too. -->
                  <span v-else tabindex="0" data-testid="dashboard-task-issue">
                    <span aria-hidden="true">#{{ task.remoteIssue.id }}</span>
                    <span class="sr-only">{{ issueName(task.remoteIssue) }}</span>
                  </span>
                </UTooltip>
              </template>
              <!-- An empty cell is a muted dash, as in every table. -->
              <span v-else class="text-muted" data-testid="dashboard-task-no-issue">
                <span aria-hidden="true">{{ t('dashboard.tasks.noIssueMark') }}</span>
                <span class="sr-only">{{ t('dashboard.tasks.noIssue') }}</span>
              </span>
            </td>
            <td class="ps-2 pe-4 text-end tabular-nums text-highlighted">
              {{ formatReportDuration(task.totalSeconds) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
