<script setup>
import { resolveCoverPhotoId } from '#shared/utils/trackCover'

// Галерея фото публичной страницы трека: только просмотр, без загрузки и
// привязки. Клик по снимку открывает общий полноэкранный просмотрщик
const props = defineProps({
  photos: { type: Array, default: () => [] },
  // Выбранная обложка трека; пусто — обложкой считается первое фото
  coverPhotoId: { type: String, default: '' }
})

const activePhoto = ref(null)
const coverId = computed(() =>
  resolveCoverPhotoId(props.photos, props.coverPhotoId || null)
)

const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' })

function formatPhotoDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  return dateFormat.format(date)
}
</script>

<template>
  <section v-if="props.photos.length" class="track-gallery" aria-labelledby="track-gallery-title">
    <div class="track-gallery__head">
      <h2 id="track-gallery-title" class="track-gallery__title">
        <TrackBlockIcon name="photos" />
        <span>Фотографии</span>
        <span class="track-gallery__count">{{ props.photos.length }}</span>
      </h2>
    </div>

    <div class="track-gallery__grid">
      <button
        v-for="photo in props.photos"
        :key="photo.id"
        type="button"
        class="track-gallery__item"
        :aria-label="`Открыть фото${photo.caption ? `: ${photo.caption}` : ''}`"
        @click="activePhoto = photo"
      >
        <img
          class="track-gallery__image"
          :src="photo.thumbUrl"
          :alt="photo.caption || 'Фото из трека'"
          loading="lazy"
          decoding="async"
        />
        <span v-if="photo.caption || formatPhotoDate(photo.takenAt)" class="track-gallery__meta">
          <span v-if="formatPhotoDate(photo.takenAt)">{{ formatPhotoDate(photo.takenAt) }}</span>
          <span v-if="photo.caption">{{ photo.caption }}</span>
        </span>
        <span v-if="photo.id === coverId" class="track-gallery__cover">Обложка</span>
      </button>
    </div>

    <PhotoLightbox
      v-if="activePhoto"
      v-model:photo="activePhoto"
      :photos="props.photos"
      @close="activePhoto = null"
    />
  </section>
</template>

<style scoped>
.track-gallery {
  padding: 18px;
  border: 1px solid var(--tm-border);
  border-radius: var(--tm-radius);
  background: var(--tm-card);
  box-shadow: var(--tm-shadow);
  color: var(--tm-forest);
}

.track-gallery__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.track-gallery__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.track-gallery__count {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--tm-lime);
  color: var(--tm-forest);
  font-size: 11px;
  font-weight: 700;
  vertical-align: middle;
}

.track-gallery__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
}

.track-gallery__item {
  position: relative;
  display: block;
  aspect-ratio: 1 / 1;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--tm-border);
  border-radius: 14px;
  background: color-mix(in srgb, var(--tm-forest) 4%, var(--tm-card));
  color: var(--tm-forest);
  cursor: zoom-in;
}

.track-gallery__item:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.track-gallery__image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.2s ease;
}

.track-gallery__item:hover .track-gallery__image {
  transform: scale(1.03);
}

.track-gallery__meta {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  background: linear-gradient(transparent, color-mix(in srgb, var(--tm-forest) 78%, transparent));
  color: #fff;
  font-size: 12px;
  text-align: left;
}

.track-gallery__meta span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-gallery__cover {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--tm-lime);
  color: var(--tm-forest);
  font-size: 11px;
  font-weight: 700;
}

@media (max-width: 700px) {
  .track-gallery {
    padding: 12px;
  }

  .track-gallery__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
