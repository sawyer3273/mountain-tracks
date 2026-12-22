<script setup>
import { WEIGHT_INVALID_MESSAGE, parseWeightKg } from '#shared/utils/profile'
import {
  AVATAR_MAX_BYTES,
  BIO_MAX_LENGTH,
  PROFILE_VISIBILITIES,
  PROFILE_VISIBILITY_LABELS,
  normalizeUsername,
  validateUsername
} from '#shared/utils/publicProfile'
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULE,
  isPasswordComplete,
  normalizeEmail,
  validateEmail,
  validatePassword,
  validatePasswordRepeat
} from '~/utils/authRules'
import {
  OAUTH_PROVIDERS,
  OAUTH_PROVIDER_NAMES,
  isOAuthProvider,
  oauthErrorMessage
} from '#shared/utils/oauth'
import {
  FRIEND_PRIVACIES,
  FRIEND_PRIVACY_LABELS
} from '#shared/utils/friends'
import { badgeRankColor } from '#shared/utils/badges'
import {
  MAP_COLOR_INVALID_MESSAGE,
  MAP_TRACK_OTHER_COLOR_DEFAULT,
  MAP_TRACK_SELECTED_COLOR_DEFAULT,
  MAP_TRACK_WIDTH_DEFAULT,
  MAP_TRACK_WIDTH_INVALID_MESSAGE,
  MAP_TRACK_WIDTH_MAX,
  MAP_TRACK_WIDTH_MIN,
  isValidMapColor,
  parseMapTrackWidth,
  profileMapStyle
} from '#shared/utils/mapTrackStyle'

usePageSeo({
  title: 'Настройки профиля — Трекаем',
  description: 'Редактирование профиля Трекаем: имя, username, аватар, ссылки, приватность, email и вес.'
})

const { data: sessionData, refresh } = await useFetch('/api/auth/me', { key: 'auth-session' })
const user = computed(() => sessionData.value?.user ?? null)
const { data: badgeData } = useMyBadges()
const rankColor = computed(() => badgeRankColor(badgeData.value?.summary?.rank?.key))

// Доступность провайдеров на сервере: без ключей в окружении кнопки привязки
// отключаются, а секреты и client_id в клиент не попадают
const { data: oauthData } = await useFetch('/api/auth/providers', { key: 'oauth-providers' })
const oauthAvailability = computed(() => oauthData.value?.providers ?? {})
const route = useRoute()

const queryAuthProvider = computed(() =>
  isOAuthProvider(route.query.provider) ? route.query.provider : ''
)
const queryAuthError = computed(() =>
  typeof route.query.auth_error === 'string' ? route.query.auth_error : ''
)
const queryAuthLinked = computed(() =>
  isOAuthProvider(route.query.auth_linked) ? route.query.auth_linked : ''
)
const queryAuthMessage = computed(() => {
  if (queryAuthError.value) return oauthErrorMessage(queryAuthError.value, queryAuthProvider.value)
  if (queryAuthLinked.value) return `${OAUTH_PROVIDER_NAMES[queryAuthLinked.value]} привязан к профилю`

  return ''
})
const queryAuthSoft = computed(() => queryAuthError.value === 'cancelled')

const form = reactive({
  name: '',
  username: '',
  bio: '',
  region: '',
  visibility: 'public',
  showCalendar: true,
  showMap: true,
  showRegion: true,
  showStats: true,
  friendsVisibility: 'all',
  showFriendsCount: true,
  companionsVisibility: 'all',
  showInCompanions: true,
  mapSelectedColor: MAP_TRACK_SELECTED_COLOR_DEFAULT,
  mapOtherColor: MAP_TRACK_OTHER_COLOR_DEFAULT,
  mapTrackWidth: MAP_TRACK_WIDTH_DEFAULT
})
const links = ref([])

function fillForm(source) {
  if (!source) return
  form.name = source.displayName || source.name || ''
  form.username = source.username || ''
  form.bio = source.bio || ''
  form.region = source.region || ''
  form.visibility = source.profileVisibility || 'public'
  form.showCalendar = source.showCalendar !== false
  form.showMap = source.showMap !== false
  form.showRegion = source.showRegion !== false
  form.showStats = source.showStats !== false
  form.friendsVisibility = source.friendsVisibility || 'all'
  form.showFriendsCount = source.showFriendsCount !== false
  form.companionsVisibility = source.companionsVisibility || 'all'
  form.showInCompanions = source.showInCompanions !== false
  const mapStyle = profileMapStyle(source)
  form.mapSelectedColor = mapStyle.selectedColor
  form.mapOtherColor = mapStyle.otherColor
  form.mapTrackWidth = mapStyle.width
  links.value = (Array.isArray(source.links) ? source.links : []).map((link) => ({
    kind: link.kind || 'website',
    url: link.url || ''
  }))
}

let formInitialized = false
watch(
  user,
  (value) => {
    if (value && !formInitialized) {
      fillForm(value)
      formInitialized = true
    }
  },
  { immediate: true }
)

const usernameStatus = ref('idle')
const usernameMessage = ref('')
let usernameTimer = null
let usernameCheckId = 0

function currentOwnUsername() {
  return normalizeUsername(user.value?.username || '')
}

function scheduleUsernameCheck() {
  if (usernameTimer) clearTimeout(usernameTimer)
  usernameMessage.value = ''
  const value = normalizeUsername(form.username)
  const own = currentOwnUsername()

  if (!value || value === own) {
    usernameStatus.value = 'idle'
    usernameMessage.value = value === own ? 'Это ваш текущий username' : ''
    return
  }

  const formatError = validateUsername(value)
  if (formatError) {
    usernameStatus.value = 'invalid'
    usernameMessage.value = formatError
    return
  }

  usernameStatus.value = 'checking'
  const checkId = ++usernameCheckId
  usernameTimer = setTimeout(async () => {
    try {
      const result = await $fetch('/api/username-available', { query: { name: value } })
      if (checkId !== usernameCheckId) return
      usernameStatus.value = result.available ? 'available' : 'taken'
      usernameMessage.value = result.message || (result.available ? 'Username свободен' : 'Этот username уже занят')
    } catch {
      if (checkId !== usernameCheckId) return
      usernameStatus.value = 'idle'
      usernameMessage.value = ''
    }
  }, 350)
}

watch(() => form.username, scheduleUsernameCheck)

function addLink() {
  if (links.value.length >= 3) return
  links.value.push({ kind: 'website', url: '' })
}

function removeLink(index) {
  links.value.splice(index, 1)
}

const nameError = computed(() => (form.name.trim().length > 80 ? 'Имя: не больше 80 символов' : ''))
const bioError = computed(() => (form.bio.trim().length > BIO_MAX_LENGTH ? `О себе: не больше ${BIO_MAX_LENGTH} символов` : ''))
const regionError = computed(() => (form.region.trim().length > 120 ? 'Регион: не больше 120 символов' : ''))
const mapSelectedColorError = computed(() =>
  isValidMapColor(form.mapSelectedColor) ? '' : MAP_COLOR_INVALID_MESSAGE
)
const mapOtherColorError = computed(() =>
  isValidMapColor(form.mapOtherColor) ? '' : MAP_COLOR_INVALID_MESSAGE
)
const mapWidthError = computed(() =>
  Number.isNaN(parseMapTrackWidth(form.mapTrackWidth)) ? MAP_TRACK_WIDTH_INVALID_MESSAGE : ''
)
const isSaving = ref(false)
const saveError = ref('')
const saveMessage = ref('')

async function save() {
  if (isSaving.value) return
  saveError.value = ''
  saveMessage.value = ''

  scheduleUsernameCheck()
  if (usernameStatus.value === 'invalid' || usernameStatus.value === 'taken') {
    saveError.value = usernameMessage.value || 'Проверьте username'
    return
  }
  if (usernameStatus.value === 'checking') {
    saveError.value = 'Проверяем username, попробуйте ещё раз через секунду'
    return
  }
  if (nameError.value || bioError.value || regionError.value) {
    saveError.value = nameError.value || bioError.value || regionError.value
    return
  }
  if (mapSelectedColorError.value || mapOtherColorError.value || mapWidthError.value) {
    saveError.value =
      mapSelectedColorError.value || mapOtherColorError.value || mapWidthError.value
    return
  }

  const filledLinks = links.value.filter((link) => String(link.url || '').trim())
  if (filledLinks.length > 3) {
    saveError.value = 'Можно указать не больше трёх ссылок'
    return
  }

  isSaving.value = true

  try {
    await $fetch('/api/me/profile', {
      method: 'PATCH',
      body: {
        name: form.name.trim(),
        username: normalizeUsername(form.username),
        bio: form.bio.trim(),
        region: form.region.trim(),
        links: filledLinks,
        visibility: form.visibility,
        showCalendar: form.showCalendar,
        showMap: form.showMap,
        showRegion: form.showRegion,
        showStats: form.showStats,
        friendsVisibility: form.friendsVisibility,
        showFriendsCount: form.showFriendsCount,
        companionsVisibility: form.companionsVisibility,
        showInCompanions: form.showInCompanions,
        mapSelectedColor: form.mapSelectedColor,
        mapOtherColor: form.mapOtherColor,
        mapTrackWidth: Number(form.mapTrackWidth)
      }
    })
    await refresh()
    saveMessage.value = 'Профиль сохранён'
  } catch (error) {
    saveError.value = error?.data?.message || 'Не удалось сохранить профиль, попробуйте ещё раз'
  } finally {
    isSaving.value = false
  }
}

const fileInputEl = ref(null)
const pendingAvatarFile = ref(null)
const avatarError = ref('')
const avatarMessage = ref('')
const avatarBusy = ref(false)

function chooseAvatar() {
  if (avatarBusy.value) return
  fileInputEl.value?.click()
}

function onAvatarSelected(event) {
  const file = event.target.files?.[0] ?? null
  event.target.value = ''
  avatarError.value = ''
  avatarMessage.value = ''

  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    avatarError.value = 'Поддерживаются только JPEG, PNG и WebP'
    return
  }
  if (file.size > AVATAR_MAX_BYTES) {
    avatarError.value = 'Файл больше 5 МБ'
    return
  }

  pendingAvatarFile.value = file
}

async function uploadAvatar(blob) {
  pendingAvatarFile.value = null
  if (!blob) {
    avatarError.value = 'Не удалось обрезать изображение'
    return
  }

  avatarBusy.value = true
  avatarError.value = ''
  avatarMessage.value = ''

  try {
    const body = new FormData()
    body.append('avatar', blob, 'avatar.jpg')
    await $fetch('/api/me/avatar', { method: 'POST', body })
    await refresh()
    avatarMessage.value = 'Аватар обновлён'
  } catch (error) {
    avatarError.value = error?.data?.message || 'Не удалось загрузить аватар'
  } finally {
    avatarBusy.value = false
  }
}

async function removeAvatar() {
  if (avatarBusy.value) return
  avatarBusy.value = true
  avatarError.value = ''
  avatarMessage.value = ''

  try {
    await $fetch('/api/me/avatar', { method: 'DELETE' })
    await refresh()
    avatarMessage.value = 'Аватар удалён — показываем инициалы'
  } catch (error) {
    avatarError.value = error?.data?.message || 'Не удалось удалить аватар'
  } finally {
    avatarBusy.value = false
  }
}

// Email необязателен, но без него не работает сброс пароля
const email = ref(user.value?.email ?? '')
const emailSaveError = ref('')
const emailMessage = ref('')
const isSavingEmail = ref(false)

const emailInputError = computed(() => (email.value.trim() ? validateEmail(email.value) : ''))

async function saveEmail() {
  if (isSavingEmail.value) return

  emailSaveError.value = ''
  emailMessage.value = ''

  if (!email.value.trim()) {
    emailSaveError.value = 'Укажите email'
    return
  }

  if (emailInputError.value) {
    emailSaveError.value = emailInputError.value
    return
  }

  isSavingEmail.value = true

  try {
    const response = await $fetch('/api/profile/email', {
      method: 'PUT',
      body: { email: normalizeEmail(email.value) }
    })

    await refresh()
    // Показываем адрес так, как он сохранён на сервере (в нижнем регистре)
    email.value = response?.user?.email ?? normalizeEmail(email.value)
    emailMessage.value = 'Email сохранён — теперь пароль можно восстановить по почте'
  } catch (error) {
    emailSaveError.value = error?.data?.message || 'Не удалось сохранить email, попробуйте ещё раз'
  } finally {
    isSavingEmail.value = false
  }
}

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

// Способы входа: привязанные провайдеры, отвязка и установка первого пароля
function authIdentity(provider) {
  return (Array.isArray(user.value?.authProviders) ? user.value.authProviders : []).find(
    (item) => item.provider === provider
  ) ?? null
}

function providerAvailable(provider) {
  return Boolean(oauthAvailability.value?.[provider])
}

const unlinkingProvider = ref('')
const authActionError = ref('')
const authActionMessage = ref('')

async function unlinkProvider(provider) {
  if (unlinkingProvider.value) return

  unlinkingProvider.value = provider
  authActionError.value = ''
  authActionMessage.value = ''

  try {
    await $fetch(`/api/auth/${provider}/link`, { method: 'DELETE' })
    await refresh()
    authActionMessage.value = `${OAUTH_PROVIDER_NAMES[provider]} отвязан от профиля`
  } catch (error) {
    authActionError.value =
      error?.data?.message || `Не удалось отвязать ${OAUTH_PROVIDER_NAMES[provider]}`
  } finally {
    unlinkingProvider.value = ''
  }
}

const passwordFormOpen = ref(false)
const newPassword = ref('')
const newPasswordRepeat = ref('')
const passwordSaveError = ref('')
const passwordSaveMessage = ref('')
const isSavingPassword = ref(false)

const newPasswordError = computed(() =>
  newPassword.value ? validatePassword(newPassword.value) : ''
)
const newPasswordRepeatError = computed(() =>
  newPasswordRepeat.value ? validatePasswordRepeat(newPassword.value, newPasswordRepeat.value) : ''
)
const canSavePassword = computed(
  () =>
    !isSavingPassword.value &&
    isPasswordComplete(newPassword.value) &&
    Boolean(newPasswordRepeat.value) &&
    !newPasswordError.value &&
    !newPasswordRepeatError.value
)

function openPasswordForm() {
  passwordSaveError.value = ''
  passwordSaveMessage.value = ''
  passwordFormOpen.value = true
}

function closePasswordForm() {
  if (isSavingPassword.value) return

  passwordFormOpen.value = false
  newPassword.value = ''
  newPasswordRepeat.value = ''
  passwordSaveError.value = ''
}

async function savePassword() {
  if (!canSavePassword.value) return

  isSavingPassword.value = true
  passwordSaveError.value = ''
  passwordSaveMessage.value = ''

  try {
    await $fetch('/api/profile/password', {
      method: 'POST',
      body: { password: newPassword.value }
    })
    await refresh()
    passwordFormOpen.value = false
    newPassword.value = ''
    newPasswordRepeat.value = ''
    passwordSaveMessage.value = 'Пароль задан — теперь можно входить по логину и паролю'
  } catch (error) {
    passwordSaveError.value = error?.data?.message || 'Не удалось сохранить пароль, попробуйте ещё раз'
  } finally {
    isSavingPassword.value = false
  }
}

const publicProfileLink = computed(() =>
  user.value?.username ? `/u/${encodeURIComponent(user.value.username)}` : '/u'
)

onBeforeUnmount(() => {
  if (usernameTimer) clearTimeout(usernameTimer)
})
</script>

<template>
  <main class="settings-page">
    <AuthBar />

    <section v-if="!user" class="settings-card settings-card--narrow">
      <h1 class="settings-title">Настройки профиля</h1>
      <p class="settings-hint">Нужно войти, чтобы редактировать профиль.</p>
      <NuxtLink class="settings-button" to="/login">Войти</NuxtLink>
    </section>

    <template v-else>
      <header class="settings-head">
        <div>
          <h1 class="settings-title">Настройки профиля</h1>
          <p class="settings-hint">Публичная страница, аватар, email, вес и видимость блоков.</p>
        </div>
        <div class="settings-head__links">
          <NuxtLink class="settings-link" :to="publicProfileLink">Открыть профиль →</NuxtLink>
        </div>
      </header>

      <p v-if="user.needsUsernameReview" class="settings-notice" role="status">
        Мы создали вам username <strong>@{{ user.username }}</strong> из логина — его можно изменить ниже.
      </p>

      <section class="settings-card" aria-labelledby="settings-avatar-title">
        <h2 id="settings-avatar-title" class="settings-card__title">Аватар</h2>
        <div v-if="!pendingAvatarFile" class="settings-avatar">
          <UserAvatar
            :name="user.name || user.username"
            :username="user.username"
            :avatar-url="user.avatarUrl"
            :size="96"
            :rank-color="rankColor"
          />
          <div class="settings-avatar__actions">
            <button type="button" class="settings-button" :disabled="avatarBusy" @click="chooseAvatar">
              {{ avatarBusy ? 'Загружаем…' : 'Загрузить аватар' }}
            </button>
            <button
              v-if="user.avatarUrl"
              type="button"
              class="settings-button settings-button--ghost"
              :disabled="avatarBusy"
              @click="removeAvatar"
            >
              Удалить
            </button>
            <p class="settings-hint">JPEG, PNG или WebP до 5 МБ. Квадрат обрежете сами в предпросмотре.</p>
            <input
              ref="fileInputEl"
              class="settings-file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              @change="onAvatarSelected"
            />
          </div>
        </div>
        <AvatarCropper
          v-else
          :file="pendingAvatarFile"
          @save="uploadAvatar"
          @cancel="pendingAvatarFile = null"
        />
        <p v-if="avatarError" class="settings-error" role="alert">{{ avatarError }}</p>
        <p v-if="avatarMessage" class="settings-success" role="status">{{ avatarMessage }}</p>
      </section>

      <section class="settings-card" aria-labelledby="settings-auth-title">
        <h2 id="settings-auth-title" class="settings-card__title">Способы входа</h2>
        <p class="settings-hint">
          Привяжите VK ID или Яндекс ID, чтобы входить в один клик. Нельзя отвязать
          последний способ входа — сначала задайте пароль или привяжите второй.
        </p>

        <p
          v-if="queryAuthMessage"
          :class="queryAuthError && !queryAuthSoft ? 'settings-error' : 'settings-success'"
          :role="queryAuthError && !queryAuthSoft ? 'alert' : 'status'"
        >
          {{ queryAuthMessage }}
        </p>

        <ul class="settings-auth-list">
          <li class="settings-auth-row">
            <div class="settings-auth-info">
              <strong class="settings-auth-name">Пароль</strong>
              <span
                class="settings-auth-status"
                :class="user.hasPassword ? 'settings-auth-status--ok' : 'settings-auth-status--warn'"
              >
                {{ user.hasPassword ? 'Пароль задан' : 'Пароль не задан' }}
              </span>
            </div>
            <div v-if="!user.hasPassword && !passwordFormOpen" class="settings-auth-actions">
              <button
                type="button"
                class="settings-button settings-button--ghost"
                @click="openPasswordForm"
              >
                Задать пароль
              </button>
            </div>
          </li>

          <li v-for="provider in OAUTH_PROVIDERS" :key="provider" class="settings-auth-row">
            <div class="settings-auth-info">
              <strong class="settings-auth-name">{{ OAUTH_PROVIDER_NAMES[provider] }}</strong>
              <span
                class="settings-auth-status"
                :class="authIdentity(provider) ? 'settings-auth-status--ok' : ''"
              >
                {{ authIdentity(provider) ? 'Привязан' : 'Не привязан' }}
              </span>
              <span
                v-if="!authIdentity(provider) && !providerAvailable(provider)"
                class="settings-rule"
              >
                вход пока не настроен на сервере
              </span>
            </div>

            <div class="settings-auth-actions">
              <form
                v-if="!authIdentity(provider)"
                method="post"
                :action="`/api/auth/${provider}/link`"
              >
                <input type="hidden" name="next" value="/settings/profile" />
                <button
                  type="submit"
                  class="settings-button settings-button--ghost"
                  :disabled="!providerAvailable(provider)"
                  :aria-label="`Привязать ${OAUTH_PROVIDER_NAMES[provider]}`"
                >
                  Привязать
                </button>
              </form>
              <button
                v-else
                type="button"
                class="settings-button settings-button--ghost"
                :disabled="unlinkingProvider === provider"
                :aria-label="`Отвязать ${OAUTH_PROVIDER_NAMES[provider]}`"
                @click="unlinkProvider(provider)"
              >
                {{ unlinkingProvider === provider ? 'Отвязываем…' : 'Отвязать' }}
              </button>
            </div>
          </li>
        </ul>

        <form
          v-if="passwordFormOpen && !user.hasPassword"
          class="settings-form settings-password-form"
          novalidate
          @submit.prevent="savePassword"
        >
          <label class="settings-field">
            <span class="settings-label">Новый пароль</span>
            <input
              v-model="newPassword"
              class="settings-input"
              :class="{ 'settings-input--invalid': newPasswordError }"
              type="password"
              name="new-password"
              autocomplete="new-password"
              :minlength="PASSWORD_MIN_LENGTH"
              :maxlength="PASSWORD_MAX_LENGTH"
              :aria-invalid="Boolean(newPasswordError)"
              aria-describedby="settings-password-rule"
              :disabled="isSavingPassword"
            />
            <span id="settings-password-rule" class="settings-rule">{{ PASSWORD_RULE }}</span>
            <span v-if="newPasswordError" class="settings-error" role="alert">
              {{ newPasswordError }}
            </span>
          </label>

          <label class="settings-field">
            <span class="settings-label">Повторите пароль</span>
            <input
              v-model="newPasswordRepeat"
              class="settings-input"
              :class="{ 'settings-input--invalid': newPasswordRepeatError }"
              type="password"
              name="new-password-repeat"
              autocomplete="new-password"
              :minlength="PASSWORD_MIN_LENGTH"
              :maxlength="PASSWORD_MAX_LENGTH"
              :aria-invalid="Boolean(newPasswordRepeatError)"
              :disabled="isSavingPassword"
            />
            <span v-if="newPasswordRepeatError" class="settings-error" role="alert">
              {{ newPasswordRepeatError }}
            </span>
          </label>

          <p v-if="passwordSaveError" class="settings-error" role="alert">{{ passwordSaveError }}</p>

          <div class="settings-actions">
            <button type="submit" class="settings-button" :disabled="!canSavePassword">
              {{ isSavingPassword ? 'Сохраняем…' : 'Сохранить пароль' }}
            </button>
            <button
              type="button"
              class="settings-button settings-button--ghost"
              :disabled="isSavingPassword"
              @click="closePasswordForm"
            >
              Отмена
            </button>
          </div>
        </form>

        <p v-if="passwordSaveMessage" class="settings-success" role="status">
          {{ passwordSaveMessage }}
        </p>
        <p v-if="authActionError" class="settings-error" role="alert">{{ authActionError }}</p>
        <p v-if="authActionMessage" class="settings-success" role="status">
          {{ authActionMessage }}
        </p>
      </section>

      <form class="settings-form" novalidate @submit.prevent="save">
        <section class="settings-card" aria-labelledby="settings-main-title">
          <h2 id="settings-main-title" class="settings-card__title">Публичные данные</h2>

          <label class="settings-field">
            <span class="settings-label">Имя</span>
            <input
              v-model="form.name"
              class="settings-input"
              :class="{ 'settings-input--invalid': nameError }"
              type="text"
              name="name"
              maxlength="80"
              placeholder="Как вас называть"
              :disabled="isSaving"
            />
            <span v-if="nameError" class="settings-error" role="alert">{{ nameError }}</span>
          </label>

          <label class="settings-field">
            <span class="settings-label">Username</span>
            <div class="settings-username">
              <span class="settings-username__prefix">/u/</span>
              <input
                v-model="form.username"
                class="settings-input settings-username__input"
                :class="{ 'settings-input--invalid': usernameStatus === 'invalid' || usernameStatus === 'taken' }"
                type="text"
                name="username"
                maxlength="24"
                autocomplete="username"
                spellcheck="false"
                autocapitalize="none"
                :disabled="isSaving"
                aria-describedby="settings-username-status"
              />
            </div>
            <span
              id="settings-username-status"
              class="settings-username__status"
              :class="`settings-username__status--${usernameStatus}`"
              role="status"
            >
              {{ usernameMessage }}
            </span>
            <span class="settings-rule">
              Адрес вашего профиля: /u/{{ form.username || 'username' }}.
              3–24 символа: латиница, цифры, дефис и подчёркивание. Старый адрес будет перенаправлять 30 дней.
            </span>
          </label>

          <label class="settings-field">
            <span class="settings-label">О себе</span>
            <textarea
              v-model="form.bio"
              class="settings-input settings-textarea"
              :class="{ 'settings-input--invalid': bioError }"
              name="bio"
              :maxlength="BIO_MAX_LENGTH"
              rows="4"
              placeholder="Пара слов о походах и планах"
              :disabled="isSaving"
            />
            <span class="settings-rule">{{ form.bio.trim().length }} / {{ BIO_MAX_LENGTH }}</span>
          </label>

          <label class="settings-field">
            <span class="settings-label">Регион</span>
            <input
              v-model="form.region"
              class="settings-input"
              :class="{ 'settings-input--invalid': regionError }"
              type="text"
              name="region"
              maxlength="120"
              placeholder="Например, Кавказ или Алтай"
              :disabled="isSaving"
            />
          </label>
        </section>

        <section class="settings-card" aria-labelledby="settings-links-title">
          <div class="settings-card__head">
            <h2 id="settings-links-title" class="settings-card__title">Ссылки</h2>
            <button
              type="button"
              class="settings-button settings-button--ghost"
              :disabled="links.length >= 3 || isSaving"
              @click="addLink"
            >
              Добавить ссылку
            </button>
          </div>
          <p class="settings-hint">Telegram, VK, Instagram или сайт — не больше трёх ссылок.</p>
          <div v-for="(link, index) in links" :key="index" class="settings-link-row">
            <select
              v-model="link.kind"
              class="settings-input settings-link-row__kind"
              :disabled="isSaving"
              aria-label="Тип ссылки"
            >
              <option value="telegram">Telegram</option>
              <option value="vk">VK</option>
              <option value="instagram">Instagram</option>
              <option value="website">Сайт</option>
            </select>
            <input
              v-model="link.url"
              class="settings-input"
              type="text"
              :name="`link-${index}`"
              :placeholder="link.kind === 'website' ? 'https://example.com' : '@username'"
              maxlength="300"
              :disabled="isSaving"
              :aria-label="`Ссылка ${index + 1}`"
            />
            <button
              type="button"
              class="settings-button settings-button--ghost"
              :disabled="isSaving"
              :aria-label="`Удалить ссылку ${index + 1}`"
              @click="removeLink(index)"
            >
              ✕
            </button>
          </div>
        </section>

        <section class="settings-card" aria-labelledby="settings-privacy-title">
          <h2 id="settings-privacy-title" class="settings-card__title">Приватность</h2>

          <label class="settings-field">
            <span class="settings-label">Кто видит профиль</span>
            <select v-model="form.visibility" class="settings-input" :disabled="isSaving">
              <option v-for="value in PROFILE_VISIBILITIES" :key="value" :value="value">
                {{ PROFILE_VISIBILITY_LABELS[value] }}
              </option>
            </select>
            <span class="settings-rule">Скрытие работает на сервере: закрытые блоки не отдаются по API.</span>
          </label>

          <div class="settings-toggles">
            <label class="settings-toggle">
              <input v-model="form.showCalendar" type="checkbox" :disabled="isSaving" />
              <span>Показывать календарь активности</span>
            </label>
            <label class="settings-toggle">
              <input v-model="form.showMap" type="checkbox" :disabled="isSaving" />
              <span>Показывать карту всех походов</span>
            </label>
            <label class="settings-toggle">
              <input v-model="form.showRegion" type="checkbox" :disabled="isSaving" />
              <span>Показывать регион и географию</span>
            </label>
            <label class="settings-toggle">
              <input v-model="form.showStats" type="checkbox" :disabled="isSaving" />
              <span>Показывать сводку, рекорды и достижения</span>
            </label>
          </div>

          <label class="settings-field">
            <span class="settings-label">Кто видит список друзей</span>
            <select v-model="form.friendsVisibility" class="settings-input" :disabled="isSaving">
              <option v-for="value in FRIEND_PRIVACIES" :key="value" :value="value">
                {{ FRIEND_PRIVACY_LABELS[value] }}
              </option>
            </select>
          </label>
          <label class="settings-field">
            <span class="settings-label">Кто видит список «С кем ходил»</span>
            <select v-model="form.companionsVisibility" class="settings-input" :disabled="isSaving">
              <option v-for="value in FRIEND_PRIVACIES" :key="value" :value="value">
                {{ FRIEND_PRIVACY_LABELS[value] }}
              </option>
            </select>
          </label>

          <div class="settings-toggles">
            <label class="settings-toggle">
              <input v-model="form.showFriendsCount" type="checkbox" :disabled="isSaving" />
              <span>Показывать число друзей в профиле</span>
            </label>
            <label class="settings-toggle">
              <input v-model="form.showInCompanions" type="checkbox" :disabled="isSaving" />
              <span>Показывать меня в списках «С кем ходил» других пользователей</span>
            </label>
          </div>
        </section>

        <section class="settings-card" aria-labelledby="settings-map-title">
          <h2 id="settings-map-title" class="settings-card__title">Карта</h2>
          <p class="settings-hint">
            Цвета и ширина линий треков на картах: выбранный трек — один, тот, что
            открыт в списке, кликом по линии или ссылкой, — рисуется цветом выбранного
            трека и толще, все остальные треки подряд, свои и чужие, — цветом
            «остальных треков». Действует и в режиме «Треки», и в обзоре «Все треки»,
            в 2D и в 3D.
          </p>

          <div class="settings-map-style">
            <label class="settings-field">
              <span class="settings-label">Цвет выбранного трека</span>
              <input
                v-model="form.mapSelectedColor"
                class="settings-color"
                :class="{ 'settings-input--invalid': mapSelectedColorError }"
                type="color"
                name="mapSelectedColor"
                :aria-invalid="Boolean(mapSelectedColorError)"
                :disabled="isSaving"
              />
              <span v-if="mapSelectedColorError" class="settings-error" role="alert">
                {{ mapSelectedColorError }}
              </span>
            </label>

            <label class="settings-field">
              <span class="settings-label">Цвет остальных треков</span>
              <input
                v-model="form.mapOtherColor"
                class="settings-color"
                :class="{ 'settings-input--invalid': mapOtherColorError }"
                type="color"
                name="mapOtherColor"
                :aria-invalid="Boolean(mapOtherColorError)"
                :disabled="isSaving"
              />
              <span v-if="mapOtherColorError" class="settings-error" role="alert">
                {{ mapOtherColorError }}
              </span>
            </label>

            <label class="settings-field">
              <span class="settings-label">Ширина линии, px</span>
              <input
                v-model.number="form.mapTrackWidth"
                class="settings-input"
                :class="{ 'settings-input--invalid': mapWidthError }"
                type="number"
                name="mapTrackWidth"
                inputmode="numeric"
                :min="MAP_TRACK_WIDTH_MIN"
                :max="MAP_TRACK_WIDTH_MAX"
                step="1"
                :aria-invalid="Boolean(mapWidthError)"
                :aria-describedby="mapWidthError ? 'settings-map-width-error' : 'settings-map-width-rule'"
                :disabled="isSaving"
              />
              <span v-if="mapWidthError" id="settings-map-width-error" class="settings-error" role="alert">
                {{ mapWidthError }}
              </span>
              <span v-else id="settings-map-width-rule" class="settings-rule">
                Целое число от {{ MAP_TRACK_WIDTH_MIN }} до {{ MAP_TRACK_WIDTH_MAX }} px
              </span>
            </label>
          </div>
        </section>

        <p v-if="saveError" class="settings-error" role="alert">{{ saveError }}</p>
        <p v-if="saveMessage" class="settings-success" role="status">{{ saveMessage }}</p>

        <div class="settings-actions">
          <button type="submit" class="settings-button" :disabled="isSaving">
            {{ isSaving ? 'Сохраняем…' : 'Сохранить профиль' }}
          </button>
          <NuxtLink class="settings-button settings-button--ghost" :to="publicProfileLink">Отмена</NuxtLink>
        </div>
      </form>

      <form class="settings-form" novalidate @submit.prevent="saveEmail">
        <section class="settings-card" aria-labelledby="settings-email-title">
          <h2 id="settings-email-title" class="settings-card__title">Email</h2>
          <p class="settings-hint">
            Email нужен только для восстановления пароля: на него придёт ссылка для сброса.
            Адрес хранится в нижнем регистре и не виден другим пользователям.
          </p>
          <label class="settings-field">
            <span class="settings-label">Email</span>
            <input
              v-model="email"
              class="settings-input"
              :class="{ 'settings-input--invalid': emailInputError }"
              type="email"
              name="email"
              autocomplete="email"
              inputmode="email"
              maxlength="254"
              spellcheck="false"
              :aria-invalid="Boolean(emailInputError)"
              :aria-describedby="emailInputError ? 'settings-email-error' : null"
              :disabled="isSavingEmail"
            />
            <span v-if="emailInputError" id="settings-email-error" class="settings-error" role="alert">
              {{ emailInputError }}
            </span>
          </label>

          <p v-if="emailSaveError" class="settings-error" role="alert">{{ emailSaveError }}</p>
          <p v-if="emailMessage" class="settings-success" role="status">{{ emailMessage }}</p>

          <div class="settings-actions">
            <button type="submit" class="settings-button" :disabled="isSavingEmail">
              {{ isSavingEmail ? 'Сохраняем…' : 'Сохранить email' }}
            </button>
          </div>

          <p class="settings-login" role="note">
            Логин для входа: <strong>{{ user.login || user.username }}</strong>.
            Он не меняется при смене имени и username.
          </p>
        </section>
      </form>

      <form class="settings-form" novalidate @submit.prevent="saveWeight">
        <section class="settings-card" aria-labelledby="settings-weight-title">
          <h2 id="settings-weight-title" class="settings-card__title">Вес</h2>
          <p class="settings-hint">
            Вес нужен только для оценки сожжённых калорий в карточке трека (формула ACSM).
            Другим пользователям он не виден. Без веса вместо калорий будет ссылка на эту страницу.
          </p>
          <label class="settings-field">
            <span class="settings-label">Вес, кг</span>
            <input
              v-model="weight"
              class="settings-input"
              :class="{ 'settings-input--invalid': weightInputError }"
              type="number"
              name="weight"
              inputmode="decimal"
              min="30"
              max="250"
              step="1"
              placeholder="не указан"
              :aria-invalid="Boolean(weightInputError)"
              :aria-describedby="weightInputError ? 'settings-weight-error' : 'settings-weight-rule'"
              :disabled="isSavingWeight"
            />
            <span v-if="weightInputError" id="settings-weight-error" class="settings-error" role="alert">
              {{ weightInputError }}
            </span>
            <span v-else id="settings-weight-rule" class="settings-rule">
              Необязательно: от 30 до 250 кг
            </span>
          </label>

          <p v-if="weightSaveError" class="settings-error" role="alert">{{ weightSaveError }}</p>
          <p v-if="weightMessage" class="settings-success" role="status">{{ weightMessage }}</p>

          <div class="settings-actions">
            <button type="submit" class="settings-button" :disabled="isSavingWeight">
              {{ isSavingWeight ? 'Сохраняем…' : 'Сохранить вес' }}
            </button>
          </div>
        </section>
      </form>

    </template>
  </main>
</template>

<style scoped>
.settings-page {
  box-sizing: border-box;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px 16px 40px;
  background: var(--paper);
  color: var(--night);
  font-family: var(--f);
  -webkit-font-smoothing: antialiased;
}

.settings-page > * {
  box-sizing: border-box;
  width: 100%;
  max-width: 860px;
  margin-right: auto;
  margin-left: auto;
}

.settings-page :deep(.auth-bar) {
  width: 100%;
}

.settings-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px 16px;
  margin-top: 4px;
}

.settings-title {
  margin: 0;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.settings-hint {
  margin: 4px 0 0;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.45;
}

.settings-head__links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
}

.settings-link {
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 700;
  text-decoration: none;
}

.settings-link:hover {
  text-decoration: underline;
}

.settings-login {
  margin: 12px 0 0;
  padding: 10px 14px;
  border: 1px solid var(--line-soft);
  border-radius: 14px;
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 13px;
  line-height: 1.45;
}

.settings-login strong {
  color: var(--night);
}

.settings-notice {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--lime);
  border-radius: 14px;
  background: var(--lime-soft);
  font-size: 13px;
  line-height: 1.45;
}

.settings-card {
  padding: 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.settings-card--narrow {
  max-width: 520px;
  margin-top: 24px;
}

.settings-card__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.settings-card__title {
  margin: 0 0 10px;
  font-size: 18px;
  font-weight: 700;
}

.settings-card__head .settings-card__title {
  margin-bottom: 0;
}

.settings-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.settings-avatar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 16px;
}

.settings-avatar__actions {
  display: flex;
  flex: 1 1 220px;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.settings-avatar__actions .settings-hint {
  margin: 0;
}

.settings-file {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.settings-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 14px;
}

.settings-field:last-child {
  margin-bottom: 0;
}

.settings-label {
  font-size: 13px;
  font-weight: 700;
}

.settings-input {
  box-sizing: border-box;
  width: 100%;
  padding: 9px 11px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  color: var(--night);
  font: 400 14px/1.4 var(--f);
}

.settings-input:focus-visible,
.settings-button:focus-visible,
.settings-link:focus-visible,
.settings-toggle input:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.settings-input:disabled {
  opacity: 0.6;
}

.settings-input--invalid {
  border-color: var(--danger);
}

.settings-textarea {
  min-height: 96px;
  resize: vertical;
}

.settings-rule {
  color: var(--stone);
  font-size: 11px;
  line-height: 1.4;
}

.settings-username {
  display: flex;
  align-items: stretch;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
}

.settings-username:focus-within {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.settings-username__prefix {
  display: flex;
  align-items: center;
  padding: 0 10px;
  border-right: 1px solid var(--line-soft);
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 13px;
  font-weight: 600;
}

.settings-username__input {
  border: none;
  border-radius: 0;
  outline: none;
}

.settings-username__status {
  font-size: 12px;
  line-height: 1.35;
}

.settings-username__status--available {
  color: color-mix(in srgb, var(--night) 70%, var(--lime));
}

.settings-username__status--taken,
.settings-username__status--invalid {
  color: var(--danger);
}

.settings-username__status--checking {
  color: var(--stone);
}

.settings-link-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.settings-link-row .settings-input {
  flex: 1 1 180px;
}

.settings-link-row__kind {
  flex: 0 0 120px;
}

.settings-toggles {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 4px;
}

/* Цвета и ширина линий треков: три поля в ряд, на узком экране — столбцом */
.settings-map-style {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}

.settings-map-style .settings-field {
  margin-bottom: 0;
}

.settings-color {
  box-sizing: border-box;
  width: 100%;
  height: 40px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  cursor: pointer;
}

.settings-color:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.settings-color:disabled {
  cursor: progress;
  opacity: 0.6;
}

.settings-toggle {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 13px;
  cursor: pointer;
}

.settings-toggle input {
  width: 17px;
  height: 17px;
  accent-color: var(--coral);
}

.settings-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 9px 16px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: 700 13px/1.2 var(--f);
  text-decoration: none;
  cursor: pointer;
}

.settings-button:hover {
  background: var(--coral-soft);
}

.settings-button--ghost {
  border-color: var(--line);
}

.settings-button:disabled {
  cursor: progress;
  opacity: 0.55;
}

.settings-error {
  margin: 6px 0 0;
  color: var(--danger);
  font-size: 12px;
  line-height: 1.4;
}

.settings-success {
  margin: 6px 0 0;
  color: color-mix(in srgb, var(--night) 70%, var(--lime));
  font-size: 12px;
  font-weight: 600;
}

.settings-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.settings-auth-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}

.settings-auth-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 12px;
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  background: var(--surface-soft);
}

.settings-auth-info {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  min-width: 0;
}

.settings-auth-name {
  font-size: 14px;
}

.settings-auth-status {
  color: var(--stone);
  font-size: 12px;
}

.settings-auth-status--ok {
  color: color-mix(in srgb, var(--night) 70%, var(--lime));
  font-weight: 600;
}

.settings-auth-status--warn {
  color: var(--accent-ink);
  font-weight: 600;
}

.settings-auth-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.settings-password-form {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--line-soft);
}

@media (max-width: 600px) {
  .settings-page {
    padding: 8px 8px 28px;
  }

  .settings-card {
    padding: 12px;
  }

  .settings-title {
    font-size: 21px;
  }

  .settings-link-row__kind {
    flex: 1 1 100px;
  }
}
</style>

