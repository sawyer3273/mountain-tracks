import { defineEventHandler, getQuery } from 'h3'
import { fail } from '../../utils/apiResponse'
import { distanceToLinesMeters } from '../../utils/photoGeo'
import { findTrackCandidates, loadTrackGeometries } from '../../utils/photoLinking'
import { getSessionUser } from '../../utils/session'

// Треки рядом с точкой: список для ручного выбора привязки в редакторе фото.
// Радиус по умолчанию 5 км — в него попадают все треки, проходящие рядом с местом
// съёмки, а не только ближайший: в редакторе видно расстояние до линии, поэтому
// выбрать можно осознанно. Точка приходит в запросе, а не берётся у фото: место в
// редакторе переставляется, и список должен пересчитываться по новому месту
const NEARBY_RADIUS_M = 5000
const MAX_RADIUS_M = 20000

function parseCoordinate(raw, min, max) {
  if (typeof raw !== 'string' || !raw.trim()) return null

  const value = Number(raw)

  return Number.isFinite(value) && value >= min && value <= max ? value : null
}

export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  const query = getQuery(event)
  const lat = parseCoordinate(query.lat, -90, 90)
  const lng = parseCoordinate(query.lng, -180, 180)

  if (lat === null) return fail(event, 400, 'Некорректная широта')
  if (lng === null) return fail(event, 400, 'Некорректная долгота')

  const radius = Number(query.radius)
  const radiusM =
    Number.isFinite(radius) && radius > 0
      ? Math.min(MAX_RADIUS_M, Math.max(1, radius))
      : NEARBY_RADIUS_M

  const tracks = await loadTrackGeometries(user.id)
  const candidates = findTrackCandidates(tracks, lat, lng, radiusM)

  // Текущая привязка фото может быть и дальше радиуса: без неё в списке не было бы
  // выбранного значения, поэтому добавляем её с настоящим расстоянием до линии.
  // null — у трека нет геометрии (файл потерян), расстояние неизвестно
  const include = typeof query.include === 'string' ? query.include : ''
  if (include && !candidates.some((candidate) => candidate.id === include)) {
    const current = tracks.find((track) => track.id === include)

    if (current) {
      candidates.unshift({
        id: current.id,
        name: current.name,
        distanceM: current.lines.length
          ? Math.round(distanceToLinesMeters(lat, lng, current.lines))
          : null
      })
    }
  }

  return { radiusM, tracks: candidates }
})
