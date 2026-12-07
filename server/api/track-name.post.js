import { defineEventHandler, readBody } from 'h3'
import { fail } from '../utils/apiResponse'
import { suggestTrackName } from '../utils/placeName'
import { getSessionUser } from '../utils/session'

// Координата из тела запроса: числа и диапазоны проверяем здесь, чтобы во внешние
// сервисы не уходили заведомо некорректные запросы
function readPoint(value) {
  const lat = Number(value?.lat)
  const lon = Number(value?.lon)

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null

  return { lat, lon }
}

export default defineEventHandler(async (event) => {
  // Название подбираем только при загрузке трека, а она требует входа
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const body = await readBody(event).catch(() => null)
  const start = readPoint(body?.start)
  const highest = readPoint(body?.highest)

  // Хотя бы одна точка нужна: по высшей ищем вершину, по старту — район.
  // В GPX без высот остаётся только старт, и это нормальный случай
  if (!start && !highest) {
    return fail(event, 400, 'Пришлите координаты точки старта или высшей точки')
  }

  // Имя файла и название из GPX нужны для запасных вариантов названия
  const { name, source, candidates } = await suggestTrackName({
    start,
    highest,
    fileName: typeof body?.fileName === 'string' ? body.fileName : '',
    gpxName: typeof body?.gpxName === 'string' ? body.gpxName : ''
  })

  // candidates — сырые ответы Nominatim: пригодятся при отладке подбора названия
  return { name, source, candidates }
})
