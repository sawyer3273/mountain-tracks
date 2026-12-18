import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PARTICIPANT_APPROVED,
  PARTICIPANT_PENDING,
  PARTICIPANT_REJECTED,
  REJECT_COOLDOWN_DAYS,
  canRejoinAfterReject,
  isParticipantStatus,
  normalizeParticipantStatus,
  participantStatusLabel,
  rejectCooldownDaysLeft
} from '../shared/utils/trackParticipants.js'

test('статусы участия распознаются, мусор превращается в null', () => {
  assert.equal(isParticipantStatus(PARTICIPANT_PENDING), true)
  assert.equal(isParticipantStatus(PARTICIPANT_APPROVED), true)
  assert.equal(isParticipantStatus(PARTICIPANT_REJECTED), true)
  assert.equal(isParticipantStatus('owner'), false)
  assert.equal(normalizeParticipantStatus('approved'), 'approved')
  assert.equal(normalizeParticipantStatus(null), null)
  assert.equal(normalizeParticipantStatus('что-то'), null)
})

test('подписи статусов для интерфейса', () => {
  assert.equal(participantStatusLabel(PARTICIPANT_PENDING), 'Заявка отправлена')
  assert.equal(participantStatusLabel(PARTICIPANT_APPROVED), 'Участник')
  assert.equal(participantStatusLabel(PARTICIPANT_REJECTED), 'Заявка отклонена')
  assert.equal(participantStatusLabel(''), '')
})

test('пауза после отказа: 7 дней, остаток округляется вверх', () => {
  const now = Date.parse('2026-08-10T12:00:00.000Z')
  const day = 24 * 60 * 60 * 1000

  // Отказ только что: пауза полная, остаток — ровно 7 дней
  assert.equal(rejectCooldownDaysLeft('2026-08-10T12:00:00.000Z', now), REJECT_COOLDOWN_DAYS)
  assert.equal(canRejoinAfterReject('2026-08-10T12:00:00.000Z', now), false)

  // Прошло 6.5 суток: осталось меньше суток, но это ещё один день
  assert.equal(rejectCooldownDaysLeft(new Date(now - 6.5 * day).toISOString(), now), 1)
  assert.equal(canRejoinAfterReject(new Date(now - 6.5 * day).toISOString(), now), false)

  // Ровно 7 суток прошло — заявку подавать уже можно
  assert.equal(rejectCooldownDaysLeft(new Date(now - 7 * day).toISOString(), now), 0)
  assert.equal(canRejoinAfterReject(new Date(now - 7 * day).toISOString(), now), true)

  // Даты нет или она битая — паузы нет, заявку не блокируем навсегда
  assert.equal(rejectCooldownDaysLeft(null, now), 0)
  assert.equal(canRejoinAfterReject('не дата', now), true)
})
