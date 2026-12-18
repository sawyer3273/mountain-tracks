<script setup>
import {
  FRIEND_STATE_BLOCKED,
  FRIEND_STATE_FRIENDS,
  FRIEND_STATE_GUEST,
  FRIEND_STATE_INCOMING,
  FRIEND_STATE_NONE,
  FRIEND_STATE_OUTGOING,
  FRIEND_STATE_SELF
} from '#shared/utils/friends'

// Кнопка дружбы в шапке публичного профиля. Состояние приходит с сервера
// (relation), после каждого действия обновляем его локально и просим страницу
// перечитать профиль — счётчики и блоки друзей тоже должны стать свежими
const props = defineProps({
  username: { type: String, required: true },
  relation: {
    type: Object,
    default: () => ({ state: FRIEND_STATE_GUEST, requestId: null })
  }
})

const emit = defineEmits(['updated'])

const local = ref({ ...props.relation })
const busy = ref(false)
const error = ref('')

watch(
  () => props.relation,
  (value) => {
    local.value = { ...(value || { state: FRIEND_STATE_GUEST, requestId: null }) }
  },
  { deep: true }
)

const state = computed(() => local.value.state || FRIEND_STATE_NONE)

function failMessage(err, fallback) {
  return err?.data?.message || err?.statusMessage || fallback
}

async function sendRequest() {
  if (busy.value) return
  busy.value = true
  error.value = ''

  try {
    const data = await $fetch('/api/friends/requests', {
      method: 'POST',
      body: { username: props.username }
    })
    local.value = data.relation || {
      state: data.autoAccepted ? FRIEND_STATE_FRIENDS : FRIEND_STATE_OUTGOING,
      requestId: data.requestId ?? null
    }
    emit('updated')
  } catch (err) {
    error.value = failMessage(err, 'Не удалось отправить заявку')
  } finally {
    busy.value = false
  }
}

async function cancelRequest() {
  if (busy.value || !local.value.requestId) return
  if (!window.confirm('Отменить заявку в друзья?')) return
  busy.value = true
  error.value = ''

  try {
    await $fetch(`/api/friends/requests/${encodeURIComponent(local.value.requestId)}`, {
      method: 'DELETE'
    })
    local.value = { state: FRIEND_STATE_NONE, requestId: null }
    emit('updated')
  } catch (err) {
    error.value = failMessage(err, 'Не удалось отменить заявку')
  } finally {
    busy.value = false
  }
}

async function acceptRequest() {
  if (busy.value || !local.value.requestId) return
  busy.value = true
  error.value = ''

  try {
    await $fetch(`/api/friends/requests/${encodeURIComponent(local.value.requestId)}/accept`, {
      method: 'POST'
    })
    local.value = { state: FRIEND_STATE_FRIENDS, requestId: null }
    emit('updated')
  } catch (err) {
    error.value = failMessage(err, 'Не удалось принять заявку')
  } finally {
    busy.value = false
  }
}

async function declineRequest() {
  if (busy.value || !local.value.requestId) return
  busy.value = true
  error.value = ''

  try {
    await $fetch(`/api/friends/requests/${encodeURIComponent(local.value.requestId)}/decline`, {
      method: 'POST'
    })
    local.value = { state: FRIEND_STATE_NONE, requestId: null }
    emit('updated')
  } catch (err) {
    error.value = failMessage(err, 'Не удалось отклонить заявку')
  } finally {
    busy.value = false
  }
}

async function removeFriend() {
  if (busy.value) return
  if (!window.confirm('Удалить из друзей?')) return
  busy.value = true
  error.value = ''

  try {
    await $fetch(`/api/friends/${encodeURIComponent(props.username)}`, { method: 'DELETE' })
    local.value = { state: FRIEND_STATE_NONE, requestId: null }
    emit('updated')
  } catch (err) {
    error.value = failMessage(err, 'Не удалось удалить из друзей')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="state !== FRIEND_STATE_SELF" class="profile-friend">
    <NuxtLink
      v-if="state === FRIEND_STATE_GUEST"
      class="profile-friend__button"
      to="/login"
    >
      Добавить в друзья
    </NuxtLink>

    <button
      v-else-if="state === FRIEND_STATE_NONE"
      type="button"
      class="profile-friend__button"
      :disabled="busy"
      @click="sendRequest"
    >
      {{ busy ? 'Отправляем…' : 'Добавить в друзья' }}
    </button>

    <button
      v-else-if="state === FRIEND_STATE_OUTGOING"
      type="button"
      class="profile-friend__button profile-friend__button--ghost"
      :disabled="busy || !local.requestId"
      :title="local.requestId ? 'Нажмите, чтобы отменить заявку' : undefined"
      @click="cancelRequest"
    >
      Заявка отправлена
    </button>

    <div v-else-if="state === FRIEND_STATE_INCOMING" class="profile-friend__pair">
      <button
        type="button"
        class="profile-friend__button"
        :disabled="busy"
        @click="acceptRequest"
      >
        Принять
      </button>
      <button
        type="button"
        class="profile-friend__button profile-friend__button--ghost"
        :disabled="busy"
        @click="declineRequest"
      >
        Отклонить
      </button>
    </div>

    <button
      v-else-if="state === FRIEND_STATE_FRIENDS"
      type="button"
      class="profile-friend__button profile-friend__button--ghost"
      :disabled="busy"
      title="Нажмите, чтобы удалить из друзей"
      @click="removeFriend"
    >
      У вас в друзьях
    </button>

    <button
      v-else-if="state === FRIEND_STATE_BLOCKED"
      type="button"
      class="profile-friend__button profile-friend__button--ghost"
      disabled
    >
      Недоступно
    </button>

    <p v-if="error" class="profile-friend__error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.profile-friend {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}

.profile-friend__pair {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.profile-friend__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 8px 14px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: var(--coral-soft);
  color: var(--night);
  font: 700 13px/1.2 var(--f);
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: filter 0.15s ease, background 0.15s ease;
}

.profile-friend__button:hover:not(:disabled) {
  filter: brightness(0.97);
}

.profile-friend__button--ghost {
  border-color: var(--line);
  background: transparent;
}

.profile-friend__button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.profile-friend__button:disabled {
  cursor: default;
  opacity: 0.6;
}

.profile-friend__error {
  max-width: 220px;
  margin: 0;
  color: var(--danger);
  font-size: 12px;
  line-height: 1.3;
  text-align: right;
}

@media (max-width: 700px) {
  .profile-friend {
    align-items: flex-start;
  }

  .profile-friend__pair {
    justify-content: flex-start;
  }

  .profile-friend__error {
    text-align: left;
  }
}
</style>
