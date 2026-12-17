<script setup>
import { WEIGHT_INVALID_MESSAGE, parseWeightKg } from '#shared/utils/profile'
import { normalizeEmail, validateEmail } from '~/utils/authRules'

usePageSeo({
  title: 'Профиль — Mountain Tracks',
  description: 'Профиль Mountain Tracks: email для восстановления пароля и вес для оценки сожжённых калорий.'
})

// Ключ кэша общий с AuthBar и страницей входа: после сохранения обновляем те же данные
const { data, refresh } = await useFetch('/api/auth/me', { key: 'auth-session' })

const user = computed(() => data.value?.user ?? null)

// Email необязателен, но без него не работает сброс пароля
const email = ref(user.value?.email ?? '')
const errorMessage = ref('')
const successMessage = ref('')
const isSubmitting = ref(false)

const emailError = computed(() => (email.value.trim() ? validateEmail(email.value) : ''))

// Вес нужен только для оценки калорий: пустое поле — «вес не указан»
function weightText(value) {
  return Number.isFinite(value) ? String(value) : ''
}

const weight = ref(weightText(user.value?.weightKg))
const weightError = ref('')
const weightSaveError = ref('')
const weightMessage = ref('')
const isSavingWeight = ref(false)

const weightInputError = computed(() => {
  if (weightError.value) return weightError.value

  return Number.isNaN(parseWeightKg(weight.value)) ? WEIGHT_INVALID_MESSAGE : ''
})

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

async function saveWeight() {
  if (isSavingWeight.value) return

  weightSaveError.value = ''
  weightMessage.value = ''

  const value = parseWeightKg(weight.value)

  if (Number.isNaN(value)) {
    weightError.value = WEIGHT_INVALID_MESSAGE
    return
  }

  weightError.value = ''
  isSavingWeight.value = true

  try {
    const response = await $fetch('/api/profile/weight', {
      method: 'PUT',
      body: { weightKg: value }
    })

    await refresh()
    weight.value = weightText(response?.user?.weightKg)
    weightMessage.value =
      value === null
        ? 'Вес убран — калории в карточках треков больше не показываются'
        : 'Вес сохранён — калории в карточках треков считаются по нему'
  } catch (error) {
    weightSaveError.value = error?.data?.message || 'Не удалось сохранить вес, попробуйте ещё раз'
  } finally {
    isSavingWeight.value = false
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

      <form class="auth-form auth-form--spaced" novalidate @submit.prevent="saveWeight">
        <label class="auth-form__field">
          <span class="auth-form__label">Вес, кг</span>
          <input
            v-model="weight"
            class="auth-form__input"
            :class="{ 'auth-form__input--invalid': weightInputError }"
            type="number"
            name="weight"
            inputmode="decimal"
            min="30"
            max="250"
            step="1"
            placeholder="не указан"
            :aria-invalid="Boolean(weightInputError)"
            :aria-describedby="weightInputError ? 'profile-weight-error' : 'profile-weight-rule'"
            :disabled="isSavingWeight"
          />
          <span v-if="weightInputError" id="profile-weight-error" class="auth-form__error" role="alert">
            {{ weightInputError }}
          </span>
          <span v-else id="profile-weight-rule" class="auth-form__rule">
            Необязательно: от 30 до 250 кг
          </span>
        </label>

        <p v-if="weightSaveError" class="auth-form__error" role="alert">{{ weightSaveError }}</p>
        <p v-if="weightMessage" class="auth-form__message" role="status">{{ weightMessage }}</p>

        <button class="auth-form__submit" type="submit" :disabled="isSavingWeight">
          {{ isSavingWeight ? 'Сохраняем…' : 'Сохранить вес' }}
        </button>
      </form>

      <p class="auth-form__hint">
        Вес нужен только для оценки сожжённых калорий в карточке трека (формула ACSM).
        Другим пользователям он не виден. Без веса вместо калорий будет ссылка на эту страницу.
      </p>
    </template>
  </AuthCard>
</template>

<style scoped>
/* Вторая форма страницы — вес для оценки калорий: отделяем её от формы email */
.auth-form--spaced {
  margin-top: 18px;
  padding-top: 18px;
  border-top: 1px solid #e2e8f0;
}
</style>

