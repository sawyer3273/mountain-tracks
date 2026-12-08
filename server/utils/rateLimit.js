// Простой счётчик запросов в памяти процесса. Перезапуск приложения его обнуляет,
// а при нескольких инстансах экземпляры считают независимо — для защиты от перебора
// адресов и токенов этого достаточно
const buckets = new Map()

// Ключи состоят из IP и email, которых может быть много: не даём словарю расти бесконечно
const MAX_BUCKETS = 10000

function pruneExpired(now) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
}

// Считаем попытку и говорим, укладывается ли она в лимит.
// key — то, что ограничиваем (например `forgot:ip:1.2.3.4`), limit — сколько раз
// за windowMs разрешено сделать запрос
export function hitLimit(key, limit, windowMs) {
  const now = Date.now()
  let bucket = buckets.get(key)

  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_BUCKETS) pruneExpired(now)

    bucket = { count: 0, resetAt: now + windowMs }
    buckets.set(key, bucket)
  }

  bucket.count += 1

  return {
    allowed: bucket.count <= limit,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
  }
}
