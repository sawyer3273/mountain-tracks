// Админы сервиса: users.is_admin плюс bootstrap-список из ADMIN_LOGINS.
// Переменная окружения нужна, чтобы назначить первого админа без правки базы
// руками; дальше флажок ставится в кабинете /admin.

export const ADMIN_LOGINS_ENV = 'ADMIN_LOGINS'

// Логины через запятую, пробел или точку с запятой; регистр не важен
export function adminLogins() {
  return String(process.env[ADMIN_LOGINS_ENV] ?? '')
    .split(/[\s,;]+/)
    .map((login) => login.trim().toLowerCase())
    .filter(Boolean)
}

export function isAdminUser(user) {
  if (!user) return false
  if (user.isAdmin) return true

  const login = String(user.login ?? '').trim().toLowerCase()

  return Boolean(login) && adminLogins().includes(login)
}
