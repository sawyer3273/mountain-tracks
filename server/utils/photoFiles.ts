import exifr from 'exifr'
import sharp from 'sharp'

// Обработка загруженных фотографий целиком в памяти: оригинал не сохраняется,
// на диск ничего не пишется. Формат определяем по сигнатуре (не по расширению
// и не по Content-Type — их присылает клиент), EXIF с GPS в копии не попадает.

export const LARGE_MAX_PX = 1600
export const THUMB_WIDTH = 400

export type ImageFormat = { mime: string; kind: 'jpeg' | 'png' | 'webp' }

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export function detectImageFormat(buffer: Buffer): ImageFormat | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', kind: 'jpeg' }
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { mime: 'image/png', kind: 'png' }
  }

  // WebP: RIFF....WEBP
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') {
    return { mime: 'image/webp', kind: 'webp' }
  }

  return null
}

export type PhotoExif = {
  lat: number | null
  lng: number | null
  takenAt: string | null
}

// Минимальная дата снимка: та же граница, что у дат треков (2000 год),
// из будущего допускаем только завтрашний день — иначе часы камеры сбиты
const MIN_PHOTO_DATE_MS = Date.UTC(2000, 0, 1)
const FUTURE_TOLERANCE_MS = 24 * 60 * 60 * 1000

export async function readPhotoExif(buffer: Buffer): Promise<PhotoExif> {
  const result: PhotoExif = { lat: null, lng: null, takenAt: null }

  try {
    const gps = await exifr.gps(buffer)

    if (Number.isFinite(gps?.latitude) && Number.isFinite(gps?.longitude)) {
      result.lat = Number(gps?.latitude)
      result.lng = Number(gps?.longitude)
    }
  } catch {
    // GPS в файле нет или он битый — фото попадёт в «Без места» / группу
  }

  try {
    const parsed = await exifr.parse(buffer, { pick: ['DateTimeOriginal', 'CreateDate'] })
    const time = parsed?.DateTimeOriginal ?? parsed?.CreateDate
    const ms = time instanceof Date ? time.getTime() : Date.parse(String(time ?? ''))

    if (Number.isFinite(ms) && ms >= MIN_PHOTO_DATE_MS && ms <= Date.now() + FUTURE_TOLERANCE_MS) {
      result.takenAt = new Date(ms).toISOString()
    }
  } catch {
    // Времени съёмки нет — привязка пойдёт по координатам
  }

  return result
}

export type PhotoVariants = { large: Buffer; thumb: Buffer }

// Версия до 1600 px по длинной стороне (JPEG) и превью 400 px по ширине (WebP).
// rotate() разворачивает снимок по EXIF-ориентации, а сам EXIF sharp в результат
// не переносит (withMetadata не вызываем) — GPS в сохранённых копиях не остаётся
export async function renderPhotoVariants(buffer: Buffer): Promise<PhotoVariants> {
  const pipeline = () => sharp(buffer, { failOn: 'none' }).rotate()

  const large = await pipeline()
    .resize({ width: LARGE_MAX_PX, height: LARGE_MAX_PX, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82, progressive: true })
    .toBuffer()

  const thumb = await pipeline()
    .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
    .webp({ quality: 78, effort: 4 })
    .toBuffer()

  return { large, thumb }
}
