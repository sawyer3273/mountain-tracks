import { defineEventHandler, getQuery } from 'h3'
import { fail } from '../../utils/apiResponse'
import { attachPhotosToTrack } from '../../utils/photoLinking'
import { getSessionUser, toPublicUser } from '../../utils/session'
import { overview as listOverview, withTrackOwner } from '../../utils/trackStorage'
import { findUserById } from '../../utils/db'

// Обзор треков для режима «все треки в 3D»: метаданные плюс упрощённая линия и bbox.
// Полные точки не отдаём — их докачивает /api/tracks/:id/points, когда трек выбран.
// С ?user=<id> отдаём треки выбранного пользователя: в 3D видно то же, что и на карте,
// где чужой пользователь показан вместо своих треков. Чужой обзор открыт и без входа —
// треки можно смотреть, не авторизуясь; свой — только по сессии
export default defineEventHandler(async (event) => {
  const userParam = getQuery(event).user

  if (!userParam) {
    const viewer = await getSessionUser(event)
    if (!viewer) return fail(event, 401, 'Требуется вход')

    // Своей обзорной выдаче заодно досчитываем геометрию старых треков, а появление
    // линии — повод привязать к треку фото, которые её ждали
    return {
      tracks: await listOverview(viewer.id, {
        onGeometryRebuilt: (trackId) => attachPhotosToTrack(viewer.id, trackId)
      })
    }
  }

  const owner = await findUserById(typeof userParam === 'string' ? userParam : '')
  if (!owner) return fail(event, 404, 'Пользователь не найден')

  const tracks = await listOverview(owner.id)

  return { user: toPublicUser(owner), tracks: withTrackOwner(tracks, owner) }
})

