import { defineEventHandler, getRouterParam, sendStream, setHeader } from 'h3'
import { fail } from '../../../utils/apiResponse'
import { findPhoto } from '../../../utils/photos'
import { getObject, StorageError } from '../../../utils/s3'
import { getSessionUser } from '../../../utils/session'

// Отдача фото из приватного бакета: только владельцу, потоком, без публичных ссылок.
// variant: large — версия до 1600 px (JPEG), thumb — превью 400 px (WebP)
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const variant = getRouterParam(event, 'variant')
  if (variant !== 'large' && variant !== 'thumb') return fail(event, 404, 'Фото не найдено')

  // Выборка с условием по userId: чужое фото недоступно даже по прямому id
  const photo = findPhoto(user.id, getRouterParam(event, 'id'))
  if (!photo) return fail(event, 404, 'Фото не найдено')

  try {
    const object = await getObject(variant === 'thumb' ? photo.thumbKey : photo.photoKey)

    setHeader(event, 'content-type', variant === 'thumb' ? 'image/webp' : 'image/jpeg')
    // Кеш только приватный: браузер может хранить файл сутки, общие прокси — нет
    setHeader(event, 'cache-control', 'private, max-age=86400')

    if (object.contentLength) setHeader(event, 'content-length', object.contentLength)
    if (object.etag) setHeader(event, 'etag', object.etag)

    return sendStream(event, object.body)
  } catch (error) {
    if (error instanceof StorageError) return fail(event, error.statusCode, error.message)

    throw error
  }
})
