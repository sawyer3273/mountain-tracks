// Комментарии на карте и в панелях: сводка по треку (количество на фото и
// точках) живёт в общем состоянии useState, чтобы маркеры карты и профиль высоты
// видели одни и те же числа. Полные ветки грузятся отдельными запросами
export function useTrackComments() {
  const summaries = useState('comments:summaries', () => ({}))
  const loading = useState('comments:loading', () => ({}))

  function summaryOf(trackId) {
    if (!trackId) return { photos: [], points: [] }

    return summaries.value[trackId] ?? { photos: [], points: [] }
  }

  // Сводка трека: targets.photos и targets.points. Ошибка не ломает карту —
  // просто не будет бейджей и маркеров комментариев
  async function loadSummary(trackId, { force = false } = {}) {
    if (!trackId) return null
    if (!force && summaries.value[trackId]) return summaries.value[trackId]
    if (loading.value[trackId]) return null

    loading.value = { ...loading.value, [trackId]: true }

    try {
      const data = await $fetch(`/api/tracks/${encodeURIComponent(trackId)}/comments`)
      const summary = {
        photos: Array.isArray(data?.targets?.photos) ? data.targets.photos : [],
        points: Array.isArray(data?.targets?.points) ? data.targets.points : []
      }

      summaries.value = { ...summaries.value, [trackId]: summary }

      return summary
    } catch {
      return null
    } finally {
      loading.value = { ...loading.value, [trackId]: false }
    }
  }

  function fetchPhotoComments(photoId) {
    return $fetch(`/api/photos/${encodeURIComponent(photoId)}/comments`)
  }

  function fetchPointComments(trackId, pointKey) {
    return $fetch(
      `/api/tracks/${encodeURIComponent(trackId)}/points/${encodeURIComponent(pointKey)}/comments`
    )
  }

  function fetchTrackTargetComments(trackId) {
    return $fetch(`/api/tracks/${encodeURIComponent(trackId)}/comments/track`)
  }

  async function createComment(trackId, payload) {
    const data = await $fetch(`/api/tracks/${encodeURIComponent(trackId)}/comments`, {
      method: 'POST',
      body: payload
    })

    await loadSummary(trackId, { force: true })

    return data?.comment ?? null
  }

  async function updateComment(commentId, text) {
    const data = await $fetch(`/api/comments/${encodeURIComponent(commentId)}`, {
      method: 'PATCH',
      body: { text }
    })

    return data?.comment ?? null
  }

  async function deleteComment(commentId, trackId = null) {
    const data = await $fetch(`/api/comments/${encodeURIComponent(commentId)}`, {
      method: 'DELETE'
    })

    if (trackId) await loadSummary(trackId, { force: true })

    return data
  }

  function reportComment(commentId, reason = '') {
    return $fetch(`/api/comments/${encodeURIComponent(commentId)}/report`, {
      method: 'POST',
      body: { reason }
    })
  }

  async function pinComment(commentId, pinned, trackId = null) {
    const data = await $fetch(`/api/comments/${encodeURIComponent(commentId)}/pin`, {
      method: 'POST',
      body: { pinned }
    })

    if (trackId) await loadSummary(trackId, { force: true })

    return data
  }

  function clearSummary(trackId) {
    if (!trackId || !summaries.value[trackId]) return

    const next = { ...summaries.value }

    delete next[trackId]
    summaries.value = next
  }

  return {
    summaries,
    summaryOf,
    loadSummary,
    clearSummary,
    fetchPhotoComments,
    fetchPointComments,
    fetchTrackTargetComments,
    createComment,
    updateComment,
    deleteComment,
    reportComment,
    pinComment
  }
}
