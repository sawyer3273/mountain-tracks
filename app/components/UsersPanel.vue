<script setup>
// Блок справа от карты: существующие пользователи и их треки.
// Клик по имени загружает все треки этого человека на карту, повторный клик — убирает.
// Вверху блока — кнопка «Все треки»: возвращает обзор публичных треков видимой области.
// Блок занимает много места, поэтому его можно свернуть в узкий «корешок» у края:
// состояние запоминается в localStorage, чтобы не разворачивать список каждый раз.
// На телефоне это нижняя шторка, а «корешок» — кнопка в нижней строке экрана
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

// Ширина та же, что у медиазапроса в стилях ниже: раскладку переключает CSS,
// а состояние шторок общее с картой и 3D-обзором (composables/useMapMobileSheet.js)
const NARROW_LAYOUT_QUERY = '(max-width: 860px)'
const { openSheet, openMobileSheet, closeMobileSheet } = useMapMobileSheet()

// Развёрнут ли блок. По умолчанию он свёрнут: карта и список треков шире.
// На телефоне развёрнутый блок — нижняя шторка, и открытой может быть только одна
// шторка: открытие списка треков само сворачивает пользователей
const isCollapsed = computed(() => openSheet.value !== 'users')

// Приватный режим или отключённое хранилище: просто не запомнится
function setCollapsed(value) {
  if (value) closeMobileSheet('users')
  else openMobileSheet('users')

  try {
    window.localStorage.setItem(USERS_PANEL_STORAGE_KEY, value ? 'collapsed' : 'open')
  } catch {
    // Не критично: свёрнутость работает и без сохранения
  }
}

// Сохранённое состояние читаем только на клиенте: localStorage недоступен на сервере.
// На телефоне шторка всегда стартует закрытой — карта должна быть видна сразу
onMounted(() => {
  if (window.matchMedia(NARROW_LAYOUT_QUERY).matches) return

  try {
    if (window.localStorage.getItem(USERS_PANEL_STORAGE_KEY) === 'open') openMobileSheet('users')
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
    <!-- Свёрнутый вид: узкий «корешок» у правого края, по клику панель раскрывается.
         На телефоне он всегда виден как кнопка «Пользователи» в нижней строке,
         а раскрытый список всплывает шторкой снизу -->
    <button
      type="button"
      class="users-panel__rail"
      :aria-expanded="!isCollapsed"
      :aria-label="isCollapsed ? 'Показать список пользователей' : 'Скрыть список пользователей'"
      :title="isCollapsed ? 'Показать пользователей' : 'Скрыть'"
      @click="setCollapsed(!isCollapsed)"
    >
      <span class="users-panel__rail-title">Пользователи</span>
      <span v-if="users.length" class="users-panel__rail-count">{{ users.length }}</span>
    </button>

    <div v-if="!isCollapsed" class="users-panel__content">
      <!-- Шапка тоже сворачивает блок: на телефоне попасть по всей полосе с названием
           проще, чем по маленькому «×». Кнопка «×» остаётся для клавиатуры и
           скринридеров — она видима, доступна и делает то же самое -->
      <div class="users-panel__head" @click="setCollapsed(true)">
        <h2 class="users-panel__title">Пользователи</h2>
        <button
          type="button"
          class="users-panel__collapse"
          aria-expanded="true"
          aria-label="Закрыть список пользователей"
          title="Закрыть"
          @click.stop="setCollapsed(true)"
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
              :rank-key="user.rankKey || ''"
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
    </div>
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

/* Раскрытый блок: шапка, список и подсказка идут колонкой, а список забирает
   оставшуюся высоту и прокручивается сам */
.users-panel__content {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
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
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--lime);
  color: var(--night);
  font-size: 11px;
  font-weight: 700;
}

/* Развёрнутый блок на широком экране показывает список, а не «корешок»: кнопка
   остаётся в разметке ради мобильной нижней строки, но здесь скрыта */
@media (min-width: 861px) {
  .users-panel:not(.users-panel--collapsed) .users-panel__rail {
    display: none;
  }
}

.users-panel__head {
  display: flex;
  flex: 0 0 auto;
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
  flex: 0 0 auto;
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
  /* На узких экранах блок не занимает места в колонке: кнопка «Пользователи» стоит
     в общей нижней строке с кнопкой «Треки», а раскрытый список всплывает шторкой
     снизу над этой строкой */
  .users-panel {
    display: contents;
  }

  /* Кнопка «Пользователи» в нижней строке: правая половина экрана. Высота и отступ
     снизу те же, что у кнопки «Треки» (track-map__list-toggle, all-tracks-3d__panel-toggle),
     и приходят из переменных страницы карты */
  .users-panel__rail {
    position: fixed;
    right: 8px;
    bottom: var(--map-dock-bottom, calc(8px + env(safe-area-inset-bottom, 0px)));
    z-index: 1001;
    flex: 0 0 auto;
    flex-direction: row;
    justify-content: center;
    gap: 8px;
    box-sizing: border-box;
    width: calc(50% - 12px);
    min-height: 0;
    height: var(--map-dock-height, 46px);
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: var(--r);
    background: var(--surface-soft);
    box-shadow: var(--shadow-floating);
    transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  }

  /* Открытая шторка подсвечена так же, как открытая кнопка «Треки» */
  .users-panel:not(.users-panel--collapsed) .users-panel__rail,
  .users-panel:not(.users-panel--collapsed) .users-panel__rail:hover {
    border-color: var(--lime);
    background: var(--lime);
    color: var(--night);
  }

  .users-panel:not(.users-panel--collapsed) .users-panel__rail-count {
    background: var(--surface);
  }

  .users-panel__rail-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    writing-mode: horizontal-tb;
    transform: none;
  }

  /* Раскрытый список — шторка снизу над строкой кнопок: высота по содержимому,
     но не выше 70% экрана, длинный список листается внутри */
  .users-panel__content {
    position: fixed;
    left: 8px;
    right: 8px;
    bottom: var(--map-sheet-bottom, calc(62px + env(safe-area-inset-bottom, 0px)));
    z-index: 1000;
    box-sizing: border-box;
    max-height: min(70dvh, 560px);
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: var(--r);
    background: var(--surface-soft);
    box-shadow: var(--shadow-floating);
    animation: users-panel-sheet-in 0.18s ease-out;
  }

  /* Шапка шторки: заголовок и заметная кнопка закрытия справа */
  .users-panel__head {
    min-height: 32px;
  }

  .users-panel__title {
    font-size: 12px;
  }

  .users-panel__collapse {
    width: 32px;
    height: 32px;
    font-size: 20px;
  }

  /* Список забирает оставшуюся высоту шторки и прокручивается сам; overscroll-behavior
     не даёт докрутке утащить за собой страницу или карту */
  .users-panel__list {
    flex: 1 1 auto;
    min-height: 0;
    overscroll-behavior: contain;
  }

  @keyframes users-panel-sheet-in {
    from {
      opacity: 0;
      transform: translateY(16px);
    }

    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
}
</style>
