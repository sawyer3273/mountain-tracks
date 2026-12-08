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
  { value: VIEW_3D_TRACKS, label: '3D все треки' }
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
  padding: 2px;
  border: 1px solid #cbd5e1;
  border-radius: 999px;
  background: #f1f5f9;
}

.map-view-modes__button {
  padding: 6px 16px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: #475569;
  font: inherit;
  font-size: 14px;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.map-view-modes__button:hover:not(.map-view-modes__button--active) {
  color: #1e293b;
}

.map-view-modes__button--active {
  background: #fff;
  color: #1e293b;
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.15);
}

.map-view-modes__button:focus-visible {
  outline: 2px solid #2b6cb0;
  outline-offset: 2px;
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
