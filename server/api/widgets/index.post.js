import { defineEventHandler, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import {
  MAX_WIDGETS_PER_USER,
  canCreateWidgets,
  createUserWidget,
  listUserWidgets,
  readWidgetValues,
  toPublicWidget
} from '../../utils/widgets'

// Новый виджет: ключ выдаёт сервер, домены и оформление — из формы кабинета.
// Создавать виджеты можно только на платном плане
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  if (!canCreateWidgets(user)) return fail(event, 403, 'Виджеты доступны на платном плане')

  const widgets = listUserWidgets(user.id)

  if (widgets.length >= MAX_WIDGETS_PER_USER) {
    return fail(event, 409, `У одного аккаунта не больше ${MAX_WIDGETS_PER_USER} виджетов`)
  }

  const body = await readBody(event).catch(() => null)
  const { problem, values } = readWidgetValues(body, null, user.id)

  if (problem) return fail(event, 400, problem)

  return { ok: true, widget: toPublicWidget(createUserWidget(user.id, values)) }
})
