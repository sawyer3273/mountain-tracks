import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { parseYearFilter, profileStats } from '../../../utils/profileData'
import { blockDenied, resolveProfileContext } from '../../../utils/profileRequest'

// Сводка, рекорды, достижения и итоги года. Если владелец скрыл статистику,
// чужому запросу отвечаем 403 и не считаем данные
export default defineEventHandler(async (event) => {
  const context = await resolveProfileContext(event, getRouterParam(event, 'id'))
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const denied = blockDenied(event, context, 'showStats', 'Статистика скрыта владельцем профиля')
  if (denied) return denied

  const year = parseYearFilter(getQuery(event).year)
  return profileStats(context.target, year)
})
