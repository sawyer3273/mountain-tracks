<script setup>
import { commentTextSegments } from '#shared/utils/comments'

// Текст комментария: простой текст + кликабельные http(s)-ссылки. Разметка
// не используется (v-html нет), поэтому HTML из комментария не выполняется
const props = defineProps({
  text: { type: String, default: '' }
})

const segments = computed(() => commentTextSegments(props.text))
</script>

<template>
  <template v-for="(segment, index) in segments" :key="index">
    <a
      v-if="segment.type === 'link'"
      class="comment-text__link"
      :href="segment.href"
      target="_blank"
      rel="nofollow noopener noreferrer"
    >
      {{ segment.text }}
    </a>
    <template v-else>{{ segment.text }}</template>
  </template>
</template>

<style scoped>
.comment-text__link {
  color: var(--accent-ink);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 2px;
  word-break: break-word;
}

.comment-text__link:focus-visible {
  border-radius: 4px;
  outline: var(--focus-ring);
  outline-offset: 2px;
}
</style>
