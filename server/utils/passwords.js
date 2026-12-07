import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)

// Параметры scrypt: N = 2^15, r = 8, p = 1 — около 32 МБ памяти и ~0.1 с на хеш.
// maxmem задаём явно: по умолчанию Node разрешает только 32 МБ
const SCRYPT_PARAMS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const KEY_LENGTH = 64
const SALT_BYTES = 16

// Хешируем пароль с новой случайной солью. В файл пользователей попадают только соль и хеш
export async function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES)
  const derivedKey = await scrypt(password, salt, KEY_LENGTH, SCRYPT_PARAMS)

  return { salt: salt.toString('hex'), hash: Buffer.from(derivedKey).toString('hex') }
}

// Сравниваем за постоянное время, чтобы по времени ответа нельзя было подбирать пароль
export async function verifyPassword(password, { salt, hash }) {
  if (typeof salt !== 'string' || typeof hash !== 'string') return false

  const saltBuffer = Buffer.from(salt, 'hex')
  const storedKey = Buffer.from(hash, 'hex')

  if (!saltBuffer.length || !storedKey.length) return false

  const derivedKey = Buffer.from(await scrypt(password, saltBuffer, storedKey.length, SCRYPT_PARAMS))

  return derivedKey.length === storedKey.length && timingSafeEqual(derivedKey, storedKey)
}
