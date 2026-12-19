import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { isTrackVisibility } from '#shared/utils/trackVisibility'
import { fail, failFromError } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import {
  updateCoverPhoto,
  updateDescription,
  updateName,
  updateSlug,
  updateVisibility
} from '../../utils/trackStorage'

// Правка своего трека из списка и с публичной страницы: название, видимость,
// описание, адрес и фото обложки. Меняется только строка в базе: GPX и метрики
// не трогаем
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  const id = getRouterParam(event, 'id')

  const rename = typeof body?.name === 'string'
  const show = typeof body?.visibility === 'string'
  const describe = body !== null && typeof body === 'object' && Object.hasOwn(body, 'description')
  const changeSlug = typeof body?.slug === 'string'
  const changeCover =
    body !== null && typeof body === 'object' && Object.hasOwn(body, 'coverPhotoId')

  if (!rename && !show && !describe && !changeSlug && !changeCover) {
    return fail(event, 400, 'Укажите название, описание, адрес, видимость или обложку трека')
  }

  // Пустое имя не принимаем: название есть у каждого трека, и по нему его ищут в списке
  if (rename && !body.name.trim()) return fail(event, 400, 'Укажите название трека')

  if (show && !isTrackVisibility(body.visibility)) {
    return fail(event, 400, 'Неизвестная видимость трека')
  }

  if (describe && body.description !== null && typeof body.description !== 'string') {
    return fail(event, 400, 'Описание должно быть текстом')
  }

  if (
    changeCover &&
    body.coverPhotoId !== null &&
    typeof body.coverPhotoId !== 'string'
  ) {
    return fail(event, 400, 'Фото обложки должно быть строкой или null')
  }

  let track = null

  if (rename) track = await updateName(user.id, id, body.name)
  if (changeSlug) track = await updateSlug(user.id, id, body.slug)
  if (describe) track = await updateDescription(user.id, id, body.description)
  if (show) track = await updateVisibility(user.id, id, body.visibility)
  if (changeCover) {
    try {
      track = await updateCoverPhoto(user.id, id, body.coverPhotoId)
    } catch (error) {
      return failFromError(event, error, 'Не удалось сохранить обложку трека')
    }
  }

  if (!track) return fail(event, 404, 'Трек не найден')

  return { ok: true, track }
})

