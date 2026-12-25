<script setup lang="ts">
import { computed } from 'vue';
import UButton from '@nuxt/ui/components/Button.vue';
import UCard from '@nuxt/ui/components/Card.vue';
import UIcon from '@nuxt/ui/components/Icon.vue';
import ULink from '@nuxt/ui/components/Link.vue';
import { displayUrl } from '../approvals/display.js';
import { useExtensionI18n } from '../composables/use-extension-i18n.js';
import { openWebsite } from './open-website.js';
import { ADDRESS_LINK_CLASS } from './recipes.js';
import type { SetupStep } from './open-setup.js';

/**
 * Onboarding steps shown by the popup and the setup page until a time tracker app and a tracker
 * are approved: a card in the popup, a section titled on the canvas on the setup page. The current
 * step carries its own action: in the popup it opens the setup page on that step (or, on an
 * unapproved OSI tab, approves that tab's address, which then titles the step); on the setup page
 * the step itself moves focus to its form. In the popup a done website step names the approved
 * address (the setup page lists it right under the checklist). The OSI-side setting is a muted
 * note in the tracker step, its quoted label highlighted while that step is current: the extension
 * cannot observe it.
 */
const {
  websiteDone,
  trackerDone,
  mode,
  website = null,
  offer = null,
} = defineProps<{
  websiteDone: boolean;
  trackerDone: boolean;
  mode: 'popup' | 'setup';
  /** The first approved website, named in the popup's done website step. */
  website?: string | null;
  /** The popup's unapproved OSI tab, offered as the website step's action. */
  offer?: string | null;
}>();

const emit = defineEmits<{ act: [step: SetupStep] }>();

type StepState = 'done' | 'current' | 'todo';

const { t } = useExtensionI18n();
/** Step titles name what each step concerns; the popup keeps the verb for its button. */
function websiteLabel(): string {
  if (websiteDone) {
    return 'app.checklistWebsiteDone';
  }
  return mode === 'setup' ? 'app.checklistWebsite' : 'app.checklistStepWebsite';
}

/** The website step's help: with an offer it also says what the address is, on two lines. */
const websiteHelp = computed(() =>
  offer ? 'app.checklistOfferHelp' : 'app.checklistWebsiteActionHelp',
);

const steps = computed(() => {
  const websiteState: StepState = websiteDone ? 'done' : 'current';
  const tracker: StepState = trackerDone ? 'done' : websiteDone ? 'current' : 'todo';
  return [
    {
      id: 'website',
      labelKey: websiteLabel(),
      actionKey: 'app.checklistWebsiteAction',
      state: websiteState,
    },
    {
      id: 'tracker',
      labelKey:
        mode === 'setup'
          ? 'app.checklistTracker'
          : websiteDone
            ? 'app.checklistStepTracker'
            : 'app.checklistStepTrackerFirst',
      actionKey: 'app.checklistTrackerAction',
      state: tracker,
    },
  ] as const satisfies ReadonlyArray<{
    id: SetupStep;
    labelKey: string;
    actionKey: string;
    state: StepState;
  }>;
});

/**
 * The OSI-side note split around the setting's label, so the label can stand out. Once the tracker
 * step is current the note follows its action, so it says "then".
 */
function directNote(state: StepState) {
  const marker = '\u0000';
  const key = state === 'current' ? 'app.checklistDirectCurrent' : 'app.checklistDirect';
  const [before = '', after = ''] = t.value(key, { label: marker }).split(marker);
  return { before, label: t.value('app.checklistDirectSetting'), after };
}

/** Every marker is one outlined ring: emerald while current, stone otherwise. */
const markers = {
  done: 'bg-default text-success ring-1 ring-accented ring-inset',
  current: 'bg-default text-primary ring-1 ring-primary ring-inset',
  todo: 'bg-default text-muted ring-1 ring-accented ring-inset',
} as const satisfies Record<StepState, string>;

const labelClasses = {
  done: 'text-toned',
  current: 'font-medium text-highlighted',
  todo: 'text-muted',
} as const satisfies Record<StepState, string>;

const stateKeys = {
  done: 'app.checklistDone',
  current: 'app.checklistCurrent',
  todo: 'app.checklistTodo',
} as const satisfies Record<StepState, string>;
</script>

<template>
  <section
    aria-labelledby="setup-checklist-title"
    data-testid="setup-checklist"
    class="flex flex-col"
  >
    <template v-if="mode === 'setup'">
      <h2 id="setup-checklist-title" class="text-base font-semibold text-highlighted">
        {{ t('app.checklistSetupTitle') }}
      </h2>
      <p class="mt-1 text-sm text-muted">{{ t('app.checklistSetupHelp') }}</p>
    </template>
    <UCard
      :class="mode === 'setup' ? 'mt-3' : undefined"
      :ui="mode === 'popup' ? { body: 'flex flex-col gap-4' } : { body: 'sm:py-5' }"
    >
      <div v-if="mode === 'popup'" class="flex flex-col gap-1">
        <h2 id="setup-checklist-title" class="text-base font-semibold text-highlighted">
          {{ t('app.checklistTitle') }}
        </h2>
        <p class="text-caption text-wrap text-muted">{{ t('app.purpose') }}</p>
      </div>

      <ol class="flex flex-col" :class="mode === 'popup' ? 'gap-3' : 'gap-2.5'">
        <li
          v-for="(step, index) in steps"
          :key="step.id"
          class="flex items-start gap-3"
          :data-testid="`checklist-${step.id}`"
          :data-state="step.state"
          :aria-current="step.state === 'current' ? 'step' : undefined"
        >
          <span
            class="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums"
            :class="markers[step.state]"
            aria-hidden="true"
          >
            <UIcon v-if="step.state === 'done'" name="i-lucide-check" class="size-3.5" />
            <template v-else>{{ index + 1 }}</template>
          </span>
          <div class="flex min-w-0 flex-col items-start gap-0.5 pt-0.5">
            <span class="sr-only">{{ t(stateKeys[step.state]) }}:</span>
            <!-- On the setup page the current step is a link that jumps to its form. -->
            <UButton
              v-if="mode === 'setup' && step.state === 'current'"
              variant="link"
              color="neutral"
              class="-my-0.5 rounded-sm p-0 text-sm font-medium text-highlighted hover:text-highlighted hover:underline focus-visible:underline"
              trailing-icon="i-lucide-arrow-down"
              :label="t(step.labelKey)"
              :data-testid="`checklist-action-${step.id}`"
              @click="emit('act', step.id)"
            />
            <!-- The popup's offer: the open tab's address titles the website step. -->
            <p
              v-else-if="mode === 'popup' && step.id === 'website' && offer && !websiteDone"
              class="max-w-full truncate text-sm font-semibold text-highlighted"
              data-testid="current-website-host"
            >
              {{ displayUrl(offer) }}
            </p>
            <span v-else :class="labelClasses[step.state]">
              {{ t(step.labelKey) }}
              <span
                v-if="mode === 'popup' && step.id === 'website' && step.state === 'done' && website"
                class="block"
              >
                <ULink
                  :to="website"
                  :class="ADDRESS_LINK_CLASS"
                  data-testid="checklist-website-link"
                  @click.prevent="openWebsite(website)"
                >
                  <span class="truncate">{{ displayUrl(website) }}</span>
                  <UIcon
                    name="i-lucide-arrow-up-right"
                    class="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                </ULink>
              </span>
            </span>

            <!-- The popup's step action hands over to the setup page, and says so. -->
            <template v-if="mode === 'popup' && step.state === 'current'">
              <!-- A line break in the caption starts a new line of the same paragraph. -->
              <p class="text-caption whitespace-pre-line text-wrap text-muted">
                {{ t(step.id === 'tracker' ? 'app.checklistActionHelp' : websiteHelp) }}
              </p>
              <UButton
                v-if="step.id === 'website' && offer"
                class="mt-1.5"
                trailing-icon="i-lucide-arrow-up-right"
                data-testid="current-website-offer"
                :label="t('app.checklistOfferAction')"
                :aria-label="`${t('app.checklistOfferAction')} ${displayUrl(offer)}`"
                @click="emit('act', 'website')"
              />
              <UButton
                v-else
                class="mt-1.5"
                trailing-icon="i-lucide-arrow-up-right"
                :label="t(step.actionKey)"
                :data-testid="`checklist-action-${step.id}`"
                @click="emit('act', step.id)"
              />
            </template>
            <!-- On the setup page the form is right below, so the current tracker step only says
              what to have ready, as the popup does. -->
            <p
              v-else-if="step.id === 'tracker' && step.state === 'current'"
              class="text-caption text-muted"
            >
              {{ t('app.checklistActionHelp') }}
            </p>
            <!-- What to do in OSI itself, which the extension cannot observe: under the title, or
              12 px under the popup's step action. -->
            <p
              v-if="step.id === 'tracker'"
              class="text-caption text-wrap text-muted"
              :class="{ 'mt-2.5': mode === 'popup' && step.state === 'current' }"
              data-testid="checklist-direct"
              data-state="info"
            >
              <span v-text="directNote(step.state).before" />
              <span
                :class="{ 'text-highlighted': step.state === 'current' }"
                v-text="directNote(step.state).label"
              />
              <span v-text="directNote(step.state).after" />
            </p>
          </div>
        </li>
      </ol>
    </UCard>
  </section>
</template>
