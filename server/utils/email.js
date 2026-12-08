// Формат email проверяем простым шаблоном: полная валидация по RFC тут не нужна —
// письмо уходит только на адрес, который уже лежит в файле пользователей
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z0-9-]{2,}$/i
const EMAIL_MAX_LENGTH = 254

export const EMAIL_INVALID_MESSAGE = 'Укажите корректный email, например name@example.com'

// В хранилище email попадает только в нижнем регистре: поиск и сброс не зависят от регистра
export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export function isValidEmail(email) {
  return (
    typeof email === 'string' && email.length <= EMAIL_MAX_LENGTH && EMAIL_RE.test(email)
  )
}
