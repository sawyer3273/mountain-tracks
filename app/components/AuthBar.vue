<script setup>
import { badgeRankColor } from '#shared/utils/badges'

// Ключ кэша общий со страницей входа: после входа/выхода обновляем одни и те же данные
const { data, refresh } = await useFetch('/api/auth/me', { key: 'auth-session' })

const user = computed(() => data.value?.user ?? null)
const isLoggingOut = ref(false)

// Входящие заявки на участие: счётчик у имени в шапке подсказывает владельцу,
// что его ждут. Очередь общая с профилем (composables/useJoinRequests.js)
const { requests: joinRequests, loadJoinRequests, resetJoinRequests } = useJoinRequests()

// Аватар и имя в шапке ведут на публичную страницу своего профиля
const profileLink = computed(() =>
  user.value?.username
    ? { path: `/u/${encodeURIComponent(user.value.username)}` }
    : '/settings/profile'
)
const profileAriaLabel = computed(() =>
  joinRequests.value.length
    ? `Мой профиль, входящих заявок на участие: ${joinRequests.value.length}`
    : 'Мой профиль'
)

// Уведомления о комментариях и ответах: пока только запись в базе и счётчик
// в шапке, без писем и push
const {
  items: notifications,
  unread: unreadNotifications,
  loadNotifications,
  markAllRead,
  resetNotifications
} = useNotifications()

// Ранг и новые достижения: загрузка этой же очереди показывает тосты и обновляет
// цвет рамки аватара. Запрос уходит только из браузера (см. useMyBadges)
const { data: badgeData, loadMyBadges, resetMyBadges } = useMyBadges()
const badgeSummary = computed(() => badgeData.value?.summary ?? null)
const rankColor = computed(() => badgeRankColor(badgeSummary.value?.rank?.key))
const rankTitle = computed(() => {
  const summary = badgeSummary.value

  return summary ? `Ранг: ${summary.rank.title} · ${summary.points} очк.` : ''
})
const isNotificationsOpen = ref(false)
const notificationsWrap = ref(null)

function toggleNotifications() {
  isNotificationsOpen.value = !isNotificationsOpen.value

  if (!isNotificationsOpen.value) return

  loadNotifications({ force: true }).then(() => markAllRead())
}

function notificationLink(item) {
  if (item.trackSlug) return `/track/${encodeURIComponent(item.trackSlug)}`

  return { path: '/map', query: { track: item.trackId } }
}

function onDocumentClick(event) {
  if (!isNotificationsOpen.value) return
  if (notificationsWrap.value?.contains(event.target)) return

  isNotificationsOpen.value = false
}

function onDocumentKeydown(event) {
  if (event.key === 'Escape') isNotificationsOpen.value = false
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
})

watch(
  user,
  (value) => {
    if (!value) {
      resetJoinRequests()
      resetNotifications()
      resetMyBadges()
      isNotificationsOpen.value = false
      return
    }

    loadJoinRequests(true)
    loadNotifications()
    loadMyBadges()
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
    <NuxtLink class="auth-bar__logo" to="/" aria-label="Трекаем — на главную">
      <img
        class="auth-bar__logo-image"
        src="/brand/icon-dark.svg"
        alt="Трекаем"
        width="169"
        height="40"
      />
    </NuxtLink>

    <!-- Имя пользователя — отдельный элемент шапки, а не ссылка внутри nav:
         на узком экране оно остаётся в первой строке рядом с логотипом,
         а остальные кнопки уходят под них -->
    <NuxtLink
      v-if="user"
      class="auth-bar__user"
      :to="profileLink"
      :aria-label="profileAriaLabel"
      :title="rankTitle"
    >
      <UserAvatar
        aria-hidden="true"
        :name="user.name || user.username"
        :username="user.username"
        :avatar-url="user.avatarUrl || ''"
        :size="24"
        :rank-color="rankColor"
      />
      <span class="auth-bar__user-name">
        <strong>{{ user.name || user.username }}</strong>
      </span>
      <span
        v-if="joinRequests.length"
        class="auth-bar__badge"
        aria-hidden="true"
      >
        {{ joinRequests.length }}
      </span>
    </NuxtLink>

    <nav class="auth-bar__nav">
      <template v-if="user">
        <NuxtLink class="auth-bar__link" to="/photos">Фото</NuxtLink>
        <NuxtLink class="auth-bar__link" to="/friends">
          Друзья
          <span
            v-if="user.incomingFriendRequests"
            class="auth-bar__badge"
            :aria-label="`Входящих заявок в друзья: ${user.incomingFriendRequests}`"
          >
            {{ user.incomingFriendRequests }}
          </span>
        </NuxtLink>
        <!-- Кабинет виджетов открыт всем вошедшим: без платного плана он объяснит,
             как его включить -->
        <!--<NuxtLink class="auth-bar__link" to="/widgets">Виджеты</NuxtLink>-->
        <NuxtLink v-if="user.isAdmin" class="auth-bar__link" to="/admin">Админка</NuxtLink>
        <div ref="notificationsWrap" class="auth-bar__notifications">
          <button
            type="button"
            class="auth-bar__notifications-toggle"
            aria-haspopup="true"
            :aria-expanded="isNotificationsOpen"
            :aria-label="
              unreadNotifications
                ? `Уведомления, непрочитанных: ${unreadNotifications}`
                : 'Уведомления'
            "
            title="Уведомления"
            @click="toggleNotifications"
          >
            <svg class="auth-bar__notifications-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M18 9a6 6 0 0 0-12 0c0 4.5-1.8 6-2.5 6.8-.3.4 0 .7.5.7h16c.5 0 .8-.3.5-.7C19.8 15 18 13.5 18 9Z"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M10 20a2.2 2.2 0 0 0 4 0"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span
              v-if="unreadNotifications"
              class="auth-bar__badge auth-bar__notifications-badge"
              aria-hidden="true"
            >
              {{ unreadNotifications }}
            </span>
          </button>
          <div
            v-if="isNotificationsOpen"
            class="auth-bar__notifications-panel"
            role="region"
            aria-label="Уведомления"
          >
            <p v-if="!notifications.length" class="auth-bar__notifications-empty">
              Пока нет уведомлений
            </p>
            <ul v-else class="auth-bar__notifications-list">
              <li v-for="item in notifications" :key="item.id">
                <NuxtLink
                  class="auth-bar__notification"
                  :to="notificationLink(item)"
                  @click="isNotificationsOpen = false"
                >
                  <span class="auth-bar__notification-title">
                    {{
                      item.type === 'reply'
                        ? `${item.actorName} ответил на ваш комментарий`
                        : `${item.actorName} оставил комментарий`
                    }}
                  </span>
                  <span class="auth-bar__notification-track">{{ item.trackName }}</span>
                  <span v-if="item.commentText" class="auth-bar__notification-text">
                    {{ item.commentText }}
                  </span>
                </NuxtLink>
              </li>
            </ul>
          </div>
        </div>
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
/* Сетка, а не flex-перенос: логотип слева, имя пользователя прижато вправо,
   ссылки и кнопки — в последней колонке. Колонка имени сжимается, поэтому
   длинное имя обрезается многоточием, а не ломает строку.
   flex: 0 0 auto — шапка живёт внутри flex-колонки страницы (например, .page
   на карте высотой в экран): без этого при нехватке высоты её сжимает и
   второй ряд с кнопками вылезает за пределы карточки */
.auth-bar {
  display: grid;
  flex: 0 0 auto;
  grid-template-columns: auto minmax(0, 1fr) minmax(0, auto);
  align-items: center;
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

/* Ссылки и кнопка входа уходят вправо; на узком экране переносятся под логотип */
.auth-bar__nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 14px;
  min-width: 0;
}

/* Гостю nav — единственный элемент после логотипа: занимает все колонки справа,
   чтобы пустая колонка не сдвигала кнопку входа от правого края */
.auth-bar__logo + .auth-bar__nav {
  grid-column: 2 / -1;
}

.auth-bar__user {
  display: inline-flex;
  align-items: center;
  justify-self: end;
  gap: 6px;
  max-width: 100%;
  min-width: 0;
  border-radius: 999px;
  color: var(--stone);
  font-size: 13px;
  text-decoration: none;
}

/* Длинное имя не ломает строку с логотипом: обрезается многоточием */
.auth-bar__user-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.auth-bar__user:hover {
  color: var(--night);
  text-decoration: none;
}

.auth-bar__user:hover strong {
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 5px;
}

.auth-bar__user:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.auth-bar__user strong {
  color: var(--night);
  font-weight: 700;
}

.auth-bar__user .auth-bar__badge {
  margin-left: 0;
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

/* Гостю «Войти» — главная кнопка шапки: только коралловая рамка, без заливки */
.auth-bar__link--login {
  padding: 8px 18px;
  border: 2px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font-size: 14px;
  font-weight: 700;
  transition: transform 0.2s ease, background 0.2s ease;
}

.auth-bar__link--login:hover {
  color: var(--night);
  text-decoration: none;
  background: color-mix(in srgb, var(--coral) 10%, transparent);
  transform: translateY(-2px);
}

.auth-bar__link--login:active {
  transform: translateY(0);
}

/* Уведомления: кнопка в шапке и выпадающий список под ней */
.auth-bar__notifications {
  position: relative;
}

.auth-bar__notifications-toggle {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--stone);
  cursor: pointer;
  transition: color 0.15s ease;
}

.auth-bar__notifications-toggle:hover {
  color: var(--night);
}

.auth-bar__notifications-toggle:focus-visible {
  border-radius: 999px;
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.auth-bar__notifications-icon {
  display: block;
  width: 22px;
  height: 22px;
}

.auth-bar__notifications-badge {
  position: absolute;
  top: -2px;
  right: -6px;
  margin-left: 0;
  pointer-events: none;
}

.auth-bar__notifications-panel {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 60;
  width: min(320px, calc(100vw - 32px));
  max-height: 360px;
  overflow-y: auto;
  padding: 8px;
  border: 1px solid var(--line-soft);
  border-radius: 14px;
  background: var(--surface);
  box-shadow: var(--shadow-floating);
}

.auth-bar__notifications-empty {
  margin: 0;
  padding: 10px;
  color: var(--stone);
  font-size: 13px;
}

.auth-bar__notifications-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.auth-bar__notification {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 10px;
  color: var(--night);
  text-decoration: none;
}

.auth-bar__notification:hover {
  background: var(--surface-soft);
}

.auth-bar__notification:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.auth-bar__notification-title {
  font-size: 13px;
  font-weight: 700;
}

.auth-bar__notification-track,
.auth-bar__notification-text {
  color: var(--stone);
  font-size: 12px;
  line-height: 1.4;
}

.auth-bar__notification-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Планшет и телефон: в первой строке логотип и имя пользователя, а ссылки и
   кнопки уходят на вторую строку во всю ширину шапки */
@media (max-width: 860px) {
  .auth-bar {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .auth-bar__user + .auth-bar__nav {
    grid-column: 1 / -1;
    justify-content: flex-start;
    gap: 10px 14px;
  }

  /* Ссылки прижаты влево, а «Выйти» — к правому краю второй строки */
  .auth-bar__user + .auth-bar__nav .auth-bar__button {
    margin-left: auto;
  }
}

/* Узкий экран: логотип поменьше, чтобы шапка не занимала пол-экрана */
@media (max-width: 600px) {
  .auth-bar__logo-image {
    height: 36px;
  }
}
</style>
