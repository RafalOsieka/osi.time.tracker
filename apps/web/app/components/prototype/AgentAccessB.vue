<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui';
// PROTOTYPE (wayfinder #253) variant B, "Tool table": a full-width section below the profile rows,
// one table row per Agent tool with its id visible (what the agent's log shows).
// Per-browser is a badge naming the browser beside the section title.
// Without WebMCP: one muted line; switches stay usable and the choice waits for WebMCP.

const { enabled, enabledIds, setTool, setMany, webmcpAvailable, browserName } =
  usePrototypeAgentAccess();

const allOn = computed(() => enabledIds.value.length === PROTOTYPE_AGENT_TOOLS.length);

const columns: TableColumn<PrototypeAgentTool>[] = [
  { accessorKey: 'label', header: 'Agent tool', meta: { class: { th: 'w-[55%]' } } },
  { accessorKey: 'kind', header: 'Kind' },
  { id: 'enabled', header: 'On', meta: { class: { th: 'w-20 text-end', td: 'text-end' } } },
];
</script>

<template>
  <section class="grid gap-4" aria-labelledby="profile-agent-access-heading">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div class="grid gap-1">
        <div class="flex flex-wrap items-center gap-2">
          <h2 id="profile-agent-access-heading" class="m-0 text-base font-semibold text-highlighted">
            Agent access
          </h2>
          <UBadge
            color="neutral"
            variant="soft"
            icon="i-lucide-monitor"
            :label="browserName ? `This browser · ${browserName}` : 'This browser'"
          />
        </div>
        <p class="m-0 text-sm text-muted">
          Tools AI agents may use in this browser. Agents never see a tool that is off. Changes apply
          at once.
        </p>
      </div>
      <UButton
        color="neutral"
        variant="ghost"
        :label="allOn ? 'Turn all off' : 'Turn all on'"
        @click="setMany(allOn ? [] : PROTOTYPE_AGENT_TOOLS.map((tool) => tool.id))"
      />
    </div>

    <p v-if="!webmcpAvailable" class="m-0 flex items-start gap-2 text-sm text-muted">
      <UIcon name="i-lucide-info" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        This browser does not offer WebMCP yet, so agents see no tools. Your choices are kept and
        apply as soon as it does.
      </span>
    </p>

    <UTable
      :data="[...PROTOTYPE_AGENT_TOOLS]"
      :columns="columns"
      class="w-full"
      :ui="{ root: 'panel', base: 'w-full table-fixed' }"
    >
      <template #label-cell="{ row }">
        <div class="grid gap-0.5 whitespace-normal">
          <span class="font-medium text-highlighted">{{ row.original.label }}</span>
          <span class="text-caption text-muted">{{ row.original.description }}</span>
          <code class="text-caption text-dimmed">{{ row.original.id }}</code>
        </div>
      </template>
      <template #kind-cell="{ row }">
        <span class="text-sm" :class="row.original.kind === 'read' ? 'text-muted' : 'text-default'">
          {{ row.original.kind === 'read' ? 'Reads' : 'Changes data' }}
        </span>
      </template>
      <template #enabled-cell="{ row }">
        <USwitch
          :model-value="enabled[row.original.id] ?? false"
          :aria-label="row.original.label"
          @update:model-value="(on: boolean) => setTool(row.original.id, on)"
        />
      </template>
    </UTable>
  </section>
</template>
