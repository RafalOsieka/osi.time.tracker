<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui';

const { t } = useI18n();
const route = useRoute();

const { collapsed = false, iconOnly = false } = defineProps<{
  collapsed?: boolean;
  iconOnly?: boolean;
}>();

const isCollapsed = computed(() => collapsed || iconOnly);

/**
 * Remote sync (`/sync/*`) is the Timer's per-day companion and has no item of its own, so the
 * Timer item carries the selected wash there. Only the look: `aria-current` stays with the
 * current route's own link, which Remote sync does not have.
 */
const onRemoteSync = computed(() => route.path.startsWith('/sync/'));
const PARENT_ACTIVE_CLASS = 'text-primary before:bg-selected';

/**
 * A small, even gap between items, so a selected tile never touches its neighbour. Under a coarse
 * pointer an open branch starts 8px under its parent, so its first child's 44px target does not
 * run into the parent's.
 */
const NAV_UI = {
  list: 'flex flex-col gap-1',
  childList: 'flex flex-col gap-1 pointer-coarse:mt-2',
};

const navItems = computed<Array<NavigationMenuItem>>(() => [
  {
    label: t('nav.dashboard'),
    to: '/',
    icon: 'i-lucide-layout-dashboard',
    active: route.path === '/',
  },
  {
    label: t('nav.timer'),
    to: '/timer',
    icon: 'i-lucide-timer',
    active: route.path.startsWith('/timer'),
    class: onRemoteSync.value ? PARENT_ACTIVE_CLASS : undefined,
    ui: onRemoteSync.value ? { linkLeadingIcon: 'text-primary' } : undefined,
  },
  {
    label: t('nav.trackers'),
    to: '/trackers',
    icon: 'i-lucide-cable',
    active: route.path.startsWith('/trackers'),
  },
  {
    label: t('nav.projects'),
    to: '/projects',
    icon: 'i-lucide-briefcase',
    active: route.path.startsWith('/projects'),
  },
  {
    label: t('nav.reports'),
    icon: 'i-lucide-chart-column',
    type: 'trigger',
    open: true,
    defaultOpen: true,
    active: false,
    children: [
      {
        label: t('reports.monthly.pageTitle'),
        to: '/reports/monthly',
        icon: 'i-lucide-calendar-days',
        active: route.path.startsWith('/reports/monthly'),
      },
      {
        label: t('clientReport.pageTitle'),
        to: '/reports/client',
        icon: 'i-lucide-file-text',
        active: route.path.startsWith('/reports/client'),
      },
    ],
  },
]);
</script>

<template>
  <nav :aria-label="t('nav.main')" class="w-full">
    <UNavigationMenu
      :collapsed="isCollapsed"
      :tooltip="isCollapsed"
      :popover="isCollapsed"
      :items="navItems"
      orientation="vertical"
      class="w-full"
      :ui="NAV_UI"
    />
  </nav>
</template>
