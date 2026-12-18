import { AVATAR_SIZES, normalizeProfileVisibility, parseProfileLinks } from '#shared/utils/publicProfile'

// Общие преобразования пользователя в публичные поля. Без импорта базы, чтобы
// этим могли пользоваться и session.js, и profile.js без циклических зависимостей.
export function displayNameOf(user) {
  return String(user?.displayName || user?.login || user?.username || 'Пользователь')
}

export function avatarUrlFor(user, size = 256) {
  if (!user?.avatarKey) return null

  const value = AVATAR_SIZES.includes(Number(size)) ? Number(size) : 256
  const slug = user.username || user.id

  return `/api/users/${encodeURIComponent(slug)}/avatar/${value}`
}

export function publicUserProfileFields(user) {
  if (!user) return null

  const visibility = normalizeProfileVisibility(user.profileVisibility)

  return {
    username: user.username || user.login,
    name: displayNameOf(user),
    avatarUrl: avatarUrlFor(user, 256),
    profileHidden: visibility === 'hidden'
  }
}

export function publicLinks(user) {
  return parseProfileLinks(user?.links)
}
