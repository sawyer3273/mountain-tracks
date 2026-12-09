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

// Соседи снимка в ленте. Лента закольцована: после последнего снимка стрелка
// «следующее» ведёт на первый, а с первого «предыдущее» — на последний, поэтому
// стрелки видны всегда. Один снимок — листать некуда: оба соседа null
function neighbours(items, index) {
  if (index < 0 || items.length < 2) return { prev: null, next: null }

  const last = items.length - 1

  return {
    prev: items[index - 1] ?? items[last],
    next: items[index + 1] ?? items[0]
  }
}

// Последовательность, в которой стоит снимок, его номер в ней и соседи: нужно
// стрелкам и модалке на весь экран (счётчик «3 / 12»). photos — те же снимки,
// что уже стоят на карте. Фото не из списка — пустая последовательность и index -1
export function photoSequence(photos, photo) {
  if (!photo) return { items: [], index: -1, prev: null, next: null }

  const key = sequenceKey(photo)
  const items = (photos ?? [])
    .filter((item) => sequenceKey(item) === key)
    .sort((a, b) => photoTime(a) - photoTime(b) || String(a.id).localeCompare(String(b.id)))
  const index = items.findIndex((item) => item.id === photo.id)

  return { items, index, ...neighbours(items, index) }
}

// Соседи снимка вдоль трека по кругу: листать можно бесконечно в обе стороны
export function photoNeighbours(photos, photo) {
  const { prev, next } = photoSequence(photos, photo)

  return { prev, next }
}
