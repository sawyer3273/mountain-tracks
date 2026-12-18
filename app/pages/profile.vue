<script setup>
import { WEIGHT_INVALID_MESSAGE, parseWeightKg } from '#shared/utils/profile'
import { normalizeEmail, validateEmail } from '~/utils/authRules'

usePageSeo({
  title: 'Профиль — Трекаем.ру',
  description: 'Профиль Трекаем.ру: email для восстановления пароля и вес для оценки сожжённых калорий.'
})

// Ключ кэша общий с AuthBar и страницей входа: после сохранения обновляем те же данные
const { data, refresh } = await useFetch('/api/auth/me', { key: 'auth-session' })

const user = computed(() => data.value?.user ?? null)

// Входящие заявки на участие в моих треках: та же очередь, что и счётчик в шапке
const {
  requests: joinRequests,
  isLoading: isJoinLoading,
  errorMessage: joinError,
  loadJoinRequests,
  decideJoinRequest
} = useJoinRequests()
const joinBusyKey = ref('')
const joinActionError = ref('')

watch(
  user,
  (value) => {
    joinActionError.value = ''

    if (value) loadJoinRequests(true)
  },
  { immediate: true }
)

async function decideJoin(request, decision) {
  joinBusyKey.value = `${decision}:${request.trackId}:${request.userId}`
  joinActionError.value = ''

  try {
    await decideJoinRequest(request.trackId, request.userId, decision)
  } catch (error) {
    joinActionError.value =
      error?.data?.message || 'Не удалось обработать заявку, попробуйте ещё раз'
  } finally {
    joinBusyKey.value = ''
  }
}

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
  <AuthCard
    title="Профиль"
    :subtitle="user ? `Аккаунт: ${user.username}` : ''"
    with-header
    :with-aside="Boolean(user)"
  >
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

    <template #aside>
      <section v-if="user" class="profile-requests" aria-labelledby="profile-requests-title">
        <h2 id="profile-requests-title" class="profile-requests__title">
          Заявки на участие
          <template v-if="joinRequests.length"> ({{ joinRequests.length }})</template>
        </h2>

        <p v-if="isJoinLoading && !joinRequests.length" class="profile-requests__hint">
          Загружаем заявки…
        </p>
        <p v-else-if="joinError" class="auth-form__error" role="alert">{{ joinError }}</p>
        <p v-else-if="!joinRequests.length" class="profile-requests__hint">
          Новых заявок нет.
        </p>

        <ul v-else class="profile-requests__list">
          <li
            v-for="request in joinRequests"
            :key="`${request.trackId}:${request.userId}`"
            class="profile-requests__item"
          >
            <p class="profile-requests__text">
              <strong>{{ request.username }}</strong> хочет присоединиться к треку
              «{{ request.trackName }}»
            </p>
            <div class="profile-requests__actions">
              <button
                type="button"
                class="profile-requests__button profile-requests__button--approve"
                :disabled="Boolean(joinBusyKey)"
                @click="decideJoin(request, 'approve')"
              >
                Принять
              </button>
              <button
                type="button"
                class="profile-requests__button"
                :disabled="Boolean(joinBusyKey)"
                @click="decideJoin(request, 'reject')"
              >
                Отклонить
              </button>
            </div>
          </li>
        </ul>

        <p v-if="joinActionError" class="auth-form__error" role="alert">
          {{ joinActionError }}
        </p>
      </section>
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

/* Входящие заявки на участие в треках: отдельная карточка auth__card справа */
.profile-requests {
  font-family: var(--f);
  color: var(--night);
}

.profile-requests__title {
  margin: 0 0 12px;
  font-size: 18px;
  font-weight: 600;
}

/* Ошибка в отдельной карточке не попадает под :deep() из AuthCard */
.profile-requests :deep(.auth-form__error) {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  color: #c53030;
}

.profile-requests__hint {
  margin: 0;
  color: var(--stone);
  font-size: 13px;
}

.profile-requests__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.profile-requests__item {
  padding: 10px;
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  background: var(--surface-soft);
}

.profile-requests__text {
  margin: 0 0 8px;
  font-size: 13px;
  line-height: 1.4;
}

.profile-requests__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.profile-requests__button {
  padding: 5px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.profile-requests__button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.profile-requests__button:disabled {
  cursor: progress;
  opacity: 0.55;
}

.profile-requests__button--approve {
  border-color: var(--lime);
  background: var(--lime);
}
</style>

