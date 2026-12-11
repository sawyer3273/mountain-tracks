<script setup>
// Поля оформления виджета: одни и те же для формы создания и для правки
// существующего. Значения проверяет сервер (shared/utils/embedOptions.js),
// здесь — только удобный ввод и подсказки
import {
  EMBED_BUTTON_STYLES,
  EMBED_LANGS,
  EMBED_THEMES
} from '#shared/utils/embedOptions'

const props = defineProps({
  modelValue: { type: Object, required: true },
  disabled: { type: Boolean, default: false }
})

const emit = defineEmits(['update:modelValue'])

const LANG_LABELS = { ru: 'Русский', en: 'English' }
const THEME_LABELS = { light: 'Светлая', dark: 'Тёмная' }
const STYLE_LABELS = { accent: 'Акцентный', light: 'Светлый', dark: 'Тёмный' }

function patch(changes) {
  emit('update:modelValue', { ...props.modelValue, ...changes })
}
</script>

<template>
  <div class="widget-settings">
    <label class="widget-settings__field">
      <span class="widget-settings__label">Язык подписей</span>
      <select
        class="widget-settings__input"
        :value="modelValue.lang"
        :disabled="disabled"
        @change="patch({ lang: $event.target.value })"
      >
        <option v-for="lang in EMBED_LANGS" :key="lang" :value="lang">{{ LANG_LABELS[lang] }}</option>
      </select>
    </label>

    <label class="widget-settings__field">
      <span class="widget-settings__label">Тема</span>
      <select
        class="widget-settings__input"
        :value="modelValue.theme"
        :disabled="disabled"
        @change="patch({ theme: $event.target.value })"
      >
        <option v-for="theme in EMBED_THEMES" :key="theme" :value="theme">
          {{ THEME_LABELS[theme] }}
        </option>
      </select>
    </label>

    <label class="widget-settings__field">
      <span class="widget-settings__label">Подпись кнопки</span>
      <input
        class="widget-settings__input"
        type="text"
        maxlength="32"
        :value="modelValue.buttonLabel"
        :disabled="disabled"
        @input="patch({ buttonLabel: $event.target.value })"
      >
      <span class="widget-settings__hint">на кнопке, которая открывает карту</span>
    </label>

    <label class="widget-settings__field">
      <span class="widget-settings__label">Стиль кнопки</span>
      <select
        class="widget-settings__input"
        :value="modelValue.buttonStyle"
        :disabled="disabled"
        @change="patch({ buttonStyle: $event.target.value })"
      >
        <option v-for="style in EMBED_BUTTON_STYLES" :key="style" :value="style">
          {{ STYLE_LABELS[style] }}
        </option>
      </select>
    </label>

    <label class="widget-settings__field">
      <span class="widget-settings__label">Цвет акцента</span>
      <input
        class="widget-settings__input widget-settings__input--color"
        type="color"
        :value="modelValue.accent"
        :disabled="disabled"
        @input="patch({ accent: $event.target.value })"
      >
    </label>

    <!-- Флаги: фото, рельеф и автозапуск облёта -->
    <div class="widget-settings__flags">
      <label class="widget-settings__flag">
        <input
          type="checkbox"
          :checked="modelValue.photos"
          :disabled="disabled"
          @change="patch({ photos: $event.target.checked })"
        >
        <span>Фото на карте</span>
      </label>
      <label class="widget-settings__flag">
        <input
          type="checkbox"
          :checked="modelValue.terrain"
          :disabled="disabled"
          @change="patch({ terrain: $event.target.checked })"
        >
        <span>Рельеф 3D</span>
      </label>
      <label class="widget-settings__flag">
        <input
          type="checkbox"
          :checked="modelValue.autoplay"
          :disabled="disabled"
          @change="patch({ autoplay: $event.target.checked })"
        >
        <span>Облёт при открытии</span>
      </label>
    </div>
  </div>
</template>

<style scoped>
.widget-settings {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}

.widget-settings__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  color: #4a5568;
}

.widget-settings__label {
  font-size: 12px;
}

.widget-settings__input {
  box-sizing: border-box;
  width: 100%;
  padding: 7px 10px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #fff;
  font: inherit;
  font-size: 14px;
  color: #1a202c;
}

.widget-settings__input:focus-visible {
  outline: 2px solid #2b6cb0;
  outline-offset: 1px;
}

.widget-settings__input--color {
  height: 34px;
  padding: 2px;
}

.widget-settings__hint {
  font-size: 11px;
  color: #718096;
}

.widget-settings__flags {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  grid-column: 1 / -1;
}

.widget-settings__flag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: #2d3748;
}
</style>
