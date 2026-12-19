// Свои достижения текущего пользователя: данные общие для шапки (ранг и тосты),
// страницы достижений и обновления после загрузки или правки трека. Запросы идут
// только из браузера: на сервере страница отрисовывает содержимое без достижений,
// а клиент сразу догружает их с cookie сессии.
export function useMyBadges() {
  const nuxtApp = useNuxtApp()
  const flight = (nuxtApp._myBadgesFlight ??= { inFlight: false })
  const data = useState('my-badges:data', () => null)
  const loading = useState('my-badges:loading', () => false)
  const loaded = useState('my-badges:loaded', () => false)
  const { pushToast } = useToast()

  function resetMyBadges() {
    data.value = null
    loading.value = false
    loaded.value = false
  }

  // Одна плашка на ступень: если новых сразу много, показываем первые шесть
  // и добавляем строку «и ещё N», чтобы экран не оказался завален тостами
  function announceBadges(unseen) {
    if (!unseen.length) return

    for (const item of unseen.slice(0, 6)) {
      pushToast({
        title: `Новое достижение: ${item.title}`,
        text: `${item.badgeTitle} · ${item.tierLabel} · +${item.points} очк.`,
        image: item.asset
      })
    }

    if (unseen.length > 6) {
      pushToast({
        title: `И ещё ${unseen.length - 6} новых достижений`,
        text: 'Откройте раздел «Достижения», чтобы увидеть все.',
        image: unseen[0]?.asset || ''
      })
    }
  }

  async function markSeen() {
    if (!data.value) return

    const hasUnseen = Boolean(data.value.unseen?.length)
    if (!hasUnseen) return

    try {
      await $fetch('/api/me/badges/seen', { method: 'POST' })
      data.value = {
        ...data.value,
        unseen: [],
        summary: { ...data.value.summary, unseenCount: 0 }
      }
    } catch {
      // Не отметили — тосты появятся ещё раз при следующем открытии, не страшно
    }
  }

  async function loadMyBadges({ force = false, notify = true } = {}) {
    if (flight.inFlight) return data.value
    if (loaded.value && !force) return data.value
    if (import.meta.server) return data.value

    flight.inFlight = true
    loading.value = true

    try {
      const response = await $fetch('/api/me/badges')
      data.value = response
      loaded.value = true

      const unseen = Array.isArray(response?.unseen) ? response.unseen : []

      if (notify && unseen.length) {
        announceBadges(unseen)
        await markSeen()
      }
    } catch (error) {
      const status = error?.statusCode ?? error?.status

      if (status === 401) resetMyBadges()
    } finally {
      flight.inFlight = false
      loading.value = false
    }

    return data.value
  }

  return {
    data,
    loading,
    loaded,
    loadMyBadges,
    markSeen,
    resetMyBadges
  }
}
