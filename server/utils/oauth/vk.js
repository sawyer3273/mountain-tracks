import { isValidEmail, normalizeEmail } from '../email'
import { normalizeDisplayName } from '#shared/utils/publicProfile'
import { OAuthProviderError, requestJson } from './common'

// VK ID: OAuth 2.1 с кодом и PKCE для конфиденциального приложения. Адреса и
// параметры — по документации id.vk.ru (authorize, oauth2/auth, oauth2/user_info).
// Код живёт 10 минут, access_token — 1 час; refresh_token не запрашиваем и не
// храним. access_token передаётся только в теле user_info и никуда не пишется.

const AUTHORIZE_URL = 'https://id.vk.ru/authorize'
const TOKEN_URL = 'https://id.vk.ru/oauth2/auth'
const USERINFO_URL = 'https://id.vk.ru/oauth2/user_info'

function avatarUrlFrom(value) {
  if (typeof value !== 'string' || !value.trim()) return null

  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:') return null

    return url.toString()
  } catch {
    return null
  }
}

// Разбор ответа oauth2/user_info: id обязателен, имя, email и аватар —
// необязательны. Email принимаем только корректный и в нижнем регистре
export function parseVkProfile(data) {
  const user = data && typeof data === 'object' && !Array.isArray(data) ? data.user : null

  if (!user || typeof user !== 'object' || Array.isArray(user)) {
    throw new OAuthProviderError('profile_invalid')
  }

  const providerUserId =
    user.user_id !== undefined && user.user_id !== null ? String(user.user_id).trim() : ''
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(providerUserId)) {
    throw new OAuthProviderError('profile_no_id')
  }

  const rawName = [user.first_name, user.last_name]
    .filter((part) => typeof part === 'string' && part.trim())
    .join(' ')
  const name = normalizeDisplayName(rawName)

  let email = null
  if (typeof user.email === 'string') {
    const normalized = normalizeEmail(user.email)
    if (isValidEmail(normalized)) email = normalized
  }

  return {
    providerUserId,
    name,
    email,
    avatarUrl: avatarUrlFrom(user.avatar)
  }
}

export const vkProvider = {
  id: 'vk',
  name: 'VK ID',

  buildAuthorizeUrl({ config, state, codeChallenge }) {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      scope: config.scope
    })

    return `${AUTHORIZE_URL}?${params.toString()}`
  },

  async exchangeCode({ config, code, codeVerifier, state, deviceId }) {
    if (typeof deviceId !== 'string' || !deviceId.trim()) {
      throw new OAuthProviderError('device_id_missing')
    }

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: codeVerifier,
      redirect_uri: config.redirectUri,
      client_id: config.clientId,
      device_id: deviceId.trim(),
      state
    })
    const response = await requestJson(TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: body.toString()
    })

    if (!response.ok || typeof response.data?.access_token !== 'string' || !response.data.access_token) {
      throw new OAuthProviderError(`token_exchange_${response.status || 'network'}`)
    }

    return { accessToken: response.data.access_token }
  },

  async fetchProfile({ config, accessToken }) {
    const body = new URLSearchParams({
      client_id: config.clientId,
      access_token: accessToken
    })
    const response = await requestJson(USERINFO_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: body.toString()
    })

    if (!response.ok || !response.data) {
      throw new OAuthProviderError(`profile_fetch_${response.status || 'network'}`)
    }

    return parseVkProfile(response.data)
  }
}
