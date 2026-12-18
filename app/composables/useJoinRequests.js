// Входящие заявки на участие в треках владельца: одна очередь на всё приложение.
// Её читают шапка (счётчик) и профиль (список с кнопками), поэтому состояние
// держим в useState — после решения по заявке обновляются оба места сразу.
export function useJoinRequests() {
  const requests = useState('join-requests:list', () => [])
  const isLoading = useState('join-requests:loading', () => false)
  const errorMessage = useState('join-requests:error', () => '')
  const isLoaded = useState('join-requests:loaded', () => false)

  // Очередь принадлежит текущему пользователю: без сессии она пустая
  function resetJoinRequests() {
    requests.value = []
    errorMessage.value = ''
    isLoaded.value = false
  }

  async function loadJoinRequests(force = false) {
    if (isLoading.value) return
    if (isLoaded.value && !force) return

    isLoading.value = true
    errorMessage.value = ''

    try {
      const response = await $fetch('/api/me/join-requests')

      requests.value = Array.isArray(response?.requests) ? response.requests : []
      isLoaded.value = true
    } catch (error) {
      requests.value = []

      // 401 — гость: очередь не ошибка, просто её нет
      if ((error?.statusCode ?? error?.status) !== 401) {
        errorMessage.value = error?.data?.message || 'Не удалось загрузить заявки'
      }
    } finally {
      isLoading.value = false
    }
  }

  async function decideJoinRequest(trackId, userId, decision) {
    await $fetch(
      `/api/tracks/${encodeURIComponent(trackId)}/participants/${encodeURIComponent(userId)}/${decision}`,
      { method: 'POST' }
    )
    await loadJoinRequests(true)
  }

  return {
    requests,
    isLoading,
    errorMessage,
    isLoaded,
    loadJoinRequests,
    decideJoinRequest,
    resetJoinRequests
  }
}
