import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveCoverPhotoId } from '../shared/utils/trackCover.js'

test('обложка трека: выбранное фото, если оно есть среди снимков трека', () => {
  const photos = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

  assert.equal(resolveCoverPhotoId(photos, 'b'), 'b')
  assert.equal(resolveCoverPhotoId(photos, 'c'), 'c')
})

test('обложка трека: без выбора или с чужим id берётся первое фото', () => {
  const photos = [{ id: 'a' }, { id: 'b' }]

  assert.equal(resolveCoverPhotoId(photos), 'a')
  assert.equal(resolveCoverPhotoId(photos, ''), 'a')
  assert.equal(resolveCoverPhotoId(photos, null), 'a')
  assert.equal(resolveCoverPhotoId(photos, 'deleted-photo'), 'a')
})

test('обложка трека: без фото возвращается null', () => {
  assert.equal(resolveCoverPhotoId([]), null)
  assert.equal(resolveCoverPhotoId([], 'a'), null)
  assert.equal(resolveCoverPhotoId(null, 'a'), null)
  assert.equal(resolveCoverPhotoId([{ id: '' }], 'a'), null)
})
