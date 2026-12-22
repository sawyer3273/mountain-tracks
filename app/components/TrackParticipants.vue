<script setup>
import { normalizeParticipantStatus } from '#shared/utils/trackParticipants'
import { toMessage } from '~/utils/trackApi'

// Участие в чужом треке: кнопка заявки и список/окно участников. Владелец видит
// в окне очередь заявок и решает их здесь же, остальные — только подтверждённых
// участников. Сами заявки не раскрываются: сервер отдаёт pending только владельцу.
// На странице трека (inline) список показывается сразу в блоке, без кнопки и окна.
const props = defineProps({
  track: { type: Object, required: true },
  inline: { type: Boolean, default: false }
})

const emit = defineEmits(['changed', 'open-owner'])

const { data: sessionData } = await useFetch('/api/auth/me', { key: 'auth-session' })
const route = useRoute()
const requestFetch = useRequestFetch()
// Очередь заявок владельца — общая с шапкой и профилем: решение в этом окне
// сразу обновляет счётчик и список, не дожидаясь перезагрузки страницы
const { loadJoinRequests } = useJoinRequests()

const currentUserId = computed(() => sessionData.value?.user?.id ?? '')
const trackId = computed(() => props.track?.id ?? '')
const titleId = computed(() => `participants-title-${trackId.value}`)

const owner = ref(null)
// Владелец всегда считается участником: до загрузки счётчика на кнопке уже стоит 1
const count = ref(props.track?.id ? 1 : 0)
const myStatus = ref(normalizeParticipantStatus(props.track?.participationStatus))
const isOwner = ref(false)
const participants = ref([])
const pending = ref([])
const isLoading = ref(false)
const isBusy = ref(false)
const actionError = ref('')

const isOwnTrack = computed(
  () =>
    isOwner.value ||
    Boolean(currentUserId.value && props.track?.ownerId === currentUserId.value)
)
const canJoin = computed(() => Boolean(trackId.value) && !isOwnTrack.value)

function isCurrentUser(userId) {
  return Boolean(currentUserId.value && userId === currentUserId.value)
}

function personName(person) {
  return person?.name || person?.username || 'Пользователь'
}

function applyParticipants(response) {
  owner.value = response?.owner ?? null
  count.value = Number(response?.count) || 0
  myStatus.value = normalizeParticipantStatus(response?.myStatus)
  isOwner.value = response?.isOwner === true
  participants.value = Array.isArray(response?.participants) ? response.participants : []
  pending.value = Array.isArray(response?.pending) ? response.pending : []
}

async function loadInfo() {
  if (!trackId.value) return

  isLoading.value = true

  try {
    const response = await requestFetch(
      `/api/tracks/${encodeURIComponent(trackId.value)}/participants`
    )

    applyParticipants(response)
  } catch (error) {
    actionError.value = toMessage(error, 'Не удалось загрузить участников')
  } finally {
    isLoading.value = false
  }
}

watch(
  () => trackId.value,
  () => {
    actionError.value = ''
    myStatus.value = normalizeParticipantStatus(props.track?.participationStatus)
    loadInfo()
  },
  { immediate: true }
)

async function join() {
  if (isBusy.value || !canJoin.value) return

  isBusy.value = true
  actionError.value = ''

  try {
    await $fetch(`/api/tracks/${encodeURIComponent(trackId.value)}/join`, { method: 'POST' })
    await loadInfo()
    emit('changed')
  } catch (error) {
    actionError.value = toMessage(error, 'Не удалось подать заявку')
  } finally {
    isBusy.value = false
  }
}

// Отмена заявки и выход из участников — один и тот же DELETE своей записи
async function leave() {
  if (isBusy.value) return

  isBusy.value = true
  actionError.value = ''
  modalError.value = ''

  try {
    await $fetch(`/api/tracks/${encodeURIComponent(trackId.value)}/join`, { method: 'DELETE' })
    await loadInfo()
    emit('changed')
  } catch (error) {
    const message = toMessage(error, 'Не удалось отменить участие')

    if (isModalOpen.value) modalError.value = message
    else actionError.value = message
  } finally {
    isBusy.value = false
  }
}

const isModalOpen = ref(false)
const dialogEl = ref(null)
const closeButtonEl = ref(null)
const modalError = ref('')
const modalBusyKey = ref('')
let previousFocus = null
let bodyOverflow = ''

function focusableElements() {
  if (!dialogEl.value) return []

  return Array.from(
    dialogEl.value.querySelectorAll(
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
    )
  )
}

// Esc закрывает окно, Tab ходит по кругу внутри окна — фокус не уходит на карту
function onModalKeydown(event) {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeModal()
    return
  }

  if (event.key !== 'Tab') return

  const items = focusableElements()

  if (!items.length) {
    event.preventDefault()
    return
  }

  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement

  if (event.shiftKey && (active === first || !dialogEl.value?.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || !dialogEl.value?.contains(active))) {
    event.preventDefault()
    first.focus()
  }
}

function openModal() {
  if (!trackId.value) return

  modalError.value = ''
  previousFocus = document.activeElement
  bodyOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  isModalOpen.value = true

  window.addEventListener('keydown', onModalKeydown)
  nextTick(() => closeButtonEl.value?.focus())
  loadInfo()
}

function closeModal() {
  if (!isModalOpen.value) return

  window.removeEventListener('keydown', onModalKeydown)
  document.body.style.overflow = bodyOverflow
  isModalOpen.value = false
  previousFocus?.focus?.()
  previousFocus = null
}

// Клик по владельцу в окне участников: закрываем окно и отдаём владельца родителю —
// он покажет все треки этого автора тем же способом, что и клик по имени в списке
function openOwner() {
  const ownerId = owner.value?.userId
  if (!ownerId) return

  closeModal()
  emit('open-owner', { ownerId })
}

function formatRequestDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(date)
}

async function decide(userId, decision) {
  modalBusyKey.value = `${decision}:${userId}`
  modalError.value = ''

  try {
    await $fetch(
      `/api/tracks/${encodeURIComponent(trackId.value)}/participants/${encodeURIComponent(userId)}/${decision}`,
      { method: 'POST' }
    )
    await loadInfo()
    emit('changed')
    if (isOwner.value) await loadJoinRequests(true)
  } catch (error) {
    modalError.value = toMessage(error, 'Не удалось обработать заявку')
  } finally {
    modalBusyKey.value = ''
  }
}

async function removeParticipant(userId) {
  modalBusyKey.value = `remove:${userId}`
  modalError.value = ''

  try {
    await $fetch(
      `/api/tracks/${encodeURIComponent(trackId.value)}/participants/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    )
    await loadInfo()
    emit('changed')
    if (isOwner.value) await loadJoinRequests(true)
  } catch (error) {
    modalError.value = toMessage(error, 'Не удалось убрать участника')
  } finally {
    modalBusyKey.value = ''
  }
}

onBeforeUnmount(() => {
  if (isModalOpen.value) {
    window.removeEventListener('keydown', onModalKeydown)
    document.body.style.overflow = bodyOverflow
  }
})
</script>

<template>
  <div class="participants">
    <!-- На странице трека список участников показывается сразу в блоке: владелец
         первым, остальные подтверждённые — ниже, себя помечаем «(Вы)» -->
    <div v-if="inline" class="participants__members">
      <p
        v-if="isLoading && !owner && !participants.length"
        class="participants__hint"
      >
        Загружаем участников…
      </p>
      <ul v-if="owner || participants.length" class="participants__list">
        <li v-if="owner" class="participants__item">
          <div class="participants__person">
            <UserAvatar
              :name="personName(owner)"
              :username="owner.username || ''"
              :avatar-url="owner.avatarUrl || ''"
              :rank-key="owner.rankKey || ''"
              :size="24"
            />
            <button
              v-if="owner.userId"
              type="button"
              class="participants__name participants__name--link"
              :title="`Открыть треки пользователя ${personName(owner)}`"
              @click="openOwner"
            >
              {{ personName(owner) }}<span v-if="isCurrentUser(owner.userId)" class="participants__self"> (Вы)</span>
            </button>
            <span v-else class="participants__name">
              {{ personName(owner) }}<span v-if="isCurrentUser(owner.userId)" class="participants__self"> (Вы)</span>
            </span>
          </div>
          <span class="participants__tag">Владелец</span>
        </li>
        <li
          v-for="person in participants"
          :key="person.userId"
          class="participants__item"
        >
          <div class="participants__person">
            <UserAvatar
              :name="personName(person)"
              :username="person.username || ''"
              :avatar-url="person.avatarUrl || ''"
              :rank-key="person.rankKey || ''"
              :size="24"
            />
            <span class="participants__name">
              {{ personName(person) }}<span v-if="isCurrentUser(person.userId)" class="participants__self"> (Вы)</span>
            </span>
            <button
              v-if="isCurrentUser(person.userId) && myStatus === 'approved'"
              type="button"
              class="participants__leave"
              :disabled="isBusy"
              aria-label="Выйти из участников"
              :title="isBusy ? 'Выходим…' : 'Выйти из участников'"
              @click="leave"
            >
              <svg class="participants__leave-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M6 6l12 12M18 6 6 18"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          </div>
          <button
            v-if="isOwner"
            type="button"
            class="participants__remove"
            :disabled="modalBusyKey === `remove:${person.userId}`"
            @click="removeParticipant(person.userId)"
          >
            Убрать
          </button>
        </li>
      </ul>
      <p v-if="modalError" class="participants__error" role="alert">{{ modalError }}</p>
    </div>

    <div
      v-if="!inline || (canJoin && myStatus !== 'approved') || $slots.actions"
      class="participants__row"
    >
      <template v-if="!currentUserId && canJoin">
        <NuxtLink
          class="participants__button participants__button--join"
          :to="{ path: '/login', query: route.query }"
        >
          <svg class="participants__icon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M12 5v14M5 12h14"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
          Я там был
        </NuxtLink>
      </template>
      <template v-else-if="canJoin">
        <template v-if="myStatus === 'pending'">
          <span class="participants__status">
            <span class="participants__status-text">Заявка на рассмотрении</span>
          </span>
          <button
            type="button"
            class="participants__button participants__button--cancel"
            :disabled="isBusy"
            :aria-label="isBusy ? 'Отменяем заявку' : 'Отменить заявку'"
            :title="isBusy ? 'Отменяем…' : 'Отменить заявку'"
            @click="leave"
          >
            <svg class="participants__icon participants__icon--cancel" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6 6 18"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </template>
        <button
          v-else-if="myStatus !== 'approved'"
          type="button"
          class="participants__button participants__button--join"
          :disabled="isBusy"
          @click="join"
        >
          <svg class="participants__icon" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M12 5v14M5 12h14"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
          {{ isBusy ? 'Отправляем…' : 'Я там был' }}
        </button>
      </template>

      <button
        v-if="!inline"
        type="button"
        class="participants__button participants__button--members"
        :aria-label="`Участники трека ${track.name}`"
        @click="openModal"
      >
        <svg class="participants__icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="9" cy="8" r="3.1" fill="none" stroke="currentColor" stroke-width="2" />
          <path
            d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6M15.7 5.5a3.1 3.1 0 0 1 0 5M17.6 14.7c1.7.6 2.8 2.1 3.1 4.3"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
        Участники<template v-if="count"> ({{ count }})</template>
        <span v-if="isOwner && pending.length" class="participants__badge">
          {{ pending.length }}
        </span>
      </button>

      <!-- Дополнительные действия карточки в том же ряду (например, «Пролёт» в 3D) -->
      <slot name="actions" />
    </div>

    <p v-if="actionError" class="participants__error" role="alert">{{ actionError }}</p>
  </div>

  <Teleport to="body">
    <div
      v-if="isModalOpen"
      class="participants-modal"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      @click.self="closeModal"
    >
      <div ref="dialogEl" class="participants-modal__dialog">
        <header class="participants-modal__bar">
          <h2 :id="titleId" class="participants-modal__title">Участники трека</h2>
          <button
            ref="closeButtonEl"
            type="button"
            class="participants-modal__close"
            aria-label="Закрыть окно участников"
            title="Закрыть"
            @click="closeModal"
          >
            ×
          </button>
        </header>

        <p v-if="isLoading && !owner && !participants.length" class="participants-modal__hint">
          Загружаем участников…
        </p>

        <ul class="participants-modal__list">
          <li v-if="owner" class="participants-modal__item">
            <div class="participants-modal__person">
              <UserAvatar
                :name="personName(owner)"
                :username="owner.username || ''"
                :avatar-url="owner.avatarUrl || ''"
                :rank-key="owner.rankKey || ''"
                :size="28"
              />
              <button
                v-if="owner.userId"
                type="button"
                class="participants-modal__name participants-modal__name--link"
                :title="`Открыть треки пользователя ${personName(owner)}`"
                @click="openOwner"
              >
                {{ personName(owner) }}<span v-if="isCurrentUser(owner.userId)" class="participants__self"> (Вы)</span>
              </button>
              <span v-else class="participants-modal__name">
                {{ personName(owner) }}<span v-if="isCurrentUser(owner.userId)" class="participants__self"> (Вы)</span>
              </span>
            </div>
            <span class="participants-modal__tag">Владелец</span>
          </li>
          <li v-for="person in participants" :key="person.userId" class="participants-modal__item">
            <div class="participants-modal__person">
              <UserAvatar
                :name="personName(person)"
                :username="person.username || ''"
                :avatar-url="person.avatarUrl || ''"
                :rank-key="person.rankKey || ''"
                :size="28"
              />
              <span class="participants-modal__name">
                {{ personName(person) }}<span v-if="isCurrentUser(person.userId)" class="participants__self"> (Вы)</span>
              </span>
              <button
                v-if="isCurrentUser(person.userId) && myStatus === 'approved'"
                type="button"
                class="participants-modal__leave"
                :disabled="isBusy"
                aria-label="Выйти из участников"
                :title="isBusy ? 'Выходим…' : 'Выйти из участников'"
                @click="leave"
              >
                <svg class="participants-modal__leave-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M6 6l12 12M18 6 6 18"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>
            <button
              v-if="isOwner"
              type="button"
              class="participants-modal__action participants-modal__action--danger"
              :disabled="modalBusyKey === `remove:${person.userId}`"
              @click="removeParticipant(person.userId)"
            >
              Убрать
            </button>
          </li>
        </ul>

        <p
          v-if="!isLoading && owner && !participants.length"
          class="participants-modal__hint"
        >
          Пока никто не присоединился.
        </p>

        <template v-if="isOwner">
          <h3 class="participants-modal__subtitle">
            Заявки<template v-if="pending.length"> ({{ pending.length }})</template>
          </h3>
          <p v-if="!pending.length" class="participants-modal__hint">Новых заявок нет.</p>
          <ul v-else class="participants-modal__list">
            <li
              v-for="request in pending"
              :key="request.userId"
              class="participants-modal__item participants-modal__item--request"
            >
              <div class="participants-modal__person">
                <UserAvatar
                  :name="personName(request)"
                  :username="request.username || ''"
                  :avatar-url="request.avatarUrl || ''"
                  :rank-key="request.rankKey || ''"
                  :size="28"
                />
                <span class="participants-modal__request">
                  <span class="participants-modal__name">{{ personName(request) }}</span>
                  <span v-if="formatRequestDate(request.createdAt)" class="participants-modal__date">
                    {{ formatRequestDate(request.createdAt) }}
                  </span>
                </span>
              </div>
              <span class="participants-modal__actions">
                <button
                  type="button"
                  class="participants-modal__action participants-modal__action--approve"
                  :disabled="Boolean(modalBusyKey)"
                  @click="decide(request.userId, 'approve')"
                >
                  Принять
                </button>
                <button
                  type="button"
                  class="participants-modal__action participants-modal__action--danger"
                  :disabled="Boolean(modalBusyKey)"
                  @click="decide(request.userId, 'reject')"
                >
                  Отклонить
                </button>
              </span>
            </li>
          </ul>
        </template>

        <p v-if="modalError" class="participants-modal__error" role="alert">{{ modalError }}</p>
      </div>
    </div>
  </Teleport>
</template>


<style scoped>
.participants {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
  font-family: var(--f);
}

/* Кнопки участия всегда в один ряд: статус может сжаться с многоточием,
   а действия и «Участники» остаются целиком */
.participants__row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
}

/* Компактные кнопки-чипы в духе панелей сайта: тонкая рамка, скругление как у
   карточек списка и мелкий кегль — они соседствуют с названием трека и не спорят с ним */
.participants__button {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.participants__button:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--night) 30%, transparent);
  background: var(--surface-soft);
}

.participants__button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.participants__button:disabled {
  cursor: progress;
  opacity: 0.55;
}

.participants__button--join {
  border-color: var(--lime);
  background: var(--lime-soft);
  font-weight: 600;
}

.participants__button--join:hover:not(:disabled) {
  border-color: var(--lime);
  background: var(--lime);
}

/* Отмена заявки — маленький крестик без текста, размером с иконку */
.participants__button--cancel {
  width: 26px;
  height: 26px;
  padding: 0;
  justify-content: center;
  color: var(--stone);
}

.participants__button--cancel:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--coral) 55%, var(--line));
  background: color-mix(in srgb, var(--coral) 12%, var(--surface));
  color: var(--night);
}

.participants__button--members {
  color: var(--stone);
}

.participants__button--members:hover:not(:disabled) {
  color: var(--night);
}

.participants__icon {
  flex: 0 0 auto;
  width: 13px;
  height: 13px;
}

.participants__icon--cancel {
  width: 10px;
  height: 10px;
}

.participants__status {
  display: inline-flex;
  flex: 0 1 auto;
  align-items: center;
  gap: 5px;
  min-width: 0;
  padding: 4px 8px;
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
}

.participants__status-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.participants__status::before {
  content: '';
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--coral);
}

.participants__badge {
  display: inline-grid;
  place-items: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--coral);
  color: var(--night);
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
}

.participants__error {
  flex: 1 1 100%;
  margin: 0;
  color: var(--danger);
  font-size: 12px;
}

/* Встроенный список на странице трека: владелец первым, остальные ниже */
.participants__members {
  min-width: 0;
}

.participants__hint {
  margin: 0 0 8px;
  color: var(--stone);
  font-size: 13px;
}

.participants__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.participants__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  padding: 7px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  background: var(--surface-soft);
  font-size: 13px;
}

.participants__person {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}

.participants__name {
  min-width: 0;
  overflow: hidden;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.participants__name--link {
  padding: 0;
  border: none;
  background: none;
  color: var(--accent-ink);
  font: inherit;
  font-weight: 700;
  text-align: left;
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
  cursor: pointer;
}

.participants__name--link:hover {
  color: var(--night);
}

.participants__name--link:focus-visible {
  border-radius: 4px;
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.participants__self {
  color: var(--stone);
  font-weight: 600;
}

/* Выход из участников — маленький крестик сразу после своего имени */
.participants__leave,
.participants-modal__leave {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--stone);
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.participants__leave:hover:not(:disabled),
.participants-modal__leave:hover:not(:disabled) {
  background: color-mix(in srgb, var(--coral) 14%, transparent);
  color: var(--danger);
}

.participants__leave:focus-visible,
.participants-modal__leave:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.participants__leave:disabled,
.participants-modal__leave:disabled {
  cursor: progress;
  opacity: 0.55;
}

.participants__leave-icon,
.participants-modal__leave-icon {
  width: 10px;
  height: 10px;
}

.participants__tag {
  flex: 0 0 auto;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--lime);
  color: var(--night);
  font-size: 11px;
  font-weight: 800;
}

.participants__remove {
  flex: 0 0 auto;
  padding: 5px 10px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: var(--surface);
  color: var(--danger);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.participants__remove:disabled {
  cursor: progress;
  opacity: 0.55;
}

.participants__remove:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.participants-modal {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: color-mix(in srgb, var(--night) 62%, transparent);
  font-family: var(--f);
  color: var(--night);
}

.participants-modal__dialog {
  box-sizing: border-box;
  width: min(520px, 100%);
  max-height: 100%;
  overflow: auto;
  padding: 18px 20px 20px;
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-floating);
}

.participants-modal__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.participants-modal__title {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.participants-modal__close {
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  border: 1px solid var(--line-soft);
  border-radius: 50%;
  background: var(--surface);
  color: var(--night);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.participants-modal__close:focus-visible,
.participants-modal__action:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.participants-modal__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.participants-modal__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  background: var(--surface-soft);
  font-size: 14px;
}

.participants-modal__person {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}

.participants-modal__name {
  min-width: 0;
  overflow: hidden;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Владелец в окне участников — ссылка на его треки, как имя автора в списке */
.participants-modal__name--link {
  padding: 0;
  border: none;
  background: none;
  color: var(--accent-ink);
  font: inherit;
  font-weight: 700;
  text-align: left;
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
  cursor: pointer;
}

.participants-modal__name--link:hover {
  color: var(--night);
}

.participants-modal__name--link:focus-visible {
  border-radius: 4px;
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.participants-modal__tag {
  flex: 0 0 auto;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--lime);
  color: var(--night);
  font-size: 11px;
  font-weight: 800;
}

.participants-modal__subtitle {
  margin: 18px 0 8px;
  font-size: 14px;
  font-weight: 800;
}

.participants-modal__hint {
  margin: 8px 0;
  color: var(--stone);
  font-size: 13px;
}

.participants-modal__request {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.participants-modal__date {
  color: var(--stone);
  font-size: 12px;
}

.participants-modal__actions {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  gap: 6px;
}

.participants-modal__action {
  padding: 5px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.participants-modal__action:disabled {
  cursor: progress;
  opacity: 0.55;
}

.participants-modal__action--approve {
  border-color: var(--lime);
  background: var(--lime);
}

.participants-modal__action--danger {
  border-color: var(--coral);
  color: var(--danger);
}

.participants-modal__error {
  margin: 12px 0 0;
  color: var(--danger);
  font-size: 13px;
}

@media (max-width: 480px) {
  .participants-modal__item--request {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>

