import { defineEventHandler, getQuery, getRouterParam, sendStream, setHeader } from 'h3'
import { readWidgetKey } from '#shared/utils/widgetKeys'
import { fail } from '../../../../utils/apiResponse'
import { embedPhotoAllowed, embedPhotoObject, findEmbedPhoto } from '../../../../utils/embedPhotos'
import { EMBED_PHOTO_VARIANTS, embedSecret, verifyEmbedPhotoSignature } from '../../../../utils/embedSign'
import { getObject, StorageError } from '../../../../utils/s3'
import { canCreateWidgets, findActiveWidgetByKey } from '../../../../utils/widgets'

// Подписанная копия фото для виджета. Оригиналов здесь нет: только превью
// и версия до 1600 px, и только по подписи, которую выдал /api/embed/track.
// Ключ виджета в подписи — ссылка не работает с другим ключом, срок жизни
// ограничен, так что скопированная ссылка скоро протухнет
export default defineEventHandler(async (event) => {
  const variant = String(getRouterParam(event, 'variant') ?? '')

  if (!EMBED_PHOTO_VARIANTS.includes(variant)) return fail(event, 404, 'Фото не найдено')

  const query = getQuery(event)
  const key = readWidgetKey(query.k)

  if (!key) return fail(event, 403, 'Ссылка на фото недействительна')

  // Виджет должен быть жив и оплачен: после отключения клиента подписанные
  // ссылки перестают работать, не дожидаясь конца срока
  const found = findActiveWidgetByKey(key)

  if (!found || !canCreateWidgets(found.owner)) return fail(event, 403, 'Ссылка на фото недействительна')

  const photoId = String(getRouterParam(event, 'id') ?? '')
  const valid = verifyEmbedPhotoSignature(embedSecret(), {
    key,
    photoId,
    variant,
    exp: query.e,
    signature: query.s
  })

  if (!valid) return fail(event, 403, 'Ссылка на фото недействительна')

  const photo = findEmbedPhoto(photoId)

  if (!photo || !embedPhotoAllowed(found.widget.userId, photo)) return fail(event, 404, 'Фото не найдено')

  const object = embedPhotoObject(photo, variant)

  try {
    const file = await getObject(object.objectKey)

    setHeader(event, 'content-type', object.contentType)
    // Кеш разрешаем общий: файл неизменяем, а адрес сам протухает
    setHeader(event, 'cache-control', 'public, max-age=3600')
    setHeader(event, 'x-robots-tag', 'noindex')

    if (file.contentLength) setHeader(event, 'content-length', file.contentLength)
    if (file.etag) setHeader(event, 'etag', file.etag)

    return sendStream(event, file.body)
  } catch (error) {
    if (error instanceof StorageError) return fail(event, error.statusCode, error.message)

    throw error
  }
})
