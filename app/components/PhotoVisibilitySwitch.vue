<script setup>
// Свитчер фотографий на карте: включён — маркеры снимков видны, выключен — скрыты.
// Состояние общее (composables/useMapPhotos.js), поэтому выбор действует сразу и на
// обычной карте, и в 3D-обзоре, и запоминается между визитами
defineProps({
  // floating — «таблеткой» поверх карты, plain — в панели над картой
  variant: { type: String, default: 'plain' }
})

const { photosVisible, togglePhotos } = useMapPhotos()
</script>

<template>
  <label
    class="photo-switch"
    :class="`photo-switch--${variant}`"
    :title="photosVisible ? 'Скрыть фотографии на карте' : 'Показать фотографии на карте'"
  >
    <!-- Настоящий чекбокс прячем, но оставляем доступным с клавиатуры и читалкам -->
    <input
      class="photo-switch__input"
      type="checkbox"
      :checked="photosVisible"
      @change="togglePhotos"
    >
    <span class="photo-switch__track" aria-hidden="true">
      <span class="photo-switch__thumb" />
    </span>
    <span class="photo-switch__label">Фото</span>
  </label>
</template>

<style scoped>
.photo-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  color: var(--night);
  font: inherit;
  font-family: var(--f);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}

.photo-switch__input {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  border: 0;
  clip-path: inset(50%);
  white-space: nowrap;
}

.photo-switch__track {
  position: relative;
  display: block;
  flex: none;
  width: 34px;
  height: 20px;
  border-radius: 999px;
  background: var(--topo);
  transition: background 0.15s ease;
}

.photo-switch__thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--night) 30%, transparent);
  transition: transform 0.15s ease, background 0.15s ease;
}

.photo-switch__input:checked + .photo-switch__track {
  background: var(--lime);
}

.photo-switch__input:checked + .photo-switch__track .photo-switch__thumb {
  background: var(--night);
  transform: translateX(14px);
}

/* Клавиатурный фокус виден на самой «дорожке»: чекбокс спрятан */
.photo-switch__input:focus-visible + .photo-switch__track {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Плашка поверх карты: та же «таблетка», что у переключателя видов */
.photo-switch--floating {
  position: absolute;
  top: 10px;
  right: 10px;
  /* Выше слоёв карты, но ниже попапов — попап фото важнее свитчера */
  z-index: 700;
  padding: 7px 13px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  box-shadow: var(--shadow-floating);
}

.photo-switch--floating:hover {
  background: var(--surface);
}

/* В панели над картой: сосед переключателя видов */
.photo-switch--plain {
  padding: 7px 13px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
}
</style>
