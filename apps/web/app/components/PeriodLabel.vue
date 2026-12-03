<!--
  The current period between a PeriodStepper's arrows, when it is plain text, in medium weight. It
  matches the day stepper's calendar button on Remote sync (same icon, type and padding), so every
  stepper's middle reads alike.
-->
<template>
  <span
    class="inline-flex h-8 min-w-44 items-center justify-center gap-1.5 px-2.5 text-sm font-medium text-highlighted tabular-nums"
  >
    <UIcon name="i-lucide-calendar" class="size-5 shrink-0 text-muted" aria-hidden="true" />
    <slot />
  </span>
</template>
