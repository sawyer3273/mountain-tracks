<script setup>
import { normalizeEmail, validateEmail } from '~/utils/authRules'

useSeoMeta({ title: 'Профиль — Mountain Tracks' })

// Ключ кэша общий с AuthBar и страницей входа: после сохранения обновляем те же данные
const { data, refresh } = await useFetch('/api/auth/me', { key: 'auth-session' })

const user = computed(() => data.value?.user ?? null)

// Email необязателен, но без него не работает сброс пароля
const email = ref(user.value?.email ?? '')
const errorMessage = ref('')
const successMessage = ref('')
const isSubmitting = ref(false)

const emailError = computed(() => (email.value.trim() ? validateEmail(email.value) : ''))

async function save() {
  if (isSubmitting.value) return

  errorMessage.value = ''
  successMessage.value = ''

  if (!email.value.trim()) {
    errorMessage.value = 'Укажите email'
    return
  }

  if (emailError.value) {
    errorMessage.value = emailError.value
    return
  }

  isSubmitting.value = true

  try {
    const response = await $fetch('/api/profile/email', {
      method: 'PUT',
      body: { email: normalizeEmail(email.value) }
    })

    await refresh()
    // Показываем адрес так, как он сохранён на сервере (в нижнем регистре)
    email.value = response?.user?.email ?? normalizeEmail(email.value)
    successMessage.value = 'Email сохранён — теперь пароль можно восстановить по почте'
  } catch (error) {
    errorMessage.value = error?.data?.message || 'Не удалось сохранить email, попробуйте ещё раз'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <AuthCard title="Профиль" :subtitle="user ? `Аккаунт: ${user.username}` : ''">
    <p v-if="!user" class="auth-form__error" role="alert">
      Нужно войти, чтобы указать email.
    </p>
    <NuxtLink v-if="!user" class="auth-form__link" to="/login">Войти →</NuxtLink>

    <template v-else>
      <form class="auth-form" novalidate @submit.prevent="save">
        <label class="auth-form__field">
          <span class="auth-form__label">Email</span>
          <input
            v-model="email"
            class="auth-form__input"
            :class="{ 'auth-form__input--invalid': emailError }"
            type="email"
            name="email"
            autocomplete="email"
            inputmode="email"
            maxlength="254"
            spellcheck="false"
            :aria-invalid="Boolean(emailError)"
            :aria-describedby="emailError ? 'profile-email-error' : null"
            :disabled="isSubmitting"
          />
          <span v-if="emailError" id="profile-email-error" class="auth-form__error" role="alert">
            {{ emailError }}
          </span>
        </label>

        <p v-if="errorMessage" class="auth-form__error" role="alert">{{ errorMessage }}</p>
        <p v-if="successMessage" class="auth-form__message" role="status">{{ successMessage }}</p>

        <button class="auth-form__submit" type="submit" :disabled="isSubmitting">
          {{ isSubmitting ? 'Сохраняем…' : 'Сохранить email' }}
        </button>
      </form>

      <p class="auth-form__hint">
        Email нужен только для восстановления пароля: на него придёт ссылка для сброса.
        Адрес хранится в нижнем регистре и не виден другим пользователям.
      </p>
    </template>
  </AuthCard>
</template>
