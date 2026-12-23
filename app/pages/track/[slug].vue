<script setup>
import {
  SUMMIT_FALLBACK_RADIUS_M,
  SUMMIT_MIN_ELEVATION_M,
  SUMMIT_NEAR_RADIUS_M
} from '#shared/utils/summits'
import { resolveCoverPhotoId } from '#shared/utils/trackCover'
import { formatTrackDate } from '#shared/utils/trackDate'
import {
  TRACK_DESCRIPTION_MAX_LENGTH,
  validateTrackSlug
} from '#shared/utils/trackSlug'
import {
  appendTrackReverse,
  deleteTrack,
  removeTrackReverse,
  toMessage
} from '~/utils/trackApi'

const route = useRoute()
const requestFetch = useRequestFetch()
const requestEvent = useRequestEvent()
const slug = computed(() => String(route.params.slug ?? '').trim())

async function fetchTrackPage(value) {
  try {
    return await requestFetch(`/api/tracks/by-slug/${encodeURIComponent(value)}`)
  } catch (error) {
    return {
      __failed: true,
      statusCode: error?.statusCode || error?.status || 500,
      message: error?.data?.message || 'Трек не найден'
    }
  }
}

const { data: pageData, refresh } = await useAsyncData(
  `track-page:${slug.value}`,
  () => fetchTrackPage(slug.value),
  { watch: [slug] }
)

const redirectTarget = computed(() => pageData.value?.redirectTo || '')

if (redirectTarget.value) {
  await navigateTo(redirectTarget.value, { redirectCode: 301, replace: true })
}

watch(redirectTarget, async (target) => {
  if (target) await navigateTo(target, { redirectCode: 301, replace: true })
})

const failure = computed(() => {
  if (!pageData.value?.__failed) return null

  return {
    statusCode: Number(pageData.value.statusCode) || 404,
    message: pageData.value.message || 'Трек не найден'
  }
})
const track = computed(() => pageData.value?.track ?? null)
const segments = computed(() =>
  Array.isArray(pageData.value?.segments) ? pageData.value.segments : []
)
const photos = computed(() =>
  Array.isArray(pageData.value?.photos) ? pageData.value.photos : []
)
// Вершины рядом с треком: готовый список от сервера (server/utils/trackSummits.js),
// пустой — блок не показываем вовсе
const summits = computed(() =>
  Array.isArray(pageData.value?.summits) ? pageData.value.summits : []
)
const viewer = computed(() => pageData.value?.viewer ?? {})
const isPublicTrack = computed(() => pageData.value?.isPublic === true)

if (import.meta.server && requestEvent && failure.value) {
  setResponseStatus(requestEvent, failure.value.statusCode || 404)
}

const is3dOpen = ref(false)
const isPointsEditorOpen = ref(false)
const trackMapEl = ref(null)

// Наведение на профиль высоты показывает это место на 2D-карте трека
function onProfileHover(point) {
  trackMapEl.value?.showPoint(point)
}

function clearProfileHover() {
  trackMapEl.value?.clearPoint()
}

const hasSegments = computed(() =>
  segments.value.some((segment) => Array.isArray(segment) && segment.length > 1)
)

const kilometersFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
})
const metersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

const distanceText = computed(
  () => `${kilometersFormat.format(Number(track.value?.distanceKm) || 0)} км`
)
const ascentText = computed(() => `${metersFormat.format(Number(track.value?.ascentM) || 0)} м`)

// Подписи вершин: высота и ближайшее расстояние от вершины до линии трека
function summitElevationText(elevationM) {
  return `${metersFormat.format(Number(elevationM) || 0)} м`
}

function summitDistanceText(distanceM) {
  return `${metersFormat.format(Number(distanceM) || 0)} м от трека`
}
const trackDateText = computed(() =>
  formatTrackDate(track.value).replace(/ \(дата загрузки\)$/, '')
)
const visibilityLabel = computed(() => {
  if (track.value?.visibility === 'private') return 'Приватный'
  if (track.value?.visibility === 'hidden') return 'Скрытый'

  return 'Публичный'
})
const ownerLink = computed(() => {
  const owner = track.value?.owner
  if (!owner?.username || owner.profileHidden) return ''

  return `/u/${encodeURIComponent(owner.username)}`
})
const mapLink = computed(() =>
  track.value ? { path: '/map', query: { track: track.value.id } } : '/map'
)
// Сравнение открывается с этим треком как A: второй выбирается на странице
const compareLink = computed(() =>
  track.value
    ? `/compare?a=${encodeURIComponent(track.value.slug || track.value.id)}`
    : '/compare'
)
const downloadUrl = computed(() =>
  track.value
    ? `/api/users/${encodeURIComponent(track.value.ownerId)}/tracks/${encodeURIComponent(track.value.id)}`
    : '#'
)
const showParticipants = computed(
  () =>
    Boolean(track.value) &&
    (isPublicTrack.value || viewer.value.isOwner || viewer.value.isParticipant)
)
const participantTrack = computed(() =>
  track.value
    ? {
        id: track.value.id,
        ownerId: track.value.ownerId,
        name: track.value.name,
        participationStatus: viewer.value.participationStatus ?? null
      }
    : null
)

function openOwnerTracks() {
  if (ownerLink.value) navigateTo(ownerLink.value)
}

const isEditing = ref(false)
const descriptionDraft = ref('')
const coverPhotoIdDraft = ref('')
const slugDraft = ref('')
const visibilityDraft = ref('public')
const saveError = ref('')
const isSaving = ref(false)
const isDeleting = ref(false)
const deleteError = ref('')

function syncDraft() {
  descriptionDraft.value = track.value?.description ?? ''
  // Сохранённая обложка могла отвязаться от трека: тогда показываем автоматический выбор
  const selectedCover = track.value?.coverPhotoId ?? ''
  coverPhotoIdDraft.value = photos.value.some((photo) => photo.id === selectedCover)
    ? selectedCover
    : ''
  slugDraft.value = track.value?.slug ?? ''
  visibilityDraft.value = track.value?.visibility ?? 'public'
  saveError.value = ''
}

// В режиме редактирования не перетираем черновики полей: refresh() после действий
// вроде обратного пути обновляет трек, а несохранённые правки должны остаться
watch(
  track,
  () => {
    if (!isEditing.value) syncDraft()
  },
  { immediate: true }
)

const slugValidationError = computed(() => {
  if (!isEditing.value) return ''
  const value = slugDraft.value.trim().toLowerCase()
  if (value === track.value?.slug) return ''

  return validateTrackSlug(value)
})

// Редактор точек — тот же полноэкранный TrackEditor, что открывается с карты.
// Работает только со своим треком: сервер всё равно проверяет id + userId
function openPointsEditor() {
  if (!track.value || !viewer.value.isOwner) return

  is3dOpen.value = false
  isEditing.value = false
  isPointsEditorOpen.value = true
}

function closePointsEditor() {
  isPointsEditorOpen.value = false
}

// После сохранения точек или обложки перечитываем страницу: метрики, линия,
// профиль высоты и фото уже изменились на сервере
async function onTrackPointsSaved() {
  await refresh()
}

function startEdit() {
  syncDraft()
  isEditing.value = true
}

function cancelEdit() {
  isEditing.value = false
  syncDraft()
}

async function saveTrack() {
  if (!track.value || isSaving.value) return
  if (slugValidationError.value) {
    saveError.value = slugValidationError.value
    return
  }

  isSaving.value = true
  saveError.value = ''

  const previousSlug = track.value.slug
  const nextSlug = slugDraft.value.trim().toLowerCase()

  try {
    const response = await $fetch(`/api/tracks/${encodeURIComponent(track.value.id)}`, {
      method: 'PATCH',
      body: {
        description: descriptionDraft.value,
        coverPhotoId: coverPhotoIdDraft.value || null,
        slug: nextSlug,
        visibility: visibilityDraft.value
      }
    })
    isEditing.value = false
    if (response?.track?.slug && response.track.slug !== previousSlug) {
      await navigateTo(`/track/${encodeURIComponent(response.track.slug)}`, { replace: true })
    } else {
      await refresh()
    }
  } catch (error) {
    saveError.value = toMessage(error, 'Не удалось сохранить изменения')
  } finally {
    isSaving.value = false
  }
}

async function deleteCurrentTrack() {
  const current = track.value
  if (!current || isDeleting.value) return
  if (!window.confirm(`Удалить трек «${current.name}»? Это действие нельзя отменить.`)) return

  isDeleting.value = true
  deleteError.value = ''

  try {
    await deleteTrack(current.id)
    await navigateTo('/map', { replace: true })
  } catch (error) {
    deleteError.value = toMessage(error, 'Не удалось удалить трек')
  } finally {
    isDeleting.value = false
  }
}

// Обратный путь (только админ): «туда и обратно» из точек самого трека.
// Для зрителя трек при этом не отличается от обычного
const isReverseBusy = ref(false)
const reverseError = ref('')
const reverseNotice = ref('')
let reverseNoticeTimer = null

function showReverseNotice(text) {
  reverseNotice.value = text

  if (reverseNoticeTimer) clearTimeout(reverseNoticeTimer)
  reverseNoticeTimer = setTimeout(() => {
    reverseNotice.value = ''
    reverseNoticeTimer = null
  }, 4000)
}

onBeforeUnmount(() => {
  if (reverseNoticeTimer) clearTimeout(reverseNoticeTimer)
  reverseNoticeTimer = null
})

async function appendReverseTrack() {
  const current = track.value
  if (!current || isReverseBusy.value) return
  if (
    !window.confirm(
      `Добавить обратный путь к треку «${current.name}»? Вторая половина повторит первую ` +
        'в обратном порядке, старт и финиш совпадут, длина, набор высоты и сложность ' +
        'пересчитаются. Действие можно отменить.'
    )
  ) {
    return
  }

  isReverseBusy.value = true
  reverseError.value = ''
  reverseNotice.value = ''

  try {
    await appendTrackReverse(current.id)
    await refresh()
    showReverseNotice('Обратный путь добавлен, метрики пересчитаны')
  } catch (error) {
    reverseError.value = toMessage(error, 'Не удалось добавить обратный путь')
  } finally {
    isReverseBusy.value = false
  }
}

async function removeReverseTrack() {
  const current = track.value
  if (!current || isReverseBusy.value) return
  if (
    !window.confirm(
      `Убрать обратный путь у трека «${current.name}»? Вернётся исходная версия трека, ` +
        'метрики и сложность пересчитаются заново.'
    )
  ) {
    return
  }

  isReverseBusy.value = true
  reverseError.value = ''
  reverseNotice.value = ''

  try {
    await removeTrackReverse(current.id)
    await refresh()
    showReverseNotice('Обратный путь убран, метрики пересчитаны')
  } catch (error) {
    reverseError.value = toMessage(error, 'Не удалось убрать обратный путь')
  } finally {
    isReverseBusy.value = false
  }
}

const URL_SPLIT_RE = /(https?:\/\/[^\s<>"']+)/g

const descriptionBlocks = computed(() => {
  const text = String(track.value?.description ?? '').trim()
  if (!text) return []

  return text.split(/\n{2,}/).map((paragraph) =>
    paragraph
      .split(URL_SPLIT_RE)
      .filter(Boolean)
      .map((piece) => {
        if (!/^https?:\/\//.test(piece)) return { text: piece }
        const match = /^(https?:\/\/[^\s<>"']+?)([.,;:!?)]*)$/.exec(piece)
        const url = match ? match[1] : piece
        const tail = match ? match[2] : ''

        return { text: url, url, tail, isLink: true }
      })
  )
})

const origin = useRequestURL().origin
const canonicalUrl = computed(() => {
  const value = track.value?.slug || slug.value
  return `${origin}/track/${encodeURIComponent(value)}`
})
const seoTitle = computed(() =>
  track.value
    ? `${track.value.name} — трек на Трекаем`
    : failure.value
      ? 'Трек не найден — Трекаем'
      : 'Трек — Трекаем'
)
const summaryText = computed(() => {
  const current = track.value
  if (!current) return ''
  const parts = []
  if (trackDateText.value) parts.push(trackDateText.value)
  if (Number(current.distanceKm) > 0) parts.push(distanceText.value)
  if (Number(current.ascentM) > 0) parts.push(`набор ${ascentText.value}`)

  return parts.join(', ')
})
const seoDescription = computed(() => {
  if (!track.value) return failure.value?.message || 'Трек не найден на Трекаем'

  const text = String(track.value.description ?? '').replace(/\s+/g, ' ').trim()
  if (text) return text.slice(0, 160)

  return summaryText.value
    ? `${track.value.name}: ${summaryText.value}. Трек на Трекаем`
    : `Трек «${track.value.name}» на Трекаем`
})
const coverPhoto = computed(() => {
  const list = photos.value
  if (!list.length) return null
  const id = resolveCoverPhotoId(list, track.value?.coverPhotoId ?? null)

  return list.find((photo) => photo.id === id) ?? list[0]
})
const ogImage = computed(() => {
  const photo = coverPhoto.value
  if (photo?.photoUrl) return `${origin}${photo.photoUrl}`

  if (track.value?.owner?.avatarUrl) {
    return `${origin}${track.value.owner.avatarUrl.replace(/\/avatar\/\d+$/, '/avatar/512')}`
  }

  return `${origin}/og-image.png`
})
const ogImageAlt = computed(
  () => coverPhoto.value?.caption || track.value?.name || 'Трекаем'
)

useSeoMeta({
  title: () => seoTitle.value,
  description: () => seoDescription.value,
  ogTitle: () => seoTitle.value,
  ogDescription: () => seoDescription.value,
  ogType: 'article',
  ogUrl: () => canonicalUrl.value,
  ogImage: () => ogImage.value,
  ogImageAlt: () => ogImageAlt.value,
  twitterCard: 'summary_large_image',
  twitterTitle: () => seoTitle.value,
  twitterDescription: () => seoDescription.value,
  twitterImage: () => ogImage.value,
  robots: () =>
    isPublicTrack.value && track.value ? 'index, follow' : 'noindex, nofollow'
})

useHead(() => ({
  link: track.value ? [{ rel: 'canonical', href: canonicalUrl.value }] : [],
  script:
    isPublicTrack.value && track.value
      ? [
          {
            type: 'application/ld+json',
            key: 'track-trip-jsonld',
            innerHTML: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'TouristTrip',
              name: track.value.name,
              description: seoDescription.value,
              url: canonicalUrl.value,
              image: ogImage.value,
              datePublished: track.value.createdAt || undefined,
              author: track.value.owner
                ? {
                    '@type': 'Person',
                    name: track.value.owner.name,
                    url: ownerLink.value ? `${origin}${ownerLink.value}` : undefined
                  }
                : undefined
            }).replace(/</g, '\\u003c')
          }
        ]
      : []
}))
</script>

<template>
  <main class="track-page">
    <AuthBar />

    <section v-if="failure" class="track-state">
      <div class="track-state__icon" aria-hidden="true">🧭</div>
      <h1 class="track-state__title">Трек не найден</h1>
      <p class="track-state__text">
        Проверьте адрес или откройте трек на карте: возможно, он удалён или закрыт для просмотра.
      </p>
      <div class="track-state__actions">
        <NuxtLink class="track-button" to="/map">К карте</NuxtLink>
      </div>
    </section>

    <article v-else-if="track" class="track-article">
      <header class="track-header">
        <div class="track-header__main">
          <p class="track-header__eyebrow">
            Трек
            <template v-if="track.owner">
              ·
              <NuxtLink v-if="ownerLink" class="track-header__owner-link" :to="ownerLink">
                {{ track.owner.name }}
              </NuxtLink>
              <span v-else>{{ track.owner.name }}</span>
            </template>
          </p>
          <h1 class="track-header__name">{{ track.name }}</h1>
          <div class="track-header__meta">
            <span v-if="trackDateText" class="track-chip">{{ trackDateText }}</span>
            <span v-if="track.visibility !== 'public'" class="track-chip track-chip--status">
              {{ visibilityLabel }}
            </span>
          </div>
        </div>

        <div class="track-header__actions">
          <button
            v-if="hasSegments"
            type="button"
            class="track-button track-button--primary"
            @click="is3dOpen = true"
          >
            3D-вид
          </button>
          <NuxtLink class="track-button" :to="mapLink">На карте</NuxtLink>
          <NuxtLink class="track-button" :to="compareLink">Сравнить</NuxtLink>
          <a class="track-button" :href="downloadUrl">Скачать GPX</a>
          <button
            v-if="viewer.isOwner && !isEditing"
            type="button"
            class="track-button track-button--ghost"
            @click="startEdit"
          >
            Редактировать
          </button>
          <button
            v-if="viewer.isOwner && !isEditing"
            type="button"
            class="track-button track-button--ghost"
            title="Редактировать точки трека"
            @click="openPointsEditor"
          >
            Редактор трека
          </button>
          <button
            v-if="viewer.isOwner && !isEditing"
            type="button"
            class="track-button track-button--danger"
            :disabled="isDeleting"
            @click="deleteCurrentTrack"
          >
            {{ isDeleting ? 'Удаляем…' : 'Удалить' }}
          </button>
        </div>
        <p v-if="deleteError" class="track-header__error" role="alert">{{ deleteError }}</p>
      </header>

      <TrackMetrics :track="track" :segments="segments" :photos="photos" />

      <section v-if="track.description || viewer.isOwner" class="track-panel">
        <div class="track-panel__head">
          <h2 class="track-panel__title">
            <TrackBlockIcon name="description" />
            <span>Описание</span>
          </h2>
          <button
            v-if="viewer.isOwner && !isEditing"
            type="button"
            class="track-panel__action"
            @click="startEdit"
          >
            {{ track.description ? 'Изменить' : 'Добавить описание' }}
          </button>
        </div>

        <form v-if="isEditing" class="track-editor" @submit.prevent="saveTrack">
          <label class="track-editor__field">
            <span>Описание трека</span>
            <textarea
              v-model="descriptionDraft"
              class="track-editor__textarea"
              rows="6"
              :maxlength="TRACK_DESCRIPTION_MAX_LENGTH"
              placeholder="Расскажите о маршруте, сложности, снаряжении и красивых местах"
            />
            <span class="track-editor__hint">
              {{ descriptionDraft.length }} / {{ TRACK_DESCRIPTION_MAX_LENGTH }}
            </span>
          </label>

          <div class="track-editor__field">
            <span>Обложка трека</span>
            <TrackCoverPicker v-model="coverPhotoIdDraft" :photos="photos" />
          </div>

          <label class="track-editor__field">
            <span>Адрес трека</span>
            <span class="track-editor__slug-row">
              <span class="track-editor__prefix">/track/</span>
              <input
                v-model="slugDraft"
                class="track-editor__input"
                type="text"
                maxlength="80"
                autocomplete="off"
                spellcheck="false"
              />
            </span>
            <span
              v-if="slugValidationError"
              class="track-editor__hint track-editor__hint--error"
            >
              {{ slugValidationError }}
            </span>
            <span v-else class="track-editor__hint">
              Латиница, цифры и дефис. Старый адрес будет перенаправлять на новый.
            </span>
          </label>

          <label class="track-editor__field">
            <span>Видимость</span>
            <select v-model="visibilityDraft" class="track-editor__input">
              <option value="public">Публичный — виден всем</option>
              <option value="private">Приватный — только вам и участникам</option>
              <option value="hidden">Скрытый — не найдётся в поиске</option>
            </select>
          </label>

          <p v-if="saveError" class="track-editor__error" role="alert">{{ saveError }}</p>

          <div class="track-editor__actions">
            <button
              type="submit"
              class="track-button track-button--primary"
              :disabled="isSaving || Boolean(slugValidationError)"
            >
              {{ isSaving ? 'Сохраняем…' : 'Сохранить' }}
            </button>
            <button
              type="button"
              class="track-button track-button--ghost"
              :disabled="isSaving"
              @click="cancelEdit"
            >
              Отмена
            </button>
          </div>
        </form>

        <div v-else-if="descriptionBlocks.length" class="track-description">
          <p
            v-for="(block, blockIndex) in descriptionBlocks"
            :key="`paragraph-${blockIndex}`"
            class="track-description__paragraph"
          >
            <template
              v-for="(part, partIndex) in block"
              :key="`part-${blockIndex}-${partIndex}`"
            >
              <a
                v-if="part.isLink"
                :href="part.url"
                target="_blank"
                rel="noopener noreferrer nofollow"
              >
                {{ part.url }}
              </a>
              <template v-if="part.tail">{{ part.tail }}</template>
              <template v-else-if="!part.isLink">{{ part.text }}</template>
            </template>
          </p>
        </div>
        <p v-else class="track-panel__empty">Описание пока не добавлено.</p>
      </section>

      <!-- Админское действие: дописать к треку его же точки в обратном порядке.
           Показываем только в режиме редактирования, а не на публичном просмотре -->
      <section
        v-if="viewer.isAdmin && isEditing"
        class="track-panel track-reverse-admin"
        aria-labelledby="track-reverse-admin-title"
      >
        <div class="track-panel__head">
          <h2 id="track-reverse-admin-title" class="track-panel__title">
            <TrackBlockIcon name="reverse" />
            <span>Обратный путь</span>
          </h2>
          <span class="track-chip">
            {{ track.reverseAppended ? 'Добавлен' : 'Не добавлен' }}
          </span>
        </div>
        <p class="track-reverse-admin__text">
          Действие для администратора: вторая половина трека повторит первую в обратном
          порядке — маршрут «туда и обратно», старт и финиш совпадут. Длина, набор высоты,
          сложность и линия на карте обзора пересчитаются. Прежний GPX сохраняется, действие
          можно отменить.
        </p>
        <div class="track-reverse-admin__actions">
          <button
            v-if="!track.reverseAppended"
            type="button"
            class="track-button track-button--primary track-reverse-admin__button"
            :disabled="isReverseBusy"
            @click="appendReverseTrack"
          >
            {{ isReverseBusy ? 'Добавляем…' : 'Добавить обратный путь' }}
          </button>
          <button
            v-else
            type="button"
            class="track-button track-button--danger track-reverse-admin__button"
            :disabled="isReverseBusy"
            @click="removeReverseTrack"
          >
            {{ isReverseBusy ? 'Убираем…' : 'Убрать обратный путь' }}
          </button>
        </div>
        <p v-if="reverseError" class="track-reverse-admin__error" role="alert">
          {{ reverseError }}
        </p>
        <p v-if="reverseNotice" class="track-reverse-admin__notice" role="status">
          {{ reverseNotice }}
        </p>
      </section>


      <section class="track-panel">
        <div class="track-panel__head">
          <h2 class="track-panel__title">
            <TrackBlockIcon name="map" />
            <span>Карта трека</span>
          </h2>
        </div>
        <ClientOnly>
          <TrackMap2D
            ref="trackMapEl"
            :segments="segments"
            :name="track.name"
            :photos="photos"
            :summits="summits"
            @open-3d="is3dOpen = true"
          />
          <template #fallback>
            <p class="track-map-fallback">Загружаем карту…</p>
          </template>
        </ClientOnly>
      </section>

      <section id="track-elevation" class="track-panel">
        <div class="track-panel__head">
          <h2 class="track-panel__title">
            <TrackBlockIcon name="elevation" />
            <span>Профиль высоты</span>
          </h2>
        </div>
        <ElevationProfile
          :segments="segments"
          :height="220"
          @hover="onProfileHover"
          @leave="clearProfileHover"
        />
      </section>

      <!-- Вершины рядом: именованные вершины OpenStreetMap выше 750 м, к которым
           трек подходит близко. Список считает сервер при загрузке трека и правке
           его точек; пустой список — блока нет -->
      <section v-if="summits.length" class="track-panel">
        <div class="track-panel__head">
          <h2 class="track-panel__title">
            <TrackBlockIcon name="summit" />
            <span>Вершины рядом</span>
          </h2>
        </div>
        <p class="track-summits__hint">
          Именованные вершины OpenStreetMap выше {{ SUMMIT_MIN_ELEVATION_M }} м, к которым
          трек подходит ближе {{ SUMMIT_NEAR_RADIUS_M / 1000 }} км, а если таких нет — ближе
          {{ SUMMIT_FALLBACK_RADIUS_M / 1000 }} км. Показаны до восьми ближайших.
        </p>
        <ul class="track-summits__list">
          <li v-for="summit in summits" :key="summit.id" class="track-summits__item">
            <span class="track-summits__name">{{ summit.name }}</span>
            <span class="track-summits__meta">
              <span class="track-summits__elevation">
                {{ summitElevationText(summit.elevationM) }}
              </span>
              <span class="track-summits__distance">
                {{ summitDistanceText(summit.distanceM) }}
              </span>
            </span>
          </li>
        </ul>
      </section>

      <section v-if="hasSegments" class="track-panel">
        <div class="track-panel__head">
          <h2 class="track-panel__title">
            <TrackBlockIcon name="analytics" />
            <span>Аналитика</span>
          </h2>
        </div>
        <TrackAnalytics
          :track="track"
          :segments="segments"
          @hover="onProfileHover"
          @leave="clearProfileHover"
        />
      </section>

      <section v-if="showParticipants && participantTrack" class="track-panel">
        <div class="track-panel__head">
          <h2 class="track-panel__title">
            <TrackBlockIcon name="participants" />
            <span>Участники</span>
          </h2>
        </div>
        <TrackParticipants
          :track="participantTrack"
          inline
          @changed="refresh()"
          @open-owner="openOwnerTracks"
        />
      </section>

      <section class="track-comments" aria-label="Комментарии к треку">
        <CommentPanel embedded :track-id="track.id" target-type="track" />
      </section>
    </article>

    <ClientOnly>
      <Track3D
        v-if="is3dOpen && track"
        :track-id="track.id"
        :segments="segments"
        :name="track.name"
        :photos="photos"
        :summits="summits"
        @close="is3dOpen = false"
      />
    </ClientOnly>

    <!-- Редактор точек: полноэкранный слой поверх страницы, Leaflet грузится
         динамически уже внутри компонента — здесь только клиент -->
    <ClientOnly>
      <TrackEditor
        v-if="isPointsEditorOpen && track"
        :track-id="track.id"
        :track-name="track.name"
        @close="closePointsEditor"
        @saved="onTrackPointsSaved"
      />
    </ClientOnly>
  </main>
</template>


<style scoped>
.track-page {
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

.track-page > * {
  box-sizing: border-box;
  width: 100%;
  max-width: 1080px;
  margin-right: auto;
  margin-left: auto;
}

.track-page :deep(.auth-bar) {
  width: 100%;
}

.track-article {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* Все блоки страницы трека используют ту же палитру, что карточки показателей:
   кремовый фон #f8f7f3, лесной текст, тонкая рамка и мягкая тень */
.track-state,
.track-header,
.track-panel,
.track-comments {
  --night: var(--tm-forest);
  --stone: var(--tm-ink-muted);
  --surface: var(--tm-card);
  --surface-soft: color-mix(in srgb, var(--tm-forest) 4%, var(--tm-card));
  --line: color-mix(in srgb, var(--tm-forest) 18%, transparent);
  --line-soft: var(--tm-border);
}

.track-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 9px 16px;
  border: 1px solid color-mix(in srgb, var(--tm-forest) 18%, transparent);
  border-radius: 999px;
  background: var(--tm-card);
  color: var(--tm-forest);
  font: 700 13px/1.2 var(--f);
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.track-button:hover {
  background: color-mix(in srgb, var(--tm-forest) 6%, var(--tm-card));
}

.track-button:focus-visible,
.track-header__owner-link:focus-visible,
.track-panel__action:focus-visible,
.track-description a:focus-visible,
.track-editor__input:focus-visible,
.track-editor__textarea:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.track-button:disabled {
  cursor: progress;
  opacity: 0.55;
}

.track-button--primary {
  border-color: var(--coral);
  background: transparent;
}

.track-button--primary:hover {
  background: color-mix(in srgb, var(--coral) 10%, transparent);
}

.track-button--ghost {
  border-color: transparent;
  background: transparent;
}

.track-button--danger {
  border-color: var(--danger);
  background: transparent;
  color: var(--danger);
}

.track-button--danger:hover {
  background: color-mix(in srgb, var(--danger) 8%, transparent);
}

.track-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin-top: 32px;
  padding: 44px 20px;
  border: 1px solid var(--tm-border);
  border-radius: var(--tm-radius);
  background: var(--tm-card);
  box-shadow: var(--tm-shadow);
  color: var(--tm-forest);
  text-align: center;
}

.track-state__icon {
  font-size: 42px;
  line-height: 1;
}

.track-state__title {
  margin: 8px 0 0;
  font-size: 24px;
  font-weight: 800;
}

.track-state__text {
  max-width: 460px;
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 14px;
  line-height: 1.5;
}

.track-state__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 12px;
}

.track-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px 20px;
  padding: 18px;
  border: 1px solid var(--tm-border);
  border-radius: var(--tm-radius);
  background: var(--tm-card);
  box-shadow: var(--tm-shadow);
  color: var(--tm-forest);
}

.track-header__main {
  min-width: 0;
  flex: 1 1 320px;
}

.track-header__eyebrow {
  margin: 0 0 4px;
  color: var(--tm-ink-muted);
  font-size: 13px;
  font-weight: 700;
}

.track-header__owner-link {
  color: var(--accent-ink);
  text-decoration: none;
}

.track-header__owner-link:hover {
  text-decoration: underline;
}

.track-header__name {
  margin: 0;
  font-size: 30px;
  font-weight: 800;
  line-height: 1.15;
  overflow-wrap: anywhere;
}

.track-header__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 8px;
  margin-top: 10px;
}

.track-chip {
  padding: 4px 9px;
  border: 1px solid var(--tm-border);
  border-radius: 999px;
  background: color-mix(in srgb, var(--tm-forest) 5%, var(--tm-card));
  color: var(--tm-ink-muted);
  font-size: 12px;
}

.track-chip--status {
  border-color: color-mix(in srgb, var(--tm-forest) 28%, transparent);
  background: color-mix(in srgb, var(--tm-lime) 30%, var(--tm-card));
  color: var(--tm-forest);
  font-weight: 700;
}

.track-header__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.track-header__actions .track-button {
  min-width: 100px;
  min-height: 20px;
  padding: 4px 6px;
  font-size: 12px;
}

.track-header__error {
  flex: 1 1 100%;
  margin: 0;
  color: var(--danger);
  font-size: 13px;
  font-weight: 700;
}

.track-panel {
  padding: 18px;
  border: 1px solid var(--tm-border);
  border-radius: var(--tm-radius);
  background: var(--tm-card);
  box-shadow: var(--tm-shadow);
  color: var(--tm-forest);
}

.track-panel__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 12px;
}

/* Заголовок блока с иконкой в стиле карточек показателей */
.track-panel__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.track-panel__action {
  padding: 4px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--tm-forest);
  font: 700 13px/1.2 var(--f);
  cursor: pointer;
}

.track-panel__action:hover {
  text-decoration: underline;
}

.track-panel__empty {
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 14px;
}

/* Вершины рядом: пояснение и строки «название — высота — расстояние до трека».
   На узком экране мета-строка переносится под название и не ломает строку */
.track-summits__hint {
  margin: -4px 0 12px;
  color: var(--tm-ink-muted);
  font-size: 13px;
  line-height: 1.5;
}

.track-summits__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.track-summits__item {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px 12px;
  padding: 9px 0;
  border-top: 1px solid var(--tm-border);
}

.track-summits__item:first-child {
  padding-top: 0;
  border-top: 0;
}

.track-summits__name {
  min-width: 0;
  font-size: 15px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.track-summits__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  color: var(--tm-ink-muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.track-summits__elevation {
  color: var(--tm-forest);
  font-weight: 700;
}

/* Админский блок обратного пути: пояснение и кнопка действия.
   На узком экране кнопка занимает всю ширину и не ломает шапку страницы */
.track-reverse-admin__text {
  margin: 0 0 12px;
  color: var(--tm-ink-muted);
  font-size: 13px;
  line-height: 1.5;
}

.track-reverse-admin__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.track-reverse-admin__error {
  margin: 10px 0 0;
  color: var(--danger);
  font-size: 13px;
  font-weight: 700;
}

.track-reverse-admin__notice {
  margin: 10px 0 0;
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 700;
}

/* Обсуждение трека: встроенная панель комментариев по макету
   design/comment.html. Карточка растёт по содержимому, как остальные блоки
   страницы, и сохраняет их кремовый фон, рамку и тень */
.track-comments {
  overflow: hidden;
  border: 1px solid var(--tm-border);
  border-radius: var(--tm-radius);
  background: var(--tm-card);
  box-shadow: var(--tm-shadow);
  color: var(--tm-forest);
}

.track-comments :deep(.comment-panel-overlay--embedded) {
  height: auto;
}

.track-comments :deep(.comment-panel.comment-panel--embedded) {
  border: 0;
  border-radius: inherit;
}

.track-map-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 420px;
  margin: 0;
  border: 1px solid var(--tm-border);
  border-radius: 16px;
  background: color-mix(in srgb, var(--tm-forest) 4%, var(--tm-card));
  color: var(--tm-ink-muted);
  font-size: 14px;
}


.track-description {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.track-description__paragraph {
  margin: 0;
  color: var(--tm-forest);
  font-size: 15px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.track-description a {
  color: var(--accent-ink);
  font-weight: 600;
}

.track-editor {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.track-editor__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--tm-ink-muted);
  font-size: 12px;
  font-weight: 700;
}

.track-editor__textarea,
.track-editor__input {
  box-sizing: border-box;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  color: var(--tm-forest);
  font: 400 14px/1.5 var(--f);
}

.track-editor__textarea {
  min-height: 120px;
  resize: vertical;
}

.track-editor__slug-row {
  display: flex;
  align-items: center;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface-soft);
}

.track-editor__slug-row:focus-within {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.track-editor__prefix {
  padding: 10px 0 10px 12px;
  color: var(--tm-ink-muted);
  font: 700 13px/1.5 var(--f);
}

.track-editor__slug-row .track-editor__input {
  border: 0;
  border-radius: 0;
  background: transparent;
  outline: none;
}

.track-editor__hint {
  color: var(--tm-ink-muted);
  font-size: 11px;
  font-weight: 400;
  line-height: 1.4;
}

.track-editor__hint--error,
.track-editor__error {
  color: var(--danger);
  font-weight: 700;
}

.track-editor__error {
  margin: 0;
  font-size: 13px;
}

.track-editor__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

@media (max-width: 700px) {
  .track-page {
    gap: 10px;
    padding: 8px 8px 28px;
  }

  .track-header {
    padding: 14px;
  }

  .track-header__name {
    font-size: 24px;
  }

  .track-header__actions {
    width: 100%;
  }

  .track-panel {
    padding: 12px;
  }

  .track-map-fallback {
    height: 300px;
  }

  /* Кнопка обратного пути на узком экране — во всю ширину блока */
  .track-reverse-admin__button {
    width: 100%;
  }
}
</style>

