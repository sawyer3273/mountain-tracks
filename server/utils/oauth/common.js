import { createHmac, timingSafeEqual } from 'node:crypto'
import {
  deleteCookie,
  getCookie,
  getRequestIP,
  getRequestURL,
  sendRedirect,
  setCookie
} from 'h3'
import { isOAuthProvider, normalizeNextPath } from '#shared/utils/oauth'
import { hitLimit } from '../rateLimit'
import { createPkcePair, generateOAuthState, isOAuthStateFormat } from './pkce'

// Общий слой серверного OAuth: подписанные httpOnly-куки состояния и привязки,
// PKCE, лимиты попыток, безопасные редиректы и HTTP-запросы к провайдерам.
// В куках и логах нет токенов и персональных данных: только state, verifier,
// внутренний путь возврата и id пользователя (для режима привязки).

export const OAUTH_STATE_COOKIE = 'mt_oauth_state'
export const OAUTH_PENDING_COOKIE = 'mt_oauth_pending_link'
export const OAUTH_FLOW_TTL_SECONDS = 10 * 60

const RATE_WINDOW_MS = 10 * 60 * 1000
const START_LIMIT = 20
const CALLBACK_LIMIT = 40
const SECRET_MIN_LENGTH = 32

function getSecret() {
  const secret = process.env.SESSION_SECRET

  if (!secret || secret.length < SECRET_MIN_LENGTH) {
    throw new Error(
      `Переменная окружения SESSION_SECRET не задана или короче ${SECRET_MIN_LENGTH} символов`
    )
  }

  return secret
}

function sign(payload) {
  return createHmac('sha256', getSecret()).update(payload).digest('base64url')
}

function packSigned(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')

  return `${body}.${sign(body)}`
}

function unpackSigned(value) {
  if (typeof value !== 'string' || !value) return null

  const separator = value.lastIndexOf('.')
  if (separator <= 0) return null

  const body = value.slice(0, separator)
  const signature = Buffer.from(value.slice(separator + 1))
  const expected = Buffer.from(sign(body))

  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null

  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))

    return data && typeof data === 'object' && !Array.isArray(data) ? data : null
  } catch {
    return null
  }
}

function cookieOptions(event, maxAge) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge,
    secure: getRequestURL(event).protocol === 'https:'
  }
}

export function timingSafeEqualString(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false

  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)

  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

// Новая попытка входа: state и PKCE генерируются на сервере, в подписанной
// httpOnly-куке на 10 минут лежит только то, что нужно для проверки возврата
export function createOAuthFlow(event, { provider, mode = 'login', next, userId = null }) {
  const pkce = createPkcePair()
  const state = generateOAuthState()
  const expiresAt = Date.now() + OAUTH_FLOW_TTL_SECONDS * 1000
  const payload = {
    provider,
    mode,
    next: normalizeNextPath(next, mode === 'link' ? '/settings/profile' : '/map'),
    userId: userId || null,
    state,
    verifier: pkce.verifier,
    expiresAt
  }

  setCookie(event, OAUTH_STATE_COOKIE, packSigned(payload), cookieOptions(event, OAUTH_FLOW_TTL_SECONDS))

  return { state, verifier: pkce.verifier, challenge: pkce.challenge, payload }
}

function validateStatePayload(payload) {
  if (!payload || typeof payload !== 'object') return false
  if (!isOAuthProvider(payload.provider)) return false
  if (payload.mode !== 'login' && payload.mode !== 'link') return false
  if (!isOAuthStateFormat(payload.state)) return false
  if (typeof payload.verifier !== 'string' || payload.verifier.length < 43) return false
  if (!Number.isFinite(payload.expiresAt)) return false
  if (payload.userId !== null && typeof payload.userId !== 'string') return false

  return true
}

// Куку состояния читаем и сразу удаляем: повторный callback с тем же state или
// code уже не пройдёт. Просроченную попытку отличаем от подменённой
export function consumeOAuthState(event) {
  const raw = getCookie(event, OAUTH_STATE_COOKIE)
  deleteCookie(event, OAUTH_STATE_COOKIE, { path: '/' })

  if (!raw) return { status: 'missing', payload: null }

  const payload = unpackSigned(raw)
  if (!validateStatePayload(payload)) return { status: 'invalid', payload: null }
  if (payload.expiresAt <= Date.now()) return { status: 'expired', payload }

  return { status: 'ok', payload }
}

export function clearOAuthStateCookie(event) {
  deleteCookie(event, OAUTH_STATE_COOKIE, { path: '/' })
}

// Отложенная привязка после входа паролем: провайдер подтвердил email, но
// аккаунт с таким адресом уже есть. Кука живёт 10 минут и содержит только
// provider id и email, без токенов и аватара
export function setPendingOAuthLink(event, { provider, providerUserId, email }) {
  const payload = {
    provider,
    providerUserId,
    email,
    expiresAt: Date.now() + OAUTH_FLOW_TTL_SECONDS * 1000
  }

  setCookie(
    event,
    OAUTH_PENDING_COOKIE,
    packSigned(payload),
    cookieOptions(event, OAUTH_FLOW_TTL_SECONDS)
  )
}

export function consumePendingOAuthLink(event) {
  const raw = getCookie(event, OAUTH_PENDING_COOKIE)
  deleteCookie(event, OAUTH_PENDING_COOKIE, { path: '/' })

  const payload = unpackSigned(raw)
  if (!payload) return null
  if (!isOAuthProvider(payload.provider)) return null
  if (typeof payload.providerUserId !== 'string' || !payload.providerUserId) return null
  if (!Number.isFinite(payload.expiresAt) || payload.expiresAt <= Date.now()) return null

  return payload
}

export function oauthRateLimit(event, action) {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  const limit = action === 'callback' ? CALLBACK_LIMIT : START_LIMIT

  return hitLimit(`oauth:${action}:ip:${ip}`, limit, RATE_WINDOW_MS)
}

function withQuery(path, params) {
  const safePath = normalizeNextPath(path, '/map')

  try {
    const url = new URL(safePath, 'https://trekaem.local')
    for (const [key, value] of Object.entries(params)) {
      if (value !== null && value !== undefined && value !== '') url.searchParams.set(key, value)
    }

    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return '/map'
  }
}

export function redirectOAuthError(event, { mode = 'login', provider, code, next }) {
  if (mode === 'link') {
    const target = normalizeNextPath(next, '/settings/profile')

    sendRedirect(event, withQuery(target, { auth_error: code, provider }), 302)

    return
  }

  sendRedirect(
    event,
    withQuery('/login', {
      auth_error: code,
      provider,
      next: normalizeNextPath(next, '/map')
    }),
    302
  )
}

export function redirectOAuthLoginSuccess(event, next, provider = '') {
  sendRedirect(
    event,
    withQuery('/login', {
      auth: 'success',
      provider: isOAuthProvider(provider) ? provider : '',
      next: normalizeNextPath(next, '/map')
    }),
    302
  )
}

export function redirectOAuthMergeRequired(event, { provider, next }) {
  sendRedirect(
    event,
    withQuery('/login', { merge: provider, next: normalizeNextPath(next, '/map') }),
    302
  )
}

export function redirectOAuthLinkSuccess(event, { provider, next }) {
  const target = normalizeNextPath(next, '/settings/profile')

  sendRedirect(event, withQuery(target, { auth_linked: provider }), 302)
}

// В лог — только провайдер, результат и внутренний id пользователя.
// Ни кодов, ни токенов, ни email/имени сюда не передаём
export function logOAuth(provider, result, userId = null) {
  const suffix = userId ? ` userId=${userId}` : ''

  console.info(`[oauth] ${provider}: ${result}${suffix}`)
}

export class OAuthProviderError extends Error {
  constructor(result = 'provider_failed') {
    super(result)
    this.name = 'OAuthProviderError'
    this.result = result
  }
}

// Запрос к API провайдера с таймаутом. Ошибки сети и не-JSON не раскрываем
// наружу: в ответе пользователю будет общий текст, в лог уйдёт только результат
export async function requestJson(
  url,
  { method = 'GET', headers = {}, body = null, timeoutMs = 10000 } = {}
) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(url, {
      method,
      headers,
      body,
      redirect: 'error',
      signal: controller.signal
    })
    const text = await response.text()
    let data = null

    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = null
    }

    return { ok: response.ok, status: response.status, data }
  } catch {
    return { ok: false, status: 0, data: null }
  } finally {
    clearTimeout(timer)
  }
}
