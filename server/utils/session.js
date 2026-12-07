import { createHmac, timingSafeEqual } from 'node:crypto'
import { createError, deleteCookie, getCookie, getRequestURL, setCookie } from 'h3'
import { findUserById } from './usersStore'

export const SESSION_COOKIE = 'mt_session'
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60
const MIN_SECRET_LENGTH = 32

function getSecret() {
  const secret = process.env.SESSION_SECRET

  // Без секрета подпись cookie бессмысленна — падаем громко, а не выдаём «сессии» кому попало
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw createError({
      statusCode: 500,
      message: `Переменная окружения SESSION_SECRET не задана или короче ${MIN_SECRET_LENGTH} символов`
    })
  }

  return secret
}

function sign(payload) {
  return createHmac('sha256', getSecret()).update(payload).digest('base64url')
}

// Значение cookie: base64url(JSON) + '.' + HMAC-SHA256 от этого JSON
export function createSessionToken(userId) {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS }),
    'utf8'
  ).toString('base64url')

  return `${payload}.${sign(payload)}`
}

// Проверяем подпись и срок жизни; при любой проблеме считаем, что сессии нет
export function readSessionToken(token) {
  if (typeof token !== 'string' || !token) return null

  const separator = token.lastIndexOf('.')
  if (separator <= 0) return null

  const payload = token.slice(0, separator)
  const signature = Buffer.from(token.slice(separator + 1))
  const expected = Buffer.from(sign(payload))

  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))

    if (typeof data?.uid !== 'string' || !Number.isFinite(data?.exp)) return null
    if (data.exp * 1000 <= Date.now()) return null

    return data
  } catch {
    return null
  }
}

export function setSessionCookie(event, userId) {
  setCookie(event, SESSION_COOKIE, createSessionToken(userId), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    // secure ставим, только если запрос реально пришёл по https (за nginx нужен
    // proxy_set_header X-Forwarded-Proto $scheme), иначе cookie не сохранится по http
    secure: getRequestURL(event).protocol === 'https:'
  })
}

export function clearSessionCookie(event) {
  deleteCookie(event, SESSION_COOKIE, { path: '/' })
}

// Пользователь из сессии; заодно проверяем, что он ещё есть в файле пользователей
export async function getSessionUser(event) {
  const session = readSessionToken(getCookie(event, SESSION_COOKIE))
  if (!session) return null

  return await findUserById(session.uid)
}

// Наружу отдаём только безопасные поля — соль и хеш не должны утекать в JSON
export function toPublicUser(user) {
  if (!user) return null

  return { id: user.id, username: user.username, createdAt: user.createdAt }
}
