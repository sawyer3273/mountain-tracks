<script setup>
// Обрезка аватара в квадрат: перетаскивание и зум в предпросмотре, затем
// квадрат 512×512 уходит на сервер как JPEG (сервер сам сделает WebP и размеры)
const props = defineProps({
  file: { type: File, required: true }
})
const emit = defineEmits(['save', 'cancel'])

const PREVIEW = 240
const OUTPUT = 512

const imageUrl = ref('')
const naturalWidth = ref(0)
const naturalHeight = ref(0)
const previewEl = ref(null)
const zoom = ref(1)
const offsetX = ref(0)
const offsetY = ref(0)
const isSaving = ref(false)
const isDragging = ref(false)
let dragStart = null

const scale = computed(() => {
  if (!naturalWidth.value || !naturalHeight.value) return 1
  return Math.max(PREVIEW / naturalWidth.value, PREVIEW / naturalHeight.value) * zoom.value
})

const displayWidth = computed(() => naturalWidth.value * scale.value)
const displayHeight = computed(() => naturalHeight.value * scale.value)
const maxOffsetX = computed(() => Math.max(0, (displayWidth.value - PREVIEW) / 2))
const maxOffsetY = computed(() => Math.max(0, (displayHeight.value - PREVIEW) / 2))

const imageStyle = computed(() => ({
  width: `${displayWidth.value}px`,
  height: `${displayHeight.value}px`,
  left: `${(PREVIEW - displayWidth.value) / 2 + offsetX.value}px`,
  top: `${(PREVIEW - displayHeight.value) / 2 + offsetY.value}px`
}))

function clampOffsets() {
  offsetX.value = Math.min(maxOffsetX.value, Math.max(-maxOffsetX.value, offsetX.value))
  offsetY.value = Math.min(maxOffsetY.value, Math.max(-maxOffsetY.value, offsetY.value))
}

function onImageLoad(event) {
  naturalWidth.value = event.target.naturalWidth
  naturalHeight.value = event.target.naturalHeight
  clampOffsets()
}

function onPointerDown(event) {
  if (!previewEl.value) return
  isDragging.value = true
  dragStart = { x: event.clientX, y: event.clientY, offsetX: offsetX.value, offsetY: offsetY.value }
  previewEl.value.setPointerCapture?.(event.pointerId)
}

function onPointerMove(event) {
  if (!isDragging.value || !dragStart) return
  offsetX.value = dragStart.offsetX + (event.clientX - dragStart.x)
  offsetY.value = dragStart.offsetY + (event.clientY - dragStart.y)
  clampOffsets()
}

function onPointerUp(event) {
  isDragging.value = false
  dragStart = null
  previewEl.value?.releasePointerCapture?.(event.pointerId)
}

function onKeyMove(event) {
  const step = event.shiftKey ? 20 : 6
  if (event.key === 'ArrowLeft') offsetX.value -= step
  else if (event.key === 'ArrowRight') offsetX.value += step
  else if (event.key === 'ArrowUp') offsetY.value -= step
  else if (event.key === 'ArrowDown') offsetY.value += step
  else return
  event.preventDefault()
  clampOffsets()
}

async function save() {
  if (isSaving.value) return
  isSaving.value = true

  try {
    const img = new Image()
    img.src = imageUrl.value
    await img.decode()

    const canvas = document.createElement('canvas')
    canvas.width = OUTPUT
    canvas.height = OUTPUT
    const ctx = canvas.getContext('2d')
    const outScale = Math.max(OUTPUT / img.naturalWidth, OUTPUT / img.naturalHeight) * zoom.value
    const drawWidth = img.naturalWidth * outScale
    const drawHeight = img.naturalHeight * outScale
    const factor = OUTPUT / PREVIEW
    const dx = (OUTPUT - drawWidth) / 2 + offsetX.value * factor
    const dy = (OUTPUT - drawHeight) / 2 + offsetY.value * factor

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, OUTPUT, OUTPUT)
    ctx.drawImage(img, dx, dy, drawWidth, drawHeight)

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
    emit('save', blob || null)
  } catch {
    emit('save', null)
  } finally {
    isSaving.value = false
  }
}

onMounted(() => {
  imageUrl.value = URL.createObjectURL(props.file)
})

onBeforeUnmount(() => {
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
})
</script>

<template>
  <div class="avatar-cropper">
    <div
      ref="previewEl"
      class="avatar-cropper__preview"
      tabindex="0"
      role="application"
      aria-label="Предпросмотр аватара. Перетаскивайте изображение мышью или стрелками клавиатуры"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @keydown="onKeyMove"
    >
      <img
        v-if="imageUrl"
        class="avatar-cropper__image"
        :src="imageUrl"
        alt="Предпросмотр аватара"
        draggable="false"
        :style="imageStyle"
        @load="onImageLoad"
      />
      <span class="avatar-cropper__ring" aria-hidden="true" />
    </div>

    <div class="avatar-cropper__controls">
      <label class="avatar-cropper__zoom">
        <span>Масштаб</span>
        <input v-model.number="zoom" type="range" min="1" max="3" step="0.05" @input="clampOffsets" />
      </label>
      <div class="avatar-cropper__actions">
        <button type="button" class="settings-button" :disabled="isSaving" @click="save">
          {{ isSaving ? 'Готовим…' : 'Сохранить аватар' }}
        </button>
        <button type="button" class="settings-button settings-button--ghost" :disabled="isSaving" @click="emit('cancel')">
          Отмена
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.avatar-cropper {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 16px;
}

.avatar-cropper__preview {
  position: relative;
  flex: 0 0 auto;
  width: 240px;
  height: 240px;
  overflow: hidden;
  border-radius: 50%;
  background: var(--surface-soft);
  cursor: grab;
  touch-action: none;
}

.avatar-cropper__preview:active {
  cursor: grabbing;
}

.avatar-cropper__preview:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.avatar-cropper__image {
  position: absolute;
  max-width: none;
  user-select: none;
  pointer-events: none;
}

.avatar-cropper__ring {
  position: absolute;
  inset: 0;
  border: 3px solid color-mix(in srgb, var(--surface) 85%, transparent);
  border-radius: 50%;
  pointer-events: none;
}

.avatar-cropper__controls {
  display: flex;
  flex: 1 1 200px;
  flex-direction: column;
  gap: 12px;
  min-width: 180px;
}

.avatar-cropper__zoom {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--stone);
  font-size: 12px;
}

.avatar-cropper__zoom input {
  width: 100%;
  accent-color: var(--coral);
}

.avatar-cropper__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.settings-button {
  padding: 8px 14px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: 700 13px/1.2 var(--f);
  cursor: pointer;
}

.settings-button--ghost {
  border-color: var(--line);
}

.settings-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.settings-button:disabled {
  cursor: progress;
  opacity: 0.55;
}
</style>

