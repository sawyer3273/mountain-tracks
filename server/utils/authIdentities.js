import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { normalizeDisplayName, usernameBaseFromLogin } from '#shared/utils/publicProfile'
import {
  authIdentities,
  createUser,
  db,
  findUserByLogin,
  findUserById,
  sqlite,
  users
} from './db'
import { unpackPasswordHash } from './passwords'

// Внешние способы входа (VK ID, Яндекс ID): чтение и запись таблицы
// auth_identities, а также создание соцаккаунта без пароля. Пароль у такого
// аккаунта — пустая строка, поэтому hasPassword вычисляется по хешу: менять
// NOT NULL-колонку существующей таблицы users не нужно.

const USERNAME_MAX_LENGTH = 24

function cleanLoginBase(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

// Свободный логин для соцаккаунта: латиница, цифры, дефис/подчёркивание,
// при конфликте — суффикс -2, -3…; проверяем занятость без учёта регистра
export function generateUniqueLogin(baseValue) {
  const raw = cleanLoginBase(baseValue) || 'user'
  const base = usernameBaseFromLogin(raw, '')

  for (let attempt = 1; attempt <= 10000; attempt += 1) {
    const suffix = attempt === 1 ? '' : `-${attempt}`
    const candidate = `${base.slice(0, USERNAME_MAX_LENGTH - suffix.length)}${suffix}`

    if (!findUserByLogin(candidate)) return candidate
  }

  return `user-${randomUUID().slice(0, 8)}`
}

export function findAuthIdentity(provider, providerUserId) {
  if (!provider || !providerUserId) return null

  return (
    db
      .select()
      .from(authIdentities)
      .where(
        and(
          eq(authIdentities.provider, String(provider)),
          eq(authIdentities.providerUserId, String(providerUserId))
        )
      )
      .get() ?? null
  )
}

export function findUserAuthIdentity(userId, provider) {
  if (!userId || !provider) return null

  return (
    db
      .select()
      .from(authIdentities)
      .where(
        and(
          eq(authIdentities.userId, String(userId)),
          eq(authIdentities.provider, String(provider))
        )
      )
      .get() ?? null
  )
}

export function listUserAuthIdentities(userId) {
  if (!userId) return []

  return db
    .select()
    .from(authIdentities)
    .where(eq(authIdentities.userId, String(userId)))
    .orderBy(authIdentities.createdAt)
    .all()
}

function identityConflictKind(error) {
  const message = error instanceof Error ? error.message : String(error)

  if (message.includes('auth_identities_provider_user_unique')) return 'provider'
  if (message.includes('auth_identities_user_provider_unique')) return 'user'

  return null
}

export function createAuthIdentity({ userId, provider, providerUserId, email = null }) {
  const now = new Date().toISOString()
  const row = {
    id: randomUUID(),
    userId,
    provider,
    providerUserId,
    email: email || null,
    createdAt: now,
    lastLoginAt: now
  }

  try {
    db.insert(authIdentities).values(row).run()
  } catch (error) {
    const conflict = identityConflictKind(error)
    if (conflict) return { conflict }

    throw error
  }

  return { identity: row }
}

export function touchAuthIdentity(identityId, email = null) {
  if (!identityId) return

  const patch = { lastLoginAt: new Date().toISOString() }
  if (email) patch.email = email

  db.update(authIdentities).set(patch).where(eq(authIdentities.id, String(identityId))).run()
}

export function deleteUserAuthIdentity(userId, provider) {
  db.delete(authIdentities)
    .where(
      and(
        eq(authIdentities.userId, String(userId)),
        eq(authIdentities.provider, String(provider))
      )
    )
    .run()
}

// Есть ли у аккаунта настоящий пароль: у соцаккаунтов хеш пустой
export function userHasPassword(user) {
  return Boolean(unpackPasswordHash(user?.passwordHash))
}

// Новый соцаккаунт и его identity создаются в одной транзакции: если identity
// уже занята параллельным входом, пустой пользователь не останется в базе.
// Логин генерируется отдельно от username — оба уникальны без учёта регистра
export function createSocialAccount({ loginBase, email = null, displayName = '', provider, providerUserId }) {
  const normalizedEmail = email || null
  const name = normalizeDisplayName(displayName)

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const login = generateUniqueLogin(
      attempt === 0 ? loginBase : `${loginBase}-${randomUUID().slice(0, 4)}`
    )

    try {
      const result = sqlite.transaction(() => {
        const created = createUser({ login, passwordHash: '', email: normalizedEmail })

        if (created.conflict === 'email') return { status: 'conflict-email' }
        if (created.conflict === 'login') return { status: 'conflict-login' }

        const now = new Date().toISOString()
        const identity = {
          id: randomUUID(),
          userId: created.user.id,
          provider,
          providerUserId,
          email: normalizedEmail,
          createdAt: now,
          lastLoginAt: now
        }

        db.insert(authIdentities).values(identity).run()

        if (name) {
          db.update(users).set({ displayName: name }).where(eq(users.id, created.user.id)).run()
        }

        return {
          status: 'ok',
          user: name ? { ...created.user, displayName: name } : created.user,
          identity
        }
      })()

      if (result.status === 'conflict-login') continue

      return result
    } catch (error) {
      const conflict = identityConflictKind(error)
      if (conflict) return { status: 'conflict-provider' }

      throw error
    }
  }

  return { status: 'conflict-login' }
}

export function setUserAvatarKey(userId, avatarKey) {
  db.update(users).set({ avatarKey }).where(eq(users.id, String(userId))).run()

  const user = findUserById(userId)

  return user ? { ...user, avatarKey } : null
}
