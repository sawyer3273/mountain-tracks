<script setup>
useSeoMeta({ title: 'Вход — Mountain Tracks' })

// Ключ кэша общий с AuthBar, поэтому после входа/выхода обновляем одни и те же данные
const { data, refresh } = await useFetch('/api/auth/me', { key: 'auth-session' })

const registrationOpen = computed(() => data.value?.registrationOpen === true)

// Пока пользователей нет, показываем первой регистрацию: другого способа войти всё равно нет
const mode = ref(registrationOpen.value ? 'register' : 'login')
const username = ref('')
const password = ref('')
const errorMessage = ref('')
const isSubmitting = ref(false)

// Уже авторизованы — форма не нужна
if (data.value?.user) {
  await navigateTo('/')
}

function switchMode(nextMode) {
  if (mode.value === nextMode) return

  mode.value = nextMode
  errorMessage.value = ''
}

async function submit() {
  if (isSubmitting.value) return

  errorMessage.value = ''
  isSubmitting.value = true

  try {
    await $fetch(`/api/auth/${mode.value === 'register' ? 'register' : 'login'}`, {
      method: 'POST',
      body: { username: username.value, password: password.value }
    })

    await refresh()
    await navigateTo('/')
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
      <h1 class="login__title">Mountain Tracks</h1>
      <p class="login__subtitle">
        {{ registrationOpen ? 'Создайте аккаунт — он будет единственным' : 'Вход в аккаунт' }}
      </p>

      <div v-if="registrationOpen" class="login__tabs">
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

        <label class="login__field">
          <span class="login__label">Пароль</span>
          <input
            v-model="password"
            class="login__input"
            type="password"
            name="password"
            :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
            :minlength="mode === 'register' ? 8 : null"
            maxlength="200"
            required
            :disabled="isSubmitting"
          />
        </label>

        <p v-if="errorMessage" class="login__error" role="alert">{{ errorMessage }}</p>

        <button class="login__submit" type="submit" :disabled="isSubmitting">
          {{ isSubmitting ? 'Проверяем…' : mode === 'register' ? 'Создать аккаунт' : 'Войти' }}
        </button>
      </form>

      <p class="login__hint">
        {{
          registrationOpen
            ? 'Пароль хранится только как scrypt-хеш с солью.'
            : 'Регистрация закрыта: аккаунт уже создан.'
        }}
      </p>

      <NuxtLink class="login__link" to="/">← К карте</NuxtLink>
    </section>
  </main>
</template>

<style scoped>
:global(body) {
  margin: 0;
}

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
