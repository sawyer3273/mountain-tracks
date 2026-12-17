<script setup>
import { normalizeEmail, validateEmail } from '~/utils/authRules'

usePageSeo({
  title: 'Сброс пароля — Mountain Tracks',
  description: 'Восстановление пароля Mountain Tracks: письмо со ссылкой на сброс придёт на email аккаунта.'
})

const email = ref('')
const errorMessage = ref('')
const successMessage = ref('')
const isSubmitting = ref(false)

// Ошибку формата показываем сразу при вводе; пустое поле проверяем при отправке
const emailError = computed(() => (email.value.trim() ? validateEmail(email.value) : ''))

async function submit() {
  if (isSubmitting.value) return

  errorMessage.value = ''
  successMessage.value = ''

  if (!email.value.trim()) {
    errorMessage.value = 'Укажите email, на который зарегистрирован аккаунт'
    return
  }

  if (emailError.value) {
    errorMessage.value = emailError.value
    return
  }

  isSubmitting.value = true

  try {
    const response = await $fetch('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: normalizeEmail(email.value) }
    })

    // Текст одинаковый для любого адреса: сервер не выдаёт, есть ли такой аккаунт
    successMessage.value = response?.message || 'Если адрес зарегистрирован, письмо отправлено'
  } catch (error) {
    errorMessage.value =
      error?.data?.message || 'Не удалось отправить запрос, попробуйте ещё раз'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <AuthCard
    title="Сброс пароля"
    subtitle="Пришлём ссылку для смены пароля на указанный email"
  >
    <form class="auth-form" novalidate @submit.prevent="submit">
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
          :aria-describedby="emailError ? 'email-error' : null"
          :disabled="isSubmitting"
        />
        <span v-if="emailError" id="email-error" class="auth-form__error" role="alert">
          {{ emailError }}
        </span>
      </label>

      <p v-if="errorMessage" class="auth-form__error" role="alert">{{ errorMessage }}</p>
      <p v-if="successMessage" class="auth-form__message" role="status">{{ successMessage }}</p>

      <button class="auth-form__submit" type="submit" :disabled="isSubmitting">
        {{ isSubmitting ? 'Отправляем…' : 'Отправить ссылку' }}
      </button>
    </form>

    <p class="auth-form__hint">
      Ссылка из письма действует 30 минут. Письмо отправляем только на зарегистрированный адрес.
    </p>

    <NuxtLink class="auth-form__link" to="/login">← Ко входу</NuxtLink>
  </AuthCard>
</template>
