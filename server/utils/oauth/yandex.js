import { isValidEmail, normalizeEmail } from '../email'
import { normalizeDisplayName } from '#shared/utils/publicProfile'
import { OAuthProviderError, requestJson } from './common'

// Яндекс ID: OAuth 2 с кодом и PKCE. Адреса и параметры — по документации
// oauth.yandex.ru (authorize, token) и login.yandex.ru/info?format=json.
// access_token живёт только в памяти запроса и после получения профиля не
// сохраняется и не логируется.

const AUTHORIZE_URL = 'https://oauth.yandex.ru/authorize'
const TOKEN_URL = 'https://oauth.yandex.ru/token'
const USERINFO_URL = 'https://login.yandex.ru/info?format=json'
const AVATAR_BASE_URL = 'https://avatars.yandex.net/get-yapic'

function avatarUrlFrom(data) {
  if (data.is_avatar_empty === true) return null

  const avatarId = String(data.default_avatar_id ?? '').trim()
  if (!avatarId || !/^[A-Za-z0-9_/-]{1,200}$/.test(avatarId)) return null

  const segments = avatarId.split('/').filter(Boolean)
  if (!segments.length || segments.includes('..')) return null

  return `${AVATAR_BASE_URL}/${segments.map(encodeURIComponent).join('/')}/islands-200`
}

// Разбор ответа login.yandex.ru/info: обязателен только id, остальные поля
// необязательны. Email принимаем только в корректном формате и в нижнем регистре
export function parseYandexProfile(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new OAuthProviderError('profile_invalid')
  }

  const providerUserId = data.id !== undefined && data.id !== null ? String(data.id).trim() : ''
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(providerUserId)) {
    throw new OAuthProviderError('profile_no_id')
  }

  const fullName =
    data.first_name && data.last_name ? `${data.first_name} ${data.last_name}` : ''
  const rawName = [data.real_name, data.display_name, fullName, data.first_name, data.login].find(
    (value) => typeof value === 'string' && value.trim()
  )
  const name = normalizeDisplayName(rawName || '')

  let email = null
  if (typeof data.default_email === 'string') {
    const normalized = normalizeEmail(data.default_email)
    if (isValidEmail(normalized)) email = normalized
  }

  return {
    providerUserId,
    name,
    email,
    avatarUrl: avatarUrlFrom(data)
  }
}

export const yandexProvider = {
  id: 'yandex',
  name: 'Яндекс ID',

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

  async exchangeCode({ config, code, codeVerifier }) {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: codeVerifier
    })
    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json'
    }

    // При PKCE секрет не обязателен; если он задан — передаём Basic-заголовок
    if (config.clientSecret) {
      headers.Authorization = `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`
    } else {
      body.set('client_id', config.clientId)
    }

    const response = await requestJson(TOKEN_URL, {
      method: 'POST',
      headers,
      body: body.toString()
    })

    if (!response.ok || typeof response.data?.access_token !== 'string' || !response.data.access_token) {
      throw new OAuthProviderError(`token_exchange_${response.status || 'network'}`)
    }

    return { accessToken: response.data.access_token }
  },

  async fetchProfile({ accessToken }) {
    const response = await requestJson(USERINFO_URL, {
      headers: {
        Authorization: `OAuth ${accessToken}`,
        Accept: 'application/json'
      }
    })

    if (!response.ok || !response.data) {
      throw new OAuthProviderError(`profile_fetch_${response.status || 'network'}`)
    }

    return parseYandexProfile(response.data)
  }
}
