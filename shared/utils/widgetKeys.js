// Ключ виджета — публичный идентификатор клиента: он лежит в коде вставки на
// чужой странице, поэтому секретом не является. Права ограничивают домены
// (shared/utils/widgetDomains.js) и активность виджета.
//
// Формат один на клиенте и сервере: 32 символа 0-9a-f (16 байт в hex).
// Кабинет проверяет ввод до отправки, сервер — до запроса к базе
export const WIDGET_KEY_LENGTH = 32
export const WIDGET_KEY_RE = /^[0-9a-f]{32}$/
export const WIDGET_KEY_INVALID_MESSAGE = 'Ключ виджета: 32 символа 0-9 и a-f'

export function normalizeWidgetKey(value) {
  return String(value ?? '').trim().toLowerCase()
}

export function isValidWidgetKey(value) {
  return WIDGET_KEY_RE.test(normalizeWidgetKey(value))
}

// Ключ для формы: невалидный запрос превращаем в пустую строку, чтобы сервер
// вернул понятную ошибку, а не искал в базе мусор
export function readWidgetKey(value) {
  const key = normalizeWidgetKey(value)

  return isValidWidgetKey(key) ? key : ''
}
