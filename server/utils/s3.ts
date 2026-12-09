import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3'
import { useRuntimeConfig } from '#imports'

// Приватный бакет Timeweb Cloud для фотографий. Клиент создаётся один раз на процесс:
// ключи берутся из окружения (S3_*) или из серверной части runtimeConfig (NUXT_S3_*).
// На клиент эти значения не попадают: в public runtimeConfig их нет, а ключи
// в логи не пишем — только имена ошибок хранилища.

// Все операции ограничены 10 секундами: если хранилище «зависло», запрос должен
// упасть с 502, а не держать воркер Nitro и браузер пользователя
export const S3_TIMEOUT_MS = 10_000

// Ошибка хранилища с кодом ответа для API. Ключи и подписи в текст не попадают
export class StorageError extends Error {
  statusCode: number

  constructor(message: string, statusCode = 502) {
    super(message)
    this.name = 'StorageError'
    this.statusCode = statusCode
  }
}

type S3Settings = {
  endpoint: string
  region: string
  bucket: string
  accessKey: string
  secretKey: string
}

function envValue(name: string): string {
  const value = process.env[name]

  return typeof value === 'string' ? value.trim() : ''
}

function runtimeS3(): Partial<S3Settings> {
  try {
    return (useRuntimeConfig().s3 ?? {}) as Partial<S3Settings>
  } catch {
    // Вне Nitro (скрипты, тесты) runtimeConfig недоступен — остаётся окружение
    return {}
  }
}

export function s3Settings(): S3Settings {
  const config = runtimeS3()

  return {
    // Порядок: переменная окружения важнее runtimeConfig, у которого значения
    // по умолчанию заданы в nuxt.config.ts
    endpoint: envValue('S3_ENDPOINT') || String(config.endpoint ?? '') || 'https://s3.twcstorage.ru',
    region: envValue('S3_REGION') || String(config.region ?? '') || 'ru-1',
    bucket: envValue('S3_BUCKET') || String(config.bucket ?? ''),
    accessKey: envValue('S3_ACCESS_KEY') || String(config.accessKey ?? ''),
    secretKey: envValue('S3_SECRET_KEY') || String(config.secretKey ?? '')
  }
}

// Без бакета и ключей фотографии работать не могут: эндпоинты отвечают 503,
// остальное приложение (вход, треки) продолжает работать
export function isStorageConfigured(): boolean {
  const settings = s3Settings()

  return Boolean(settings.bucket && settings.accessKey && settings.secretKey)
}

export function storageNotConfiguredMessage(): string {
  return 'Хранилище фото не настроено: задайте S3_BUCKET, S3_ACCESS_KEY и S3_SECRET_KEY'
}

let cachedClient: S3Client | null = null
let cachedSignature = ''

function getStorage(): { client: S3Client; bucket: string } {
  const settings = s3Settings()

  if (!settings.bucket || !settings.accessKey || !settings.secretKey) {
    throw new StorageError(storageNotConfiguredMessage(), 503)
  }

  // Подпись настроек без секретного ключа: при смене ключей клиент пересоздастся
  const signature = [settings.endpoint, settings.region, settings.bucket, settings.accessKey].join('|')

  if (!cachedClient || cachedSignature !== signature) {
    cachedClient = new S3Client({
      region: settings.region,
      endpoint: settings.endpoint,
      credentials: {
        accessKeyId: settings.accessKey,
        secretAccessKey: settings.secretKey
      },
      // Timeweb Cloud и MinIO-совместимые хранилища ждут бакет в пути, а не в хосте
      forcePathStyle: true,
      // Повтор — только один: две попытки по 10 секунд уже на грани терпения
      maxAttempts: 2
    })
    cachedSignature = signature
  }

  return { client: cachedClient, bucket: settings.bucket }
}

function toStorageError(error: unknown): StorageError {
  if (error instanceof StorageError) return error

  const name = typeof (error as { name?: unknown })?.name === 'string' ? String((error as Error).name) : ''
  const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode
  const cause = (error as { cause?: { code?: string } })?.cause?.code

  if (name === 'AbortError' || name === 'TimeoutError' || cause === 'ERR_CANCELED') {
    return new StorageError('Хранилище не ответило за 10 секунд', 502)
  }

  // В лог — только тип и HTTP-код: ключи объектов и подписи не логируем
  console.error('[s3] Ошибка хранилища:', name || 'UnknownError', status ?? '')

  if (status === 404 || name === 'NoSuchKey' || name === 'NotFound') {
    return new StorageError('Объект в хранилище не найден', 404)
  }

  return new StorageError('Хранилище фото недоступно', 502)
}

async function send(command: PutObjectCommand | GetObjectCommand | DeleteObjectsCommand) {
  const { client } = getStorage()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), S3_TIMEOUT_MS)

  try {
    return await client.send(command, { abortSignal: controller.signal })
  } catch (error) {
    throw toStorageError(error)
  } finally {
    clearTimeout(timer)
  }
}

// Загрузка объекта. Body — Buffer из памяти: на диск файлы не пишутся
export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  const { bucket } = getStorage()

  await send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      // Файлы приватные: отдаём их только через /api/photos/:id/:variant
      CacheControl: 'private, max-age=86400'
    })
  )
}

export type StorageObject = {
  body: NodeJS.ReadableStream
  contentLength: number | null
  etag: string | null
}

// Чтение объекта потоком: файл целиком в память не загружаем
export async function getObject(key: string): Promise<StorageObject> {
  const { bucket } = getStorage()
  const response = await send(new GetObjectCommand({ Bucket: bucket, Key: key }))

  if (!response.Body) throw new StorageError('Объект в хранилище не найден', 404)

  return {
    body: response.Body as NodeJS.ReadableStream,
    contentLength: typeof response.ContentLength === 'number' ? response.ContentLength : null,
    etag: response.ETag ?? null
  }
}

// Удаление вспомогательное: объекты, оставшиеся в бакете, безвредны (запись в базе
// уже удалена), поэтому ошибку только логируем и не ломаем запрос
export async function deleteObjectsQuietly(keys: string[]): Promise<void> {
  const list = [...new Set(keys.filter((key): key is string => typeof key === 'string' && Boolean(key)))]
  if (!list.length) return

  try {
    const { bucket } = getStorage()

    // DeleteObjects принимает не больше 1000 ключей за запрос
    for (let index = 0; index < list.length; index += 1000) {
      const chunk = list.slice(index, index + 1000)

      await send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: true }
        })
      )
    }
  } catch (error) {
    console.error(
      '[s3] Не удалось удалить объекты:',
      error instanceof Error ? error.message : String(error)
    )
  }
}
