import { defineEventHandler, getRouterParam } from 'h3'
import { resolveProfileContext } from '../../utils/profileRequest'
import { profileOldestHikeAt } from '../../utils/profileData'
import { publicProfileHeader } from '../../utils/profile'
import { profileFriendRelation, profileSocialInfo } from '../../utils/friends'

// Публичные данные профиля /u/:username: шапка и доступность блоков.
// Приватность проверяется здесь; при скрытом профиле данные не отдаются вовсе
export default defineEventHandler(async (event) => {
  const context = await resolveProfileContext(event, getRouterParam(event, 'id'))
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const isOwner = Boolean(context.access?.isOwner)

  return {
    profile: publicProfileHeader(context.target, context.access),
    oldestHikeAt: profileOldestHikeAt(context.target),
    relation: profileFriendRelation(context.viewer, context.target),
    social: profileSocialInfo(context.target, context.viewer, isOwner)
  }
})
