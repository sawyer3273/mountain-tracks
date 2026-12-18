import { groupTracksByYear, sortTracksByDate } from '#shared/utils/trackDate'

// Сводка по трекам для панели списка: сколько всего пройдено, набрано и сожжено —
// и те же числа по годам. Считаем по метаданным, которые уже лежат в списке, поэтому
// отдельный запрос к серверу не нужен: длину, набор высоты и время посчитал сервер
// при загрузке трека (см. server/utils/trackMetrics.js).

function isPositive(value) {
  return Number.isFinite(value) && value > 0
}

// Общие числа по списку треков. Калории зависят от веса в профиле, поэтому их
// считает переданная функция — та же, что показывает число в строке трека:
// сумма в сводке сходится со строками списка, а после смены веса пересчитывается.
// kcal = null, если посчитать нечем (нет веса в профиле или длины у треков)
export function summarizeTracks(tracks, kcalOf = () => null) {
  // Заявки на чужой трек в сводку не идут: владелец ещё не подтвердил участие,
  // и трек не должен прибавлять километры и калории к своим
  const list = (Array.isArray(tracks) ? tracks : []).filter(
    (track) => track?.participationStatus !== 'pending'
  )

  let distanceKm = 0
  let ascentM = 0
  let kcal = 0
  let kcalTracks = 0

  for (const track of list) {
    const distance = Number(track?.distanceKm)
    const ascent = Number(track?.ascentM)

    if (isPositive(distance)) distanceKm += distance
    if (isPositive(ascent)) ascentM += ascent

    const trackKcal = Number(kcalOf(track))

    if (isPositive(trackKcal)) {
      kcal += trackKcal
      kcalTracks += 1
    }
  }

  return {
    count: list.length,
    distanceKm,
    ascentM,
    kcal: kcalTracks ? kcal : null
  }
}

// Те же числа по годам. Группы — из shared/utils/trackDate.js: подписи годов
// в сводке совпадают с заголовками групп списка, а треки без даты идут отдельно.
// Сортировка нужна, потому что groupTracksByYear ждёт список по дате: иначе
// один и тот же год мог бы попасть в две группы
export function summarizeTracksByYear(tracks, kcalOf = () => null) {
  const sorted = sortTracksByDate(Array.isArray(tracks) ? tracks : [])

  return groupTracksByYear(sorted).map((group) => ({
    key: group.key,
    year: group.year,
    stats: summarizeTracks(group.tracks, kcalOf)
  }))
}
