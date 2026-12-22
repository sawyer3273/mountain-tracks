import { randomUUID } from 'node:crypto'
import { and, eq, gt, lt, sql } from 'drizzle-orm'
import {
  normalizeUsername,
  isReservedUsername,
  isUsernameFormatValid,
  normalizeProfileVisibility,
  usernameBaseFromLogin,
  PROFILE_VISIBILITY_HIDDEN,
  PROFILE_VISIBILITY_MEMBERS
} from '#shared/utils/publicProfile'
import { parseFriendsPrivacyInput } from '#shared/utils/friends'
import {
  MAP_COLOR_INVALID_MESSAGE,
  MAP_TRACK_WIDTH_INVALID_MESSAGE,
  isValidMapColor,
  normalizeMapColor,
  parseMapTrackWidth
} from '#shared/utils/mapTrackStyle'
import {
  db,
  findUserById,
  isUsernameTaken,
  users,
  usernameHistory
} from './db'
import { avatarUrlFor, displayNameOf, publicLinks } from './profilePublic'

const USERNAME_HISTORY_MS = 30 * 24 * 60 * 60 * 1000

// Бэкфилл для существующих пользователей: у кого username ещё пустой (миграция
// добавила колонку) или старый логин не подходит под новые правила — назначаем
// адрес из логина с суффиксом при конфликте. Повторный запуск ничего не меняет.
export function ensureProfileUsernames() {
  const rows = db.select().from(users).orderBy(users.createdAt).all()
  const nowIso = new Date().toISOString()
  const activeHistory = db
    .select({ username: usernameHistory.username })
    .from(usernameHistory)
    .where(gt(usernameHistory.expiresAt, nowIso))
    .all()
  const used = new Set(activeHistory.map((row) => normalizeUsername(row.username)))
  const pending = []

  for (const user of rows) {
    const current = normalizeUsername(user.username)

    if (
      current &&
      isUsernameFormatValid(current) &&
      !isReservedUsername(current) &&
      !used.has(current)
    ) {
      if (user.username !== current) {
        db.update(users).set({ username: current }).where(eq(users.id, user.id)).run()
      }
      used.add(current)
      continue
    }

    pending.push(user)
  }

  for (const user of pending) {
    const base = usernameBaseFromLogin(user.displayName || user.login, user.id)

    for (let attempt = 1; attempt <= 10000; attempt += 1) {
      const suffix = attempt === 1 ? '' : `-${attempt}`
      const candidate = `${base.slice(0, 24 - suffix.length)}${suffix}`

      if (isReservedUsername(candidate) || used.has(candidate)) continue

      db.update(users).set({ username: candidate }).where(eq(users.id, user.id)).run()
      used.add(candidate)
      break
    }
  }

  return { updated: pending.length }
}

export function findUserByUsername(username) {
  const normalized = normalizeUsername(username)
  if (!normalized) return null

  return db
    .select()
    .from(users)
    .where(sql`lower(${users.username}) = ${normalized}`)
    .get() ?? null
}

export function findUserByIdentifier(slug) {
  const value = String(slug ?? '').trim()
  if (!value) return null

  return findUserById(value) ?? findUserByUsername(value)
}

// Старый username из истории: пока срок не истёк, /u/<старый> уходит 301 на новый
export function findUsernameRedirect(username) {
  const normalized = normalizeUsername(username)
  if (!normalized) return null

  const entry = db
    .select({ userId: usernameHistory.userId })
    .from(usernameHistory)
    .where(
      and(
        sql`lower(${usernameHistory.username}) = ${normalized}`,
        gt(usernameHistory.expiresAt, new Date().toISOString())
      )
    )
    .orderBy(sql`${usernameHistory.expiresAt} desc`)
    .get()

  if (!entry) return null

  const user = findUserById(entry.userId)
  if (!user?.username || normalizeUsername(user.username) === normalized) return null

  return user.username
}

// Доступ к профилю с учётом приватности. Владелец видит свой профиль всегда
export function profileAccess(target, viewer) {
  if (!target) return { allowed: false, reason: 'not-found', isOwner: false }

  const isOwner = Boolean(viewer && viewer.id === target.id)
  if (isOwner) return { allowed: true, reason: '', isOwner: true }

  const visibility = normalizeProfileVisibility(target.profileVisibility)

  if (visibility === PROFILE_VISIBILITY_HIDDEN) {
    return { allowed: false, reason: 'hidden', isOwner: false }
  }
  if (visibility === PROFILE_VISIBILITY_MEMBERS && !viewer) {
    return { allowed: false, reason: 'members', isOwner: false }
  }

  return { allowed: true, reason: '', isOwner: false }
}

export function profileVisibility(user) {
  return normalizeProfileVisibility(user?.profileVisibility)
}

// Публичная шапка: только безопасные поля, без email, логина и внутреннего id
export function publicProfileHeader(target, access) {
  const profile = {
    username: target.username || target.login,
    name: displayNameOf(target),
    bio: target.bio ? String(target.bio) : '',
    avatarUrl: avatarUrlFor(target, 256),
    links: publicLinks(target),
    visibility: normalizeProfileVisibility(target.profileVisibility),
    blocks: {
      calendar: target.showCalendar !== false,
      map: target.showMap !== false,
      region: target.showRegion !== false,
      stats: target.showStats !== false
    },
    isOwner: Boolean(access?.isOwner)
  }

  profile.region = target.showRegion !== false && target.region ? String(target.region) : ''

  return profile
}

export function avatarKeysForPrefix(prefix) {
  if (!prefix) return []

  return [64, 256, 512].map((size) => `${prefix}-${size}.webp`)
}

export function parseLinksInput(value) {
  if (value === undefined) return { ok: true, links: undefined }
  if (!Array.isArray(value)) return { ok: false, message: 'Ссылки должны быть списком' }
  if (value.length > 3) return { ok: false, message: 'Можно указать не больше трёх ссылок' }

  const links = publicLinks({ links: value })
  const filled = value.filter((item) => String(item?.url ?? '').trim()).length

  if (links.length !== filled) {
    return { ok: false, message: 'Проверьте ссылки: нужны http(s)-адреса, Telegram, VK или Instagram' }
  }

  return { ok: true, links }
}

export function formatUsernameError(username) {
  if (!username) return 'Укажите username'
  if (username.length < 3 || username.length > 24) return 'Username: от 3 до 24 символов'
  if (!/^[a-z0-9_-]+$/.test(username)) return 'Username: латиница, цифры, дефис и подчёркивание'
  if (isReservedUsername(username)) return 'Этот username зарезервирован'

  return ''
}

// Смена username: старый адрес остаётся в истории на 30 дней и блокирует имя
// для других. Проверки под уникальным индексом и историей — гонки не пройдут
export function updateOwnProfile(user, input) {
  if (!user) return { status: 'not-found' }

  const patch = {}
  const has = (key) => Object.prototype.hasOwnProperty.call(input ?? {}, key)

  if (has('name')) {
    const name = String(input.name ?? '').trim()
    if (name.length > 80) return { status: 'bad-name', message: 'Имя: не больше 80 символов' }
    patch.displayName = name || null
  }

  if (has('bio')) {
    const bio = String(input.bio ?? '').trim()
    if (bio.length > 280) return { status: 'bad-bio', message: 'О себе: не больше 280 символов' }
    patch.bio = bio || null
  }

  if (has('region')) {
    const region = String(input.region ?? '').trim()
    if (region.length > 120) {
      return { status: 'bad-region', message: 'Регион: не больше 120 символов' }
    }
    patch.region = region || null
  }

  if (has('links')) {
    const parsed = parseLinksInput(input.links)
    if (!parsed.ok) return { status: 'bad-links', message: parsed.message }
    patch.links = JSON.stringify(parsed.links)
  }

  if (has('visibility')) {
    if (!['public', 'members', 'hidden'].includes(input.visibility)) {
      return { status: 'bad-visibility', message: 'Некорректная настройка видимости' }
    }
    patch.profileVisibility = input.visibility
  }

  for (const key of ['showCalendar', 'showMap', 'showRegion', 'showStats']) {
    if (!has(key)) continue
    if (typeof input[key] !== 'boolean') {
      return { status: 'bad-toggle', message: 'Переключатели должны быть boolean' }
    }
    patch[key] = input[key]
  }

  const privacy = parseFriendsPrivacyInput(input)
  if (!privacy.ok) return { status: privacy.status, message: privacy.message }
  Object.assign(patch, privacy.patch)

  // Оформление линий треков на карте: сервер повторяет проверки формы
  for (const key of ['mapSelectedColor', 'mapOtherColor']) {
    if (!has(key)) continue
    if (!isValidMapColor(input[key])) {
      return { status: 'bad-map-style', message: MAP_COLOR_INVALID_MESSAGE }
    }
    patch[key] = normalizeMapColor(input[key])
  }

  if (has('mapTrackWidth')) {
    const width = parseMapTrackWidth(input.mapTrackWidth)
    if (Number.isNaN(width)) {
      return { status: 'bad-map-style', message: MAP_TRACK_WIDTH_INVALID_MESSAGE }
    }
    patch.mapTrackWidth = width
  }

  let usernameChanged = false

  if (has('username')) {
    const next = normalizeUsername(input.username)
    const current = normalizeUsername(user.username)

    if (next !== current) {
      const formatError = formatUsernameError(next)
      if (formatError) return { status: 'bad-username', message: formatError }

      if (isUsernameTaken(next, user.id)) {
        return { status: 'username-taken', message: 'Этот username уже занят' }
      }

      patch.username = next
      usernameChanged = true
    }
  }

  if (!Object.keys(patch).length) return { status: 'ok', user }

  const nowIso = new Date().toISOString()

  try {
    if (usernameChanged) {
      db.delete(usernameHistory)
        .where(and(eq(usernameHistory.userId, user.id), lt(usernameHistory.expiresAt, nowIso)))
        .run()

      if (user.username) {
        db.insert(usernameHistory)
          .values({
            id: randomUUID(),
            userId: user.id,
            username: user.username,
            expiresAt: new Date(Date.now() + USERNAME_HISTORY_MS).toISOString(),
            createdAt: nowIso
          })
          .run()
      }
    }

    db.update(users).set(patch).where(eq(users.id, user.id)).run()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)

    if (message.includes('users_username_unique') || message.includes('users.username')) {
      return { status: 'username-taken', message: 'Этот username уже занят' }
    }

    throw error
  }

  return { status: 'ok', user: findUserById(user.id) }
}
