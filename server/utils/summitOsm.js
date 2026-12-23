// Вершины OpenStreetMap через Overpass API для блока «Вершины рядом».
// Нужны только именованные вершины (natural=peak) с высотой в теге ele: по ним
// shared/utils/summits.js отбирает те, что выше 750 м и близко к линии трека.
// Название берём русское (name:ru), если оно есть: в OSM у вершин Кавказа в
// name часто «Накратау / ნაკრატაუ», а в блоке нужно одно читаемое имя.
// Публичный Overpass — жёстко заданный список серверов, без переменных
// окружения: основной overpass-api.de и запасные зеркала из той же схемы. Если
// основной отвечает 502 «at capacity» или вовсе отказывает в соединении, запрос
// уходит на следующее зеркало. Запрос идёт по квадратам 0,5°, ответ кэшируется
// в памяти на 7 дней; не чаще одного запроса в 2 секунды и не больше 500
// запросов в сутки, чтобы не получить блокировку. Любая ошибка сервиса
// возвращает null: прежние вершины трека остаются как есть, пересчёт повторится
// при следующей правке.
// Новых зависимостей нет: только встроенный fetch (Node 20+).

import { parseElevationM, SUMMIT_NAME_MAX_LENGTH } from '#shared/utils/summits'

// Порядок важен: сначала основной сервер, зеркала — только если он не ответил.
// Зеркала принимают тот же язык запросов Overpass QL и отвечают JSON. Порядок
// зеркал — по скорости ответа: французский и kumi обычно отвечают за секунду,
// maps.mail.ru — за 7–10 секунд, поэтому он последний
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
]
// Контакт для User-Agent: Nominatim и Overpass просят представляться на каждом
// запросе. Буквы кириллицей в заголовок не отправить, поэтому слово английское
const CONTACT = process.env.NOMINATIM_CONTACT || 'https://github.com/sawyer3273/mountain-tracks'
const USER_AGENT = `mountain-tracks/1.0 (contact: ${CONTACT})`
const REQUEST_TIMEOUT_MS = 20000
// Повторы после временной ошибки: публичный Overpass нередко отвечает 502 «at
// capacity», поэтому ждём с нарастающей паузой, а не долбим сервис сразу.
// Один круг — это по одному запросу в каждое зеркало из OVERPASS_URLS
const RETRY_DELAYS_MS = [5000, 15000]
const MIN_REQUEST_INTERVAL_MS = 2000
// Квадрат запроса и ячейка кэша: 0,5° — примерно 55 км по широте
const CELL_SIZE_DEG = 0.5
// Запас вокруг квадрата: вершина в соседнем квадрате, но ближе радиуса поиска к
// точке трека, тоже попадёт в ответ (0,03° — больше 1 км по долготе даже у
// полярного круга)
const CELL_MARGIN_DEG = 0.03
// Длинный трек может задеть много квадратов: дальше не обходим, чтобы фоновый
// пересчёт не растянулся на минуты
const MAX_CELLS = 16
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const CACHE_LIMIT = 500
const DAILY_REQUEST_LIMIT = 500
const LOG_PREFIX = '[summits]'

// Кэш по ячейке: ответ Overpass не зависит от трека, а вершины рядом с одним
// маршрутом часто попадают в одну ячейку
const cellCache = new Map()

// Все запросы идут через одну очередь: Overpass не любит частые обращения
let lastRequestAt = 0
let requestQueue = Promise.resolve()

// Счётчик суточных запросов: живёт в памяти процесса и обнуляется при перезапуске
let dailyDate = ''
let dailyCount = 0

function log(message) {
  console.log(`${LOG_PREFIX} ${message}`)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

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

function takeDailyRequest() {
  const today = new Date().toISOString().slice(0, 10)

  if (today !== dailyDate) {
    dailyDate = today
    dailyCount = 0
  }

  if (dailyCount >= DAILY_REQUEST_LIMIT) {
    log(`суточный лимит запросов (${DAILY_REQUEST_LIMIT}) исчерпан — вершины пропускаем`)

    return false
  }

  dailyCount += 1

  return true
}

function cleanName(value) {
  if (typeof value !== 'string') return ''

  const name = value.trim().replace(/\s+/g, ' ')

  return name.length > SUMMIT_NAME_MAX_LENGTH
    ? name.slice(0, SUMMIT_NAME_MAX_LENGTH).trim()
    : name
}

// Разбор ответа Overpass: вершины с названием и высотой. Безымянные вершины,
// вершины без ele и всё, что не natural=peak, отбрасываем. Русское название
// (name:ru) главнее общего name: в OSM там нередко два имени через «/»
export function parseOverpassPeaks(data) {
  const list = Array.isArray(data?.elements) ? data.elements : []
  const peaks = []

  for (const element of list) {
    const tags = element?.tags ?? {}
    if (tags.natural !== 'peak') continue

    const name = cleanName(tags['name:ru']) || cleanName(tags.name)
    if (!name) continue

    const elevationM = parseElevationM(tags.ele)
    if (elevationM === null) continue

    const lat = Number(element.lat ?? element.center?.lat)
    const lon = Number(element.lon ?? element.center?.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue

    const osmType = typeof element.type === 'string' ? element.type : null
    const osmId = element.id === undefined || element.id === null ? null : String(element.id)

    peaks.push({
      // Ключ OSM: одна и та же гора из двух ячеек не должна задвоиться
      key: osmType && osmId ? `${osmType}/${osmId}` : `${lat.toFixed(6)},${lon.toFixed(6)}`,
      name,
      elevationM,
      lat,
      lon
    })
  }

  return peaks
}

// Ячейки, которые задевает трек: по одной на точку. Квадрат 0,5° (около 55 км)
// между соседними точками GPX не перепрыгнуть, а ячейки повторяются
export function cellsForSegments(segments) {
  const cells = new Map()

  for (const segment of Array.isArray(segments) ? segments : []) {
    for (const point of Array.isArray(segment) ? segment : []) {
      const lon = Number(point?.[0])
      const lat = Number(point?.[1])
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue

      const latIndex = Math.floor(lat / CELL_SIZE_DEG)
      const lonIndex = Math.floor(lon / CELL_SIZE_DEG)
      const key = `${latIndex}:${lonIndex}`

      if (!cells.has(key)) cells.set(key, { key, latIndex, lonIndex })
    }
  }

  return [...cells.values()]
}

function cellBbox(cell) {
  const south = cell.latIndex * CELL_SIZE_DEG
  const west = cell.lonIndex * CELL_SIZE_DEG

  return [
    Math.max(-90, south - CELL_MARGIN_DEG),
    Math.max(-180, west - CELL_MARGIN_DEG),
    Math.min(90, south + CELL_SIZE_DEG + CELL_MARGIN_DEG),
    Math.min(180, west + CELL_SIZE_DEG + CELL_MARGIN_DEG)
  ]
    .map((value) => value.toFixed(4))
    .join(',')
}

// Запрос вершин по bbox: только именованные вершины с высотой, ответ с центром
// линий и тегами
function peaksQuery(bbox) {
  return (
    '[out:json][timeout:20];(' +
    `nwr["natural"="peak"]["name"]["ele"](${bbox});` +
    ');out center tags;'
  )
}

// Короткий обрывок тела ответа для лога: по нему видно «502 at capacity» или
// «429 Too Many Requests», не вываливая в лог страницу целиком
function bodySnippet(text) {
  const snippet = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)

  return snippet || 'пустое тело'
}

// Имя сервера для логов: по нему видно, кого именно мы спросили
function hostOf(url) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

// Один POST в Overpass через общую очередь. Ничего не бросает: сеть и таймаут
// возвращаются как ошибка, чтобы вызывающий сам решил, повторять ли запрос
async function requestOverpass(url, query) {
  await waitForTurn()

  const startedAt = Date.now()

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: `data=${encodeURIComponent(query)}`,
      // Таймаут считаем от старта самого запроса, а не от постановки в очередь
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
    const text = await response.text().catch(() => '')

    return { ok: response.ok, status: response.status, spentMs: Date.now() - startedAt, text }
  } catch (error) {
    const reason =
      error?.name === 'TimeoutError' ? `таймаут ${REQUEST_TIMEOUT_MS} мс` : error?.message

    return { ok: false, status: null, spentMs: Date.now() - startedAt, text: '', error: reason }
  }
}

// Ответ Overpass как данные: data — только если запрос удался, пришёл JSON и нет
// remark. remark значит, что запрос оборвался по таймауту или памяти и вершины
// пришли неполные — такой ответ нельзя ни брать, ни кэшировать
function readOverpassResult(result) {
  if (result.error) return { data: null, error: result.error }

  if (!result.ok) {
    return { data: null, error: `HTTP ${result.status}: ${bodySnippet(result.text)}` }
  }

  let data = null

  try {
    data = JSON.parse(result.text)
  } catch {
    return { data: null, error: `ответ не JSON: ${bodySnippet(result.text)}` }
  }

  if (typeof data?.remark === 'string' && data.remark) {
    return { data: null, error: `remark: ${data.remark}` }
  }

  return { data, error: null }
}

// Запрос по зеркалам до первого удачного ответа. Публичный overpass-api.de
// периодически отвечает 502 «at capacity», 429 или вовсе рвёт соединение, а
// зеркала в этот момент обычно живы. Ошибка самого запроса (4xx кроме 429)
// повторится на любом сервере, поэтому дальше не идём. Возвращает последнюю
// неудачу, если не ответил никто
async function requestAnyMirror(label, query) {
  let failure = null

  for (const url of OVERPASS_URLS) {
    const host = hostOf(url)
    const result = await requestOverpass(url, query)
    const { data, error } = readOverpassResult(result)

    if (!error) return { ...result, host, data, error: null }

    log(`Overpass ${label}: ${host}: ${error} за ${result.spentMs} мс`)

    failure = { ...result, host, data: null, error }

    // Сервер не принял сам запрос (4xx кроме 429): на других зеркалах будет то же
    // самое. А вот 200 с HTML вместо JSON или с remark — это перегрузка конкретного
    // сервера, поэтому идём к следующему
    if (result.status && result.status >= 400 && result.status < 500 && result.status !== 429) {
      return failure
    }
  }

  return failure
}

// Один запрос за квадрат с кругами повторов по всем зеркалам. null — запрос не
// удался: пересчёт не должен затирать прежние вершины неполным списком
async function fetchCell(cell) {
  if (!takeDailyRequest()) return null

  const query = peaksQuery(cellBbox(cell))

  for (let round = 0; round <= RETRY_DELAYS_MS.length; round += 1) {
    const attempt = await requestAnyMirror(cell.key, query)

    if (!attempt.error) {
      const elements = Array.isArray(attempt.data?.elements) ? attempt.data.elements.length : 0
      const peaks = parseOverpassPeaks(attempt.data)

      log(
        `Overpass ${cell.key}: ${attempt.host} ${attempt.status} за ${attempt.spentMs} мс, ` +
          `элементов ${elements}, вершин ${peaks.length}`
      )

      return peaks
    }

    // Сервер не принял сам запрос (4xx кроме 429): повторы и другие зеркала не помогут
    if (attempt.status && attempt.status >= 400 && attempt.status < 500 && attempt.status !== 429) {
      return null
    }

    const delay = RETRY_DELAYS_MS[round]
    if (delay === undefined) return null

    await sleep(delay)
  }

  return null
}

async function loadCell(cell) {
  const cached = cellCache.get(cell.key)

  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    // Освежаем запись в конце Map: так вытесняются самые давние ячейки
    cellCache.delete(cell.key)
    cellCache.set(cell.key, cached)

    return cached.peaks
  }

  const peaks = await fetchCell(cell)
  if (!peaks) return null

  cellCache.set(cell.key, { at: Date.now(), peaks })

  while (cellCache.size > CACHE_LIMIT) {
    const oldest = cellCache.keys().next().value
    cellCache.delete(oldest)
  }

  return peaks
}

// Вершины в квадратах, которые задевает трек. null — хотя бы один квадрат не
// удалось загрузить (Overpass недоступен или исчерпан суточный лимит)
export async function findNamedPeaksNearTrack(segments) {
  const allCells = cellsForSegments(segments)
  if (!allCells.length) return []

  if (allCells.length > MAX_CELLS) {
    log(`трек задел ${allCells.length} квадратов — обходим первые ${MAX_CELLS}`)
  }

  const peaks = new Map()

  for (const cell of allCells.slice(0, MAX_CELLS)) {
    const elements = await loadCell(cell)
    if (!elements) return null

    for (const peak of elements) {
      if (!peaks.has(peak.key)) peaks.set(peak.key, peak)
    }
  }

  return [...peaks.values()]
}

// Диагностика для scripts/check-summits.ts: что Overpass на самом деле отвечает
// по квадратам трека. Кэш и суточный лимит не трогаем, каждый квадрат — один
// запрос с паузой: это ручная проверка, а не рабочий пересчёт. В ответе и сырые
// элементы (первые), и разобранные вершины, и текст ошибки
export async function inspectOverpassForSegments(segments) {
  const cells = cellsForSegments(segments)
  const reports = []

  for (const cell of cells.slice(0, MAX_CELLS)) {
    const bbox = cellBbox(cell)
    const result = await requestAnyMirror(cell.key, peaksQuery(bbox))
    const data = result.data
    const elements = Array.isArray(data?.elements) ? data.elements : []
    const peaks = data ? parseOverpassPeaks(data) : []

    reports.push({
      cell: cell.key,
      bbox,
      host: result.host,
      status: result.status,
      spentMs: result.spentMs,
      error: result.error,
      elements: elements.length,
      peaks,
      samples: elements.slice(0, 3)
    })

    await sleep(MIN_REQUEST_INTERVAL_MS)
  }

  return reports
}
