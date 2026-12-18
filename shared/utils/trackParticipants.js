// Участие в чужом треке: заявка, подтверждение владельцем и отказ.
// Код общий для сервера и клиента: статусы и срок паузы после отказа должны
// совпадать с тем, что показывает интерфейс и проверяет API.

export const PARTICIPANT_PENDING = 'pending'
export const PARTICIPANT_APPROVED = 'approved'
export const PARTICIPANT_REJECTED = 'rejected'

const STATUSES = [PARTICIPANT_PENDING, PARTICIPANT_APPROVED, PARTICIPANT_REJECTED]

// Повторную заявку после отказа можно подать через столько дней
export const REJECT_COOLDOWN_DAYS = 7
export const REJECT_COOLDOWN_MS = REJECT_COOLDOWN_DAYS * 24 * 60 * 60 * 1000

export function isParticipantStatus(value) {
  return STATUSES.includes(value)
}

// Неизвестное значение из базы или параметра считаем отсутствием участия
export function normalizeParticipantStatus(value) {
  return isParticipantStatus(value) ? value : null
}

// Сколько полных суток осталось до конца паузы; 0 — заявку подать уже можно
export function rejectCooldownDaysLeft(decidedAt, now = Date.now()) {
  const decided = Date.parse(decidedAt ?? '')

  if (!Number.isFinite(decided)) return 0

  const left = decided + REJECT_COOLDOWN_MS - now

  return left > 0 ? Math.ceil(left / (24 * 60 * 60 * 1000)) : 0
}

export function canRejoinAfterReject(decidedAt, now = Date.now()) {
  return rejectCooldownDaysLeft(decidedAt, now) === 0
}

// Подпись статуса для карточки и модалки
export function participantStatusLabel(status) {
  if (status === PARTICIPANT_PENDING) return 'Заявка отправлена'
  if (status === PARTICIPANT_APPROVED) return 'Участник'
  if (status === PARTICIPANT_REJECTED) return 'Заявка отклонена'

  return ''
}
