import { eq } from 'drizzle-orm'
import { defineEventHandler } from 'h3'
import { fail } from '../../utils/apiResponse'
import { removeAvatarVariants } from '../../utils/avatar'
import { db, users } from '../../utils/db'
import { clearProfileCache } from '../../utils/profileData'
import { getSessionUser } from '../../utils/session'

// Удаление аватара: возвращаемся к сгенерированному аватару с инициалами
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const previousKey = user.avatarKey ?? null
  db.update(users).set({ avatarKey: null }).where(eq(users.id, user.id)).run()

  if (previousKey) await removeAvatarVariants(previousKey)
  clearProfileCache()

  return { ok: true }
})
