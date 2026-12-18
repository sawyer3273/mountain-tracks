<script setup>
// Блок справа от карты: существующие пользователи и их треки.
// Клик по имени загружает все треки этого человека на карту, повторный клик — убирает.
// Вверху блока — кнопка «Все треки»: возвращает обзор публичных треков видимой области.
// Блок занимает много места, поэтому его можно свернуть в узкий «корешок» у края:
// состояние запоминается в localStorage, чтобы не разворачивать список каждый раз
const USERS_PANEL_STORAGE_KEY = 'mountain-tracks.users-panel'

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
const { allTracksMode: isAllTracksMode, setAllTracksMode } = useAllTracksMode()

// Сначала залогиненный пользователь, затем остальные — по убыванию числа треков.
// При равенстве сортируем по имени, чтобы порядок не «прыгал» между загрузками
const sortedUsers = computed(() => {
  const selfId = currentUserId.value
  const self = selfId ? users.value.find((user) => user.id === selfId) : null
  const others = users.value
    .filter((user) => user.id !== selfId)
    .sort(
      (a, b) =>
        (b.tracksCount ?? 0) - (a.tracksCount ?? 0) ||
        (a.name || a.username).localeCompare(b.name || b.username, 'ru')
    )

  return self ? [self, ...others] : others
})

// Развёрнут ли блок. По умолчанию он свёрнут: карта и список треков шире
const isCollapsed = ref(true)

// Приватный режим или отключённое хранилище: просто не запомнится
function setCollapsed(value) {
  isCollapsed.value = value

  try {
    window.localStorage.setItem(USERS_PANEL_STORAGE_KEY, value ? 'collapsed' : 'open')
  } catch {
    // Не критично: свёрнутость работает и без сохранения
  }
}

// Сохранённое состояние читаем только на клиенте: localStorage недоступен на сервере
onMounted(() => {
  try {
    if (window.localStorage.getItem(USERS_PANEL_STORAGE_KEY) === 'open') isCollapsed.value = false
  } catch {
    // Приватный режим — остаёмся на свёрнутом виде
  }
})

// «1 трек», «2 трека», «5 треков»
function tracksCountLabel(count) {
  const mod10 = count % 10
  const mod100 = count % 100

  if (mod10 === 1 && mod100 !== 11) return `${count} трек`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} трека`

  return `${count} треков`
}

// Клик по имени и выбирает пользователя, и закрывает блок — ровно как кнопка «×»:
// на телефоне список занимал пол-экрана, а после выбора нужен вид на карту.
// Вернуться к списку можно тем же «корешком» у края
function selectUser(user) {
  showUserTracks(user)
  // Выбор человека главнее обзора всех треков. В 3D выбор себя не меняет
  // viewedUserId (свои треки и так свои), поэтому выходим из обзора явно
  setAllTracksMode(false)
  setCollapsed(true)
}

function selectAllTracks() {
  setAllTracksMode(true)
  setCollapsed(true)
}
</script>

<template>
  <aside
    class="users-panel"
    :class="{ 'users-panel--collapsed': isCollapsed }"
    aria-label="Пользователи"
  >
    <!-- Свёрнутый вид: узкий «корешок» у правого края, по клику панель раскрывается -->
    <button
      v-if="isCollapsed"
      type="button"
      class="users-panel__rail"
      aria-expanded="false"
      aria-label="Показать список пользователей"
      title="Показать пользователей"
      @click="setCollapsed(false)"
    >
      <span class="users-panel__rail-title">Пользователи</span>
      <span v-if="users.length" class="users-panel__rail-count">{{ users.length }}</span>
    </button>

    <template v-else>
      <!-- Шапка тоже сворачивает блок: на телефоне попасть по всей полосе с названием
           проще, чем по маленькому «×». Кнопка «×» остаётся для клавиатуры и
           скринридеров — она видима, доступна и делает то же самое -->
      <div class="users-panel__head" @click="setCollapsed(true)">
        <h2 class="users-panel__title">Пользователи</h2>
        <button
          type="button"
          class="users-panel__collapse"
          aria-expanded="true"
          aria-label="Скрыть список пользователей"
          title="Скрыть"
          @click="setCollapsed(true)"
        >
          ×
        </button>
      </div>

      <button
        type="button"
        class="users-panel__user users-panel__all"
        :class="{ 'users-panel__user--active': isAllTracksMode }"
        :aria-pressed="isAllTracksMode"
        @click="selectAllTracks"
      >
        <span class="users-panel__text">
          <span class="users-panel__name">Все треки</span>
          <span class="users-panel__meta">В видимой области</span>
        </span>
      </button>

      <p v-if="usersError" class="users-panel__error" role="alert">{{ usersError }}</p>
      <p v-else-if="!users.length" class="users-panel__notice">
        {{ hasLoadedUsers ? 'Пока никого нет.' : 'Загружаем список…' }}
      </p>

      <ul v-else class="users-panel__list">
        <li v-for="user in sortedUsers" :key="user.id" class="users-panel__item">
          <button
            type="button"
            class="users-panel__user"
            :class="{ 'users-panel__user--active': user.id === activeUserId }"
            :aria-pressed="user.id === activeUserId"
            :disabled="isLoadingTracks && user.id === activeUserId"
            @click="selectUser(user)"
          >
            <UserAvatar
              aria-hidden="true"
              :name="user.name || user.username"
              :username="user.username"
              :avatar-url="user.avatarUrl || ''"
              :size="28"
            />
            <span class="users-panel__text">
              <span class="users-panel__name">
                {{ user.name || user.username }}
                <span v-if="user.id === currentUserId" class="users-panel__self">(вы)</span>
              </span>
              <span class="users-panel__meta">{{ tracksCountLabel(user.tracksCount) }}</span>
            </span>
          </button>
          <!-- Глазик открывает страницу пользователя /u/:username. Скрытый профиль
               ссылкой не делаем (как в списке треков), свой — доступен владельцу -->
          <NuxtLink
            v-if="user.username && (!user.profileHidden || user.id === currentUserId)"
            class="users-panel__profile"
            :to="`/u/${encodeURIComponent(user.username)}`"
            :title="`Открыть профиль ${user.name || user.username}`"
            :aria-label="`Открыть профиль ${user.name || user.username}`"
          >
            <svg class="users-panel__profile-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linejoin="round"
              />
              <circle
                cx="12"
                cy="12"
                r="3"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              />
            </svg>
          </NuxtLink>
        </li>
      </ul>

      <div v-if="activeUserId" class="users-panel__active">
        <p class="users-panel__active-text">
          <template v-if="isLoadingTracks">Загружаем треки…</template>
          <template v-else>
            На карте: {{ activeUser?.name || activeUser?.username }} —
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
        <!-- Свои треки возвращаются на карту вместе с «Скрыть» или повторным кликом.
             Гостю скрывать нечего: своих треков у него нет -->
        <p
          v-if="isOtherUserActive && currentUserId && !isLoadingTracks"
          class="users-panel__hint"
        >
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
  flex: 0 0 auto;
  flex-direction: column;
  gap: 8px;
  box-sizing: border-box;
  width: 260px;
  min-height: 0;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: var(--surface-soft);
  box-shadow: var(--shadow-panel);
  font-family: var(--f);
  color: var(--night);
  -webkit-font-smoothing: antialiased;
}

/* Свёрнутый вид: вместо списка остаётся узкая кнопка-«корешок» у края */
.users-panel--collapsed {
  width: 50px;
  padding: 0;
}

.users-panel__rail {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  min-height: 0;
  padding: 12px 0;
  border: none;
  border-radius: var(--r);
  background: transparent;
  color: var(--stone);
  font: inherit;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.users-panel__rail:hover {
  background: var(--surface);
  color: var(--night);
}

.users-panel__rail:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Название блока читается снизу вверх вдоль узкой кнопки */
.users-panel__rail-title {
  color: inherit;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  white-space: nowrap;
  writing-mode: vertical-rl;
  transform: rotate(180deg);
}

.users-panel__rail-count {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--lime);
  color: var(--night);
  font-size: 11px;
  font-weight: 700;
}

.users-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  /* Вся полоса с названием — цель для нажатия: клик по ней сворачивает блок */
  cursor: pointer;
  user-select: none;
}

.users-panel__collapse {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--stone);
  font: inherit;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.users-panel__collapse:hover {
  background: var(--lime-soft);
  color: var(--night);
}

/* Шапка кликабельна: при наведении подпись темнеет, как «×» рядом */
.users-panel__head:hover .users-panel__title {
  color: var(--night);
}

.users-panel__collapse:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.users-panel__title {
  margin: 0;
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.users-panel__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-y: auto;
}

/* Кнопка обзора всех треков стоит над прокручиваемым списком и не уезжает с ним */
.users-panel__all {
  flex: 0 0 auto;
}

/* Строка списка: кнопка выбора треков и рядом глазик на страницу пользователя.
   Выравниваем по высоте, чтобы глазик был ровно в высоту блока пользователя */
.users-panel__item {
  display: flex;
  align-items: stretch;
  gap: 6px;
}

.users-panel__user {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-height: 55px;
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  color: var(--night);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.users-panel__text {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.users-panel__user:hover:not(:disabled) {
  border-color: var(--line);
  background: var(--surface-soft);
}

.users-panel__user:disabled {
  cursor: progress;
  opacity: 0.55;
}

.users-panel__user--active {
  border-color: var(--lime);
  background: var(--lime);
}

.users-panel__user--active:hover:not(:disabled) {
  border-color: var(--lime);
  background: var(--lime);
}

.users-panel__user:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Кнопка-глазик: открывает страницу пользователя /u/:username.
   Тянется по высоте строки — ровно как блок пользователя рядом */
.users-panel__profile {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  align-self: stretch;
  width: 32px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  color: var(--stone);
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.users-panel__profile:hover {
  border-color: var(--line);
  background: var(--surface-soft);
  color: var(--night);
}

.users-panel__profile:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.users-panel__profile-icon {
  width: 16px;
  height: 16px;
}

.users-panel__name {
  overflow: hidden;
  color: var(--night);
  font-size: 14px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.users-panel__self {
  color: var(--stone);
  font-weight: 500;
}

.users-panel__user--active .users-panel__self,
.users-panel__user--active .users-panel__meta {
  color: color-mix(in srgb, var(--night) 78%, var(--paper));
}

.users-panel__meta {
  color: var(--stone);
  font-size: 13px;
}

/* Что сейчас показано на карте */
.users-panel__active {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--lime) 55%, var(--night));
  border-radius: var(--r);
  background: var(--lime-soft);
}

.users-panel__active-text {
  flex: 1 1 120px;
  margin: 0;
  color: var(--night);
  font-size: 13px;
}

.users-panel__clear {
  padding: 5px 12px;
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

.users-panel__clear:hover {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
}

.users-panel__clear:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Пояснение, почему свои треки пропали с карты */
.users-panel__hint {
  flex: 1 1 100%;
  margin: 0;
  color: var(--stone);
  font-size: 12px;
}

.users-panel__notice {
  margin: 0;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.4;
}

.users-panel__error {
  margin: 0;
  padding: 8px 12px;
  border-radius: var(--r);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 13px;
}

@media (max-width: 860px) {
  /* На узких экранах блок уходит под карту во всю ширину, а высоту ему даёт
     содержимое: страница прокручивается целиком (см. pages/index.vue) */
  .users-panel {
    width: 100%;
    max-height: none;
  }

  /* Свёрнутый вид — обычная кнопка во всю ширину: вертикальная надпись тут не нужна */
  .users-panel--collapsed {
    width: 100%;
  }

  .users-panel__rail {
    flex: 0 0 auto;
    flex-direction: row;
    gap: 8px;
    padding: 12px;
  }

  .users-panel__rail-title {
    writing-mode: horizontal-tb;
    transform: none;
  }

  /* Длинный список листается внутри блока, и его высота не зависит от того, выбран
     пользователь или нет: пояснение «На карте: …» просто добавляется снизу */
  .users-panel__list {
    flex: 0 0 auto;
    max-height: 45vh;
  }
}
</style>
