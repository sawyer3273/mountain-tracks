import { and, eq } from 'drizzle-orm'
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { db, photos, tracks as tracksTable } from '../../utils/db'
import { assignPhoto } from '../../utils/photoLinking'
import {
  dissolveGroupIfSmall,
  findPhoto,
  groupMemberRows,
  PHOTO_LIMITS,
  photoSettings,
  publicPhoto,
  recalculateGroup
} from '../../utils/photos'
import { getSessionUser } from '../../utils/session'

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key)

// Ручные действия с фото: подпись, своё место на карте (lat/lng), ручная привязка
// к треку или отвязка, возврат к автопривязке (autoTrack). При изменении положения
// автопривязка повторяется — если трек не выбран вручную
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const photo = findPhoto(user.id, getRouterParam(event, 'id'))
  if (!photo) return fail(event, 404, 'Фото не найдено')

  const body = await readBody(event).catch(() => null)
  if (!body || typeof body !== 'object') return fail(event, 400, 'Пустой запрос')

  const patch = {}
  let manualTrackId
  let autoTrack = false

  if (hasOwn(body, 'caption')) {
    if (body.caption !== null && typeof body.caption !== 'string') {
      return fail(event, 400, 'Подпись должна быть строкой')
    }

    const caption = typeof body.caption === 'string' ? body.caption.trim() : ''

    patch.caption = caption ? caption.slice(0, PHOTO_LIMITS.maxCaptionLength) : null
  }

  // Положение меняет только сам пользователь: координаты проверяем по диапазону
  const hasPosition = hasOwn(body, 'lat') || hasOwn(body, 'lng')

  if (hasPosition) {
    const lat = Number(body.lat)
    const lng = Number(body.lng)

    if (!Number.isFinite(lat) || lat < -90 || lat > 90) return fail(event, 400, 'Некорректная широта')
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      return fail(event, 400, 'Некорректная долгота')
    }

    patch.lat = lat
    patch.lng = lng
    patch.positionSource = 'manual'
  }

  if (hasOwn(body, 'trackId')) {
    if (body.trackId === null || body.trackId === '') {
      manualTrackId = null
    } else {
      const trackId = String(body.trackId)
      const track = db
        .select({ id: tracksTable.id })
        .from(tracksTable)
        .where(and(eq(tracksTable.id, trackId), eq(tracksTable.userId, user.id)))
        .get()

      if (!track) return fail(event, 404, 'Трек не найден')

      manualTrackId = trackId
      patch.trackId = trackId
      // У фото не может быть одновременно трек и группа
      patch.groupId = null
    }
  }

  // «Автоматически»: привязку снова выбирает сервер — ближайший трек, группа
  // соседей или «ждёт трек». Так из редактора фото можно вернуться к автопривязке
  // после ручного выбора, не переставляя место
  if (hasOwn(body, 'autoTrack')) {
    if (typeof body.autoTrack !== 'boolean') {
      return fail(event, 400, 'Флаг autoTrack должен быть boolean')
    }

    autoTrack = body.autoTrack
  }

  if (!Object.keys(patch).length && manualTrackId === undefined && !autoTrack) {
    return fail(event, 400, 'Нечего изменять')
  }

  if (manualTrackId === null) patch.trackId = null

  if (Object.keys(patch).length) {
    db.update(photos)
      .set(patch)
      .where(and(eq(photos.id, photo.id), eq(photos.userId, user.id)))
      .run()
  }

  // Фото перенесли в другой трек или отвязали: если оно было обложкой прежнего
  // трека, возвращаем автоматический выбор
  if (manualTrackId !== undefined && photo.trackId && photo.trackId !== manualTrackId) {
    db.update(tracksTable)
      .set({ coverPhotoId: null })
      .where(
        and(
          eq(tracksTable.id, photo.trackId),
          eq(tracksTable.userId, user.id),
          eq(tracksTable.coverPhotoId, photo.id)
        )
      )
      .run()
  }

  const settings = photoSettings()

  // Старая группа могла остаться без фото: пересчитываем или распускаем
  const previousGroupId = photo.groupId
  if (previousGroupId && previousGroupId !== patch.groupId) {
    if (groupMemberRows(previousGroupId).length >= settings.groupMinSize) {
      recalculateGroup(previousGroupId)
    } else {
      dissolveGroupIfSmall(previousGroupId, settings.groupMinSize)
    }
  }

  // Новое положение или «автоматически»: снова ищем ближайший трек или соседей для
  // группы. Ручной выбор трека автопривязка не перетирает — иначе фото вернулось бы
  // к ближайшему треку, хотя пользователь выбрал в редакторе другой
  if (manualTrackId === undefined && (hasPosition || autoTrack)) {
    await assignPhoto(user.id, photo.id)
  }

  const updated = findPhoto(user.id, photo.id)

  return { ok: true, photo: updated ? publicPhoto(updated) : null }
})
