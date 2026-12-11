import { defineEventHandler } from 'h3'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { MAX_WIDGETS_PER_USER, listUserWidgets, planInfo } from '../../utils/widgets'

// Виджеты клиента и его тариф: из этого кабинет рисует список и решает,
// показывать ли форму создания
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  return {
    ok: true,
    plan: planInfo(user),
    limit: MAX_WIDGETS_PER_USER,
    widgets: listUserWidgets(user.id)
  }
})
