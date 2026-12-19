// Всплывающие уведомления поверх страницы: сейчас их показывают новые достижения.
// Очередь общая на всё приложение (useState), а рисует её один ToastHost в
// app.vue, поэтому тост виден и после перехода на другую страницу.
export function useToast() {
  const toasts = useState('toast:items', () => [])
  let seq = 0

  function pushToast(toast) {
    if (!toast?.title) return null

    const id = `toast-${Date.now()}-${(seq += 1)}`
    const item = {
      id,
      title: String(toast.title),
      text: toast.text ? String(toast.text) : '',
      image: toast.image || '',
      tone: toast.tone || 'badge',
      duration: Number(toast.duration) > 0 ? Number(toast.duration) : 6500
    }

    toasts.value = [...toasts.value, item]

    return id
  }

  function removeToast(id) {
    toasts.value = toasts.value.filter((item) => item.id !== id)
  }

  function clearToasts() {
    toasts.value = []
  }

  return { toasts, pushToast, removeToast, clearToasts }
}
