import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { deleteUserWidget, findUserWidget } from '../../utils/widgets'

// Удаление виджета: ключ перестаёт работать сразу, история показов уходит
// вместе с ним (widget_views ссылается на widgets с ON DELETE CASCADE)
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const id = getRouterParam(event, 'id')

  if (!findUserWidget(user.id, id)) return fail(event, 404, 'Виджет не найден')
  if (!deleteUserWidget(user.id, id)) return fail(event, 404, 'Виджет не найден')

  return { ok: true, id: String(id ?? '') }
})
