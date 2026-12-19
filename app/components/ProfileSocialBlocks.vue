<script setup>
// Блоки «Друзья» и «С кем ходил» в публичном профиле. Видимость приходит с
// сервера (social), данные подгружаем на клиенте; «Показать всех» открывает
// модалку с поиском и догрузкой страниц, у компании — ещё и общие треки
const props = defineProps({
  username: { type: String, required: true },
  social: { type: Object, default: () => ({}) },
  isOwner: { type: Boolean, default: false }
})

const friends = reactive({
  items: [],
  total: null,
  nextCursor: null,
  loading: false,
  loaded: false,
  error: ''
})
const companions = reactive({
  items: [],
  total: null,
  nextCursor: null,
  loading: false,
  loaded: false,
  error: ''
})

const modal = reactive({
  open: false,
  type: 'friends',
  q: '',
  items: [],
  total: null,
  nextCursor: null,
  loading: false,
  error: '',
  companion: null,
  tracks: null,
  tracksLoading: false,
  tracksError: ''
})

let searchTimer = null
let modalRequestId = 0

const canViewFriends = computed(() => Boolean(props.social?.friends?.canViewList))
const canViewCompanions = computed(() => Boolean(props.social?.companions?.canViewList))
const friendsCount = computed(() => {
  const fromHeader = props.social?.friends?.count
  if (typeof fromHeader === 'number') return fromHeader
  return friends.loaded && typeof friends.total === 'number' ? friends.total : null
})
const companionsCount = computed(() =>
  companions.loaded && typeof companions.total === 'number' ? companions.total : null
)
const modalTitle = computed(() => (modal.type === 'friends' ? 'Друзья' : 'С кем ходил'))
const friendsUrl = computed(() => `/api/users/${encodeURIComponent(props.username)}/friends`)
const companionsUrl = computed(() => `/api/users/${encodeURIComponent(props.username)}/companions`)

function errorText(err, fallback) {
  return err?.data?.message || err?.statusMessage || fallback
}

function profileLink(card) {
  return { path: `/u/${encodeURIComponent(card.username)}` }
}

function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' }).format(date)
}

function formatKm(value) {
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(Number(value) || 0)} км`
}

function formatM(value) {
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Number(value) || 0)} м`
}

function openCompanionModal(card) {
  if (!card?.username || !card.canShowTracks) return

  modal.open = true
  modal.type = 'companions'
  modal.q = ''
  modal.items = []
  modal.total = null
  modal.nextCursor = null
  modal.loading = false
  modal.error = ''
  modal.companion = null
  modal.tracks = null
  modal.tracksError = ''
  document.body.style.overflow = 'hidden'
  openCompanionTracks(card)
}

async function loadFriendsBlock() {
  if (!canViewFriends.value) return
  friends.loading = true
  friends.error = ''

  try {
    const data = await $fetch(friendsUrl.value, { query: { limit: 8 } })
    friends.items = Array.isArray(data.friends) ? data.friends : []
    friends.total = typeof data.total === 'number' ? data.total : null
    friends.nextCursor = data.nextCursor ?? null
    friends.loaded = true
  } catch (err) {
    friends.error = errorText(err, 'Не удалось загрузить друзей')
  } finally {
    friends.loading = false
  }
}

async function loadCompanionsBlock() {
  if (!canViewCompanions.value) return
  companions.loading = true
  companions.error = ''

  try {
    const data = await $fetch(companionsUrl.value, { query: { limit: 8 } })
    companions.items = Array.isArray(data.companions) ? data.companions : []
    companions.total = typeof data.total === 'number' ? data.total : null
    companions.nextCursor = data.nextCursor ?? null
    companions.loaded = true
  } catch (err) {
    companions.error = errorText(err, 'Не удалось загрузить список')
  } finally {
    companions.loading = false
  }
}

function resetBlocks() {
  friends.items = []
  friends.total = null
  friends.nextCursor = null
  friends.loaded = false
  friends.error = ''
  companions.items = []
  companions.total = null
  companions.nextCursor = null
  companions.loaded = false
  companions.error = ''
}

function openModal(type) {
  modal.open = true
  modal.type = type
  modal.q = ''
  modal.items = []
  modal.total = null
  modal.nextCursor = null
  modal.error = ''
  modal.companion = null
  modal.tracks = null
  modal.tracksError = ''
  document.body.style.overflow = 'hidden'
  loadModalPage(true)
}

function closeModal() {
  if (!modal.open) return
  modal.open = false
  modal.companion = null
  modal.tracks = null
  document.body.style.overflow = ''
}

async function loadModalPage(reset = false) {
  const requestId = ++modalRequestId
  modal.loading = true
  modal.error = ''

  try {
    const query = { limit: 12 }
    if (modal.q.trim()) query.q = modal.q.trim()
    if (!reset && modal.nextCursor) query.cursor = modal.nextCursor

    const url = modal.type === 'friends' ? friendsUrl.value : companionsUrl.value
    const data = await $fetch(url, { query })
    if (requestId !== modalRequestId) return

    const items = modal.type === 'friends'
      ? (Array.isArray(data.friends) ? data.friends : [])
      : (Array.isArray(data.companions) ? data.companions : [])

    modal.items = reset ? items : [...modal.items, ...items]
    modal.total = typeof data.total === 'number' ? data.total : null
    modal.nextCursor = data.nextCursor ?? null
  } catch (err) {
    if (requestId !== modalRequestId) return
    modal.error = errorText(err, 'Не удалось загрузить список')
  } finally {
    if (requestId === modalRequestId) modal.loading = false
  }
}

function onSearchInput() {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    modal.nextCursor = null
    loadModalPage(true)
  }, 300)
}

function loadMoreModal() {
  if (modal.loading || !modal.nextCursor) return
  loadModalPage(false)
}

async function openCompanionTracks(card) {
  if (!card?.username || !card.canShowTracks) return
  modal.companion = card
  modal.tracks = null
  modal.tracksError = ''
  modal.tracksLoading = true

  try {
    const data = await $fetch(
      `${companionsUrl.value}/${encodeURIComponent(card.username)}/tracks`
    )
    modal.tracks = Array.isArray(data.tracks) ? data.tracks : []
  } catch (err) {
    modal.tracksError = errorText(err, 'Не удалось загрузить общие треки')
  } finally {
    modal.tracksLoading = false
  }
}

function backToCompanions() {
  modal.companion = null
  modal.tracks = null
  modal.tracksError = ''
  if (!modal.items.length) loadModalPage(true)
}

function onKeydown(event) {
  if (event.key === 'Escape') closeModal()
}

onMounted(() => {
  loadFriendsBlock()
  loadCompanionsBlock()
  document.addEventListener('keydown', onKeydown)
})

watch(
  () => props.username,
  () => {
    resetBlocks()
    closeModal()
    loadFriendsBlock()
    loadCompanionsBlock()
  }
)

// После действий с дружбой страница перечитывает профиль — обновляем и списки
watch(
  () => props.social,
  () => {
    resetBlocks()
    loadFriendsBlock()
    loadCompanionsBlock()
  },
  { deep: true }
)

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
  document.removeEventListener('keydown', onKeydown)
  if (modal.open) document.body.style.overflow = ''
})
</script>

<template>
  <template v-if="canViewFriends || canViewCompanions">
    <section
      v-if="canViewFriends"
      class="profile-panel profile-social"
      aria-labelledby="profile-friends-title"
    >
      <div class="profile-panel__head">
        <h2 id="profile-friends-title" class="profile-panel__title">
          Друзья
          <span v-if="friendsCount !== null" class="profile-panel__count">{{ friendsCount }}</span>
        </h2>
        <button
          v-if="friends.loaded && (friends.nextCursor || (friends.total !== null && friends.total > 8))"
          type="button"
          class="profile-social__more"
          @click="openModal('friends')"
        >
          Показать всех
        </button>
      </div>
      <p v-if="friends.loading && !friends.loaded" class="profile-panel__hint">Загружаем друзей…</p>
      <p v-else-if="friends.error" class="profile-panel__hint" role="alert">{{ friends.error }}</p>
      <p v-else-if="friends.loaded && !friends.items.length" class="profile-panel__empty">
        Пока нет друзей
      </p>
      <ul v-else-if="friends.items.length" class="profile-social__list">
        <li
          v-for="(item, index) in friends.items.slice(0, 8)"
          :key="item.username || `friend-${index}`"
          class="profile-social__item"
        >
          <UserAvatar
            :name="item.name"
            :username="item.username || ''"
            :avatar-url="item.avatarUrl || ''"
            :rank-key="item.rankKey || ''"
            :size="40"
          />
          <div class="profile-social__info">
            <NuxtLink v-if="item.username" class="profile-social__name" :to="profileLink(item)">
              {{ item.name }}
            </NuxtLink>
            <span v-else class="profile-social__name">{{ item.name }}</span>
            <span class="profile-social__meta">
              {{ item.username ? `@${item.username}` : 'Скрытый профиль' }}
            </span>
          </div>
        </li>
      </ul>
    </section>

    <section
      v-if="canViewCompanions"
      class="profile-panel profile-social"
      aria-labelledby="profile-companions-title"
    >
      <div class="profile-panel__head">
        <h2 id="profile-companions-title" class="profile-panel__title">
          С кем ходил
          <span v-if="companionsCount !== null" class="profile-panel__count">
            {{ companionsCount }}
          </span>
        </h2>
        <button
          v-if="companions.loaded && (companions.nextCursor || (companions.total !== null && companions.total > 8))"
          type="button"
          class="profile-social__more"
          @click="openModal('companions')"
        >
          Показать всех
        </button>
      </div>
      <p v-if="companions.loading && !companions.loaded" class="profile-panel__hint">
        Загружаем список…
      </p>
      <p v-else-if="companions.error" class="profile-panel__hint" role="alert">
        {{ companions.error }}
      </p>
      <p v-else-if="companions.loaded && !companions.items.length" class="profile-panel__empty">
        Пока нет совместных походов
      </p>
      <ul v-else-if="companions.items.length" class="profile-social__list">
        <li
          v-for="(item, index) in companions.items.slice(0, 8)"
          :key="item.username || `companion-${index}`"
          class="profile-social__item"
        >
          <UserAvatar
            :name="item.name"
            :username="item.username || ''"
            :avatar-url="item.avatarUrl || ''"
            :rank-key="item.rankKey || ''"
            :size="40"
          />
          <div class="profile-social__info">
            <NuxtLink v-if="item.username" class="profile-social__name" :to="profileLink(item)">
              {{ item.name }}
            </NuxtLink>
            <span v-else class="profile-social__name">{{ item.name }}</span>
            <span class="profile-social__meta">
              Совместных походов: {{ item.tracksCount || 0 }}
              <template v-if="item.lastTogetherAt">
                · последний {{ formatDate(item.lastTogetherAt) }}
              </template>
            </span>
          </div>
          <div class="profile-social__actions">
            <span v-if="item.isFriend" class="profile-social__tag">Друг</span>
            <button
              v-if="item.canShowTracks && item.username"
              type="button"
              class="profile-social__link-button"
              @click="openCompanionModal(item)"
            >
              Общие треки
            </button>
          </div>
        </li>
      </ul>
    </section>
  </template>

  <Teleport to="body">
    <div v-if="modal.open" class="social-modal" @click.self="closeModal">
      <div class="social-modal__dialog" role="dialog" aria-modal="true" :aria-label="modalTitle">
        <header class="social-modal__bar">
          <h2 class="social-modal__title">
            {{ modalTitle }}
            <span v-if="modal.total !== null" class="social-modal__count">({{ modal.total }})</span>
          </h2>
          <button type="button" class="social-modal__close" aria-label="Закрыть" @click="closeModal">
            ✕
          </button>
        </header>

        <template v-if="modal.companion">
          <div class="social-modal__companion-head">
            <button type="button" class="social-modal__back" @click="backToCompanions">
              ← К списку
            </button>
            <UserAvatar
              :name="modal.companion.name"
              :username="modal.companion.username || ''"
              :avatar-url="modal.companion.avatarUrl || ''"
              :rank-key="modal.companion.rankKey || ''"
              :size="32"
            />
            <strong>{{ modal.companion.name }}</strong>
          </div>
          <p v-if="modal.tracksLoading" class="social-modal__hint">Загружаем общие треки…</p>
          <p v-else-if="modal.tracksError" class="social-modal__hint" role="alert">
            {{ modal.tracksError }}
          </p>
          <p v-else-if="modal.tracks && !modal.tracks.length" class="social-modal__empty">
            Общих походов нет
          </p>
          <ul v-else-if="modal.tracks" class="social-modal__tracks">
            <li v-for="track in modal.tracks" :key="track.id">
              <NuxtLink
                class="social-modal__track"
                :to="
                  track.slug
                    ? `/track/${encodeURIComponent(track.slug)}`
                    : { path: '/map', query: { user: track.ownerUsername, track: track.id } }
                "
                @click="closeModal"
              >
                <strong>{{ track.name || 'Без названия' }}</strong>
                <span class="social-modal__track-meta">
                  {{ track.ownerName }}
                  <template v-if="track.startedAt"> · {{ formatDate(track.startedAt) }}</template>
                  · {{ formatKm(track.distanceKm) }} · {{ formatM(track.ascentM) }}
                </span>
              </NuxtLink>
            </li>
          </ul>
        </template>

        <template v-else>
          <label class="social-modal__search">
            <span class="social-modal__search-label">Поиск</span>
            <input
              v-model="modal.q"
              type="search"
              placeholder="Имя или @username"
              maxlength="80"
              @input="onSearchInput"
            />
          </label>
          <p v-if="modal.loading && !modal.items.length" class="social-modal__hint">Загружаем…</p>
          <p v-else-if="modal.error" class="social-modal__hint" role="alert">{{ modal.error }}</p>
          <p v-else-if="!modal.loading && !modal.items.length" class="social-modal__empty">
            Никого не нашли
          </p>
          <ul v-if="modal.items.length" class="social-modal__list">
            <li
              v-for="(item, index) in modal.items"
              :key="`${modal.type}-${item.username || index}`"
              class="social-modal__item"
            >
              <UserAvatar
                :name="item.name"
                :username="item.username || ''"
                :avatar-url="item.avatarUrl || ''"
                :rank-key="item.rankKey || ''"
                :size="36"
              />
              <div class="social-modal__info">
                <NuxtLink v-if="item.username" class="social-modal__name" :to="profileLink(item)" @click="closeModal">
                  {{ item.name }}
                </NuxtLink>
                <span v-else class="social-modal__name">{{ item.name }}</span>
                <span class="social-modal__meta">
                  {{ item.username ? `@${item.username}` : 'Скрытый профиль' }}
                  <template v-if="modal.type === 'companions'">
                    · Совместных походов: {{ item.tracksCount || 0 }}
                  </template>
                </span>
              </div>
              <div v-if="modal.type === 'companions'" class="profile-social__actions">
                <span v-if="item.isFriend" class="profile-social__tag">Друг</span>
                <button
                  v-if="item.canShowTracks && item.username"
                  type="button"
                  class="profile-social__link-button"
                  @click="openCompanionTracks(item)"
                >
                  Общие треки
                </button>
              </div>
            </li>
          </ul>
          <div v-if="modal.nextCursor" class="social-modal__more">
            <button type="button" :disabled="modal.loading" @click="loadMoreModal">
              {{ modal.loading ? 'Загружаем…' : 'Показать ещё' }}
            </button>
          </div>
        </template>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Базовые классы панели профиля: у компонента несколько корневых узлов,
   поэтому стили страницы профиля до них не доходят */
.profile-panel {
  padding: 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.profile-panel__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  margin-bottom: 12px;
}

.profile-panel__title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.profile-panel__count {
  color: var(--stone);
  font-size: 13px;
  font-weight: 600;
}

.profile-panel__hint,
.profile-panel__empty {
  margin: 0;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.5;
}

.profile-panel__empty {
  padding: 18px 0;
  text-align: center;
}

.profile-social {
  box-sizing: border-box;
  width: 100%;
  max-width: 1180px;
  margin-right: auto;
  margin-left: auto;
}

.profile-social__more,
.profile-social__link-button,
.social-modal__more button,
.social-modal__back,
.social-modal__close {
  padding: 6px 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: 700 12px/1.2 var(--f);
  cursor: pointer;
}

.profile-social__more:hover,
.profile-social__link-button:hover,
.social-modal__more button:hover,
.social-modal__back:hover,
.social-modal__close:hover {
  background: var(--surface-soft);
}

.profile-social__more:focus-visible,
.profile-social__link-button:focus-visible,
.social-modal__more button:focus-visible,
.social-modal__back:focus-visible,
.social-modal__close:focus-visible,
.social-modal__search input:focus-visible,
.social-modal__item a:focus-visible,
.social-modal__track:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.profile-social__list,
.social-modal__list,
.social-modal__tracks {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.profile-social__list {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.profile-social__item,
.social-modal__item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 14px;
  background: var(--surface-soft);
}

.profile-social__info,
.social-modal__info {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.profile-social__name,
.social-modal__name {
  color: var(--night);
  font-size: 14px;
  font-weight: 700;
  text-decoration: none;
  overflow-wrap: anywhere;
}

a.profile-social__name:hover,
a.social-modal__name:hover {
  text-decoration: underline;
}

.profile-social__meta,
.social-modal__meta,
.social-modal__track-meta {
  color: var(--stone);
  font-size: 12px;
  line-height: 1.35;
}

.profile-social__actions {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}

.profile-social__tag {
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--lime-soft);
  color: var(--night);
  font-size: 11px;
  font-weight: 700;
}

.profile-social__link-button {
  background: transparent;
}

.social-modal {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  background: color-mix(in srgb, var(--night) 55%, transparent);
}

.social-modal__dialog {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(680px, 100%);
  max-height: 86vh;
  padding: 16px;
  overflow-y: auto;
  border-radius: var(--r);
  background: var(--surface);
  color: var(--night);
  font-family: var(--f);
  box-shadow: var(--shadow-panel);
}

.social-modal__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.social-modal__title {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
}

.social-modal__count {
  color: var(--stone);
  font-size: 13px;
  font-weight: 600;
}

.social-modal__close {
  width: 32px;
  height: 32px;
  padding: 0;
}

.social-modal__companion-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.social-modal__back {
  margin-right: auto;
}

.social-modal__search {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.social-modal__search-label {
  color: var(--stone);
  font-size: 12px;
  font-weight: 700;
}

.social-modal__search input {
  box-sizing: border-box;
  width: 100%;
  padding: 9px 11px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  color: var(--night);
  font: 400 14px/1.4 var(--f);
}

.social-modal__hint,
.social-modal__empty {
  margin: 0;
  padding: 10px 0;
  color: var(--stone);
  font-size: 13px;
  text-align: center;
}

.social-modal__track {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  background: var(--surface-soft);
  color: var(--night);
  text-decoration: none;
}

.social-modal__track:hover {
  background: var(--coral-soft);
}

.social-modal__more {
  display: flex;
  justify-content: center;
  padding-top: 4px;
}

.social-modal__more button:disabled {
  cursor: progress;
  opacity: 0.55;
}

@media (max-width: 700px) {
  .profile-panel {
    padding: 12px;
  }

  .profile-social__list {
    grid-template-columns: minmax(0, 1fr);
  }

  .profile-social__item {
    flex-wrap: wrap;
  }

  .profile-social__actions {
    flex-direction: row;
    align-items: center;
    width: 100%;
    justify-content: flex-start;
    padding-left: 50px;
  }

  .social-modal {
    align-items: flex-end;
    padding: 0;
  }

  .social-modal__dialog {
    width: 100%;
    max-height: 92vh;
    border-radius: 18px 18px 0 0;
  }
}
</style>
