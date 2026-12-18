import { defineEventHandler, getRouterParam } from 'h3'
import { resolveProfileContext } from '../../utils/profileRequest'
import { profileOldestHikeAt } from '../../utils/profileData'
import { publicProfileHeader } from '../../utils/profile'

// Публичные данные профиля /u/:username: шапка и доступность блоков.
// Приватность проверяется здесь; при скрытом профиле данные не отдаются вовсе
export default defineEventHandler(async (event) => {
  const context = await resolveProfileContext(event, getRouterParam(event, 'id'))
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  return {
    profile: publicProfileHeader(context.target, context.access),
    oldestHikeAt: profileOldestHikeAt(context.target)
  }
})
