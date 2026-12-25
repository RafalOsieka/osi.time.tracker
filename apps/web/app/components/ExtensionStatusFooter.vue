<script setup lang="ts">
import { orderReadinessTrackers } from '~/utils/remote/extension-readiness';
import type {
  ExtensionAggregateState,
  ExtensionConnectionState,
} from '~/utils/remote/extension-readiness';

interface StatusPresentation {
  label: string;
  /** A status mark, only where the state matters; a plain statement goes without one. */
  icon?: string;
  iconClass?: string;
}

const { collapsed = false } = defineProps<{ collapsed?: boolean }>();

const { t } = useI18n();
const { snapshot, aggregate, recheck } = useExtensionReadiness();
const suggestion = useExtensionSuggestion(recheck);
const detailsOpen = shallowRef(false);
const trigger = useTemplateRef<{ $el: HTMLElement }>('trigger');
const coarse = useCoarsePointer();
/** The popover's distance from its trigger, which sits inset in the sidebar. */
const sideOffset = shallowRef(24);
/**
 * Whether the trigger sits in the drawer (the sidebar below `lg`), which has no room beside it:
 * there the popover opens above the trigger, as wide as the footer's controls, as the account
 * menu does, and each Tracker's access caption goes under its name.
 */
const inDrawer = shallowRef(false);

/**
 * Measured on open: where the trigger is, and how far the popover sits from it. Beside the desktop
 * sidebar, from the trigger's end edge past the sidebar's edge; in the drawer 8px above the
 * trigger, or under a coarse pointer 8px above the footer's divider.
 */
watch(detailsOpen, (open) => {
  const element = trigger.value?.$el;
  if (!open || !element) {
    return;
  }
  const sidebar = element.closest('[data-testid="app-sidebar"]');
  inDrawer.value = !sidebar;
  if (!sidebar) {
    sideOffset.value = coarse.value
      ? drawerFooterOverlayOffset(element)
      : SIDEBAR_FOOTER_OVERLAY_GAP_PX;
    return;
  }
  const inset = sidebar.getBoundingClientRect().right - element.getBoundingClientRect().right;
  sideOffset.value = Math.max(0, inset) + SIDEBAR_FOOTER_OVERLAY_GAP_PX;
});
const content = computed(() =>
  inDrawer.value
    ? ({ side: 'top', align: 'start', sideOffset: sideOffset.value } as const)
    : ({ side: 'right', align: 'end', sideOffset: sideOffset.value } as const),
);
/**
 * The hover card's trigger width (the popover runs in hover mode): the footer's controls'. From the
 * drawer it also steps up a layer in dark (`DRAWER_OVERLAY_DARK_CLASS`).
 */
const popoverUi = computed(() => ({
  content: inDrawer.value
    ? `w-(--reka-hover-card-trigger-width) p-4 ${DRAWER_OVERLAY_DARK_CLASS}`
    : 'w-100 p-4',
}));
const orderedTrackers = computed(() => orderReadinessTrackers(snapshot.value.trackers));

const statusLabel = computed(() => {
  const labels = {
    neutral: t('layout.extensionStatus.notRequired'),
    checking: t('layout.extensionStatus.checking'),
    red: t('layout.extensionStatus.invalid'),
    orange: t('layout.extensionStatus.partial'),
    green: t('layout.extensionStatus.ready'),
  } as const satisfies Record<ExtensionAggregateState, string>;
  return labels[aggregate.value];
});

const statusColor = computed(() => {
  const colors = {
    neutral: 'neutral',
    checking: 'neutral',
    red: 'error',
    orange: 'warning',
    green: 'success',
  } as const satisfies Record<ExtensionAggregateState, 'neutral' | 'error' | 'warning' | 'success'>;
  return colors[aggregate.value];
});

const statusIcon = computed(() => {
  const icons = {
    // Not required is not a problem, so it shows the extension glyph rather than a status mark.
    neutral: 'i-lucide-puzzle',
    checking: 'i-lucide-loader-circle',
    red: 'i-lucide-circle-alert',
    orange: 'i-lucide-triangle-alert',
    green: 'i-lucide-circle-check',
  } as const satisfies Record<ExtensionAggregateState, string>;
  return icons[aggregate.value];
});

const statusIconClass = computed(() => {
  const classes = {
    neutral: 'text-muted',
    checking: 'animate-spin text-muted',
    red: 'text-error',
    orange: 'text-warning',
    green: 'text-success',
  } as const satisfies Record<ExtensionAggregateState, string>;
  return classes[aggregate.value];
});

const hasRequiredTracker = computed(() =>
  orderedTrackers.value.some((tracker) => !tracker.directBrowserAccess),
);

const websiteStatus = computed((): StatusPresentation => {
  // The one plain statement when no Tracker needs the extension; each Tracker row adds its mode.
  if (!hasRequiredTracker.value) {
    return { label: t('layout.extensionStatus.notRequiredSummary') };
  }
  const presentations = {
    checking: {
      label: t('layout.extensionStatus.checking'),
      icon: 'i-lucide-loader-circle',
      iconClass: 'text-muted animate-spin',
    },
    unavailable: {
      label: t('layout.extensionStatus.unavailable'),
      icon: 'i-lucide-unplug',
      iconClass: 'text-error',
    },
    incompatible: {
      label: t('layout.extensionStatus.incompatible'),
      icon: 'i-lucide-circle-alert',
      iconClass: 'text-error',
    },
    websiteUnapproved: {
      label: t('layout.extensionStatus.websiteUnapproved'),
      icon: 'i-lucide-circle-x',
      iconClass: 'text-error',
    },
    ready: {
      label: t('layout.extensionStatus.websiteApproved'),
      icon: 'i-lucide-circle-check',
      iconClass: 'text-success',
    },
  } as const satisfies Record<ExtensionConnectionState, StatusPresentation>;
  return presentations[snapshot.value.connection];
});

/**
 * Each Tracker as its mark, its name and a trailing muted caption saying how it is reached: by
 * Direct browser access, or "Needs the extension", in the warning tone only while the extension is
 * missing. Once the extension is connected, a Tracker that needs it adds its approval under the
 * name.
 */
const destinationRows = computed(() =>
  orderedTrackers.value.map((tracker) => ({
    id: tracker.id,
    name: tracker.name,
    required: !tracker.directBrowserAccess,
    caption: t(
      tracker.directBrowserAccess
        ? 'layout.extensionStatus.destinationDirect'
        : 'layout.extensionStatus.destinationNeedsExtension',
    ),
    captionClass:
      !tracker.directBrowserAccess && snapshot.value.connection === 'unavailable'
        ? 'text-warning'
        : 'text-muted',
    approval: approvalStatus(tracker),
    destination: { provider: tracker.systemType, baseUrl: tracker.baseUrl },
    // Approval stays in the extension; OSI can only ask for it once the bridge is up.
    canRequest:
      !tracker.directBrowserAccess &&
      tracker.destinationApproved === false &&
      snapshot.value.connection === 'ready',
  })),
);

/** A Tracker's approval in the connected extension; none for a direct one or while unknown. */
function approvalStatus(tracker: {
  directBrowserAccess: boolean;
  destinationApproved: boolean | null;
}): StatusPresentation | null {
  if (tracker.directBrowserAccess || snapshot.value.connection !== 'ready') {
    return null;
  }
  if (tracker.destinationApproved === true) {
    return {
      label: t('layout.extensionStatus.destinationApproved'),
      icon: 'i-lucide-circle-check',
      iconClass: 'text-success',
    };
  }
  if (tracker.destinationApproved === false) {
    return {
      label: t('layout.extensionStatus.destinationUnapproved'),
      icon: 'i-lucide-circle-x',
      iconClass: 'text-error',
    };
  }
  return null;
}

function openDetails() {
  detailsOpen.value = true;
}
</script>

<template>
  <div class="flex w-full min-w-0" data-testid="extension-status-footer">
    <UPopover
      v-model:open="detailsOpen"
      mode="hover"
      enable-touch
      :open-delay="50"
      :close-delay="200"
      class="w-full min-w-0"
      :content="content"
      :ui="popoverUi"
    >
      <UButton
        ref="trigger"
        color="neutral"
        variant="ghost"
        size="xs"
        block
        class="h-8 w-full min-w-0 gap-2 font-normal text-muted pointer-coarse:h-11"
        :class="[
          collapsed ? 'justify-center px-1' : 'justify-start px-1',
          SIDEBAR_FOOTER_PRESSED_CLASS,
        ]"
        :aria-label="t('layout.extensionStatus.rowAria', { status: statusLabel })"
        data-testid="extension-status-trigger"
        @focus="openDetails"
      >
        <template #leading>
          <!-- As wide as the account avatar above, so icon and label line up with it; the
               trigger is a 32px control like the rest of the app's buttons. -->
          <span class="inline-flex h-5 w-8 shrink-0 items-center justify-center">
            <UIcon
              :name="statusIcon"
              class="size-4"
              :class="statusIconClass"
              data-testid="extension-status-icon"
            />
          </span>
        </template>
        <span
          v-if="!collapsed"
          class="min-w-0 truncate text-xs"
          data-testid="extension-status-label"
        >
          {{ statusLabel }}
        </span>
        <span
          class="sr-only"
          data-testid="extension-status-semantics"
          :data-state="aggregate"
          :data-color="statusColor"
        >
          {{ statusLabel }}
        </span>
      </UButton>

      <template #content>
        <div
          class="grid gap-3"
          data-testid="extension-status-popover"
          role="dialog"
          :aria-label="t('layout.extensionStatus.title')"
        >
          <h2
            class="m-0 text-sm font-semibold text-highlighted"
            data-testid="extension-status-title"
          >
            {{ t('layout.extensionStatus.title') }}
          </h2>

          <p
            class="m-0 flex items-start gap-2 text-sm text-balance whitespace-pre-line"
            :class="websiteStatus.icon ? undefined : 'text-muted'"
            data-testid="extension-status-website"
          >
            <span
              v-if="websiteStatus.icon"
              class="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center overflow-hidden"
            >
              <UIcon :name="websiteStatus.icon" class="size-4" :class="websiteStatus.iconClass" />
            </span>
            <span class="min-w-0">{{ websiteStatus.label }}</span>
          </p>

          <ul
            v-if="destinationRows.length > 0"
            class="m-0 grid max-h-56 list-none gap-2 overflow-x-hidden overflow-y-auto p-0"
            data-testid="extension-status-destinations"
            :aria-label="t('layout.extensionStatus.destinationsLabel')"
          >
            <li
              v-for="tracker in destinationRows"
              :key="tracker.id"
              class="flex items-start gap-2"
              :data-testid="`extension-status-destination-${tracker.id}`"
              :data-required="tracker.required ? 'required' : 'optional'"
            >
              <!-- The Tracker's type mark gives each row its identity. Beside the desktop
                   sidebar the caption trails the name and wraps under it, still at the end, when
                   both do not fit; in the narrow drawer it always goes under the name. -->
              <TrackerTypeMark :system-type="tracker.destination.provider" />
              <div
                class="flex min-w-0 flex-1 gap-y-0.5"
                :class="inDrawer ? 'flex-col' : 'flex-wrap items-baseline gap-x-2'"
              >
                <p class="m-0 max-w-full truncate text-sm text-default">{{ tracker.name }}</p>
                <p
                  class="m-0 text-caption"
                  :class="[tracker.captionClass, !inDrawer && 'ms-auto']"
                  :data-testid="`extension-status-caption-${tracker.id}`"
                >
                  {{ tracker.caption }}
                </p>
                <p
                  v-if="tracker.approval"
                  class="m-0 flex basis-full items-start gap-1.5 text-sm text-balance text-muted"
                >
                  <UIcon
                    v-if="tracker.approval.icon"
                    :name="tracker.approval.icon"
                    class="mt-0.5 size-4 shrink-0"
                    :class="tracker.approval.iconClass"
                  />
                  <span class="min-w-0">{{ tracker.approval.label }}</span>
                </p>
                <ExtensionApprovalRequest
                  v-if="tracker.canRequest"
                  class="basis-full"
                  :state="suggestion.states.value[suggestionKey(tracker.destination)]"
                  :test-id="`extension-status-request-${tracker.id}`"
                  @request="suggestion.request(tracker.destination)"
                />
              </div>
            </li>
          </ul>
        </div>
      </template>
    </UPopover>
  </div>
</template>
