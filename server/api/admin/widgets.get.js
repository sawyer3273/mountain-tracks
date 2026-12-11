import { defineEventHandler } from 'h3'
import { listAdminWidgets } from '../../utils/admin'
import { requireAdmin } from '../../utils/adminApi'

// Все виджеты всех клиентов: домены, активность, показы за всё время.
// По этому списку видно, кто кого встраивает и не пора ли продлить план
export default defineEventHandler(async (event) => {
  const { error } = await requireAdmin(event)

  if (error) return error

  return { ok: true, widgets: listAdminWidgets() }
})
