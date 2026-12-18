import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FRIEND_ACCEPTED,
  FRIEND_DECLINE_COOLDOWN_DAYS,
  FRIEND_DECLINED,
  FRIEND_PENDING,
  FRIEND_PRIVACY_ALL,
  FRIEND_PRIVACY_FRIENDS,
  FRIEND_PRIVACY_NONE,
  FRIEND_STATE_FRIENDS,
  FRIEND_STATE_INCOMING,
  FRIEND_STATE_NONE,
  FRIEND_STATE_OUTGOING,
  canSendFriendRequestAfterDecline,
  canShowFriendsCount,
  canViewCompanionsList,
  canViewFriendsList,
  defaultPrivacySettings,
  friendDeclineCooldownDaysLeft,
  friendStateFromRow,
  isFriendPrivacy,
  isFriendStatus,
  isShownInCompanions,
  normalizeFriendPair,
  normalizeFriendStatus,
  parseFriendsPrivacyInput,
  privacySettingsFromUser
} from '../shared/utils/friends.js'

test('статусы дружбы распознаются, мусор превращается в null', () => {
  assert.equal(isFriendStatus(FRIEND_PENDING), true)
  assert.equal(isFriendStatus(FRIEND_ACCEPTED), true)
  assert.equal(isFriendStatus(FRIEND_DECLINED), true)
  assert.equal(isFriendStatus('blocked'), false)
  assert.equal(normalizeFriendStatus('accepted'), 'accepted')
  assert.equal(normalizeFriendStatus('что-то'), null)
})

test('пара пользователей нормализуется и не допускает себя', () => {
  assert.deepEqual(normalizeFriendPair('b', 'a'), { lowId: 'a', highId: 'b' })
  assert.deepEqual(normalizeFriendPair('a', 'b'), { lowId: 'a', highId: 'b' })
  assert.equal(normalizeFriendPair('a', 'a'), null)
  assert.equal(normalizeFriendPair('', 'a'), null)
})

test('состояние кнопки дружбы: отказ скрыт от получателя', () => {
  const pending = { status: FRIEND_PENDING, requesterId: 'a', addresseeId: 'b' }
  assert.equal(friendStateFromRow(pending, 'a'), FRIEND_STATE_OUTGOING)
  assert.equal(friendStateFromRow(pending, 'b'), FRIEND_STATE_INCOMING)

  const accepted = { status: FRIEND_ACCEPTED, requesterId: 'a', addresseeId: 'b' }
  assert.equal(friendStateFromRow(accepted, 'b'), FRIEND_STATE_FRIENDS)

  const declined = { status: FRIEND_DECLINED, requesterId: 'a', addresseeId: 'b' }
  assert.equal(friendStateFromRow(declined, 'a'), FRIEND_STATE_OUTGOING)
  assert.equal(friendStateFromRow(declined, 'b'), FRIEND_STATE_NONE)
  assert.equal(friendStateFromRow(null, 'a'), FRIEND_STATE_NONE)
})

test('пауза после отказа: 30 дней', () => {
  const now = Date.parse('2026-08-10T12:00:00.000Z')
  const day = 24 * 60 * 60 * 1000

  assert.equal(
    friendDeclineCooldownDaysLeft('2026-08-10T12:00:00.000Z', now),
    FRIEND_DECLINE_COOLDOWN_DAYS
  )
  assert.equal(canSendFriendRequestAfterDecline('2026-08-10T12:00:00.000Z', now), false)
  assert.equal(
    friendDeclineCooldownDaysLeft(new Date(now - 29.5 * day).toISOString(), now),
    1
  )
  assert.equal(canSendFriendRequestAfterDecline(new Date(now - 30 * day).toISOString(), now), true)
  assert.equal(friendDeclineCooldownDaysLeft(null, now), 0)
  assert.equal(canSendFriendRequestAfterDecline('не дата', now), true)
})

test('видимость списков и счётчика друзей', () => {
  const all = {
    friendsVisibility: FRIEND_PRIVACY_ALL,
    companionsVisibility: FRIEND_PRIVACY_ALL,
    showFriendsCount: true
  }
  const friendsOnly = {
    friendsVisibility: FRIEND_PRIVACY_FRIENDS,
    companionsVisibility: FRIEND_PRIVACY_FRIENDS,
    showFriendsCount: false
  }
  const nobody = {
    friendsVisibility: FRIEND_PRIVACY_NONE,
    companionsVisibility: FRIEND_PRIVACY_NONE,
    showFriendsCount: false
  }

  assert.equal(canViewFriendsList(all, { isFriend: false }), true)
  assert.equal(canViewFriendsList(friendsOnly, { isFriend: false }), false)
  assert.equal(canViewFriendsList(friendsOnly, { isFriend: true }), true)
  assert.equal(canViewFriendsList(nobody, { isFriend: true }), false)
  assert.equal(canViewFriendsList(nobody, { isOwner: true }), true)

  assert.equal(canViewCompanionsList(all, { isFriend: false }), true)
  assert.equal(canViewCompanionsList(friendsOnly, { isFriend: false }), false)
  assert.equal(canViewCompanionsList(friendsOnly, { isFriend: true }), true)
  assert.equal(canViewCompanionsList(nobody, { isOwner: false, isFriend: true }), false)
  assert.equal(canViewCompanionsList(nobody, { isOwner: true }), true)

  assert.equal(canShowFriendsCount({ showFriendsCount: false }, {}), false)
  assert.equal(canShowFriendsCount({ showFriendsCount: false }, { isOwner: true }), true)
})

test('приватность из строки пользователя и разбор PATCH', () => {
  assert.deepEqual(privacySettingsFromUser(null), defaultPrivacySettings())
  assert.deepEqual(
    privacySettingsFromUser({
      friendsVisibility: 'friends',
      showFriendsCount: false,
      companionsVisibility: 'none',
      showInCompanions: false
    }),
    {
      friendsVisibility: 'friends',
      showFriendsCount: false,
      companionsVisibility: 'none',
      showInCompanions: false
    }
  )
  assert.equal(privacySettingsFromUser({ friendsVisibility: 'мусор' }).friendsVisibility, 'all')
  assert.equal(isShownInCompanions({ showInCompanions: false }), false)
  assert.equal(isShownInCompanions({}), true)
  assert.equal(isFriendPrivacy('friends'), true)
  assert.equal(isFriendPrivacy('public'), false)

  assert.deepEqual(parseFriendsPrivacyInput({ friendsVisibility: 'none' }), {
    ok: true,
    patch: { friendsVisibility: 'none' }
  })
  assert.equal(parseFriendsPrivacyInput({ friendsVisibility: 'public' }).status, 'bad-privacy')
  assert.equal(parseFriendsPrivacyInput({ companionsVisibility: 'x' }).status, 'bad-privacy')
  assert.equal(parseFriendsPrivacyInput({ showFriendsCount: 'yes' }).status, 'bad-toggle')
  assert.equal(parseFriendsPrivacyInput({ showInCompanions: 1 }).status, 'bad-toggle')
})
