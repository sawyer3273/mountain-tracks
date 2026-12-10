import { createError } from 'h3'

// Проверка точек, пришедших из редактора трека.
// Клиент шлёт сегменты в компактном виде: [[[lon, lat, ele, time], ...], ...],
// где ele и time могут быть null. Сервер не доверяет клиенту: координаты должны
// быть в допустимых диапазонах, точки — числом и не больше лимита, иначе трек
// легко превратить в файл на гигабайт или в «точку» на Луне.

// Больше точек в треке не бывает: 200 000 — это ~8 МБ GPX, лимит загрузки тот же
export const MAX_TRACK_POINTS = 200000
// Сегментов больше, чем паузы в одном походе, не бывает
const MAX_SEGMENTS = 500
// Время точки: от 1900 до 2100 года — остальное почти наверняка ошибка EXIF/GPX
const MIN_TIME_MS = Date.parse('1900-01-01T00:00:00Z')
const MAX_TIME_MS = Date.parse('2100-01-01T00:00:00Z')
const MIN_ELEVATION_M = -12000
const MAX_ELEVATION_M = 12000

function invalid(message) {
  return createError({ statusCode: 400, message })
}

function readCoordinate(value, min, max) {
  const number = Number(value)

  return Number.isFinite(number) && number >= min && number <= max ? number : null
}

// Нормализованные сегменты: только конечные числа, сегменты короче двух точек
// отбрасываются (после удаления в них могла остаться одна точка)
export function normalizeEditorSegments(input) {
  if (!Array.isArray(input)) {
    throw invalid('Передайте точки трека: { segments: [[[lon, lat, ele, time], ...]] }')
  }

  if (input.length > MAX_SEGMENTS) {
    throw invalid(`Сегментов не может быть больше ${MAX_SEGMENTS}`)
  }

  const segments = []
  let total = 0

  input.forEach((segment, segIndex) => {
    if (!Array.isArray(segment)) {
      throw invalid(`Сегмент ${segIndex + 1} должен быть массивом точек`)
    }

    const points = []

    segment.forEach((point, pointIndex) => {
      if (!Array.isArray(point) || point.length < 2) {
        throw invalid(`Точка ${pointIndex + 1} в сегменте ${segIndex + 1} должна быть [lon, lat]`)
      }

      const lon = readCoordinate(point[0], -180, 180)
      const lat = readCoordinate(point[1], -90, 90)

      if (lon === null || lat === null) {
        throw invalid(`Некорректные координаты точки ${pointIndex + 1} в сегменте ${segIndex + 1}`)
      }

      const elevation = point[2] === null || point[2] === undefined || point[2] === ''
        ? null
        : Number(point[2])

      if (
        elevation !== null &&
        (!Number.isFinite(elevation) ||
          elevation < MIN_ELEVATION_M ||
          elevation > MAX_ELEVATION_M)
      ) {
        throw invalid(`Некорректная высота точки ${pointIndex + 1} в сегменте ${segIndex + 1}`)
      }

      let time = null

      if (point[3] !== null && point[3] !== undefined && point[3] !== '') {
        time = Number(point[3])

        if (!Number.isFinite(time) || time < MIN_TIME_MS || time > MAX_TIME_MS) {
          throw invalid(`Некорректное время точки ${pointIndex + 1} в сегменте ${segIndex + 1}`)
        }

        // Время — миллисекунды; дробные доли не нужны и только раздувают GPX
        time = Math.round(time)
      }

      points.push([lon, lat, elevation, time])
    })

    total += points.length

    if (total > MAX_TRACK_POINTS) {
      throw createError({
        statusCode: 413,
        message: `В треке не может быть больше ${MAX_TRACK_POINTS} точек`
      })
    }

    // Одна точка — не линия: такой сегмент карте и метрикам не нужен
    if (points.length > 1) segments.push(points)
  })

  if (!segments.length) {
    throw invalid('В треке должно остаться не меньше двух точек')
  }

  return segments
}
