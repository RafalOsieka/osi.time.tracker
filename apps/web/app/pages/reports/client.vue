<script setup lang="ts">
import type { AsyncDataRequestStatus } from '#app';
import type { FormError } from '@nuxt/ui';
import type { MessageParams } from '~~/shared/types/message-params';
import {
  REPORT_PRESET_CLIENT_NAME_MAX_LENGTH,
  REPORT_PRESET_CONTRACTOR_DETAILS_MAX_LENGTH,
  reportPresetInputSchema,
} from '~~/shared/types/report-preset';
import type {
  ReportHoursFormat,
  ReportLocale,
  ReportPresetDto,
  ReportPresetInput,
} from '~~/shared/types/report-preset';
import type { TrackerDto } from '~~/shared/types/tracker';
import { addCalendarMonths, currentCalendarMonth } from '~~/shared/utils/report-month';
import { validateSchemaWithI18n } from '~/utils/validate-schema-with-i18n';
import { extractCaughtMessageKey } from '~/utils/extract-message-key';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Selector value of the "new preset" entry; preset ids are uuids, so it cannot collide. */
const NEW_PRESET = 'new';

const { t, locale } = useI18n();
usePageTitle(() => t('clientReport.pageTitle'));
const route = useRoute();
const router = useRouter();
const requestFetch = useRequestFetch();
const { $csrfFetch } = useNuxtApp();
const { effective } = useProfile();
const confirm = useAppConfirm();
const toast = useAppToast();
const { exporting, run } = useClientReportExport();

// --- Month ---

function firstQueryString(
  value: string | null | undefined | Array<string | null>,
): string | undefined {
  if (value === null || value === undefined || Array.isArray(value)) {
    return undefined;
  }
  return value;
}

const monthQuery = computed(() => firstQueryString(route.query.month));
/** The selected `YYYY-MM`, or `null` while missing or invalid. */
const month = computed(() =>
  monthQuery.value && MONTH_PATTERN.test(monthQuery.value) ? monthQuery.value : null,
);
const monthInvalid = computed(() => monthQuery.value !== undefined && month.value === null);

onMounted(() => {
  if (monthQuery.value !== undefined) {
    return;
  }
  void router.replace({
    path: '/reports/client',
    query: { month: currentCalendarMonth(new Date(), effective.value.timeZone) },
  });
});

/** The month as a sentence names it ("grudzień 2026"); standing alone it takes `standaloneDate`. */
const monthLabel = computed(() => {
  if (!month.value) {
    return '';
  }
  return new Date(`${month.value}-01T00:00:00Z`).toLocaleDateString(locale.value, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
});

function goMonth(delta: number) {
  if (!month.value) {
    return;
  }
  void router.push({
    path: '/reports/client',
    query: { month: addCalendarMonths(month.value, delta) },
  });
}

// --- Presets and form ---

// Lazy: on the client the await resolves at once and the form fills in;
// on the server it still waits, so the first preset is selected before render.
const {
  data: presets,
  status: presetsStatus,
  refresh: refreshPresets,
} = await useAsyncData(
  'report-presets',
  () => requestFetch<Array<ReportPresetDto>>('/api/report-presets'),
  { lazy: true },
);
const { data: trackers, status: trackersStatus } = await useAsyncData(
  'trackers',
  () => requestFetch<Array<TrackerDto>>('/api/trackers'),
  { lazy: true },
);

function isSettled(status: AsyncDataRequestStatus): boolean {
  return status === 'success' || status === 'error';
}
/**
 * The form waits for the first presets and trackers answer so it never shows an empty
 * "new preset" first; later refreshes (after save or delete) keep it on screen.
 */
const formReady = ref(false);

/**
 * The form edits contractor details as a string (empty for none) for `UTextarea`;
 * parsing with the shared schema on export turns blank back into `null`.
 */
type PresetFormState = Omit<ReportPresetInput, 'contractorDetails'> & {
  contractorDetails: string;
};

const uiLocale = computed((): ReportLocale => (locale.value === 'pl' ? 'pl' : 'en'));
const state = reactive<PresetFormState>({
  clientName: '',
  contractorDetails: '',
  trackerIds: [],
  hoursFormat: 'decimal',
  locale: uiLocale.value,
});
const selectedPresetId = ref<string | null>(null);
const selectedPreset = computed(
  () => presets.value?.find((preset) => preset.id === selectedPresetId.value) ?? null,
);
const clientNameError = ref('');
const exportMessage = ref<{ key: string; params?: MessageParams; tone: 'error' | 'info' } | null>(
  null,
);

function applyPreset(preset: ReportPresetDto) {
  selectedPresetId.value = preset.id;
  state.clientName = preset.clientName;
  state.contractorDetails = preset.contractorDetails ?? '';
  state.trackerIds = preset.trackers.map((tracker) => tracker.id);
  state.hoursFormat = preset.hoursFormat;
  state.locale = preset.locale;
}

function startNewPreset() {
  selectedPresetId.value = null;
  state.clientName = '';
  state.contractorDetails = '';
  state.trackerIds = [];
  state.hoursFormat = 'decimal';
  state.locale = uiLocale.value;
  clientNameError.value = '';
  exportMessage.value = null;
}

/** The list is ordered by last use, so its first preset is the one to preselect. */
function selectFirstPreset() {
  const [first] = presets.value ?? [];
  if (first) {
    applyPreset(first);
  } else {
    startNewPreset();
  }
}

// Show the form and preselect once, when both lists first settle (already during setup on the server).
watch(
  [presetsStatus, trackersStatus],
  ([presetsLoad, trackersLoad]) => {
    if (formReady.value || !isSettled(presetsLoad) || !isSettled(trackersLoad)) {
      return;
    }
    formReady.value = true;
    selectFirstPreset();
  },
  { immediate: true },
);

/** Saved presets, then the "new preset" entry, which edits an unsaved preset. */
const presetItems = computed(() => [
  ...(presets.value ?? []).map((preset) => ({
    label: preset.clientName,
    value: preset.id,
    icon: undefined,
  })),
  { label: t('clientReport.newPreset'), value: NEW_PRESET, icon: 'i-lucide-plus' },
]);
function onPresetSelected(id: string | null | undefined) {
  if (id === NEW_PRESET) {
    startNewPreset();
    return;
  }
  const preset = presets.value?.find((candidate) => candidate.id === id);
  if (!preset) {
    return;
  }
  applyPreset(preset);
  clientNameError.value = '';
  exportMessage.value = null;
}

/** Export saves the form first, so the label says so while there is something to save. */
const hasUnsavedChanges = computed(() => {
  const preset = selectedPreset.value;
  if (!preset) {
    return true;
  }
  const trackerIds = preset.trackers.map((tracker) => tracker.id);
  return (
    state.clientName.trim() !== preset.clientName ||
    state.contractorDetails.trim() !== (preset.contractorDetails ?? '') ||
    state.trackerIds.length !== trackerIds.length ||
    state.trackerIds.some((id, index) => id !== trackerIds[index]) ||
    state.hoursFormat !== preset.hoursFormat ||
    state.locale !== preset.locale
  );
});

type TrackerItem = { label: string; value: string; systemType: TrackerDto['systemType'] };
const trackerItems = computed((): Array<TrackerItem> =>
  (trackers.value ?? []).map((tracker) => ({
    label: tracker.name,
    value: tracker.id,
    systemType: tracker.systemType,
  })),
);
const hoursFormatItems = computed(
  () =>
    [
      { label: t('clientReport.hoursFormatHm'), value: 'hm' },
      { label: t('clientReport.hoursFormatDecimal'), value: 'decimal' },
    ] satisfies Array<{ label: string; value: ReportHoursFormat }>,
);
const localeItems = computed(
  () =>
    [
      { label: t('locale.en'), value: 'en' },
      { label: t('locale.pl'), value: 'pl' },
    ] satisfies Array<{ label: string; value: ReportLocale }>,
);

/** The report as the form stands, for the summary beside it; an empty fact reads "not set". */
/** One summary value; a `muted` one is a quiet note on the value above it. */
type SummaryValue = { text: string; muted?: boolean };

function contractorSummary(details: string): Array<SummaryValue> {
  const [first, ...rest] = details
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (!first) {
    return [];
  }
  if (rest.length === 0) {
    return [{ text: first }];
  }
  const more = t('clientReport.summaryMoreLines', { count: rest.length }, rest.length);
  return [{ text: first }, { text: more, muted: true }];
}

const plain = (texts: Array<string>): Array<SummaryValue> => texts.map((text) => ({ text }));

const summaryFacts = computed(() => {
  const trackersById = new Map(trackerItems.value.map((item) => [item.value, item]));
  const clientName = state.clientName.trim();
  return [
    {
      key: 'client',
      label: t('clientReport.summaryClient'),
      values: plain(clientName ? [clientName] : []),
    },
    {
      // The contractor block's first line stands for it, as its name usually leads, and a muted
      // note counts the rest, so the summary reads the whole block as included.
      key: 'contractor',
      label: t('clientReport.contractorDetailsLabel'),
      values: contractorSummary(state.contractorDetails),
    },
    {
      key: 'month',
      label: t('clientReport.summaryMonth'),
      values: plain(monthLabel.value ? [standaloneDate(monthLabel.value, locale.value)] : []),
    },
    {
      key: 'trackers',
      label: t('clientReport.trackersLabel'),
      values: state.trackerIds.flatMap((id): Array<SummaryValue> => {
        const tracker = trackersById.get(id);
        return tracker ? [{ text: tracker.label }] : [];
      }),
    },
    {
      key: 'hours-format',
      label: t('clientReport.hoursFormatLabel'),
      values: plain(
        hoursFormatItems.value
          .filter((item) => item.value === state.hoursFormat)
          .map((item) => item.label),
      ),
    },
    {
      key: 'locale',
      label: t('clientReport.localeLabel'),
      values: plain(
        localeItems.value.filter((item) => item.value === state.locale).map((item) => item.label),
      ),
    },
  ];
});

function validate(formState: PresetFormState): Promise<Array<FormError>> {
  return validateSchemaWithI18n(formState, reportPresetInputSchema, t);
}

async function onDelete() {
  const preset = selectedPreset.value;
  if (!preset) {
    return;
  }
  const accepted = await confirm({
    title: t('clientReport.deleteConfirmTitle', { client: preset.clientName }),
    description: t('clientReport.deleteConfirmMessage'),
    confirmLabel: t('common.delete'),
    cancelLabel: t('common.cancel'),
  });
  if (!accepted) {
    return;
  }
  try {
    await $csrfFetch(`/api/report-presets/${preset.id}`, { method: 'DELETE' });
  } catch (err) {
    toast.error(t(extractCaughtMessageKey(err, 'clientReport.deleteFailed')));
    return;
  }
  await refreshPresets();
  selectFirstPreset();
}

// --- Export ---

async function onExport() {
  if (!month.value) {
    return;
  }
  const parsed = reportPresetInputSchema.safeParse(state);
  if (!parsed.success) {
    return;
  }
  clientNameError.value = '';
  exportMessage.value = null;

  const result = await run({
    input: parsed.data,
    presetId: selectedPresetId.value,
    month: month.value,
    trackers: trackers.value ?? [],
  });
  if (!result) {
    return;
  }

  if (result.saved) {
    selectedPresetId.value = result.saved.id;
    await refreshPresets();
  }

  const { outcome } = result;
  if (outcome.status === 'downloaded') {
    return;
  }
  if (outcome.status === 'empty') {
    exportMessage.value = {
      key: 'clientReport.nothingLogged',
      params: { month: monthLabel.value },
      tone: 'info',
    };
  } else if (outcome.messageKey === 'error.reportPresetClientNameDuplicate') {
    clientNameError.value = t(outcome.messageKey);
  } else {
    exportMessage.value = { key: outcome.messageKey, params: outcome.params, tone: 'error' };
  }
}
</script>

<template>
  <div data-testid="client-report" class="space-y-6">
    <PageHeader :title="t('clientReport.pageTitle')">
      <PeriodStepper
        :prev-label="t('reports.monthly.previousMonth')"
        :next-label="t('reports.monthly.nextMonth')"
        prev-testid="client-report-month-prev"
        next-testid="client-report-month-next"
        :disabled="!month"
        @prev="goMonth(-1)"
        @next="goMonth(1)"
      >
        <PeriodLabel data-testid="client-report-month-label">
          {{ standaloneDate(monthLabel, locale) }}
        </PeriodLabel>
      </PeriodStepper>
    </PageHeader>

    <LoadError
      v-if="monthInvalid"
      :message="t('clientReport.invalidMonth')"
      :retryable="false"
      testid="client-report-month-error"
    />

    <!-- The form and the summary side by side at 3:2 from md, the form the wider, tops level: a
         24px gutter on a tablet, the stat-card grids' 16px one on the desktop; stacked below md. -->
    <div class="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:gap-6 lg:gap-4">
      <div
        v-if="!formReady"
        class="panel grid content-start gap-5 p-6 max-sm:p-4"
        aria-busy="true"
        :aria-label="t('clientReport.loading')"
        data-testid="client-report-loading"
      >
        <USkeleton class="h-14 w-full" />
        <USkeleton class="h-14 w-full" />
        <USkeleton class="h-24 w-full" />
      </div>

      <UForm
        v-else
        :validate="validate"
        :state="state"
        class="min-w-0"
        data-testid="client-report-form"
        @submit="onExport"
      >
        <!-- The footer's rule stops at the card's content inset, as the summary card's does, so
             the two cards draw one kind of divider; the pill under it keeps the card's inset
             above and below (24px, 16px on a phone). -->
        <UCard :ui="{ root: 'divide-y-0', body: 'space-y-6', footer: 'space-y-3 pt-0 sm:pb-6' }">
          <LoadError
            v-if="presetsStatus === 'error'"
            :message="t('clientReport.presetsLoadFailed')"
            testid="client-report-presets-error"
            @retry="refreshPresets()"
          />

          <!-- Who the report is for and from, then what goes into the PDF and how it reads, at the
               form's one field gap and with no rule between: the footer band is the card's one
               divider. Under a coarse pointer the fields stand a little further apart, 24px; the
               option groups (Trackers, hours format, PDF language) stand 24px apart at every
               size. -->
          <div class="space-y-4 pointer-coarse:space-y-6">
            <UFormField :label="t('clientReport.presetLabel')" name="preset">
              <div class="flex items-center gap-1">
                <USelect
                  id="client-report-preset"
                  :model-value="selectedPresetId ?? NEW_PRESET"
                  :items="presetItems"
                  class="min-w-0 flex-1"
                  data-testid="client-report-preset-select"
                  @update:model-value="onPresetSelected"
                />
                <UTooltip
                  v-if="selectedPreset"
                  :text="t('clientReport.deletePreset')"
                  :content="{ side: 'top' }"
                >
                  <UButton
                    type="button"
                    icon="i-lucide-trash-2"
                    color="error"
                    variant="soft"
                    square
                    :aria-label="t('clientReport.deletePreset')"
                    data-testid="client-report-delete-preset"
                    @click="onDelete"
                  />
                </UTooltip>
              </div>
            </UFormField>

            <UAlert
              v-if="selectedPreset && selectedPreset.inactiveTrackerCount > 0"
              color="warning"
              variant="subtle"
              icon="i-lucide-triangle-alert"
              :title="
                t(
                  'clientReport.inactiveTrackers',
                  { count: selectedPreset.inactiveTrackerCount },
                  selectedPreset.inactiveTrackerCount,
                )
              "
              data-testid="client-report-inactive-warning"
            />

            <UFormField
              :label="t('clientReport.clientNameLabel')"
              name="clientName"
              :error="clientNameError || undefined"
            >
              <UInput
                id="client-report-client-name"
                v-model="state.clientName"
                :maxlength="REPORT_PRESET_CLIENT_NAME_MAX_LENGTH"
                class="w-full"
                data-testid="client-report-client-name"
              />
            </UFormField>

            <!-- A quiet hint close under the field says where the text goes; the optional note
                 sits on the hint's usual right edge. -->
            <UFormField
              :label="t('clientReport.contractorDetailsLabel')"
              name="contractorDetails"
              :help="t('clientReport.contractorDetailsHint')"
              :ui="{ help: 'mt-0.5' }"
              data-testid="client-report-contractor-details-field"
            >
              <template #hint>
                <span data-testid="client-report-contractor-details-optional">
                  {{ t('common.optional') }}
                </span>
              </template>
              <UTextarea
                id="client-report-contractor-details"
                v-model="state.contractorDetails"
                :maxlength="REPORT_PRESET_CONTRACTOR_DETAILS_MAX_LENGTH"
                :rows="3"
                autoresize
                class="w-full"
                data-testid="client-report-contractor-details"
              />
            </UFormField>

            <div class="space-y-6">
              <UFormField :label="t('clientReport.trackersLabel')" name="trackerIds">
                <UCheckboxGroup
                  v-if="trackerItems.length > 0"
                  v-model="state.trackerIds"
                  :items="trackerItems"
                  :ui="{ fieldset: 'gap-y-2', label: 'flex items-center gap-2 font-normal' }"
                  data-testid="client-report-trackers"
                >
                  <!-- Each Tracker with its OP/RM mark, as on Projects and Trackers. -->
                  <template #label="{ item }">
                    <TrackerTypeMark :system-type="item.systemType" />
                    {{ item.label }}
                  </template>
                </UCheckboxGroup>
                <p v-else class="text-sm text-muted" data-testid="client-report-no-trackers">
                  {{ t('clientReport.noTrackers') }}
                </p>
              </UFormField>

              <!-- An option that does not fit its line moves whole to the next one, its label
                   never wrapping beside its radio while there is room for it below. -->
              <UFormField :label="t('clientReport.hoursFormatLabel')" name="hoursFormat">
                <URadioGroup
                  v-model="state.hoursFormat"
                  :items="hoursFormatItems"
                  orientation="horizontal"
                  :ui="{
                    fieldset: 'flex-wrap gap-x-6 gap-y-2 pointer-coarse:gap-x-6',
                    item: 'max-w-full shrink-0',
                    wrapper: 'w-auto',
                    label: 'font-normal',
                  }"
                  data-testid="client-report-hours-format"
                />
              </UFormField>

              <UFormField :label="t('clientReport.localeLabel')" name="locale">
                <URadioGroup
                  v-model="state.locale"
                  :items="localeItems"
                  orientation="horizontal"
                  :ui="{
                    fieldset: 'flex-wrap gap-x-6 gap-y-2 pointer-coarse:gap-x-6',
                    item: 'max-w-full shrink-0',
                    wrapper: 'w-auto',
                    label: 'font-normal',
                  }"
                  data-testid="client-report-locale"
                />
              </UFormField>
            </div>
          </div>

          <template #footer>
            <USeparator class="mb-4 sm:mb-6" />
            <UButton
              type="submit"
              icon="i-lucide-file-down"
              block
              :label="
                hasUnsavedChanges
                  ? t('clientReport.saveAndExportButton')
                  : t('clientReport.exportButton')
              "
              :loading="exporting"
              :disabled="!month"
              data-testid="client-report-export"
            />
            <p
              v-if="exportMessage"
              class="text-sm"
              :class="exportMessage.tone === 'error' ? 'text-error' : 'text-muted'"
              :role="exportMessage.tone === 'error' ? 'alert' : 'status'"
              data-testid="client-report-export-message"
            >
              {{ t(exportMessage.key, exportMessage.params ?? {}) }}
            </p>
          </template>
        </UCard>
      </UForm>

      <!--
        The report summary: what the PDF will hold, read live from the form, so the
        user checks the output before downloading. A card beside the form with a stone icon chip, a
        title and one line, then the report's facts as a definition list.
      -->
      <!-- On a phone it takes the form card's 16px inset, so the stacked cards share one edge. -->
      <section
        class="panel grid content-start gap-5 self-start p-6 max-sm:p-4"
        aria-labelledby="client-report-preview-title"
        data-testid="client-report-preview"
      >
        <!-- From lg the title and its line stack beside the chip; in the narrower column below it
             the line runs under the chip and title at the card's full width. -->
        <div
          class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3 lg:items-start lg:gap-y-0.5"
        >
          <span
            class="flex size-10 shrink-0 items-center justify-center rounded-md bg-elevated text-muted lg:row-span-2 dark:bg-accented/60"
            aria-hidden="true"
          >
            <UIcon name="i-lucide-file-text" class="size-5" />
          </span>
          <h2 id="client-report-preview-title" class="m-0 text-base font-semibold text-highlighted">
            {{ t('clientReport.previewTitle') }}
          </h2>
          <p class="col-span-2 m-0 text-sm text-balance text-muted lg:col-span-1 lg:col-start-2">
            {{ t('clientReport.previewDescription') }}
          </p>
        </div>
        <USeparator />
        <!-- From lg a label column beside the values; in the narrower column below it each label
             sits over its value, 12px between pairs. -->
        <dl
          class="m-0 grid gap-y-3 text-sm lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-x-8"
          data-testid="client-report-summary"
        >
          <div v-for="fact in summaryFacts" :key="fact.key" class="grid gap-0.5 lg:contents">
            <dt class="text-muted">{{ fact.label }}</dt>
            <dd
              class="m-0 grid min-w-0 gap-1"
              :class="fact.values.length ? 'font-medium text-highlighted' : 'text-dimmed'"
              :data-testid="`client-report-summary-${fact.key}`"
            >
              <template v-if="fact.values.length">
                <span
                  v-for="value in fact.values"
                  :key="value.text"
                  class="break-words"
                  :class="value.muted && 'font-normal text-muted'"
                >
                  {{ value.text }}
                </span>
              </template>
              <template v-else>{{ t('clientReport.summaryNone') }}</template>
            </dd>
          </div>
        </dl>
      </section>
    </div>
  </div>
</template>
