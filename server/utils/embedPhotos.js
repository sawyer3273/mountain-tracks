// Фото трека для виджета. Оригиналы наружу не уходят: на чужой странице
// показываются только две уменьшенные копии, и каждая ссылка подписана и живёт
// ограниченное время (см. server/utils/embedSign.js). Ключи объектов S3 в JSON
// не попадают — только адреса /api/embed/photo.
import { and, asc, eq, isNotNull } from 'drizzle-orm'
import { TRACK_PUBLIC } from '#shared/utils/trackVisibility'
import { db, photos, tracks } from './db'
import { EMBED_PHOTO_VARIANTS, embedPhotoSignature, embedPhotoTtlSeconds, embedSecret } from './embedSign'

// Больше сорока маркеров на встраиваемом треке не нужно: превью-карта мелкая,
// а каждая картинка — отдельный запрос к S3
export const EMBED_PHOTO_LIMIT = 40

// Варианты копий повторяют варианты /api/photos/[id]/[variant]:
// thumb — превью 400 px (WebP), medium — версия до 1600 px (JPEG)
const PHOTO_VARIANT_PARTS = {
  thumb: { column: 'thumbKey', contentType: 'image/webp' },
  medium: { column: 'photoKey', contentType: 'image/jpeg' }
}

export function embedPhotosEnabled() {
  return Boolean(embedSecret())
}

// Срок действия ссылки: округляем до окна TTL и прибавляем ещё одно окно —
// так ссылка живёт от одного TTL до двух и при этом не меняется от запроса
// к запросу. Без этого ответ /api/embed/track каждый раз был бы новым,
// и кеш по ETag не работал бы вовсе
function photoExpiresAt(now = Date.now()) {
  const ttl = embedPhotoTtlSeconds()
  const nowSeconds = Math.floor(now / 1000)

  return (Math.floor(nowSeconds / ttl) + 2) * ttl
}

// Адрес копии: ключ виджета, срок и подпись в query. Без подписи сервер
// /api/embed/photo ничего не отдаст, даже если адрес утёк
export function embedPhotoUrl(widgetKey, photoId, variant, now = Date.now()) {
  if (!EMBED_PHOTO_VARIANTS.includes(variant)) return ''

  const exp = photoExpiresAt(now)
  const signature = embedPhotoSignature(embedSecret(), { key: widgetKey, photoId, variant, exp })
  const query = new URLSearchParams({ k: widgetKey, e: String(exp), s: signature })

  return `/api/embed/photo/${encodeURIComponent(photoId)}/${variant}?${query.toString()}`
}

// Снимки трека, привязанные к месту: без координат маркер на карте не поставить.
// Секрета нет — фото не отдаём вовсе, виджет покажет трек без них
export function listEmbedPhotos(widgetKey, trackId) {
  if (!embedPhotosEnabled() || !trackId) return []

  const rows = db
    .select({
      id: photos.id,
      lat: photos.lat,
      lng: photos.lng,
      takenAt: photos.takenAt,
      caption: photos.caption
    })
    .from(photos)
    .where(and(eq(photos.trackId, String(trackId)), isNotNull(photos.lat), isNotNull(photos.lng)))
    .orderBy(asc(photos.takenAt), asc(photos.createdAt))
    .limit(EMBED_PHOTO_LIMIT)
    .all()

  return rows.map((row) => ({
    id: row.id,
    lat: row.lat,
    lng: row.lng,
    takenAt: row.takenAt ?? null,
    caption: row.caption ?? null,
    thumbUrl: embedPhotoUrl(widgetKey, row.id, 'thumb'),
    mediumUrl: embedPhotoUrl(widgetKey, row.id, 'medium')
  }))
}

export function findEmbedPhoto(photoId) {
  return db.select().from(photos).where(eq(photos.id, String(photoId ?? ''))).get() ?? null
}

// Фото можно показать, только если это снимок встраиваемого трека владельца
// виджета: подпись гарантирует, что адрес выдал сервер, но проверить
// принадлежность всё равно нужно — трек могли закрыть после выдачи ссылки
export function embedPhotoAllowed(widgetUserId, photo) {
  if (!photo?.trackId) return false

  const row = db
    .select({ visibility: tracks.visibility })
    .from(tracks)
    .where(and(eq(tracks.id, photo.trackId), eq(tracks.userId, String(widgetUserId ?? ''))))
    .get()

  return row?.visibility === TRACK_PUBLIC
}

// Ключ объекта в S3 и тип содержимого для варианта
export function embedPhotoObject(photo, variant) {
  const part = PHOTO_VARIANT_PARTS[variant]

  if (!part) return null

  return { objectKey: photo[part.column], contentType: part.contentType }
}
