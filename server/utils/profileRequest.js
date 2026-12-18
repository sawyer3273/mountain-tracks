import { setResponseStatus } from 'h3'
import { fail } from './apiResponse'
import {
  findUserByIdentifier,
  findUserByUsername,
  findUsernameRedirect,
  profileAccess
} from './profile'
import { getSessionUser } from './session'

// Общая проверка доступа к публичному профилю для новых /api/users/:username/*.
// Возвращает либо контекст, либо готовый ответ/редирект. Все проверки приватности
// живут здесь и повторяются на каждом эндпоинте — интерфейсу сервер не доверяет.
export async function resolveProfileContext(event, slug, { legacy = false } = {}) {
  const viewer = await getSessionUser(event)
  const target = legacy ? findUserByIdentifier(slug) : findUserByUsername(slug)

  if (!target) {
    if (!legacy) {
      const redirectTo = findUsernameRedirect(slug)
      if (redirectTo) return { redirectTo: `/u/${encodeURIComponent(redirectTo)}` }
    }

    return { error: fail(event, 404, 'Пользователь не найден') }
  }

  const access = profileAccess(target, viewer)
  if (!access.allowed) {
    setResponseStatus(event, 403)

    return {
      target,
      viewer,
      access,
      error: {
        ok: false,
        hidden: access.reason === 'hidden',
        membersOnly: access.reason === 'members',
        reason: access.reason,
        message:
          access.reason === 'hidden'
            ? 'Профиль скрыт'
            : 'Профиль доступен только вошедшим'
      }
    }
  }

  return { target, viewer, access }
}

// Блок выключен владельцем в настройках приватности: чужим не отдаём даже по
// прямому запросу. Владельцу собственные данные вернуть можно — он их и так видит
export function blockDenied(event, context, blockName, message) {
  const enabled = context.target[blockName] !== false
  if (enabled || context.access?.isOwner) return null

  setResponseStatus(event, 403)

  return { ok: false, blockHidden: true, message }
}
