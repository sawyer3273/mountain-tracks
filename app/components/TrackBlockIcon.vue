<script setup>
// Иконки заголовков блоков страницы трека: тот же штриховой стиль, что у
// карточек показателей (TrackMetrics.vue), — контур 1.8 в цвет текста
const props = defineProps({
  // Ключ иконки: description, reverse, map, elevation, summit, analytics, photos,
  // participants, comments
  name: { type: String, required: true }
})

const ICONS = {
  description: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9 12h6', 'M9 16h6'],
  reverse: ['M4 8h14l-3-3', 'M20 16H6l3 3'],
  map: ['M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z', 'M9 4v14', 'M15 6v14'],
  elevation: ['M4 4v15h16', 'M6 15l4-4 3 2 5-6'],
  // Горы у горизонта: две вершины и водная гладь под ними (блок «Вершины рядом»)
  summit: ['M3 19l6-11 3 5 3-6 6 12z', 'M4 21h16'],
  analytics: ['M4 4v15h16', 'M6 13l4-4 3 3 5-6', 'M6 19h4', 'M13 19h5'],
  photos: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M7 8.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0'],
  participants: [
    'M6 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
    'M3 19c0-2.9 2.6-4.8 6-4.8s6 1.9 6 4.8',
    'M15.5 8.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
    'M17 14.6c2.3.3 4 1.9 4 4.4'
  ],
  comments: ['M4 5h16v11H9l-5 4.5z']
}

const paths = computed(() => ICONS[props.name] ?? [])
</script>

<template>
  <svg class="track-block-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path v-for="(d, index) in paths" :key="index" :d="d" />
  </svg>
</template>

<style scoped>
.track-block-icon {
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
