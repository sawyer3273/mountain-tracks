import { defineEventHandler } from 'h3'
import { failFromError } from '../../../utils/apiResponse'
import { requireAdmin } from '../../../utils/adminApi'
import { recalculateAllUserBadges } from '../../../utils/badgeEngine'

// Пересчёт значков всех пользователей админом. Идемпотентен: уже полученные
// ступени не дублируются, возвращается сводка по новым начислениям
export default defineEventHandler(async (event) => {
  const { error } = await requireAdmin(event)
  if (error) return error

  try {
    const report = recalculateAllUserBadges()
    return { ok: true, ...report }
  } catch (cause) {
    return failFromError(event, cause, 'Не удалось пересчитать достижения')
  }
})
