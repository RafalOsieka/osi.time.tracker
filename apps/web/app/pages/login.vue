<script setup lang="ts">
import type { FormErrorEvent, FormSubmitEvent } from '@nuxt/ui';
import type { LoginDto } from '../../shared/types/auth';

definePageMeta({ layout: 'auth', public: true });

const { t } = useI18n();
usePageTitle(() => t('auth.pageTitle'));
const { login } = useAuth();
const route = useRoute();

const state = reactive<LoginDto>({ email: '', password: '' });
const error = ref('');
const pending = ref(false);
const clientErrorKey = ref('');
/** Whether the password shows as plain text (the trailing eye toggle). */
const passwordVisible = ref(false);

async function onSubmit(event: FormSubmitEvent<LoginDto>) {
  error.value = '';
  clientErrorKey.value = '';
  pending.value = true;
  try {
    await login({ email: event.data.email, password: event.data.password });
    const target = sanitizeRedirect(route.query.redirect);
    await navigateTo(target);
  } catch (err) {
    error.value = t(extractCaughtMessageKey(err, 'auth.loginFailed'));
  } finally {
    pending.value = false;
  }
}

function onError(event: FormErrorEvent) {
  const first = event.errors[0]?.message;
  clientErrorKey.value = first ?? '';
}

const showError = computed(() => Boolean(error.value || clientErrorKey.value));
const errorText = computed(
  () => error.value || (clientErrorKey.value ? t(clientErrorKey.value) : ''),
);
</script>

<template>
  <!-- The shared card (18px corners, hairline, faint shadow); the auth page alone takes its fields
       and button a size up, with a little more room above the button than between the fields. -->
  <UCard data-testid="login-card" :ui="{ body: 'p-6 sm:p-7' }">
    <UForm
      :schema="loginSchema"
      :state="state"
      class="grid gap-5"
      data-testid="login-form"
      @submit="onSubmit"
      @error="onError"
    >
      <UFormField
        :label="t('auth.emailLabel')"
        name="email"
        :ui="{ error: 'sr-only', container: 'mt-2' }"
      >
        <UInput
          id="email"
          v-model="state.email"
          type="email"
          autocomplete="email"
          size="lg"
          class="w-full"
          data-testid="email"
          :aria-invalid="showError || undefined"
          :aria-describedby="showError ? 'login-error' : undefined"
        />
      </UFormField>

      <UFormField
        :label="t('auth.passwordLabel')"
        name="password"
        :ui="{ error: 'sr-only', container: 'mt-2' }"
      >
        <UInput
          id="password"
          v-model="state.password"
          :type="passwordVisible ? 'text' : 'password'"
          autocomplete="current-password"
          size="lg"
          class="w-full"
          :ui="{ trailing: 'pe-1 pointer-coarse:pe-0', base: 'pointer-coarse:pe-11' }"
          data-testid="password"
          :aria-invalid="showError || undefined"
          :aria-describedby="showError ? 'login-error' : undefined"
        >
          <!-- Under a coarse pointer the eye is a 44px square the text never runs under. -->
          <template #trailing>
            <UButton
              color="neutral"
              variant="link"
              size="sm"
              :icon="passwordVisible ? 'i-lucide-eye-off' : 'i-lucide-eye'"
              class="pointer-coarse:size-11 pointer-coarse:justify-center"
              :aria-label="t('auth.showPassword')"
              :aria-pressed="passwordVisible"
              aria-controls="password"
              data-testid="password-visibility-toggle"
              @click="passwordVisible = !passwordVisible"
            />
          </template>
        </UInput>
      </UFormField>

      <UButton
        type="submit"
        block
        size="lg"
        class="mt-3"
        data-testid="login-button"
        :label="t('auth.loginButton')"
        :loading="pending"
      />

      <p
        v-if="showError"
        id="login-error"
        role="alert"
        data-testid="login-error"
        class="text-error text-sm"
      >
        {{ errorText }}
      </p>
    </UForm>
  </UCard>
</template>
