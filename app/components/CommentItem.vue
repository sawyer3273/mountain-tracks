<script setup>
import {
  COMMENT_MAX_LENGTH,
  DELETED_USER_NAME,
  commentTimeAgo,
  isCommentEditable,
  validateCommentText
} from '#shared/utils/comments'
import { toMessage } from '~/utils/trackApi'

// Один комментарий ветки: аватар, имя, время, текст, действия. Ответы лежат
// вложенными элементами того же компонента (isReply), но глубже одного уровня
// ветка не уходит — ответ на ответ сервер прикрепляет к корню
const props = defineProps({
  comment: { type: Object, required: true },
  trackId: { type: String, required: true },
  viewer: { type: Object, default: null },
  now: { type: Number, default: () => Date.now() },
  isReply: { type: Boolean, default: false }
})

const emit = defineEmits(['reply', 'changed', 'close'])

const { updateComment, deleteComment, reportComment, pinComment } = useTrackComments()

const isEditing = ref(false)
const editText = ref('')
const isSaving = ref(false)
const isBusy = ref(false)
const isReported = ref(false)
const errorMessage = ref('')

const isDeleted = computed(() => props.comment.deleted === true)
const authorName = computed(
  () => props.comment.author?.username || DELETED_USER_NAME
)
const initial = computed(() => authorName.value.trim().charAt(0).toUpperCase() || '?')
const timeLabel = computed(() => commentTimeAgo(props.comment.createdAt, props.now))
const editLength = computed(() => editText.value.length)
const rootId = computed(() => props.comment.parentId ?? props.comment.id)
// Кнопка «Изменить» гаснет по истечении 15 минут даже без перезагрузки панели:
// сервер всё равно проверит окно ещё раз
const canEditNow = computed(
  () =>
    Boolean(props.comment.canEdit) &&
    isCommentEditable(
      {
        authorId: props.comment.authorId,
        createdAt: props.comment.createdAt,
        deletedAt: props.comment.deletedAt
      },
      props.viewer?.id,
      props.now
    )
)

function startEdit() {
  if (!canEditNow.value) return

  isEditing.value = true
  editText.value = props.comment.text
  errorMessage.value = ''
}

function cancelEdit() {
  isEditing.value = false
  editText.value = ''
  errorMessage.value = ''
}

// Ctrl+Enter сохраняет правку, Esc отменяет
async function saveEdit() {
  if (isSaving.value) return

  const validated = validateCommentText(editText.value)
  if (!validated.ok) {
    errorMessage.value = validated.message
    return
  }

  isSaving.value = true
  errorMessage.value = ''

  try {
    await updateComment(props.comment.id, validated.text)
    isEditing.value = false
    emit('changed')
  } catch (error) {
    errorMessage.value = toMessage(error, 'Не удалось сохранить комментарий')
  } finally {
    isSaving.value = false
  }
}

async function onDelete() {
  if (isBusy.value) return
  if (!window.confirm('Удалить комментарий?')) return

  isBusy.value = true
  errorMessage.value = ''

  try {
    await deleteComment(props.comment.id, props.trackId)
    emit('changed')
  } catch (error) {
    errorMessage.value = toMessage(error, 'Не удалось удалить комментарий')
  } finally {
    isBusy.value = false
  }
}

async function onReport() {
  if (isBusy.value || isReported.value) return
  if (!window.confirm('Пожаловаться на комментарий?')) return

  isBusy.value = true
  errorMessage.value = ''

  try {
    await reportComment(props.comment.id)
    isReported.value = true
  } catch (error) {
    errorMessage.value = toMessage(error, 'Не удалось отправить жалобу')
  } finally {
    isBusy.value = false
  }
}

async function onPin() {
  if (isBusy.value) return

  isBusy.value = true
  errorMessage.value = ''

  try {
    await pinComment(props.comment.id, !props.comment.pinned, props.trackId)
    emit('changed')
  } catch (error) {
    errorMessage.value = toMessage(error, 'Не удалось закрепить комментарий')
  } finally {
    isBusy.value = false
  }
}

function onReply() {
  emit('reply', { rootId: rootId.value, authorName: authorName.value })
}
</script>

<template>
  <article
    class="comment-item"
    :class="{ 'comment-item--reply': isReply, 'comment-item--deleted': isDeleted }"
    :id="`comment-${comment.id}`"
  >
    <div class="comment-item__avatar" aria-hidden="true">{{ initial }}</div>

    <div class="comment-item__main">
      <header class="comment-item__head">
        <NuxtLink
          v-if="comment.author?.id && !isDeleted"
          class="comment-item__author"
          :to="{ path: '/map', query: { user: comment.author.id } }"
          :title="`Открыть треки пользователя ${comment.author.username}`"
          @click="emit('close')"
        >
          {{ comment.author.username }}
        </NuxtLink>
        <span v-else class="comment-item__author comment-item__author--deleted">
          {{ authorName }}
        </span>

        <span v-if="comment.pinned" class="comment-item__badge">Закреплён</span>
        <time class="comment-item__time" :datetime="comment.createdAt">{{ timeLabel }}</time>
        <span v-if="comment.edited && !isDeleted" class="comment-item__edited">изменено</span>
      </header>

      <template v-if="isEditing">
        <label class="comment-item__edit-label">
          <span class="comment-item__sr">Текст комментария</span>
          <textarea
            v-model="editText"
            class="comment-item__textarea"
            rows="3"
            :maxlength="COMMENT_MAX_LENGTH"
            :disabled="isSaving"
            @keydown.ctrl.enter.prevent="saveEdit"
            @keydown.meta.enter.prevent="saveEdit"
            @keydown.esc.prevent="cancelEdit"
          />
        </label>
        <div class="comment-item__edit-bar">
          <span class="comment-item__count">{{ editLength }} / {{ COMMENT_MAX_LENGTH }}</span>
          <button
            type="button"
            class="comment-item__action comment-item__action--primary"
            :disabled="isSaving || !editText.trim()"
            @click="saveEdit"
          >
            {{ isSaving ? 'Сохраняем…' : 'Сохранить' }}
          </button>
          <button
            type="button"
            class="comment-item__action"
            :disabled="isSaving"
            @click="cancelEdit"
          >
            Отмена
          </button>
        </div>
      </template>

      <p v-else-if="isDeleted" class="comment-item__deleted">Комментарий удалён</p>

      <p v-else class="comment-item__text">
        <CommentText :text="comment.text" />
      </p>

      <footer v-if="!isDeleted && !isEditing" class="comment-item__actions">
        <button v-if="viewer" type="button" class="comment-item__action" @click="onReply">
          Ответить
        </button>
        <button
          v-if="viewer"
          type="button"
          class="comment-item__action"
          :disabled="isBusy || isReported"
          @click="onReport"
        >
          {{ isReported ? 'Жалоба отправлена' : 'Пожаловаться' }}
        </button>
        <button
          v-if="canEditNow"
          type="button"
          class="comment-item__action"
          :disabled="isBusy"
          @click="startEdit"
        >
          Изменить
        </button>
        <button
          v-if="comment.canDelete"
          type="button"
          class="comment-item__action comment-item__action--danger"
          :disabled="isBusy"
          @click="onDelete"
        >
          Удалить
        </button>
        <button
          v-if="comment.canPin"
          type="button"
          class="comment-item__action"
          :disabled="isBusy"
          @click="onPin"
        >
          {{ comment.pinned ? 'Открепить' : 'Закрепить' }}
        </button>
      </footer>

      <p v-if="errorMessage" class="comment-item__error" role="alert">{{ errorMessage }}</p>

      <div v-if="comment.replies?.length" class="comment-item__replies">
        <CommentItem
          v-for="reply in comment.replies"
          :key="reply.id"
          :comment="reply"
          :track-id="trackId"
          :viewer="viewer"
          :now="now"
          :is-reply="true"
          @reply="emit('reply', $event)"
          @changed="emit('changed')"
          @close="emit('close')"
        />
      </div>
    </div>
  </article>
</template>


<style scoped>
.comment-item {
  display: flex;
  gap: 10px;
  padding: 12px 0;
  border-top: 1px solid var(--line-soft);
  color: var(--night);
  font-family: var(--f);
  font-size: 14px;
  line-height: 1.45;
}

.comment-item:first-child {
  border-top: 0;
}

.comment-item--reply {
  padding: 8px 0 0;
  border-top: 0;
}

.comment-item__avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 999px;
  background: var(--lime-soft);
  color: var(--night);
  font-size: 13px;
  font-weight: 800;
}

.comment-item--reply .comment-item__avatar {
  width: 26px;
  height: 26px;
  background: var(--surface-soft);
  border: 1px solid var(--line-soft);
  font-size: 11px;
}

.comment-item__main {
  flex: 1 1 auto;
  min-width: 0;
}

.comment-item__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
}

.comment-item__author {
  color: var(--night);
  font-weight: 700;
  text-decoration: none;
}

.comment-item__author:hover {
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-underline-offset: 3px;
}

.comment-item__author--deleted {
  color: var(--stone);
  font-weight: 600;
}

.comment-item__author:focus-visible {
  border-radius: 4px;
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.comment-item__badge {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--coral-soft);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 700;
}

.comment-item__time,
.comment-item__edited {
  color: var(--stone);
  font-size: 12px;
}

.comment-item__text {
  margin: 4px 0 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.comment-item__deleted {
  margin: 4px 0 0;
  color: var(--stone);
  font-style: italic;
}

.comment-item__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  margin-top: 6px;
}

.comment-item__action {
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--stone);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.comment-item__action:hover:not(:disabled) {
  color: var(--night);
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-underline-offset: 3px;
}

.comment-item__action:focus-visible {
  border-radius: 4px;
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.comment-item__action:disabled {
  cursor: default;
  opacity: 0.55;
}

.comment-item__action--danger {
  color: var(--danger);
}

.comment-item__action--primary {
  padding: 5px 12px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
}

.comment-item__action--primary:hover:not(:disabled) {
  color: var(--night);
  text-decoration: none;
  filter: brightness(1.06);
}

.comment-item__replies {
  margin-top: 8px;
  padding-left: 10px;
  border-left: 2px solid var(--line-soft);
}

.comment-item__textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 72px;
  margin-top: 4px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  resize: vertical;
}

.comment-item__textarea:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.comment-item__edit-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}

.comment-item__count {
  margin-right: auto;
  color: var(--stone);
  font-size: 11px;
}

.comment-item__error {
  margin: 6px 0 0;
  color: var(--danger);
  font-size: 12px;
}

.comment-item__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>

