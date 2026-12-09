<script setup>
// Свитчер фотографий на карте: включён — маркеры снимков видны, выключен — скрыты.
// Состояние общее (composables/useMapPhotos.js), поэтому выбор действует сразу и на
// обычной карте, и в 3D-обзоре, и запоминается между визитами
defineProps({
  // Показывать ли сам свитчер: когда фото нет, переключать нечего
  visible: { type: Boolean, default: true },
  // floating — «таблеткой» поверх карты, plain — в панели над картой
  variant: { type: String, default: 'plain' }
})

const { photosVisible, togglePhotos } = useMapPhotos()
</script>

<template>
  <label
    v-if="visible"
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
  color: #0f172a;
  font: inherit;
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
  background: #cbd5e1;
  transition: background 0.15s ease;
}

.photo-switch__thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.3);
  transition: transform 0.15s ease;
}

.photo-switch__input:checked + .photo-switch__track {
  background: #2b6cb0;
}

.photo-switch__input:checked + .photo-switch__track .photo-switch__thumb {
  transform: translateX(14px);
}

/* Клавиатурный фокус виден на самой «дорожке»: чекбокс спрятан */
.photo-switch__input:focus-visible + .photo-switch__track {
  outline: 2px solid #2b6cb0;
  outline-offset: 2px;
}

/* Плашка поверх карты: та же «таблетка», что у переключателя видов */
.photo-switch--floating {
  position: absolute;
  top: 10px;
  right: 10px;
  /* Выше слоёв карты, но ниже попапов — попап фото важнее свитчера */
  z-index: 700;
  padding: 6px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow:
    0 1px 2px rgba(15, 23, 42, 0.14),
    0 6px 16px rgba(15, 23, 42, 0.18);
}

.photo-switch--floating:hover {
  background: #fff;
}

/* В панели над картой: сосед переключателя видов */
.photo-switch--plain {
  padding: 6px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 999px;
  background: #f1f5f9;
}
</style>
