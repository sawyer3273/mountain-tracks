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

useSeoMeta({ title: 'Вход — Mountain Tracks' })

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

// Адрес главной сохраняет параметры: открытый трек (?track=<id> или
// ?user=<id>&track=<id> у чужого) должен открыться и после входа —
// ссылку на трек можно дать и незалогиненному
function homeRoute() {
  return { path: '/', query: { ...route.query } }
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

useHead({
  script: [
    { src: 'http://localhost:3000/widget.js', async: true, key: 'mt-widget' }
  ]
})


</script>

<template>
  <main class="login">
    <section class="login__card">
      <h1 class="login__title">Mountain Tracks</h1>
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
      </form>ыы
  <div data-mt-track="93e6cc70-e107-45b5-9fee-c3c58df281da" data-mt-key="b4b3cac21fb2ead1a1d36bb19c783dab" data-mt-height="1200" data-mt-lang="ru" data-mt-theme="light" data-mt-photos="on" data-mt-terrain="on" data-mt-autoplay="off"></div>
ыы
      <!-- Восстановление по email нужно только тем, кто забыл пароль от существующего аккаунта -->
      <NuxtLink v-if="mode === 'login'" class="login__link" to="/forgot-password">
        Забыли пароль?
      </NuxtLink>

      <p class="login__hint">Пароль хранится только как scrypt-хеш с солью.</p>

      <NuxtLink class="login__link" to="/">← К карте</NuxtLink>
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
  background: #f7fafc;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  color: #1a202c;
}

.login__card {
  box-sizing: border-box;
  width: 100%;
  max-width: 380px;
  padding: 24px;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 10px 30px rgba(26, 32, 44, 0.12);
}

.login__title {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
}

.login__subtitle {
  margin: 6px 0 18px;
  font-size: 14px;
  color: #4a5568;
}

/* Переключатель «Регистрация / Вход» — по образцу переключателя режимов карты */
.login__tabs {
  display: flex;
  gap: 2px;
  padding: 3px;
  margin-bottom: 16px;
  border-radius: 10px;
  background: #edf2f7;
}

.login__tab {
  flex: 1;
  padding: 8px 12px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: #4a5568;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.login__tab--active {
  background: #fff;
  color: #2b6cb0;
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(26, 32, 44, 0.12);
}

.login__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.login__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.login__label {
  font-size: 13px;
  color: #4a5568;
}

.login__input {
  padding: 9px 12px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  font: inherit;
  font-size: 15px;
  color: #1a202c;
  background: #fff;
}

.login__input:focus-visible {
  outline: 2px solid #2b6cb0;
  outline-offset: 1px;
}

.login__input:disabled {
  background: #f7fafc;
  color: #a0aec0;
}

/* Поле с ошибкой подсвечиваем, но текст ошибки всё равно пишем словами */
.login__input--invalid {
  border-color: #e53e3e;
}

.login__input--invalid:focus-visible {
  outline-color: #e53e3e;
}

.login__rule {
  font-size: 12px;
  line-height: 1.4;
  color: #718096;
}

.login__field-error {
  font-size: 12px;
  line-height: 1.4;
  color: #c53030;
}

.login__error {
  margin: 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: #fff5f5;
  color: #c53030;
  font-size: 13px;
}

.login__submit {
  padding: 10px 16px;
  border: none;
  border-radius: 8px;
  background: #2b6cb0;
  color: #fff;
  font: inherit;
  font-size: 15px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.login__submit:hover:not(:disabled) {
  background: #2c5282;
}

.login__submit:disabled {
  cursor: progress;
  opacity: 0.7;
}

.login__hint {
  margin: 16px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: #718096;
}

.login__link {
  display: inline-block;
  margin-top: 10px;
  font-size: 13px;
  color: #2b6cb0;
  text-decoration: none;
}

.login__link:hover {
  text-decoration: underline;
}
</style>
