<script setup lang="ts">
import type { TimeEntryDto } from '../../shared/types/time-entry';

const { t } = useI18n();
const { seedRunning, resumeTickerIfNeeded } = useTimer();

// Forwards the incoming request cookies during SSR so the running entry is
// authenticated the same way as browser navigations (plain $fetch is not).
const requestFetch = useRequestFetch();

const { data: runningData } = await useAsyncData('timer-running', () =>
  requestFetch<TimeEntryDto | null>('/api/time-entries/running').catch(() => null),
);

// Seed shared timer state for first paint (running title/mode). Elapsed stays
// zero until the client ticker starts after hydrate.
seedRunning(runningData.value ?? null);

// Collapse is owned + cookie-persisted by UDashboardGroup/UDashboardSidebar (storage-key).
// Keep a local v-model only for aria-expanded and slot bindings; Nuxt UI hydrates it from storage.
const collapsed = ref(false);
const open = ref(false);
const sidebarToggle = sidebarToggleProps();
/**
 * The top bar's menu button: under a coarse pointer a 44px target, its glyph lined up with the page
 * title's left edge: 4px in from `sm`, and on a phone 12px out, onto the 16px gutter.
 */
const navbarToggle = {
  ...sidebarToggle,
  class:
    'sm:pointer-coarse:ms-1 max-sm:pointer-coarse:-ms-3 pointer-coarse:size-11 pointer-coarse:justify-center',
};
/**
 * The drawer's close X: under a coarse pointer its 44px target and glyph where the menu button's
 * were (the drawer's header has the top bar's insets), so a second tap in the same place closes
 * it, and the brand mark 12px after it (the header's 6px gap and the brand's 8px, less 2px).
 */
const drawerToggle = {
  ...sidebarToggle,
  class: `${navbarToggle.class} pointer-coarse:-me-0.5`,
};

onMounted(() => {
  resumeTickerIfNeeded();
});

useVisibleViewport();
</script>

<template>
  <UDashboardGroup unit="rem" storage="cookie" storage-key="osi-dashboard" class="min-h-screen">
    <!--
      The shell is one surface: the sidebar and the top bar sit on the canvas, split from the
      content by hairlines, so only the content's cards lift. Below `lg` the sidebar is a drawer,
      320px wide from `sm` (the framework's is 448px), full width on a phone. Under a coarse
      pointer its footer keeps 16px under the last control, or the device's bottom safe area when
      that is taller. In dark mode the drawer rises to the elevated layer, so its hairlines (its
      header's and footer's dividers) move a step up, as a dialog's do.
    -->
    <UDashboardSidebar
      id="osi-sidebar"
      v-model:collapsed="collapsed"
      v-model:open="open"
      collapsible
      :default-size="17"
      :min-size="12"
      :max-size="20"
      :collapsed-size="4"
      :toggle="drawerToggle"
      :ui="{
        root: 'bg-(--app-canvas)',
        content: 'sm:max-w-80 dark:[--ui-border:var(--ui-bg-accented)]',
        footer: 'pointer-coarse:pb-[max(1rem,env(safe-area-inset-bottom))]',
      }"
      data-testid="app-sidebar"
    >
      <template #header="{ collapsed: isCollapsed }">
        <div
          class="flex w-full min-w-0 items-center py-1"
          :class="isCollapsed ? 'justify-center px-0' : 'gap-2 px-2'"
          data-testid="app-sidebar-brand"
        >
          <BrandMark class="size-6" :label="isCollapsed ? t('layout.title') : undefined" />
          <span v-if="!isCollapsed" class="truncate font-semibold">{{ t('layout.title') }}</span>
        </div>
      </template>

      <template #default="{ collapsed: isCollapsed }">
        <AppSidebar :collapsed="isCollapsed" />
      </template>

      <template #footer="{ collapsed: isCollapsed }">
        <!-- The navigation's 4px step between items, so the rail's icons keep one rhythm; 8px
             between the two targets under a coarse pointer. -->
        <div class="grid w-full gap-1 pointer-coarse:gap-2">
          <AppUserFooter :collapsed="isCollapsed" />
          <ExtensionStatusFooter :collapsed="isCollapsed" />
        </div>
      </template>
    </UDashboardSidebar>

    <!--
      The body is the scroll container. Its top padding moves onto the inner wrapper so
      sticky list headers pin flush under the top bar instead of inside that padding,
      where scrolled rows would show through above them.
    -->
    <UDashboardPanel
      data-testid="app-content"
      :ui="{ root: 'bg-(--app-canvas)', body: 'pt-0 sm:pt-0' }"
    >
      <template #header>
        <!--
          Center is `hidden lg:flex` in Nuxt UI by default; override so the timer stays
          visible at every breakpoint. On a phone the pill starts 12px after the menu button's
          target and ends on the 16px gutter. Mobile toggle is lg:hidden; desktop collapse is
          hidden lg:flex (via UDashboardSidebarCollapse theme).
        -->
        <UDashboardNavbar
          data-testid="app-topbar"
          :toggle="navbarToggle"
          :ui="{
            root: 'relative z-20 min-h-(--ui-header-height) h-auto bg-(--app-canvas) py-2 max-sm:gap-0',
            center: 'flex flex-1 min-w-0 px-2 max-sm:ps-3 max-sm:pe-0',
            left: 'flex items-center gap-1.5 shrink-0',
            right: 'flex items-center shrink-0 gap-1.5',
          }"
        >
          <template #left>
            <UDashboardSidebarCollapse v-bind="sidebarToggle" data-testid="sidebar-collapse" />
          </template>

          <div class="flex w-full min-w-0 items-center" data-testid="timer-region">
            <div class="w-full min-w-0" data-testid="timer-region-inline">
              <AppTimer />
            </div>
          </div>
        </UDashboardNavbar>
      </template>

      <!-- On a phone the content sits on the body's own 16px, the one gutter it shares with the
           top bar's menu button and timer. -->
      <template #body>
        <div class="p-4 pt-8 max-sm:px-0 sm:pt-10">
          <NuxtPage />
        </div>
      </template>
    </UDashboardPanel>
  </UDashboardGroup>
</template>
