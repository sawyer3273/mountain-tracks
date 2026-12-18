// Уведомления в шапке: список последних и число непрочитанных. Пока только
// запись в базе и счётчик — письма и push отдельной задачей
export function useNotifications() {
  const items = useState('notifications:items', () => [])
  const unread = useState('notifications:unread', () => 0)
  const loaded = useState('notifications:loaded', () => false)

  async function loadNotifications({ force = false } = {}) {
    if (!force && loaded.value) return

    try {
      const data = await $fetch('/api/notifications')

      items.value = Array.isArray(data?.items) ? data.items : []
      unread.value = Number(data?.unread) || 0
      loaded.value = true
    } catch {
      items.value = []
      unread.value = 0
    }
  }

  async function markAllRead() {
    if (!unread.value) return

    try {
      const data = await $fetch('/api/notifications/read', { method: 'POST', body: {} })
      const now = new Date().toISOString()

      unread.value = Number(data?.unread) || 0
      items.value = items.value.map((item) => ({ ...item, readAt: item.readAt ?? now }))
    } catch {
      // Счётчик просто останется прежним до следующей загрузки
    }
  }

  function resetNotifications() {
    items.value = []
    unread.value = 0
    loaded.value = false
  }

  return { items, unread, loaded, loadNotifications, markAllRead, resetNotifications }
}
