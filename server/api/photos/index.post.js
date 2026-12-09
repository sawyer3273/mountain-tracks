import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { defineEventHandler, getHeader, readMultipartFormData, setResponseStatus } from 'h3'
import { fail } from '../../utils/apiResponse'
import { db, tracks as tracksTable } from '../../utils/db'
import { detectImageFormat, readPhotoExif, renderPhotoVariants } from '../../utils/photoFiles'
import { assignPhoto } from '../../utils/photoLinking'
import { findGroup, insertPhotoRow, PHOTO_LIMITS, photoObjectKeys } from '../../utils/photos'
import {
  deleteObjectsQuietly,
  isStorageConfigured,
  putObject,
  storageNotConfiguredMessage,
  StorageError
} from '../../utils/s3'
import { getSessionUser } from '../../utils/session'

// Загрузка фотографий: до 20 файлов за запрос, каждый — до 10 МБ. Файлы целиком
// в памяти: оригинал не сохраняется, в S3 уходят версия до 1600 px и превью 400 px.
// Ошибка одного файла не ломает остальные — результат возвращается по каждому.

const MAX_FILE_MB = PHOTO_LIMITS.maxFileBytes / (1024 * 1024)
const MAX_REQUEST_BYTES = PHOTO_LIMITS.maxFiles * PHOTO_LIMITS.maxFileBytes + 2 * 1024 * 1024

// Понятная пользователю причина отказа по одному файлу
class PhotoInputError extends Error {}

async function storePhoto(userId, data) {
  const format = detectImageFormat(data)

  if (!format) throw new PhotoInputError('Поддерживаются только JPEG, PNG и WebP')
  if (data.length > PHOTO_LIMITS.maxFileBytes) {
    throw new PhotoInputError(`Файл больше ${MAX_FILE_MB} МБ`)
  }

  const exif = await readPhotoExif(data)

  let variants
  try {
    variants = await renderPhotoVariants(data)
  } catch {
    throw new PhotoInputError('Не удалось прочитать изображение')
  }

  // Имя объекта — сгенерированный uuid: оригинальное имя файла в ключ не попадает
  const id = randomUUID()
  const keys = photoObjectKeys(userId, id)

  await putObject(keys.photoKey, variants.large, 'image/jpeg')

  try {
    await putObject(keys.thumbKey, variants.thumb, 'image/webp')
  } catch (error) {
    // Превью не загрузилось — версию 1600 px тоже убираем, чтобы не копить мусор
    await deleteObjectsQuietly([keys.photoKey])

    throw error
  }

  try {
    insertPhotoRow({
      id,
      userId,
      photoKey: keys.photoKey,
      thumbKey: keys.thumbKey,
      lat: exif.lat,
      lng: exif.lng,
      takenAt: exif.takenAt,
      positionSource: exif.lat !== null && exif.lng !== null ? 'exif' : 'none',
      caption: null
    })
  } catch (error) {
    // Запись в базе не удалась — загруженные объекты не должны оставаться сиротами
    await deleteObjectsQuietly([keys.photoKey, keys.thumbKey])

    throw error
  }

  // После сохранения — автопривязка (трек, группа или «ждёт»). Сбой привязки
  // не отменяет загрузку: фото останется без привязки, и его можно поправить
  let link = null

  try {
    link = await assignPhoto(userId, id)
  } catch (error) {
    console.error(
      '[photos] Не удалось привязать фото:',
      error instanceof Error ? error.message : String(error)
    )
  }

  return { id, link, lat: exif.lat, lng: exif.lng }
}

// Текст результата по каждому фото — то, что показываем в интерфейсе
function describeResult(userId, stored) {
  const link = stored.link

  if (link?.trackId) {
    const track = db
      .select({ name: tracksTable.name })
      .from(tracksTable)
      .where(and(eq(tracksTable.id, link.trackId), eq(tracksTable.userId, userId)))
      .get()

    return {
      status: 'track',
      trackId: link.trackId,
      groupId: null,
      message: `Привязано к треку «${track?.name ?? 'без названия'}»`
    }
  }

  if (link?.groupId) {
    const group = findGroup(userId, link.groupId)

    return {
      status: 'group',
      trackId: null,
      groupId: link.groupId,
      message: `Добавлено в группу «${group?.name ?? 'Фото'}»`
    }
  }

  // Координат нет ни в EXIF, ни по времени трека — пользователь поставит место сам
  if (stored.lat === null || stored.lng === null) {
    return { status: 'unplaced', trackId: null, groupId: null, message: 'Нет координат' }
  }

  return {
    status: 'waiting',
    trackId: null,
    groupId: null,
    message: 'Ждёт трек или соседние фото'
  }
}

export default defineEventHandler(async (event) => {
  const user = await getSessionUser(event)
  if (!user) return fail(event, 401, 'Требуется вход')

  // Без настроенного хранилища загрузка невозможна, но остальное приложение работает
  if (!isStorageConfigured()) {
    console.error('[photos] S3 не настроен: загрузка фото недоступна')

    return fail(event, 503, storageNotConfiguredMessage())
  }

  const contentLength = Number(getHeader(event, 'content-length') ?? 0)
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return fail(
      event,
      413,
      `Слишком большой запрос: не больше ${PHOTO_LIMITS.maxFiles} файлов по ${MAX_FILE_MB} МБ`
    )
  }

  const parts = await readMultipartFormData(event).catch(() => null)
  if (!parts) return fail(event, 400, 'Пришлите файлы фотографий в multipart/form-data')

  const files = parts.filter((part) => part?.data?.length && part?.filename)
  if (!files.length) return fail(event, 400, 'В запросе нет файлов фотографий')
  if (files.length > PHOTO_LIMITS.maxFiles) {
    return fail(event, 400, `За один раз можно загрузить не больше ${PHOTO_LIMITS.maxFiles} фото`)
  }

  const results = []

  for (let index = 0; index < files.length; index += 1) {
    const part = files[index]
    // Имя нужно только для ответа: в ключи объектов оно не попадает
    const fileName = String(part.filename || 'photo')

    try {
      const stored = await storePhoto(user.id, part.data)

      results.push({ fileName, ok: true, id: stored.id, ...describeResult(user.id, stored) })
    } catch (error) {
      if (error instanceof StorageError) {
        // Хранилище недоступно: остальные файлы ждут того же ответа, не тратим
        // по 10 секунд на каждый
        results.push({ fileName, ok: false, message: error.message })

        for (let rest = index + 1; rest < files.length; rest += 1) {
          results.push({
            fileName: String(files[rest].filename || 'photo'),
            ok: false,
            message: error.message
          })
        }

        if (!results.some((result) => result.ok)) {
          setResponseStatus(event, error.statusCode)

          return { ok: false, message: error.message, results }
        }

        break
      }

      results.push({
        fileName,
        ok: false,
        message: error instanceof Error ? error.message : 'Не удалось загрузить фото'
      })
    }
  }

  return { ok: results.some((result) => result.ok), results }
})

