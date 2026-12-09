import { and, eq } from 'drizzle-orm'
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { fail } from '../../utils/apiResponse'
import { db, photoGroups } from '../../utils/db'
import {
  findGroup,
  groupMemberRows,
  PHOTO_LIMITS,
  publicGroup
} from '../../utils/photos'
import { getSessionUser } from '../../utils/session'

// Переименование группы фото. Пустое имя не принимаем: по названию группа
// отличается от соседних в списке
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''

  if (!name) return fail(event, 400, 'Укажите название группы')

  const group = findGroup(user.id, getRouterParam(event, 'id'))
  if (!group) return fail(event, 404, 'Группа не найдена')

  db.update(photoGroups)
    .set({ name: name.slice(0, PHOTO_LIMITS.maxGroupNameLength), updatedAt: new Date().toISOString() })
    .where(and(eq(photoGroups.id, group.id), eq(photoGroups.userId, user.id)))
    .run()

  const updated = findGroup(user.id, group.id)
  const members = groupMemberRows(group.id)

  return {
    ok: true,
    group: updated ? publicGroup(updated, members.length, members[0]?.id ?? null) : null
  }
})
