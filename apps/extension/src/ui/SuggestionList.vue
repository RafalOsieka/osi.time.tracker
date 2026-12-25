<script setup lang="ts">
import { computed, nextTick, onMounted, watch } from 'vue';
import UBadge from '@nuxt/ui/components/Badge.vue';
import UButton from '@nuxt/ui/components/Button.vue';
import UCard from '@nuxt/ui/components/Card.vue';
import UIcon from '@nuxt/ui/components/Icon.vue';
import { displayDestination, displayUrl, isPlainHttp } from '../approvals/display.js';
import { useExtensionI18n } from '../composables/use-extension-i18n.js';
import { canonicalizeDestination, isHttpCredentialRisk } from '../security/canonicalize.js';
import { suggestionId } from '../suggestions/suggestions.js';
import type { DestinationSuggestion } from '../suggestions/suggestions.js';
import TrackerTypeMark from '@osi/time-tracker-ui-theme/TrackerTypeMark.vue';

/**
 * Trackers that approved time tracker apps asked the user to approve, as a titled section. The
 * setup page titles it on the canvas with its count (from two up) and approves them in place (the
 * click runs the permission prompt), the reviewed one under a full-bleed neutral wash; the popup
 * only dismisses or hands over to setup. A plain-HTTP tracker says so under its address, and its
 * approval is worded as a deliberate exception.
 */
const {
  suggestions,
  disabled,
  mode,
  highlightId = null,
} = defineProps<{
  suggestions: ReadonlyArray<DestinationSuggestion>;
  disabled: boolean;
  mode: 'setup' | 'popup';
  highlightId?: string | null;
}>();

const emit = defineEmits<{
  approve: [id: string];
  review: [id: string];
  dismiss: [id: string];
}>();

const { t } = useExtensionI18n();

/**
 * The website every pending suggestion comes from, when they all share one: the section then
 * names it once instead of on every row.
 */
const commonWebsite = computed(() => {
  const [first, ...rest] = suggestions;
  return first && rest.every((item) => item.websiteOrigin === first.websiteOrigin)
    ? first.websiteOrigin
    : null;
});

/** The setup intro split around the shared website, so the name can carry its own weight. */
const helpFrom = computed(() => {
  if (!commonWebsite.value) {
    return null;
  }
  const marker = '\u0000';
  const [before = '', after = ''] = t
    .value(
      suggestions.length === 1
        ? 'approvals.suggestionsHelpFromOne'
        : 'approvals.suggestionsHelpFrom',
      { website: marker },
    )
    .split(marker);
  return { before, website: displayUrl(commonWebsite.value), after };
});

/**
 * The suggestion's address as its row shows it: a plain-HTTP one keeps its `http://`, so the
 * scheme the warning is about is in sight; the others are the bare host and path.
 */
function suggestionAddress(item: DestinationSuggestion): string {
  return isPlainHttp(item) ? `${item.origin}${item.basePath}` : displayDestination(item);
}

function sendsCredentialsInClear(item: DestinationSuggestion): boolean {
  return isHttpCredentialRisk(canonicalizeDestination(`${item.origin}${item.basePath}`));
}

/** The approve action's visible label, which its accessible name starts with. */
function approveLabel(item: DestinationSuggestion): string {
  return t.value(
    sendsCredentialsInClear(item) ? 'approvals.approveDespiteHttp' : 'approvals.approveSuggestion',
  );
}

// The popup handed this suggestion over: put focus on its approve action once it is listed, or
// on its dismiss action when approving would accept an unencrypted tracker (focus never lands on
// a risky action by default). Client only: focus means nothing while rendering on a server.
let focusedHighlight = false;
onMounted(() =>
  watch(
    () => suggestions.find((item) => suggestionId(item) === highlightId),
    async (item) => {
      if (!item || mode !== 'setup' || focusedHighlight) {
        return;
      }
      focusedHighlight = true;
      await nextTick();
      const action = sendsCredentialsInClear(item) ? 'dismiss' : 'approve';
      document
        .querySelector<HTMLElement>(
          `[data-testid="${action}-suggestion-${CSS.escape(suggestionId(item))}"]`,
        )
        ?.focus();
    },
    { immediate: true },
  ),
);
</script>

<template>
  <section
    v-if="suggestions.length"
    aria-labelledby="suggestions-title"
    data-testid="suggestions"
    class="flex flex-col"
    :class="mode === 'popup' ? 'gap-3' : ''"
  >
    <template v-if="mode === 'setup'">
      <div class="flex items-center gap-2">
        <h2 id="suggestions-title" class="text-base font-semibold text-highlighted">
          {{ t('approvals.suggestionsTitle') }}
        </h2>
        <UBadge
          v-if="suggestions.length > 1"
          color="neutral"
          variant="soft"
          size="sm"
          class="bg-accented text-toned tabular-nums"
          :label="String(suggestions.length)"
          data-testid="suggestions-count"
        />
      </div>
      <!-- One sentence names the asking website (in medium weight) when every item shares it. -->
      <p v-if="helpFrom" class="mt-1 text-sm text-muted" data-testid="suggestions-website">
        {{ helpFrom.before }}
        <span class="font-medium text-highlighted">{{ helpFrom.website }}</span>
        {{ helpFrom.after }}
      </p>
      <p v-else class="mt-1 text-sm text-muted">
        {{
          t(suggestions.length === 1 ? 'approvals.suggestionsHelpOne' : 'approvals.suggestionsHelp')
        }}
      </p>
    </template>
    <!-- In the popup every section is a heading above a list, as for the approved ones; the
      header status already carries the count. -->
    <div v-else class="flex flex-col">
      <h2 id="suggestions-title" class="text-sm font-semibold text-highlighted">
        {{ t('approvals.suggestionsTitle') }}
      </h2>
      <p v-if="commonWebsite" class="text-caption text-muted" data-testid="suggestions-website">
        {{ t('approvals.suggestedByAll', { website: displayUrl(commonWebsite) }) }}
      </p>
    </div>

    <component
      :is="mode === 'setup' ? UCard : 'div'"
      v-bind="mode === 'setup' ? { ui: { body: 'p-0 sm:p-0' } } : {}"
      :class="mode === 'setup' ? 'mt-3' : 'panel overflow-hidden'"
    >
      <ul class="divide-y divide-default">
        <li
          v-for="item in suggestions"
          :key="suggestionId(item)"
          class="flex"
          :class="[
            mode === 'popup'
              ? 'flex-col gap-2 px-4 py-3'
              : 'flex-wrap items-center gap-3 px-4 py-3 sm:px-6',
            mode === 'setup' && suggestionId(item) === highlightId ? 'bg-elevated/50' : '',
          ]"
          :data-highlighted="suggestionId(item) === highlightId || undefined"
          :data-testid="`suggestion-${suggestionId(item)}`"
        >
          <div class="flex min-w-0 items-start gap-3" :class="mode === 'setup' ? 'flex-1' : ''">
            <TrackerTypeMark :system-type="item.provider" />
            <div
              class="flex min-w-0 flex-col gap-0.5"
              :class="mode === 'popup' ? 'text-caption' : 'text-sm'"
            >
              <span class="min-w-0 truncate text-sm font-medium text-highlighted">
                {{ suggestionAddress(item) }}
                <span class="sr-only">({{ t(`approvals.${item.provider}`) }})</span>
                <!-- The reviewed row is marked by its wash; its name says so to a screen reader. -->
                <span
                  v-if="mode === 'setup' && suggestionId(item) === highlightId"
                  class="sr-only"
                  data-testid="suggestion-reviewed"
                >
                  ({{ t('approvals.reviewedTag') }})
                </span>
              </span>
              <span v-if="!commonWebsite" class="text-muted">
                {{ t('approvals.suggestedBy', { website: displayUrl(item.websiteOrigin) }) }}
              </span>
              <p
                v-if="mode === 'popup' && sendsCredentialsInClear(item)"
                class="flex items-center gap-1.5 font-medium text-warning"
                :data-testid="`http-suggestion-${suggestionId(item)}`"
              >
                <UIcon name="i-lucide-lock-open" class="size-3.5 shrink-0" />
                {{ t('approvals.httpShort') }}
              </p>
            </div>
          </div>
          <!-- Popup actions start at the text column, 8 px under the row's last line. -->
          <div class="flex shrink-0" :class="mode === 'popup' ? 'gap-1 ps-10' : 'gap-2'">
            <UButton
              v-if="mode === 'setup'"
              color="neutral"
              variant="outline"
              size="sm"
              :disabled="disabled"
              :label="approveLabel(item)"
              :aria-label="`${approveLabel(item)} ${suggestionAddress(item)}`"
              :data-testid="`approve-suggestion-${suggestionId(item)}`"
              @click="emit('approve', suggestionId(item))"
            />
            <UButton
              v-else
              color="neutral"
              variant="soft"
              size="xs"
              class="text-default"
              trailing-icon="i-lucide-arrow-up-right"
              :disabled="disabled"
              :label="t('approvals.reviewSuggestion')"
              :aria-label="`${t('approvals.reviewSuggestion')} ${suggestionAddress(item)}`"
              :data-testid="`review-suggestion-${suggestionId(item)}`"
              @click="emit('review', suggestionId(item))"
            />
            <UButton
              color="neutral"
              variant="ghost"
              :size="mode === 'popup' ? 'xs' : 'sm'"
              class="text-muted hover:text-highlighted focus-visible:text-highlighted"
              :disabled="disabled"
              :label="t('approvals.dismissSuggestion')"
              :aria-label="`${t('approvals.dismissSuggestion')} ${suggestionAddress(item)}`"
              :data-testid="`dismiss-suggestion-${suggestionId(item)}`"
              @click="emit('dismiss', suggestionId(item))"
            />
          </div>
          <!-- On the setup page the risk spans the row, under the address and its actions. -->
          <p
            v-if="mode === 'setup' && sendsCredentialsInClear(item)"
            class="flex basis-full items-start gap-2 ps-10 text-sm text-toned"
            :data-testid="`http-suggestion-${suggestionId(item)}`"
          >
            <UIcon
              name="i-lucide-lock-open"
              class="mt-0.5 size-4 shrink-0 text-warning"
              aria-hidden="true"
            />
            <span>
              <span class="font-medium text-warning">
                {{ t('approvals.httpTitle') }}
              </span>
              {{ t('approvals.httpWarning') }}
            </span>
          </p>
        </li>
      </ul>
    </component>
  </section>
</template>
