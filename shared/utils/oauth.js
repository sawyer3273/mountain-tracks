// Общие правила входа через VK ID и Яндекс ID: список провайдеров, названия,
// проверка адреса возврата и понятные тексты ошибок для клиента и сервера.

export const OAUTH_PROVIDERS = ['vk', 'yandex']

export const OAUTH_PROVIDER_NAMES = {
  vk: 'VK ID',
  yandex: 'Яндекс ID'
}

export function isOAuthProvider(value) {
  return typeof value === 'string' && OAUTH_PROVIDERS.includes(value)
}

export function oauthProviderName(provider) {
  return isOAuthProvider(provider) ? OAUTH_PROVIDER_NAMES[provider] : 'провайдер'
}

// Возврат после входа разрешаем только на внутренние пути сайта: адрес вида
// //evil.example, https://… и пути с управляющими символами или обратным слешем
// отбрасываем, чтобы параметр next не превратился в открытый редирект
export function normalizeNextPath(value, fallback = '/map') {
  if (typeof value !== 'string') return fallback

  const raw = value.trim()
  if (!raw || raw.length > 500) return fallback
  if (!raw.startsWith('/') || raw.startsWith('//')) return fallback
  if (raw.includes('\\') || /[\u0000-\u001f\u007f]/.test(raw)) return fallback

  try {
    const url = new URL(raw, 'https://trekaem.local')
    if (url.origin !== 'https://trekaem.local') return fallback

    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}

const OAUTH_ERROR_TEXTS = {
  cancelled: (name) => `Вход через ${name} отменён. Можно попробовать снова или войти по паролю.`,
  expired: () => 'Время ожидания входа истекло. Попробуйте снова.',
  invalid_state: (name) => `Не удалось подтвердить вход через ${name}. Попробуйте снова.`,
  provider_failed: (name) => `Не удалось войти через ${name}. Попробуйте снова позже.`,
  not_configured: (name) => `Вход через ${name} пока не настроен.`,
  too_many: () => 'Слишком много попыток входа. Попробуйте позже.',
  blocked: () => 'Аккаунт заблокирован.',
  already_linked_other: (name) => `Этот аккаунт ${name} уже привязан к другому профилю.`,
  provider_already_linked_to_you: (name) =>
    `К вашему профилю уже привязан другой аккаунт ${name}.`,
  last_method: () =>
    'Нельзя отвязать последний способ входа. Сначала задайте пароль или привяжите другой способ.',
  link_requires_login: (name) => `Чтобы привязать ${name}, войдите в аккаунт.`
}

export function oauthErrorMessage(code, provider) {
  const name = oauthProviderName(provider)
  const formatter = OAUTH_ERROR_TEXTS[code]

  return formatter ? formatter(name) : `Не удалось выполнить вход через ${name}. Попробуйте снова.`
}
