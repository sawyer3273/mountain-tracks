import {
  FLIGHT_CURSOR_ID,
  FLIGHT_DURATION,
  FLIGHT_PITCH,
  bearingBetween,
  buildFlightPath,
  flightCursorGeoJson,
  pointAt,
  smoothAngle
} from '~/utils/map3d'

// Облёт трека на MapLibre: камера идёт по линии, а курсор-шарик показывает текущую
// точку. Логика общая для Track3D (один трек) и AllTracks3D (выбранный трек в обзоре):
// компонент даёт карту, точки и наклон камеры, всё остальное делает композабл.

export function useTrack3dFlight({ getMap, getPoints, getPitch, cursorSourceId = FLIGHT_CURSOR_ID } = {}) {
  const isFlying = ref(false)

  let path = null
  let frame = null
  let startedAt = 0
  let bearing = 0
  let zoom = 12

  // Курсор в текущей точке облёта: пустой источник, когда облёта нет
  function setCursor(center) {
    const source = getMap()?.getSource(cursorSourceId)

    if (source?.setData) source.setData(flightCursorGeoJson(center))
  }

  function stop() {
    if (frame) window.cancelAnimationFrame(frame)

    frame = null
    path = null
    isFlying.value = false
    setCursor(null)
  }

  function step(now) {
    frame = null
    const map = getMap()

    if (!map || !path) {
      stop()

      return
    }

    const progress = Math.min(1, (now - startedAt) / FLIGHT_DURATION)
    const distance = path.total * progress
    const center = pointAt(path, distance)
    // Курс смотрим чуть вперёд по треку — камера «едет» вдоль линии, а не боком
    const aheadBearing = bearingBetween(center, pointAt(path, distance + path.total * 0.02))

    if (aheadBearing !== null) bearing = smoothAngle(bearing, aheadBearing, 0.12)

    map.jumpTo({
      center,
      bearing,
      // Без рельефа наклон камеры даёт пустое небо у горизонта — летим сверху
      pitch: getPitch?.() ?? FLIGHT_PITCH,
      zoom
    })
    setCursor(center)

    if (progress >= 1) {
      stop()

      return
    }

    frame = window.requestAnimationFrame(step)
  }

  // zoom можно передать явно: в обзоре всех треков он зависит от выбранного трека
  function start({ zoom: zoomOverride } = {}) {
    const map = getMap()
    const points = getPoints?.()

    if (!map || !Array.isArray(points) || points.length < 2) return false

    const built = buildFlightPath(points)

    if (!built.total) return false

    stop()

    path = built
    startedAt = performance.now()
    bearing = bearingBetween(points[0], pointAt(built, built.total * 0.03)) ?? map.getBearing()
    zoom = zoomOverride ?? Math.min(15, Math.max(11.5, map.getZoom() + 1))
    isFlying.value = true
    frame = window.requestAnimationFrame(step)

    return true
  }

  function toggle(options) {
    if (isFlying.value) {
      stop()

      return
    }

    start(options)
  }

  return { isFlying, start, stop, toggle }
}
