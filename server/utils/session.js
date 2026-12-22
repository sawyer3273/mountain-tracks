import { createHmac, timingSafeEqual } from 'node:crypto'
import { createError, deleteCookie, getCookie, getRequestURL, setCookie } from 'h3'
import { eq } from 'drizzle-orm'
import { profileWeightKg } from '#shared/utils/profile'
import { profileMapStyle } from '#shared/utils/mapTrackStyle'
import { normalizeProfileVisibility, normalizeUsername, parseProfileLinks } from '#shared/utils/publicProfile'
import { privacySettingsFromUser } from '#shared/utils/friends'
import { isAdminUser } from './admins'
import { listUserAuthIdentities, userHasPassword } from './authIdentities'
import { db, deleteSession, findActiveSession, findUserById, insertSession, usernameHistory } from './db'
import { friendsCounts } from './friends'
import { avatarUrlFor, displayNameOf } from './profilePublic'
import { planInfo } from './widgets'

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

// Значение cookie: base64url(JSON) + '.' + HMAC-SHA256 от этого JSON.
// Внутри — id серверной сессии и id пользователя: сама сессия (срок жизни, владелец)
// хранится в базе, поэтому выход и сброс пароля гасят cookie сразу, а не по истечении
export function createSessionToken(session) {
  const payload = Buffer.from(
    JSON.stringify({
      sid: session.id,
      uid: session.userId,
      exp: Math.floor(session.expiresAt / 1000)
    }),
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

    if (typeof data?.sid !== 'string' || !data.sid) return null
    if (typeof data?.uid !== 'string' || !data.uid) return null
    if (!Number.isFinite(data?.exp)) return null
    if (data.exp * 1000 <= Date.now()) return null

    return { sid: data.sid, uid: data.uid }
  } catch {
    return null
  }
}

// Вход и регистрация: сессия в базе + подписанная cookie с её id
export function startSession(event, user) {
  const session = insertSession(user.id, Date.now() + SESSION_TTL_SECONDS * 1000)

  setCookie(event, SESSION_COOKIE, createSessionToken(session), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    // secure ставим, только если запрос реально пришёл по https (за nginx нужен
    // proxy_set_header X-Forwarded-Proto $scheme), иначе cookie не сохранится по http
    secure: getRequestURL(event).protocol === 'https:'
  })

  return session
}

export function clearSessionCookie(event) {
  deleteCookie(event, SESSION_COOKIE, { path: '/' })
}

// Выход: сессию удаляем из базы, чтобы старая cookie не ожила, даже если её сохранили
export function endSession(event) {
  const token = readSessionToken(getCookie(event, SESSION_COOKIE))

  if (token) deleteSession(token.sid)

  clearSessionCookie(event)
}

// Пользователь из сессии. Сессия должна быть живой (не просроченной, не удалённой
// выходом или сбросом пароля) и принадлежать тому же пользователю, что указан в cookie
export async function getSessionUser(event) {
  const token = readSessionToken(getCookie(event, SESSION_COOKIE))
  if (!token) return null

  const session = findActiveSession(token.sid)
  if (!session || session.userId !== token.uid) return null

  return findUserById(session.userId)
}

// Наружу отдаём только безопасные поля — хеш пароля не должен утекать в JSON
export function toPublicUser(user) {
  if (!user) return null

  const visibility = normalizeProfileVisibility(user.profileVisibility)

  return {
    id: user.id,
    username: user.username || user.login,
    name: displayNameOf(user),
    avatarUrl: avatarUrlFor(user, 256),
    // Скрытый профиль не должен превращаться в ссылку в списках и на карте
    profileHidden: visibility === 'hidden',
    createdAt: user.createdAt
  }
}

// Свои данные: email и вес показываем только владельцу аккаунта, в списках
// пользователей их нет
export function toOwnUser(user) {
  const publicUser = toPublicUser(user)
  if (!publicUser) return null

  // Тариф и права админа нужны клиенту сразу: от них зависит, видны ли кнопки
  // «Создать виджет» и ссылка на /admin. Само решение всё равно принимает сервер
  const plan = planInfo(user)
  const friendTotals = friendsCounts(user.id)
  const mapStyle = profileMapStyle(user)

  return {
    ...publicUser,
    email: user.email ?? null,
    // Пароль у соцаккаунтов пустой: hasPassword считается по хешу, а не по флагу
    hasPassword: userHasPassword(user),
    // Привязанные способы входа для раздела «Способы входа» в настройках
    authProviders: listUserAuthIdentities(user.id).map((identity) => ({
      provider: identity.provider,
      email: identity.email ?? null,
      createdAt: identity.createdAt,
      lastLoginAt: identity.lastLoginAt
    })),
    // Вес необязателен: без него калории в карточках треков не считаются
    weightKg: profileWeightKg(user.weightKg),
    // Оформление линий треков на карте — с подставленными значениями по умолчанию
    mapSelectedColor: mapStyle.selectedColor,
    mapOtherColor: mapStyle.otherColor,
    mapTrackWidth: mapStyle.width,
    plan: plan.plan,
    planUntil: plan.planUntil,
    // Платный план активен: можно создавать виджеты для встраивания
    widgetsAllowed: plan.paid,
    isAdmin: isAdminUser(user),
    // Поля публичного профиля для страницы настроек и предпросмотра
    login: user.login,
    displayName: user.displayName ?? '',
    bio: user.bio ?? '',
    region: user.region ?? '',
    links: parseProfileLinks(user.links),
    avatarUrl64: avatarUrlFor(user, 64),
    avatarUrl512: avatarUrlFor(user, 512),
    profileVisibility: normalizeProfileVisibility(user.profileVisibility),
    showCalendar: user.showCalendar !== false,
    showMap: user.showMap !== false,
    showRegion: user.showRegion !== false,
    showStats: user.showStats !== false,
    ...privacySettingsFromUser(user),
    friendsCount: friendTotals.friendsCount,
    incomingFriendRequests: friendTotals.incomingCount,
    outgoingFriendRequests: friendTotals.outgoingCount,
    // Пользователю со сгенерированным из логина username предложим выбрать свой.
    // Если он уже менял username (есть запись в истории), напоминание больше не нужно
    needsUsernameReview: Boolean(
      user.username &&
        user.login &&
        normalizeUsername(user.username) !== normalizeUsername(user.login) &&
        !db
          .select({ id: usernameHistory.id })
          .from(usernameHistory)
          .where(eq(usernameHistory.userId, user.id))
          .limit(1)
          .get()
    )
  }
}
