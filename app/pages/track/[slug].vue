<script setup>
import { naismithMinutes } from '#shared/utils/trackCalories'
import { resolveCoverPhotoId } from '#shared/utils/trackCover'
import { formatTrackDate } from '#shared/utils/trackDate'
import {
  difficultyGradationText,
  normalizeDifficultyTrackFields
} from '#shared/utils/trackDifficulty'
import {
  TRACK_DESCRIPTION_MAX_LENGTH,
  validateTrackSlug
} from '#shared/utils/trackSlug'
import {
  appendTrackReverse,
  deleteTrack,
  removeTrackReverse,
  setTrackReverseNote,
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
const viewer = computed(() => pageData.value?.viewer ?? {})
const isPublicTrack = computed(() => pageData.value?.isPublic === true)

if (import.meta.server && requestEvent && failure.value) {
  setResponseStatus(requestEvent, failure.value.statusCode || 404)
}

const is3dOpen = ref(false)
const hasSegments = computed(() =>
  segments.value.some((segment) => Array.isArray(segment) && segment.length > 1)
)

const kilometersFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
})
const metersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const kcalFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

const distanceText = computed(
  () => `${kilometersFormat.format(Number(track.value?.distanceKm) || 0)} км`
)
const ascentText = computed(() => `${metersFormat.format(Number(track.value?.ascentM) || 0)} м`)
const descentText = computed(() => `${metersFormat.format(Number(track.value?.descentM) || 0)} м`)
const movingTimeText = computed(() => {
  const current = track.value
  if (!current) return '—'

  const minutes =
    Number(current.movingTimeMin) > 0
      ? Number(current.movingTimeMin)
      : naismithMinutes({ distanceKm: current.distanceKm, ascentM: current.ascentM })
  const total = Math.round(minutes)
  if (!(total > 0)) return '—'

  const hours = Math.floor(total / 60)
  const rest = total % 60
  const text = hours ? `${hours} ч${rest ? ` ${rest} мин` : ''}` : `${rest} мин`
  const estimated = current.timeEstimated === true || !(Number(current.movingTimeMin) > 0)

  return estimated ? `${text} (оценка)` : text
})
const kcalText = computed(() => {
  const kcal = Number(track.value?.kcal)
  return Number.isFinite(kcal) && kcal > 0 ? `≈ ${kcalFormat.format(kcal)} ккал` : ''
})

const decimalFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

function isFiniteNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
}

function formatMetersValue(value) {
  return isFiniteNumber(value) ? `${metersFormat.format(Number(value))} м` : '—'
}

function formatPercentValue(value) {
  return isFiniteNumber(value) ? `${decimalFormat.format(Number(value))}%` : '—'
}

function formatNumberValue(value) {
  return isFiniteNumber(value) ? decimalFormat.format(Number(value)) : '—'
}

const difficultyInfo = computed(() => {
  const current = track.value
  if (!current) return null

  return {
    ...normalizeDifficultyTrackFields(current),
    difficultyBreakdown: current.difficultyBreakdown ?? null
  }
})
const difficultyStatus = computed(() => difficultyInfo.value?.difficultyStatus ?? null)
const difficultyGradation = computed(() =>
  difficultyStatus.value === 'ok' ? difficultyGradationText() : ''
)
const difficultyStateText = computed(() => {
  switch (difficultyStatus.value) {
    case 'no_elevation':
      return 'В GPX нет данных о высоте, поэтому сложность не оценивается.'
    case 'too_short':
      return 'Трек короче 1 км — для него оценка сложности не считается.'
    case 'no_relief':
      return 'На треке нет заметного перепада высоты — сложность не оценивается.'
    case 'error':
      return 'Не удалось посчитать сложность по GPX-файлу.'
    case null:
      return 'Оценка сложности ещё не рассчитана.'
    default:
      return ''
  }
})
const difficultyMetrics = computed(() => {
  const info = difficultyInfo.value
  if (!info || info.difficultyStatus !== 'ok') return []

  return [
    { label: 'Максимальная высота', value: formatMetersValue(info.maxElevationM) },
    { label: 'Минимальная высота', value: formatMetersValue(info.minElevationM) },
    { label: 'Перепад высот', value: formatMetersValue(info.elevationRangeM) },
    { label: 'Средний уклон', value: formatPercentValue(info.avgSlopePct) },
    { label: 'Максимальный уклон', value: formatPercentValue(info.maxSlopePct) },
    { label: 'Круче 20%', value: formatPercentValue(info.steepSharePct) },
    { label: 'Круче 35%', value: formatPercentValue(info.steepShare35Pct) },
    { label: 'Крутой спуск (круче 30%)', value: formatPercentValue(info.steepDescentSharePct) },
    { label: 'Набор на километр', value: `${formatNumberValue(info.ascentPerKm)} м/км` },
    { label: 'Оценка времени', value: `${formatNumberValue(info.estimatedTimeH)} ч` }
  ]
})
const difficultyBreakdownRows = computed(() => {
  const current = track.value
  const info = difficultyInfo.value
  const breakdown = info?.difficultyBreakdown
  if (!breakdown) return []

  const ascentEffort = isFiniteNumber(current?.ascentM)
    ? Number(current.ascentM) / 100
    : null

  return [
    {
      label: 'Километры-усилия',
      value: `${formatNumberValue(breakdown.effortKm)} км`,
      hint:
        `Длина ${formatNumberValue(current?.distanceKm)} км + набор ` +
        `${formatMetersValue(current?.ascentM)} / 100 = ` +
        `${formatNumberValue(breakdown.effortKm)} км-усилий` +
        (isFiniteNumber(ascentEffort)
          ? ` (набор даёт ${formatNumberValue(ascentEffort)} км)`
          : '') +
        '. 100 м набора приравнены к 1 км горизонтали.'
    },
    {
      label: 'Крутизна',
      value: `+${formatNumberValue(breakdown.steepBonus)}`,
      hint:
        `Доля пути с уклоном круче 20% — ${formatPercentValue(info?.steepSharePct)}. ` +
        'Каждые 10% такого пути дают +1 балл (максимум +10). ' +
        'Уклон считается на скользящем окне около 100 м.'
    },
    {
      label: 'Высота',
      value: `+${formatNumberValue(breakdown.altitudeBonus)}`,
      hint:
        `Максимальная высота — ${formatMetersValue(info?.maxElevationM)}. ` +
        'За каждые 500 м выше 2500 м начисляется +2 балла.'
    },
    {
      label: 'Крутые спуски',
      value: `+${formatNumberValue(breakdown.descentBonus)}`,
      hint:
        `Доля пути со спуском круче 30% — ${formatPercentValue(info?.steepDescentSharePct)}. ` +
        'Каждые 10% такого пути дают +0,5 балла (максимум +5).'
    }
  ]
})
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

watch(track, syncDraft, { immediate: true })

const slugValidationError = computed(() => {
  if (!isEditing.value) return ''
  const value = slugDraft.value.trim().toLowerCase()
  if (value === track.value?.slug) return ''

  return validateTrackSlug(value)
})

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
// Пометка «Туда и обратно» в шапке и у профиля зависит ещё и от показа пометки
const isReverseBusy = ref(false)
const isReverseNoteSaving = ref(false)
const reverseError = ref('')
const reverseNotice = ref('')
let reverseNoticeTimer = null

const reverseNoteVisible = computed(
  () => track.value?.reverseAppended === true && track.value?.showReverseNote !== false
)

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

async function toggleReverseNote(event) {
  const current = track.value
  if (!current || isReverseNoteSaving.value) return

  const next = event.target.checked === true
  isReverseNoteSaving.value = true
  reverseError.value = ''

  try {
    await setTrackReverseNote(current.id, next)
    await refresh()
    showReverseNotice(next ? 'Пометка об обратном пути показана' : 'Пометка об обратном пути скрыта')
  } catch (error) {
    // Сервер пометку не поменял — возвращаем флажок к прежнему значению
    event.target.checked = current.showReverseNote !== false
    reverseError.value = toMessage(error, 'Не удалось изменить показ пометки')
  } finally {
    isReverseNoteSaving.value = false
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
            <span v-if="reverseNoteVisible" class="track-chip track-chip--status">
              Туда и обратно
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
            class="track-button track-button--danger"
            :disabled="isDeleting"
            @click="deleteCurrentTrack"
          >
            {{ isDeleting ? 'Удаляем…' : 'Удалить' }}
          </button>
        </div>
        <p v-if="deleteError" class="track-header__error" role="alert">{{ deleteError }}</p>
      </header>

      <section class="track-stats" aria-label="Статистика трека">
        <div class="track-stat">
          <span class="track-stat__label">Длина</span>
          <strong class="track-stat__value">{{ distanceText }}</strong>
        </div>
        <div class="track-stat">
          <span class="track-stat__label">Набор высоты</span>
          <strong class="track-stat__value">{{ ascentText }}</strong>
        </div>
        <div v-if="Number(track.descentM) > 0" class="track-stat">
          <span class="track-stat__label">Спуск</span>
          <strong class="track-stat__value">{{ descentText }}</strong>
        </div>
        <div class="track-stat">
          <span class="track-stat__label">Время в пути</span>
          <strong class="track-stat__value">{{ movingTimeText }}</strong>
        </div>
        <div v-if="kcalText" class="track-stat">
          <span class="track-stat__label">Калории</span>
          <strong class="track-stat__value">{{ kcalText }}</strong>
        </div>
      </section>

      <section v-if="difficultyInfo" class="track-panel track-difficulty" aria-labelledby="track-difficulty-title">
        <div class="track-panel__head">
          <h2 id="track-difficulty-title" class="track-panel__title">Сложность</h2>
          <div v-if="difficultyStatus === 'ok'" class="track-difficulty__head">
            <span class="track-difficulty__gradation">{{ difficultyGradation }}</span>
            <DifficultyBadge :track="track" />
          </div>
        </div>

        <template v-if="difficultyStatus === 'ok'">
          <dl class="track-difficulty__metrics">
            <div
              v-for="metric in difficultyMetrics"
              :key="metric.label"
              class="track-difficulty__metric"
            >
              <dt>{{ metric.label }}</dt>
              <dd>{{ metric.value }}</dd>
            </div>
          </dl>

          <div v-if="difficultyBreakdownRows.length" class="track-difficulty__breakdown">
            <h3 class="track-difficulty__subtitle">Из чего сложился балл</h3>
            <ul class="track-difficulty__breakdown-list">
              <li
                v-for="row in difficultyBreakdownRows"
                :key="row.label"
                class="track-difficulty__breakdown-item"
                :title="row.hint"
              >
                <span>{{ row.label }}</span>
                <strong>{{ row.value }}</strong>
              </li>
            </ul>
          </div>

          <p class="track-difficulty__disclaimer">
            Оценка по профилю трека, не категория сложности. Учитываются длина, набор высоты,
            крутизна и доля крутых участков, высота над уровнем моря и крутые спуски. Точность
            зависит от качества GPS-высот в GPX.
          </p>
        </template>

        <p v-else class="track-panel__empty">{{ difficultyStateText }}</p>
      </section>

      <section v-if="track.description || viewer.isOwner" class="track-panel">
        <div class="track-panel__head">
          <h2 class="track-panel__title">Описание</h2>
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

      <!-- Админское действие: дописать к треку его же точки в обратном порядке -->
      <section
        v-if="viewer.isAdmin"
        class="track-panel track-reverse-admin"
        aria-labelledby="track-reverse-admin-title"
      >
        <div class="track-panel__head">
          <h2 id="track-reverse-admin-title" class="track-panel__title">Обратный путь</h2>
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
        <label v-if="track.reverseAppended" class="track-reverse-admin__check">
          <input
            type="checkbox"
            :checked="track.showReverseNote !== false"
            :disabled="isReverseNoteSaving"
            @change="toggleReverseNote"
          />
          <span>Показывать пометку «Туда и обратно» на странице трека</span>
        </label>
        <p v-if="reverseError" class="track-reverse-admin__error" role="alert">
          {{ reverseError }}
        </p>
        <p v-if="reverseNotice" class="track-reverse-admin__notice" role="status">
          {{ reverseNotice }}
        </p>
      </section>


      <section class="track-panel">
        <div class="track-panel__head">
          <h2 class="track-panel__title">Карта трека</h2>
        </div>
        <ClientOnly>
          <TrackMap2D
            :segments="segments"
            :name="track.name"
            :reverse-appended="track.reverseAppended === true"
          />
          <template #fallback>
            <p class="track-map-fallback">Загружаем карту…</p>
          </template>
        </ClientOnly>
      </section>

      <section class="track-panel">
        <div class="track-panel__head">
          <h2 class="track-panel__title">Профиль высоты</h2>
        </div>
        <ElevationProfile
          :segments="segments"
          :height="220"
          accent="#d9480f"
          :reverse-appended="track.reverseAppended === true"
        />
        <p v-if="reverseNoteVisible" class="track-reverse-note">
          Маршрут пройден туда и обратно: вторая половина трека повторяет первую в обратном
          направлении.
        </p>
      </section>

      <TrackGallery :photos="photos" :cover-photo-id="track.coverPhotoId || ''" />

      <section v-if="showParticipants && participantTrack" class="track-panel">
        <div class="track-panel__head">
          <h2 class="track-panel__title">Участники</h2>
        </div>
        <TrackParticipants
          :track="participantTrack"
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
        @close="is3dOpen = false"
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

.track-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 9px 16px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: 700 13px/1.2 var(--f);
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.track-button:hover {
  background: var(--surface-soft);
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
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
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
  color: var(--stone);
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
  padding: 20px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.track-header__main {
  min-width: 0;
  flex: 1 1 320px;
}

.track-header__eyebrow {
  margin: 0 0 4px;
  color: var(--stone);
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
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 12px;
}

.track-chip--status {
  background: var(--lime-soft);
  color: var(--night);
  font-weight: 700;
}

.track-header__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.track-header__actions .track-button {
  width: 132px;
  padding-right: 10px;
  padding-left: 10px;
}

.track-header__error {
  flex: 1 1 100%;
  margin: 0;
  color: var(--danger);
  font-size: 13px;
  font-weight: 700;
}

.track-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
  gap: 10px;
}

.track-stat {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px;
  border: 1px solid var(--line-soft);
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.track-stat__label {
  color: var(--stone);
  font-size: 12px;
}

.track-stat__value {
  font-size: 18px;
  font-weight: 800;
  line-height: 1.2;
}

.track-difficulty__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px 10px;
  min-width: 0;
}

.track-difficulty__gradation {
  color: var(--stone);
  font-size: 12px;
  line-height: 1.35;
}

.track-difficulty__metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px;
  margin: 0;
}

.track-difficulty__metric {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 12px;
  border: 1px solid var(--line-soft);
  border-radius: 14px;
  background: var(--surface-soft);
}

.track-difficulty__metric dt {
  color: var(--stone);
  font-size: 12px;
  line-height: 1.25;
}

.track-difficulty__metric dd {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  line-height: 1.2;
}

.track-difficulty__breakdown {
  margin-top: 14px;
}

.track-difficulty__subtitle {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 700;
}

.track-difficulty__breakdown-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.track-difficulty__breakdown-item {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 5px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--surface);
  font-size: 12px;
  cursor: help;
}

.track-difficulty__breakdown-item span {
  color: var(--stone);
  text-decoration: underline dotted var(--topo);
  text-underline-offset: 3px;
}

.track-difficulty__breakdown-item strong {
  font-weight: 800;
}

.track-difficulty__disclaimer {
  margin: 12px 0 0;
  color: var(--stone);
  font-size: 12px;
  line-height: 1.5;
}

.track-panel {
  padding: 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.track-panel__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 12px;
}

.track-panel__title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.track-panel__action {
  padding: 4px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--accent-ink);
  font: 700 13px/1.2 var(--f);
  cursor: pointer;
}

.track-panel__action:hover {
  text-decoration: underline;
}

.track-panel__empty {
  margin: 0;
  color: var(--stone);
  font-size: 14px;
}

/* Пометка «туда и обратно» под профилем: видна, только пока админ её не скрыл */
.track-reverse-note {
  margin: 10px 0 0;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.45;
}

/* Админский блок обратного пути: пояснение, кнопка действия и флажок пометки.
   На узком экране кнопка занимает всю ширину и не ломает шапку страницы */
.track-reverse-admin__text {
  margin: 0 0 12px;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.5;
}

.track-reverse-admin__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.track-reverse-admin__check {
  display: inline-flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 12px;
  color: var(--night);
  font-size: 13px;
  line-height: 1.4;
  cursor: pointer;
}

.track-reverse-admin__check input {
  margin: 2px 0 0;
  accent-color: var(--coral);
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

/* Обсуждение трека: та же встроенная панель комментариев, что в лайтбоксе.
   На десктопе высота ограничена и список прокручивается внутри, на узком
   экране панель растёт по содержимому и прокручивается вся страница */
.track-comments {
  height: min(72dvh, 640px);
  min-height: 360px;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.track-comments :deep(.comment-panel-overlay--embedded) {
  height: 100%;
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
  border: 1px solid var(--line-soft);
  border-radius: 16px;
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 14px;
}


.track-description {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.track-description__paragraph {
  margin: 0;
  color: var(--night);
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
  color: var(--stone);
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
  color: var(--night);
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
  color: var(--stone);
  font: 700 13px/1.5 var(--f);
}

.track-editor__slug-row .track-editor__input {
  border: 0;
  border-radius: 0;
  background: transparent;
  outline: none;
}

.track-editor__hint {
  color: var(--stone);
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

  .track-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .track-stat {
    padding: 11px;
  }

  .track-stat__value {
    font-size: 16px;
  }

  .track-difficulty__metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .track-difficulty__metric {
    padding: 9px 10px;
  }

  .track-difficulty__metric dd {
    font-size: 14px;
  }

  .track-panel {
    padding: 12px;
  }

  .track-comments {
    height: auto;
    min-height: 320px;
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

