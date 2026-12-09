import { defineEventHandler } from 'h3'
import { fail } from '../../utils/apiResponse'
import { trackCandidatesByPhotoId } from '../../utils/photoLinking'
import { photoPayload } from '../../utils/photos'
import { getSessionUser } from '../../utils/session'

// Фото и группы текущего пользователя: страница «Фото» и маркеры на картах.
// Чужие фото не отдаём — выборка всегда по userId из сессии
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const payload = photoPayload(user.id)

  // Спорные снимки: к их месту подходит несколько треков (тропы идут рядом).
  // Страница «Фото» покажет у такого фото выбор трека вместо названия
  const candidates = await trackCandidatesByPhotoId(user.id, payload.photos)

  return {
    groups: payload.groups,
    photos: payload.photos.map((photo) => {
      const trackCandidates = candidates.get(photo.id)

      return trackCandidates ? { ...photo, trackCandidates } : photo
    })
  }
})
