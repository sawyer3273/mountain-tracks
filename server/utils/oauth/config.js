import { useRuntimeConfig } from '#imports'
import { OAUTH_PROVIDERS } from '#shared/utils/oauth'

// Настройки OAuth-провайдеров. Секреты живут только в окружении или в серверной
// части runtimeConfig: в public-конфиг и клиентский бандл они не попадают.
// Адрес возврата всегда берётся из конфига — из query или тела запроса его принять
// нельзя, поэтому подменить redirect_uri нельзя.

const DEFAULT_VK_SCOPE = 'vkid.personal_info email'
const YANDEX_SCOPE = 'login:info login:email login:avatar'

function envValue(name) {
  const value = process.env[name]

  return typeof value === 'string' ? value.trim() : ''
}

function runtimeOAuthConfig() {
  const config = useRuntimeConfig()

  return config?.oauth && typeof config.oauth === 'object' ? config.oauth : {}
}

function isAllowedRedirectUri(value) {
  if (!value) return false

  try {
    const url = new URL(value)
    if (url.protocol === 'https:') return true
    if (url.protocol !== 'http:') return false

    // http допускаем только для локальной разработки
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
  } catch {
    return false
  }
}

export function getOAuthProviderConfig(provider) {
  if (!OAUTH_PROVIDERS.includes(provider)) return null

  const runtime = runtimeOAuthConfig()

  if (provider === 'vk') {
    const clientId = envValue('VK_CLIENT_ID') || String(runtime.vkClientId ?? '').trim()
    const redirectUri = envValue('VK_REDIRECT_URI') || String(runtime.vkRedirectUri ?? '').trim()
    const scope =
      envValue('VK_SCOPE') || String(runtime.vkScope ?? '').trim() || DEFAULT_VK_SCOPE

    if (!clientId || !isAllowedRedirectUri(redirectUri)) return null

    return { provider, clientId, redirectUri, scope }
  }

  const clientId = envValue('YANDEX_CLIENT_ID') || String(runtime.yandexClientId ?? '').trim()
  const clientSecret =
    envValue('YANDEX_CLIENT_SECRET') || String(runtime.yandexClientSecret ?? '').trim()
  const redirectUri =
    envValue('YANDEX_REDIRECT_URI') || String(runtime.yandexRedirectUri ?? '').trim()

  if (!clientId || !isAllowedRedirectUri(redirectUri)) return null

  // При PKCE секрет не обязателен, но если он задан — передаём его в Basic-заголовке
  return { provider, clientId, clientSecret, redirectUri, scope: YANDEX_SCOPE }
}

export function oauthProviderAvailability() {
  return {
    vk: Boolean(getOAuthProviderConfig('vk')),
    yandex: Boolean(getOAuthProviderConfig('yandex'))
  }
}
