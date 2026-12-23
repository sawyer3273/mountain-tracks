<script setup>
import { formatTrackDate } from '#shared/utils/trackDate'

// Карточка трека в публичном профиле: превью, название, дата, метрики и фото.
// Вся карточка ведёт на карту к выбранному треку
const props = defineProps({
  track: { type: Object, required: true },
  username: { type: String, required: true },
  status: { type: String, default: '' }
})

const kilometersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const metersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

const link = computed(() =>
  props.track.slug
    ? `/track/${encodeURIComponent(props.track.slug)}`
    : { path: '/map', query: { user: props.username, track: props.track.id } }
)

// Сравнение: трек становится первым (A), второй выбирается на странице
const compareLink = computed(() =>
  props.track.slug ? `/compare?a=${encodeURIComponent(props.track.slug)}` : ''
)

const statusLabel = computed(() => {
  if (props.status === 'pending') return 'Ждёт подтверждения'
  if (props.status === 'private') return 'Приватный'
  return ''
})

// Бейдж сложности не показываем для треков без высоты/коротких/плоских:
// у них оценки нет, а причина видна на странице трека
const showDifficulty = computed(() => {
  const status = props.track?.difficultyStatus

  return Boolean(
    props.track?.difficultyLevel || status === 'error' || status === null || status === undefined
  )
})
</script>

<template>
  <article class="profile-track-card">
    <NuxtLink class="profile-track-card__preview" :to="link" :aria-label="`Открыть трек ${track.name}`">
      <img
        v-if="track.coverThumbUrl"
        class="profile-track-card__image"
        :src="track.coverThumbUrl"
        :alt="`Превью трека ${track.name}`"
        loading="lazy"
        decoding="async"
      />
      <span v-else class="profile-track-card__placeholder" aria-hidden="true">
        <svg viewBox="0 0 64 48" width="64" height="48">
          <path d="M4 42 22 14l11 16 7-10 20 22H4Z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" />
          <circle cx="47" cy="12" r="5" fill="currentColor" />
        </svg>
      </span>
    </NuxtLink>

    <div class="profile-track-card__body">
      <div class="profile-track-card__head">
        <NuxtLink class="profile-track-card__name" :to="link">{{ track.name || 'Без названия' }}</NuxtLink>
        <span v-if="statusLabel" class="profile-track-card__status">{{ statusLabel }}</span>
      </div>
      <p v-if="formatTrackDate(track)" class="profile-track-card__date">
        {{ formatTrackDate(track) }}
      </p>
      <p v-if="track.togetherWith" class="profile-track-card__together">
        вместе с
        <NuxtLink
          v-if="track.togetherWith.username"
          :to="`/u/${encodeURIComponent(track.togetherWith.username)}`"
        >
          {{ track.togetherWith.name }}
        </NuxtLink>
        <span v-else>{{ track.togetherWith.name }}</span>
      </p>
      <dl class="profile-track-card__stats">
        <div>
          <dt>Длина</dt>
          <dd>{{ kilometersFormat.format(Number(track.distanceKm) || 0) }} км</dd>
        </div>
        <div>
          <dt>Набор</dt>
          <dd>{{ metersFormat.format(Number(track.ascentM) || 0) }} м</dd>
        </div>
        <div v-if="showDifficulty" class="profile-track-card__difficulty">
          <dt>Сложность</dt>
          <dd><DifficultyBadge :track="track" compact /></dd>
        </div>
      </dl>
      <NuxtLink v-if="compareLink" class="profile-track-card__compare" :to="compareLink">
        Сравнить
      </NuxtLink>
    </div>
  </article>
</template>

<style scoped>
.profile-track-card {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: 18px;
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.profile-track-card__preview {
  display: block;
  aspect-ratio: 1 / 1;
  overflow: hidden;
  background: var(--surface-soft);
  color: var(--topo);
  text-decoration: none;
}

.profile-track-card__image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.profile-track-card__placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
}

.profile-track-card__body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px 14px;
}

.profile-track-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.profile-track-card__name {
  color: var(--night);
  font-size: 16px;
  font-weight: 700;
  line-height: 1.25;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.profile-track-card__name:hover {
  color: var(--accent-ink);
}

.profile-track-card__name:focus-visible,
.profile-track-card__preview:focus-visible,
.profile-track-card__together a:focus-visible,
.profile-track-card__compare:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
  border-radius: 6px;
}

.profile-track-card__status {
  flex: 0 0 auto;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--lime-soft);
  color: var(--night);
  font-size: 11px;
  font-weight: 700;
}

.profile-track-card__date,
.profile-track-card__together {
  margin: 0;
  color: var(--stone);
  font-size: 12px;
}

.profile-track-card__together a {
  color: var(--accent-ink);
  font-weight: 700;
  text-decoration: none;
}

.profile-track-card__stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin: auto 0 0;
  padding-top: 4px;
}

.profile-track-card__stats dt {
  color: var(--stone);
  font-size: 11px;
}

.profile-track-card__stats dd {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
}

.profile-track-card__difficulty {
  min-width: 0;
}

.profile-track-card__difficulty dd {
  margin-top: 2px;
}

/* Ссылка «Сравнить» — в углу карточки, мелкая, чтобы не спорить с метриками */
.profile-track-card__compare {
  align-self: flex-start;
  margin-top: 2px;
  padding: 3px 8px;
  border: 1px solid color-mix(in srgb, var(--night) 18%, transparent);
  border-radius: 999px;
  color: var(--night);
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
  transition: background 0.15s ease;
}

.profile-track-card__compare:hover {
  background: var(--lime-soft);
}
</style>
