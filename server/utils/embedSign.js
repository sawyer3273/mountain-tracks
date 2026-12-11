// Подпись адресов фото для виджета. Оригиналы наружу не отдаём вообще: чужой
// странице достаются только уменьшенные копии, и каждая ссылка живёт ограниченное
// время. Ссылку подписывает сервер своим секретом (WIDGET_SECRET), а /api/embed/photo
// проверяет подпись — без неё фото не открыть даже зная id и ключ виджета.
import { createHmac, timingSafeEqual } from 'node:crypto'

// Варианты копий: те же имена, что у /api/photos/[id]/[variant]
export const EMBED_PHOTO_VARIANTS = ['thumb', 'medium']

// Сколько живёт ссылка на фото. Час — с запасом на медленную чужую страницу,
// но и не «навсегда»: скопированная ссылка быстро протухает
export const EMBED_PHOTO_TTL_SECONDS_DEFAULT = 3600
const EMBED_PHOTO_TTL_SECONDS_MIN = 60
const EMBED_PHOTO_TTL_SECONDS_MAX = 24 * 60 * 60

export function embedPhotoTtlSeconds() {
  const value = Number(process.env.EMBED_PHOTO_TTL_SECONDS)

  if (!Number.isFinite(value) || value <= 0) return EMBED_PHOTO_TTL_SECONDS_DEFAULT

  return Math.min(Math.max(Math.round(value), EMBED_PHOTO_TTL_SECONDS_MIN), EMBED_PHOTO_TTL_SECONDS_MAX)
}

export function embedSecret() {
  return String(process.env.WIDGET_SECRET ?? '').trim()
}

// Подпись: HMAC по строке «ключ виджета | фото | вариант | срок». Ключ виджета
// в подписи — чтобы ссылка не открывалась с чужим ключом
export function embedPhotoSignature(secret, { key, photoId, variant, exp }) {
  return createHmac('sha256', String(secret ?? ''))
    .update(`${key}|${photoId}|${variant}|${exp}`)
    .digest('base64url')
}

// Подпись верна и срок не истёк. Сравнение — постоянное по времени
export function verifyEmbedPhotoSignature(
  secret,
  { key, photoId, variant, exp, signature },
  nowSeconds = Math.floor(Date.now() / 1000)
) {
  if (!String(secret ?? '').trim()) return false

  const expires = Number(exp)

  if (!Number.isInteger(expires) || expires <= nowSeconds) return false
  if (!EMBED_PHOTO_VARIANTS.includes(String(variant ?? ''))) return false

  const expected = embedPhotoSignature(secret, { key, photoId, variant, exp: expires })
  const given = String(signature ?? '')

  if (!given || given.length !== expected.length) return false

  return timingSafeEqual(Buffer.from(given), Buffer.from(expected))
}
