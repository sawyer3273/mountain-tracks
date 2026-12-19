<script setup>
import { badgeRankColor } from '#shared/utils/badges'
import { avatarVariantSize } from '#shared/utils/publicProfile'
import { authorColor } from '#shared/utils/trackView'

// Аватар пользователя: загруженный WebP нужного размера или сгенерированный
// кружок с инициалами и стабильным цветом (тот же алгоритм, что у авторов треков)
const props = defineProps({
  name: { type: String, default: '' },
  username: { type: String, default: '' },
  avatarUrl: { type: String, default: '' },
  size: { type: Number, default: 96 },
  // Цвет рамки текущего ранга: пустая строка — рамки нет (стартовый ранг)
  rankColor: { type: String, default: '' },
  // Ключ ранга для мест, где сервер присылает только его (списки, комментарии)
  rankKey: { type: String, default: '' }
})

const failed = ref(false)
const ringColor = computed(() => props.rankColor || badgeRankColor(props.rankKey))

watch(
  () => props.avatarUrl,
  () => {
    failed.value = false
  }
)

const initials = computed(() => {
  const source = String(props.name || props.username || '?').trim()
  const parts = source.split(/\s+/).filter(Boolean)

  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()

  return source.slice(0, 2).toUpperCase()
})

const color = computed(() => authorColor(props.username || props.name || 'user'))

const src = computed(() => {
  if (!props.avatarUrl || failed.value) return ''

  return props.avatarUrl.replace(/\/avatar\/\d+$/, `/avatar/${avatarVariantSize(props.size)}`)
})
</script>

<template>
  <span
    class="user-avatar"
    :class="{
      'user-avatar--image': Boolean(src),
      'user-avatar--rank': Boolean(ringColor),
      'user-avatar--rank-lg': Boolean(ringColor) && size >= 64
    }"
    :style="[
      {
        width: `${size}px`,
        height: `${size}px`,
        fontSize: `${Math.round(size * 0.38)}px`,
        '--avatar-color': color
      },
      ringColor ? { '--avatar-rank-color': ringColor } : null
    ]"
  >
    <img
      v-if="src"
      class="user-avatar__image"
      :src="src"
      :alt="`Аватар ${name || username}`"
      :width="size"
      :height="size"
      loading="lazy"
      decoding="async"
      @error="failed = true"
    />
    <span v-else class="user-avatar__initials" aria-hidden="true">{{ initials }}</span>
  </span>
</template>

<style scoped>
.user-avatar {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 50%;
  background: var(--avatar-color, var(--topo));
  color: var(--surface);
  font-family: var(--f);
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1;
  user-select: none;
}

.user-avatar__initials {
  font-size: 1em;
}

.user-avatar--image {
  background: var(--surface-soft);
}

/* Рамка ранга: светлый зазор отделяет цвет от аватара и фона страницы */
.user-avatar--rank {
  box-shadow:
    0 0 0 1px var(--surface),
    0 0 0 3px var(--avatar-rank-color);
}

.user-avatar--rank-lg {
  box-shadow:
    0 0 0 2px var(--surface),
    0 0 0 6px var(--avatar-rank-color);
}

.user-avatar__image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
