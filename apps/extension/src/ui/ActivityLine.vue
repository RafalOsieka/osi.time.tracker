<script setup lang="ts">
import { computed } from 'vue';
import UIcon from '@nuxt/ui/components/Icon.vue';
import type { ActivityRecord } from '../activity/activity-store.js';
import { summarizeActivity } from '../activity/format-activity.js';
import { useExtensionI18n } from '../composables/use-extension-i18n.js';
import { ROW_ICON_BOX_CLASS } from './recipes.js';

/**
 * A tracker row's last activity: a mark, then what ran and how long ago. A failure says
 * so in words ("Nieudane wyszukiwanie zgłoszeń", worded per operation for Polish
 * agreement) under its own glyph; the "!" circle stays for live problems. A failure the row's
 * current state does not explain gets an amber mark and its reason on a second line; a denied
 * attempt the row's "No access" line already explains stays one quiet line under a muted mark.
 */
const {
  record,
  now,
  accessMissing = false,
  compact = false,
} = defineProps<{
  record: ActivityRecord | undefined;
  now: number;
  /** The row already says "No access", so a denied attempt is told quietly. */
  accessMissing?: boolean;
  /** Narrow rows (the popup): Polish takes its short time ("20 min temu"). */
  compact?: boolean;
}>();

/** A denied attempt on a row that has lost access repeats nothing the row already says. */
const quiet = computed(() => accessMissing && record?.outcome === 'permission');

/**
 * The " · " before the time sits in the time's 12 px start inset (about 4 px either side of the
 * dot); the items are shifted 12 px past a clipping edge, so when the time wraps to a line of its
 * own its dot falls outside the box and no line starts with one (the web Trackers page's kind
 * line).
 */
const SEPARATOR =
  "relative ps-3 whitespace-nowrap before:absolute before:start-0 before:w-3 before:text-center before:content-['·']";

const { t, locale } = useExtensionI18n();
const summary = computed(() =>
  record ? summarizeActivity(record, now, locale.value, t.value, compact) : null,
);
</script>
<template>
  <span class="flex min-w-0 items-start gap-1.5 text-muted">
    <span class="sr-only">{{ t('activity.label') }}:</span>
    <template v-if="summary">
      <!-- A past failure has its own glyph; the "!" circle is kept for problems that are live. -->
      <span :class="ROW_ICON_BOX_CLASS" aria-hidden="true">
        <UIcon
          :name="summary.ok ? 'i-lucide-circle-check' : 'i-lucide-circle-x'"
          class="size-3.5"
          :class="summary.ok ? 'text-success' : quiet ? 'text-dimmed' : 'text-warning'"
        />
      </span>
      <span class="flex min-w-0 flex-col">
        <span class="overflow-hidden">
          <span class="-ms-3 flex flex-wrap">
            <span class="ps-3">
              <span v-if="summary.ok" class="sr-only">{{ summary.outcome }}</span>
              {{ summary.ok ? summary.operation : summary.failure }}
            </span>
            <span :class="SEPARATOR">{{ summary.when }}</span>
          </span>
        </span>
        <span v-if="!summary.ok && !quiet" data-testid="activity-failure">
          {{ summary.outcome }}
        </span>
      </span>
    </template>
    <span v-else>{{ t('activity.none') }}</span>
  </span>
</template>
