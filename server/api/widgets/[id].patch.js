import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import {
  canCreateWidgets,
  findUserWidget,
  readWidgetValues,
  toPublicWidget,
  updateUserWidget,
  listUserWidgets
} from '../../utils/widgets'

// Правка виджета: название, домены, включённость и оформление. Частичное
// обновление не сбрасывает остальные поля — их подставляет readWidgetValues
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  if (!canCreateWidgets(user)) return fail(event, 403, 'Виджеты доступны на платном плане')

  const current = findUserWidget(user.id, getRouterParam(event, 'id'))
  if (!current) return fail(event, 404, 'Виджет не найден')

  const body = await readBody(event).catch(() => null)
  const { problem, values } = readWidgetValues(body, current, user.id)

  if (problem) return fail(event, 400, problem)

  const updated = updateUserWidget(user.id, current.id, values)
  if (!updated) return fail(event, 404, 'Виджет не найден')

  // Показы в списке: кабинет обновляет строку целиком, чтобы не сливать
  // ответы двух запросов
  const views = listUserWidgets(user.id).find((widget) => widget.id === updated.id)?.views ?? 0

  return { ok: true, widget: toPublicWidget(updated, views) }
})
