<script setup lang="ts">
import {
  DISPLAY_NAME_MAX_LENGTH,
  TIME_ZONES,
  type UpdateProfileDto,
} from '~~/shared/types/profile';

type AppLocale = 'en' | 'pl';

const { t, locale, setLocale } = useI18n();
usePageTitle(() => t('profile.title'));
const toast = useAppToast();
const { user } = useUserSession();
/** The email as its name and domain, so the phone's wrapping copy breaks before the "@" first. */
const emailParts = computed(() => {
  const email = user.value?.email ?? '';
  const at = email.lastIndexOf('@');
  return at > 0
    ? { name: email.slice(0, at), domain: email.slice(at) }
    : { name: email, domain: '' };
});
const { profile, save } = useProfile();

const storedDisplayName = computed(() => profile.value?.displayName ?? '');
const storedTimezone = computed(() => profile.value?.timezone ?? 'UTC');

const displayNameDraft = ref(storedDisplayName.value);
const timezone = ref(storedTimezone.value);

/**
 * Each option is its IANA id with today's UTC offset, e.g. "Europe/Warsaw (UTC+01:00)", so the
 * list says what a zone means without a lookup; filtering still matches the id.
 */
const now = new Date().toISOString();
const timezones = TIME_ZONES.map((zone) => ({ value: zone, label: timeZoneLabel(zone, now) }));
/**
 * Under touch the picker opens on its list, with the search unfocused, so the on-screen keyboard
 * comes up only when the user taps the search; a mouse keeps typing straight away.
 */
const coarsePointer = useCoarsePointer();
const timezoneSearch = computed(() => (coarsePointer.value ? { autofocus: false } : true));

const localeItems = computed(
  () =>
    [
      { label: t('locale.en'), value: 'en' },
      { label: t('locale.pl'), value: 'pl' },
    ] satisfies Array<{ label: string; value: AppLocale }>,
);

const selectedLocale = computed({
  get: (): AppLocale => (locale.value === 'pl' ? 'pl' : 'en'),
  set: (value: AppLocale) => {
    void setLocale(value);
  },
});

// PROTOTYPE (wayfinder #253): which Agent access variant renders.
const AGENT_ACCESS_VARIANTS = [
  { key: 'A', name: 'Settings row' },
  { key: 'B', name: 'Tool table' },
  { key: 'C', name: 'Status first' },
] as const;
const prototypeRoute = useRoute();
const agentAccessVariant = computed(() =>
  AGENT_ACCESS_VARIANTS.some((variant) => variant.key === prototypeRoute.query.variant)
    ? prototypeRoute.query.variant
    : 'A',
);

/** Latest-write-wins: only the most recent PATCH may revert its control or toast. */
let patchGeneration = 0;

/** Saves silently; on failure the newest request toasts and runs `revert`. */
async function persist(update: UpdateProfileDto, revert: () => void) {
  const generation = ++patchGeneration;
  try {
    await save(update);
  } catch (err) {
    if (generation !== patchGeneration) return;
    revert();
    toast.error(t(extractCaughtMessageKey(err, 'profile.saveError')));
  }
}

/** Blur/Enter commit: blank or unchanged values revert without a request. */
function commitDisplayName() {
  const next = displayNameDraft.value.trim();
  if (!next || next === storedDisplayName.value) {
    displayNameDraft.value = storedDisplayName.value;
    return;
  }
  displayNameDraft.value = next;
  void persist({ displayName: next }, () => {
    displayNameDraft.value = storedDisplayName.value;
  });
}

function cancelDisplayName() {
  displayNameDraft.value = storedDisplayName.value;
}

function onTimezoneChange(value: string | undefined) {
  if (!value || value === storedTimezone.value) return;
  timezone.value = value;
  void persist({ timezone: value }, () => {
    timezone.value = storedTimezone.value;
  });
}
</script>

<template>
  <!-- The shared header (the title, the page's one autosave note as its subtitle) and the same 24px
       gap to the content as every page. Each section is a row: its title and a short description
       in a narrow column on the left, the title level with the card's first label (the card's 24px
       padding less the taller heading line), its fields in a card on the right, capped at about
       400px of field width on the desktop and running to the page's gutter on a tablet (stacked
       on narrow screens). -->
  <div data-testid="page-profile" class="space-y-6">
    <PageHeader :title="t('profile.title')">
      <template #subtitle>
        <p class="m-0 text-sm text-muted max-sm:text-balance" data-testid="profile-changes-note">
          {{ t('profile.changesNote') }}
        </p>
      </template>
    </PageHeader>

    <div class="grid gap-6">
      <section
        class="grid gap-x-10 gap-y-4 md:grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[13rem_minmax(0,28rem)]"
        aria-labelledby="profile-account-heading"
      >
        <div class="grid content-start gap-1 md:pt-5.5">
          <h2 id="profile-account-heading" class="m-0 text-base font-semibold text-highlighted">
            {{ t('profile.account') }}
          </h2>
          <p class="m-0 text-sm text-pretty text-muted max-sm:text-balance">
            {{ t('profile.accountDescription') }}
          </p>
        </div>
        <UCard :ui="{ body: 'grid gap-5 p-6 max-sm:p-4 sm:p-6' }">
          <UFormField
            :label="t('profile.displayName')"
            name="displayName"
            data-testid="profile-display-name-field"
          >
            <UInput
              id="profile-display-name"
              v-model="displayNameDraft"
              :maxlength="DISPLAY_NAME_MAX_LENGTH"
              autocomplete="name"
              class="w-full"
              data-testid="profile-display-name"
              @blur="commitDisplayName"
              @keydown.enter="commitDisplayName"
              @keydown.esc.prevent="cancelDisplayName"
            />
          </UFormField>

          <UFormField :label="t('profile.email')" name="email" data-testid="profile-email-field">
            <UInput
              id="profile-email"
              :model-value="user?.email ?? ''"
              readonly
              variant="soft"
              trailing-icon="i-lucide-lock"
              class="w-full max-sm:hidden"
              :ui="{ base: 'text-muted cursor-default', trailingIcon: 'size-4 text-dimmed' }"
              data-testid="profile-email"
            />
            <!-- On a phone a field cannot wrap, so the address shows whole in a copy of the quiet
                 box that grows a line: it breaks at the "@", then anywhere in a part too long for
                 a line, the lock in its own slot at the end of the first line. -->
            <div
              role="textbox"
              aria-readonly="true"
              tabindex="0"
              :aria-label="t('profile.email')"
              class="hidden w-full cursor-default items-start gap-1.5 rounded-lg bg-elevated/50 px-2.5 py-1.5 text-base/5 text-muted outline-primary/25 focus:bg-elevated focus-visible:outline-3 max-sm:flex pointer-coarse:py-3"
              data-testid="profile-email-wrapped"
            >
              <span class="min-w-0 flex-1 wrap-anywhere">
                <span>{{ emailParts.name }}</span>
                <wbr />
                <span>{{ emailParts.domain }}</span>
              </span>
              <UIcon
                name="i-lucide-lock"
                class="mt-0.5 size-4 shrink-0 text-dimmed"
                aria-hidden="true"
              />
            </div>
          </UFormField>
        </UCard>
      </section>

      <section
        class="grid gap-x-10 gap-y-4 md:grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[13rem_minmax(0,28rem)]"
        aria-labelledby="profile-preferences-heading"
      >
        <div class="grid content-start gap-1 md:pt-5.5">
          <h2 id="profile-preferences-heading" class="m-0 text-base font-semibold text-highlighted">
            {{ t('profile.preferences') }}
          </h2>
          <p class="m-0 text-sm text-pretty text-muted max-sm:text-balance">
            {{ t('profile.preferencesDescription') }}
          </p>
        </div>
        <UCard :ui="{ body: 'grid gap-5 p-6 max-sm:p-4 sm:p-6' }">
          <UFormField
            :label="t('profile.timezone')"
            :help="t('profile.timezoneHelp')"
            name="timezone"
            data-testid="profile-timezone-field"
          >
            <USelectMenu
              id="profile-timezone"
              :model-value="timezone"
              :items="timezones"
              value-key="value"
              label-key="label"
              searchable
              :search-input="timezoneSearch"
              class="w-full"
              data-testid="profile-timezone"
              @update:model-value="onTimezoneChange"
            />
          </UFormField>

          <UFormField
            :label="t('profile.language')"
            :help="t('profile.languageHint')"
            name="language"
            data-testid="profile-language-field"
          >
            <USelect
              id="profile-language"
              v-model="selectedLocale"
              :items="localeItems"
              value-key="value"
              label-key="label"
              class="w-full"
              data-testid="profile-language"
            />
          </UFormField>
        </UCard>
      </section>

      <!-- PROTOTYPE (wayfinder #253): Agent access variants, switched by ?variant=. -->
      <PrototypeAgentAccessA v-if="agentAccessVariant === 'A'" />
      <PrototypeAgentAccessB v-else-if="agentAccessVariant === 'B'" />
      <PrototypeAgentAccessC v-else />
    </div>
    <PrototypeSwitcher :variants="AGENT_ACCESS_VARIANTS" />
  </div>
</template>
