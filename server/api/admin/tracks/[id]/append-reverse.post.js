import { defineEventHandler, getRouterParam } from 'h3'
import { fail, failFromError } from '../../../../utils/apiResponse'
import { requireAdmin } from '../../../../utils/adminApi'
import { refreshPhotosForTrack } from '../../../../utils/photoLinking'
import { appendReversePath } from '../../../../utils/trackStorage'

// «Добавить обратный путь» (только админ): трек дополняется своими же точками в
// обратном порядке, «туда и обратно». Метрики, геометрия обзора, сложность и
// привязка фото пересчитываются; прежний GPX сохраняется для отмены
export default defineEventHandler(async (event) => {
  const { user, error } = await requireAdmin(event)
  if (error) return error

  let result

  try {
    result = await appendReversePath(getRouterParam(event, 'id'), user.id)
  } catch (cause) {
    return failFromError(event, cause, 'Не удалось добавить обратный путь')
  }

  // Геометрия изменилась: фото перепривязываем тем же правилом, что и после
  // правки точек. Ошибка привязки не должна отменять уже добавленный путь
  let photos = { detached: 0, attached: 0 }

  try {
    photos = await refreshPhotosForTrack(result.ownerId, result.meta.id)
  } catch (cause) {
    console.error('[admin] Не удалось обновить привязку фото после обратного пути', cause)
  }

  return {
    ok: true,
    trackId: result.meta.id,
    reverseAppended: result.meta.reverseAppended === true,
    reverseAppendedAt: result.meta.reverseAppendedAt ?? null,
    showReverseNote: result.meta.showReverseNote !== false,
    photos
  }
})
