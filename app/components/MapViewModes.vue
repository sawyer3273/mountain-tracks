<script setup>
import { VIEW_3D_TRACKS, VIEW_HEAT, VIEW_TRACKS } from '~/utils/mapViews'

// Переключатель вида: линии треков, тепловая карта и обзор всех треков в 3D.
// Стоит и на обычной карте, и в 3D-обзоре, поэтому вынесен в отдельный компонент
defineProps({
  // Что показано сейчас: 'tracks' | 'heat' | '3d'
  mode: { type: String, required: true }
})

const emit = defineEmits(['change'])

const VIEWS = [
  { value: VIEW_TRACKS, label: 'Треки' },
  { value: VIEW_HEAT, label: 'Heatmap' },
  { value: VIEW_3D_TRACKS, label: '3D' }
]
</script>

<template>
  <div class="map-view-modes" role="group" aria-label="Вид карты">
    <button
      v-for="view in VIEWS"
      :key="view.value"
      type="button"
      class="map-view-modes__button"
      :class="{ 'map-view-modes__button--active': mode === view.value }"
      :aria-pressed="mode === view.value"
      @click="emit('change', view.value)"
    >
      {{ view.label }}
    </button>
  </div>
</template>

<style scoped>
.map-view-modes {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  font-family: var(--f);
}

.map-view-modes__button {
  padding: 7px 16px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--stone);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.map-view-modes__button:hover:not(.map-view-modes__button--active) {
  background: var(--surface-soft);
  color: var(--night);
}

.map-view-modes__button--active {
  background: var(--lime);
  color: var(--night);
  font-weight: 700;
}

.map-view-modes__button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* На узких экранах три вида не влезают в строку — делим её поровну */
@media (max-width: 600px) {
  .map-view-modes {
    display: flex;
  }

  .map-view-modes__button {
    flex: 1 1 0;
    padding: 8px 10px;
    font-size: 13px;
  }
}
</style>
