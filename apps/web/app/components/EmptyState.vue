<script setup lang="ts">
/**
 * The one empty-state pattern: a card with a primary icon chip, a title, one line of help and a
 * single primary action. Used when a page has nothing to list yet (never-tracked Timer view
 * or Dashboard, no Projects, no Trackers), in place of the page's content.
 */
const {
  icon,
  title,
  message,
  ctaLabel,
  ctaIcon = 'i-lucide-plus',
  testid,
} = defineProps<{
  icon: string;
  title: string;
  message: string;
  ctaLabel: string;
  ctaIcon?: string;
  testid: string;
}>();

const emit = defineEmits<{ create: [] }>();
</script>

<template>
  <UCard :data-testid="testid" :ui="{ body: 'sm:p-12 p-8' }">
    <div class="mx-auto flex max-w-sm flex-col items-center text-center">
      <span
        class="mb-4 flex size-12 items-center justify-center rounded-md bg-wash text-primary"
        aria-hidden="true"
      >
        <UIcon :name="icon" class="size-6" />
      </span>
      <h2 class="m-0 text-base font-semibold text-highlighted">{{ title }}</h2>
      <!-- A line break in the message keeps each sentence on its own line. On a phone a sentence
           fills the line and only avoids an orphan, rather than balancing into two halves. -->
      <p class="mt-1.5 mb-5 text-sm text-balance whitespace-pre-line text-muted max-sm:text-pretty">
        {{ message }}
      </p>
      <UButton
        :label="ctaLabel"
        :icon="ctaIcon"
        :class="TOUCH_PILL_CLASS"
        data-testid="empty-state-cta"
        @click="emit('create')"
      />
    </div>
  </UCard>
</template>
