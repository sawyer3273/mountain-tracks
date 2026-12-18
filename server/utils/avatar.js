import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { AVATAR_MAX_BYTES, AVATAR_SIZES } from '#shared/utils/publicProfile'
import { detectImageFormat } from './photoFiles'
import { avatarKeysForPrefix } from './profile'
import { deleteObjectsQuietly, putObject } from './s3'

// Аватар профиля: JPEG, PNG или WebP до 5 МБ. На сервере перекодируем в WebP
// трёх размеров (64, 256, 512), EXIF не переносится — sharp без withMetadata
// его отбрасывает. Хранение то же, что у фото треков: приватный S3.

export async function renderAvatarVariants(buffer) {
  const variants = new Map()

  for (const size of AVATAR_SIZES) {
    const data = await sharp(buffer, { failOn: 'none' })
      .rotate()
      .resize(size, size, { fit: 'cover', position: 'centre' })
      .webp({ quality: 82, effort: 4 })
      .toBuffer()

    variants.set(size, data)
  }

  return variants
}

export function avatarUploadError(buffer) {
  if (!detectImageFormat(buffer)) {
    return 'Поддерживаются только JPEG, PNG и WebP'
  }
  if (buffer.length > AVATAR_MAX_BYTES) {
    return 'Файл больше 5 МБ'
  }

  return ''
}

export async function storeAvatarVariants(userId, variants) {
  const prefix = `avatars/${userId}/${randomUUID()}`
  const written = []

  try {
    for (const size of AVATAR_SIZES) {
      const key = `${prefix}-${size}.webp`
      await putObject(key, variants.get(size), 'image/webp')
      written.push(key)
    }
  } catch (error) {
    await deleteObjectsQuietly(written)
    throw error
  }

  return prefix
}

export async function removeAvatarVariants(prefix) {
  await deleteObjectsQuietly(avatarKeysForPrefix(prefix))
}
