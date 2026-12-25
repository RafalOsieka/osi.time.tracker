<script setup lang="ts">
import type { FormError, FormSubmitEvent } from '@nuxt/ui';
import {
  TRACKER_SYSTEM_TYPE_LABELS,
  TRACKER_SYSTEM_TYPE_ORDER,
} from '@osi/time-tracker-remote-trackers/contracts';
import type { TrackerSystemType } from '@osi/time-tracker-remote-trackers/contracts';

const { open, tracker } = defineProps<{
  open: boolean;
  tracker: TrackerDto | null;
}>();

const emit = defineEmits<{
  'update:open': [boolean];
  saved: [];
}>();

const { t } = useI18n();
const toast = useAppToast();
const { $csrfFetch } = useNuxtApp();
const { get: getSecret, set: setSecret } = useTrackerSecret();
const { putTracker } = useActiveTrackers();

const dialogOpen = computed({
  get: () => open,
  set: (value: boolean) => emit('update:open', value),
});

const systemTypeItems = TRACKER_SYSTEM_TYPE_ORDER.map((value) => ({
  label: TRACKER_SYSTEM_TYPE_LABELS[value],
  value,
}));
const roundingRuleItems = computed(() =>
  TRACKER_ROUNDING_RULE_ORDER.map((value) => ({
    label: t(`trackers.roundingRule.${value}`),
    value,
  })),
);

const state = reactive<{
  name: string;
  systemType: TrackerSystemType;
  baseUrl: string;
  directBrowserAccess: boolean;
  roundingRule: TrackerRoundingRule;
}>({
  name: '',
  systemType: TRACKER_SYSTEM_TYPE_ORDER[0],
  baseUrl: '',
  directBrowserAccess: true,
  roundingRule: TRACKER_ROUNDING_RULE_ORDER[0],
});
const secret = ref('');
/** Whether the API key shows as plain text (the trailing eye toggle); hidden on every open. */
const secretVisible = ref(false);

/** Help lines sit tight under their control (4px), not a field gap away. */
const FIELD_UI = { help: 'mt-1' };
const nameServerError = ref('');
const baseUrlServerError = ref('');
const systemTypeServerError = ref('');
const saving = ref(false);
const formKey = computed(() => tracker?.id ?? 'new');

function seedForm(tracker: TrackerDto | null) {
  state.name = tracker?.name ?? '';
  state.systemType = tracker?.systemType ?? TRACKER_SYSTEM_TYPE_ORDER[0];
  state.baseUrl = tracker?.baseUrl ?? '';
  state.directBrowserAccess = tracker?.directBrowserAccess ?? true;
  state.roundingRule = tracker?.roundingRule ?? TRACKER_ROUNDING_RULE_ORDER[0];
  secret.value = tracker ? (getSecret(tracker.id) ?? '') : '';
  secretVisible.value = false;
  nameServerError.value = '';
  baseUrlServerError.value = '';
  systemTypeServerError.value = '';
}

watch(
  () => open,
  (isOpen) => {
    if (!isOpen) {
      return;
    }
    seedForm(tracker);
  },
);

/** The dialog opens on its first field, the name; editing on a touch phone, on itself. */
function focusNameField(event: Event) {
  focusFormDialog(event, 'tracker-name', !!tracker);
}

function closeDialog() {
  dialogOpen.value = false;
}

type TrackerFormState = {
  name: string;
  systemType: TrackerSystemType;
  baseUrl: string;
  directBrowserAccess: boolean;
  roundingRule: TrackerRoundingRule;
};

/** Translate Zod message keys at validation time so UFormField never shows raw keys. */
function validate(formState: TrackerFormState): Promise<Array<FormError>> {
  return validateSchemaWithI18n(formState, createTrackerSchema, t);
}

async function onSave(_event: FormSubmitEvent<TrackerFormState>) {
  nameServerError.value = '';
  baseUrlServerError.value = '';
  systemTypeServerError.value = '';

  // Re-parse for trim/coercion (UForm validate already ran the same schema in the real UI).
  const parsed = createTrackerSchema.safeParse(state);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.message;
      if (issue.path[0] === 'name') {
        nameServerError.value = t(key);
      } else if (issue.path[0] === 'baseUrl') {
        baseUrlServerError.value = t(key);
      } else if (issue.path[0] === 'systemType') {
        systemTypeServerError.value = t(key);
      }
    }
    return;
  }
  const data = parsed.data;

  saving.value = true;
  try {
    const payload: CreateTrackerDto = {
      name: data.name,
      systemType: data.systemType,
      baseUrl: data.baseUrl,
      directBrowserAccess: data.directBrowserAccess,
      roundingRule: data.roundingRule,
    };
    if (tracker) {
      const updated = await $csrfFetch<TrackerDto>(`/api/trackers/${tracker.id}`, {
        method: 'PATCH',
        body: payload,
      });
      if (secret.value) {
        setSecret(updated.id, secret.value);
      }
      putTracker(updated);
      toast.success(
        t('trackers.toastUpdatedSummary'),
        t('trackers.toastUpdatedDetail', { name: updated.name }),
      );
    } else {
      const created = await $csrfFetch<TrackerDto>('/api/trackers', {
        method: 'POST',
        body: payload,
      });
      if (secret.value) {
        setSecret(created.id, secret.value);
      }
      putTracker(created);
      toast.success(
        t('trackers.toastCreatedSummary'),
        t('trackers.toastCreatedDetail', { name: created.name }),
      );
    }
    closeDialog();
    emit('saved');
  } catch (err) {
    const key = extractCaughtMessageKey(err, 'error.unexpected');
    if (
      key === 'error.trackerNameRequired' ||
      key === 'error.trackerNameDuplicate' ||
      key === 'error.trackerNameTooLong'
    ) {
      nameServerError.value = t(key);
    } else if (key === 'error.trackerBaseUrlRequired' || key === 'error.trackerBaseUrlInvalid') {
      baseUrlServerError.value = t(key);
    } else if (key === 'error.trackerSystemTypeRequired') {
      systemTypeServerError.value = t(key);
    } else {
      toast.error(t(key));
    }
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UModal
    v-model:open="dialogOpen"
    :title="tracker ? t('trackers.dialogTitleEdit') : t('trackers.dialogTitleCreate')"
    :ui="{ content: 'sm:max-w-lg' }"
    :content="{ onOpenAutoFocus: focusNameField }"
    @update:open="(value: boolean) => !value && closeDialog()"
  >
    <template #body>
      <div data-testid="tracker-dialog" class="grid gap-3">
        <UForm
          :key="formKey"
          :validate="validate"
          :state="state"
          class="grid gap-3"
          @submit="onSave"
        >
          <!-- Optional fields say so in their hint; required ones carry aria-required only. -->
          <UFormField
            :label="t('trackers.nameLabel')"
            name="name"
            :error="nameServerError || undefined"
          >
            <UInput
              id="tracker-name"
              v-model="state.name"
              aria-required="true"
              :maxlength="TRACKER_NAME_MAX_LENGTH"
              class="w-full"
              data-testid="tracker-name-input"
            />
            <template v-if="nameServerError" #error>
              <span id="tracker-name-error" data-testid="tracker-name-error" role="alert">
                {{ nameServerError }}
              </span>
            </template>
          </UFormField>

          <UFormField
            :label="t('trackers.systemTypeLabel')"
            name="systemType"
            :error="systemTypeServerError || undefined"
          >
            <USelect
              id="tracker-system-type"
              v-model="state.systemType"
              :items="systemTypeItems"
              value-key="value"
              label-key="label"
              class="w-full"
              :ui="{ base: 'ps-11' }"
              data-testid="tracker-system-type-select"
            >
              <!-- The same OP/RM marks as the Tracker select in the Project dialog. -->
              <template #leading>
                <TrackerTypeMark :system-type="state.systemType" />
              </template>
              <template #item-leading="{ item }">
                <TrackerTypeMark :system-type="item.value" />
              </template>
            </USelect>
            <template v-if="systemTypeServerError" #error>
              <span
                id="tracker-system-type-error"
                data-testid="tracker-system-type-error"
                role="alert"
              >
                {{ systemTypeServerError }}
              </span>
            </template>
          </UFormField>

          <UFormField
            :label="t('trackers.baseUrlLabel')"
            name="baseUrl"
            :error="baseUrlServerError || undefined"
          >
            <UInput
              id="tracker-base-url"
              v-model="state.baseUrl"
              aria-required="true"
              :placeholder="t('trackers.baseUrlPlaceholder')"
              class="w-full"
              data-testid="tracker-base-url-input"
            />
            <template v-if="baseUrlServerError" #error>
              <span id="tracker-base-url-error" data-testid="tracker-base-url-error" role="alert">
                {{ baseUrlServerError }}
              </span>
            </template>
          </UFormField>

          <!-- The browser-only promise is help text, so it stays visible while typing. -->
          <UFormField
            :label="t('trackers.secretLabel')"
            :hint="t('common.optional')"
            :help="t('trackers.secretHelp')"
            :ui="{ help: 'mt-1' }"
            name="secret"
          >
            <UInput
              id="tracker-secret"
              v-model="secret"
              :type="secretVisible ? 'text' : 'password'"
              autocomplete="off"
              class="w-full"
              :ui="{ trailing: 'pe-1' }"
              data-testid="tracker-secret-input"
            >
              <!-- The same show/hide toggle as the sign-in password, to check a pasted key. -->
              <template #trailing>
                <UButton
                  color="neutral"
                  variant="link"
                  size="sm"
                  :icon="secretVisible ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                  :aria-label="t('trackers.showSecret')"
                  :aria-pressed="secretVisible"
                  aria-controls="tracker-secret"
                  data-testid="tracker-secret-visibility-toggle"
                  @click="secretVisible = !secretVisible"
                />
              </template>
            </UInput>
          </UFormField>

          <!--
            Its help is a visible line like the API key's, indented under the checkbox label and
            linked to the checkbox by the form field (aria-describedby). It keeps the fields' 12px
            gaps on both sides, the dialog's one step. Under a coarse pointer the checkbox keeps its
            44px target, but negative margins take back the target's padding, so the help stays 4px
            under the label and the block keeps those gaps.
          -->
          <UFormField
            name="directBrowserAccess"
            :help="t('trackers.directBrowserAccessHelp')"
            :ui="{ help: 'mt-1 ps-6' }"
          >
            <UCheckbox
              id="tracker-direct-browser-access"
              v-model="state.directBrowserAccess"
              :label="t('trackers.directBrowserAccessLabel')"
              :ui="{ root: 'pointer-coarse:-my-3' }"
              data-testid="tracker-direct-browser-access"
            />
          </UFormField>

          <UFormField
            :label="t('trackers.roundingRuleLabel')"
            :help="t('trackers.roundingRuleHelp')"
            :ui="FIELD_UI"
            name="roundingRule"
          >
            <USelect
              id="tracker-rounding-rule"
              v-model="state.roundingRule"
              :items="roundingRuleItems"
              value-key="value"
              label-key="label"
              class="w-full"
              data-testid="tracker-rounding-rule-select"
            />
          </UFormField>

          <FormDialogFooter
            :cancel-label="t('common.cancel')"
            :save-label="tracker ? t('common.save') : t('trackers.createButton')"
            :saving="saving"
            @cancel="closeDialog"
          />
        </UForm>
      </div>
    </template>
  </UModal>
</template>
