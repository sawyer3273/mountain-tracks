<script setup>
import { avatarVariantSize } from '#shared/utils/publicProfile'
import { authorColor } from '#shared/utils/trackView'

// Аватар пользователя: загруженный WebP нужного размера или сгенерированный
// кружок с инициалами и стабильным цветом (тот же алгоритм, что у авторов треков)
const props = defineProps({
  name: { type: String, default: '' },
  username: { type: String, default: '' },
  avatarUrl: { type: String, default: '' },
  size: { type: Number, default: 96 }
})

const failed = ref(false)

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
    :class="{ 'user-avatar--image': Boolean(src) }"
    :style="{
      width: `${size}px`,
      height: `${size}px`,
      fontSize: `${Math.round(size * 0.38)}px`,
      '--avatar-color': color
    }"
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

.user-avatar__image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
