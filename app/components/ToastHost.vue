<script setup>
const { toasts, removeToast } = useToast()

// Таймеры живут здесь, а не в каждом тосте: очередь перерисовывается из
// useState, и закрытие по времени не должно сбрасываться при переходах
const timers = new Map()
// Действие тоста может быть асинхронным: пока оно выполняется, кнопку не
// нажимаем повторно, и только потом убираем уведомление
const busyActions = ref([])

async function runToastAction(toast) {
  if (!toast.action || busyActions.value.includes(toast.id)) return

  busyActions.value = [...busyActions.value, toast.id]

  try {
    await toast.action.run()
  } catch (error) {
    console.error(
      '[toast] Не удалось выполнить действие уведомления:',
      error instanceof Error ? error.message : String(error)
    )
  } finally {
    busyActions.value = busyActions.value.filter((id) => id !== toast.id)
    removeToast(toast.id)
  }
}

function schedule(toast) {
  if (timers.has(toast.id)) return

  timers.set(
    toast.id,
    setTimeout(() => {
      timers.delete(toast.id)
      removeToast(toast.id)
    }, toast.duration)
  )
}

watch(
  toasts,
  (list) => {
    const alive = new Set(list.map((item) => item.id))

    for (const id of timers.keys()) {
      if (alive.has(id)) continue

      clearTimeout(timers.get(id))
      timers.delete(id)
    }

    for (const toast of list) schedule(toast)
  },
  { deep: false }
)

onBeforeUnmount(() => {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
})
</script>

<template>
  <div class="toast-host" aria-live="polite" aria-atomic="false">
    <article v-for="toast in toasts" :key="toast.id" class="toast">
      <img
        v-if="toast.image"
        class="toast__image"
        :src="toast.image"
        alt=""
        width="44"
        height="44"
      />
      <div class="toast__body">
        <p class="toast__title">{{ toast.title }}</p>
        <p v-if="toast.text" class="toast__text">{{ toast.text }}</p>
      </div>
      <div class="toast__buttons">
        <button
          v-if="toast.action"
          type="button"
          class="toast__action"
          :disabled="busyActions.includes(toast.id)"
          @click="runToastAction(toast)"
        >
          {{ toast.action.label }}
        </button>
        <button
          type="button"
          class="toast__close"
          aria-label="Закрыть уведомление"
          @click="removeToast(toast.id)"
        >
          ×
        </button>
      </div>
    </article>
  </div>
</template>

<style scoped>
.toast-host {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 200;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(360px, calc(100vw - 32px));
  pointer-events: none;
}

.toast {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--line-soft);
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--shadow-floating);
  color: var(--night);
  font-family: var(--f);
  pointer-events: auto;
  animation: toast-in 0.2s ease-out;
}

.toast__image {
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  object-fit: contain;
}

.toast__body {
  flex: 1 1 auto;
  min-width: 0;
}

.toast__title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.35;
}

.toast__text {
  margin: 2px 0 0;
  color: var(--stone);
  font-size: 12px;
  line-height: 1.45;
}

.toast__buttons {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
}

.toast__action {
  padding: 5px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: 700 12px/1.2 var(--f);
  white-space: nowrap;
  cursor: pointer;
}

.toast__action:hover:not(:disabled) {
  background: var(--surface-soft);
}

.toast__action:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.toast__action:disabled {
  opacity: 0.55;
  cursor: progress;
}

.toast__close {
  flex: 0 0 auto;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--stone);
  font: 400 20px/1 var(--f);
  cursor: pointer;
}

.toast__close:hover {
  background: var(--surface-soft);
  color: var(--night);
}

.toast__close:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

@keyframes toast-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 480px) {
  .toast-host {
    right: 12px;
    bottom: 12px;
    width: calc(100vw - 24px);
  }
}
</style>
