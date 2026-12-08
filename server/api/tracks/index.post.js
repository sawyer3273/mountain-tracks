import { defineEventHandler, getHeader, readBody, setResponseStatus } from 'h3'
import { profileWeightKg } from '#shared/utils/profile'
import { fail } from '../../utils/apiResponse'
import { getSessionUser } from '../../utils/session'
import { computeTrackMetrics } from '../../utils/trackMetrics'
import { MAX_GPX_BYTES, save } from '../../utils/trackStorage'

// JSON-обёртка вокруг GPX добавляет немного служебных байт — даём запас на них,
// а размер самого GPX ниже проверяем точно
const MAX_REQUEST_BYTES = MAX_GPX_BYTES + 64 * 1024
const MAX_GPX_MB = MAX_GPX_BYTES / (1024 * 1024)
const TOO_BIG_MESSAGE = `Файл трека больше ${MAX_GPX_MB} МБ`

export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  // Отсекаем слишком большой запрос до чтения тела в память
  const contentLength = Number(getHeader(event, 'content-length') ?? 0)
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return fail(event, 413, TOO_BIG_MESSAGE)
  }

  const body = await readBody(event).catch(() => null)
  const gpx = typeof body?.gpx === 'string' ? body.gpx : ''
  const size = Buffer.byteLength(gpx, 'utf8')

  if (!size) return fail(event, 400, 'Пришлите GPX-файл в поле gpx')
  if (size > MAX_GPX_BYTES) return fail(event, 413, TOO_BIG_MESSAGE)
  if (!/<gpx[\s>]/i.test(gpx)) return fail(event, 400, 'Файл не похож на GPX')

  // Дистанцию, набор высоты, время в движении и калории считает сервер по GPX:
  // длины, присланной клиентом, не доверяем
  const metrics = computeTrackMetrics(gpx, profileWeightKg(user.weightKg))
  const track = await save(user.id, { name: body?.name, gpx, metrics })

  setResponseStatus(event, 201)

  return { track }
})
