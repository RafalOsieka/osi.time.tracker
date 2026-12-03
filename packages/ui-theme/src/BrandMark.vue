<script setup lang="ts">
/**
 * The brand mark in `currentColor` (the theme's primary, in dark mode the solid button's deeper
 * green), sized by the caller's `size-*` class.
 * With a `label` it is an image of that name; without one it is decoration beside a visible name.
 * Geometry matches `apps/web/app/assets/icons/app-mark.svg`. The mark is stateless by contract:
 * it never signals a running timer.
 */
const { label = undefined } = defineProps<{ label?: string }>();
</script>

<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="currentColor"
    class="shrink-0 text-primary dark:text-brand-dark"
    data-testid="app-brand-mark"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : true"
  >
    <g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      <path d="M15.6 21.5H12A9.5 9.5 0 1 1 21.5 12" stroke-width="2" />
      <path d="M8.5 9.3H15.5" stroke-width="2.6" />
    </g>
    <path
      d="M10.7 9.3H13.3L12.4 16.9H11.6Z"
      stroke="currentColor"
      stroke-width="0.4"
      stroke-linejoin="round"
    />
  </svg>
</template>
