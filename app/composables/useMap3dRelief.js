import {
  RELIEF_ERROR_MESSAGE,
  RELIEF_FAILURES,
  RELIEF_TIMEOUT,
  elevationNeedle
} from '~/utils/map3d'

// Рельеф на 3D-карте: ждём плитки высот, ловим ошибки и решаем, когда сдаваться.
// Логика общая для Track3D и AllTracks3D: компонент только рисует сообщение и
// выключает 3D (тени, terrain, наклон камеры) в onFail.

export function useMap3dRelief({ elevationUrl, onFail } = {}) {
  const reliefError = ref('')
  const needle = elevationNeedle(elevationUrl)

  let timer = null
  let loaded = false
  let failures = 0

  function clearTimer() {
    if (!timer) return

    window.clearTimeout(timer)
    timer = null
  }

  // Плитка высот пришла: рельеф работает, таймер и счётчик ошибок больше не нужны
  function markLoaded() {
    loaded = true
    clearTimer()
  }

  function isLoaded() {
    return loaded
  }

  function fail() {
    if (reliefError.value) return

    reliefError.value = RELIEF_ERROR_MESSAGE
    clearTimer()
    onFail?.()
  }

  // Ждём плитки высот: ничего не пришло за RELIEF_TIMEOUT — рельеф считаем недоступным
  function startTimer() {
    clearTimer()
    timer = window.setTimeout(() => {
      timer = null
      if (!loaded) fail()
    }, RELIEF_TIMEOUT)
  }

  function isReliefSource(sourceId) {
    return sourceId === 'elevation' || sourceId === 'terrain'
  }

  // Ошибки плиток: рельеф узнаём по источнику или по адресу плиток высот в тексте ошибки
  function onMapError(event) {
    const sourceId = event?.sourceId ?? event?.source?.id
    const text = `${event?.error?.message ?? ''} ${event?.error?.url ?? ''}`
    const isRelief = isReliefSource(sourceId) || (needle && text.includes(needle))

    if (!isRelief) return
    // Одна ошибка ничего не значит: отменённые запросы (камера уехала при облёте или
    // сбросе вида) MapLibre тоже отдаёт ошибкой с пустым статусом, а уже загруженная
    // плитка доказывает, что рельеф работает
    if (loaded) return

    failures += 1
    if (failures >= RELIEF_FAILURES) fail()
  }

  // Первая загруженная плитка высот — рельеф работает, таймер больше не нужен
  function onSourceData(event) {
    if (loaded || !isReliefSource(event?.sourceId)) return
    // Считаем рельеф пришедшим и по одной плитке: ждать весь источник не нужно
    if (!event.tile && !event.isSourceLoaded) return

    markLoaded()
  }

  // Подписка на события карты; возвращает функцию отписки
  function attach(map) {
    map.on('error', onMapError)
    map.on('sourcedata', onSourceData)
    // Плитки высот могли не начать грузиться вовсе — на этот случай таймер уже идёт
    startTimer()

    return () => {
      map.off('error', onMapError)
      map.off('sourcedata', onSourceData)
      clearTimer()
    }
  }

  return { reliefError, startTimer, clearTimer, markLoaded, isLoaded, fail, attach }
}
