import { defineEventHandler, getQuery } from 'h3'
import { adminViewStats } from '../../utils/admin'
import { requireAdmin } from '../../utils/adminApi'
import { readViewRange } from '../../utils/widgets'

// Показы по клиентам и дням за период — основа счёта. widgetId в адресе
// ограничивает отчёт одним виджетом
export default defineEventHandler(async (event) => {
  const { error } = await requireAdmin(event)

  if (error) return error

  const query = getQuery(event)
  const { from, to } = readViewRange(query)
  const widgetId = String(query.widgetId ?? '').trim()

  return { ok: true, ...adminViewStats({ from, to, widgetId: widgetId || undefined }) }
})
