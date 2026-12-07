<script setup>
// Черновики только что выбранных файлов: показываем предложенное название, его можно
// поправить до сохранения. На сервер уйдёт ровно то, что осталось в поле ввода.
defineProps({
  drafts: { type: Array, required: true },
  isSaving: { type: Boolean, default: false }
})

const emit = defineEmits(['rename', 'save', 'cancel'])

const kilometersFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
})
const metersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

// Подсказка под полем: откуда взялось название
const SOURCE_TITLES = {
  peak: 'По карте — вершина',
  area: 'По карте — район',
  gpx: 'Из названия GPX',
  filename: 'Из имени файла'
}

function hintOf(draft) {
  if (draft.isSuggesting) return 'Подбираем название по карте…'
  if (draft.edited) return 'Ваше название'

  return `${SOURCE_TITLES[draft.source] ?? SOURCE_TITLES.filename} (${draft.fileName})`
}

function formatDistance(distanceKm) {
  return `${kilometersFormat.format(distanceKm)} км`
}

function formatAscent(ascentM) {
  return `${metersFormat.format(ascentM)} м`
}
</script>

<template>
  <section class="drafts" aria-label="Новые треки">
    <h2 class="drafts__title">Новые треки</h2>

    <form class="drafts__form" @submit.prevent="emit('save')">
      <ul class="drafts__list">
        <li v-for="draft in drafts" :key="draft.key" class="drafts__item">
          <label class="drafts__label" :for="`draft-name-${draft.key}`">Название трека</label>
          <input
            :id="`draft-name-${draft.key}`"
            class="drafts__input"
            type="text"
            maxlength="120"
            autocomplete="off"
            :value="draft.name"
            :disabled="isSaving"
            @input="emit('rename', draft.key, $event.target.value)"
          >
          <p class="drafts__hint">
            {{ formatDistance(draft.distanceKm) }} · {{ formatAscent(draft.ascentM) }} ·
            {{ hintOf(draft) }}
          </p>
        </li>
      </ul>

      <div class="drafts__actions">
        <button type="submit" class="drafts__button" :disabled="isSaving">
          {{ isSaving ? 'Сохраняем…' : 'Сохранить' }}
        </button>
        <button
          type="button"
          class="drafts__button drafts__button--ghost"
          :disabled="isSaving"
          @click="emit('cancel')"
        >
          Отмена
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.drafts {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 14px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #f8fafc;
}

.drafts__title {
  margin: 0;
  color: #475569;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.drafts__form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.drafts__list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: min(35vh, 220px);
  overflow-y: auto;
}

.drafts__item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.drafts__label {
  color: #64748b;
  font-size: 13px;
}

.drafts__input {
  box-sizing: border-box;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  background: #fff;
  color: #1e293b;
  font: inherit;
  font-size: 14px;
}

.drafts__input:focus-visible {
  border-color: #2b6cb0;
  outline: 2px solid #2b6cb0;
  outline-offset: 1px;
}

.drafts__input:disabled {
  background: #f1f5f9;
  cursor: progress;
}

.drafts__hint {
  margin: 0;
  color: #64748b;
  font-size: 13px;
}

.drafts__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.drafts__button {
  padding: 8px 16px;
  border: none;
  border-radius: 8px;
  background: #2b6cb0;
  color: #fff;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.drafts__button:hover:not(:disabled) {
  background: #2c5282;
}

.drafts__button:disabled {
  cursor: progress;
  opacity: 0.7;
}

.drafts__button--ghost {
  border: 1px solid #cbd5e1;
  background: #fff;
  color: #334155;
}

.drafts__button--ghost:hover:not(:disabled) {
  background: #f1f5f9;
}

@media (max-width: 600px) {
  .drafts {
    padding: 8px 10px;
  }

  .drafts__button {
    flex: 1 1 auto;
  }
}
</style>
