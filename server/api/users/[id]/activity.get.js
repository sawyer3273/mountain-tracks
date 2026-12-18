import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { parseYearFilter, profileActivity } from '../../../utils/profileData'
import { blockDenied, resolveProfileContext } from '../../../utils/profileRequest'

// Календарь активности: дни с походами за последний год или выбранный год.
// Скрытый владельцем календарь чужому не отдаём
export default defineEventHandler(async (event) => {
  const context = await resolveProfileContext(event, getRouterParam(event, 'id'))
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const denied = blockDenied(event, context, 'showCalendar', 'Календарь скрыт владельцем профиля')
  if (denied) return denied

  const year = parseYearFilter(getQuery(event).year)
  return profileActivity(context.target, year)
})
