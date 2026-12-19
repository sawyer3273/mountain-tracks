import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail, failFromError } from '../../../../utils/apiResponse'
import { requireAdmin } from '../../../../utils/adminApi'
import { setShowReverseNote } from '../../../../utils/trackStorage'

// Видимость пометки «туда и обратно» на публичной странице трека (только админ).
// Сам обратный путь при этом не меняется
export default defineEventHandler(async (event) => {
  const { error } = await requireAdmin(event)
  if (error) return error

  const body = await readBody(event).catch(() => null)

  if (typeof body?.showReverseNote !== 'boolean') {
    return fail(event, 400, 'Укажите, показывать ли пометку об обратном пути')
  }

  let result

  try {
    result = setShowReverseNote(getRouterParam(event, 'id'), body.showReverseNote)
  } catch (cause) {
    return failFromError(event, cause, 'Не удалось изменить показ пометки')
  }

  return {
    ok: true,
    trackId: result.meta.id,
    reverseAppended: result.meta.reverseAppended === true,
    reverseAppendedAt: result.meta.reverseAppendedAt ?? null,
    showReverseNote: result.meta.showReverseNote !== false
  }
})
