import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AVATAR_SIZES,
  BIO_MAX_LENGTH,
  PROFILE_LINKS_MAX,
  avatarVariantSize,
  isProfileVisibility,
  normalizeBio,
  normalizeDisplayName,
  normalizeProfileLink,
  normalizeProfileVisibility,
  normalizeRegion,
  normalizeUsername,
  parseProfileLinks,
  usernameBaseFromLogin,
  validateUsername,
  visibilityBlocks
} from '../shared/utils/publicProfile.js'

test('username: формат, резерв и нормализация', () => {
  assert.equal(validateUsername('alice'), '')
  assert.equal(validateUsername('ab'), 'Username: от 3 до 24 символов')
  assert.equal(validateUsername('a'.repeat(25)), 'Username: от 3 до 24 символов')
  assert.equal(validateUsername('has.dot'), 'Username: латиница, цифры, дефис и подчёркивание')
  assert.equal(validateUsername('  Admin  '), 'Этот username зарезервирован')
  assert.equal(normalizeUsername('  Alice_1 '), 'alice_1')
})

test('username из старого логина приводится к допустимому виду', () => {
  assert.equal(usernameBaseFromLogin('Ivan.Petrov'), 'ivan-petrov')
  assert.equal(usernameBaseFromLogin('admin'), 'admin-user')
  assert.equal(usernameBaseFromLogin('x'), 'x-user')
  assert.equal(usernameBaseFromLogin('Иван'), 'user')
  const long = usernameBaseFromLogin('a'.repeat(40))
  assert.equal(long.length, 24)
  assert.equal(validateUsername(long), '')
})

test('длины полей обрезаются и не превышают лимиты', () => {
  assert.equal(normalizeBio('  ' + 'x'.repeat(400)).length, BIO_MAX_LENGTH)
  assert.equal(normalizeRegion('  Кавказ  '), 'Кавказ')
  assert.equal(normalizeDisplayName('a'.repeat(100)).length, 80)
})

test('ссылки профиля: только безопасные схемы и дедупликация', () => {
  assert.deepEqual(normalizeProfileLink({ kind: 'telegram', url: '@trek' }), {
    kind: 'telegram',
    url: 'https://t.me/trek'
  })
  assert.deepEqual(normalizeProfileLink({ kind: 'vk', url: 'id1' }), {
    kind: 'vk',
    url: 'https://vk.com/id1'
  })
  assert.deepEqual(normalizeProfileLink({ kind: 'instagram', url: '@trek.ru' }), {
    kind: 'instagram',
    url: 'https://instagram.com/trek.ru'
  })
  assert.equal(normalizeProfileLink({ kind: 'website', url: 'example.com' }), null)
  assert.equal(normalizeProfileLink({ kind: 'website', url: 'javascript:alert(1)' }), null)
  assert.equal(normalizeProfileLink({ kind: 'website', url: 'https://user:pass@example.com' }), null)
  assert.equal(normalizeProfileLink({ kind: 'website', url: 'https://example.com/a' })?.url, 'https://example.com/a')

  const links = parseProfileLinks(
    JSON.stringify([
      { kind: 'website', url: 'https://example.com' },
      { kind: 'website', url: 'https://example.com' },
      { kind: 'telegram', url: '@a' },
      { kind: 'vk', url: 'b' },
      { kind: 'website', url: 'https://four.example' }
    ])
  )
  assert.equal(links.length, PROFILE_LINKS_MAX)
  assert.equal(new Set(links.map((link) => link.url)).size, PROFILE_LINKS_MAX)
  assert.deepEqual(parseProfileLinks('не json'), [])
})

test('размер варианта аватара округляется до поддерживаемого', () => {
  assert.equal(avatarVariantSize(96), 256)
  assert.equal(avatarVariantSize(64), 64)
  assert.equal(avatarVariantSize(256), 256)
  assert.equal(avatarVariantSize(512), 512)
  assert.equal(avatarVariantSize(1024), 512)
  assert.equal(avatarVariantSize('bad'), 64)
  assert.equal(AVATAR_SIZES.includes(avatarVariantSize(96)), true)
})

test('приватность профиля: значения и блоки', () => {
  assert.equal(isProfileVisibility('members'), true)
  assert.equal(isProfileVisibility('secret'), false)
  assert.equal(normalizeProfileVisibility('secret'), 'public')
  assert.deepEqual(visibilityBlocks('hidden'), { anyone: false, members: false, hidden: true })
  assert.deepEqual(visibilityBlocks('members'), { anyone: false, members: true, hidden: false })
  assert.deepEqual(visibilityBlocks('unknown'), { anyone: true, members: false, hidden: false })
})
