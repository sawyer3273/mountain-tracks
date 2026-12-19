<script setup>
import {
  COMMENT_MAX_LENGTH,
  COMMENT_REPLIES_PAGE_SIZE,
  COMMENT_TARGET_PHOTO,
  COMMENT_TARGET_TRACK,
  validateCommentText
} from '#shared/utils/comments'
import { toMessage } from '~/utils/trackApi'

// Панель обсуждения: справа от фото на десктопе, снизу на мобильном; у точки —
// боковая панель; у трека — встроенный блок на странице трека. Форма, ветки с
// «Показать ещё», фокус-ловушка и aria-live
const props = defineProps({
  trackId: { type: String, required: true },
  targetType: { type: String, required: true },
  photoId: { type: String, default: '' },
  pointKey: { type: String, default: '' },
  lat: { type: Number, default: null },
  lon: { type: Number, default: null },
  distanceM: { type: Number, default: null },
  photo: { type: Object, default: null },
  title: { type: String, default: '' },
  // Встроенный режим: без своего оверлея и фото — панель живёт внутри
  // существующей модалки просмотра снимка (лайтбокс с стрелками)
  embedded: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'changed'])

const route = useRoute()
const { data: session } = useFetch('/api/auth/me', { key: 'auth-session' })
const currentUser = computed(() => session.value?.user ?? null)
const { fetchPhotoComments, fetchPointComments, fetchTrackTargetComments, createComment } =
  useTrackComments()

const comments = ref([])
const target = ref(null)
const total = ref(0)
const sortOrder = ref('new')
const isLoading = ref(true)
const loadError = ref('')
const formText = ref('')
const formError = ref('')
const isSending = ref(false)
const replyTo = ref(null)
const repliesLimits = reactive({})
const now = ref(Date.now())
const announcement = ref('')
const panelEl = ref(null)
const closeEl = ref(null)
const textareaEl = ref(null)
let clock = null
let previousOverflow = ''
let previousFocus = null

const isPhoto = computed(() => props.targetType === COMMENT_TARGET_PHOTO)
const isTrack = computed(() => props.targetType === COMMENT_TARGET_TRACK)
const isPoint = computed(() => !isPhoto.value && !isTrack.value)
// Встроенный блок на странице трека живёт по макету design/comment.html:
// заголовок со счётчиком, сортировка и композер с аватаром
const trackCard = computed(() => props.embedded && isTrack.value)
const photo = computed(() => props.photo)
const titleText = computed(() => {
  if (trackCard.value) return 'Комментарии'
  if (props.title) return props.title
  if (isTrack.value) return 'Комментарии к треку'
  if (!isPhoto.value) return 'Обсуждение точки'

  return props.embedded ? 'Комментарии' : 'Комментарии к фото'
})
const loginHint = computed(() =>
  isTrack.value ? 'чтобы оставить комментарий' : 'чтобы задать вопрос'
)
const charCount = computed(() => formText.value.length)
const submitDisabled = computed(
  () =>
    isSending.value ||
    !currentUser.value ||
    !formText.value.trim() ||
    charCount.value > COMMENT_MAX_LENGTH
)
const loginLink = computed(() => ({ path: '/login', query: route.query }))
const pointLat = computed(() => Number(target.value?.lat ?? props.lat))
const pointLon = computed(() => Number(target.value?.lon ?? props.lon))
const pointDistanceM = computed(() => Number(target.value?.distanceM ?? props.distanceM))
const isEmpty = computed(() => !isLoading.value && !loadError.value && !comments.value.length)
// На странице трека порядок задаёт переключатель из макета; закреплённые
// комментарии отдельно не поднимаем и не помечаем
const displayComments = computed(() => {
  if (!trackCard.value) return comments.value

  const direction = sortOrder.value === 'old' ? 1 : -1

  return [...comments.value].sort((a, b) => {
    const timeA = Date.parse(a.createdAt)
    const timeB = Date.parse(b.createdAt)
    const first = Number.isFinite(timeA) ? timeA : 0
    const second = Number.isFinite(timeB) ? timeB : 0

    if (first !== second) return (first - second) * direction

    return String(a.id ?? '').localeCompare(String(b.id ?? '')) * direction
  })
})

function shownReplies(root) {
  const limit = repliesLimits[root.id] ?? COMMENT_REPLIES_PAGE_SIZE

  return (root.replies ?? []).slice(0, limit)
}

function commentForDisplay(root) {
  return { ...root, replies: shownReplies(root) }
}

function hasMoreReplies(root) {
  return (root.replyCount ?? 0) > shownReplies(root).length
}

function moreRepliesCount(root) {
  return Math.max(0, (root.replyCount ?? 0) - shownReplies(root).length)
}

function showMoreReplies(root) {
  const current = repliesLimits[root.id] ?? COMMENT_REPLIES_PAGE_SIZE

  repliesLimits[root.id] = current + 5
}

let loadSeq = 0

async function loadComments() {
  const seq = ++loadSeq

  isLoading.value = true
  loadError.value = ''

  try {
    const data = isTrack.value
      ? await fetchTrackTargetComments(props.trackId)
      : isPhoto.value
        ? await fetchPhotoComments(props.photoId || props.photo?.id)
        : await fetchPointComments(props.trackId, props.pointKey)

    if (seq !== loadSeq) return

    comments.value = Array.isArray(data?.comments) ? data.comments : []
    target.value = data?.target ?? null
    const serverTotal = Number(data?.total)
    total.value = Number.isFinite(serverTotal)
      ? serverTotal
      : comments.value.reduce(
          (sum, root) => sum + 1 + (root.replyCount ?? root.replies?.length ?? 0),
          0
        )
  } catch (error) {
    if (seq !== loadSeq) return

    comments.value = []
    total.value = 0
    loadError.value = toMessage(error, 'Не удалось загрузить комментарии')
  } finally {
    if (seq === loadSeq) isLoading.value = false
  }
}

function startReply(rootId, authorName) {
  replyTo.value = { rootId, authorName }
  formError.value = ''
  nextTick(() => textareaEl.value?.focus())
}

function cancelReply() {
  replyTo.value = null
}

function ensureFormVisible() {
  if (typeof window === 'undefined') return

  // На телефоне клавиатура перекрывает нижнюю часть экрана: через мгновение
  // после фокуса подтягиваем поле в видимую область
  setTimeout(() => textareaEl.value?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250)
}

async function submit() {
  if (submitDisabled.value) return

  const validated = validateCommentText(formText.value)

  if (!validated.ok) {
    formError.value = validated.message
    return
  }

  const payload = { text: validated.text }

  if (replyTo.value?.rootId) {
    payload.parentId = replyTo.value.rootId
  } else if (isTrack.value) {
    payload.targetType = COMMENT_TARGET_TRACK
  } else if (isPhoto.value) {
    payload.targetType = COMMENT_TARGET_PHOTO
    payload.photoId = props.photoId || props.photo?.id
  } else {
    payload.targetType = props.targetType
    payload.lat = pointLat.value
    payload.lon = pointLon.value
    payload.distanceM = pointDistanceM.value
  }

  isSending.value = true
  formError.value = ''

  try {
    await createComment(props.trackId, payload)
    announcement.value = replyTo.value ? 'Ответ добавлен' : 'Комментарий добавлен'
    formText.value = ''
    replyTo.value = null
    await loadComments()
    emit('changed')
  } catch (error) {
    formError.value = toMessage(error, 'Не удалось отправить комментарий')
  } finally {
    isSending.value = false
  }
}

async function onChanged() {
  await loadComments()
  announcement.value = 'Комментарии обновлены'
  emit('changed')
}

function onReplyFromItem(payload) {
  startReply(payload.rootId, payload.authorName)
}

function formatDistanceM(value) {
  if (!Number.isFinite(value)) return ''

  return value < 1000
    ? `${Math.round(value)} м`
    : `${(value / 1000).toFixed(1).replace('.', ',')} км`
}

function onKeydown(event) {
  if (props.embedded) return

  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    emit('close')

    return
  }

  if (event.key !== 'Tab') return

  const root = panelEl.value
  if (!root) return

  const focusables = [
    ...root.querySelectorAll(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ].filter((element) => element.offsetParent !== null)

  if (!focusables.length) {
    event.preventDefault()

    return
  }

  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  const active = document.activeElement

  if (event.shiftKey && (active === first || !root.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || !root.contains(active))) {
    event.preventDefault()
    first.focus()
  }
}

function onOverlayClick() {
  if (props.embedded) return

  emit('close')
}

onMounted(async () => {
  clock = setInterval(() => {
    now.value = Date.now()
  }, 60_000)

  if (props.embedded) {
    await loadComments()

    return
  }

  previousFocus = document.activeElement
  previousOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  document.addEventListener('keydown', onKeydown)

  await loadComments()
  await nextTick()
  closeEl.value?.focus()
})

onBeforeUnmount(() => {
  if (clock) clearInterval(clock)

  if (props.embedded) return

  document.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = previousOverflow
  previousFocus?.focus?.()
})

watch(
  () => [props.trackId, props.photoId, props.pointKey, props.targetType],
  () => {
    // Переключили снимок стрелкой — не отправляем черновик ответа к прошлому фото
    replyTo.value = null
    formText.value = ''
    formError.value = ''
    sortOrder.value = 'new'
    announcement.value = ''
    loadComments()
  }
)
</script>

<template>
  <Teleport to="body" :disabled="embedded">
    <div
      class="comment-panel-overlay"
      :class="{
        'comment-panel-overlay--photo': isPhoto && !embedded,
        'comment-panel-overlay--embedded': embedded
      }"
      @click.self="onOverlayClick"
    >
      <section
        ref="panelEl"
        class="comment-panel"
        :class="{
          'comment-panel--photo': isPhoto && !embedded,
          'comment-panel--point': isPoint && !embedded,
          'comment-panel--track': isTrack && !embedded,
          'comment-panel--track-page': trackCard,
          'comment-panel--embedded': embedded
        }"
        :role="embedded ? undefined : 'dialog'"
        :aria-modal="embedded ? undefined : 'true'"
        :aria-label="titleText"
      >
        

        <div class="comment-panel__side">
          <header class="comment-panel__head">
            <h2 class="comment-panel__title">
              <TrackBlockIcon v-if="trackCard" name="comments" />
              <span>{{ titleText }}</span>
            </h2>
            <span v-if="trackCard" class="comment-panel__count">{{ total }}</span>
            <div
              v-if="trackCard"
              class="comment-panel__sort"
              role="group"
              aria-label="Порядок комментариев"
            >
              <button
                type="button"
                class="comment-panel__sort-button"
                :class="{ 'comment-panel__sort-button--active': sortOrder === 'new' }"
                :aria-pressed="sortOrder === 'new'"
                @click="sortOrder = 'new'"
              >
                Сначала новые
              </button>
              <button
                type="button"
                class="comment-panel__sort-button"
                :class="{ 'comment-panel__sort-button--active': sortOrder === 'old' }"
                :aria-pressed="sortOrder === 'old'"
                @click="sortOrder = 'old'"
              >
                Сначала старые
              </button>
            </div>
            <button
              v-if="!embedded"
              ref="closeEl"
              type="button"
              class="comment-panel__close"
              aria-label="Закрыть комментарии"
              @click="emit('close')"
            >
              ×
            </button>
          </header>

          <p
            v-if="isPoint && Number.isFinite(pointDistanceM)"
            class="comment-panel__point-meta"
          >
            Точка на треке · {{ formatDistanceM(pointDistanceM) }} от начала
          </p>

          <div class="comment-panel__body">
            <p v-if="isLoading" class="comment-panel__hint">Загружаем комментарии…</p>

            <div v-else-if="loadError" class="comment-panel__error" role="alert">
              <span>{{ loadError }}</span>
              <button type="button" class="comment-panel__retry" @click="loadComments">
                Повторить
              </button>
            </div>

            <p v-else-if="isEmpty" class="comment-panel__empty">
              {{
                isTrack
                  ? 'Комментариев к треку пока нет. Оставьте первый.'
                  : 'Комментариев пока нет'
              }}
            </p>

            <template v-else>
              <div v-for="root in displayComments" :key="root.id" class="comment-panel__thread">
                <CommentItem
                  :comment="commentForDisplay(root)"
                  :track-id="trackId"
                  :viewer="currentUser"
                  :now="now"
                  :allow-pin="!trackCard"
                  @reply="onReplyFromItem"
                  @changed="onChanged"
                  @close="emit('close')"
                />

                <button
                  v-if="hasMoreReplies(root)"
                  type="button"
                  class="comment-panel__more"
                  @click="showMoreReplies(root)"
                >
                  Показать ещё {{ moreRepliesCount(root) }}
                </button>
              </div>
            </template>
          </div>

          <div class="comment-panel__form-wrap">
            <p class="comment-panel__sr" aria-live="polite">{{ announcement }}</p>

            <p v-if="!currentUser" class="comment-panel__login">
              <NuxtLink class="comment-panel__login-link" :to="loginLink">Войдите</NuxtLink>,
              {{ loginHint }}
            </p>

            <form
              v-else
              class="comment-panel__form comment-panel__form--composer"
              @submit.prevent="submit"
            >
              <div class="comment-panel__form-main">
                <p v-if="replyTo" class="comment-panel__reply-to">
                  Ответ для <strong>{{ replyTo.authorName }}</strong>
                  <button type="button" class="comment-panel__reply-cancel" @click="cancelReply">
                    Отмена
                  </button>
                </p>

                <div class="comment-panel__box">
                  <label class="comment-panel__field">
                    <span class="comment-panel__sr">Текст комментария</span>
                    <textarea
                      ref="textareaEl"
                      v-model="formText"
                      class="comment-panel__textarea"
                      rows="3"
                      :maxlength="COMMENT_MAX_LENGTH"
                      :disabled="isSending"
                      :placeholder="
                        replyTo
                          ? 'Ваш ответ…'
                          : trackCard
                            ? 'Расскажите, как прошли, что видели, на что обратить внимание'
                            : isTrack
                              ? 'Оставить комментарий к треку…'
                              : 'Оставить комментарий…'
                      "
                      @keydown.ctrl.enter.prevent="submit"
                      @keydown.meta.enter.prevent="submit"
                      @focus="ensureFormVisible"
                    />
                  </label>

                  <div class="comment-panel__form-bar">
                    <span
                      class="comment-panel__counter"
                      :class="{ 'comment-panel__counter--over': charCount > COMMENT_MAX_LENGTH }"
                    >
                      {{ charCount }} / {{ COMMENT_MAX_LENGTH }}
                    </span>
                    <span v-if="formError" class="comment-panel__form-error" role="alert">
                      {{ formError }}
                    </span>
                    <button
                      type="submit"
                      class="comment-panel__submit"
                      :disabled="submitDisabled"
                    >
                      <span>{{ isSending ? 'Отправляем…' : 'Отправить' }}</span>
                      <svg
                        class="comment-panel__send-icon"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.comment-panel-overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 16px;
  background: color-mix(in srgb, var(--night) 58%, transparent);
  font-family: var(--f);
}

.comment-panel {
  display: flex;
  width: min(1040px, 100%);
  max-height: min(88dvh, 760px);
  overflow: hidden;
  border: 1px solid var(--tm-border);
  border-radius: var(--r);
  background: var(--tm-card);
  box-shadow: var(--shadow-floating);
  color: var(--tm-forest);
}

.comment-panel--point,
.comment-panel--track {
  width: min(460px, 100%);
  max-height: min(86dvh, 720px);
  margin-left: auto;
  align-self: stretch;
}

/* Встроенный режим: панель занимает правую колонку лайтбокса с фото */
.comment-panel-overlay--embedded {
  position: static;
  inset: auto;
  z-index: auto;
  display: flex;
  align-items: stretch;
  justify-content: stretch;
  width: 100%;
  height: 100%;
  padding: 0;
  background: none;
}

.comment-panel--embedded {
  width: 100%;
  height: 100%;
  max-height: none;
  border-radius: inherit;
  box-shadow: none;
}

.comment-panel--embedded .comment-panel__side {
  flex: 1 1 auto;
  width: 100%;
  min-height: 0;
  border-radius: inherit;
}

.comment-panel--embedded .comment-panel__body {
  min-height: 0;
}

.comment-panel__photo {
  display: flex;
  flex: 1 1 58%;
  flex-direction: column;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 16px;
  background: color-mix(in srgb, var(--night) 92%, var(--paper));
}

.comment-panel__photo-image {
  display: block;
  max-width: 100%;
  max-height: calc(88dvh - 80px);
  margin: 0 auto;
  border-radius: 12px;
  object-fit: contain;
}

.comment-panel__photo-caption {
  margin: 0;
  color: var(--paper);
  font-size: 13px;
  line-height: 1.4;
  text-align: center;
}

.comment-panel__side {
  /* Палитра комментариев из design/comment.html: она задана на боковой
     колонке, чтобы не менять тёмную подложку фото в лайтбоксе */
  --night: var(--tm-forest);
  --stone: var(--tm-ink-muted);
  --line: color-mix(in srgb, var(--tm-forest) 9%, transparent);
  --line-soft: color-mix(in srgb, var(--tm-forest) 9%, transparent);
  --surface: var(--tm-card);
  --surface-soft: color-mix(in srgb, var(--tm-forest) 6%, transparent);
  --lime: var(--tm-lime);
  display: flex;
  flex: 1 1 42%;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--tm-card);
  color: var(--tm-forest);
}

.comment-panel--point .comment-panel__side,
.comment-panel--track .comment-panel__side {
  flex: 1 1 auto;
}

.comment-panel__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--line-soft);
}

.comment-panel__title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: -0.01em;
}

.comment-panel__close {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--surface);
  color: var(--stone);
  font: inherit;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.comment-panel__close:hover {
  color: var(--night);
  background: var(--surface-soft);
}

.comment-panel__close:focus-visible,
.comment-panel__retry:focus-visible,
.comment-panel__submit:focus-visible,
.comment-panel__more:focus-visible,
.comment-panel__reply-cancel:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.comment-panel__point-meta {
  margin: 0;
  padding: 8px 14px 0;
  color: var(--stone);
  font-size: 12px;
}

.comment-panel__body {
  flex: 1 1 auto;
  min-height: 120px;
  overflow-y: auto;
  padding: 4px 14px 8px;
  overscroll-behavior: contain;
}

.comment-panel__hint,
.comment-panel__empty {
  margin: 16px 0;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.5;
}

.comment-panel__error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 16px 0;
  color: var(--danger);
  font-size: 13px;
}

.comment-panel__retry,
.comment-panel__more {
  padding: 4px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.comment-panel__more {
  margin: 2px 0 8px 42px;
}

.comment-panel__retry:hover,
.comment-panel__more:hover {
  background: var(--surface-soft);
}

.comment-panel__thread .comment-panel__more {
  margin-top: 0;
}



.comment-panel__form-wrap {
  flex: 0 0 auto;
  padding: 10px 14px max(12px, env(safe-area-inset-bottom));
  border-top: 1px solid var(--line-soft);
  background: var(--surface);
}

.comment-panel__login {
  margin: 0;
  color: var(--stone);
  font-size: 13px;
}

.comment-panel__login-link {
  color: var(--accent-ink);
  font-weight: 700;
}

.comment-panel__form {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.comment-panel__form-main {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

/* В обычных панелях обёртка не меняет поток: поле и строка кнопок остаются
   соседними элементами формы; в блоке трека она становится белой коробкой */
.comment-panel__box {
  display: contents;
}

.comment-panel__reply-to {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--stone);
  font-size: 12px;
}

.comment-panel__reply-cancel {
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent-ink);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.comment-panel__textarea {
  box-sizing: border-box;
  display: block;
  width: 100%;
  min-height: 76px;
  max-height: 180px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-size: 14px;
  line-height: 1.45;
  resize: vertical;
}

.comment-panel__textarea:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.comment-panel__form-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.comment-panel__counter {
  color: var(--stone);
  font-size: 11px;
}

.comment-panel__counter--over {
  color: var(--danger);
  font-weight: 700;
}

.comment-panel__form-error {
  flex: 1 1 100%;
  color: var(--danger);
  font-size: 12px;
}

.comment-panel__submit {
  margin-left: auto;
  padding: 7px 16px;
  border: 2px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.comment-panel__submit:hover:not(:disabled) {
  filter: brightness(1.07);
}

.comment-panel__submit:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.comment-panel__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

/* Оформление комментариев по макету design/comment.html: лес, кремовый,
   лайм и коралл. Палитра задана на .comment-panel__side, поэтому комментарии
   к фото, точке и треку выглядят одинаково; карточка на странице трека
   сохраняет цвет остальных блоков (#f8f7f3) */
.comment-panel--track-page {
  height: auto;
  max-height: none;
  background: var(--tm-card);
}

.comment-panel .comment-panel__head {
  gap: 10px;
  padding: 20px 24px;
  border-bottom: 1px solid var(--line-soft);
}

.comment-panel .comment-panel__title {
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.01em;
}

/* Заголовок встроенного блока на странице трека — тем же шрифтом, что
   у остальных блоков страницы (.track-panel__title, .track-gallery__title) */
.comment-panel.comment-panel--track-page .comment-panel__title {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: normal;
}

.comment-panel .comment-panel__count {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--tm-lime);
  color: var(--tm-forest);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.35;
}

.comment-panel .comment-panel__sort {
  display: flex;
  gap: 4px;
  margin-left: auto;
  padding: 3px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--tm-forest) 6%, transparent);
}

.comment-panel .comment-panel__sort-button {
  padding: 6px 12px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: color-mix(in srgb, var(--tm-forest) 62%, transparent);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.comment-panel .comment-panel__sort-button--active {
  background: var(--tm-forest);
  color: var(--tm-cream);
}

.comment-panel .comment-panel__sort-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.comment-panel .comment-panel__body {
  min-height: 0;
  padding: 8px 24px 4px;
}

.comment-panel--track-page .comment-panel__body {
  overflow: visible;
}

.comment-panel .comment-panel__thread + .comment-panel__thread {
  border-top: 1px solid var(--line-soft);
}

.comment-panel .comment-panel__hint,
.comment-panel .comment-panel__empty {
  font-size: 14px;
  line-height: 1.55;
}

.comment-panel .comment-panel__more {
  margin: 0 0 8px 58px;
  padding: 6px 0;
  border: 0;
  border-radius: 0;
  background: none;
  color: color-mix(in srgb, var(--tm-forest) 86%, var(--tm-card));
  font-size: 13px;
  font-weight: 700;
}

.comment-panel .comment-panel__more:hover {
  background: none;
  text-decoration: underline;
  text-decoration-color: var(--tm-lime);
  text-underline-offset: 3px;
}

.comment-panel .comment-panel__form-wrap {
  padding: 18px 24px max(22px, env(safe-area-inset-bottom));
  border-top: 1px solid var(--line-soft);
  background: color-mix(in srgb, var(--tm-cream) 45%, var(--tm-card));
}

.comment-panel .comment-panel__login {
  color: var(--tm-ink-muted);
  font-size: 14px;
}

.comment-panel .comment-panel__login-link {
  color: var(--tm-forest);
  text-decoration-color: var(--tm-lime);
  text-underline-offset: 3px;
}

.comment-panel__form--composer {
  display: block;
}

.comment-panel__form--composer .comment-panel__box {
  display: block;
  padding: 12px 14px 10px;
  border: 1.5px solid var(--line-soft);
  border-radius: 18px;
  background: #fff;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}

.comment-panel__form--composer .comment-panel__box:focus-within {
  border-color: var(--tm-forest);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--tm-lime) 45%, transparent);
}

.comment-panel .comment-panel__reply-to {
  color: color-mix(in srgb, var(--tm-forest) 62%, transparent);
  font-size: 13px;
}

.comment-panel .comment-panel__reply-cancel {
  color: var(--tm-forest);
}

.comment-panel__form--composer .comment-panel__textarea {
  min-height: 64px;
  max-height: 240px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--tm-forest);
  font-size: 15px;
  line-height: 1.5;
  resize: none;
}

.comment-panel__form--composer .comment-panel__textarea:focus-visible {
  outline: none;
}

.comment-panel__form--composer .comment-panel__textarea::placeholder {
  color: color-mix(in srgb, var(--tm-forest) 42%, transparent);
}

.comment-panel__form--composer .comment-panel__form-bar {
  gap: 12px;
  margin-top: 6px;
}

.comment-panel .comment-panel__counter {
  color: color-mix(in srgb, var(--tm-forest) 42%, transparent);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.comment-panel .comment-panel__submit {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  border: 0;
  border-radius: 999px;
  background: var(--tm-forest);
  color: var(--tm-lime);
  font-size: 14px;
  font-weight: 700;
}

.comment-panel .comment-panel__submit:hover:not(:disabled) {
  filter: brightness(1.08);
}

.comment-panel .comment-panel__submit:disabled {
  background: color-mix(in srgb, var(--tm-forest) 10%, transparent);
  color: color-mix(in srgb, var(--tm-forest) 42%, transparent);
  cursor: not-allowed;
  opacity: 1;
}

.comment-panel__send-icon {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.comment-panel :deep(.comment-item__textarea) {
  background: #fff;
}

@media (max-width: 760px) {
  .comment-panel-overlay {
    align-items: flex-end;
    padding: 0;
  }

  .comment-panel,
  .comment-panel--photo,
  .comment-panel--point,
  .comment-panel--track {
    flex-direction: column;
    width: 100%;
    max-height: 92dvh;
    margin: 0;
    border-radius: var(--r) var(--r) 0 0;
  }

  .comment-panel-overlay--embedded {
    align-items: stretch;
  }

  .comment-panel--embedded {
    flex-direction: row;
    max-height: none;
    border-radius: inherit;
  }

  .comment-panel__photo {
    flex: 0 0 auto;
    max-height: 34dvh;
    padding: 10px 12px;
  }

  .comment-panel__photo-image {
    max-height: calc(34dvh - 48px);
  }

  .comment-panel__side {
    flex: 1 1 auto;
    min-height: 0;
  }

  .comment-panel__body {
    min-height: 0;
  }
}

@media (max-width: 560px) {
  .comment-panel .comment-panel__head {
    padding: 16px;
  }

  .comment-panel .comment-panel__body {
    padding: 4px 16px;
  }

  .comment-panel .comment-panel__form-wrap {
    padding: 14px 16px max(18px, env(safe-area-inset-bottom));
  }

  .comment-panel .comment-panel__sort {
    display: none;
  }

  .comment-panel .comment-panel__more {
    margin-left: 48px;
  }
}
</style>

