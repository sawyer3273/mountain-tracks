import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../../utils/apiResponse'
import { getSessionUser } from '../../../utils/session'
import { canCreateWidgets, rotateUserWidgetKey, toPublicWidget } from '../../../utils/widgets'

// Новый ключ вместо старого: старый код вставки сразу перестаёт работать.
// Нужно, когда ключ утёк или клиент сменил подрядчика
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  if (!canCreateWidgets(user)) return fail(event, 403, 'Виджеты доступны на платном плане')

  const widget = rotateUserWidgetKey(user.id, getRouterParam(event, 'id'))
  if (!widget) return fail(event, 404, 'Виджет не найден')

  return { ok: true, widget: toPublicWidget(widget) }
})
