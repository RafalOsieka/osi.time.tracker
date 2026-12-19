<script setup lang="ts">
// PROTOTYPE (wayfinder #253) variant C, "Status first": a summary of what agents see in this
// browser, quick presets, and the per-tool switches folded under "Choose each tool".
// Without WebMCP: no switches at all, only a card explaining what is missing.

const { enabled, enabledIds, registeredIds, setTool, setMany, webmcpAvailable, browserName } =
  usePrototypeAgentAccess();

type Preset = 'off' | 'read' | 'all' | 'custom';

const readIds = PROTOTYPE_AGENT_TOOLS.filter((tool) => tool.kind === 'read').map((tool) => tool.id);
const allIds = PROTOTYPE_AGENT_TOOLS.map((tool) => tool.id);

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

const preset = computed<Preset>(() => {
  if (enabledIds.value.length === 0) return 'off';
  if (sameSet(enabledIds.value, readIds)) return 'read';
  if (sameSet(enabledIds.value, allIds)) return 'all';
  return 'custom';
});

const presetOptions = [
  { value: 'off', label: 'Off', testid: 'agent-access-preset-off' },
  { value: 'read', label: 'Look up only', testid: 'agent-access-preset-read' },
  { value: 'all', label: 'Track time', testid: 'agent-access-preset-all' },
  { value: 'custom', label: 'Custom', testid: 'agent-access-preset-custom' },
] as const;

const chooseOpen = ref(false);

function selectPreset(value: Preset) {
  if (value === 'off') setMany([]);
  if (value === 'read') setMany(readIds);
  if (value === 'all') setMany(allIds);
  if (value === 'custom') chooseOpen.value = true;
}

const areas = [
  { key: 'timer', title: 'Timer' },
  { key: 'entries', title: 'Time entries' },
  { key: 'lookup', title: 'Projects, tasks and issues' },
] as const;
</script>

<template>
  <section class="grid gap-4" aria-labelledby="profile-agent-access-heading">
    <div class="grid gap-1">
      <h2 id="profile-agent-access-heading" class="m-0 text-base font-semibold text-highlighted">
        Agent access
      </h2>
      <p class="m-0 text-sm text-muted">
        Let AI agents in this browser track time for you, with the tools you allow.
      </p>
    </div>

    <UCard v-if="!webmcpAvailable" :ui="{ body: 'grid gap-3 p-6 max-sm:p-4' }">
      <div class="flex items-start gap-3">
        <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-wash">
          <UIcon name="i-lucide-plug-zap" class="size-5 text-muted" aria-hidden="true" />
        </span>
        <div class="grid gap-1">
          <p class="m-0 font-semibold text-highlighted">Agent tools need WebMCP</p>
          <p class="m-0 text-sm text-muted">
            {{ browserName || 'This browser' }} does not offer WebMCP, so agents cannot reach the
            app here. Once it does, this section lets you choose the tools.
          </p>
          <ULink to="#" class="text-sm">How to turn on WebMCP</ULink>
        </div>
      </div>
    </UCard>

    <UCard v-else :ui="{ body: 'grid gap-5 p-6 max-sm:p-4' }">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="grid gap-0.5">
          <p class="m-0 text-lg font-semibold text-highlighted tabular-nums">
            Agents see {{ registeredIds.length }} of {{ PROTOTYPE_AGENT_TOOLS.length }} tools
          </p>
          <p class="m-0 flex items-center gap-1.5 text-sm text-muted">
            <UIcon name="i-lucide-monitor" class="size-4" aria-hidden="true" />
            In {{ browserName || 'this browser' }} only · changes apply at once
          </p>
        </div>
        <SegmentedControl
          :options="presetOptions"
          :selected="preset"
          label="Agent access preset"
          @select="selectPreset"
        />
      </div>

      <UCollapsible v-model:open="chooseOpen" class="border-t border-default pt-4">
        <UButton
          color="neutral"
          variant="ghost"
          :trailing-icon="chooseOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
          label="Choose each tool"
          class="-ms-2.5"
        />
        <template #content>
          <div class="grid gap-6 pt-4 md:grid-cols-3">
            <div v-for="area in areas" :key="area.key" class="grid content-start gap-3">
              <p class="m-0 text-caption font-semibold text-muted">{{ area.title }}</p>
              <USwitch
                v-for="tool in PROTOTYPE_AGENT_TOOLS.filter((t) => t.area === area.key)"
                :key="tool.id"
                size="sm"
                :model-value="enabled[tool.id] ?? false"
                :label="tool.label"
                @update:model-value="(on: boolean) => setTool(tool.id, on)"
              />
            </div>
          </div>
        </template>
      </UCollapsible>
    </UCard>
  </section>
</template>
