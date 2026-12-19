<script setup lang="ts">
// PROTOTYPE (wayfinder #253) variant A, "Settings row": a third row in the profile's own pattern.
// Per-browser is said in the row's description and again under the switches, like Language.
// Without WebMCP: a warning alert over the card and every switch disabled, with a tooltip saying why.
const { enabled, setTool, webmcpAvailable, browserName } = usePrototypeAgentAccess();

const groups = computed(() => [
  {
    key: 'read',
    title: 'Look things up',
    tools: PROTOTYPE_AGENT_TOOLS.filter((tool) => tool.kind === 'read'),
  },
  {
    key: 'write',
    title: 'Change time entries',
    tools: PROTOTYPE_AGENT_TOOLS.filter((tool) => tool.kind === 'write'),
  },
]);
</script>

<template>
  <section
    class="grid gap-x-10 gap-y-4 md:grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[13rem_minmax(0,28rem)]"
    aria-labelledby="profile-agent-access-heading"
  >
    <div class="grid content-start gap-1 md:pt-5.5">
      <h2 id="profile-agent-access-heading" class="m-0 text-base font-semibold text-highlighted">
        Agent access
      </h2>
      <p class="m-0 text-sm text-pretty text-muted max-sm:text-balance">
        What AI agents can do for you in this browser. Each change applies at once.
      </p>
    </div>

    <div class="grid gap-4">
      <UAlert
        v-if="!webmcpAvailable"
        color="warning"
        variant="subtle"
        class="rounded-xl"
        icon="i-lucide-plug-zap"
        title="This browser does not offer WebMCP"
        description="Agents reach the app’s tools through WebMCP. Turn it on in the browser, then choose tools here."
      />

      <UCard :ui="{ body: 'grid gap-6 p-6 max-sm:p-4 sm:p-6' }">
        <div v-for="group in groups" :key="group.key" class="grid gap-4">
          <p class="m-0 text-caption font-semibold tracking-wide text-muted uppercase">
            {{ group.title }}
          </p>
          <UTooltip
            v-for="tool in group.tools"
            :key="tool.id"
            :text="webmcpAvailable ? undefined : 'Needs WebMCP in this browser'"
            :disabled="webmcpAvailable"
          >
            <USwitch
              :model-value="enabled[tool.id] ?? false"
              :label="tool.label"
              :description="tool.description"
              :disabled="!webmcpAvailable"
              @update:model-value="(on: boolean) => setTool(tool.id, on)"
            />
          </UTooltip>
        </div>

        <p class="m-0 flex items-start gap-2 border-t border-default pt-4 text-sm text-muted">
          <UIcon name="i-lucide-monitor" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            Applies to this browser only<template v-if="browserName"> ({{ browserName }})</template>.
            Other browsers start with every tool off.
          </span>
        </p>
      </UCard>
    </div>
  </section>
</template>
