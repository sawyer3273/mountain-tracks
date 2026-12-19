<script setup>
import { toMessage } from '~/utils/trackApi'

// Страница «Друзья»: принятые друзья и входящие/исходящие заявки. Все проверки
// прав и лимиты — на сервере, здесь только вкладки, поиск и кнопки действий
usePageSeo({
  title: 'Друзья — Трекаем',
  description: 'Друзья и заявки в друзья на Трекаем: подтверждение, отказ и поиск по списку.'
})

const { data: sessionData, refresh: refreshSession } = await useFetch('/api/auth/me', {
  key: 'auth-session'
})
const user = computed(() => sessionData.value?.user ?? null)

const TABS = [
  { id: 'friends', label: 'Друзья', countKey: 'friendsCount' },
  { id: 'incoming', label: 'Входящие', countKey: 'incomingCount' },
  { id: 'outgoing', label: 'Исходящие', countKey: 'outgoingCount' }
]

const tab = ref('friends')
const q = ref('')
const items = ref([])
const total = ref(0)
const nextCursor = ref(null)
const counts = ref({ friendsCount: 0, incomingCount: 0, outgoingCount: 0 })
const isLoading = ref(false)
const isLoadingMore = ref(false)
const errorMessage = ref('')
const actionError = ref('')
const busyKey = ref('')

let requestSeq = 0
let searchTimer = null

function tabCount(tabId) {
  const meta = TABS.find((item) => item.id === tabId)
  return meta ? Number(counts.value[meta.countKey]) || 0 : 0
}

function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' }).format(date)
}

function profileLink(username) {
  return `/u/${encodeURIComponent(username)}`
}

function itemKey(item) {
  return item.id ? `request-${item.id}` : `friend-${item.user?.username || item.username || item.name}`
}

// У друга карточка лежит прямо в элементе, у заявки — в поле user
function cardOf(item) {
  return item?.user || item || {}
}

async function loadList({ more = false } = {}) {
  if (!user.value) return

  const seq = ++requestSeq
  const currentTab = tab.value
  const query = { tab: currentTab, limit: 12 }

  if (q.value.trim()) query.q = q.value.trim()
  if (more && nextCursor.value) query.cursor = nextCursor.value

  actionError.value = ''

  if (more) {
    isLoadingMore.value = true
  } else {
    isLoading.value = true
    errorMessage.value = ''
    nextCursor.value = null
  }

  try {
    const response = await $fetch('/api/friends', { query })
    if (seq !== requestSeq) return

    counts.value = response?.counts || counts.value

    const list = currentTab === 'friends' ? response?.friends || [] : response?.requests || []
    items.value = more ? [...items.value, ...list] : list
    total.value = Number(response?.total) || items.value.length
    nextCursor.value = response?.nextCursor || null
  } catch (error) {
    if (seq !== requestSeq) return
    if (more) {
      actionError.value = toMessage(error, 'Не удалось загрузить следующую страницу')
    } else {
      errorMessage.value = toMessage(error, 'Не удалось загрузить друзей')
      items.value = []
    }
  } finally {
    if (seq === requestSeq) {
      isLoading.value = false
      isLoadingMore.value = false
    }
  }
}

function selectTab(tabId) {
  if (tab.value === tabId) return

  tab.value = tabId
  q.value = ''
  items.value = []
  total.value = 0
  nextCursor.value = null
  loadList()
}

watch(q, () => {
  if (searchTimer) clearTimeout(searchTimer)

  searchTimer = setTimeout(() => {
    searchTimer = null
    loadList()
  }, 300)
})

watch(
  user,
  (value) => {
    requestSeq += 1
    items.value = []
    total.value = 0
    nextCursor.value = null
    errorMessage.value = ''
    actionError.value = ''
    if (value) {
      counts.value = {
        friendsCount: Number(value.friendsCount) || 0,
        incomingCount: Number(value.incomingFriendRequests) || 0,
        outgoingCount: Number(value.outgoingFriendRequests) || 0
      }
      loadList()
    }
  },
  { immediate: true }
)

async function afterAction() {
  await Promise.all([loadList(), refreshSession().catch(() => {})])
}

async function acceptRequest(item) {
  if (!item?.id || busyKey.value) return

  busyKey.value = itemKey(item)
  try {
    await $fetch(`/api/friends/requests/${encodeURIComponent(item.id)}/accept`, { method: 'POST' })
    await afterAction()
  } catch (error) {
    actionError.value = toMessage(error, 'Не удалось принять заявку')
  } finally {
    busyKey.value = ''
  }
}

async function declineRequest(item) {
  if (!item?.id || busyKey.value) return
  if (!window.confirm('Отклонить заявку? Повторно отправить её можно будет через 30 дней.')) return

  busyKey.value = itemKey(item)
  try {
    await $fetch(`/api/friends/requests/${encodeURIComponent(item.id)}/decline`, { method: 'POST' })
    await afterAction()
  } catch (error) {
    actionError.value = toMessage(error, 'Не удалось отклонить заявку')
  } finally {
    busyKey.value = ''
  }
}

async function cancelRequest(item) {
  if (!item?.id || busyKey.value) return
  if (!window.confirm('Отменить заявку в друзья?')) return

  busyKey.value = itemKey(item)
  try {
    await $fetch(`/api/friends/requests/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
    await afterAction()
  } catch (error) {
    actionError.value = toMessage(error, 'Не удалось отменить заявку')
  } finally {
    busyKey.value = ''
  }
}

async function removeFriend(item) {
  const username = item?.username || item?.user?.username
  if (!username || busyKey.value) return
  if (!window.confirm(`Удалить @${username} из друзей?`)) return

  busyKey.value = itemKey(item)
  try {
    await $fetch(`/api/friends/${encodeURIComponent(username)}`, { method: 'DELETE' })
    await afterAction()
  } catch (error) {
    actionError.value = toMessage(error, 'Не удалось удалить из друзей')
  } finally {
    busyKey.value = ''
  }
}

const emptyText = computed(() => {
  if (q.value.trim()) return 'Никого не нашли по запросу.'

  if (tab.value === 'incoming') return 'Входящих заявок нет.'
  if (tab.value === 'outgoing') return 'Исходящих заявок нет.'

  return 'Друзей пока нет. Откройте чужой профиль и нажмите «Добавить в друзья».'
})

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})
</script>

<template>
  <main class="friends-page">
    <AuthBar />

    <section v-if="!user" class="friends-card friends-card--narrow">
      <h1 class="friends-title">Друзья</h1>
      <p class="friends-hint">Нужно войти, чтобы смотреть друзей и заявки.</p>
      <NuxtLink class="friends-button" to="/login">Войти</NuxtLink>
    </section>

    <template v-else>
      <header class="friends-head">
        <div>
          <h1 class="friends-title">Друзья</h1>
          <p class="friends-hint">Принятые друзья, входящие и исходящие заявки.</p>
        </div>
        <NuxtLink v-if="user.username" class="friends-link" :to="profileLink(user.username)">
          Открыть профиль →
        </NuxtLink>
      </header>

      <section class="friends-card" aria-label="Друзья и заявки">
        <div class="friends-tabs" role="tablist" aria-label="Разделы друзей">
          <button
            v-for="item in TABS"
            :key="item.id"
            type="button"
            role="tab"
            class="friends-tab"
            :class="{ 'friends-tab--active': tab === item.id }"
            :aria-selected="tab === item.id"
            @click="selectTab(item.id)"
          >
            {{ item.label }}
            <span v-if="tabCount(item.id)" class="friends-tab__count">{{ tabCount(item.id) }}</span>
          </button>
        </div>

        <label class="friends-search">
          <span class="friends-search__label">Поиск по списку</span>
          <input
            v-model="q"
            type="search"
            placeholder="Имя или @username"
            maxlength="80"
            :disabled="isLoading && !items.length"
          />
        </label>

        <p v-if="isLoading && !items.length" class="friends-hint friends-hint--center">
          Загружаем…
        </p>
        <p v-else-if="errorMessage" class="friends-error" role="alert">{{ errorMessage }}</p>
        <p v-else-if="!items.length" class="friends-hint friends-hint--center">{{ emptyText }}</p>

        <ul v-else class="friends-list" role="tabpanel">
          <li
            v-for="item in items"
            :key="itemKey(item)"
            class="friends-item"
          >
            <UserAvatar
              :name="cardOf(item).name || 'Пользователь'"
              :username="cardOf(item).username || ''"
              :avatar-url="cardOf(item).avatarUrl || ''"
              :rank-key="cardOf(item).rankKey || ''"
              :size="44"
            />
            <div class="friends-item__info">
              <NuxtLink
                v-if="cardOf(item).username"
                class="friends-item__name"
                :to="profileLink(cardOf(item).username)"
              >
                {{ cardOf(item).name || cardOf(item).username }}
              </NuxtLink>
              <span v-else class="friends-item__name">
                {{ cardOf(item).name || 'Пользователь' }}
              </span>
              <span class="friends-item__meta">
                {{ cardOf(item).username ? `@${cardOf(item).username}` : 'Скрытый профиль' }}
                <template v-if="tab === 'friends' && item.since">
                  · друзья с {{ formatDate(item.since) }}
                </template>
                <template v-if="tab !== 'friends' && item.createdAt">
                  · {{ formatDate(item.createdAt) }}
                </template>
              </span>
            </div>
            <div class="friends-item__actions">
              <template v-if="tab === 'friends'">
                <button
                  v-if="item.username"
                  type="button"
                  class="friends-button friends-button--ghost"
                  :disabled="Boolean(busyKey)"
                  @click="removeFriend(item)"
                >
                  {{ busyKey === itemKey(item) ? 'Удаляем…' : 'Удалить из друзей' }}
                </button>
              </template>
              <template v-else-if="tab === 'incoming'">
                <button
                  type="button"
                  class="friends-button"
                  :disabled="Boolean(busyKey)"
                  @click="acceptRequest(item)"
                >
                  {{ busyKey === itemKey(item) ? 'Сохраняем…' : 'Принять' }}
                </button>
                <button
                  type="button"
                  class="friends-button friends-button--ghost"
                  :disabled="Boolean(busyKey)"
                  @click="declineRequest(item)"
                >
                  Отклонить
                </button>
              </template>
              <template v-else>
                <button
                  type="button"
                  class="friends-button friends-button--ghost"
                  :disabled="Boolean(busyKey)"
                  @click="cancelRequest(item)"
                >
                  {{ busyKey === itemKey(item) ? 'Отменяем…' : 'Отменить заявку' }}
                </button>
              </template>
            </div>
          </li>
        </ul>

        <div v-if="nextCursor" class="friends-more">
          <button
            type="button"
            class="friends-button friends-button--ghost"
            :disabled="isLoadingMore"
            @click="loadList({ more: true })"
          >
            {{ isLoadingMore ? 'Загружаем…' : 'Показать ещё' }}
          </button>
        </div>

        <p v-if="actionError" class="friends-error" role="alert">{{ actionError }}</p>
        <p v-if="total && !isLoading" class="friends-total">
          Всего: {{ total }}
        </p>
      </section>
    </template>
  </main>
</template>

<style scoped>
.friends-page {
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

.friends-page > * {
  box-sizing: border-box;
  width: 100%;
  max-width: 860px;
  margin-right: auto;
  margin-left: auto;
}

.friends-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px 16px;
  margin-top: 4px;
}

.friends-title {
  margin: 0;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.friends-hint {
  margin: 4px 0 0;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.45;
}

.friends-hint--center {
  padding: 14px 0;
  text-align: center;
}

.friends-link {
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 700;
  text-decoration: none;
}

.friends-link:hover {
  text-decoration: underline;
}

.friends-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.friends-card--narrow {
  max-width: 520px;
  margin-top: 24px;
}

.friends-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.friends-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--stone);
  font: 700 13px/1.2 var(--f);
  cursor: pointer;
}

.friends-tab--active {
  border-color: var(--night);
  background: var(--night);
  color: var(--surface);
}

.friends-tab__count {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--coral);
  color: var(--night);
  font-size: 11px;
  font-weight: 800;
}

.friends-search {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.friends-search__label {
  color: var(--stone);
  font-size: 12px;
  font-weight: 700;
}

.friends-search input {
  box-sizing: border-box;
  width: 100%;
  padding: 9px 11px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  color: var(--night);
  font: 400 14px/1.4 var(--f);
}

.friends-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.friends-item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--line-soft);
  border-radius: 14px;
  background: var(--surface-soft);
}

.friends-item__info {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.friends-item__name {
  color: var(--night);
  font-size: 14px;
  font-weight: 700;
  text-decoration: none;
  overflow-wrap: anywhere;
}

a.friends-item__name:hover {
  text-decoration: underline;
}

.friends-item__meta {
  color: var(--stone);
  font-size: 12px;
  line-height: 1.35;
}

.friends-item__actions {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.friends-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px 14px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: 700 13px/1.2 var(--f);
  text-decoration: none;
  cursor: pointer;
}

.friends-button:hover:not(:disabled) {
  background: color-mix(in srgb, var(--coral) 10%, transparent);
}

.friends-button--ghost {
  border-color: var(--line);
  background: transparent;
}

.friends-button--ghost:hover:not(:disabled) {
  background: var(--surface-soft);
  filter: none;
}

.friends-button:disabled {
  cursor: progress;
  opacity: 0.55;
}

.friends-tab:focus-visible,
.friends-link:focus-visible,
.friends-button:focus-visible,
.friends-search input:focus-visible,
.friends-item a:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.friends-error {
  margin: 0;
  color: var(--coral-ink, #b3341f);
  font-size: 13px;
  font-weight: 600;
}

.friends-more {
  display: flex;
  justify-content: center;
}

.friends-total {
  margin: 0;
  color: var(--stone);
  font-size: 12px;
  text-align: right;
}

@media (max-width: 700px) {
  .friends-page {
    padding: 10px 12px 32px;
  }

  .friends-item {
    flex-wrap: wrap;
  }

  .friends-item__actions {
    width: 100%;
    justify-content: flex-start;
    padding-left: 54px;
  }
}
</style>

