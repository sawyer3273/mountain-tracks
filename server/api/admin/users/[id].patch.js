import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { updateUserAccess } from '../../../utils/admin'
import { requireAdmin } from '../../../utils/adminApi'
import { fail } from '../../../utils/apiResponse'

// Правка доступа пользователя: тариф (free/paid), срок действия плана и флажок
// админа. Платный план без даты — бессрочный: так удобно выдавать доступ
// знакомым, а срок ставить тем, кто платит помесячно
export default defineEventHandler(async (event) => {
  const { user, error } = await requireAdmin(event)

  if (error) return error

  const body = await readBody(event).catch(() => null)
  const result = updateUserAccess(getRouterParam(event, 'id'), body, user.id)

  if (result.status === 'not-found') return fail(event, 404, 'Пользователь не найден')
  if (result.status === 'bad-plan') return fail(event, 400, 'Тариф: free или paid')
  if (result.status === 'bad-date') return fail(event, 400, 'Срок плана: дата в формате ГГГГ-ММ-ДД')
  if (result.status === 'empty') return fail(event, 400, 'Нечего менять')

  return {
    ok: true,
    user: {
      id: result.user.id,
      username: result.user.login,
      plan: result.user.plan,
      planUntil: result.user.planUntil,
      isAdmin: result.user.isAdmin,
      blocked: result.user.blocked === true
    }
  }
})
