<script setup>
// Блок справа от карты: существующие пользователи и их треки.
// Клик по имени загружает все треки этого человека на карту, повторный клик — убирает.
const {
  users,
  hasLoadedUsers,
  usersError,
  activeTracks,
  activeUser,
  activeUserId,
  isOtherUserActive,
  isLoadingTracks,
  activeTracksError,
  currentUserId,
  showUserTracks,
  clearActiveUser
} = useUsers()

// Ключ кэша общий с AuthBar — список нужен только вошедшему пользователю
const { data: session } = useFetch('/api/auth/me', { key: 'auth-session' })
const isAuthenticated = computed(() => Boolean(session.value?.user?.id))

// «1 трек», «2 трека», «5 треков»
function tracksCountLabel(count) {
  const mod10 = count % 10
  const mod100 = count % 100

  if (mod10 === 1 && mod100 !== 11) return `${count} трек`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} трека`

  return `${count} треков`
}
</script>

<template>
  <aside class="users-panel" aria-label="Пользователи">
    <h2 class="users-panel__title">Пользователи</h2>

    <p v-if="!isAuthenticated" class="users-panel__notice">
      Войдите, чтобы смотреть треки других пользователей.
      <NuxtLink class="users-panel__link" to="/login">Войти</NuxtLink>
    </p>

    <template v-else>
      <p v-if="usersError" class="users-panel__error" role="alert">{{ usersError }}</p>
      <p v-else-if="!users.length" class="users-panel__notice">
        {{ hasLoadedUsers ? 'Пока никого нет.' : 'Загружаем список…' }}
      </p>

      <ul v-else class="users-panel__list">
        <li v-for="user in users" :key="user.id" class="users-panel__item">
          <button
            type="button"
            class="users-panel__user"
            :class="{ 'users-panel__user--active': user.id === activeUserId }"
            :aria-pressed="user.id === activeUserId"
            :disabled="isLoadingTracks && user.id === activeUserId"
            @click="showUserTracks(user)"
          >
            <span class="users-panel__name">
              {{ user.username }}
              <span v-if="user.id === currentUserId" class="users-panel__self">(вы)</span>
            </span>
            <span class="users-panel__meta">{{ tracksCountLabel(user.tracksCount) }}</span>
          </button>
        </li>
      </ul>

      <div v-if="activeUserId" class="users-panel__active">
        <p class="users-panel__active-text">
          <template v-if="isLoadingTracks">Загружаем треки…</template>
          <template v-else>
            На карте: {{ activeUser?.username }} —
            {{ tracksCountLabel(activeUser?.tracksCount ?? activeTracks.length) }}
          </template>
        </p>
        <button
          v-if="!isLoadingTracks"
          type="button"
          class="users-panel__clear"
          @click="clearActiveUser"
        >
          Скрыть
        </button>
        <!-- Свои треки возвращаются на карту вместе с «Скрыть» или повторным кликом -->
        <p v-if="isOtherUserActive && !isLoadingTracks" class="users-panel__hint">
          Свои треки на карте скрыты.
        </p>
      </div>

      <p v-if="activeTracksError" class="users-panel__error" role="alert">
        {{ activeTracksError }}
      </p>
    </template>
  </aside>
</template>

<style scoped>
.users-panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  box-sizing: border-box;
  min-height: 0;
  padding: 10px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #f8fafc;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.users-panel__title {
  margin: 0;
  color: #475569;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.users-panel__list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-y: auto;
}

.users-panel__user {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #fff;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s ease;
}

.users-panel__user:hover:not(:disabled) {
  background: #f1f5f9;
}

.users-panel__user:disabled {
  cursor: progress;
  opacity: 0.7;
}

.users-panel__user--active {
  border-color: #2b6cb0;
  background: #ebf4ff;
}

.users-panel__user:focus-visible {
  outline: 2px solid #2b6cb0;
  outline-offset: 2px;
}

.users-panel__name {
  overflow: hidden;
  color: #1e293b;
  font-size: 14px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.users-panel__self {
  color: #64748b;
  font-weight: 400;
}

.users-panel__meta {
  color: #64748b;
  font-size: 13px;
}

/* Что сейчас показано на карте */
.users-panel__active {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  padding: 8px 10px;
  border-radius: 10px;
  background: #ebf4ff;
}

.users-panel__active-text {
  flex: 1 1 120px;
  margin: 0;
  color: #2c5282;
  font-size: 13px;
}

.users-panel__clear {
  padding: 4px 12px;
  border: 1px solid #90cdf4;
  border-radius: 999px;
  background: #fff;
  color: #2b6cb0;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.users-panel__clear:hover {
  background: #f1f5f9;
}

/* Пояснение, почему свои треки пропали с карты */
.users-panel__hint {
  flex: 1 1 100%;
  margin: 0;
  color: #2c5282;
  font-size: 12px;
}

.users-panel__notice {
  margin: 0;
  color: #475569;
  font-size: 13px;
  line-height: 1.4;
}

.users-panel__error {
  margin: 0;
  padding: 6px 10px;
  border-radius: 8px;
  background: #fff5f5;
  color: #c53030;
  font-size: 13px;
}

.users-panel__link {
  color: #2b6cb0;
  font-weight: 600;
}

@media (max-width: 860px) {
  /* На узких экранах блок уходит под карту и не должен занимать весь экран */
  .users-panel {
    max-height: 40vh;
  }

  .users-panel__list {
    max-height: 30vh;
  }
}
</style>
