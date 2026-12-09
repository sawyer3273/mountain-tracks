// Подписи под фото в модалке на весь экран: кто загрузил снимок и когда он снят.
// Дата съёмки приходит из EXIF в UTC — показываем её в часовом поясе браузера

const TAKEN_AT_FORMAT = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})

// «29.06.2024, 09:53». Пустая строка — даты съёмки нет или она битая
export function formatPhotoTakenAt(takenAt) {
  if (!takenAt) return ''

  const date = new Date(takenAt)

  return Number.isNaN(date.getTime()) ? '' : TAKEN_AT_FORMAT.format(date)
}

// Строки подписи: дата съёмки и автор — тот, кто загрузил фото. Пустой массив,
// если показать нечего: тогда модалка обходится без подписи
export function photoMetaLines(photo) {
  const takenAt = formatPhotoTakenAt(photo?.takenAt)
  const lines = []

  if (takenAt) lines.push(`Снято: ${takenAt}`)
  if (photo?.authorName) lines.push(`Автор: ${photo.authorName}`)

  return lines
}
