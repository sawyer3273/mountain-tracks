import { defineEventHandler, getRouterParam } from 'h3'
import { isOAuthProvider, oauthErrorMessage } from '#shared/utils/oauth'
import { fail } from '../../../utils/apiResponse'
import {
  deleteUserAuthIdentity,
  findUserAuthIdentity,
  listUserAuthIdentities,
  userHasPassword
} from '../../../utils/authIdentities'
import { findUserById } from '../../../utils/db'
import { logOAuth } from '../../../utils/oauth/common'
import { getSessionUser, toOwnUser } from '../../../utils/session'

// Отвязка внешнего способа входа. Запрещена, если это последний способ:
// без пароля и второго провайдера пользователь потерял бы доступ к аккаунту
export default defineEventHandler(async (event) => {
  const provider = getRouterParam(event, 'provider')
  if (!isOAuthProvider(provider)) return fail(event, 404, 'Неизвестный способ входа')

  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const identity = findUserAuthIdentity(user.id, provider)
  if (!identity) return fail(event, 404, 'Этот способ входа ещё не привязан')

  const hasOtherIdentity = listUserAuthIdentities(user.id).some((item) => item.id !== identity.id)
  if (!userHasPassword(user) && !hasOtherIdentity) {
    return fail(event, 409, oauthErrorMessage('last_method', provider))
  }

  deleteUserAuthIdentity(user.id, provider)
  logOAuth(provider, 'unlinked', user.id)

  return { ok: true, user: toOwnUser(findUserById(user.id)) }
})
