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
  isReply: { type: Boolean, default: false },
  // В блоке комментариев на странице трека закрепление не показываем
  allowPin: { type: Boolean, default: true }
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
  () => props.comment.author?.name || props.comment.author?.username || DELETED_USER_NAME
)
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
    :class="{
      'comment-item--reply': isReply,
      'comment-item--deleted': isDeleted,
      'comment-item--pinned': comment.pinned && allowPin
    }"
    :id="`comment-${comment.id}`"
  >
    <div class="comment-item__avatar">
      <UserAvatar
        :name="authorName"
        :username="comment.author?.username || ''"
        :avatar-url="comment.author?.avatarUrl || ''"
        :rank-key="comment.author?.rankKey || ''"
        :size="isReply ? 34 : 44"
      />
    </div>

    <div class="comment-item__main">
      <header class="comment-item__head">
        <NuxtLink
          v-if="comment.author?.id && !isDeleted"
          class="comment-item__author"
          :to="{ path: '/map', query: { user: comment.author.id } }"
          :title="`Открыть треки пользователя ${authorName}`"
          @click="emit('close')"
        >
          {{ authorName }}
        </NuxtLink>
        <span v-else class="comment-item__author comment-item__author--deleted">
          {{ authorName }}
        </span>

        <span v-if="comment.pinned && allowPin" class="comment-item__badge">Закреплён</span>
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
          <svg class="comment-item__icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 14L4 9l5-5M4 9h10a6 6 0 016 6v3" />
          </svg>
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
          v-if="comment.canPin && allowPin"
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
          :allow-pin="allowPin"
          @reply="emit('reply', $event)"
          @changed="emit('changed')"
          @close="emit('close')"
        />
      </div>
    </div>
  </article>
</template>


<style scoped>
/* Список комментариев — по макету design/comment.html: аватар слева,
   имя и время в строку, действия мягкими кнопками, ответы с линией ветки */
.comment-item {
  display: grid;
  grid-template-columns: 44px 1fr;
  gap: 0 14px;
  padding: 16px 0;
  border-top: 1px solid var(--line-soft);
  color: var(--night);
  font-family: var(--f);
  font-size: 15px;
  line-height: 1.5;
}

.comment-item:first-child {
  border-top: 0;
}

.comment-item--reply {
  grid-template-columns: 34px 1fr;
  gap: 0 12px;
  padding: 10px 0;
  border-top: 0;
  position: relative;
}

.comment-item--reply::before {
  content: '';
  position: absolute;
  top: 26px;
  left: -22px;
  width: 16px;
  height: 2px;
  background: var(--line-soft);
}

.comment-item__avatar {
  flex: 0 0 auto;
  line-height: 0;
}

.comment-item__main {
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
  font-size: 15px;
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
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--night);
  color: var(--lime);
  font-size: 11px;
  font-weight: 700;
}

.comment-item--pinned {
  margin: 4px -12px;
  padding: 16px 12px;
  border-radius: 16px;
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--lime) 20%, transparent),
    transparent
  );
}

.comment-item__time,
.comment-item__edited {
  color: color-mix(in srgb, var(--night) 40%, transparent);
  font-size: 13px;
}

.comment-item__text {
  margin: 4px 0 8px;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  font-size: 15px;
  line-height: 1.55;
}

.comment-item--reply .comment-item__text {
  font-size: 14.5px;
}

.comment-item__deleted {
  margin: 4px 0 8px;
  color: var(--stone);
  font-style: italic;
}

.comment-item__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-left: -8px;
}

.comment-item__action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border: 0;
  border-radius: 10px;
  background: none;
  color: color-mix(in srgb, var(--night) 62%, transparent);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.comment-item__action:hover:not(:disabled) {
  background: color-mix(in srgb, var(--night) 6%, transparent);
  color: var(--night);
  text-decoration: none;
}

.comment-item__action:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.comment-item__action:disabled {
  cursor: default;
  opacity: 0.55;
}

.comment-item__icon {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.comment-item__action--danger {
  color: var(--danger);
}

.comment-item__action--primary {
  padding: 10px 20px;
  border: 0;
  border-radius: 999px;
  background: var(--night);
  color: var(--lime);
  font-size: 14px;
  font-weight: 700;
}

.comment-item__action--primary:hover:not(:disabled) {
  color: var(--lime);
  text-decoration: none;
  filter: brightness(1.06);
}

.comment-item__replies {
  position: relative;
  margin-top: 6px;
  padding-left: 22px;
}

.comment-item__replies::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 18px;
  left: 0;
  width: 2px;
  border-radius: 2px;
  background: var(--line-soft);
}

.comment-item__textarea {
  box-sizing: border-box;
  display: block;
  width: 100%;
  min-height: 72px;
  margin-top: 4px;
  padding: 12px 14px;
  border: 1.5px solid var(--line-soft);
  border-radius: 18px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-size: 15px;
  line-height: 1.5;
  resize: vertical;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}

.comment-item__textarea:focus-visible {
  outline: none;
  border-color: var(--night);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--lime) 45%, transparent);
}

.comment-item__edit-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}

.comment-item__count {
  margin-right: auto;
  color: color-mix(in srgb, var(--night) 40%, transparent);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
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

@media (max-width: 560px) {
  .comment-item:not(.comment-item--reply) {
    grid-template-columns: 38px 1fr;
    gap: 0 10px;
  }

  .comment-item:not(.comment-item--reply) .comment-item__avatar :deep(.user-avatar) {
    width: 38px !important;
    height: 38px !important;
    font-size: 14px !important;
  }
}
</style>

