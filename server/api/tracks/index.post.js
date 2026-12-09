import { defineEventHandler, getHeader, readBody, setResponseStatus } from 'h3'
import { profileWeightKg } from '#shared/utils/profile'
import { DATE_SOURCE_MANUAL, discoverStartDate, trackDateIso } from '#shared/utils/trackDate'
import { fail } from '../../utils/apiResponse'
import { attachPhotosToTrack } from '../../utils/photoLinking'
import { getSessionUser } from '../../utils/session'
import { computeTrackMetrics } from '../../utils/trackMetrics'
import { MAX_GPX_BYTES, save } from '../../utils/trackStorage'

// JSON-обёртка вокруг GPX добавляет немного служебных байт — даём запас на них,
// а размер самого GPX ниже проверяем точно
const MAX_REQUEST_BYTES = MAX_GPX_BYTES + 64 * 1024
const MAX_GPX_MB = MAX_GPX_BYTES / (1024 * 1024)
const TOO_BIG_MESSAGE = `Файл трека больше ${MAX_GPX_MB} МБ`
const BAD_DATE_MESSAGE = 'Некорректная дата похода: не раньше 2000 года и не позже завтрашнего дня'

// Дата похода: сначала та, что нашлась в GPX (время первой точки, затем <metadata>),
// иначе дата загрузки. Если в форме дату поправили, приходит startedAt — она главнее,
// а источник становится "manual"
function resolveDate(gpx, value) {
  const discovered = discoverStartDate(gpx)

  if (value === undefined || value === null || value === '') return discovered

  const startedAt = trackDateIso(value)
  if (!startedAt) return null

  // Дату не меняли — источник остаётся тем, откуда она взялась
  if (startedAt === discovered.startedAt) return discovered

  return { startedAt, dateSource: DATE_SOURCE_MANUAL }
}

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

  const date = resolveDate(gpx, body?.startedAt)
  if (!date) return fail(event, 400, BAD_DATE_MESSAGE)

  // Дистанцию, набор высоты, время в движении и калории считает сервер по GPX:
  // длин, присланных клиентом, не доверяем
  const metrics = computeTrackMetrics(gpx, profileWeightKg(user.weightKg))
  const track = await save(user.id, { name: body?.name, gpx, metrics, date })

  // Фото, загруженные раньше трека и лежащие рядом с его линией, привязываем
  // к новому треку: сначала фото ждут трек, потом трек «подбирает» их
  try {
    await attachPhotosToTrack(user.id, track.id)
  } catch (error) {
    // Трек уже сохранён: сбой привязки не должен отменять загрузку
    console.error(
      '[photos] Не удалось привязать фото к новому треку:',
      error instanceof Error ? error.message : String(error)
    )
  }

  setResponseStatus(event, 201)

  return { track }
})
