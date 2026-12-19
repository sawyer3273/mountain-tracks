import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COMMENT_EDIT_WINDOW_MS,
  COMMENT_MAX_LENGTH,
  COMMENT_TARGET_PHOTO,
  COMMENT_TARGET_POINT,
  COMMENT_TARGET_TRACK,
  canDeleteComment,
  canPinComment,
  commentPointKey,
  commentTargetKey,
  commentTextSegments,
  commentTimeAgo,
  isCommentEditable,
  isCommentTarget,
  nearestCommentPoint,
  nearestTrackPoint,
  parseCommentPointKey,
  sanitizeCommentText,
  validateCommentText
} from '../shared/utils/comments.js'

test('текст комментария очищается от HTML, script и markdown-ссылок', () => {
  assert.equal(sanitizeCommentText('  Привет <b>мир</b>  '), 'Привет мир')
  assert.equal(
    sanitizeCommentText('<script>alert(1)</script>Как пройти?'),
    'Как пройти?'
  )
  assert.equal(
    sanitizeCommentText('<img src=x onerror="alert(1)">Брод тут?'),
    'Брод тут?'
  )
  assert.equal(
    sanitizeCommentText('Смотри [схему](https://example.com/map) у брода'),
    'Смотри схему (https://example.com/map) у брода'
  )
  assert.equal(sanitizeCommentText('<!-- скрыто -->текст'), 'текст')
  assert.equal(sanitizeCommentText('строка\u200b\u0000'), 'строка')
})

test('проверка длины комментария: 1..1000 символов после очистки', () => {
  assert.equal(validateCommentText('   ').ok, false)
  assert.equal(validateCommentText('<b></b>').ok, false)
  assert.equal(validateCommentText('a'.repeat(COMMENT_MAX_LENGTH)).ok, true)
  assert.equal(validateCommentText('a'.repeat(COMMENT_MAX_LENGTH + 1)).ok, false)
  const result = validateCommentText('  <i>где брод?</i> ')
  assert.equal(result.ok, true)
  assert.equal(result.text, 'где брод?')
})

test('ключ точки из координат и обратно разбирается', () => {
  const key = commentPointKey(43.1234567, 42.7654321)
  assert.equal(key, '43.12346,42.76543')
  assert.deepEqual(parseCommentPointKey(key), { lat: 43.12346, lon: 42.76543 })
  assert.equal(parseCommentPointKey('мусор'), null)
  assert.equal(parseCommentPointKey('95,42'), null)
  assert.equal(parseCommentPointKey('43.1,200'), null)
})

test('ключ цели для закрепления: трек, фото и точка', () => {
  assert.equal(
    commentTargetKey({ targetType: COMMENT_TARGET_PHOTO, photoId: 'p1' }),
    'photo:p1'
  )
  assert.equal(
    commentTargetKey({ targetType: COMMENT_TARGET_POINT, lat: 43.5, lon: 42.25 }),
    'point:43.5,42.25'
  )
  assert.equal(commentTargetKey({ targetType: COMMENT_TARGET_TRACK }), 'track')
  assert.equal(commentTargetKey({ targetType: 'unknown' }), '')
  assert.equal(isCommentTarget(COMMENT_TARGET_TRACK), true)
  assert.equal(isCommentTarget('unknown'), false)
})

test('редактировать можно 15 минут, потом только удалить', () => {
  const now = Date.parse('2026-08-10T12:00:00.000Z')
  const comment = {
    authorId: 'u1',
    createdAt: new Date(now - 14 * 60 * 1000).toISOString(),
    deletedAt: null
  }

  assert.equal(isCommentEditable(comment, 'u1', now), true)
  assert.equal(isCommentEditable(comment, 'u2', now), false)
  assert.equal(
    isCommentEditable(
      { ...comment, createdAt: new Date(now - COMMENT_EDIT_WINDOW_MS - 1).toISOString() },
      'u1',
      now
    ),
    false
  )
  assert.equal(isCommentEditable({ ...comment, deletedAt: '2026-08-10T11:59:00.000Z' }, 'u1', now), false)
})

test('удаление и закрепление: права автора, владельца трека и админа', () => {
  const comment = { authorId: 'author', parentId: null, deletedAt: null }
  const owner = { id: 'owner' }
  const admin = { id: 'admin', isAdmin: true }
  const stranger = { id: 'stranger' }

  assert.equal(canDeleteComment(comment, { id: 'author' }, 'owner'), true)
  assert.equal(canDeleteComment(comment, owner, 'owner'), true)
  assert.equal(canDeleteComment(comment, admin, 'owner'), true)
  assert.equal(canDeleteComment(comment, stranger, 'owner'), false)
  assert.equal(canDeleteComment(comment, null, 'owner'), false)

  assert.equal(canPinComment(comment, owner, 'owner'), true)
  assert.equal(canPinComment(comment, { id: 'author' }, 'owner'), false)
  assert.equal(canPinComment({ ...comment, parentId: 'root' }, owner, 'owner'), false)
  assert.equal(
    canPinComment({ ...comment, deletedAt: '2026-08-10T12:00:00.000Z' }, owner, 'owner'),
    false
  )
})

test('«N минут назад» и русские склонения', () => {
  const now = Date.parse('2026-08-10T12:00:00.000Z')
  const ago = (minutes) => new Date(now - minutes * 60 * 1000).toISOString()

  assert.equal(commentTimeAgo(ago(0), now), 'только что')
  assert.equal(commentTimeAgo(ago(1), now), '1 минуту назад')
  assert.equal(commentTimeAgo(ago(5), now), '5 минут назад')
  assert.equal(commentTimeAgo(ago(21), now), '21 минуту назад')
  assert.equal(commentTimeAgo(ago(60), now), '1 час назад')
  assert.equal(commentTimeAgo(ago(60 * 24 * 2), now), '2 дня назад')
})

test('ссылки в тексте становятся сегментами только для http(s)', () => {
  const segments = commentTextSegments(
    'Схема: https://example.com/a?b=1, а ещё http://tests.ru/x.'
  )

  assert.deepEqual(segments, [
    { type: 'text', text: 'Схема: ' },
    { type: 'link', text: 'https://example.com/a?b=1', href: 'https://example.com/a?b=1' },
    { type: 'text', text: ', а ещё ' },
    { type: 'link', text: 'http://tests.ru/x', href: 'http://tests.ru/x' },
    { type: 'text', text: '.' }
  ])
  assert.deepEqual(commentTextSegments('javascript:alert(1)'), [
    { type: 'text', text: 'javascript:alert(1)' }
  ])
})

test('ближайшая точка на линии трека и привязка к существующей ветке', () => {
  // Простой отрезок вдоль одной долготы: 0.001° по широте ≈ 111 м
  const segments = [[[42.0, 43.0], [42.0, 43.001]]]
  const point = nearestTrackPoint(segments, 43.0004, 42.0002)

  assert.ok(point)
  assert.ok(Math.abs(point.lat - 43.0004) < 1e-4)
  assert.ok(Math.abs(point.lon - 42.0) < 1e-5)
  assert.ok(point.distanceM > 35 && point.distanceM < 50)

  const snapped = nearestCommentPoint(
    [{ pointKey: 'a', lat: 43.0004, lon: 42.0, count: 2 }],
    43.00045,
    42.0
  )

  assert.ok(snapped)
  assert.equal(snapped.pointKey, 'a')
  assert.equal(nearestCommentPoint([{ lat: 44, lon: 42 }], 43, 42), null)
})
