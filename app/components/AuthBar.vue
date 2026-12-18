<script setup>
// Ключ кэша общий со страницей входа: после входа/выхода обновляем одни и те же данные
const { data, refresh } = await useFetch('/api/auth/me', { key: 'auth-session' })

const user = computed(() => data.value?.user ?? null)
const isLoggingOut = ref(false)

// Входящие заявки на участие: счётчик у «Профиля» подсказывает владельцу, что
// его ждут. Очередь общая с профилем (composables/useJoinRequests.js)
const { requests: joinRequests, loadJoinRequests, resetJoinRequests } = useJoinRequests()

watch(
  user,
  (value) => {
    if (!value) {
      resetJoinRequests()
      return
    }

    loadJoinRequests(true)
  },
  { immediate: true }
)

// Ссылка на вход сохраняет параметры адреса: открытый трек (?track=<id>,
// у чужого трека ещё и ?user=<id>) должен открыться и после входа
const route = useRoute()

async function logout() {
  if (isLoggingOut.value) return

  isLoggingOut.value = true

  try {
    await $fetch('/api/auth/logout', { method: 'POST' })
    await refresh()
    await navigateTo('/login')
  } catch (error) {
    console.error('[auth] Не удалось выйти:', error)
  } finally {
    isLoggingOut.value = false
  }
}
</script>

<template>
  <header class="auth-bar">
    <!-- Логотип слева — ссылка на главную, как в шапке обычного сайта -->
    <NuxtLink class="auth-bar__logo" to="/" aria-label="Трекаем.ру — на главную">
      <img
        class="auth-bar__logo-image"
        src="/brand/icon-dark.svg"
        alt="Трекаем.ру"
        width="169"
        height="40"
      />
    </NuxtLink>

    <nav class="auth-bar__nav">
      <template v-if="user">
        <span class="auth-bar__user">Вы вошли как <strong>{{ user.username }}</strong></span>
        <NuxtLink class="auth-bar__link" to="/photos">Фото</NuxtLink>
        <!-- Кабинет виджетов открыт всем вошедшим: без платного плана он объяснит,
             как его включить -->
        <!--<NuxtLink class="auth-bar__link" to="/widgets">Виджеты</NuxtLink>-->
        <NuxtLink v-if="user.isAdmin" class="auth-bar__link" to="/admin">Админка</NuxtLink>
        <NuxtLink class="auth-bar__link" to="/profile">
          Профиль
          <span
            v-if="joinRequests.length"
            class="auth-bar__badge"
            :aria-label="`Входящих заявок: ${joinRequests.length}`"
          >
            {{ joinRequests.length }}
          </span>
        </NuxtLink>
        <button type="button" class="auth-bar__button" :disabled="isLoggingOut" @click="logout">
          {{ isLoggingOut ? 'Выходим…' : 'Выйти' }}
        </button>
      </template>
      <NuxtLink
        v-else
        class="auth-bar__link auth-bar__link--login"
        :to="{ path: '/login', query: route.query }"
      >
        Войти
      </NuxtLink>
    </nav>
  </header>
</template>

<style scoped>
.auth-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  min-height: 56px;
  padding: 8px 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
  font-family: var(--f);
  font-size: 14px;
  color: var(--stone);
  -webkit-font-smoothing: antialiased;
}

.auth-bar__logo {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  border-radius: 14px;
  text-decoration: none;
}

.auth-bar__logo:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.auth-bar__logo-image {
  display: block;
  width: auto;
  height: 40px;
}

/* На узком экране логотип поменьше, чтобы шапка не занимала пол-экрана */
@media (max-width: 600px) {
  .auth-bar__logo-image {
    height: 36px;
  }
}

/* Ссылки и кнопка входа уходят вправо; на узком экране переносятся под логотип */
.auth-bar__nav {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 14px;
  min-width: 0;
}

.auth-bar__user {
  color: var(--stone);
  font-size: 13px;
}

.auth-bar__user strong {
  color: var(--night);
  font-weight: 700;
}

.auth-bar__button {
  padding: 8px 16px;
  border: 2px solid color-mix(in srgb, var(--night) 22%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.auth-bar__button:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
}

.auth-bar__button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.auth-bar__button:disabled {
  cursor: progress;
  opacity: 0.55;
}

.auth-bar__link {
  color: var(--stone);
  font-weight: 600;
  text-decoration: none;
  transition: color 0.15s ease;
}

.auth-bar__link:hover {
  color: var(--night);
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 5px;
}

.auth-bar__link:focus-visible {
  border-radius: 999px;
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.auth-bar__badge {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--coral);
  color: var(--night);
  font-size: 11px;
  font-weight: 800;
  vertical-align: middle;
}

/* Гостю «Войти» — главная кнопка шапки, как коралловые CTA на лендинге */
.auth-bar__link--login {
  padding: 8px 18px;
  border: 2px solid var(--coral);
  border-radius: 999px;
  background: var(--coral);
  color: var(--night);
  font-size: 14px;
  font-weight: 700;
  transition: transform 0.2s ease, filter 0.2s ease, box-shadow 0.2s ease;
}

.auth-bar__link--login:hover {
  color: var(--night);
  text-decoration: none;
  transform: translateY(-2px);
  filter: brightness(1.07);
  box-shadow: var(--shadow-coral);
}

.auth-bar__link--login:active {
  transform: translateY(0);
}
</style>
