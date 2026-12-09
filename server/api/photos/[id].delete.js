import { defineEventHandler, getRouterParam } from 'h3'
import { fail } from '../../utils/apiResponse'
import {
  deletePhotoRow,
  dissolveGroupIfSmall,
  findPhoto,
  groupMemberRows,
  photoSettings,
  recalculateGroup
} from '../../utils/photos'
import { deleteObjectsQuietly } from '../../utils/s3'
import { getSessionUser } from '../../utils/session'

// Удаление фото: объекты из S3 (ошибка удаления не отменяет удаление записи —
// иначе фото осталось бы в списке навсегда), затем строка в базе и пересчёт группы
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const photo = findPhoto(user.id, getRouterParam(event, 'id'))
  if (!photo) return fail(event, 404, 'Фото не найдено')

  await deleteObjectsQuietly([photo.photoKey, photo.thumbKey])
  deletePhotoRow(user.id, photo.id)

  if (photo.groupId) {
    const settings = photoSettings()

    if (groupMemberRows(photo.groupId).length >= settings.groupMinSize) {
      recalculateGroup(photo.groupId)
    } else {
      dissolveGroupIfSmall(photo.groupId, settings.groupMinSize)
    }
  }

  return { ok: true, id: photo.id }
})
