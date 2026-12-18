import { defineEventHandler, getRouterParam, sendStream, setHeader } from 'h3'
import { fail } from '../../../utils/apiResponse'
import { findVisiblePhoto } from '../../../utils/photos'
import { getObject, StorageError } from '../../../utils/s3'

// Отдача фото из приватного бакета: потоком, без публичных ссылок и без входа —
// снимки открыты всем, как и треки других пользователей: выбрав человека в блоке
// справа или открыв /map?user=<id>, его фото видно и гостю. Правка и удаление
// по-прежнему только у владельца (см. /api/photos/:id). variant: large — версия
// до 1600 px (JPEG), thumb — превью 400 px (WebP)
export default defineEventHandler(async (event) => {
  const variant = getRouterParam(event, 'variant')
  if (variant !== 'large' && variant !== 'thumb') return fail(event, 404, 'Фото не найдено')

  const photo = findVisiblePhoto(getRouterParam(event, 'id'))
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
