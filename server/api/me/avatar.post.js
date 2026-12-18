import { eq } from 'drizzle-orm'
import { defineEventHandler, getHeader, readMultipartFormData } from 'h3'
import { AVATAR_MAX_BYTES } from '#shared/utils/publicProfile'
import { fail } from '../../utils/apiResponse'
import { avatarUploadError, removeAvatarVariants, renderAvatarVariants, storeAvatarVariants } from '../../utils/avatar'
import { db, users } from '../../utils/db'
import { clearProfileCache } from '../../utils/profileData'
import { isStorageConfigured, storageNotConfiguredMessage, StorageError } from '../../utils/s3'
import { getSessionUser, toOwnUser } from '../../utils/session'

const MAX_REQUEST_BYTES = AVATAR_MAX_BYTES + 1024 * 1024

// Загрузка аватара: JPEG/PNG/WebP до 5 МБ, обрезка в квадрат и перекодирование
// на сервере в WebP трёх размеров. EXIF не сохраняется
export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  if (!isStorageConfigured()) {
    console.error('[avatar] S3 не настроен: загрузка аватара недоступна')
    return fail(event, 503, storageNotConfiguredMessage())
  }

  const contentLength = Number(getHeader(event, 'content-length') ?? 0)
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return fail(event, 413, 'Файл больше 5 МБ')
  }

  const parts = await readMultipartFormData(event).catch(() => null)
  if (!parts) return fail(event, 400, 'Пришлите файл аватара в multipart/form-data')

  const file = parts.find((part) => part?.data?.length && part?.filename) ?? null
  if (!file) return fail(event, 400, 'В запросе нет файла аватара')

  const input = Buffer.from(file.data)
  const inputError = avatarUploadError(input)
  if (inputError) return fail(event, input.length > AVATAR_MAX_BYTES ? 413 : 400, inputError)

  let variants
  try {
    variants = await renderAvatarVariants(input)
  } catch {
    return fail(event, 400, 'Не удалось прочитать изображение')
  }

  let prefix
  try {
    prefix = await storeAvatarVariants(user.id, variants)
  } catch (error) {
    if (error instanceof StorageError) return fail(event, error.statusCode, error.message)
    throw error
  }

  const previousKey = user.avatarKey ?? null

  try {
    db.update(users).set({ avatarKey: prefix }).where(eq(users.id, user.id)).run()
  } catch (error) {
    await removeAvatarVariants(prefix)
    throw error
  }

  if (previousKey) await removeAvatarVariants(previousKey)
  clearProfileCache()

  const updated = { ...user, avatarKey: prefix }

  return { ok: true, avatarUrl: `/api/users/${encodeURIComponent(updated.username || updated.id)}/avatar/256`, user: toOwnUser(updated) }
})
