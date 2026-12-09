<script setup>
import { toMessage } from '~/utils/trackApi'

// Блок «Фото» на странице трека: сетка превью, подпись, удаление и кнопка
// «Показать на карте» (карта приближается к снимку и открывает его маркер)
const props = defineProps({
  trackId: { type: String, default: '' }
})

const emit = defineEmits(['show-on-map'])

const { photosOfTrack, updatePhoto, removePhoto } = usePhotos()

const list = computed(() => photosOfTrack(props.trackId))
const editingId = ref(null)
const draftCaption = ref('')
const busyId = ref(null)
const errorMessage = ref('')

function startEdit(photo) {
  editingId.value = photo.id
  draftCaption.value = photo.caption ?? ''
}

async function saveCaption(photo) {
  if (editingId.value !== photo.id) return

  const caption = draftCaption.value.trim()
  editingId.value = null

  if (caption === (photo.caption ?? '')) return

  busyId.value = photo.id

  try {
    await updatePhoto(photo.id, { caption })
  } catch (error) {
    errorMessage.value = toMessage(error, 'Не удалось сохранить подпись')
  } finally {
    busyId.value = null
  }
}

async function onDelete(photo) {
  if (!window.confirm('Удалить это фото?')) return

  busyId.value = photo.id
  errorMessage.value = ''

  try {
    await removePhoto(photo.id)
  } catch (error) {
    errorMessage.value = toMessage(error, 'Не удалось удалить фото')
  } finally {
    busyId.value = null
  }
}
</script>

<template>
  <section class="track-photos" aria-label="Фото трека">
    <div class="track-photos__head">
      <h3 class="track-photos__title">Фото</h3>
      <span class="track-photos__count">{{ list.length }}</span>
    </div>

    <p v-if="!list.length" class="track-photos__empty">
      К этому треку фото пока не привязаны. Загрузите их на странице
      <NuxtLink class="track-photos__link" to="/photos">«Фото»</NuxtLink> — снимки рядом с линией
      трека привяжутся сами.
    </p>

    <ul v-else class="track-photos__grid">
      <li v-for="photo in list" :key="photo.id" class="track-photos__item">
        <button
          type="button"
          class="track-photos__thumb"
          :disabled="busyId === photo.id"
          :title="photo.caption || 'Показать фото на карте'"
          @click="emit('show-on-map', photo)"
        >
          <img
            :src="photo.thumbUrl"
            :alt="photo.caption || 'Фото'"
            class="track-photos__image"
            loading="lazy"
          >
        </button>

        <div class="track-photos__body">
          <input
            v-if="editingId === photo.id"
            v-model="draftCaption"
            class="track-photos__caption-input"
            type="text"
            maxlength="200"
            placeholder="Подпись к фото"
            :disabled="busyId === photo.id"
            @blur="saveCaption(photo)"
            @keydown.enter.prevent="saveCaption(photo)"
            @keydown.esc="editingId = null"
          >
          <p v-else class="track-photos__caption">
            {{ photo.caption || 'Без подписи' }}
          </p>

          <div class="track-photos__actions">
            <button type="button" class="track-photos__action" @click="emit('show-on-map', photo)">
              Показать на карте
            </button>
            <button
              type="button"
              class="track-photos__action"
              :disabled="busyId === photo.id"
              @click="startEdit(photo)"
            >
              ✎
            </button>
            <button
              type="button"
              class="track-photos__action track-photos__action--danger"
              :disabled="busyId === photo.id"
              @click="onDelete(photo)"
            >
              ×
            </button>
          </div>
        </div>
      </li>
    </ul>

    <p v-if="errorMessage" class="track-photos__error" role="alert">{{ errorMessage }}</p>
  </section>
</template>

<style scoped>
.track-photos {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #fff;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.track-photos__head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.track-photos__title {
  margin: 0;
  color: #1e293b;
  font-size: 14px;
  font-weight: 600;
}

.track-photos__count {
  padding: 1px 8px;
  border-radius: 999px;
  background: #edf2f7;
  color: #4a5568;
  font-size: 12px;
}

.track-photos__empty {
  margin: 0;
  color: #4a5568;
  font-size: 13px;
  line-height: 1.5;
}

.track-photos__link {
  color: #2b6cb0;
}

.track-photos__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.track-photos__item {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f8fafc;
}

.track-photos__thumb {
  display: block;
  width: 100%;
  padding: 0;
  border: none;
  background: #e2e8f0;
  cursor: zoom-in;
}

.track-photos__image {
  display: block;
  width: 100%;
  height: 110px;
  object-fit: cover;
}

.track-photos__body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 8px 8px;
}

.track-photos__caption {
  margin: 0;
  overflow: hidden;
  color: #1e293b;
  font-size: 12px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-photos__caption-input {
  width: 100%;
  box-sizing: border-box;
  padding: 4px 6px;
  border: 1px solid #cbd5e0;
  border-radius: 6px;
  font: inherit;
  font-size: 12px;
}

.track-photos__actions {
  display: flex;
  gap: 4px;
}

.track-photos__action {
  padding: 3px 6px;
  border: 1px solid #cbd5e0;
  border-radius: 6px;
  background: #fff;
  color: #2b6cb0;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.track-photos__action:hover:not(:disabled) {
  background: #ebf4ff;
}

.track-photos__action:disabled {
  cursor: progress;
  opacity: 0.6;
}

.track-photos__action--danger {
  margin-left: auto;
  color: #c53030;
}

.track-photos__error {
  margin: 8px 0 0;
  color: #c92a2a;
  font-size: 12px;
}
</style>
