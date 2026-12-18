import { defineEventHandler, getRouterParam, sendStream, setHeader } from 'h3'
import { AVATAR_SIZES } from '#shared/utils/publicProfile'
import { fail } from '../../../../utils/apiResponse'
import { profileAccess, findUserByIdentifier } from '../../../../utils/profile'
import { getObject, StorageError } from '../../../../utils/s3'
import { getSessionUser } from '../../../../utils/session'

// Аватар из приватного S3: три размера WebP. Доступ подчиняется приватности
// профиля — у скрытого профиля аватар чужим не отдаём
export default defineEventHandler(async (event) => {
  const size = Number(getRouterParam(event, 'size'))
  if (!AVATAR_SIZES.includes(size)) return fail(event, 404, 'Аватар не найден')

  const target = findUserByIdentifier(getRouterParam(event, 'id'))
  if (!target) return fail(event, 404, 'Пользователь не найден')

  const viewer = await getSessionUser(event)
  const access = profileAccess(target, viewer)
  if (!access.allowed) {
    return access.reason === 'hidden'
      ? fail(event, 403, 'Профиль скрыт')
      : fail(event, 403, 'Профиль доступен только вошедшим')
  }

  if (!target.avatarKey) return fail(event, 404, 'Аватар не установлен')

  try {
    const object = await getObject(`${target.avatarKey}-${size}.webp`)

    setHeader(event, 'content-type', 'image/webp')
    setHeader(event, 'cache-control', 'private, max-age=86400')
    if (object.contentLength) setHeader(event, 'content-length', object.contentLength)
    if (object.etag) setHeader(event, 'etag', object.etag)

    return sendStream(event, object.body)
  } catch (error) {
    if (error instanceof StorageError) return fail(event, error.statusCode, error.message)
    throw error
  }
})
