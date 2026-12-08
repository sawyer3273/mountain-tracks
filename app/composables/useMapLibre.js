import { MAX_PARALLEL_TILES } from '~/utils/map3d'

// MapLibre GL грузится динамически и один раз на страницу: и 3D-вид одного трека,
// и режим «все треки в 3D» берут модуль отсюда. В серверный бандл и в основную
// Leaflet-карту он при этом не попадает — импорт случается только по вызову в onMounted.

let loader = null

export function loadMapLibre() {
  if (!loader) {
    loader = (async () => {
      const [module] = await Promise.all([
        import('maplibre-gl'),
        // CSS MapLibre — тем же шагом: до открытия 3D-карты он не нужен
        import('maplibre-gl/dist/maplibre-gl.css')
      ])
      const maplibregl = module.default ?? module

      // В сборке import.meta.url указывает на чанк приложения, и MapLibre не находит
      // свой файл воркера рядом с собой: подставляем адрес, который отдаёт сборщик
      try {
        const workerModule = await import('maplibre-gl/dist/maplibre-gl-worker.mjs?url')

        maplibregl.setWorkerUrl?.(workerModule.default ?? workerModule)
      } catch {
        // Не вышло — MapLibre поищет воркер рядом со своим модулем (так работает в dev)
      }

      // Одновременно грузим ограниченное число плиток: на мобильной сети
      // десятки параллельных запросов высот и подложки душат друг друга
      maplibregl.setMaxParallelImageRequests?.(MAX_PARALLEL_TILES)

      return maplibregl
    })().catch((error) => {
      // Неудачную попытку не кэшируем: следующее открытие 3D попробует снова
      loader = null

      throw error
    })
  }

  return loader
}
