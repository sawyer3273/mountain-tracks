// Публичный профиль пользователя: правила имени, приватности и ссылок общие для
// клиента и сервера. Сервер повторяет проверки клиента и не доверяет присланным полям.

export const USERNAME_MIN_LENGTH = 3
export const USERNAME_MAX_LENGTH = 24
export const USERNAME_RE = /^[a-zA-Z0-9_-]+$/

// Служебные адреса и разделы сайта: их нельзя занимать под публичный профиль
export const RESERVED_USERNAMES = new Set([
  'admin', 'api', 'assets', 'auth', 'bookmarks', 'embed', 'feed',
  'forgot-password', 'friends', 'help', 'login', 'logout', 'map', 'me', 'new',
  'photos', 'profile', 'public', 'register', 'reset-password', 'settings',
  'signin', 'signup', 'static', 'tracks', 'u', 'users', 'widgets'
])

export const BIO_MAX_LENGTH = 280
export const REGION_MAX_LENGTH = 120
export const NAME_MAX_LENGTH = 80
export const PROFILE_LINKS_MAX = 3
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024
export const AVATAR_SIZES = [64, 256, 512]

// Размер варианта аватара: ближайший поддерживаемый не меньше запрошенного,
// чтобы клиент не просил несуществующий файл (например, 96 → 256)
export function avatarVariantSize(value) {
  const requested = Number(value) || 0

  return AVATAR_SIZES.find((size) => size >= requested) ?? AVATAR_SIZES[AVATAR_SIZES.length - 1]
}

export const PROFILE_VISIBILITY_PUBLIC = 'public'
export const PROFILE_VISIBILITY_MEMBERS = 'members'
export const PROFILE_VISIBILITY_HIDDEN = 'hidden'
export const PROFILE_VISIBILITIES = [
  PROFILE_VISIBILITY_PUBLIC,
  PROFILE_VISIBILITY_MEMBERS,
  PROFILE_VISIBILITY_HIDDEN
]

export const PROFILE_VISIBILITY_LABELS = {
  [PROFILE_VISIBILITY_PUBLIC]: 'Виден всем',
  [PROFILE_VISIBILITY_MEMBERS]: 'Только вошедшим',
  [PROFILE_VISIBILITY_HIDDEN]: 'Скрыт'
}

export const PROFILE_LINK_KINDS = ['telegram', 'vk', 'instagram', 'website']
export const PROFILE_LINK_LABELS = {
  telegram: 'Telegram',
  vk: 'VK',
  instagram: 'Instagram',
  website: 'Сайт'
}

export function normalizeUsername(value) {
  return String(value ?? '').trim().toLowerCase()
}

export function isUsernameFormatValid(value) {
  const username = String(value ?? '').trim()

  return (
    username.length >= USERNAME_MIN_LENGTH &&
    username.length <= USERNAME_MAX_LENGTH &&
    USERNAME_RE.test(username)
  )
}

export function isReservedUsername(value) {
  return RESERVED_USERNAMES.has(normalizeUsername(value))
}

// Текст ошибки для формы: пустая строка — значение подходит по формату
export function validateUsername(value) {
  const username = String(value ?? '').trim()

  if (!username) return 'Укажите username'
  if (username.length < USERNAME_MIN_LENGTH || username.length > USERNAME_MAX_LENGTH) {
    return `Username: от ${USERNAME_MIN_LENGTH} до ${USERNAME_MAX_LENGTH} символов`
  }
  if (!USERNAME_RE.test(username)) {
    return 'Username: латиница, цифры, дефис и подчёркивание'
  }
  if (isReservedUsername(username)) return 'Этот username зарезервирован'

  return ''
}

// Username из старого логина: логин мог содержать точку или быть длиннее 24 символов.
// Для существующих пользователей это только заготовка — уникальность проверит сервер
export function usernameBaseFromLogin(login, id = '') {
  let base = String(login ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')

  if (!base) base = 'user'
  if (base.length < USERNAME_MIN_LENGTH) base = `${base}-${String(id || 'user').slice(0, 6)}`
  if (base.length > USERNAME_MAX_LENGTH) base = base.slice(0, USERNAME_MAX_LENGTH).replace(/-+$/g, '')
  if (isReservedUsername(base)) base = `${base}-user`.slice(0, USERNAME_MAX_LENGTH)

  return base
}

export function normalizeBio(value) {
  return String(value ?? '').trim().slice(0, BIO_MAX_LENGTH)
}

export function normalizeRegion(value) {
  return String(value ?? '').trim().slice(0, REGION_MAX_LENGTH)
}

export function normalizeDisplayName(value) {
  return String(value ?? '').trim().slice(0, NAME_MAX_LENGTH)
}

// Ссылка должна быть безопасной для href: только http(s), telegram, vk и instagram
export function normalizeProfileLink(link) {
  if (!link || typeof link !== 'object') return null

  const kind = PROFILE_LINK_KINDS.includes(link.kind) ? link.kind : 'website'
  let url = String(link.url ?? '').trim()

  if (!url) return null
  if (!/^https?:\/\//i.test(url)) {
    if (kind === 'telegram') url = `https://t.me/${url.replace(/^@/, '')}`
    else if (kind === 'vk') url = `https://vk.com/${url.replace(/^@/, '')}`
    else if (kind === 'instagram') url = `https://instagram.com/${url.replace(/^@/, '')}`
    else return null
  }

  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    if (parsed.username || parsed.password) return null

    return { kind, url: parsed.toString().slice(0, 300) }
  } catch {
    return null
  }
}

export function parseProfileLinks(value) {
  let list = value

  if (typeof value === 'string') {
    try {
      list = JSON.parse(value)
    } catch {
      list = []
    }
  }

  if (!Array.isArray(list)) return []

  const seen = new Set()
  const result = []

  for (const item of list) {
    const normalized = normalizeProfileLink(item)
    if (!normalized || seen.has(normalized.url)) continue

    seen.add(normalized.url)
    result.push(normalized)
    if (result.length >= PROFILE_LINKS_MAX) break
  }

  return result
}

export function isProfileVisibility(value) {
  return PROFILE_VISIBILITIES.includes(value)
}

export function normalizeProfileVisibility(value) {
  return isProfileVisibility(value) ? value : PROFILE_VISIBILITY_PUBLIC
}

export function visibilityBlocks(visibility) {
  const normalized = normalizeProfileVisibility(visibility)

  return {
    anyone: normalized === PROFILE_VISIBILITY_PUBLIC,
    members: normalized === PROFILE_VISIBILITY_MEMBERS,
    hidden: normalized === PROFILE_VISIBILITY_HIDDEN
  }
}
