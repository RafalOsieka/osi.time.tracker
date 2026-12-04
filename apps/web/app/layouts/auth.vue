<script setup lang="ts">
const { t } = useI18n();
</script>

<template>
  <!-- On a phone the card sits on the signed-in pages' 16px gutter. -->
  <div class="grid min-h-dvh place-items-center bg-(--app-canvas) p-6 max-sm:px-4">
    <!-- The intro sits 24px above the card, so the two read as one unit. -->
    <section class="grid w-full max-w-sm gap-6">
      <div class="grid justify-items-center gap-1.5 text-center">
        <h1
          class="m-0 grid justify-items-center gap-3 text-xl font-semibold tracking-tight text-highlighted"
        >
          <BrandMark class="size-10" />
          <span>{{ t('layout.title') }}</span>
        </h1>
        <p class="m-0 text-sm text-muted">{{ t('auth.subtitle') }}</p>
      </div>
      <slot />
    </section>
  </div>
</template>
