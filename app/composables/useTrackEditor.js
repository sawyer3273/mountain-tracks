import { findBrokenPointsInSegment, normalizeBrokenOptions } from '#shared/utils/brokenPoints'
import { findRestPoints, normalizeRestOptions } from '#shared/utils/restPoints'
import { normalizeEditorSegments } from '~/utils/trackApi'

// Состояние редактора трека: точки, режим, выделение, найденные «битые» точки
// и история правок. Композабл ничего не знает про карту и сервер — только данные,
// поэтому его удобно проверять отдельно, а компонент редактора занимается Leaflet.
//
// Точка — компактный массив [lon, lat, ele, time]: высота и время могут быть null.
// Тот же формат сервер принимает при сохранении (server/utils/trackEdit.js).
//
// История хранится не копиями всех точек, а парами «до/после» на уровне сегментов:
// любая операция создаёт новые массивы только для затронутых сегментов, остальные
// переиспользуются. Так на 50 шагов отмены не уходит память даже у трека в 200 000
// точек, а отмена — это просто подстановка прежнего состояния.

// Сколько шагов правки можно отменить
export const EDITOR_HISTORY_LIMIT = 50

function finiteOrNull(value) {
  if (value === null || value === undefined || value === '') return null

  const number = Number(value)

  return Number.isFinite(number) ? number : null
}

function copyPoint(point) {
  return [Number(point[0]), Number(point[1]), finiteOrNull(point[2]), finiteOrNull(point[3])]
}

// Сегменты, пригодные для сохранения: сегмент из одной точки линией не является,
// и сервер такой сегмент всё равно отбросит (normalizeEditorSegments)
export function editorSegmentsForSave(segments) {
  return (Array.isArray(segments) ? segments : [])
    .filter((segment) => Array.isArray(segment) && segment.length > 1)
    .map((segment) => segment.map(copyPoint))
}

// Метры в одном градусе широты — по ним считаем расстояния при поиске ближайшего
// места линии. Долгота «короче» широты тем сильнее, чем ближе к полюсу, поэтому
// её масштаб умножается на косинус широты клика
const METERS_PER_DEGREE = 111320

// Ближайшее место трека к клику по карте: перебираем пары соседних точек и ищем
// минимальное расстояние до отрезка между ними, прижатое к его концам. Возвращает
// { seg, index, t, raw, single } (index — номер начальной точки отрезка, t — доля
// пути от неё, прижатая к концам, raw — та же доля без прижатия, single — сегмент
// из одной точки, у которого отрезка нет) и nearest — ближайшую существующую
// точку: по ней редактор понимает, что клик пришёлся на маркер, и не ставит точку
// поверх точки. По raw видно, что клик был за концом отрезка (raw > 1) или перед
// его началом (raw < 0) — там точка не вставляется между соседями, а продлевает
// трек
function nearestLineGap(list, lon, lat) {
  const lonScale = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180)
  const px = lon * lonScale
  const py = lat * METERS_PER_DEGREE
  let best = null
  let nearest = null

  list.forEach((points, seg) => {
    for (let index = 0; index < points.length; index += 1) {
      const start = points[index]
      const ax = start[0] * lonScale
      const ay = start[1] * METERS_PER_DEGREE
      const toPoint = Math.hypot(ax - px, ay - py)

      if (!nearest || toPoint < nearest.distance) nearest = { seg, index, distance: toPoint }

      const end = points[index + 1]

      // Отрезка после этой точки нет: у сегмента из одной точки он отсутствует
      // вовсе, поэтому такая точка сама считается «щелью» в своём конце
      if (!end) {
        if (points.length === 1 && (!best || toPoint < best.distance)) {
          best = { seg, index: 0, t: 1, raw: 1, distance: toPoint, single: true }
        }

        continue
      }

      const dx = end[0] * lonScale - ax
      const dy = end[1] * METERS_PER_DEGREE - ay
      const squared = dx * dx + dy * dy
      // Проекция клика на отрезок. t прижата к его концам: так находится и середина
      // отрезка, и его край, если клик пришёлся мимо. raw остаётся как есть — по ней
      // видно, что клик был за концом отрезка (raw > 1) или перед его началом (raw < 0)
      const raw = squared ? ((px - ax) * dx + (py - ay) * dy) / squared : 0
      const t = Math.min(1, Math.max(0, raw))
      const distance = Math.hypot(px - (ax + dx * t), py - (ay + dy * t))

      if (!best || distance < best.distance) best = { seg, index, t, raw, distance, single: false }
    }
  })

  return best ? { ...best, nearest } : null
}

// Высота и время новой точки: если у соседей они есть, берём значение по тому же
// пути, что и координаты (так не появляется скачок скорости и профиля высоты);
// если хотя бы у одного соседа значения нет — оставляем пусто, как в исходном GPX
function interpolateValue(from, to, t, digits) {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null

  const factor = 10 ** digits

  return Math.round((from + (to - from) * t) * factor) / factor
}

// Высота (field = 2) и время (field = 3) новой точки. Между двумя соседями значение
// берётся по тому же пути, что и координаты. У крайней точки трека сосед один —
// значение копируется с него (продолжение линии не остаётся без высоты и времени).
// Если значения нет ни у одного соседа, оно остаётся пустым, как в исходном GPX
function neighborValue(before, after, field, t, digits) {
  if (!before || !after) return finiteOrNull((before ?? after)?.[field])

  return interpolateValue(before[field], after[field], t, digits)
}

export function useTrackEditor() {
  const segments = ref([])
  // Выбрать точку, удалить её или перетащить. Поиск битых точек — отдельное
  // действие: он не меняет того, что делает клик по карте
  const mode = ref('select')
  // Выбранная точка: { seg, index } или null
  const selected = ref(null)
  // Выделение рамкой (Shift + драг): [{ seg, index }]. Живёт до первой правки:
  // после удаления точки индексы съезжают, и старое выделение указывало бы не туда
  const boxSelection = ref([])
  // Найденные «битые» точки: [{ seg, index }]
  const broken = ref([])
  // Пороги поиска: скорость между точками и длина скачка
  const options = reactive(normalizeBrokenOptions())
  const isFindingBroken = ref(false)
  // Параметры очистки привалов: сколько минут стоянка считается привалом и в
  // каком радиусе (м) её точки считаются стоящими на месте
  const restOptions = reactive(normalizeRestOptions())

  // history[i] = { before, after } — состояния до и после i-й правки
  const history = []
  const historyIndex = ref(0)
  // Индекс сохранённого состояния; -1 — сохранённое состояние уже потеряно
  // (историю подрезали), и трек гарантированно считается изменённым
  const savedIndex = ref(0)

  const pointCount = computed(() =>
    segments.value.reduce((total, segment) => total + segment.length, 0)
  )

  // Сегменты из одной точки линию не рисуют и при сохранении пропадают
  const lineSegmentCount = computed(
    () => segments.value.filter((segment) => segment.length > 1).length
  )

  const brokenCount = computed(() => broken.value.length)
  const boxCount = computed(() => boxSelection.value.length)
  const canUndo = computed(() => historyIndex.value > 0)
  const canRedo = computed(() => historyIndex.value < history.length)
  const isDirty = computed(() => historyIndex.value !== savedIndex.value)

  function clearSelection() {
    selected.value = null
  }

  function clearBoxSelection() {
    boxSelection.value = []
  }

  // Любая правка сбрасывает найденные точки: после сдвига индексов старые
  // кандидаты указывали бы не туда, и «удалить найденные» убрало бы живые точки
  function clearBroken() {
    broken.value = []
  }

  function resetState(list) {
    segments.value = normalizeEditorSegments(list)
    history.length = 0
    historyIndex.value = 0
    savedIndex.value = 0
    selected.value = null
    boxSelection.value = []
    broken.value = []
  }

  function pushHistory(before, after) {
    // Новая правка после отмены обрезает «будущее»: вернуть отменённое уже нельзя
    if (historyIndex.value < history.length) history.splice(historyIndex.value)

    history.push({ before, after })

    if (history.length > EDITOR_HISTORY_LIMIT) {
      history.shift()

      // Сохранённое состояние было в самой старой правке — теперь оно недостижимо
      savedIndex.value = savedIndex.value > 0 ? savedIndex.value - 1 : -1
    }

    historyIndex.value = history.length
  }

  // Все изменения сегментов идут через commit: состояние до и после хранится
  // в истории, а верхний массив заменяется — на это и реагируют карта и Vue
  function commit(nextSegments) {
    const before = segments.value
    segments.value = nextSegments
    pushHistory(before, nextSegments)
    selected.value = null
    // Индексы после правки съехали: и выбранная точка, и выделение рамкой
    // указывали бы уже на другие точки
    boxSelection.value = []
    clearBroken()
  }


  // Удаление пачки точек: индексы сгруппированы по сегментам, внутри сегмента
  // удаляются все сразу — иначе после первой точки индексы бы съехали
  function removePoints(list) {
    const groups = new Map()

    for (const item of Array.isArray(list) ? list : []) {
      if (!segments.value[item?.seg]?.[item?.index]) continue
      if (!groups.has(item.seg)) groups.set(item.seg, new Set())

      groups.get(item.seg).add(item.index)
    }

    if (!groups.size) return 0

    const next = segments.value.slice()
    let removed = 0

    for (const [seg, indexes] of groups) {
      next[seg] = segments.value[seg].filter((_, index) => {
        if (!indexes.has(index)) return true

        removed += 1

        return false
      })
    }

    if (!removed) return 0

    commit(next)

    return removed
  }

  function removeSelected() {
    return selected.value ? removePoints([selected.value]) : 0
  }

  function removeBrokenPoints() {
    return broken.value.length ? removePoints(broken.value.slice()) : 0
  }

  // Очистка привалов: стоянки, которые длятся не меньше restOptions.minutes и
  // укладываются в restOptions.radiusM, схлопываются до первой и последней
  // точки. Все удаления — одна запись в истории, поэтому «Отменить» возвращает
  // их разом. Возвращает число удалённых точек
  function removeRestPoints() {
    const settings = normalizeRestOptions(restOptions)

    Object.assign(restOptions, settings)

    const found = findRestPoints(segments.value, settings)

    return found.length ? removePoints(found) : 0
  }

  // Выделение пачки точек рамкой: точки, которых в треке уже нет, в выделение
  // не попадают, повторы отбрасываются. Возвращает число выделенных
  function selectPointsInBox(list) {
    const seen = new Set()
    const next = []

    for (const item of Array.isArray(list) ? list : []) {
      const seg = Number(item?.seg)
      const index = Number(item?.index)

      if (!segments.value[seg]?.[index]) continue

      const key = `${seg}:${index}`

      if (seen.has(key)) continue

      seen.add(key)
      next.push({ seg, index })
    }

    // Одиночное и групповое выделение взаимоисключающие: подсветка и подпись
    // выбранной точки не должны спорить с рамкой
    selected.value = null
    boxSelection.value = next

    return next.length
  }

  // Удаление выделенного рамкой: одна запись в истории, как и любая другая правка
  function removeBoxSelection() {
    if (!boxSelection.value.length) return 0

    const count = removePoints(boxSelection.value)

    // Если не удалилось ни одной точки (выделение устарело), подсветку всё равно
    // снимаем, иначе кнопка «Удалить выделенное» осталась бы висеть вхолостую
    if (!count) boxSelection.value = []

    return count
  }

  // Перемещение точки: высота и время остаются прежними — двигаем только координаты
  function movePoint(seg, index, lon, lat) {
    const point = segments.value[seg]?.[index]
    const nextLon = Number(lon)
    const nextLat = Number(lat)

    if (!point) return false
    if (!Number.isFinite(nextLon) || !Number.isFinite(nextLat)) return false
    if (nextLon < -180 || nextLon > 180 || nextLat < -90 || nextLat > 90) return false

    // Точку отпустили там же, где взяли: правки не было
    if (Math.abs(point[0] - nextLon) < 1e-9 && Math.abs(point[1] - nextLat) < 1e-9) {
      return false
    }

    const next = segments.value.slice()
    const points = segments.value[seg].slice()

    points[index] = [nextLon, nextLat, point[2], point[3]]
    next[seg] = points

    commit(next)

    // Перетаскиваемая точка остаётся выбранной: маркер и подпись не «прыгают»
    selected.value = { seg, index }

    return true
  }

  // Добавление точки кликом по карте. Точка встаёт в ближайшее место линии: между
  // теми двумя соседними точками, к отрезку которых клик ближе всего, — так трек
  // не «перескакивает» через полкарты. Клик за концом линии дописывает точку в
  // конец трека, а клик перед началом — в начало: иначе продление вставлялось бы
  // перед последней точкой и линия делала бы петлю назад. Высота и время берутся
  // по соседям; сервер при сохранении всё равно пересчитает метрики и перепишет GPX.
  // toleranceMeters — радиус попадания в существующую точку: клик по маркеру не
  // создаёт дубль, а просто выбирает точку.
  // Возвращает { seg, index, existing, edge }, где edge — 'start'/'end', если точка
  // встала на край трека, и null, если между соседями
  function addPoint(lon, lat, toleranceMeters = 0) {
    const nextLon = Number(lon)
    const nextLat = Number(lat)

    if (!Number.isFinite(nextLon) || !Number.isFinite(nextLat)) return null
    if (nextLon < -180 || nextLon > 180 || nextLat < -90 || nextLat > 90) return null

    // Новый трек начинается с пустого состояния: первая точка открывает первую
    // линию, а дальше клики работают как обычно — дописываются в её конец
    if (!segments.value.some((segment) => segment.length)) {
      commit([[[nextLon, nextLat, null, null]]])
      selected.value = { seg: 0, index: 0 }

      return { seg: 0, index: 0, existing: false, edge: 'start' }
    }

    const gap = nearestLineGap(segments.value, nextLon, nextLat)

    if (!gap) return null

    if (gap.nearest && toleranceMeters > 0 && gap.nearest.distance <= toleranceMeters) {
      boxSelection.value = []
      selected.value = { seg: gap.nearest.seg, index: gap.nearest.index }

      return { ...selected.value, existing: true }
    }

    const points = segments.value[gap.seg]
    // Клик мимо конца линии (или сегмент из одной точки) — точка дописывается в
    // конец сегмента, мимо начала — в начало. Проекция raw считалась без прижатия
    // к концам отрезка, поэтому значение за его пределами и означает «мимо»
    const append = gap.single || (gap.raw >= 1 && gap.index === points.length - 2)
    const prepend = !append && gap.raw <= 0 && gap.index === 0
    const index = append ? points.length : prepend ? 0 : gap.index + 1
    // Соседи новой точки: у середины линии их два, у крайней точки — один
    const before = points[index - 1] ?? null
    const after = points[index] ?? null
    const next = segments.value.slice()

    next[gap.seg] = points.slice()
    next[gap.seg].splice(index, 0, [
      nextLon,
      nextLat,
      neighborValue(before, after, 2, gap.t, 1),
      neighborValue(before, after, 3, gap.t, 0)
    ])

    commit(next)

    // Новая точка сразу выбрана: подпись под картой показывает её координаты
    selected.value = { seg: gap.seg, index }

    return {
      ...selected.value,
      existing: false,
      edge: append ? 'end' : prepend ? 'start' : null
    }
  }

  function selectPoint(seg, index) {
    if (!segments.value[seg]?.[index]) return

    // Клик по точке заменяет групповое выделение одиночным
    boxSelection.value = []
    selected.value = { seg, index }
  }

  function setMode(next) {
    mode.value = next
    clearSelection()
  }

  // Поиск «битых» точек по сегментам. Тяжёлый трек может занять сотни миллисекунд,
  // поэтому даём браузеру перерисовать состояние «Ищем…» и раз в несколько
  // сегментов уступаем главному потоку
  async function findBrokenPoints() {
    if (isFindingBroken.value) return broken.value.length

    isFindingBroken.value = true

    const settings = normalizeBrokenOptions(options)

    try {
      await new Promise((resolve) => setTimeout(resolve, 0))

      const found = []
      const list = segments.value

      for (let seg = 0; seg < list.length; seg += 1) {
        const points = list[seg]

        if (points.length > 2) {
          for (const index of findBrokenPointsInSegment(points, settings)) {
            found.push({ seg, index })
          }
        }

        if (seg % 8 === 7) await new Promise((resolve) => setTimeout(resolve, 0))
      }

      broken.value = found

      return found.length
    } finally {
      isFindingBroken.value = false
    }
  }

  function undo() {
    if (!canUndo.value) return false

    const index = historyIndex.value - 1

    segments.value = history[index].before
    historyIndex.value = index
    selected.value = null
    boxSelection.value = []
    clearBroken()

    return true
  }

  function redo() {
    if (!canRedo.value) return false

    const index = historyIndex.value

    segments.value = history[index].after
    historyIndex.value = index + 1
    selected.value = null
    boxSelection.value = []
    clearBroken()

    return true
  }

  function markSaved() {
    savedIndex.value = historyIndex.value
  }

  // Сменили пороги — старые кандидаты посчитаны по другим правилам
  watch(options, clearBroken, { deep: true })

  return {
    segments,
    mode,
    selected,
    broken,
    boxSelection,
    options,
    isFindingBroken,
    restOptions,
    pointCount,
    lineSegmentCount,
    brokenCount,
    boxCount,
    canUndo,
    canRedo,
    isDirty,
    resetState,
    clearSelection,
    clearBoxSelection,
    clearBroken,
    selectPoint,
    selectPointsInBox,
    setMode,
    removePoints,
    removeSelected,
    removeBoxSelection,
    removeBrokenPoints,
    removeRestPoints,
    movePoint,
    addPoint,
    findBrokenPoints,
    undo,
    redo,
    markSaved,
    segmentsForSave: () => editorSegmentsForSave(segments.value)
  }
}
