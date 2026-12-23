// Названия вершин и перевалов из OpenStreetMap через Overpass API.
// Публичный Overpass (overpass-api.de) — жёстко заданный адрес, без переменных
// окружения. Один запрос — один квадрат 0,2° вокруг кандидатов, ответ кэшируется
// в памяти на 7 дней; не чаще одного запроса в 2 секунды и не больше 500 запросов
// в сутки, чтобы не получить блокировку. Любая ошибка сервиса просто оставляет
// запасное имя «Вершина 1 234 м»: расчёт вершин не ломается.
// Новых зависимостей нет: только встроенный fetch (Node 20+).

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter'
// Контакт для User-Agent: Nominatim и Overpass просят представляться на каждом
// запросе. Буквы кириллицей в заголовок не отправить, поэтому слово английское
const CONTACT = process.env.NOMINATIM_CONTACT || 'https://github.com/sawyer3273/mountain-tracks'
const USER_AGENT = `mountain-tracks/1.0 (contact: ${CONTACT})`
const REQUEST_TIMEOUT_MS = 20000
// Повтор после временной ошибки — один раз и с паузой, чтобы не долбить сервис
const RETRY_DELAY_MS = 5000
const MIN_REQUEST_INTERVAL_MS = 2000
// Квадрат запроса и ячейка кэша: 0,2° — примерно 22 км по широте
const CELL_SIZE_DEG = 0.2
// Вершина из OSM считается «нашей», если до неё не больше 200 м
const MATCH_RADIUS_M = 200
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const CACHE_LIMIT = 500
const DAILY_REQUEST_LIMIT = 500
const NAME_MAX_LENGTH = 80
const LOG_PREFIX = '[summits]'
const EARTH_RADIUS_M = 6371008.8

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

function toRadians(degrees) {
  return (degrees * Math.PI) / 180
}

function distanceM(lat1, lon1, lat2, lon2) {
  const dLat = toRadians(lat2 - lat1)
  const dLon = toRadians(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)))
}

function waitForTurn() {
  const turn = requestQueue.then(async () => {
    const wait = lastRequestAt + MIN_REQUEST_INTERVAL_MS - Date.now()

    if (wait > 0) await sleep(wait)

    lastRequestAt = Date.now()
  })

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
    log(`суточный лимит запросов (${DAILY_REQUEST_LIMIT}) исчерпан — имена OSM пропускаем`)

    return false
  }

  dailyCount += 1

  return true
}

function cleanName(value) {
  if (typeof value !== 'string') return ''

  const name = value.trim().replace(/\s+/g, ' ')

  return name.length > NAME_MAX_LENGTH ? name.slice(0, NAME_MAX_LENGTH).trim() : name
}

// Разбор ответа Overpass: оставляем только названные вершины и перевалы
export function parseOverpassElements(data) {
  const list = Array.isArray(data?.elements) ? data.elements : []
  const elements = []

  for (const element of list) {
    const tags = element?.tags ?? {}
    const name = cleanName(tags.name)
    if (!name) continue

    let kind = null
    if (tags.natural === 'peak') kind = 'peak'
    else if (tags.natural === 'saddle' || tags.mountain_pass === 'yes') kind = 'pass'
    if (!kind) continue

    const lat = Number(element.lat ?? element.center?.lat)
    const lon = Number(element.lon ?? element.center?.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue

    elements.push({
      kind,
      name,
      lat,
      lon,
      osmType: typeof element.type === 'string' ? element.type : null,
      osmId: element.id === undefined || element.id === null ? null : String(element.id)
    })
  }

  return elements
}

// Ближайший к кандидату объект того же вида в пределах 200 м
export function pickOsmName(candidate, elements) {
  const kind = candidate?.kind === 'pass' ? 'pass' : 'peak'
  const lat = Number(candidate?.lat)
  const lon = Number(candidate?.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null

  let best = null

  for (const element of Array.isArray(elements) ? elements : []) {
    if (element.kind !== kind) continue

    const distance = distanceM(lat, lon, element.lat, element.lon)
    if (distance > MATCH_RADIUS_M) continue
    if (!best || distance < best.distance) best = { ...element, distance }
  }

  if (!best) return null

  return { name: best.name, osmType: best.osmType, osmId: best.osmId }
}

function cellBbox(cell) {
  const south = cell.latIndex * CELL_SIZE_DEG
  const west = cell.lonIndex * CELL_SIZE_DEG

  return [south, west, south + CELL_SIZE_DEG, west + CELL_SIZE_DEG]
    .map((value) => value.toFixed(4))
    .join(',')
}

// Один POST в Overpass за квадрат. null — запрос не удался (имена не подставим,
// но расчёт вершин продолжится с запасными именами)
async function fetchCell(cell) {
  if (!takeDailyRequest()) return null

  const bbox = cellBbox(cell)
  const query =
    '[out:json][timeout:20];(' +
    `node["natural"="peak"](${bbox});` +
    `node["natural"="saddle"](${bbox});` +
    `node["mountain_pass"="yes"](${bbox});` +
    ');out tags center;'

  for (let attempt = 1; attempt <= 2; attempt += 1) {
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
      const spent = Date.now() - startedAt

      if (!response.ok) {
        log(`Overpass ${cell.key}: ${response.status} за ${spent} мс`)

        // 4xx кроме 429 повтором не лечится
        if (response.status < 500 && response.status !== 429) return null
        if (attempt === 2) return null

        await sleep(RETRY_DELAY_MS)
        continue
      }

      const data = await response.json().catch(() => null)
      log(`Overpass ${cell.key}: 200 за ${spent} мс`)

      return data ? parseOverpassElements(data) : null
    } catch (error) {
      const reason =
        error?.name === 'TimeoutError' ? `таймаут ${REQUEST_TIMEOUT_MS} мс` : error?.message
      log(`Overpass ${cell.key}: ошибка запроса — ${reason ?? 'неизвестно'} (попытка ${attempt})`)

      if (attempt === 2) return null

      await sleep(RETRY_DELAY_MS)
    }
  }

  return null
}

async function loadCell(cell) {
  const cached = cellCache.get(cell.key)

  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    // Освежаем запись в конце Map: так вытесняются самые давние ячейки
    cellCache.delete(cell.key)
    cellCache.set(cell.key, cached)

    return cached.elements
  }

  const elements = await fetchCell(cell)
  if (!elements) return null

  cellCache.set(cell.key, { at: Date.now(), elements })

  while (cellCache.size > CACHE_LIMIT) {
    const oldest = cellCache.keys().next().value
    cellCache.delete(oldest)
  }

  return elements
}

// Имена для списка кандидатов [{ kind, lat, lon }, ...]. Возвращает массив той же
// длины: null — имени в OSM нет или сервис недоступен, тогда остаётся запасное имя
export async function findSummitNames(candidates) {
  const list = Array.isArray(candidates) ? candidates : []
  const results = list.map(() => null)
  if (!list.length) return results

  const cells = new Map()
  const cellKeys = list.map((candidate) => {
    const lat = Number(candidate?.lat)
    const lon = Number(candidate?.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null

    const latIndex = Math.floor(lat / CELL_SIZE_DEG)
    const lonIndex = Math.floor(lon / CELL_SIZE_DEG)
    const key = `${latIndex}:${lonIndex}`

    if (!cells.has(key)) cells.set(key, { key, latIndex, lonIndex })

    return key
  })

  const loaded = new Map()

  for (const [key, cell] of cells) {
    loaded.set(key, (await loadCell(cell)) ?? [])
  }

  for (let i = 0; i < list.length; i++) {
    const key = cellKeys[i]
    if (!key) continue

    results[i] = pickOsmName(list[i], loaded.get(key))
  }

  return results
}
