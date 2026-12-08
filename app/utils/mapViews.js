// Виды карты для переключателя над картой: линии треков, тепловая карта и обзор
// всех треков в 3D. Общие для TrackMap.vue, AllTracks3D.vue и страницы index.vue,
// чтобы строковые значения не расходились по компонентам
export const VIEW_TRACKS = 'tracks'
export const VIEW_HEAT = 'heat'
// Обзор всех треков в 3D — не слой обычной карты, а отдельный режим страницы
export const VIEW_3D_TRACKS = '3d'

// Вид обычной карты: линии треков или тепловая карта (3D проверяется отдельно)
export function isMapView(value) {
  return value === VIEW_TRACKS || value === VIEW_HEAT
}
