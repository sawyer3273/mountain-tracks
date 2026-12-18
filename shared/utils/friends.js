// Друзья и список «С кем ходил»: статусы, лимиты, паузы и правила приватности
// общие для сервера и клиента. Сервер повторяет проверки и не доверяет клиенту.

export const FRIEND_PENDING = 'pending'
export const FRIEND_ACCEPTED = 'accepted'
export const FRIEND_DECLINED = 'declined'

const FRIEND_STATUSES = [FRIEND_PENDING, FRIEND_ACCEPTED, FRIEND_DECLINED]

// Не больше 500 друзей, 50 исходящих заявок одновременно и 20 заявок в сутки
export const FRIENDS_MAX = 500
export const FRIEND_OUTGOING_MAX = 50
export const FRIEND_DAILY_REQUEST_LIMIT = 20
export const FRIEND_DAILY_REQUEST_WINDOW_MS = 24 * 60 * 60 * 1000

// Повторную заявку после отказа можно отправить через 30 дней
export const FRIEND_DECLINE_COOLDOWN_DAYS = 30
export const FRIEND_DECLINE_COOLDOWN_MS = FRIEND_DECLINE_COOLDOWN_DAYS * 24 * 60 * 60 * 1000

// Размер страницы списков: первые 8 в блоке профиля, дальше — «Показать всех»
export const FRIENDS_PAGE_SIZE = 8
export const COMPANIONS_PAGE_SIZE = 8

export const FRIEND_PRIVACY_ALL = 'all'
export const FRIEND_PRIVACY_FRIENDS = 'friends'
export const FRIEND_PRIVACY_NONE = 'none'
export const FRIEND_PRIVACIES = [
  FRIEND_PRIVACY_ALL,
  FRIEND_PRIVACY_FRIENDS,
  FRIEND_PRIVACY_NONE
]
export const FRIEND_PRIVACY_LABELS = {
  [FRIEND_PRIVACY_ALL]: 'Все',
  [FRIEND_PRIVACY_FRIENDS]: 'Только друзья',
  [FRIEND_PRIVACY_NONE]: 'Никто'
}

// Состояния кнопки дружбы в профиле
export const FRIEND_STATE_GUEST = 'guest'
export const FRIEND_STATE_SELF = 'self'
export const FRIEND_STATE_BLOCKED = 'blocked'
export const FRIEND_STATE_NONE = 'none'
export const FRIEND_STATE_OUTGOING = 'outgoing'
export const FRIEND_STATE_INCOMING = 'incoming'
export const FRIEND_STATE_FRIENDS = 'friends'

export function defaultPrivacySettings() {
  return {
    friendsVisibility: FRIEND_PRIVACY_ALL,
    showFriendsCount: true,
    companionsVisibility: FRIEND_PRIVACY_ALL,
    showInCompanions: true
  }
}

export function isFriendStatus(value) {
  return FRIEND_STATUSES.includes(value)
}

export function normalizeFriendStatus(value) {
  return isFriendStatus(value) ? value : null
}

export function isFriendPrivacy(value) {
  return FRIEND_PRIVACIES.includes(value)
}

export function normalizeFriendPrivacy(value) {
  return isFriendPrivacy(value) ? value : FRIEND_PRIVACY_ALL
}

// Приватные настройки из строки пользователя: старые записи без колонок и
// мусор считаем значениями по умолчанию
export function privacySettingsFromUser(user) {
  return {
    friendsVisibility: normalizeFriendPrivacy(user?.friendsVisibility),
    showFriendsCount: user?.showFriendsCount !== false,
    companionsVisibility: normalizeFriendPrivacy(user?.companionsVisibility),
    showInCompanions: user?.showInCompanions !== false
  }
}

// Нормализованная пара для уникального индекса: меньший id первым
export function normalizeFriendPair(firstId, secondId) {
  const first = String(firstId ?? '').trim()
  const second = String(secondId ?? '').trim()

  if (!first || !second || first === second) return null

  return first < second
    ? { lowId: first, highId: second }
    : { lowId: second, highId: first }
}

// Состояние связи по строке friendships для кнопки в профиле. Отказ виден
// только отправителю как «Заявка отправлена» — получатель его не раскрываем
export function friendStateFromRow(row, viewerId) {
  if (!row || !isFriendStatus(row.status)) return FRIEND_STATE_NONE

  if (row.status === FRIEND_ACCEPTED) return FRIEND_STATE_FRIENDS

  const viewer = String(viewerId ?? '')
  const isRequester = row.requesterId === viewer

  if (row.status === FRIEND_PENDING) {
    return isRequester ? FRIEND_STATE_OUTGOING : FRIEND_STATE_INCOMING
  }

  return isRequester ? FRIEND_STATE_OUTGOING : FRIEND_STATE_NONE
}

// Сколько полных суток осталось до конца паузы после отказа; 0 — можно снова
export function friendDeclineCooldownDaysLeft(respondedAt, now = Date.now()) {
  const decided = Date.parse(respondedAt ?? '')

  if (!Number.isFinite(decided)) return 0

  const left = decided + FRIEND_DECLINE_COOLDOWN_MS - now

  return left > 0 ? Math.ceil(left / (24 * 60 * 60 * 1000)) : 0
}

export function canSendFriendRequestAfterDecline(respondedAt, now = Date.now()) {
  return friendDeclineCooldownDaysLeft(respondedAt, now) === 0
}

// Видимость списков с учётом владельца профиля и дружбы с ним
export function canViewFriendsList(settings, { isOwner = false, isFriend = false } = {}) {
  if (isOwner) return true

  const visibility = normalizeFriendPrivacy(settings?.friendsVisibility)
  if (visibility === FRIEND_PRIVACY_ALL) return true
  if (visibility === FRIEND_PRIVACY_FRIENDS) return Boolean(isFriend)

  return false
}

export function canViewCompanionsList(settings, { isOwner = false, isFriend = false } = {}) {
  if (isOwner) return true

  const visibility = normalizeFriendPrivacy(settings?.companionsVisibility)
  if (visibility === FRIEND_PRIVACY_ALL) return true
  if (visibility === FRIEND_PRIVACY_FRIENDS) return Boolean(isFriend)

  return false
}

export function canShowFriendsCount(settings, { isOwner = false } = {}) {
  return Boolean(isOwner) || settings?.showFriendsCount !== false
}

export function isShownInCompanions(settings) {
  return settings?.showInCompanions !== false
}

// Разбор полей приватности из PATCH профиля: сначала проверяем все поля, потом
// сохраняем, чтобы ошибка в одном не оставила частично применённые настройки
export function parseFriendsPrivacyInput(input = {}) {
  const has = (key) => Object.prototype.hasOwnProperty.call(input ?? {}, key)
  const patch = {}

  if (has('friendsVisibility')) {
    if (!isFriendPrivacy(input.friendsVisibility)) {
      return {
        ok: false,
        status: 'bad-privacy',
        message: 'Некорректная настройка видимости друзей'
      }
    }
    patch.friendsVisibility = input.friendsVisibility
  }

  if (has('companionsVisibility')) {
    if (!isFriendPrivacy(input.companionsVisibility)) {
      return {
        ok: false,
        status: 'bad-privacy',
        message: 'Некорректная настройка видимости списка «С кем ходил»'
      }
    }
    patch.companionsVisibility = input.companionsVisibility
  }

  for (const key of ['showFriendsCount', 'showInCompanions']) {
    if (!has(key)) continue
    if (typeof input[key] !== 'boolean') {
      return {
        ok: false,
        status: 'bad-toggle',
        message: 'Переключатели должны быть boolean'
      }
    }
    patch[key] = input[key]
  }

  return { ok: true, patch }
}
