import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { fail } from '../../../utils/apiResponse'
import { getSessionUser } from '../../../utils/session'
import { findUserWidget, listWidgetViewDays, readViewRange } from '../../../utils/widgets'

// Показы одного виджета по дням за период: из этих чисел складывается счёт.
// Период по умолчанию — последние 90 дней
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const widget = findUserWidget(user.id, getRouterParam(event, 'id'))
  if (!widget) return fail(event, 404, 'Виджет не найден')

  const { from, to } = readViewRange(getQuery(event))
  const days = listWidgetViewDays(widget.id, { from, to })

  return {
    ok: true,
    from,
    to,
    days,
    total: days.reduce((sum, day) => sum + day.count, 0)
  }
})
