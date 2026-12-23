// Вершины OpenStreetMap через Overpass API для блока «Вершины рядом».
// Нужны только именованные вершины (natural=peak) с высотой в теге ele: по ним
// shared/utils/summits.js отбирает те, что выше 750 м и близко к линии трека.
// Публичный Overpass (overpass-api.de) — жёстко заданный адрес, без переменных
// окружения. Запрос идёт по квадратам 0,5°, ответ кэшируется в памяти на 7 дней;
// не чаще одного запроса в 2 секунды и не больше 500 запросов в сутки, чтобы не
// получить блокировку. Любая ошибка сервиса возвращает null: прежние вершины
// трека остаются как есть, пересчёт повторится при следующей правке.
// Новых зависимостей нет: только встроенный fetch (Node 20+).

import { parseElevationM, SUMMIT_NAME_MAX_LENGTH } from '#shared/utils/summits'

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter'
// Контакт для User-Agent: Nominatim и Overpass просят представляться на каждом
// запросе. Буквы кириллицей в заголовок не отправить, поэтому слово английское
const CONTACT = process.env.NOMINATIM_CONTACT || 'https://github.com/sawyer3273/mountain-tracks'
const USER_AGENT = `mountain-tracks/1.0 (contact: ${CONTACT})`
const REQUEST_TIMEOUT_MS = 20000
// Повторы после временной ошибки: публичный Overpass нередко отвечает 502 «at
// capacity», поэтому ждём с нарастающей паузой, а не долбим сервис сразу
const RETRY_DELAYS_MS = [5000, 15000]
const MIN_REQUEST_INTERVAL_MS = 2000
// Квадрат запроса и ячейка кэша: 0,5° — примерно 55 км по широте
const CELL_SIZE_DEG = 0.5
// Запас вокруг квадрата: вершина в соседнем квадрате, но ближе радиуса поиска к
// точке трека, тоже попадёт в ответ (0,02° — больше 1 км даже у полярного круга)
const CELL_MARGIN_DEG = 0.02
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
// вершины без ele и всё, что не natural=peak, отбрасываем
export function parseOverpassPeaks(data) {
  const list = Array.isArray(data?.elements) ? data.elements : []
  const peaks = []

  for (const element of list) {
    const tags = element?.tags ?? {}
    if (tags.natural !== 'peak') continue

    const name = cleanName(tags.name)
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

// Один POST в Overpass через общую очередь. Ничего не бросает: сеть и таймаут
// возвращаются как ошибка, чтобы вызывающий сам решил, повторять ли запрос
async function requestOverpass(query) {
  await waitForTurn()

  const startedAt = Date.now()

  try {
    const response = await fetch(OVERPASS_URL, {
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

// Один запрос в Overpass за квадрат с повторами. null — запрос не удался:
// пересчёт не должен затирать прежние вершины неполным списком
async function fetchCell(cell) {
  if (!takeDailyRequest()) return null

  const query = peaksQuery(cellBbox(cell))

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    const result = await requestOverpass(query)
    const { data, error } = readOverpassResult(result)

    if (!error) {
      const elements = Array.isArray(data?.elements) ? data.elements.length : 0
      const peaks = parseOverpassPeaks(data)

      log(
        `Overpass ${cell.key}: ${result.status} за ${result.spentMs} мс, ` +
          `элементов ${elements}, вершин ${peaks.length}`
      )

      return peaks
    }

    log(`Overpass ${cell.key}: ${error} за ${result.spentMs} мс (попытка ${attempt + 1})`)

    // 4xx кроме 429 повтором не лечится
    if (result.status && result.status < 500 && result.status !== 429) return null

    const delay = RETRY_DELAYS_MS[attempt]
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
    const result = await requestOverpass(peaksQuery(bbox))
    const { data, error } = readOverpassResult(result)
    const elements = Array.isArray(data?.elements) ? data.elements : []
    const peaks = data ? parseOverpassPeaks(data) : []

    reports.push({
      cell: cell.key,
      bbox,
      status: result.status,
      spentMs: result.spentMs,
      error,
      elements: elements.length,
      peaks,
      samples: elements.slice(0, 3)
    })

    await sleep(MIN_REQUEST_INTERVAL_MS)
  }

  return reports
}
