import { eq } from 'drizzle-orm'
import { clearCompanionsCache } from './companionsCache'
import { db, userBlocks } from './db'

// Блокировка комментариев: запись в отдельной таблице user_blocks, существующую
// users не меняем. Админ ставит и снимает флаг в кабинете /admin, а сервер
// комментариев проверяет его перед созданием записи
export function isUserBlocked(userId) {
  if (!userId) return false

  return Boolean(db.select().from(userBlocks).where(eq(userBlocks.userId, String(userId))).get())
}

export function setUserBlocked(userId, blocked, blockedBy = null) {
  const id = String(userId ?? '')
  if (!id) return false

  if (!blocked) {
    db.delete(userBlocks).where(eq(userBlocks.userId, id)).run()
    clearCompanionsCache()

    return false
  }

  const now = new Date().toISOString()

  db.insert(userBlocks)
    .values({ userId: id, blockedBy, reason: null, createdAt: now })
    .onConflictDoUpdate({
      target: userBlocks.userId,
      set: { blockedBy, createdAt: now }
    })
    .run()
  clearCompanionsCache()

  return true
}
