// Подбор названия трека по координатам через Nominatim (OpenStreetMap).
// Порядок шагов:
//   A. reverse высшей точки с layer=natural&zoom=18 — вдруг там сразу вершина (natural=peak);
//   B. если A не дала вершину — search по слову «peak» в рамке ±0.03° вокруг высшей точки,
//      из ответа берём только вершины с названием и выбираем ближайшую (не дальше 3 км);
//   C. reverse точки старта с zoom=14 — район, посёлок или природная территория.
// Итог: «Вершина, район» → «Вершина» → «Район» → название из GPX → имя файла.
// Любая ошибка внешнего сервиса просто пропускает шаг: загрузка трека не ломается.
// Новых зависимостей нет: только встроенный fetch (Node 20+).

// Nominatim требует представляться на каждом запросе; контакт можно переопределить
// переменной окружения NOMINATIM_CONTACT (почта или ссылка на репозиторий).
// Буквы «контакт» кириллицей в заголовок не отправить: HTTP разрешает только latin-1,
// а undici на не-ASCII в заголовке бросает ошибку — поэтому слово английское
const CONTACT = process.env.NOMINATIM_CONTACT || 'https://github.com/sawyer3273/mountain-tracks'
const USER_AGENT = `mountain-tracks/1.0 (contact: ${CONTACT})`

const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org'
// Таймаут одного запроса (по условию задачи — 6 секунд)
const REQUEST_TIMEOUT_MS = 6000
// Публичный Nominatim разрешает не чаще одного запроса в секунду: держим 1100 мс
// между отправками, чтобы запас был и на округление таймеров
const MIN_REQUEST_INTERVAL_MS = 1100
// Вершина дальше этого расстояния от высшей точки трека — уже не «наша» гора
const PEAK_RADIUS_M = 3000
// Половина стороны рамки поиска в градусах (≈3.3 км по широте)
const VIEWBOX_DELTA = 0.03
// Название длиннее сервер всё равно обрежет (см. trackStorage), поэтому режем сразу
const TITLE_MAX_LENGTH = 120
// Кэш по округлённым координатам: 4 знака — примерно 11 м
const CACHE_PRECISION = 4
const CACHE_LIMIT = 500
const LOG_PREFIX = '[track-name]'

const EARTH_RADIUS_M = 6371008.8

// Кэш результатов по паре точек: название зависит и от вершины, и от района.
// Кэшируем только ответы карты — запасные варианты зависят от имени файла и GPX,
// поэтому по координатам их запоминать нельзя (иначе один файл «подарит» имя другому)
const titleCache = new Map()

// Все внешние запросы идут через одну очередь: Nominatim не любит частые обращения
let lastRequestAt = 0
let requestQueue = Promise.resolve()

function log(message) {
  console.log(`${LOG_PREFIX} ${message}`)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function toRadians(degrees) {
  return (degrees * Math.PI) / 180
}

// Расстояние между точками в метрах по формуле гаверсинусов
function distanceM(lat1, lon1, lat2, lon2) {
  const dLat = toRadians(lat2 - lat1)
  const dLon = toRadians(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)))
}

// Ждём своей очереди: следующий запрос уходит не раньше, чем через 1.1 с после старта
// предыдущего
function waitForTurn() {
  const turn = requestQueue.then(async () => {
    const wait = lastRequestAt + MIN_REQUEST_INTERVAL_MS - Date.now()

    if (wait > 0) await sleep(wait)

    lastRequestAt = Date.now()
  })

  // Ошибка одного запроса не должна ломать очередь для остальных
  requestQueue = turn.catch(() => undefined)

  return turn
}

// Кусок пути запроса для лога: без длинных параметров, но с понятным адресом
function shortUrl(url) {
  return url.replace(NOMINATIM_BASE, 'nominatim')
}

// GET с JSON-ответом. Повтор — не больше одного раза и только для ошибок, которые
// могут быть временными (сеть, таймаут, 5xx, 429). Любая проблема возвращает null:
// вызывающий шаг просто пропускается.
async function requestJson(url, label) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await waitForTurn()

    const startedAt = Date.now()

    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        // Таймаут считаем от старта самого запроса, а не от постановки в очередь
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      })
      const spent = Date.now() - startedAt

      if (!response.ok) {
        log(`${label}: ${response.status} за ${spent} мс (${shortUrl(url)})`)

        // 4xx кроме 429 повтором не лечится — шаг сразу считаем проваленным
        if (response.status < 500 && response.status !== 429) return null
        if (attempt === 2) return null

        continue
      }

      const data = await response.json().catch(() => null)
      log(`${label}: 200 за ${spent} мс (${shortUrl(url)})`)

      return data
    } catch (error) {
      const reason =
        error?.name === 'TimeoutError' ? `таймаут ${REQUEST_TIMEOUT_MS} мс` : error?.message
      log(`${label}: ошибка запроса — ${reason ?? 'неизвестно'} (попытка ${attempt})`)

      if (attempt === 2) return null
    }
  }

  return null
}

function firstFilled(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim().replace(/\s+/g, ' ')
  }

  return ''
}

// Название объекта: в jsonv2 это поле name, а переводы приходят в namedetails
function nameOf(place) {
  return firstFilled(place?.name, place?.namedetails?.name)
}

function coordinatesOf(place) {
  const lat = Number(place?.lat)
  const lon = Number(place?.lon)

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null

  return { lat, lon }
}

// В jsonv2 тип объекта лежит в type, в старом формате — в class; нам нужен natural=peak
function isPeak(place) {
  return place?.type === 'peak'
}

// Шаг A: reverse высшей точки. Вершина принимается, только если Nominatim вернул
// именно natural=peak и у объекта есть название
async function peakFromReverse(highest) {
  const url =
    `${NOMINATIM_BASE}/reverse?lat=${highest.lat}&lon=${highest.lon}` +
    '&format=jsonv2&layer=natural&zoom=18&accept-language=ru&addressdetails=1&namedetails=1'
  const data = await requestJson(url, 'A reverse высшей точки')

  if (!data) return { peak: null, raw: null }

  const raw = {
    name: nameOf(data),
    category: firstFilled(data.category, data.class),
    type: firstFilled(data.type),
    lat: firstFilled(String(data.lat ?? '')),
    lon: firstFilled(String(data.lon ?? ''))
  }

  if (!isPeak(data)) {
    log(`A: тип «${raw.category || '—'}/${raw.type || '—'}» — не вершина, идём в поиск`)
    return { peak: null, raw }
  }

  const point = coordinatesOf(data)
  const name = nameOf(data)

  if (!point || !name) {
    log('A: вершина без названия или координат — идём в поиск')
    return { peak: null, raw }
  }

  const meters = Math.round(distanceM(highest.lat, highest.lon, point.lat, point.lon))
  log(`A: выбрана вершина «${name}» (${meters} м)`)

  return { peak: { name, ...point, meters }, raw }
}

// Шаг B: поиск вершин в рамке вокруг высшей точки. Из ответа берём только type=peak
// с названием и оставляем ближайшую, если она не дальше PEAK_RADIUS_M
async function peakFromSearch(highest) {
  const { lat, lon } = highest
  const viewbox = [
    (lon - VIEWBOX_DELTA).toFixed(5),
    (lat + VIEWBOX_DELTA).toFixed(5),
    (lon + VIEWBOX_DELTA).toFixed(5),
    (lat - VIEWBOX_DELTA).toFixed(5)
  ].join(',')

  const url =
    `${NOMINATIM_BASE}/search?q=peak&format=jsonv2&bounded=1&viewbox=${viewbox}` +
    '&limit=10&accept-language=ru&namedetails=1'
  const data = await requestJson(url, 'B поиск вершин в рамке')

  if (!Array.isArray(data)) return { peak: null, candidates: [] }

  const candidates = []

  for (const place of data) {
    if (!isPeak(place)) continue

    const name = nameOf(place)
    const point = coordinatesOf(place)
    if (!name || !point) continue

    candidates.push({
      name,
      ...point,
      meters: Math.round(distanceM(lat, lon, point.lat, point.lon))
    })
  }

  candidates.sort((one, other) => one.meters - other.meters)

  const nearest = candidates.find((peak) => peak.meters < PEAK_RADIUS_M) ?? null

  if (nearest) {
    log(`B: вершин с названием ${candidates.length}, выбрана «${nearest.name}» (${nearest.meters} м)`)
  } else {
    log(`B: вершин с названием ${candidates.length}, ближе ${PEAK_RADIUS_M} м нет`)
  }

  return { peak: nearest, candidates }
}

// Административная привязка точки старта: порядок полей задан условием задачи
// (suburb → village → town → county → state), название самого объекта — в запасе
function areaNameOf(place) {
  const address = place?.address ?? {}

  return firstFilled(
    address.suburb,
    address.village,
    address.town,
    address.county,
    address.state,
    place?.name
  )
}

// Шаг C: район по точке старта трека. В долине административная привязка точнее,
// чем на самой вершине, поэтому район ищем именно там
async function areaFromReverse(start) {
  const url =
    `${NOMINATIM_BASE}/reverse?lat=${start.lat}&lon=${start.lon}` +
    '&format=jsonv2&zoom=14&accept-language=ru&addressdetails=1'
  const data = await requestJson(url, 'C reverse точки старта')

  if (!data) return { area: null, raw: null }

  const raw = {
    name: firstFilled(data.name),
    displayName: firstFilled(data.display_name),
    address: data.address ?? {}
  }
  const area = areaNameOf(data)

  if (!area) {
    log('C: в адресе нет района и названия — район не найден')
    return { area: null, raw }
  }

  log(`C: выбран район «${area}»`)

  return { area, raw }
}

// «Трек с Эльбруса.gpx» → «Трек с Эльбруса»: последний запасной вариант
export function titleFromFileName(fileName) {
  if (typeof fileName !== 'string') return ''

  const [base] = fileName.split(/[\\/]/).reverse()

  return (base ?? '').replace(/\.[^.]+$/, '').trim()
}

// Название из самого GPX (тег <name>): второй запасной вариант
function titleFromGpx(gpxName) {
  if (typeof gpxName !== 'string') return ''

  return gpxName.replace(/\s+/g, ' ').trim()
}

function cacheKey(highest, start) {
  const point = (value) =>
    value ? `${value.lat.toFixed(CACHE_PRECISION)},${value.lon.toFixed(CACHE_PRECISION)}` : '-'

  return `${point(highest)}|${point(start)}`
}

function writeCache(key, result) {
  titleCache.set(key, result)

  // Map помнит порядок вставки: так вытесняются самые старые записи
  while (titleCache.size > CACHE_LIMIT) {
    titleCache.delete(titleCache.keys().next().value)
  }
}

// Основная точка входа: название трека, признак источника ('peak' | 'area' | 'gpx' |
// 'filename') и найденные кандидаты — их удобно смотреть при отладке
export async function suggestTrackName({ highest, start, fileName, gpxName } = {}) {
  // Координаты приходят из GPX: без высшей точки не ищем вершину, без старта — район
  const peakPoint = highest ?? null
  const areaPoint = start ?? highest ?? null
  const candidates = { reverse: null, peaks: [], area: null }

  const key = cacheKey(highest, start)
  const cached = titleCache.get(key)

  if (cached) {
    log(`кэш: для ${key} уже есть «${cached.name}»`)
    return cached
  }

  const fallbacks = {
    gpx: titleFromGpx(gpxName),
    filename: titleFromFileName(fileName)
  }

  let peak = null
  let area = ''

  try {
    if (peakPoint) {
      const reverse = await peakFromReverse(peakPoint)
      candidates.reverse = reverse.raw
      peak = reverse.peak

      // Вершина не нашлась рядом с высшей точкой — пробуем поиск в рамке
      if (!peak) {
        const search = await peakFromSearch(peakPoint)
        candidates.peaks = search.candidates
        peak = search.peak
      }
    } else {
      log('нет высшей точки — вершину не ищем')
    }

    // Район нужен и для «Вершина, район», и как самостоятельный вариант
    if (areaPoint) {
      const result = await areaFromReverse(areaPoint)
      candidates.area = result.raw
      area = result.area ?? ''
    } else {
      log('нет точки старта — район не ищем')
    }
  } catch (error) {
    // Любая неожиданная ошибка — не повод ломать загрузку трека
    log(`непредвиденная ошибка: ${error?.message ?? error}`)
  }

  let name = ''
  let source = ''

  if (peak && area) {
    name = `${peak.name}, ${area}`
    source = 'peak'
  } else if (peak) {
    name = peak.name
    source = 'peak'
  } else if (area) {
    name = area
    source = 'area'
  } else if (fallbacks.gpx) {
    name = fallbacks.gpx
    source = 'gpx'
  } else {
    name = fallbacks.filename
    source = 'filename'
  }

  name = firstFilled(name).slice(0, TITLE_MAX_LENGTH)
  const result = { name, source, candidates }

  log(`итог: source=${source}, name=«${name}»`)

  // Запасные варианты зависят от файла, поэтому в кэш попадают только ответы карты
  if (source === 'peak' || source === 'area') writeCache(key, result)

  return result
}
