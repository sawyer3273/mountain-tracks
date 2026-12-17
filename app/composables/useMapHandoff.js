// Видимая область обычной карты, которую 3D-обзор забирает при переключении вида:
// Leaflet-карта и MapLibre-обзор сменяют друг друга, поэтому место на карте они
// передают друг другу через общее состояние (в пределах сеанса)
export function useMapHandoff() {
  const mapHandoff = useState('map:view-handoff', () => null)

  // view: { center: [долгота, широта], zoom } — центр в порядке MapLibre
  function setMapHandoff(view) {
    const center = Array.isArray(view?.center) ? view.center.map(Number) : []
    const zoom = Number(view?.zoom)

    if (center.length !== 2 || !center.every(Number.isFinite) || !Number.isFinite(zoom)) return

    mapHandoff.value = { center, zoom }
  }

  return { mapHandoff: readonly(mapHandoff), setMapHandoff }
}
