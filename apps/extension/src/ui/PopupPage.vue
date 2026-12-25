<script setup lang="ts">
import { computed, onMounted, shallowRef } from 'vue';
import UAlert from '@nuxt/ui/components/Alert.vue';
import UButton from '@nuxt/ui/components/Button.vue';
import UCard from '@nuxt/ui/components/Card.vue';
import UIcon from '@nuxt/ui/components/Icon.vue';
import ULink from '@nuxt/ui/components/Link.vue';
import { ApprovalService, destinationKey } from '../approvals/approvals.js';
import {
  createChromeApprovalStore,
  createChromeHostPermissions,
} from '../approvals/chrome-store.js';
import { displayDestination, displayUrl, isPlainHttp } from '../approvals/display.js';
import { useExtensionI18n } from '../composables/use-extension-i18n.js';
import { useApprovalsEditor } from '../composables/use-approvals-editor.js';
import { SuggestionService, createChromeSuggestionStore } from '../suggestions/suggestions.js';
import { useTrackerActivity } from '../composables/use-tracker-activity.js';
import ActivityLine from './ActivityLine.vue';
import AlertBody from './AlertBody.vue';
import { errorTitleKey, missingAccessAlert } from './alerts.js';
import BrandMark from '@osi/time-tracker-ui-theme/BrandMark.vue';
import { extensionStatus, missingAccessItems } from './extension-status.js';
import type { ExtensionStatus } from './extension-status.js';
import { openWebsite } from './open-website.js';
import { ADDRESS_LINK_CLASS } from './recipes.js';
import SetupChecklist from './SetupChecklist.vue';
import SuggestionList from './SuggestionList.vue';
import TrackerTypeMark from '@osi/time-tracker-ui-theme/TrackerTypeMark.vue';
import NoAccessLine from './NoAccessLine.vue';
import WebsiteMark from './WebsiteMark.vue';
import { currentWebsiteOffer, openSetupPage } from './open-setup.js';
import type { SetupStep } from './open-setup.js';

const { t, localeErrorKey } = useExtensionI18n();
const { activity, now } = useTrackerActivity();
const service = new ApprovalService(createChromeApprovalStore(), createChromeHostPermissions());
const {
  websites,
  destinations,
  missingOrigins,
  loaded,
  errorKey,
  refresh,
  busy,
  suggestions,
  dismissSuggestion,
} = useApprovalsEditor(service, {
  suggestions: new SuggestionService(createChromeSuggestionStore(), service),
});

const setupComplete = computed(() => websites.value.length > 0 && destinations.value.length > 0);
/** First use: the checklist leads and replaces the footer's generic way into setup. */
const onboarding = computed(() => loaded.value && !setupComplete.value);
/**
 * The footer's way into setup shows once set up: the checklist's step action is the way in
 * before that, and the setup page shows the same storage error.
 */
const footerShown = computed(() => loaded.value && setupComplete.value && !errorKey.value);
const lostAccess = computed(() =>
  missingAccessItems(websites.value, destinations.value, missingOrigins.value),
);
const accessAlert = computed(() => missingAccessAlert(lostAccess.value, 'popup', t.value));

const status = computed(() =>
  extensionStatus({
    failed: errorKey.value !== null,
    missingAccess: lostAccess.value.length,
    pendingSuggestions: suggestions.value.length,
    setupComplete: setupComplete.value,
  }),
);
/**
 * How the header's passive status mark shows each status: an icon and a label, muted, with only
 * Ready's icon in colour; the alert below carries any warning, and lost access needs attention
 * like an error ("No access" stays on the affected row). Kept in this file because the icon
 * bundler only scans components for icon names.
 */
const STATUS_MARKS = {
  error: { labelKey: 'app.statusError', icon: 'i-lucide-circle-alert' },
  access: { labelKey: 'app.statusError', icon: 'i-lucide-circle-alert' },
  review: { labelKey: 'app.statusReview', icon: 'i-lucide-inbox' },
  setup: { labelKey: 'app.statusSetup', icon: 'i-lucide-circle-dashed' },
  ready: { labelKey: 'app.statusReady', icon: 'i-lucide-circle-check' },
} as const satisfies Record<ExtensionStatus, { labelKey: string; icon: string }>;
const statusMark = computed(() => STATUS_MARKS[status.value]);
/** Trackers name their website only when there is more than one to tell apart. */
const showsWebsite = computed(() => websites.value.length > 1);

/** The active tab's address, readable thanks to activeTab once the user opened the popup. */
const activeTabUrl = shallowRef<string | undefined>();
const websiteOffer = computed(() =>
  loaded.value
    ? currentWebsiteOffer(
        activeTabUrl.value,
        websites.value.map((item) => item.origin),
      )
    : null,
);

/**
 * While the website step is current, the tab's offer is that step's own action;
 * otherwise an unapproved OSI tab gets its own card above everything else.
 */
const offerInChecklist = computed(() => onboarding.value && websites.value.length === 0);

function actOnStep(step: SetupStep): void {
  const website = websiteOffer.value;
  if (step === 'website' && website) {
    void openSetupPage({ website });
  } else {
    void openSetupPage({ step });
  }
}

const errorActions = computed(() => [
  {
    label: t.value(
      errorKey.value === 'approvals.loadFailed' ? 'approvals.retryLoad' : 'approvals.retry',
    ),
    icon: 'i-lucide-refresh-cw',
    color: 'neutral' as const,
    variant: 'outline' as const,
    size: 'md' as const,
    disabled: busy.value,
    onClick: () => refresh(),
  },
]);

/** The popup never requests permissions itself: restoring continues on the setup page. */
const accessActions = computed(() => {
  const [first] = lostAccess.value;
  if (!first) {
    return [];
  }
  return [
    {
      label: t.value('approvals.restorePermission'),
      trailingIcon: 'i-lucide-arrow-up-right',
      color: 'neutral' as const,
      variant: 'outline' as const,
      size: 'md' as const,
      onClick: () => openSetupPage({ restore: first.focus }),
    },
  ];
});

onMounted(() => {
  void refresh();
  void chrome.tabs
    .query({ active: true, currentWindow: true })
    .then(([tab]) => {
      activeTabUrl.value = tab?.url;
    })
    .catch(() => {
      // Without the tab's address the popup simply makes no offer.
    });
});

function openOptions(): void {
  chrome.runtime.openOptionsPage();
}
</script>

<template>
  <!-- At most the browser's 600px popup: header and footer stay, the content scrolls. -->
  <main class="flex max-h-150 w-90 flex-col text-sm text-default">
    <header class="flex shrink-0 items-center gap-3 border-b border-default bg-default px-4 py-3">
      <BrandMark class="size-7" label="OSI Time Tracker" />
      <div class="flex min-w-0 grow flex-col">
        <h1 class="text-sm font-semibold text-highlighted">OSI Time Tracker</h1>
        <span class="text-xs text-muted">{{ t('app.popupTitle') }}</span>
      </div>
      <span
        v-if="loaded || errorKey"
        role="status"
        aria-live="polite"
        data-testid="popup-status"
        :data-status="status"
        class="flex shrink-0 items-center gap-1.5 text-caption text-muted"
      >
        <UIcon
          :name="statusMark.icon"
          class="size-4 shrink-0"
          :class="status === 'ready' ? 'text-success' : undefined"
          aria-hidden="true"
        />
        {{ t(statusMark.labelKey, { count: suggestions.length }) }}
      </span>
    </header>

    <div class="min-h-0 grow overflow-y-auto bg-(--app-canvas) [scrollbar-width:thin]">
      <!-- 24 px between blocks; each section's heading stands 12 px over its card. -->
      <div class="flex flex-col gap-6 p-4">
        <UAlert
          v-if="errorKey"
          role="alert"
          color="warning"
          variant="subtle"
          icon="i-lucide-circle-alert"
          class="rounded-xl"
          :ui="{ description: 'text-wrap' }"
          :title="t(errorTitleKey(errorKey))"
          :actions="errorActions"
        >
          <template #description>
            <AlertBody :text="t(errorKey)" />
          </template>
        </UAlert>
        <UAlert
          v-if="localeErrorKey"
          role="alert"
          color="warning"
          variant="subtle"
          icon="i-lucide-languages"
          class="rounded-xl"
          :ui="{ description: 'text-wrap' }"
          :description="t(localeErrorKey)"
        />
        <UAlert
          v-if="accessAlert"
          role="alert"
          data-testid="popup-missing-access"
          color="warning"
          variant="subtle"
          icon="i-lucide-shield-alert"
          class="rounded-xl"
          :ui="{ description: 'text-wrap' }"
          :title="accessAlert.title"
          :actions="accessActions"
        >
          <template #description>
            <AlertBody :text="accessAlert.description" :emphasis="accessAlert.emphasis" />
          </template>
        </UAlert>

        <UCard
          v-if="websiteOffer && !offerInChecklist"
          data-testid="current-website-offer"
          :ui="{ body: 'p-4 sm:p-4' }"
        >
          <div class="flex items-start gap-3">
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded-md bg-wash text-primary"
              aria-hidden="true"
            >
              <UIcon name="i-lucide-globe" class="size-4" />
            </span>
            <div class="flex min-w-0 flex-col items-start gap-1">
              <h2 class="text-sm font-semibold text-highlighted">
                {{ t('app.currentWebsiteTitle') }}
              </h2>
              <p class="text-caption text-wrap text-muted">{{ t('app.currentWebsiteHelp') }}</p>
              <UButton
                class="mt-2"
                trailing-icon="i-lucide-arrow-up-right"
                data-testid="current-website-approve"
                :label="t('app.checklistOfferAction', { website: displayUrl(websiteOffer) })"
                @click="openSetupPage({ website: websiteOffer })"
              />
            </div>
          </div>
        </UCard>

        <SetupChecklist
          v-if="onboarding && !errorKey"
          mode="popup"
          :website-done="websites.length > 0"
          :tracker-done="destinations.length > 0"
          :website="websites[0]?.origin ?? null"
          :offer="offerInChecklist ? websiteOffer : null"
          @act="actOnStep"
        />

        <template v-if="loaded">
          <SuggestionList
            :suggestions="suggestions"
            :disabled="busy"
            mode="popup"
            @dismiss="dismissSuggestion($event)"
            @review="openSetupPage({ suggestion: $event })"
          />

          <!-- While onboarding, the checklist names the approved website instead. -->
          <section
            v-if="!onboarding && websites.length"
            class="flex flex-col gap-3"
            aria-labelledby="saved-websites-title"
            data-testid="saved-websites"
          >
            <h2 id="saved-websites-title" class="text-sm font-semibold text-highlighted">
              {{ t('approvals.websitesTitle') }}
            </h2>
            <ul class="panel divide-y divide-default overflow-hidden">
              <li
                v-for="website in websites"
                :key="website.origin"
                class="flex items-start gap-3 px-4 py-2.5"
              >
                <WebsiteMark />
                <span class="flex min-w-0 grow flex-col gap-0.5">
                  <ULink
                    :to="website.origin"
                    :class="ADDRESS_LINK_CLASS"
                    data-testid="popup-website"
                    @click.prevent="openWebsite(website.origin)"
                  >
                    <span class="truncate">{{ displayUrl(website.origin) }}</span>
                    <UIcon
                      name="i-lucide-arrow-up-right"
                      class="size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                  </ULink>
                  <NoAccessLine v-if="missingOrigins.includes(website.origin)" />
                </span>
              </li>
            </ul>
          </section>

          <section
            v-if="destinations.length"
            class="flex flex-col gap-3"
            aria-labelledby="saved-trackers-title"
            data-testid="saved-trackers"
          >
            <h2 id="saved-trackers-title" class="text-sm font-semibold text-highlighted">
              {{ t('approvals.destinationsTitle') }}
            </h2>
            <ul class="panel divide-y divide-default overflow-hidden">
              <li
                v-for="destination in destinations"
                :key="destinationKey(destination)"
                class="flex items-start gap-3 px-4 py-2.5"
                data-testid="popup-tracker"
              >
                <TrackerTypeMark :system-type="destination.provider" />
                <span class="flex min-w-0 grow flex-col gap-0.5">
                  <ULink
                    :to="`${destination.origin}${destination.basePath}`"
                    target="_blank"
                    :class="ADDRESS_LINK_CLASS"
                  >
                    <span class="truncate" data-testid="popup-tracker-url">
                      {{ displayDestination(destination) }}
                    </span>
                    <UIcon
                      name="i-lucide-arrow-up-right"
                      class="size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span class="sr-only">
                      {{ t(`approvals.${destination.provider}`) }} ({{ t('app.opensInNewTab') }})
                    </span>
                  </ULink>
                  <NoAccessLine v-if="missingOrigins.includes(destination.origin)" />
                  <span
                    v-if="isPlainHttp(destination)"
                    class="flex items-center gap-1 text-caption text-warning"
                  >
                    <UIcon name="i-lucide-lock-open" class="size-3.5" aria-hidden="true" />
                    {{ t('approvals.httpShort') }}
                  </span>
                  <span
                    v-if="showsWebsite"
                    class="truncate text-caption text-muted"
                    data-testid="popup-tracker-website"
                  >
                    {{
                      t('approvals.websiteLine', { website: displayUrl(destination.websiteOrigin) })
                    }}
                  </span>
                  <ActivityLine
                    class="text-caption"
                    :record="activity[destinationKey(destination)]"
                    :now="now"
                    :access-missing="missingOrigins.includes(destination.origin)"
                    compact
                    data-testid="popup-tracker-activity"
                  />
                </span>
              </li>
            </ul>
          </section>
        </template>
      </div>
      <!-- The canvas keeps a 10 px bottom inset while it scrolls, so the footer's hairline falls
        in the air between two lines of a row rather than through one. -->
      <div
        class="pointer-events-none sticky bottom-0 -mt-2.5 h-2.5 bg-(--app-canvas)"
        aria-hidden="true"
      />
    </div>
    <footer
      v-if="footerShown"
      class="flex shrink-0 justify-end border-t border-default bg-default px-4 py-2"
    >
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        trailing-icon="i-lucide-arrow-up-right"
        data-testid="open-options"
        :label="t('app.openOptions')"
        @click="openOptions"
      />
    </footer>
  </main>
</template>
