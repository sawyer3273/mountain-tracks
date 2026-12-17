<script setup>
// Ключ кэша общий со страницей входа: после входа/выхода обновляем одни и те же данные
const { data, refresh } = await useFetch('/api/auth/me', { key: 'auth-session' })

const user = computed(() => data.value?.user ?? null)
const isLoggingOut = ref(false)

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
  <div class="auth-bar">
    <template v-if="user">
      <span class="auth-bar__user">Вы вошли как <strong>{{ user.username }}</strong></span>
      <NuxtLink class="auth-bar__link" to="/photos">Фото</NuxtLink>
      <!-- Кабинет виджетов открыт всем вошедшим: без платного плана он объяснит,
           как его включить -->
      <!--<NuxtLink class="auth-bar__link" to="/widgets">Виджеты</NuxtLink>-->
      <NuxtLink v-if="user.isAdmin" class="auth-bar__link" to="/admin">Админка</NuxtLink>
      <NuxtLink class="auth-bar__link" to="/profile">Профиль</NuxtLink>
      <button type="button" class="auth-bar__button" :disabled="isLoggingOut" @click="logout">
        {{ isLoggingOut ? 'Выходим…' : 'Выйти' }}
      </button>
    </template>
    <NuxtLink v-else class="auth-bar__link" :to="{ path: '/login', query: route.query }">
      Войти
    </NuxtLink>
  </div>
</template>

<style scoped>
.auth-bar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  min-height: 24px;
  padding: 4px 8px;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 13px;
  color: #4a5568;
}

.auth-bar__user strong {
  font-weight: 600;
  color: #1a202c;
}

.auth-bar__button {
  padding: 4px 12px;
  border: 1px solid #cbd5e0;
  border-radius: 999px;
  background: #fff;
  color: #2b6cb0;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.auth-bar__button:hover:not(:disabled) {
  background: #ebf4ff;
  border-color: #90cdf4;
}

.auth-bar__button:disabled {
  cursor: progress;
  opacity: 0.7;
}

.auth-bar__link {
  color: #2b6cb0;
  text-decoration: none;
}

.auth-bar__link:hover {
  text-decoration: underline;
}
</style>
