// Прореживание точек трека перед отрисовкой.
// Треки с сервера приходят уже прореженными (/api/tracks/:id/points), а этот модуль
// нужен клиенту для черновиков при загрузке файлов и для переноса треков из
// localStorage. Длина и набор высоты считаются по полному набору точек в parseGpx —
// их прореживание не касается.

// По умолчанию — каждая пятая точка
export const DEFAULT_TRACK_POINT_STEP = 5

// Настройка приходит строкой из окружения (NUXT_PUBLIC_TRACK_POINT_STEP) или
// числом из nuxt.config: 1 — рисовать все точки, пустое и некорректное
// значение означает значение по умолчанию
export function resolveTrackPointStep(value) {
  if (value === null || value === undefined || value === '') {
    return DEFAULT_TRACK_POINT_STEP
  }

  const step = Math.floor(Number(value))

  return Number.isFinite(step) && step >= 1 ? step : DEFAULT_TRACK_POINT_STEP
}

// Шаг прореживания из настроек приложения.
// Вызывать в setup: useRuntimeConfig требует контекст Nuxt
export function trackPointStep() {
  return resolveTrackPointStep(useRuntimeConfig().public.trackPointStep)
}

// Каждая N-я точка сегмента; первая и последняя остаются всегда, иначе линия
// начнётся или оборвётся не там, где начинается трек
export function decimateSegment(segment, step) {
  if (step <= 1 || segment.length <= 2) return segment

  const points = []

  for (let i = 0; i < segment.length - 1; i += step) {
    points.push(segment[i])
  }

  points.push(segment[segment.length - 1])

  return points
}

// Прореженные сегменты [lon, lat, ele]: на входе и на выходе — массив сегментов
export function decimateSegments(segments, step = DEFAULT_TRACK_POINT_STEP) {
  if (!Number.isFinite(step) || step <= 1) return segments

  return segments.map((segment) => decimateSegment(segment, step))
}
