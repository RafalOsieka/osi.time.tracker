<script setup lang="ts">
// PROTOTYPE (wayfinder #253): floating bar that flips `?variant=` and fakes WebMCP availability.
// Rendered only in dev builds.
const { variants } = defineProps<{ variants: readonly { key: string; name: string }[] }>();

const isDev = import.meta.dev;
const route = useRoute();
const { registeredIds, webmcpAvailable } = usePrototypeAgentAccess();

const currentIndex = computed(() => {
  const index = variants.findIndex((variant) => variant.key === route.query.variant);
  return index === -1 ? 0 : index;
});
const current = computed(() => variants[currentIndex.value]);

function go(step: number) {
  const next = variants[(currentIndex.value + step + variants.length) % variants.length];
  void navigateTo({ query: { ...route.query, variant: next?.key } }, { replace: true });
}

function toggleWebmcp() {
  void navigateTo(
    { query: { ...route.query, webmcp: webmcpAvailable.value ? 'off' : 'on' } },
    { replace: true },
  );
}

function onKey(event: KeyboardEvent) {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.closest('input, textarea, [contenteditable]') !== null)
  )
    return;
  if (event.key === 'ArrowLeft') go(-1);
  if (event.key === 'ArrowRight') go(1);
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div
    v-if="isDev"
    class="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full bg-inverted px-2 py-1 text-sm text-inverted shadow-lg"
  >
    <UButton icon="i-lucide-chevron-left" color="neutral" variant="link" aria-label="Previous variant" class="text-inverted" @click="go(-1)" />
    <span class="min-w-44 text-center font-medium">{{ current?.key }} ({{ current?.name }})</span>
    <UButton icon="i-lucide-chevron-right" color="neutral" variant="link" aria-label="Next variant" class="text-inverted" @click="go(1)" />
    <span class="mx-1 h-5 w-px bg-current opacity-30" />
    <UButton
      color="neutral"
      variant="link"
      class="text-inverted"
      :label="webmcpAvailable ? 'WebMCP: on' : 'WebMCP: off'"
      @click="toggleWebmcp"
    />
    <span class="mx-1 h-5 w-px bg-current opacity-30" />
    <UPopover mode="hover" :content="{ side: 'top', sideOffset: 8 }">
      <span class="cursor-default px-2">Registered: {{ registeredIds.length }}</span>
      <template #content>
        <div class="p-3 font-mono text-caption">
          <p v-if="registeredIds.length === 0" class="m-0 text-muted">Agents see no tools.</p>
          <p v-for="id in registeredIds" :key="id" class="m-0">{{ id }}</p>
        </div>
      </template>
    </UPopover>
  </div>
</template>
