import { fail } from './apiResponse'
import { isAdminUser } from './admins'
import { getSessionUser } from './session'

// В /api/admin/* пускаем только админа: сначала обычная сессия, потом флажок
// users.is_admin или логин из ADMIN_LOGINS. Ответы для «гость» и «не админ»
// разные: это не секрет, а понятная подсказка
export async function requireAdmin(event) {
  const user = await getSessionUser(event)

  if (!user) return { user: null, error: fail(event, 401, 'Требуется вход') }
  if (!isAdminUser(user)) return { user: null, error: fail(event, 403, 'Нужны права администратора') }

  return { user, error: null }
}
