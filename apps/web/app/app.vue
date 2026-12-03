<script setup lang="ts">
import * as locales from '@nuxt/ui/locale';

const { t, locale } = useI18n();

const uiLocale = computed(() => locales[locale.value] ?? locales.en);

function documentTitle(pageTitle?: string) {
  const brand = t('layout.title');
  const page = pageTitle?.trim();
  return page ? `${page} | ${brand}` : brand;
}

useHead({
  htmlAttrs: {
    lang: locale,
    dir: computed(() => uiLocale.value.dir),
  },
  // The ICO keeps `sizes="32x32"`, so Chromium prefers the SVG (without it, Chrome shows the ICO).
  link: [
    { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico', sizes: '32x32' },
    { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
  ],
  titleTemplate: documentTitle,
});
</script>

<template>
  <UApp :locale="uiLocale">
    <NuxtLoadingIndicator color="var(--ui-primary)" />
    <NuxtRouteAnnouncer />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
