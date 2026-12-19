<script setup>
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

usePageSeo({
  title: 'Вход — Трекаем.ру',
  description: 'Вход и регистрация в Трекаем.ру: загружайте GPX-треки, отмечайте походы на карте и привязывайте фото.'
})

// Ключ кэша общий с AuthBar, поэтому после входа/выхода обновляем одни и те же данные
const { data, refresh } = await useFetch('/api/auth/me', { key: 'auth-session' })

const route = useRoute()

// Регистрация открыта всегда, но большинство приходит уже со своим аккаунтом
const mode = ref('login')
const username = ref('')
const email = ref('')
const password = ref('')
const passwordRepeat = ref('')
const errorMessage = ref('')
const isSubmitting = ref(false)

// Подсказка о правилах: видна, пока пользователь заполняет форму регистрации
const passwordRule = PASSWORD_RULE

// Длину проверяем сразу при вводе: не дожидаясь ответа сервера
const passwordError = computed(() =>
  mode.value === 'register' ? validatePassword(password.value) : ''
)

// Повтор пароля при регистрации: иначе опечатка сразу закрывает доступ к аккаунту
const passwordRepeatError = computed(() =>
  mode.value === 'register' ? validatePasswordRepeat(password.value, passwordRepeat.value) : ''
)

// Email при регистрации необязателен, но если его ввели — формат должен быть верным
const emailError = computed(() =>
  mode.value === 'register' && email.value.trim() ? validateEmail(email.value) : ''
)

// Отправляем только когда пароль проходит проверку и оба ввода совпали
const canSubmit = computed(() => {
  if (isSubmitting.value) return false
  if (mode.value !== 'register') return true

  return (
    isPasswordComplete(password.value) && password.value === passwordRepeat.value && !emailError.value
  )
})

// Адрес карты сохраняет параметры: открытый трек (?track=<id> или
// ?user=<id>&track=<id> у чужого) должен открыться и после входа —
// ссылку на трек можно дать и незалогиненному
function homeRoute() {
  return { path: '/map', query: { ...route.query } }
}

// Уже авторизованы — форма не нужна
if (data.value?.user) {
  await navigateTo(homeRoute())
}

function switchMode(nextMode) {
  if (mode.value === nextMode) return

  mode.value = nextMode
  errorMessage.value = ''
  // Повтор пароля относится только к регистрации — при переключении не переносим его
  passwordRepeat.value = ''
}

async function submit() {
  if (!canSubmit.value) return

  errorMessage.value = ''
  isSubmitting.value = true

  try {
    const isRegister = mode.value === 'register'

    await $fetch(`/api/auth/${isRegister ? 'register' : 'login'}`, {
      method: 'POST',
      body: isRegister
        ? {
            username: username.value,
            email: normalizeEmail(email.value),
            password: password.value
          }
        : { username: username.value, password: password.value }
    })

    await refresh()
    await navigateTo(homeRoute())
  } catch (error) {
    // Сервер кладёт текст ошибки в тело ответа
    errorMessage.value = error?.data?.message || 'Не удалось выполнить запрос, попробуйте ещё раз'
  } finally {
    isSubmitting.value = false
  }
}




</script>

<template>
  <main class="login">
    <section class="login__card">
      <h1 class="login__title">
        <img class="login__logo" src="/brand/mark-dark.svg" alt="" width="34" height="28" />
        Трекаем.ру
      </h1>
      <p class="login__subtitle">
        {{ mode === 'register' ? 'Создайте аккаунт' : 'Вход в аккаунт' }}
      </p>

      <div class="login__tabs">
        <button
          type="button"
          class="login__tab"
          :class="{ 'login__tab--active': mode === 'register' }"
          :aria-pressed="mode === 'register'"
          @click="switchMode('register')"
        >
          Регистрация
        </button>
        <button
          type="button"
          class="login__tab"
          :class="{ 'login__tab--active': mode === 'login' }"
          :aria-pressed="mode === 'login'"
          @click="switchMode('login')"
        >
          Вход
        </button>
      </div>

      <form class="login__form" @submit.prevent="submit">
        <label class="login__field">
          <span class="login__label">Логин</span>
          <input
            v-model="username"
            class="login__input"
            type="text"
            name="username"
            autocomplete="username"
            required
            minlength="3"
            maxlength="32"
            spellcheck="false"
            :disabled="isSubmitting"
          />
        </label>

        <!-- Email при регистрации необязателен: без него не работает восстановление пароля -->
        <label v-if="mode === 'register'" class="login__field">
          <span class="login__label">Email (необязательно)</span>
          <input
            v-model="email"
            class="login__input"
            :class="{ 'login__input--invalid': emailError }"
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
          <span v-if="emailError" id="email-error" class="login__field-error" role="alert">
            {{ emailError }}
          </span>
        </label>

        <label class="login__field">
          <span class="login__label">Пароль</span>
          <input
            v-model="password"
            class="login__input"
            :class="{ 'login__input--invalid': passwordError }"
            type="password"
            name="password"
            :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
            :minlength="mode === 'register' ? PASSWORD_MIN_LENGTH : null"
            :maxlength="PASSWORD_MAX_LENGTH"
            :aria-invalid="Boolean(passwordError)"
            :aria-describedby="mode === 'register' ? 'password-rule' : null"
            required
            :disabled="isSubmitting"
          />
          <span v-if="mode === 'register'" id="password-rule" class="login__rule">
            {{ passwordRule }}
          </span>
          <span v-if="passwordError" class="login__field-error" role="alert">
            {{ passwordError }}
          </span>
        </label>

        <!-- Повтор пароля: защищает от опечатки, из-за которой потом не войти -->
        <label v-if="mode === 'register'" class="login__field">
          <span class="login__label">Повторите пароль</span>
          <input
            v-model="passwordRepeat"
            class="login__input"
            :class="{ 'login__input--invalid': passwordRepeatError }"
            type="password"
            name="password-repeat"
            autocomplete="new-password"
            :minlength="PASSWORD_MIN_LENGTH"
            :maxlength="PASSWORD_MAX_LENGTH"
            :aria-invalid="Boolean(passwordRepeatError)"
            :aria-describedby="passwordRepeatError ? 'password-repeat-error' : null"
            required
            :disabled="isSubmitting"
          />
          <span
            v-if="passwordRepeatError"
            id="password-repeat-error"
            class="login__field-error"
            role="alert"
          >
            {{ passwordRepeatError }}
          </span>
        </label>

        <p v-if="errorMessage" class="login__error" role="alert">{{ errorMessage }}</p>

        <button class="login__submit" type="submit" :disabled="!canSubmit">
          {{ isSubmitting ? 'Проверяем…' : mode === 'register' ? 'Создать аккаунт' : 'Войти' }}
        </button>
      </form>
      <!-- Восстановление по email нужно только тем, кто забыл пароль от существующего аккаунта -->
      <NuxtLink v-if="mode === 'login'" class="login__link" to="/forgot-password">
        Забыли пароль?
      </NuxtLink>

      <p class="login__hint">Пароль хранится только как scrypt-хеш с солью.</p>

      <NuxtLink class="login__link" to="/map">← К карте</NuxtLink>
    </section>
  
  </main>
</template>

<style scoped>
.login {
  box-sizing: border-box;
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background: var(--paper);
  font-family: var(--f);
  color: var(--night);
  -webkit-font-smoothing: antialiased;
}

.login__card {
  box-sizing: border-box;
  width: 100%;
  max-width: 380px;
  padding: 24px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.login__title {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

/* Знак бренда рядом с названием: горы с треком и солнце из общего логотипа */
.login__logo {
  flex: 0 0 auto;
  width: 34px;
  height: 28px;
}

.login__subtitle {
  margin: 6px 0 18px;
  font-size: 14px;
  color: var(--stone);
}

/* Переключатель «Регистрация / Вход» — та же «таблетка», что у переключателя видов карты */
.login__tabs {
  display: flex;
  gap: 2px;
  padding: 3px;
  margin-bottom: 16px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
}

.login__tab {
  flex: 1;
  padding: 8px 12px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--stone);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.login__tab:hover:not(.login__tab--active) {
  background: var(--surface-soft);
  color: var(--night);
}

.login__tab--active {
  background: var(--lime);
  color: var(--night);
  font-weight: 700;
}

.login__tab:focus-visible,
.login__submit:focus-visible,
.login__link:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.login__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.login__field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.login__label {
  font-size: 13px;
  font-weight: 700;
  color: var(--night);
}

.login__input {
  box-sizing: border-box;
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  font: 400 15px/1.4 var(--f);
  color: var(--night);
  background: var(--surface);
}

.login__input:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.login__input:disabled {
  background: var(--surface-soft);
  color: var(--stone);
  opacity: 0.6;
}

/* Поле с ошибкой подсвечиваем, но текст ошибки всё равно пишем словами */
.login__input--invalid {
  border-color: var(--danger);
}

.login__rule {
  font-size: 12px;
  line-height: 1.4;
  color: var(--stone);
}

.login__field-error {
  font-size: 12px;
  line-height: 1.4;
  color: var(--danger);
}

.login__error {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid color-mix(in srgb, var(--coral) 45%, var(--paper));
  border-radius: 12px;
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 13px;
}

.login__submit {
  padding: 10px 18px;
  border: 2px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: inherit;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, transform 0.2s ease;
}

.login__submit:hover:not(:disabled) {
  background: var(--coral-soft);
  transform: translateY(-2px);
}

.login__submit:disabled {
  cursor: progress;
  opacity: 0.55;
}

.login__hint {
  margin: 16px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--stone);
}

.login__link {
  display: inline-block;
  margin-top: 10px;
  font-size: 13px;
  font-weight: 700;
  color: var(--accent-ink);
  text-decoration: none;
}

.login__link:hover {
  text-decoration: underline;
}
</style>
