import { AVATAR_MAX_BYTES } from '#shared/utils/publicProfile'
import { setUserAvatarKey } from '../authIdentities'
import { avatarUploadError, renderAvatarVariants, storeAvatarVariants } from '../avatar'
import { clearProfileCache } from '../profileData'
import { isStorageConfigured } from '../s3'

// Аватар из соцсети сохраняем тем же механизмом, что и загруженный вручную:
// скачиваем картинку, перекодируем sharp в WebP трёх размеров и кладём в S3.
// Если S3 не настроен или скачать не удалось — аккаунт остаётся с инициалами,
// внешний адрес в базу не пишем. Домен источника проверяем по белому списку.

const ALLOWED_AVATAR_HOSTS = {
  yandex: ['avatars.yandex.net'],
  vk: ['userapi.com', 'vk.com', 'vk.ru', 'vkuserphoto.ru']
}

function hostAllowed(hostname, provider) {
  const allowed = ALLOWED_AVATAR_HOSTS[provider] || []

  return allowed.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))
}

export async function saveProviderAvatar(userId, provider, url) {
  if (!url || !isStorageConfigured()) return null

  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return null
  }

  if (parsed.protocol !== 'https:' || !hostAllowed(parsed.hostname.toLowerCase(), provider)) {
    return null
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10000)

  try {
    const response = await fetch(parsed.toString(), {
      redirect: 'error',
      signal: controller.signal
    })

    if (!response.ok) return null

    const contentType = String(response.headers.get('content-type') || '').toLowerCase()
    if (contentType && !contentType.startsWith('image/')) return null

    const contentLength = Number(response.headers.get('content-length') || 0)
    if (Number.isFinite(contentLength) && contentLength > AVATAR_MAX_BYTES) return null

    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > AVATAR_MAX_BYTES || avatarUploadError(buffer)) return null

    const variants = await renderAvatarVariants(buffer)
    const prefix = await storeAvatarVariants(String(userId), variants)

    setUserAvatarKey(userId, prefix)
    clearProfileCache()

    return prefix
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
