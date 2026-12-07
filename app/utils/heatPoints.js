// Подготовка точек для теплового слоя (leaflet.heat).
// Между соседними точками трека досчитываем промежуточные, иначе линия на карте
// выглядит разорванной: у GPX-треков точки могут стоять через сотни метров.

// Шаг промежуточных точек — около 25 метров
export const HEAT_STEP_METERS = 25

const EARTH_RADIUS_METERS = 6371008.8

function toRadians(degrees) {
  return (degrees * Math.PI) / 180
}

// Расстояние между точками [lon, lat, ...] в метрах (формула гаверсинусов)
function distanceMeters([lon1, lat1], [lon2, lat2]) {
  const dLat = toRadians(lat2 - lat1)
  const dLon = toRadians(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)))
}

// Разбивает один сегмент трека на точки с шагом около stepMeters,
// на выходе — пары [lat, lon], как их ждёт leaflet.heat
export function interpolateSegment(segment, stepMeters = HEAT_STEP_METERS) {
  const points = []
  if (!segment?.length) return points

  const [firstLon, firstLat] = segment[0]
  if (Number.isFinite(firstLon) && Number.isFinite(firstLat)) {
    points.push([firstLat, firstLon])
  }

  for (let i = 1; i < segment.length; i++) {
    const [prevLon, prevLat] = segment[i - 1]
    const [nextLon, nextLat] = segment[i]

    if (![prevLon, prevLat, nextLon, nextLat].every(Number.isFinite)) continue

    // Сколько отрезков по stepMeters укладывается в текущий переход
    const steps = Math.ceil(distanceMeters([prevLon, prevLat], [nextLon, nextLat]) / stepMeters)

    for (let step = 1; step < steps; step++) {
      const ratio = step / steps
      points.push([
        prevLat + (nextLat - prevLat) * ratio,
        prevLon + (nextLon - prevLon) * ratio
      ])
    }

    points.push([nextLat, nextLon])
  }

  return points
}

// Точки теплового слоя по всем трекам списка
export function buildHeatPoints(tracks, stepMeters = HEAT_STEP_METERS) {
  const points = []

  for (const track of tracks ?? []) {
    for (const segment of track?.segments ?? []) {
      // push через цикл, чтобы не упереться в лимит аргументов на больших треках
      for (const point of interpolateSegment(segment, stepMeters)) {
        points.push(point)
      }
    }
  }

  return points
}
