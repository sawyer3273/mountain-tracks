import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { findUserById } from '../../../../utils/db'
import { photoPayload } from '../../../../utils/photos'
import { profilePhotos, publicTracksOf } from '../../../../utils/profileData'
import { resolveProfileContext } from '../../../../utils/profileRequest'
import { toPublicUser } from '../../../../utils/session'

// Фото пользователя. Для публичного профиля (/api/users/:username/photos?cursor=) —
// только снимки из public-треков с курсором. Старый контракт карты (/api/users/:id/photos)
// отдаёт фото и группы, но чужим не показывает снимки приватных треков.
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'id')
  const query = getQuery(event)
  const context = await resolveProfileContext(event, slug, { legacy: true })
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const { target, access } = context
  const isOwner = Boolean(access?.isOwner)
  const isId = Boolean(findUserById(slug))
  const profileMode = Boolean(query.profile) || Boolean(query.cursor) || !isId

  if (profileMode) {
    return profilePhotos(target, { cursor: query.cursor })
  }

  const payload = photoPayload(target.id)
  if (isOwner) return { user: toPublicUser(target), ...payload }

  const publicIds = new Set(publicTracksOf(target).map((track) => track.id))

  return {
    user: toPublicUser(target),
    ...payload,
    photos: payload.photos.filter((photo) => !photo.trackId || publicIds.has(photo.trackId))
  }
})
