<script setup>
import { badgeRankColor } from '#shared/utils/badges'

const route = useRoute()
const requestEvent = useRequestEvent()
const requestFetch = useRequestFetch()
const username = computed(() => String(route.params.username ?? '').trim().toLowerCase())
const baseUrl = computed(() => `/api/users/${encodeURIComponent(username.value)}`)
const kilometersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const metersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
// День в формате нужен, чтобы месяц встал в родительный падеж: «августа», а не «август»
const monthYearFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric'
})

async function fetchJson(url) {
  try {
    // На SSR пробрасываем cookie, чтобы владелец сразу видел свои скрытые блоки
    return await requestFetch(url)
  } catch (error) {
    return {
      __failed: true,
      statusCode: error?.statusCode || error?.status || 500,
      ...(error?.data ?? {})
    }
  }
}

const { data: pageData, refresh: refreshProfile } = await useAsyncData(
  `public-profile:${username.value}`,
  async () => {
    const profileResponse = await fetchJson(baseUrl.value)

    if (profileResponse.redirectTo) return { redirectTo: profileResponse.redirectTo }
    if (profileResponse.__failed || profileResponse.ok === false) {
      return {
        failure: {
          statusCode: profileResponse.statusCode || 404,
          hidden: Boolean(profileResponse.hidden),
          membersOnly: Boolean(profileResponse.membersOnly),
          reason: profileResponse.reason || '',
          message: profileResponse.message || 'Пользователь не найден'
        }
      }
    }

    const profile = profileResponse.profile
    const [stats, activity, badges, tracks, photos] = await Promise.all([
      profile.blocks?.stats ? fetchJson(`${baseUrl.value}/stats`) : Promise.resolve(null),
      profile.blocks?.calendar ? fetchJson(`${baseUrl.value}/activity`) : Promise.resolve(null),
      profile.blocks?.stats ? fetchJson(`${baseUrl.value}/badges`) : Promise.resolve(null),
      fetchJson(`${baseUrl.value}/tracks?profile=1`),
      fetchJson(`${baseUrl.value}/photos?profile=1`)
    ])

    return {
      profile,
      relation: profileResponse.relation ?? null,
      social: profileResponse.social ?? null,
      oldestHikeAt: profileResponse.oldestHikeAt ?? null,
      stats: stats?.__failed ? null : stats,
      activity: activity?.__failed ? null : activity,
      badges: badges?.__failed ? null : badges,
      tracks: tracks?.__failed ? { tracks: [], total: 0, years: [], nextCursor: null } : tracks,
      photos: photos?.__failed ? { photos: [], total: 0, nextCursor: null } : photos
    }
  },
  { watch: [username] }
)

if (pageData.value?.redirectTo) {
  await navigateTo(pageData.value.redirectTo, { redirectCode: 301, replace: true })
}

const failure = computed(() => pageData.value?.failure ?? null)
const profile = computed(() => pageData.value?.profile ?? null)
const oldestHikeAt = computed(() => pageData.value?.oldestHikeAt ?? null)

if (import.meta.server && failure.value && requestEvent) {
  setResponseStatus(requestEvent, failure.value.statusCode || 404)
}

const statsYear = ref('all')
const stats = ref(null)
const statsLoading = ref(false)
const activity = computed(() => pageData.value?.activity ?? null)
const badgesData = computed(() => pageData.value?.badges ?? null)
const rankColor = computed(() => badgeRankColor(badgesData.value?.summary?.rank?.key))
const rankTitle = computed(() => badgesData.value?.summary?.rank?.title || '')
// Достижения и ранг переехали на отдельную страницу пользователя
const badgesLink = computed(
  () => `/u/${encodeURIComponent(profile.value?.username || username.value)}/badges`
)
const trackSort = ref('date')
const trackYear = ref('all')
const trackDifficulty = ref([])
const tracksData = ref({ tracks: [], total: 0, years: [], nextCursor: null })
const pendingTracks = ref([])
const privateTracks = ref([])
const tracksLoading = ref(false)
const moreTracksLoading = ref(false)
const photosData = ref({ photos: [], total: 0, nextCursor: null })
const morePhotosLoading = ref(false)
// Фото, открытое в модалке на весь экран: null — модалка закрыта
const lightboxPhoto = ref(null)

function applyPageData(data) {
  statsYear.value = 'all'
  trackSort.value = 'date'
  trackYear.value = 'all'
  trackDifficulty.value = []
  stats.value = data?.stats ?? null
  tracksData.value = data?.tracks ?? { tracks: [], total: 0, years: [], nextCursor: null }
  pendingTracks.value = tracksData.value.pendingTracks ?? []
  privateTracks.value = tracksData.value.privateTracks ?? []
  photosData.value = data?.photos ?? { photos: [], total: 0, nextCursor: null }
  lightboxPhoto.value = null
}

watch(pageData, applyPageData, { immediate: true })

// Входящие заявки на участие в моих треках: та же очередь, что и счётчик в шапке
const {
  requests: joinRequests,
  errorMessage: joinError,
  loadJoinRequests,
  decideJoinRequest
} = useJoinRequests()
const joinBusyKey = ref('')
const joinActionError = ref('')

watch(
  () => profile.value?.isOwner === true,
  (isOwner) => {
    joinActionError.value = ''

    if (isOwner) loadJoinRequests(true)
  },
  { immediate: true }
)

async function decideJoin(request, decision) {
  joinBusyKey.value = `${decision}:${request.trackId}:${request.userId}`
  joinActionError.value = ''

  try {
    await decideJoinRequest(request.trackId, request.userId, decision)
  } catch (error) {
    joinActionError.value =
      error?.data?.message || 'Не удалось обработать заявку, попробуйте ещё раз'
  } finally {
    joinBusyKey.value = ''
  }
}

const years = computed(() => stats.value?.years ?? tracksData.value.years ?? [])
const summary = computed(() => stats.value?.summary ?? null)
const records = computed(() => stats.value?.records ?? null)
const achievements = computed(() => stats.value?.achievements ?? [])

async function loadStats() {
  if (!profile.value?.blocks?.stats) return
  statsLoading.value = true
  const query = statsYear.value === 'all' ? '' : `?year=${statsYear.value}`
  const data = await fetchJson(`${baseUrl.value}/stats${query}`)
  if (!data?.__failed) stats.value = data
  statsLoading.value = false
}

function onTrackDifficultyChange(levels) {
  trackDifficulty.value = Array.isArray(levels) ? levels : []
  loadTracks()
}

async function loadTracks() {
  tracksLoading.value = true
  const query = new URLSearchParams({ profile: '1', sort: trackSort.value })
  if (trackYear.value !== 'all') query.set('year', trackYear.value)
  if (trackDifficulty.value.length) query.set('difficulty', trackDifficulty.value.join(','))
  const data = await fetchJson(`${baseUrl.value}/tracks?${query.toString()}`)
  if (!data?.__failed) {
    tracksData.value = { ...data, tracks: Array.isArray(data.tracks) ? data.tracks : [] }
  }
  tracksLoading.value = false
}

async function loadMoreTracks() {
  if (moreTracksLoading.value || !tracksData.value.nextCursor) return
  moreTracksLoading.value = true
  const query = new URLSearchParams({
    profile: '1',
    sort: trackSort.value,
    cursor: tracksData.value.nextCursor
  })
  if (trackYear.value !== 'all') query.set('year', trackYear.value)
  if (trackDifficulty.value.length) query.set('difficulty', trackDifficulty.value.join(','))
  const data = await fetchJson(`${baseUrl.value}/tracks?${query.toString()}`)
  if (!data?.__failed) {
    tracksData.value = {
      ...tracksData.value,
      tracks: [...tracksData.value.tracks, ...(data.tracks ?? [])],
      nextCursor: data.nextCursor ?? null
    }
  }
  moreTracksLoading.value = false
}

async function loadMorePhotos() {
  if (morePhotosLoading.value || !photosData.value.nextCursor) return
  morePhotosLoading.value = true
  const data = await fetchJson(
    `${baseUrl.value}/photos?profile=1&cursor=${encodeURIComponent(photosData.value.nextCursor)}`
  )
  if (!data?.__failed) {
    photosData.value = {
      ...photosData.value,
      photos: [...photosData.value.photos, ...(data.photos ?? [])],
      nextCursor: data.nextCursor ?? null
    }
  }
  morePhotosLoading.value = false
}
function formatKm(value) {
  return `${kilometersFormat.format(Number(value) || 0)} км`
}

function formatMeters(value) {
  return `${metersFormat.format(Number(value) || 0)} м`
}

function formatMonthYear(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = monthYearFormat.formatToParts(date)
  const month = parts.find((part) => part.type === 'month')?.value
  const year = parts.find((part) => part.type === 'year')?.value
  if (!month || !year) return ''
  return `${month} ${year} г.`
}

function trackLink(track) {
  if (track.slug) return `/track/${encodeURIComponent(track.slug)}`

  return {
    path: '/map',
    query: profile.value?.isOwner
      ? { track: track.id }
      : { user: username.value, track: track.id }
  }
}

function openPhoto(photo) {
  lightboxPhoto.value = photo
}

function formatPhotoDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' }).format(date)
}

function linkName(link) {
  if (link.kind === 'website') {
    return link.url.replace(/^https?:\/\//, '').replace(/\/$/, '')
  }

  let path = ''
  try {
    path = new URL(link.url).pathname
  } catch {
    path = ''
  }
  const handle = path.split('/').filter(Boolean)[0] || ''
  if (!handle) return PROFILE_LINK_LABELS[link.kind] || 'Ссылка'

  return link.kind === 'vk' ? handle : `@${handle}`
}

function linkLabel(link) {
  if (link.kind === 'website') return linkName(link)
  return `${PROFILE_LINK_LABELS[link.kind] || 'Ссылка'}: ${linkName(link)}`
}

const origin = useRequestURL().origin
const canonicalUrl = computed(() => `${origin}/u/${encodeURIComponent(profile.value?.username || username.value)}`)
const isPublicIndexable = computed(() => Boolean(profile.value && profile.value.visibility === 'public'))
const seoTitle = computed(() =>
  profile.value
    ? `${profile.value.name} (@${profile.value.username}) на Трекаем`
    : failure.value?.hidden
      ? 'Профиль скрыт — Трекаем'
      : 'Пользователь не найден — Трекаем'
)
const seoDescription = computed(() => {
  if (profile.value?.bio) return profile.value.bio.slice(0, 160)
  if (summary.value) {
    return `${summary.value.count} походов, ${formatKm(summary.value.distanceKm)}, набор ${formatMeters(summary.value.ascentM)} — профиль @${profile.value.username} на Трекаем`
  }
  return profile.value
    ? `Публичный профиль @${profile.value.username} на Трекаем`
    : 'Публичный профиль пользователя на Трекаем'
})
const ogImage = computed(() => {
  if (profile.value?.avatarUrl) {
    const path = profile.value.avatarUrl.replace(/\/avatar\/\d+$/, '/avatar/512')
    return `${origin}${path}`
  }
  return `${origin}/og-image.png`
})

useSeoMeta({
  title: () => seoTitle.value,
  description: () => seoDescription.value,
  ogTitle: () => seoTitle.value,
  ogDescription: () => seoDescription.value,
  ogType: 'profile',
  ogUrl: () => canonicalUrl.value,
  ogImage: () => ogImage.value,
  ogImageAlt: () => (profile.value ? `Аватар ${profile.value.name}` : 'Трекаем'),
  twitterCard: 'summary_large_image',
  twitterTitle: () => seoTitle.value,
  twitterDescription: () => seoDescription.value,
  twitterImage: () => ogImage.value,
  robots: () => (isPublicIndexable.value ? 'index, follow' : 'noindex, nofollow')
})

useHead(() => ({
  link: profile.value ? [{ rel: 'canonical', href: canonicalUrl.value }] : [],
  script: isPublicIndexable.value && profile.value
    ? [
        {
          type: 'application/ld+json',
          key: 'profile-person-jsonld',
          innerHTML: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Person',
            name: profile.value.name,
            alternateName: `@${profile.value.username}`,
            description: seoDescription.value,
            url: canonicalUrl.value,
            image: profile.value.avatarUrl ? `${origin}${profile.value.avatarUrl}` : undefined,
            sameAs: (profile.value.links ?? []).map((link) => link.url)
          })
        }
      ]
    : []
}))
</script>

<template>
  <main class="profile-page">
    <AuthBar />

    <section v-if="failure" class="profile-state" :class="{ 'profile-state--hidden': failure.hidden }">
      <div class="profile-state__icon" aria-hidden="true">{{ failure.hidden ? '🙈' : '🧭' }}</div>
      <h1 class="profile-state__title">
        {{ failure.hidden ? 'Профиль скрыт' : failure.membersOnly ? 'Профиль доступен только вошедшим' : 'Пользователь не найден' }}
      </h1>
      <p class="profile-state__text">
        {{
          failure.hidden
            ? 'Владелец закрыл публичный доступ к своему профилю.'
            : failure.membersOnly
              ? 'Войдите в аккаунт, чтобы посмотреть этот профиль.'
              : 'Проверьте адрес или найдите пользователя на карте.'
        }}
      </p>
      <div class="profile-state__actions">
        <NuxtLink
          v-if="failure.membersOnly"
          class="profile-button"
          :to="{ path: '/login', query: { redirect: route.fullPath } }"
        >
          Войти
        </NuxtLink>
        <NuxtLink class="profile-button profile-button--ghost" to="/map">К карте</NuxtLink>
      </div>
    </section>

    <template v-else-if="profile">
      <header class="profile-header">
        <UserAvatar
          :name="profile.name"
          :username="profile.username"
          :avatar-url="profile.avatarUrl"
          :size="96"
          :rank-color="rankColor"
        />
        <div class="profile-header__main">
          <p class="profile-header__eyebrow">@{{ profile.username }}</p>
          <div class="profile-header__title">
            <h1 class="profile-header__name">{{ profile.name }}</h1>
            <span v-if="rankTitle" class="profile-header__rank">
              <span
                class="profile-header__rank-dot"
                :class="{ 'profile-header__rank-dot--empty': !rankColor }"
                :style="rankColor ? { '--rank-color': rankColor } : null"
                aria-hidden="true"
              />
              Ранг: <strong>{{ rankTitle }}</strong>
            </span>
            <NuxtLink
              v-if="profile.blocks?.stats"
              class="profile-header__badges-link"
              :to="badgesLink"
            >
              Достижения
            </NuxtLink>
          </div>
          <p v-if="profile.bio" class="profile-header__bio">{{ profile.bio }}</p>
          <p v-else class="profile-header__bio profile-header__bio--empty">
            Пользователь ещё ничего не рассказал о себе
          </p>
          <div class="profile-header__meta">
            <span v-if="profile.region" class="profile-header__chip">Регион: {{ profile.region }}</span>
            <span v-if="oldestHikeAt" class="profile-header__chip">
              Ходит с {{ formatMonthYear(oldestHikeAt) }}
            </span>
            <a
              v-for="link in profile.links"
              :key="link.url"
              class="profile-header__link"
              :class="link.kind !== 'website' ? `profile-header__link--${link.kind}` : ''"
              :href="link.url"
              :title="linkLabel(link)"
              :aria-label="linkLabel(link)"
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              <svg
                v-if="link.kind === 'telegram'"
                class="profile-header__link-icon"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  d="M21.9 4.4 2.9 11.7c-1.3.5-1.3 1.3-.2 1.6l4.9 1.5 11.3-7.1c.5-.3 1-.1.6.2l-9.2 8.3-.3 4.9c.5 0 .7-.2 1-.5l2.4-2.3 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.5c.3-1.3-.5-1.9-1.4-1.5Z"
                  fill="currentColor"
                />
              </svg>
              <svg
                v-else-if="link.kind === 'vk'"
                class="profile-header__link-icon"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <rect
                  x="2.5"
                  y="2.5"
                  width="19"
                  height="19"
                  rx="5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                />
                <text
                  x="12"
                  y="15.6"
                  text-anchor="middle"
                  font-family="Arial, sans-serif"
                  font-size="9"
                  font-weight="700"
                  fill="currentColor"
                >
                  VK
                </text>
              </svg>
              <svg
                v-else-if="link.kind === 'instagram'"
                class="profile-header__link-icon"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <rect
                  x="3"
                  y="3"
                  width="18"
                  height="18"
                  rx="5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                />
                <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2" />
                <circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" />
              </svg>
              <span>{{ linkName(link) }}</span>
            </a>
          </div>
        </div>
        <div class="profile-header__actions">
          <NuxtLink v-if="profile.isOwner" class="profile-button" to="/settings/profile">
            Редактировать
          </NuxtLink>
          <!-- Кнопка дружбы: состояние и права приходят с сервера вместе с профилем -->
          <div v-if="!profile.isOwner" class="profile-header__social-slot">
            <ProfileFriendButton
              :username="profile.username"
              :relation="pageData?.relation"
              @updated="refreshProfile"
            />
          </div>
        </div>
      </header>

      <section v-if="profile.blocks?.stats && summary" class="profile-summary" aria-label="Сводка по походам">
        <div class="profile-summary__item">
          <span class="profile-summary__value">{{ summary.count }}</span>
          <span class="profile-summary__label">Походов</span>
        </div>
        <div class="profile-summary__item">
          <span class="profile-summary__value">{{ kilometersFormat.format(summary.distanceKm) }}</span>
          <span class="profile-summary__label">Километров</span>
        </div>
        <div class="profile-summary__item">
          <span class="profile-summary__value">{{ numberFormat.format(summary.ascentM) }}</span>
          <span class="profile-summary__label">Набор высоты, м</span>
        </div>
        <div class="profile-summary__item">
          <span class="profile-summary__value">{{ summary.photoCount }}</span>
          <span class="profile-summary__label">Фото</span>
        </div>
      </section>

      <section
        v-if="profile.isOwner && (joinRequests.length || joinError)"
        class="profile-panel profile-join-requests"
        aria-labelledby="profile-join-requests-title"
      >
        <h2 id="profile-join-requests-title" class="profile-panel__title">
          Заявки на добавление в трек
          <span v-if="joinRequests.length" class="profile-panel__count">{{ joinRequests.length }}</span>
        </h2>

        <p v-if="joinError" class="profile-join-requests__error" role="alert">{{ joinError }}</p>

        <ul v-if="joinRequests.length" class="profile-join-requests__list">
          <li
            v-for="request in joinRequests"
            :key="`${request.trackId}:${request.userId}`"
            class="profile-join-requests__item"
          >
            <p class="profile-join-requests__text">
              <strong>{{ request.username }}</strong> хочет присоединиться к треку
              «{{ request.trackName }}»
            </p>
            <div class="profile-join-requests__actions">
              <button
                type="button"
                class="profile-button profile-button--approve"
                :disabled="Boolean(joinBusyKey)"
                @click="decideJoin(request, 'approve')"
              >
                Принять
              </button>
              <button
                type="button"
                class="profile-button profile-button--ghost"
                :disabled="Boolean(joinBusyKey)"
                @click="decideJoin(request, 'reject')"
              >
                Отклонить
              </button>
            </div>
          </li>
        </ul>

        <p v-if="joinActionError" class="profile-join-requests__error" role="alert">
          {{ joinActionError }}
        </p>
      </section>

      <ClientOnly v-if="profile.blocks?.map">
        <ProfileTracksMap :username="profile.username" :is-owner="profile.isOwner" />
        <template #fallback>
          <section class="profile-panel profile-panel--fallback">Загружаем карту походов…</section>
        </template>
      </ClientOnly>

      <section
        v-if="profile.isOwner && (pendingTracks.length || privateTracks.length)"
        class="profile-panel profile-owner-hidden"
        aria-labelledby="profile-owner-hidden-title"
      >
        <h2 id="profile-owner-hidden-title" class="profile-panel__title">Скрытые треки</h2>
        <p class="profile-panel__hint">
          Этот блок виден только вам: ваши заявки на участие, ожидающие подтверждения, и приватные
          треки не показываются другим.
        </p>
        <template v-if="pendingTracks.length">
          <h3 class="profile-owner-hidden__subtitle">Ждут подтверждения</h3>
          <div class="profile-track-grid profile-track-grid--compact">
          <ProfileTrackCard
            v-for="track in pendingTracks"
            :key="`pending:${track.id}`"
            :track="track"
            :username="profile.username"
            status="pending"
          />
          </div>
        </template>
        <template v-if="privateTracks.length">
          <h3 class="profile-owner-hidden__subtitle">Приватные треки</h3>
          <div class="profile-track-grid profile-track-grid--compact">
            <ProfileTrackCard
              v-for="track in privateTracks"
              :key="`private:${track.id}`"
              :track="track"
              :username="profile.username"
              status="private"
            />
          </div>
        </template>
      </section>

      <section class="profile-panel" aria-labelledby="profile-tracks-title">
        <div class="profile-panel__head">
          <h2 id="profile-tracks-title" class="profile-panel__title">
            Походы <span class="profile-panel__count">{{ tracksData.total }}</span>
          </h2>
          <div class="profile-filters">
            <label class="profile-filters__field">
              <span>Год</span>
              <select v-model="trackYear" :disabled="tracksLoading" @change="loadTracks">
                <option value="all">Все годы</option>
                <option v-for="year in years" :key="year" :value="String(year)">{{ year }}</option>
              </select>
            </label>
            <label class="profile-filters__field">
              <span>Сортировка</span>
              <select v-model="trackSort" :disabled="tracksLoading" @change="loadTracks">
                <option value="date">По дате</option>
                <option value="length">По длине</option>
                <option value="difficulty_asc">Сложность: по возрастанию</option>
                <option value="difficulty_desc">Сложность: по убыванию</option>
              </select>
            </label>
          </div>
        </div>

        <div class="profile-difficulty">
          <span class="profile-difficulty__label">Сложность</span>
          <TrackFilters
            :levels="trackDifficulty"
            :show-sort="false"
            @update:levels="onTrackDifficultyChange"
          />
        </div>

        <p v-if="tracksLoading" class="profile-panel__hint">Загружаем походы…</p>
        <p v-else-if="!tracksData.tracks.length" class="profile-panel__empty">
          {{ trackDifficulty.length ? 'Нет походов с выбранной сложностью' : 'Пока нет походов' }}
        </p>
        <div v-else class="profile-track-grid">
          <ProfileTrackCard
            v-for="track in tracksData.tracks"
            :key="track.id"
            :track="track"
            :username="profile.username"
          />
        </div>

        <div v-if="tracksData.nextCursor" class="profile-more">
          <button
            type="button"
            class="profile-button profile-button--ghost"
            :disabled="moreTracksLoading"
            @click="loadMoreTracks"
          >
            {{ moreTracksLoading ? 'Загружаем…' : 'Показать ещё' }}
          </button>
        </div>
      </section>

      <section class="profile-panel" aria-labelledby="profile-photos-title">
        <div class="profile-panel__head">
          <h2 id="profile-photos-title" class="profile-panel__title">
            Фотографии <span class="profile-panel__count">{{ photosData.total }}</span>
          </h2>
        </div>
        <p v-if="!photosData.photos.length" class="profile-panel__empty">Пока нет фото</p>
        <div v-else class="profile-photos">
          <button
            v-for="photo in photosData.photos"
            :key="photo.id"
            type="button"
            class="profile-photos__item"
            :aria-label="`Открыть фото${photo.trackName ? ` из трека ${photo.trackName}` : ''}`"
            @click="openPhoto(photo)"
          >
            <img
              class="profile-photos__image"
              :src="photo.thumbUrl"
              :alt="photo.caption || `Фото из трека ${photo.trackName || 'без названия'}`"
              loading="lazy"
              decoding="async"
            />
            <span v-if="photo.takenAt || photo.trackName" class="profile-photos__meta">
              <span v-if="photo.takenAt">{{ formatPhotoDate(photo.takenAt) }}</span>
              <span v-if="photo.trackName">{{ photo.trackName }}</span>
            </span>
          </button>
        </div>
        <div v-if="photosData.nextCursor" class="profile-more">
          <button
            type="button"
            class="profile-button profile-button--ghost"
            :disabled="morePhotosLoading"
            @click="loadMorePhotos"
          >
            {{ morePhotosLoading ? 'Загружаем…' : 'Показать ещё фото' }}
          </button>
        </div>
      </section>

      <ProfileActivityCalendar
        v-if="profile.blocks?.calendar && activity"
        :username="profile.username"
        :activity="activity"
      />

      <section v-if="profile.blocks?.stats && stats" class="profile-panel" aria-labelledby="profile-records-title">
        <div class="profile-panel__head">
          <h2 id="profile-records-title" class="profile-panel__title">Итоги и рекорды</h2>
          <div v-if="years.length" class="profile-years" role="group" aria-label="Период итогов">
            <button
              type="button"
              class="profile-years__button"
              :class="{ 'profile-years__button--active': statsYear === 'all' }"
              :aria-pressed="statsYear === 'all'"
              :disabled="statsLoading"
              @click="statsYear = 'all'; loadStats()"
            >
              Весь период
            </button>
            <button
              v-for="year in years"
              :key="year"
              type="button"
              class="profile-years__button"
              :class="{ 'profile-years__button--active': statsYear === String(year) }"
              :aria-pressed="statsYear === String(year)"
              :disabled="statsLoading"
              @click="statsYear = String(year); loadStats()"
            >
              {{ year }}
            </button>
          </div>
        </div>

        <p v-if="statsLoading" class="profile-panel__hint">Пересчитываем итоги…</p>
        <p v-else-if="!summary?.count" class="profile-panel__empty">Пока нет походов</p>
        <div v-else class="profile-records">
          <article class="profile-record">
            <h3 class="profile-record__title">Самый длинный поход</h3>
            <p v-if="records?.longest" class="profile-record__value">
              {{ formatKm(records.longest.distanceKm) }}
            </p>
            <NuxtLink v-if="records?.longest" class="profile-record__link" :to="trackLink(records.longest)">
              {{ records.longest.name }}
            </NuxtLink>
            <p v-else class="profile-record__muted">Нет данных</p>
          </article>
          <article class="profile-record">
            <h3 class="profile-record__title">Самый большой набор</h3>
            <p v-if="records?.highestAscent" class="profile-record__value">
              {{ formatMeters(records.highestAscent.ascentM) }}
            </p>
            <NuxtLink v-if="records?.highestAscent" class="profile-record__link" :to="trackLink(records.highestAscent)">
              {{ records.highestAscent.name }}
            </NuxtLink>
            <p v-else class="profile-record__muted">Нет данных</p>
          </article>
          <article class="profile-record">
            <h3 class="profile-record__title">Самое высокое место</h3>
            <p v-if="records?.highestPlace" class="profile-record__value">
              {{ formatMeters(records.highestPlace.elevationM) }}
            </p>
            <NuxtLink v-if="records?.highestPlace" class="profile-record__link" :to="trackLink(records.highestPlace)">
              {{ records.highestPlace.name }}
            </NuxtLink>
            <p v-else class="profile-record__muted">Нет данных о высоте</p>
          </article>
          <article class="profile-record">
            <h3 class="profile-record__title">Самый частый месяц</h3>
            <p v-if="records?.mostFrequentMonth" class="profile-record__value">
              {{ records.mostFrequentMonth.label }}
            </p>
            <p v-if="records?.mostFrequentMonth" class="profile-record__muted">
              Походов: {{ records.mostFrequentMonth.count }}
            </p>
            <p v-else class="profile-record__muted">Нет данных</p>
          </article>
        </div>
      </section>

      <PhotoLightbox
        v-if="lightboxPhoto"
        v-model:photo="lightboxPhoto"
        :photos="photosData.photos"
        @close="lightboxPhoto = null"
      />

      <ProfileSocialBlocks
        :username="profile.username"
        :social="pageData?.social"
        :is-owner="profile.isOwner"
      />
  <!--    <section v-if="profile.blocks?.stats && stats" class="profile-panel" aria-labelledby="profile-achievements-title">
        <h2 id="profile-achievements-title" class="profile-panel__title">Достижения без накрутки</h2>
        <p class="profile-panel__hint">Простые факты о ваших походах — без рейтингов и сравнения с другими.</p>
        <p v-if="!achievements.length" class="profile-panel__empty">Пока нет достижений — они появятся вместе с походами.</p>
        <ul v-else class="profile-achievements">
          <li v-for="item in achievements" :key="item.id" class="profile-achievements__item">
            <strong>{{ item.title }}</strong>
            <span>{{ item.text }}</span>
          </li>
        </ul>
      </section>

      <section v-if="profile.blocks?.region" class="profile-panel" aria-labelledby="profile-geography-title">
        <h2 id="profile-geography-title" class="profile-panel__title">География</h2>
        <p v-if="profile.region" class="profile-panel__hint">Регион из профиля: {{ profile.region }}</p>
        <ul v-if="stats?.geography?.available && stats.geography.regions?.length" class="profile-regions">
          <li v-for="region in stats.geography.regions" :key="region" class="profile-regions__item">
            {{ region }}
          </li>
        </ul>
        <p v-else class="profile-panel__hint">
          Список посещённых регионов появится позже. Регионы будут определяться по координатам
          треков через справочник или обратный геокодер — сейчас этот пункт оставлен под флагом.
        </p>
      </section>-->
    </template>
  </main>
</template>

<style scoped>
.profile-page {
  /* Блоки профиля — тот же кремовый фон #f8f7f3, что и карточки на странице трека;
     фон самой страницы остаётся бумажным */
  --surface: var(--tm-card);
  box-sizing: border-box;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 12px 16px 40px;
  background: var(--paper);
  color: var(--night);
  font-family: var(--f);
  -webkit-font-smoothing: antialiased;
}

.profile-page > * {
  box-sizing: border-box;
  width: 100%;
  max-width: 1180px;
  margin-right: auto;
  margin-left: auto;
}

.profile-page :deep(.auth-bar) {
  /* Общая верхняя панель остаётся белой, как на остальных страницах */
  --surface: #ffffff;
  width: 100%;
}

.profile-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 9px 16px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: 700 13px/1.2 var(--f);
  text-decoration: none;
  cursor: pointer;
  transition: filter 0.15s ease, background 0.15s ease;
}

.profile-button:hover {
  filter: brightness(0.97);
  background: var(--coral-soft);
}

.profile-button:focus-visible,
.profile-header__link:focus-visible,
.profile-filters select:focus-visible,
.profile-years__button:focus-visible,
.profile-record__link:focus-visible,
.profile-photos__item:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.profile-button:disabled {
  cursor: progress;
  opacity: 0.55;
}

.profile-button--ghost {
  border-color: var(--line);
}

.profile-button--approve {
  border-color: var(--lime);
  background: var(--lime);
}

.profile-button--approve:hover {
  background: var(--lime);
  filter: brightness(0.96);
}

.profile-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin-top: 32px;
  padding: 44px 20px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
  text-align: center;
}

.profile-state__icon {
  font-size: 42px;
  line-height: 1;
}

.profile-state__title {
  margin: 8px 0 0;
  font-size: 24px;
  font-weight: 800;
}

.profile-state__text {
  max-width: 460px;
  margin: 0;
  color: var(--stone);
  font-size: 14px;
  line-height: 1.5;
}

.profile-state__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 12px;
}

.profile-header {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: 16px 20px;
  padding: 20px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.profile-header__main {
  min-width: 0;
}

.profile-header__eyebrow {
  margin: 0 0 2px;
  color: var(--stone);
  font-size: 13px;
  font-weight: 700;
}

.profile-header__title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.profile-header__name {
  margin: 0;
  font-size: 26px;
  font-weight: 800;
  line-height: 1.15;
  overflow-wrap: anywhere;
}

.profile-header__rank {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 12px;
  white-space: nowrap;
}

.profile-header__rank strong {
  color: var(--night);
  font-weight: 700;
}

.profile-header__rank-dot {
  width: 10px;
  height: 10px;
  flex: none;
  border: 2px solid var(--rank-color, var(--line));
  border-radius: 50%;
  background: var(--surface);
}

.profile-header__rank-dot--empty {
  border-style: dashed;
}

.profile-header__badges-link {
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
}

.profile-header__badges-link:hover {
  text-decoration: underline;
}

.profile-header__badges-link:focus-visible {
  border-radius: 999px;
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.profile-header__bio {
  max-width: 680px;
  margin: 8px 0 0;
  font-size: 14px;
  line-height: 1.5;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.profile-header__bio--empty {
  color: var(--stone);
  font-style: italic;
}

.profile-header__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-top: 10px;
}

.profile-header__chip {
  padding: 4px 9px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 12px;
}

.profile-header__link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.profile-header__link-icon {
  width: 16px;
  height: 16px;
  flex: none;
}

.profile-header__link--telegram {
  color: #229ed9;
}

.profile-header__link--vk {
  color: #0077ff;
}

.profile-header__link--instagram {
  color: #e4405f;
}

.profile-header__link:hover {
  text-decoration: underline;
}

.profile-header__actions {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

.profile-header__social-slot {
  display: flex;
  justify-content: flex-end;
  min-width: 132px;
  min-height: 34px;
}

.profile-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.profile-summary__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 14px;
  border: 1px solid var(--line-soft);
  border-radius: 16px;
  /* Фон карточки — лёгкая горная текстура в цвете --tm-forest: два хребта,
     штриховка снежников и контуры высот сверху. SVG в data URI: без отдельного
     файла и лишнего запроса, тянется по размеру карточки и не мешает цифрам */
  background-color: var(--surface);
  background-image:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 120' preserveAspectRatio='none'%3E%3Cg fill='none' stroke='%23102b27' stroke-linecap='round'%3E%3Cpath d='M14 30 C 46 14 82 32 118 22 S 188 8 230 22 S 290 34 316 20' stroke-opacity='0.10'/%3E%3Cpath d='M26 44 C 60 32 92 46 128 38 S 198 26 240 38 S 292 46 308 36' stroke-opacity='0.07'/%3E%3C/g%3E%3Cpath d='M0 86 C 14 86 22 76 36 68 C 48 61 54 54 64 56 C 76 58 82 70 96 74 C 110 78 118 64 132 52 C 144 42 150 36 160 40 C 172 45 180 60 194 68 C 208 76 220 70 232 60 C 242 52 248 48 258 52 C 270 57 278 72 292 78 C 304 83 312 86 320 86 L320 120 L0 120 Z' fill='%23102b27' fill-opacity='0.045' stroke='%23102b27' stroke-opacity='0.16'/%3E%3Cpath d='M0 102 C 16 102 24 92 40 88 C 54 85 62 90 74 96 C 88 103 98 86 112 76 C 124 67 132 62 142 66 C 154 71 162 86 176 94 C 190 102 204 98 218 90 C 230 83 238 80 248 84 C 260 89 270 98 284 102 C 298 106 310 102 320 102 L320 120 L0 120 Z' fill='%23102b27' fill-opacity='0.065' stroke='%23102b27' stroke-opacity='0.22'/%3E%3Cpath d='M150 50 L146 57 M155 48 L152 55 M160 46 L160 54 M165 48 L168 55 M170 51 L174 57 M58 63 L55 69 M63 62 L62 68 M68 63 L71 69 M252 59 L249 66 M257 58 L256 65 M262 59 L265 65' fill='none' stroke='%23102b27' stroke-opacity='0.16' stroke-width='0.9' stroke-linecap='round'/%3E%3C/svg%3E"),
    linear-gradient(180deg, #fcfbf8 0%, var(--surface) 52%, #efede5 100%);
  background-repeat: no-repeat;
  background-position: center, center;
  background-size: 100% 100%, 100% 100%;
  box-shadow: var(--shadow-panel);
}

.profile-summary__value {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.profile-summary__label {
  color: var(--stone);
  font-size: 12px;
}


.profile-panel {
  padding: 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.profile-panel--fallback {
  min-height: 120px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--stone);
  font-size: 14px;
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

.profile-panel > .profile-panel__title {
  margin-bottom: 10px;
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

.profile-owner-hidden {
  border-color: var(--lime);
  background: color-mix(in srgb, var(--lime) 10%, var(--surface));
}

.profile-owner-hidden__subtitle {
  margin: 16px 0 8px;
  font-size: 14px;
  font-weight: 700;
}

.profile-join-requests__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.profile-join-requests__item {
  padding: 10px 12px;
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  background: var(--surface-soft);
}

.profile-join-requests__text {
  margin: 0 0 8px;
  font-size: 13px;
  line-height: 1.4;
}

.profile-join-requests__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.profile-join-requests__error {
  margin: 6px 0 0;
  color: var(--danger);
  font-size: 12px;
  line-height: 1.4;
}

.profile-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.profile-filters__field {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--stone);
  font-size: 12px;
}

.profile-filters select {
  padding: 5px 8px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--night);
  font: 600 12px/1.2 var(--f);
}

.profile-difficulty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.profile-difficulty__label {
  color: var(--stone);
  font-size: 12px;
}

.profile-track-grid {
  display: grid;
  grid-auto-rows: 1fr;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.profile-track-grid--compact {
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
}

.profile-more {
  display: flex;
  justify-content: center;
  margin-top: 14px;
}

.profile-photos {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
  gap: 10px;
}

.profile-photos__item {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: 14px;
  background: var(--surface-soft);
  color: var(--night);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.profile-photos__image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.2s ease;
}

.profile-photos__item:hover .profile-photos__image {
  transform: scale(1.03);
}

.profile-photos__meta {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 18px 8px 6px;
  background: linear-gradient(transparent, color-mix(in srgb, var(--night) 75%, transparent));
  color: var(--surface);
  font-size: 10px;
  line-height: 1.25;
}

.profile-photos__meta span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}


.profile-years {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.profile-years__button {
  padding: 6px 11px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: 700 12px/1.2 var(--f);
  cursor: pointer;
}

.profile-years__button--active {
  border-color: var(--night);
  background: var(--night);
  color: var(--surface);
}

.profile-years__button:disabled {
  opacity: 0.55;
  cursor: progress;
}

.profile-records {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.profile-record {
  padding: 12px;
  border: 1px solid var(--line-soft);
  border-radius: 14px;
  background: var(--surface-soft);
}

.profile-record__title {
  margin: 0 0 6px;
  color: var(--stone);
  font-size: 12px;
  font-weight: 600;
}

.profile-record__value {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
  overflow-wrap: anywhere;
}

.profile-record__link {
  display: inline-block;
  margin-top: 4px;
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.profile-record__link:hover {
  text-decoration: underline;
}

.profile-record__muted {
  margin: 4px 0 0;
  color: var(--stone);
  font-size: 12px;
}

.profile-achievements {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}

.profile-achievements__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  background: var(--lime-soft);
  font-size: 13px;
  line-height: 1.4;
}

.profile-achievements__item span {
  color: var(--stone);
  font-size: 12px;
}

.profile-regions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}

.profile-regions__item {
  padding: 5px 10px;
  border-radius: 999px;
  background: var(--surface-soft);
  font-size: 12px;
  font-weight: 600;
}

@media (max-width: 1024px) {
  .profile-summary {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .profile-track-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .profile-records {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 700px) {
  .profile-page {
    gap: 10px;
    padding: 8px 8px 28px;
  }

  .profile-header {
    grid-template-columns: auto minmax(0, 1fr);
    padding: 14px;
  }

  .profile-header__name {
    font-size: 22px;
  }

  .profile-header__actions {
    grid-column: 1 / -1;
    flex-direction: row;
    align-items: center;
    justify-content: flex-start;
  }

  .profile-header__social-slot {
    justify-content: flex-start;
    min-width: 0;
    min-height: 32px;
  }

  .profile-summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .profile-summary__item {
    padding: 11px;
  }

  .profile-summary__value {
    font-size: 19px;
  }

  .profile-panel {
    padding: 12px;
  }

  .profile-track-grid,
  .profile-track-grid--compact,
  .profile-records,
  .profile-achievements {
    grid-auto-rows: auto;
    grid-template-columns: minmax(0, 1fr);
  }

  .profile-photos {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

