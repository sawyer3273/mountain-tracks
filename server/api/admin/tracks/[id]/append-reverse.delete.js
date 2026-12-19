import { defineEventHandler, getRouterParam } from 'h3'
import { failFromError } from '../../../../utils/apiResponse'
import { requireAdmin } from '../../../../utils/adminApi'
import { refreshPhotosForTrack } from '../../../../utils/photoLinking'
import { removeReversePath } from '../../../../utils/trackStorage'

// «Убрать обратный путь» (только админ): GPX возвращается из резервной копии,
// метрики, геометрия обзора, сложность и привязка фото пересчитываются заново
export default defineEventHandler(async (event) => {
  const { error } = await requireAdmin(event)
  if (error) return error

  let result

  try {
    result = await removeReversePath(getRouterParam(event, 'id'))
  } catch (cause) {
    return failFromError(event, cause, 'Не удалось убрать обратный путь')
  }

  let photos = { detached: 0, attached: 0 }

  try {
    photos = await refreshPhotosForTrack(result.ownerId, result.meta.id)
  } catch (cause) {
    console.error('[admin] Не удалось обновить привязку фото после отмены обратного пути', cause)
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
