// Правила совпадают с серверными (server/utils/passwords.js и server/utils/email.js):
// клиент проверяет ввод до отправки, сервер повторяет проверку
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 200
export const PASSWORD_RULE = `От ${PASSWORD_MIN_LENGTH} до ${PASSWORD_MAX_LENGTH} символов`
export const EMAIL_INVALID_MESSAGE = 'Укажите корректный email, например name@example.com'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z0-9-]{2,}$/i
const EMAIL_MAX_LENGTH = 254

// Длину пароля проверяем сразу при вводе: пустое поле ошибкой не считаем
export function validatePassword(password) {
  if (!password) return ''

  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Пароль должен быть не короче ${PASSWORD_MIN_LENGTH} символов`
  }

  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Пароль должен быть не длиннее ${PASSWORD_MAX_LENGTH} символов`
  }

  return ''
}

// Пароль нужной длины — по тем же границам, что и на сервере
export function isPasswordComplete(password) {
  return password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH
}

// Повтор пароля: защищает от опечатки, из-за которой потом не войти
export function validatePasswordRepeat(password, repeat) {
  if (!repeat) return ''

  return password === repeat ? '' : 'Пароли не совпадают'
}

export function validateEmail(email) {
  const value = String(email ?? '').trim()

  if (!value) return EMAIL_INVALID_MESSAGE

  return value.length <= EMAIL_MAX_LENGTH && EMAIL_RE.test(value) ? '' : EMAIL_INVALID_MESSAGE
}

// На сервер email уходит в нижнем регистре — так он и хранится
export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase()
}
