<script setup>
// Модалка фото на весь экран: стрелки листают переданную ленту по кругу,
// комментарии — справа от снимка (на узком экране снизу). Повторяет лайтбокс
// с 3D-карты, но лента — список фото страницы в порядке сетки
const props = defineProps({
  photos: { type: Array, required: true },
  photo: { type: Object, default: null }
})

const emit = defineEmits(['update:photo', 'close'])

// Крестик модалки: на него переводим фокус при открытии
const closeEl = ref(null)
// На мобильном комментарии открываются отдельной модалкой из кнопки внизу
const commentsOpen = ref(false)
let previousOverflow = ''
let previousFocus = null

const index = computed(() => {
  if (!props.photo) return -1

  return props.photos.findIndex((item) => item.id === props.photo.id)
})
const canStep = computed(() => index.value >= 0 && props.photos.length > 1)
const prevPhoto = computed(() =>
  canStep.value ? props.photos[(index.value - 1 + props.photos.length) % props.photos.length] : null
)
const nextPhoto = computed(() =>
  canStep.value ? props.photos[(index.value + 1) % props.photos.length] : null
)

function step(direction) {
  const next = direction > 0 ? nextPhoto.value : prevPhoto.value

  if (next) emit('update:photo', next)
}

function close() {
  emit('close')
}

function openComments() {
  if (!props.photo?.trackId) return

  commentsOpen.value = true
}

function closeComments() {
  commentsOpen.value = false
}

// Сменили снимок — отдельная модалка комментариев к прошлому фото закрывается
watch(
  () => props.photo?.id,
  () => {
    commentsOpen.value = false
  }
)

// Поле комментария внутри модалки: стрелки в нём двигают курсор, а не листают фото
function isTypingTarget(target) {
  if (!target || typeof target !== 'object') return false

  return (
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'INPUT' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}

function onKeydown(event) {
  // Открыта отдельная модалка комментариев: клавиши принадлежат ей
  if (commentsOpen.value) return

  if (event.key === 'Escape') {
    close()

    return
  }

  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  if (isTypingTarget(event.target)) return

  // Иначе стрелки прокручивают страницу под модалкой
  event.preventDefault()
  step(event.key === 'ArrowRight' ? 1 : -1)
}

onMounted(async () => {
  previousFocus = document.activeElement
  previousOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  window.addEventListener('keydown', onKeydown)

  await nextTick()
  closeEl.value?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = previousOverflow
  previousFocus?.focus?.()
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="photo"
      class="photo-lightbox"
      :class="{ 'photo-lightbox--comments': photo.trackId }"
      role="dialog"
      aria-modal="true"
      aria-label="Фото на весь экран"
      @click.self="close"
    >
      <button
        ref="closeEl"
        type="button"
        class="photo-lightbox__close"
        aria-label="Закрыть фото"
        @click="close"
      >
        ×
      </button>

      <button
        v-if="prevPhoto"
        type="button"
        class="photo-lightbox__nav photo-lightbox__nav--prev"
        aria-label="Предыдущее фото"
        @click="step(-1)"
      >
        <svg class="photo-lightbox__icon" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M15 5l-7 7 7 7"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>

      <button
        v-if="nextPhoto"
        type="button"
        class="photo-lightbox__nav photo-lightbox__nav--next"
        aria-label="Следующее фото"
        @click="step(1)"
      >
        <svg class="photo-lightbox__icon" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M9 5l7 7-7 7"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>

      <div class="photo-lightbox__body" @click.self="close">
        <div class="photo-lightbox__stage" @click.self="close">
          <figure class="photo-lightbox__figure">
            <img
              class="photo-lightbox__image"
              :src="photo.photoUrl"
              :alt="photo.caption ? `Фото: ${photo.caption}` : 'Фото'"
            >
            <figcaption v-if="photo.caption" class="photo-lightbox__caption">
              {{ photo.caption }}
            </figcaption>
          </figure>
        </div>

        <div v-if="photo.trackId" class="photo-lightbox__comments-pane">
          <CommentPanel
            embedded
            :track-id="photo.trackId"
            target-type="photo"
            :photo-id="photo.id"
            :photo="photo"
          />
        </div>
      </div>

      <!-- На мобильном встроенная панель скрыта: комментарии открываются
           отдельной модалкой по кнопке внизу, чтобы фото занимало больше места -->
      <button
        v-if="photo.trackId"
        type="button"
        class="photo-lightbox__comments-button"
        aria-haspopup="dialog"
        @click="openComments"
      >
        Комментарии
      </button>
    </div>

    <CommentPanel
      v-if="commentsOpen && photo?.trackId"
      :track-id="photo.trackId"
      target-type="photo"
      :photo-id="photo.id"
      :photo="photo"
      @close="closeComments"
    />
  </Teleport>
</template>

<style scoped>
.photo-lightbox {
  --lightbox-max-h: min(calc(100dvh - 104px), 820px);
  position: fixed;
  inset: 0;
  z-index: 2600;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  /* Место под крестик и стрелки: снимок не упирается в них */
  padding: 64px 72px 40px;
  background: rgba(2, 6, 23, 0.92);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

/* Снимок со стрелками слева, комментарии справа: одна модалка, без второй.
   Высоту задаёт фото с подписью, панель комментариев тянется на ту же высоту */
.photo-lightbox__body {
  display: flex;
  align-items: stretch;
  justify-content: center;
  gap: 0;
  width: fit-content;
  max-width: min(1280px, 100%);
  max-height: var(--lightbox-max-h);
  min-height: 0;
}

.photo-lightbox__stage {
  position: relative;
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 0;
  padding: 0;
}

.photo-lightbox__figure {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  width: fit-content;
  max-width: 100%;
  max-height: var(--lightbox-max-h);
  margin: 0;
  min-height: 0;
}

.photo-lightbox__image {
  display: block;
  flex: 0 1 auto;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: calc(var(--lightbox-max-h) - 34px);
  min-height: 0;
  margin: 0;
  border-radius: 10px 0 0 10px;
  object-fit: contain;
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.5);
}

.photo-lightbox__caption {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: 4px 12px;
  width: 0;
  min-width: 100%;
  margin: 0;
  color: #e2e8f0;
  font-size: 14px;
  line-height: 1.4;
  text-align: center;
}

.photo-lightbox__comments-pane {
  position: relative;
  display: flex;
  flex: 0 0 min(360px, 34vw);
  align-self: stretch;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-radius: 0 14px 14px 0;
}

/* Панель внутри абсолютная: она не увеличивает высоту модалки, а ровно
   заполняет высоту фото с подписью */
.photo-lightbox__comments-pane :deep(.comment-panel-overlay) {
  position: absolute;
  inset: 0;
  z-index: auto;
}

.photo-lightbox__nav,
.photo-lightbox__close {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.6);
  color: #f8fafc;
  font: inherit;
  cursor: pointer;
  backdrop-filter: blur(4px);
  transition: background 0.15s ease;
}

.photo-lightbox__nav {
  top: 50%;
  width: 48px;
  height: 48px;
  transform: translateY(-50%);
}

.photo-lightbox__nav--prev {
  left: 12px;
}

.photo-lightbox__nav--next {
  right: 12px;
}

.photo-lightbox__close {
  top: 16px;
  right: 16px;
  width: 40px;
  height: 40px;
  font-size: 24px;
  line-height: 1;
}

.photo-lightbox__icon {
  display: block;
  width: 24px;
  height: 24px;
}

/* Кнопка комментариев нужна только на мобильном: на десктопе панель встроена */
.photo-lightbox__comments-button {
  display: none;
}

.photo-lightbox__nav:hover,
.photo-lightbox__close:hover {
  background: rgba(15, 23, 42, 0.9);
}

.photo-lightbox__nav:focus-visible,
.photo-lightbox__close:focus-visible {
  outline: 2px solid #93c5fd;
  outline-offset: 2px;
}

/* На узком экране фото занимает всю высоту, комментарии открываются отдельной
   модалкой по кнопке внизу, стрелки меньше и жмутся к краям */
@media (max-width: 860px) {
  .photo-lightbox {
    align-items: stretch;
    padding: 56px 8px 12px;
  }

  .photo-lightbox__body {
    flex-direction: column;
    align-items: center;
    gap: 0;
    width: 100%;
    height: calc(100dvh - 68px);
    max-height: none;
  }

  .photo-lightbox__stage {
    box-sizing: border-box;
    flex: 1 1 0;
    width: 100%;
    max-width: 100%;
  }

  /* Полоса под кнопку комментариев: снимок её не перекрывает */
  .photo-lightbox--comments .photo-lightbox__stage {
    padding-bottom: 68px;
  }

  .photo-lightbox__figure {
    height: 100%;
    max-height: 100%;
    justify-content: flex-end;
    gap: 6px;
  }

  .photo-lightbox__image {
    max-height: calc(100% - 26px);
    border-radius: 10px 10px 0 0;
  }

  .photo-lightbox__comments-pane {
    display: none;
  }

  .photo-lightbox__comments-button {
    position: absolute;
    bottom: 16px;
    left: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0 22px;
    border: 1px solid rgba(255, 255, 255, 0.35);
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.78);
    color: #f8fafc;
    font: 600 14px/1 system-ui, -apple-system, 'Segoe UI', sans-serif;
    cursor: pointer;
    transform: translateX(-50%);
    backdrop-filter: blur(4px);
    transition: background 0.15s ease;
  }

  .photo-lightbox__comments-button:hover {
    background: rgba(15, 23, 42, 0.95);
  }

  .photo-lightbox__comments-button:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
  }

  /* На узком экране стрелки уходят в верхнюю полосу, вне блока фото */
  .photo-lightbox__nav {
    top: 8px;
    width: 40px;
    height: 40px;
    transform: none;
  }

  .photo-lightbox__nav--prev {
    left: 12px;
  }

  .photo-lightbox__nav--next {
    right: 64px;
  }
}
</style>
