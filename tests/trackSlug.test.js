import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TRACK_SLUG_MAX_LENGTH,
  isReservedTrackSlug,
  normalizeTrackSlug,
  trackSlugBaseFromName,
  trackSlugCandidate,
  validateTrackSlug
} from '../shared/utils/trackSlug.js'

test('slug трека: транслитерация, регистр и разделители', () => {
  assert.equal(normalizeTrackSlug('Поход на Эльбрус'), 'pokhod-na-elbrus')
  assert.equal(normalizeTrackSlug('  КАВКАЗ / 2026! '), 'kavkaz-2026')
  assert.equal(normalizeTrackSlug('Щель, съезд, ёлка'), 'shchel-sezd-elka')
  assert.equal(normalizeTrackSlug('---'), '')
  assert.equal(normalizeTrackSlug(null), '')
})

test('slug трека: проверка формата и резерва', () => {
  assert.equal(validateTrackSlug('pokhod-na-elbrus'), '')
  assert.equal(validateTrackSlug('ab'), '')
  assert.notEqual(validateTrackSlug(''), '')
  assert.notEqual(validateTrackSlug('a'), '')
  assert.notEqual(validateTrackSlug('a'.repeat(TRACK_SLUG_MAX_LENGTH + 1)), '')
  assert.notEqual(validateTrackSlug('поход'), '')
  assert.notEqual(validateTrackSlug('pokhod--elbrus'), '')
  assert.notEqual(validateTrackSlug('-pokhod'), '')
  assert.equal(isReservedTrackSlug('admin'), true)
  assert.equal(isReservedTrackSlug('Админ'), true)
  assert.equal(isReservedTrackSlug('map'), true)
  assert.equal(isReservedTrackSlug('pokhod'), false)
  assert.notEqual(validateTrackSlug('map'), '')
  assert.notEqual(validateTrackSlug('admin'), '')
})

test('заготовка slug из названия обходит резерв и короткие имена', () => {
  assert.equal(trackSlugBaseFromName('Поход на Эльбрус'), 'pokhod-na-elbrus')
  assert.equal(trackSlugBaseFromName('admin'), 'pohod-admin')
  assert.equal(trackSlugBaseFromName(''), 'pohod')
  assert.equal(trackSlugBaseFromName('1'), 'pohod-1')
  const long = trackSlugBaseFromName('a'.repeat(120))
  assert.equal(long.length <= TRACK_SLUG_MAX_LENGTH, true)
  assert.equal(validateTrackSlug(long), '')
})

test('кандидат с суффиксом не выходит за максимум длины', () => {
  assert.equal(trackSlugCandidate('pohod', 1), 'pohod')
  assert.equal(trackSlugCandidate('pohod', 2), 'pohod-2')
  assert.equal(trackSlugCandidate('pohod', 10), 'pohod-10')
  const longBase = 'a'.repeat(TRACK_SLUG_MAX_LENGTH)
  const candidate = trackSlugCandidate(longBase, 12)
  assert.equal(candidate.length <= TRACK_SLUG_MAX_LENGTH, true)
  assert.equal(candidate.endsWith('-12'), true)
  assert.equal(validateTrackSlug(candidate), '')
})
