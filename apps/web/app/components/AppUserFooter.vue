<script setup lang="ts">
import type { AvatarProps, DropdownMenuItem } from '@nuxt/ui';

const { collapsed = false } = defineProps<{ collapsed?: boolean }>();

type ColorModePreference = 'light' | 'dark' | 'system';

const { t } = useI18n();
const { logout, user } = useAuth();
const colorMode = useColorMode();

/** Primary identity line: the required display name. */
const primaryLabel = computed(() => user.value?.displayName ?? '');
const secondaryEmail = computed(() => user.value?.email ?? '');

/** Single initial of the display name for the avatar. */
const avatarInitial = computed(() => {
  const ch = primaryLabel.value.charAt(0);
  return ch ? ch.toUpperCase() : '?';
});

/**
 * On the Profile page the account control carries the selected-item surface, since Profile is
 * reached from it rather than from the navigation.
 */
const route = useRoute();
const onProfile = computed(() => route.path === '/profile');

/**
 * The initial on a neutral chip with a hairline ring, so it stays a distinct chip on the
 * selection wash (on Profile) as well as on the canvas.
 */
const avatar = computed<AvatarProps>(() => ({
  alt: primaryLabel.value || undefined,
  text: avatarInitial.value,
  color: 'primary',
  class: 'bg-default ring-1 ring-default ring-inset',
}));

const pending = ref(false);

const menuOpen = shallowRef(false);
const trigger = useTemplateRef<{ $el: HTMLElement }>('trigger');
const coarse = useCoarsePointer();
/**
 * The menu's distance above its trigger: 8px, or in the drawer under a coarse pointer 8px above
 * the footer's divider (`drawerFooterOverlayOffset`), measured on open.
 */
const sideOffset = shallowRef(SIDEBAR_FOOTER_OVERLAY_GAP_PX);
/** Whether the open menu comes from the drawer, which in dark is itself on the elevated layer. */
const inDrawer = shallowRef(false);
watch(menuOpen, (open) => {
  const element = trigger.value?.$el;
  if (!open || !element) {
    return;
  }
  inDrawer.value = !element.closest('[data-testid="app-sidebar"]');
  sideOffset.value =
    inDrawer.value && coarse.value
      ? drawerFooterOverlayOffset(element)
      : SIDEBAR_FOOTER_OVERLAY_GAP_PX;
});
/**
 * From the drawer, in dark, the menu takes one step above the drawer's surface (`accented`), its
 * highlighted item a lighter wash over that, so the menu does not melt into the drawer. The desktop
 * sidebar's menu keeps the default surface.
 */
const menuUi = computed(() => ({
  content: [
    'min-w-[max(12rem,var(--reka-dropdown-menu-trigger-width))]',
    inDrawer.value && DRAWER_OVERLAY_DARK_CLASS,
  ],
  item: inDrawer.value ? 'dark:data-highlighted:before:bg-inverted/10' : undefined,
}));

async function onLogout() {
  pending.value = true;
  try {
    await logout();
    await navigateTo('/login');
  } finally {
    pending.value = false;
  }
}

const themeOptions = [
  { value: 'light', icon: 'i-lucide-sun' },
  { value: 'dark', icon: 'i-lucide-moon' },
  { value: 'system', icon: 'i-lucide-monitor' },
] satisfies Array<{ value: ColorModePreference; icon: string }>;

/** The current theme's name, shown beside the Theme item so the menu tells it without opening. */
const currentThemeLabel = computed(() => {
  const option = themeOptions.find(({ value }) => value === colorMode.preference);
  return option ? t(`theme.${option.value}`) : '';
});

/**
 * Account menu opened from UUser (expanded) or avatar (collapsed): Profile and the
 * Theme submenu, then Log out in its own group.
 * Theme items are checkboxes so the active preference is exposed as checked.
 */
const menuItems = computed<Array<Array<DropdownMenuItem>>>(() => [
  [
    {
      label: t('layout.profile'),
      icon: 'i-lucide-user',
      to: '/profile',
    },
    {
      label: t('theme.toggleLabel'),
      icon: 'i-lucide-sun-moon',
      slot: 'theme' as const,
      children: themeOptions.map(({ value, icon }) => ({
        label: t(`theme.${value}`),
        icon,
        type: 'checkbox' as const,
        checked: colorMode.preference === value,
        onSelect(event: Event) {
          // Keep the menu open on a radio-like pick instead of toggling the checkbox.
          event.preventDefault();
          colorMode.preference = value;
        },
      })),
    },
  ],
  [
    {
      label: t('layout.logoutButton'),
      // Signing out is not destructive, so it stays neutral rather than red.
      icon: 'i-lucide-log-out',
      disabled: pending.value,
      onSelect: () => {
        void onLogout();
      },
    },
  ],
]);
</script>

<template>
  <div
    class="flex w-full min-w-0"
    :class="collapsed ? 'justify-center' : undefined"
    data-testid="app-user-footer"
  >
    <!--
      UUser works as the dropdown trigger: UDropdownMenu uses as-child, and
      UUser is a Primitive that can render as a button. Open upward from the footer.
    -->
    <UDropdownMenu
      v-model:open="menuOpen"
      :items="menuItems"
      :content="{ side: 'top', align: 'start', sideOffset }"
      :ui="menuUi"
      data-testid="app-user-footer-menu"
    >
      <template #theme-trailing>
        <span class="text-xs text-muted" data-testid="app-user-footer-theme-current">
          {{ currentThemeLabel }}
        </span>
        <UIcon name="i-lucide-chevron-right" class="size-5 shrink-0" aria-hidden="true" />
      </template>

      <!-- Expanded: full UUser row is the clickable account control -->
      <UUser
        v-if="!collapsed && primaryLabel"
        ref="trigger"
        as="button"
        type="button"
        :name="primaryLabel"
        :description="secondaryEmail || undefined"
        :avatar="avatar"
        size="md"
        class="relative w-full min-w-0 cursor-pointer rounded-md py-1 ps-1 pe-7 text-start hover:bg-elevated"
        :class="[SIDEBAR_FOOTER_PRESSED_CLASS, onProfile && 'bg-selected']"
        data-testid="app-user-footer-trigger"
        :ui="{
          root: 'w-full min-w-0',
          wrapper: 'min-w-0',
          name: 'truncate text-default',
          description: 'truncate',
        }"
      >
        <!--
          The avatar slot also carries the quiet up-down chevron at the trigger's end, so at rest it
          reads as a menu, not a static identity block.
        -->
        <template #avatar>
          <UAvatar v-bind="avatar" size="md" />
          <UIcon
            name="i-lucide-chevrons-up-down"
            class="absolute end-2 top-1/2 size-4 -translate-y-1/2 text-dimmed"
            aria-hidden="true"
            data-testid="app-user-footer-disclosure"
          />
        </template>
        <template #name>
          <span data-testid="app-user-footer-primary">{{ primaryLabel }}</span>
        </template>
        <template v-if="secondaryEmail" #description>
          <span data-testid="app-user-footer-email">{{ secondaryEmail }}</span>
        </template>
      </UUser>

      <!-- Collapsed: avatar-only trigger (same menu, same logout item) -->
      <UButton
        v-else
        ref="trigger"
        color="neutral"
        variant="ghost"
        square
        :avatar="avatar"
        class="p-1"
        :class="[SIDEBAR_FOOTER_PRESSED_CLASS, onProfile && 'bg-selected']"
        :ui="{ leadingAvatarSize: 'sm' }"
        :aria-label="primaryLabel || t('layout.logoutButton')"
        data-testid="app-user-footer-trigger"
      />
    </UDropdownMenu>
  </div>
</template>
