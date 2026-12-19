import { getQuery } from 'h3'
import { isOAuthProvider, normalizeNextPath } from '#shared/utils/oauth'
import {
  createAuthIdentity,
  createSocialAccount,
  findAuthIdentity,
  findUserAuthIdentity,
  touchAuthIdentity
} from '../authIdentities'
import { findUserByEmail, findUserById } from '../db'
import { normalizeEmail } from '../email'
import { getSessionUser, startSession } from '../session'
import { isUserBlocked } from '../userBlocks'
import { saveProviderAvatar } from './avatar'
import {
  consumeOAuthState,
  consumePendingOAuthLink,
  createOAuthFlow,
  logOAuth,
  oauthRateLimit,
  redirectOAuthError,
  redirectOAuthLinkSuccess,
  redirectOAuthLoginSuccess,
  redirectOAuthMergeRequired,
  setPendingOAuthLink,
  timingSafeEqualString
} from './common'
import { getOAuthProviderConfig } from './config'
import { isOAuthStateFormat } from './pkce'
import { vkProvider } from './vk'
import { yandexProvider } from './yandex'

// Серверный поток OAuth: старт (state + PKCE + редирект к провайдеру), возврат
// (проверка state, обмен кода, профиль) и решение, что делать с аккаунтом:
// войти в привязанный, создать новый, привязать к текущему или попросить
// подтвердить владение email паролем. Токены провайдера нигде не сохраняются.

const PROVIDERS = {
  vk: vkProvider,
  yandex: yandexProvider
}

const CYRILLIC_TO_LATIN = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
}

export function transliterateLogin(value) {
  return Array.from(String(value ?? '').toLowerCase())
    .map((char) =>
      Object.prototype.hasOwnProperty.call(CYRILLIC_TO_LATIN, char) ? CYRILLIC_TO_LATIN[char] : char
    )
    .join('')
}

function loginBaseForProfile(profile, provider) {
  const emailLocal = profile.email ? profile.email.split('@')[0] : ''
  const source = emailLocal || transliterateLogin(profile.name) || `${provider}-user`

  return source || 'user'
}

function queryText(query, key) {
  const value = query?.[key]

  return typeof value === 'string' ? value.trim() : ''
}


export async function completeOAuth(event, provider) {
  const query = getQuery(event)
  const stateResult = consumeOAuthState(event)
  const saved = stateResult.payload
  const mode = saved?.mode === 'link' ? 'link' : 'login'
  const next = normalizeNextPath(saved?.next, mode === 'link' ? '/settings/profile' : '/map')
  const redirectProvider = isOAuthProvider(saved?.provider) ? saved.provider : provider

  if (!oauthRateLimit(event, 'callback')) {
    redirectOAuthError(event, { mode, provider: redirectProvider, code: 'too_many', next })
    return
  }

  const config = getOAuthProviderConfig(provider)
  const adapter = PROVIDERS[provider]

  if (!config || !adapter) {
    redirectOAuthError(event, { mode, provider, code: 'not_configured', next })
    return
  }

  if (stateResult.status === 'expired' || stateResult.status === 'missing') {
    logOAuth(provider, stateResult.status === 'missing' ? 'state_missing' : 'state_expired')
    redirectOAuthError(event, { mode, provider, code: 'expired', next })
    return
  }

  if (stateResult.status !== 'ok' || saved.provider !== provider) {
    logOAuth(provider, 'state_invalid')
    redirectOAuthError(event, { mode, provider, code: 'invalid_state', next })
    return
  }

  const queryState = queryText(query, 'state')
  if (!isOAuthStateFormat(queryState) || !timingSafeEqualString(queryState, saved.state)) {
    logOAuth(provider, 'state_mismatch')
    redirectOAuthError(event, { mode, provider, code: 'invalid_state', next })
    return
  }

  const providerError = queryText(query, 'error')
  if (providerError) {
    if (providerError === 'access_denied') {
      logOAuth(provider, 'cancelled')
      redirectOAuthError(event, { mode, provider, code: 'cancelled', next })
      return
    }

    logOAuth(provider, 'provider_error')
    redirectOAuthError(event, { mode, provider, code: 'provider_failed', next })
    return
  }

  const code = queryText(query, 'code')
  if (!code) {
    logOAuth(provider, 'code_missing')
    redirectOAuthError(event, { mode, provider, code: 'invalid_state', next })
    return
  }

  let sessionUser = null
  if (mode === 'link') {
    sessionUser = await getSessionUser(event)

    if (!sessionUser) {
      logOAuth(provider, 'link_no_session')
      redirectOAuthError(event, { mode, provider, code: 'link_requires_login', next })
      return
    }
    if (sessionUser.id !== saved.userId) {
      logOAuth(provider, 'link_user_mismatch')
      redirectOAuthError(event, { mode, provider, code: 'invalid_state', next })
      return
    }
  }

  let accessToken = ''
  try {
    const exchanged = await adapter.exchangeCode({
      config,
      code,
      codeVerifier: saved.verifier,
      state: saved.state,
      deviceId: queryText(query, 'device_id')
    })

    accessToken = exchanged?.accessToken || ''
    if (!accessToken) throw { result: 'token_empty' }
  } catch (error) {
    logOAuth(provider, error?.result || 'token_exchange_failed', sessionUser?.id ?? null)
    redirectOAuthError(event, { mode, provider, code: 'provider_failed', next })
    return
  }

  let profile
  try {
    profile = await adapter.fetchProfile({ config, accessToken })
  } catch (error) {
    logOAuth(provider, error?.result || 'profile_fetch_failed', sessionUser?.id ?? null)
    redirectOAuthError(event, { mode, provider, code: 'provider_failed', next })
    return
  } finally {
    accessToken = ''
  }

  await resolveOAuthProfile(event, { provider, mode, next, profile, sessionUser })
}

async function resolveOAuthProfile(event, { provider, mode, next, profile, sessionUser }) {
  const existing = findAuthIdentity(provider, profile.providerUserId)

  if (mode === 'link') {
    const user = sessionUser

    if (existing) {
      if (existing.userId !== user.id) {
        logOAuth(provider, 'link_failed_other', user.id)
        redirectOAuthError(event, { mode, provider, code: 'already_linked_other', next })
        return
      }

      touchAuthIdentity(existing.id, profile.email)
      logOAuth(provider, 'linked', user.id)
      redirectOAuthLinkSuccess(event, { provider, next })
      return
    }

    if (findUserAuthIdentity(user.id, provider)) {
      logOAuth(provider, 'link_failed_same_user', user.id)
      redirectOAuthError(event, { mode, provider, code: 'provider_already_linked_to_you', next })
      return
    }

    const created = createAuthIdentity({
      userId: user.id,
      provider,
      providerUserId: profile.providerUserId,
      email: profile.email
    })

    if (created.conflict === 'provider') {
      logOAuth(provider, 'link_failed_other', user.id)
      redirectOAuthError(event, { mode, provider, code: 'already_linked_other', next })
      return
    }
    if (created.conflict === 'user') {
      logOAuth(provider, 'link_failed_same_user', user.id)
      redirectOAuthError(event, { mode, provider, code: 'provider_already_linked_to_you', next })
      return
    }

    logOAuth(provider, 'linked', user.id)
    redirectOAuthLinkSuccess(event, { provider, next })
    return
  }

  if (existing) {
    const user = findUserById(existing.userId)

    if (!user) {
      logOAuth(provider, 'identity_orphan')
      redirectOAuthError(event, { mode, provider, code: 'provider_failed', next })
      return
    }

    if (isUserBlocked(user.id)) {
      logOAuth(provider, 'blocked', user.id)
      redirectOAuthError(event, { mode, provider, code: 'blocked', next })
      return
    }

    touchAuthIdentity(existing.id, profile.email)
    startSession(event, user)
    logOAuth(provider, 'login', user.id)
    redirectOAuthLoginSuccess(event, next, provider)
    return
  }

  // Email от провайдера считаем подтверждённым. Если такой аккаунт уже есть,
  // не сливаем автоматически: просим войти паролем один раз, после чего
  // identity привяжется к этому же аккаунту (см. login.post.js)
  if (profile.email) {
    const emailUser = findUserByEmail(profile.email)

    if (emailUser) {
      if (isUserBlocked(emailUser.id)) {
        logOAuth(provider, 'blocked', emailUser.id)
        redirectOAuthError(event, { mode, provider, code: 'blocked', next })
        return
      }

      setPendingOAuthLink(event, {
        provider,
        providerUserId: profile.providerUserId,
        email: profile.email
      })
      logOAuth(provider, 'merge_required', emailUser.id)
      redirectOAuthMergeRequired(event, { provider, next })
      return
    }
  }

  const created = createSocialAccount({
    loginBase: loginBaseForProfile(profile, provider),
    email: profile.email,
    displayName: profile.name,
    provider,
    providerUserId: profile.providerUserId
  })

  if (created.status === 'conflict-email') {
    setPendingOAuthLink(event, {
      provider,
      providerUserId: profile.providerUserId,
      email: profile.email || ''
    })
    logOAuth(provider, 'merge_required')
    redirectOAuthMergeRequired(event, { provider, next })
    return
  }

  if (created.status === 'conflict-provider') {
    const raced = findAuthIdentity(provider, profile.providerUserId)
    const racedUser = raced ? findUserById(raced.userId) : null

    if (racedUser) {
      if (isUserBlocked(racedUser.id)) {
        logOAuth(provider, 'blocked', racedUser.id)
        redirectOAuthError(event, { mode, provider, code: 'blocked', next })
        return
      }

      touchAuthIdentity(raced.id, profile.email)
      startSession(event, racedUser)
      logOAuth(provider, 'login', racedUser.id)
      redirectOAuthLoginSuccess(event, next, provider)
      return
    }

    logOAuth(provider, 'account_conflict')
    redirectOAuthError(event, { mode, provider, code: 'provider_failed', next })
    return
  }

  if (created.status !== 'ok') {
    logOAuth(provider, 'account_create_failed')
    redirectOAuthError(event, { mode, provider, code: 'provider_failed', next })
    return
  }

  let user = created.user

  if (profile.avatarUrl) {
    const avatarPrefix = await saveProviderAvatar(user.id, provider, profile.avatarUrl)
    if (avatarPrefix) {
      user = { ...user, avatarKey: avatarPrefix }
      logOAuth(provider, 'avatar_saved', user.id)
    } else {
      logOAuth(provider, 'avatar_skipped', user.id)
    }
  }

  startSession(event, user)
  logOAuth(provider, 'register', user.id)
  redirectOAuthLoginSuccess(event, next, provider)
}


export function beginOAuth(event, provider, { mode = 'login', next, userId = null } = {}) {
  if (!isOAuthProvider(provider)) return { ok: false, code: 'invalid_provider' }
  if (!oauthRateLimit(event, 'start')) return { ok: false, code: 'too_many' }

  const config = getOAuthProviderConfig(provider)
  const adapter = PROVIDERS[provider]

  if (!config || !adapter) return { ok: false, code: 'not_configured' }

  const flow = createOAuthFlow(event, { provider, mode, next, userId })
  const url = adapter.buildAuthorizeUrl({
    config,
    state: flow.state,
    codeChallenge: flow.challenge
  })

  return { ok: true, url }
}

// После успешного входа паролем: если оставалась отложенная привязка
// (провайдер подтвердил тот же email), добавляем identity к этому аккаунту.
// Кука одноразовая и живёт 10 минут; без совпадения email ничего не делаем
export function attachPendingOAuthIdentity(event, user) {
  const pending = consumePendingOAuthLink(event)
  if (!pending) return null

  const userEmail = normalizeEmail(user?.email)
  if (!userEmail || normalizeEmail(pending.email) !== userEmail) return null

  const existing = findAuthIdentity(pending.provider, pending.providerUserId)

  if (existing) {
    if (existing.userId !== user.id) return null

    touchAuthIdentity(existing.id, pending.email)
    return pending.provider
  }

  if (findUserAuthIdentity(user.id, pending.provider)) return null

  const created = createAuthIdentity({
    userId: user.id,
    provider: pending.provider,
    providerUserId: pending.providerUserId,
    email: pending.email
  })

  if (created.conflict) return null

  logOAuth(pending.provider, 'linked_after_password', user.id)

  return pending.provider
}

