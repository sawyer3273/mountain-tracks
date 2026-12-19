<script setup>
import { resolveCoverPhotoId } from '#shared/utils/trackCover'

// Выбор главного фото обложки трека: сетка превью и вариант «Автоматически».
// Используется в форме редактирования на странице трека (светлая тема) и в
// полноэкранном редакторе трека (тёмная тема)
const props = defineProps({
  photos: { type: Array, default: () => [] },
  // id выбранного фото; пустая строка — обложка автоматически (первое фото)
  modelValue: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  variant: { type: String, default: 'light' }
})

const emit = defineEmits(['update:modelValue'])

const list = computed(() => (Array.isArray(props.photos) ? props.photos : []))
const effectiveId = computed(() => resolveCoverPhotoId(list.value, props.modelValue || null))

function select(id) {
  if (props.disabled) return

  emit('update:modelValue', id ?? '')
}
</script>

<template>
  <div
    class="track-cover-picker"
    :class="`track-cover-picker--${variant}`"
    role="group"
    aria-label="Фото обложки трека"
  >
    <p v-if="!list.length" class="track-cover-picker__empty">
      К треку пока не привязаны фото — загрузите их на странице «Фото», и здесь можно
      будет выбрать обложку.
    </p>

    <template v-else>
      <div class="track-cover-picker__grid">
        <button
          type="button"
          class="track-cover-picker__auto"
          :class="{ 'is-active': !modelValue }"
          :aria-pressed="!modelValue"
          :disabled="disabled"
          @click="select('')"
        >
          Автоматически
          <span>первое фото</span>
        </button>

        <button
          v-for="photo in list"
          :key="photo.id"
          type="button"
          class="track-cover-picker__item"
          :class="{ 'is-active': effectiveId === photo.id }"
          :aria-pressed="effectiveId === photo.id"
          :title="photo.caption || 'Фото трека'"
          :disabled="disabled"
          @click="select(photo.id)"
        >
          <img
            class="track-cover-picker__image"
            :src="photo.thumbUrl"
            :alt="photo.caption || 'Фото трека'"
            loading="lazy"
            decoding="async"
          >
          <span v-if="effectiveId === photo.id" class="track-cover-picker__badge">
            {{ modelValue ? 'Обложка' : 'По умолчанию' }}
          </span>
        </button>
      </div>

      <p class="track-cover-picker__hint">
        Это фото показывается на карточке трека в профиле и в превью ссылки. Без выбора
        обложкой становится первое фото.
      </p>
    </template>
  </div>
</template>

<style scoped>
.track-cover-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  color: var(--night, #0f172a);
  font-family: inherit;
  font-size: 12px;
  font-weight: 400;
}

.track-cover-picker__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
  gap: 8px;
  max-height: 248px;
  padding: 2px;
  overflow-y: auto;
}

.track-cover-picker__auto,
.track-cover-picker__item {
  box-sizing: border-box;
  aspect-ratio: 1 / 1;
  border-radius: 12px;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.track-cover-picker__auto {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 6px;
  border: 1px dashed var(--line, rgba(148, 163, 184, 0.6));
  background: var(--surface-soft, rgba(148, 163, 184, 0.08));
  color: inherit;
  font: inherit;
  text-align: center;
}

.track-cover-picker__auto span {
  color: var(--stone, #64748b);
  font-size: 10px;
}

.track-cover-picker__item {
  position: relative;
  display: block;
  padding: 0;
  overflow: hidden;
  border: 2px solid transparent;
  background: var(--surface-soft, rgba(148, 163, 184, 0.12));
}

.track-cover-picker__image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.track-cover-picker__auto.is-active {
  border-style: solid;
  border-color: var(--accent, #0284c7);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, #0284c7) 22%, transparent);
}

.track-cover-picker__item.is-active {
  border-color: var(--accent, #0284c7);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, #0284c7) 22%, transparent);
}

.track-cover-picker__auto:focus-visible,
.track-cover-picker__item:focus-visible {
  outline: var(--focus-ring, 2px solid #0284c7);
  outline-offset: 2px;
}

.track-cover-picker__auto:disabled,
.track-cover-picker__item:disabled {
  cursor: default;
  opacity: 0.55;
}

.track-cover-picker__badge {
  position: absolute;
  right: 5px;
  bottom: 5px;
  left: 5px;
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.78);
  color: #ffffff;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.4;
  text-align: center;
}

.track-cover-picker__hint,
.track-cover-picker__empty {
  margin: 0;
  color: var(--stone, #64748b);
  font-size: 11px;
  font-weight: 400;
  line-height: 1.4;
}

.track-cover-picker--dark {
  color: #e2e8f0;
}

.track-cover-picker--dark .track-cover-picker__auto {
  border-color: rgba(148, 163, 184, 0.45);
  background: rgba(15, 23, 42, 0.55);
}

.track-cover-picker--dark .track-cover-picker__item {
  background: rgba(15, 23, 42, 0.55);
}

.track-cover-picker--dark .track-cover-picker__auto span,
.track-cover-picker--dark .track-cover-picker__hint,
.track-cover-picker--dark .track-cover-picker__empty {
  color: #94a3b8;
}

.track-cover-picker--dark .track-cover-picker__auto.is-active,
.track-cover-picker--dark .track-cover-picker__item.is-active {
  border-color: #38bdf8;
  box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.35);
}
</style>
