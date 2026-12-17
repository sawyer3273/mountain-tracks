<script setup>
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULE,
  isPasswordComplete,
  validatePassword,
  validatePasswordRepeat
} from '~/utils/authRules'

usePageSeo({
  title: 'Новый пароль — Mountain Tracks',
  description: 'Установка нового пароля Mountain Tracks по ссылке из письма.'
})

const route = useRoute()

// Токен приходит в ссылке из письма: /reset-password?token=<64 hex-символа>
const token = computed(() => (typeof route.query.token === 'string' ? route.query.token.trim() : ''))

const password = ref('')
const passwordRepeat = ref('')
const errorMessage = ref('')
const successMessage = ref('')
const isSubmitting = ref(false)

const passwordError = computed(() => validatePassword(password.value))
const passwordRepeatError = computed(() =>
  validatePasswordRepeat(password.value, passwordRepeat.value)
)

// Отправляем только когда пароль проходит проверку и оба ввода совпали
const canSubmit = computed(
  () =>
    Boolean(token.value) &&
    !isSubmitting.value &&
    isPasswordComplete(password.value) &&
    Boolean(passwordRepeat.value) &&
    !passwordError.value &&
    !passwordRepeatError.value
)

async function submit() {
  if (!canSubmit.value) return

  errorMessage.value = ''
  isSubmitting.value = true

  try {
    const response = await $fetch('/api/auth/reset-password', {
      method: 'POST',
      body: { token: token.value, password: password.value }
    })

    successMessage.value = response?.message || 'Пароль обновлён. Войдите с новым паролем.'
    // Пароль сохранён — форму убираем, повторно отправлять нечего
    password.value = ''
    passwordRepeat.value = ''
  } catch (error) {
    errorMessage.value = error?.data?.message || 'Не удалось сменить пароль, попробуйте ещё раз'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <AuthCard title="Новый пароль" subtitle="Задайте пароль, с которым будете входить">
    <p v-if="!token" class="auth-form__error" role="alert">
      В ссылке нет токена сброса. Запросите письмо заново.
    </p>

    <template v-else-if="successMessage">
      <p class="auth-form__message" role="status">{{ successMessage }}</p>
      <NuxtLink class="auth-form__link" to="/login">Войти →</NuxtLink>
    </template>

    <form v-else class="auth-form" novalidate @submit.prevent="submit">
      <label class="auth-form__field">
        <span class="auth-form__label">Новый пароль</span>
        <input
          v-model="password"
          class="auth-form__input"
          :class="{ 'auth-form__input--invalid': passwordError }"
          type="password"
          name="password"
          autocomplete="new-password"
          :minlength="PASSWORD_MIN_LENGTH"
          :maxlength="PASSWORD_MAX_LENGTH"
          :aria-invalid="Boolean(passwordError)"
          aria-describedby="password-rule"
          :disabled="isSubmitting"
        />
        <span id="password-rule" class="auth-form__rule">{{ PASSWORD_RULE }}</span>
        <span v-if="passwordError" class="auth-form__error" role="alert">{{ passwordError }}</span>
      </label>

      <label class="auth-form__field">
        <span class="auth-form__label">Повторите пароль</span>
        <input
          v-model="passwordRepeat"
          class="auth-form__input"
          :class="{ 'auth-form__input--invalid': passwordRepeatError }"
          type="password"
          name="password-repeat"
          autocomplete="new-password"
          :minlength="PASSWORD_MIN_LENGTH"
          :maxlength="PASSWORD_MAX_LENGTH"
          :aria-invalid="Boolean(passwordRepeatError)"
          :aria-describedby="passwordRepeatError ? 'password-repeat-error' : null"
          :disabled="isSubmitting"
        />
        <span
          v-if="passwordRepeatError"
          id="password-repeat-error"
          class="auth-form__error"
          role="alert"
        >
          {{ passwordRepeatError }}
        </span>
      </label>

      <p v-if="errorMessage" class="auth-form__error" role="alert">{{ errorMessage }}</p>

      <button class="auth-form__submit" type="submit" :disabled="!canSubmit">
        {{ isSubmitting ? 'Сохраняем…' : 'Сохранить пароль' }}
      </button>
    </form>

    <p class="auth-form__hint">
      После смены пароля все активные сессии закрываются: войти нужно заново.
    </p>

    <NuxtLink v-if="!token" class="auth-form__link" to="/forgot-password">
      Запросить новую ссылку
    </NuxtLink>
    <NuxtLink v-else-if="!successMessage" class="auth-form__link" to="/login">
      ← Ко входу
    </NuxtLink>
  </AuthCard>
</template>
