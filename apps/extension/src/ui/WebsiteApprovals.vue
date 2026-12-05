<script setup lang="ts">
import { computed, nextTick, shallowRef } from 'vue';
import UButton from '@nuxt/ui/components/Button.vue';
import UCard from '@nuxt/ui/components/Card.vue';
import UForm from '@nuxt/ui/components/Form.vue';
import UFormField from '@nuxt/ui/components/FormField.vue';
import UIcon from '@nuxt/ui/components/Icon.vue';
import UInput from '@nuxt/ui/components/Input.vue';
import ULink from '@nuxt/ui/components/Link.vue';
import UModal from '@nuxt/ui/components/Modal.vue';
import type { DestinationApproval, WebsiteApproval } from '../approvals/approvals.js';
import { displayDestination, displayUrl } from '../approvals/display.js';
import { useExtensionI18n } from '../composables/use-extension-i18n.js';
import { openWebsite } from './open-website.js';
import { ADDRESS_LINK_CLASS, CONFIRM_DIALOG_UI, PRESSED_FILL_CLASS } from './recipes.js';
import RowRemoveButton from './RowRemoveButton.vue';
import TrackerTypeMark from '@osi/time-tracker-ui-theme/TrackerTypeMark.vue';
import WebsiteMark from './WebsiteMark.vue';

/**
 * The setup page's approved time tracker apps: a section titled on the canvas, its card holding
 * only the rows, and the approve form in its own card under it, behind the title line's add pill
 * once something is listed (always shown, and the section titled as the task, while the list is
 * empty). Removing one that still has trackers asks first and lists them.
 */
const {
  websites,
  destinations,
  origin,
  open,
  handedOff,
  disabled,
  errorKey,
  missingOrigins,
  rowRestore,
} = defineProps<{
  websites: readonly WebsiteApproval[];
  destinations: readonly DestinationApproval[];
  origin: string;
  /** The approve form is expanded although websites are listed. */
  open: boolean;
  /** The popup handed the current address over from the active tab. */
  handedOff: boolean;
  disabled: boolean;
  errorKey: string | null;
  missingOrigins: readonly string[];
  /** Rows offer their own restore; off while the page's alert restores the only lost one. */
  rowRestore: boolean;
}>();

const emit = defineEmits<{
  'update:origin': [value: string];
  'update:open': [value: boolean];
  add: [];
  revoke: [origin: string];
  restore: [origin: string];
}>();

const { t } = useExtensionI18n();
const empty = computed(() => websites.length === 0);
const formShown = computed(() => empty.value || open);
const formState = computed(() => ({ origin }));
/** The loopback exception only matters once someone types a plain-HTTP address. */
const help = computed(() =>
  origin.trim().startsWith('http://')
    ? t.value('approvals.websiteHttpHelp')
    : t.value('approvals.websiteHelp'),
);

/**
 * Website whose removal waits for confirmation because trackers would go with it. It outlives
 * `confirmOpen` so the dialog keeps its text while the close animation runs.
 */
const pendingRevoke = shallowRef<string | null>(null);
const pendingTrackers = computed(() =>
  destinations.filter((item) => item.websiteOrigin === pendingRevoke.value),
);
const confirmOpen = shallowRef(false);
/** The confirmation's description split around the address, so it can carry its own weight. */
const confirmText = computed(() => {
  const marker = '\u0000';
  const [before = '', after = ''] = (
    pendingTrackers.value.length === 1
      ? t.value('approvals.revokeWebsiteConfirmBodyOne', { website: marker })
      : t.value('approvals.revokeWebsiteConfirmBody', {
          website: marker,
          count: pendingTrackers.value.length,
        })
  ).split(marker);
  return { before, website: displayUrl(pendingRevoke.value ?? ''), after };
});

function requestRevoke(website: string): void {
  if (!destinations.some((item) => item.websiteOrigin === website)) {
    emit('revoke', website);
    return;
  }
  pendingRevoke.value = website;
  confirmOpen.value = true;
}

function confirmRevoke(): void {
  confirmOpen.value = false;
  if (pendingRevoke.value) emit('revoke', pendingRevoke.value);
}

async function openForm(): Promise<void> {
  emit('update:open', true);
  await nextTick();
  document.querySelector<HTMLElement>('[data-testid="website-origin"]')?.focus();
}

function closeForm(): void {
  emit('update:origin', '');
  emit('update:open', false);
}

function toggleForm(): void {
  if (open) closeForm();
  else void openForm();
}
</script>

<template>
  <section aria-labelledby="websites-title" class="flex flex-col">
    <div class="flex items-start justify-between gap-4">
      <h2 id="websites-title" class="text-base font-semibold text-highlighted">
        {{ t(empty ? 'approvals.websitesEmptyTitle' : 'approvals.websitesTitle') }}
      </h2>
      <!-- Top-aligned with the title, so the muted line runs the full width under both. -->
      <UButton
        v-if="!empty"
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-plus"
        class="-mb-1 shrink-0"
        :class="open ? PRESSED_FILL_CLASS : undefined"
        :aria-expanded="open"
        data-testid="new-website"
        :disabled="disabled"
        :label="t('approvals.newWebsite')"
        @click="toggleForm"
      />
    </div>
    <p class="mt-1 text-sm text-muted">
      {{ t(empty ? 'approvals.websitesEmptyHelp' : 'approvals.websitesHelp') }}
    </p>

    <UCard v-if="!empty" class="mt-2" :ui="{ body: 'p-0 sm:p-0' }">
      <ul class="divide-y divide-default">
        <li
          v-for="website in websites"
          :key="website.origin"
          class="flex min-h-11 items-center gap-3 px-4 py-1.5 sm:px-6"
        >
          <WebsiteMark />
          <span class="flex min-w-0 grow flex-col gap-0.5">
            <ULink
              :to="website.origin"
              :class="ADDRESS_LINK_CLASS"
              :aria-label="`${t('approvals.openWebsite')} ${website.origin}`"
              :data-testid="`open-website-${website.origin}`"
              @click.prevent="openWebsite(website.origin)"
            >
              <span class="truncate">{{ displayUrl(website.origin) }}</span>
              <UIcon name="i-lucide-arrow-up-right" class="size-3.5 shrink-0" aria-hidden="true" />
            </ULink>
            <span
              v-if="missingOrigins.includes(website.origin)"
              class="flex items-center gap-1 text-caption text-muted"
            >
              <UIcon name="i-lucide-shield-alert" class="size-3.5 shrink-0" aria-hidden="true" />
              {{ t('approvals.noAccess') }}
            </span>
          </span>
          <div class="flex shrink-0 items-center gap-2">
            <UButton
              v-if="rowRestore && missingOrigins.includes(website.origin)"
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-lucide-shield-check"
              :disabled="disabled"
              :label="t('approvals.restorePermission')"
              :aria-label="`${t('approvals.restorePermission')} ${website.origin}`"
              :data-testid="`restore-website-${website.origin}`"
              @click="emit('restore', website.origin)"
            />
            <RowRemoveButton
              :tooltip="t('approvals.revokeWebsite')"
              :pressed="confirmOpen && pendingRevoke === website.origin"
              :disabled="disabled"
              :aria-expanded="confirmOpen && pendingRevoke === website.origin"
              :data-testid="`revoke-website-${website.origin}`"
              :aria-label="`${t('approvals.revokeWebsite')} ${website.origin}`"
              @click="requestRevoke(website.origin)"
            />
          </div>
        </li>
      </ul>
    </UCard>

    <UCard v-if="formShown" class="mt-2">
      <UForm :state="formState" class="flex flex-col gap-4" @submit="emit('add')">
        <UFormField
          :label="t('approvals.websiteOrigin')"
          name="origin"
          :hint="handedOff ? t('approvals.websiteHandoffHint') : undefined"
          :help="handedOff ? t('approvals.websiteHandoff') : help"
          :error="errorKey ? t(errorKey) : undefined"
          :ui="{ help: 'text-sm', error: 'text-sm' }"
        >
          <UInput
            id="website-origin"
            class="w-full"
            data-testid="website-origin"
            placeholder="https://time.example.com"
            autocomplete="off"
            :model-value="origin"
            :disabled="disabled"
            @update:model-value="emit('update:origin', String($event))"
          />
          <!-- The popup's handoff explains the pre-filled address right where it is read. -->
          <template v-if="handedOff" #help="{ help: handoff }">
            <span data-testid="website-handoff">{{ handoff }}</span>
          </template>
          <template v-if="errorKey" #error="{ error }">
            <span role="alert" class="flex items-start gap-1.5" data-testid="website-origin-error">
              <UIcon
                name="i-lucide-circle-alert"
                class="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              {{ error }}
            </span>
          </template>
        </UFormField>
        <div class="flex justify-end gap-2">
          <UButton
            v-if="!empty"
            color="neutral"
            variant="outline"
            data-testid="close-website-form"
            :label="t('approvals.cancel')"
            @click="closeForm"
          />
          <UButton
            type="submit"
            data-testid="add-website"
            :disabled="disabled"
            :label="t('approvals.addWebsite')"
          />
        </div>
      </UForm>
    </UCard>
  </section>

  <UModal
    v-model:open="confirmOpen"
    :title="t('approvals.revokeWebsiteConfirmTitle')"
    :close="false"
    :ui="CONFIRM_DIALOG_UI"
  >
    <template #description>
      <span data-testid="revoke-website-description">
        <!-- Each part in its own element, so line breaks in the template add no spaces. -->
        <span v-text="confirmText.before" />
        <strong class="font-semibold text-highlighted" v-text="confirmText.website" />
        <span v-text="confirmText.after" />
      </span>
    </template>
    <template #body>
      <div class="flex flex-col gap-3 text-sm text-toned">
        <ul class="m-0 flex flex-col gap-1.5 p-0" data-testid="revoke-website-trackers">
          <li
            v-for="item in pendingTrackers"
            :key="`${item.provider}${item.origin}${item.basePath}`"
            class="flex items-center gap-3 font-medium text-highlighted"
          >
            <TrackerTypeMark :system-type="item.provider" />
            <span class="truncate">{{ displayDestination(item) }}</span>
          </li>
        </ul>
        <p class="m-0 text-muted">{{ t('approvals.revokeWebsiteConfirmSafe') }}</p>
      </div>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2" data-testid="revoke-website-confirm">
        <UButton
          color="neutral"
          variant="outline"
          data-testid="revoke-website-cancel"
          :label="t('approvals.cancel')"
          @click="confirmOpen = false"
        />
        <UButton
          color="error"
          data-testid="revoke-website-confirm-action"
          :label="t('approvals.revokeWebsite')"
          @click="confirmRevoke"
        />
      </div>
    </template>
  </UModal>
</template>
