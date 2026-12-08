// Дата похода: у трека она своя, а не «когда файл загрузили». Модуль общий для
// сервера и клиента (Nuxt подхватывает shared/): форма загрузки показывает ту же
// дату, которую запишет сервер, и проверяет её теми же правилами.

// Откуда взялась дата трека
export const DATE_SOURCE_GPX = 'gpx'
export const DATE_SOURCE_METADATA = 'metadata'
export const DATE_SOURCE_UPLOAD = 'upload'
export const DATE_SOURCE_MANUAL = 'manual'
export const DATE_SOURCES = [
  DATE_SOURCE_GPX,
  DATE_SOURCE_METADATA,
  DATE_SOURCE_UPLOAD,
  DATE_SOURCE_MANUAL
]

// Границы разумной даты: трек не мог начаться раньше 2000 года, а из будущего
// допускаем только завтрашний день — часовые пояса и часы без синхронизации
export const MIN_TRACK_DATE_ISO = '2000-01-01T00:00:00.000Z'
export const FUTURE_TOLERANCE_MS = 24 * 60 * 60 * 1000

const MIN_TRACK_DATE_MS = Date.parse(MIN_TRACK_DATE_ISO)
// Значение для <input type="date" min="...">
export const MIN_DATE_INPUT = MIN_TRACK_DATE_ISO.slice(0, 10)

// Точка трека или маршрута в том же виде, что и в server/utils/gpxPoints.js:
// <trkpt .../> , <trkpt ...>...</trkpt> , <rtept ...>
const POINT_TIME_RE = /<(?:trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:trkpt|rtept)\s*>)/gi
const TIME_RE = /<time[^>]*>\s*([^<]+?)\s*<\/time\s*>/i
// <metadata><time>: время создания файла — запасной вариант, если в точках времени нет
const METADATA_RE = /<metadata\b[^>]*>([\s\S]*?)<\/metadata\s*>/i

export function isTrackDateSource(value) {
  return DATE_SOURCES.includes(value)
}

// Дата в миллисекундах или null, если это не дата либо она вне допустимых границ
export function trackDateMs(value, now = Date.now()) {
  const ms =
    value instanceof Date
      ? value.getTime()
      : typeof value === 'number'
        ? value
        : Date.parse(String(value ?? ''))

  if (!Number.isFinite(ms)) return null
  if (ms < MIN_TRACK_DATE_MS) return null
  // Дата из будущего — почти всегда ошибка в файле или в часах устройства
  if (ms > now + FUTURE_TOLERANCE_MS) return null

  return ms
}

// ISO-строка в UTC — так дата и лежит в метаданных трека
export function trackDateIso(value, now = Date.now()) {
  const ms = trackDateMs(value, now)

  return ms === null ? null : new Date(ms).toISOString()
}

// Время первой точки трека. Точки без <time> пропускаем: если время заполнено
// частично, дата всё равно найдётся — по первой точке, где оно есть
function firstPointTime(gpx) {
  for (const match of String(gpx ?? '').matchAll(POINT_TIME_RE)) {
    const time = TIME_RE.exec(match[2] ?? '')

    if (time) return time[1]
  }

  return ''
}

function metadataTime(gpx) {
  const block = METADATA_RE.exec(String(gpx ?? ''))

  return block ? (TIME_RE.exec(block[1])?.[1] ?? '') : ''
}

// Дата начала трека: время первой точки, иначе <metadata><time>, иначе дата загрузки.
// Некорректное значение (раньше 2000 года или из будущего) — повод взять следующий
// источник, а не писать в метаданные мусор
export function discoverStartDate(gpx, now = Date.now()) {
  const fromGpx = trackDateIso(firstPointTime(gpx), now)
  if (fromGpx) return { startedAt: fromGpx, dateSource: DATE_SOURCE_GPX }

  const fromMetadata = trackDateIso(metadataTime(gpx), now)
  if (fromMetadata) return { startedAt: fromMetadata, dateSource: DATE_SOURCE_METADATA }

  return { startedAt: new Date(now).toISOString(), dateSource: DATE_SOURCE_UPLOAD }
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

// Значение для <input type="date">: календарная дата в часовом поясе пользователя.
// Пустая строка — дата неизвестна или некорректна
export function dateInputValue(value, now = Date.now()) {
  const ms = trackDateMs(value, now)
  if (ms === null) return ''

  const date = new Date(ms)

  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

// Самая поздняя дата, которую можно выбрать в форме: завтрашний день
export function maxDateInput(now = Date.now()) {
  return dateInputValue(now + FUTURE_TOLERANCE_MS, now)
}

// Выбранная в календаре дата → ISO. Полдень по местному времени: так выбранный
// день не «съедет» на соседний, если трек откроют в другом часовом поясе
export function isoFromDateInput(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim())
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day, 12, 0, 0, 0)

  // 31 февраля Date молча переносит на март — такие значения не принимаем
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }

  return date.toISOString()
}

// Дата трека для показа: своя дата похода, иначе дата записи (треки прошлой версии,
// где даты похода ещё не было), иначе null — тогда дату не показываем вовсе
export function trackDateOf(track) {
  const startedAt = trackDateIso(track?.startedAt)

  if (startedAt) {
    return {
      iso: startedAt,
      source: isTrackDateSource(track?.dateSource) ? track.dateSource : null
    }
  }

  const createdAt = trackDateIso(track?.createdAt)

  if (createdAt) return { iso: createdAt, source: DATE_SOURCE_UPLOAD }

  return null
}

// Ключ сортировки: дата похода в миллисекундах, у треков без даты — 0 (уйдут в конец)
export function trackDateMsOf(track) {
  const date = trackDateOf(track)

  return date ? Date.parse(date.iso) : 0
}

export function trackYearOf(track) {
  const date = trackDateOf(track)

  return date ? new Date(date.iso).getFullYear() : null
}

// Новые треки — первыми. При равных датах выше свежая запись, а треки без даты
// оказываются в конце списка
export function sortTracksByDate(tracks) {
  return [...tracks].sort((a, b) => {
    const diff = trackDateMsOf(b) - trackDateMsOf(a)
    if (diff) return diff

    return String(b?.createdAt ?? '').localeCompare(String(a?.createdAt ?? ''))
  })
}

// Группировка по году: «2026», «2025»…, треки без даты — в группу с year: null.
// Список уже отсортирован по дате, поэтому треки одного года идут подряд
export function groupTracksByYear(tracks) {
  const groups = []

  for (const track of tracks) {
    const year = trackYearOf(track)
    const key = year === null ? 'none' : String(year)
    const last = groups[groups.length - 1]

    if (last?.key === key) {
      last.tracks.push(track)
    } else {
      groups.push({ key, year, tracks: [track] })
    }
  }

  return groups
}

// Подпись даты: «14 августа 2026». Intl для ru-RU с dateStyle: 'long' добавляет «г.»,
// а в карточке трека он лишний — поэтому склеиваем части даты через пробел, отбрасывая
// служебные литералы Intl. Дату загрузки подписываем отдельно, чтобы её не приняли
// за дату похода
const TRACK_DATE_FORMAT = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' })

function longDateText(iso) {
  const parts = TRACK_DATE_FORMAT.formatToParts(new Date(iso))

  return parts
    .filter((part) => part.type !== 'literal')
    .map((part) => part.value)
    .join(' ')
}

export function formatTrackDate(track) {
  const date = trackDateOf(track)
  if (!date) return ''

  const text = longDateText(date.iso)

  return date.source === DATE_SOURCE_UPLOAD ? `${text} (дата загрузки)` : text
}
