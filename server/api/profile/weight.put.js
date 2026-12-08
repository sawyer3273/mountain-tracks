import { defineEventHandler, readBody } from 'h3'
import { WEIGHT_INVALID_MESSAGE, parseWeightKg } from '#shared/utils/profile'
import { fail } from '../../utils/apiResponse'
import { getSessionUser, toOwnUser } from '../../utils/session'
import { updateUserWeight } from '../../utils/usersStore'

// Указать, изменить или убрать вес для оценки калорий.
// Пустое значение (null) — «вес не указан», тогда калории не считаются
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  const weightKg = parseWeightKg(body?.weightKg)

  if (Number.isNaN(weightKg)) return fail(event, 400, WEIGHT_INVALID_MESSAGE)

  const result = await updateUserWeight(user.id, weightKg)

  if (result.status !== 'ok') return fail(event, 404, 'Пользователь не найден')

  return { ok: true, user: toOwnUser(result.user) }
})
