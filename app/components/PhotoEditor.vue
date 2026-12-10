<script setup>
import { toMessage } from '~/utils/trackApi'

// Редактор фото с карты: превью, подпись и место съёмки. Открывается кнопкой
// «Редактировать фото» в попапе маркера (components/TrackMap.vue) — у своего снимка
// вместо ссылки на большую версию. Место ставится кликом по карте, как в блоке
// «Без места» на странице «Фото» (pages/photos.vue). Сохранение идёт через
// PATCH /api/photos/:id: по новой точке сервер заново ищет ближайший трек или
// соседние снимки для группы, поэтому карта и блок «Фото» перечитывают список
const props = defineProps({
  // Снимок, который правим. Это копия строки списка: пока редактор открыт,
  // обновление данных с сервера не подменяет открытое фото
  photo: { type: Object, required: true }
})

const emit = defineEmits(['close', 'saved'])

const { updatePhoto } = usePhotos()

// Значения на момент открытия: по ним видно, есть ли что сохранять
const initialCaption = props.photo.caption ?? ''
const caption = ref(initialCaption)
// Текущее место. null — у снимка координат нет (тогда их можно поставить кликом)
const pickedPoint = ref(
  Number.isFinite(props.photo.lat) && Number.isFinite(props.photo.lng)
    ? { lat: props.photo.lat, lng: props.photo.lng }
    : null
)

const isSaving = ref(false)
const errorMessage = ref('')
const closeButtonEl = ref(null)

// Место поменяли, если точка есть и она не та, что пришла с сервера
const isPositionChanged = computed(() => {
  if (!pickedPoint.value) return false

  return pickedPoint.value.lat !== props.photo.lat || pickedPoint.value.lng !== props.photo.lng
})

const isDirty = computed(
  () => caption.value.trim() !== initialCaption || isPositionChanged.value
)

const positionLabel = computed(() =>
  pickedPoint.value
    ? `${pickedPoint.value.lat.toFixed(5)}, ${pickedPoint.value.lng.toFixed(5)}`
    : 'Место не отмечено — щёлкните по карте'
)

function onPickPoint(point) {
  pickedPoint.value = point
}

// Закрытие с несохранёнными правками подтверждаем: место и подпись не восстановить
function onCloseRequest() {
  if (isSaving.value) return
  if (isDirty.value && !window.confirm('В фото есть несохранённые изменения. Закрыть редактор?')) {
    return
  }

  emit('close')
}

async function save() {
  if (isSaving.value || !isDirty.value) return

  const nextCaption = caption.value.trim()
  // В запрос уходит только изменённое: лишних пересчётов привязки не будет
  const patch = {}

  if (nextCaption !== initialCaption) patch.caption = nextCaption

  if (isPositionChanged.value) {
    patch.lat = pickedPoint.value.lat
    patch.lng = pickedPoint.value.lng
  }

  isSaving.value = true
  errorMessage.value = ''

  try {
    // updatePhoto в usePhotos перечитывает список: маркеры на карте и блок «Фото»
    // под картой сразу показывают новое место и привязку к треку
    await updatePhoto(props.photo.id, patch)

    emit('saved', {
      id: props.photo.id,
      caption: patch.caption ?? initialCaption,
      lat: patch.lat ?? props.photo.lat,
      lng: patch.lng ?? props.photo.lng
    })
  } catch (error) {
    errorMessage.value = toMessage(error, 'Не удалось сохранить фото')
  } finally {
    isSaving.value = false
  }
}

// Esc закрывает редактор, как и редактор трека (components/TrackEditor.vue).
// Прокрутку страницы под карточкой останавливаем: под ней основная карта
let bodyOverflow = ''

function onKeydown(event) {
  if (event.key === 'Escape') onCloseRequest()
}

onMounted(() => {
  bodyOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'

  window.addEventListener('keydown', onKeydown)
  closeButtonEl.value?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = bodyOverflow
})
</script>

<template>
  <Teleport to="body">
    <!-- Клик мимо карточки закрывает редактор; клики по карте места внутрь
         карточки не всплывают, поэтому точку можно ставить спокойно -->
    <div
      class="photo-editor"
      role="dialog"
      aria-modal="true"
      aria-label="Редактор фото"
      @click.self="onCloseRequest"
    >
      <div class="photo-editor__dialog">
        <header class="photo-editor__bar">
          <p class="photo-editor__title">
            Фото
            <span class="photo-editor__subtitle">· редактор</span>
          </p>
          <button
            ref="closeButtonEl"
            type="button"
            class="photo-editor__button photo-editor__button--close"
            aria-label="Закрыть редактор"
            @click="onCloseRequest"
          >
            ×
          </button>
        </header>

        <div class="photo-editor__body">
          <!-- Превью — большая версия снимка: видно, у какого фото меняют место -->
          <img
            class="photo-editor__image"
            :src="photo.photoUrl"
            :alt="photo.caption ? `Фото: ${photo.caption}` : 'Фото'"
          >

          <div class="photo-editor__form">
            <label class="photo-editor__field">
              <span class="photo-editor__label">Подпись</span>
              <input
                v-model="caption"
                class="photo-editor__input"
                type="text"
                maxlength="200"
                placeholder="Подпись к фото"
                :disabled="isSaving"
              >
            </label>

            <div class="photo-editor__field">
              <span class="photo-editor__label">Место съёмки</span>
              <p class="photo-editor__hint">{{ positionLabel }}</p>
              <!-- Карта места: клик ставит маркер и отдаёт координаты наверх -->
              <PhotoPlaceMap
                :lat="pickedPoint ? pickedPoint.lat : null"
                :lng="pickedPoint ? pickedPoint.lng : null"
                @pick="onPickPoint"
              />
            </div>
          </div>
        </div>

        <footer class="photo-editor__footer">
          <p class="photo-editor__hint">
            Щёлкните по карте, чтобы переставить место: после сохранения фото заново
            привяжется к ближайшему треку.
          </p>
          <p v-if="errorMessage" class="photo-editor__error" role="alert">{{ errorMessage }}</p>
          <div class="photo-editor__actions">
            <button
              type="button"
              class="photo-editor__button photo-editor__button--primary"
              :disabled="isSaving || !isDirty"
              @click="save"
            >
              {{ isSaving ? 'Сохраняем…' : 'Сохранить' }}
            </button>
            <button
              type="button"
              class="photo-editor__button"
              :disabled="isSaving"
              @click="onCloseRequest"
            >
              Отмена
            </button>
          </div>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Карточка поверх затемнённой страницы: снимок и карта места в одном окне.
   Полноэкранный слой, как у редактора трека, здесь не нужен — правок немного */
.photo-editor {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(15, 23, 42, 0.65);
  color: #1e293b;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

/* На невысоких экранах прокручивается сама карточка, а страница под ней заперта */
.photo-editor__dialog {
  display: flex;
  flex-direction: column;
  width: min(880px, 100%);
  max-height: 100%;
  overflow: auto;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.45);
}

.photo-editor__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid #edf2f7;
}

.photo-editor__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.photo-editor__subtitle {
  color: #64748b;
  font-weight: 400;
}

/* Превью слева, поля справа: фото видно целиком, а карта места — под рукой */
.photo-editor__body {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  padding: 16px;
}

.photo-editor__image {
  display: block;
  width: 100%;
  max-height: 420px;
  border-radius: 12px;
  background: #f1f5f9;
  object-fit: contain;
}

.photo-editor__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.photo-editor__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.photo-editor__label {
  color: #475569;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.photo-editor__input {
  box-sizing: border-box;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  color: #1e293b;
  font: inherit;
  font-size: 14px;
}

.photo-editor__input:focus-visible {
  border-color: #2b6cb0;
  outline: 2px solid #bfdbfe;
  outline-offset: 1px;
}

.photo-editor__hint {
  margin: 0;
  color: #64748b;
  font-size: 12px;
  line-height: 1.4;
}

.photo-editor__footer {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-top: 1px solid #edf2f7;
}

.photo-editor__footer .photo-editor__hint {
  flex: 1 1 260px;
}

.photo-editor__error {
  flex: 1 1 100%;
  margin: 0;
  color: #c53030;
  font-size: 12px;
}

.photo-editor__actions {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

.photo-editor__button {
  padding: 7px 14px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #fff;
  color: #2b6cb0;
  font: inherit;
  font-size: 13px;
  line-height: 1.2;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.photo-editor__button:hover:not(:disabled) {
  background: #ebf4ff;
}

.photo-editor__button:focus-visible {
  outline: 2px solid #2b6cb0;
  outline-offset: 2px;
}

.photo-editor__button:disabled {
  cursor: default;
  opacity: 0.55;
}

/* Сохранить — главное действие: заметная кнопка, пока есть что сохранять */
.photo-editor__button--primary {
  border-color: #2b6cb0;
  background: #2b6cb0;
  color: #fff;
}

.photo-editor__button--primary:hover:not(:disabled) {
  border-color: #2c5282;
  background: #2c5282;
}

.photo-editor__button--close {
  padding: 2px 10px;
  border-color: transparent;
  background: none;
  color: #64748b;
  font-size: 22px;
  line-height: 1;
}

.photo-editor__button--close:hover:not(:disabled) {
  background: #edf2f7;
  color: #1e293b;
}

/* На узких экранах снимок и поля идут друг под другом */
@media (max-width: 760px) {
  .photo-editor {
    padding: 8px;
  }

  .photo-editor__body {
    grid-template-columns: 1fr;
  }

  .photo-editor__image {
    max-height: 240px;
  }
}
</style>
