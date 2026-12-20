// Всплывающие уведомления поверх страницы: новые достижения, разделение трека и
// другие действия. У тоста может быть кнопка-действие (action). Очередь общая на
// всё приложение (useState), а рисует её один ToastHost в app.vue, поэтому тост
// виден и после перехода на другую страницу.
export function useToast() {
  const toasts = useState('toast:items', () => [])
  let seq = 0

  function pushToast(toast) {
    if (!toast?.title) return null

    const id = `toast-${Date.now()}-${(seq += 1)}`
    const action =
      toast.action && typeof toast.action.run === 'function'
        ? { label: String(toast.action.label || 'Отменить'), run: toast.action.run }
        : null
    const item = {
      id,
      title: String(toast.title),
      text: toast.text ? String(toast.text) : '',
      image: toast.image || '',
      tone: toast.tone || 'badge',
      action,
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
