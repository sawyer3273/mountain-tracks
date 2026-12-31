<script setup>
import { DIFFICULTY_LEVELS } from '#shared/utils/trackDifficulty'

// Фильтры списка треков на карте: чипы уровней сложности (можно выбрать
// несколько) и сортировка. Значения поднимает родитель — список фильтруется
// тем же applyTrackListFilters, что и серверный API.
const props = defineProps({
  levels: { type: Array, default: () => [] },
  sort: { type: String, default: 'date' },
  // Профиль пользователя держит свою сортировку (в том числе «по длине»),
  // поэтому там чипы сложности показываются без встроенного селекта
  showSort: { type: Boolean, default: true }
})

const emit = defineEmits(['update:levels', 'update:sort'])

function isActive(level) {
  return props.levels.includes(level)
}

function toggleLevel(level) {
  const next = isActive(level)
    ? props.levels.filter((item) => item !== level)
    : [...props.levels, level]

  emit('update:levels', next)
}

function clearLevels() {
  if (props.levels.length) emit('update:levels', [])
}

function onSort(event) {
  emit('update:sort', event.target.value)
}
</script>

<template>
  <div class="track-filters">
    <div class="track-filters__chips" role="group" aria-label="Фильтр по сложности">
      <button
        type="button"
        class="track-filters__chip"
        :class="{ 'track-filters__chip--active': !levels.length }"
        :aria-pressed="!levels.length"
        @click="clearLevels"
      >
        Все
      </button>
      <button
        v-for="level in DIFFICULTY_LEVELS"
        :key="level.key"
        type="button"
        class="track-filters__chip"
        :class="[
          `track-filters__chip--${level.key}`,
          { 'track-filters__chip--active': isActive(level.key) }
        ]"
        :aria-pressed="isActive(level.key)"
        @click="toggleLevel(level.key)"
      >
        {{ level.label }}
      </button>
    </div>

    <label v-if="showSort" class="track-filters__sort">
      <span class="track-filters__sort-label">Сортировка</span>
      <select class="track-filters__select" :value="sort" @change="onSort">
        <option value="date">Сначала новые</option>
        <option value="difficulty_asc">Сложность: по возрастанию</option>
        <option value="difficulty_desc">Сложность: по убыванию</option>
      </select>
    </label>
  </div>
</template>

<style scoped>
.track-filters {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-family: var(--f);
}

.track-filters__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.track-filters__chip {
  padding: 4px 6px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--surface);
  color: var(--stone);
  font: 700 11px/1.2 var(--f);
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.track-filters__chip:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.track-filters__chip--active {
  border-color: var(--night);
  background: var(--night);
  color: var(--paper);
}

.track-filters__chip--easy.track-filters__chip--active {
  border-color: var(--lime);
  background: var(--lime);
  color: var(--night);
}

.track-filters__chip--medium.track-filters__chip--active {
  border-color: var(--topo);
  background: color-mix(in srgb, var(--topo) 70%, var(--surface));
  color: var(--night);
}

.track-filters__chip--hard.track-filters__chip--active {
  border-color: var(--coral);
  background: color-mix(in srgb, var(--coral) 28%, var(--surface));
  color: var(--night);
}

.track-filters__chip--extreme.track-filters__chip--active {
  border-color: var(--night);
  background: var(--night);
  color: var(--paper);
}

.track-filters__sort {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
}

.track-filters__sort-label {
  flex: 0 0 auto;
}

.track-filters__select {
  flex: 1 1 auto;
  min-width: 0;
  padding: 4px 8px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: 600 11px/1.2 var(--f);
  cursor: pointer;
}

.track-filters__select:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Телефон: все чипы сложности укладываются в одну строку. Шрифт, отступы и зазоры
   чуть меньше, а перенос выключен — иначе «Очень сложный» уезжает на вторую строку
   и вместе с поиском и сортировкой съедает пол-шторки */
@media (max-width: 600px) {
  .track-filters__chips {
    flex-wrap: nowrap;
    gap: 3px;
  }

  .track-filters__chip {
    padding: 4px 5px;
    font-size: 10px;
    white-space: nowrap;
  }
}
</style>
