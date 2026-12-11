import { defineEventHandler } from 'h3'
import { listAdminUsers } from '../../utils/admin'
import { requireAdmin } from '../../utils/adminApi'

// Список пользователей для админки: тариф, срок, права, число треков и виджетов
export default defineEventHandler(async (event) => {
  const { user, error } = await requireAdmin(event)

  if (error) return error

  return { ok: true, admin: user.login, users: listAdminUsers() }
})
