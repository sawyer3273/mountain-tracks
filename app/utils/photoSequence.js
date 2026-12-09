// Порядок фото для стрелок в превью на 3D-карте.
// Внутри одного трека снимки идут по времени съёмки — это и есть направление
// движения по треку. Снимки без трека листаются отдельной группой, а без даты
// съёмки встают по времени загрузки

function photoTime(photo) {
  const time = Date.parse(photo.takenAt ?? photo.createdAt ?? '')

  return Number.isNaN(time) ? 0 : time
}

// Фото одного трека — одна последовательность; у снимков без трека ключ пустой
function sequenceKey(photo) {
  return photo.trackId ?? ''
}

// Соседи снимка вдоль трека. Нет следующего или предыдущего — null: стрелку
// в этом направлении не показываем. photos — те же снимки, что уже стоят на карте
export function photoNeighbours(photos, photo) {
  if (!photo) return { prev: null, next: null }

  const key = sequenceKey(photo)
  const sequence = (photos ?? [])
    .filter((item) => sequenceKey(item) === key)
    .sort((a, b) => photoTime(a) - photoTime(b) || String(a.id).localeCompare(String(b.id)))
  const index = sequence.findIndex((item) => item.id === photo.id)

  if (index < 0) return { prev: null, next: null }

  return { prev: sequence[index - 1] ?? null, next: sequence[index + 1] ?? null }
}
