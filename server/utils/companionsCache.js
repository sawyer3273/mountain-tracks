// Кэш списков «С кем ходил»: 5 минут, как и остальные блоки публичного профиля.
// Сбрасываем точечно после изменения участия в треках, дружбы, приватности и
// удаления трека, чтобы новый поход или настройка были видны сразу
export const COMPANIONS_CACHE_TTL_MS = 5 * 60 * 1000

const store = new Map()

export function cachedCompanions(key, compute) {
  const now = Date.now()
  const hit = store.get(key)
  if (hit && hit.expiresAt > now) return hit.value

  const value = compute()
  store.set(key, { value, expiresAt: now + COMPANIONS_CACHE_TTL_MS })
  if (store.size > 200) store.delete(store.keys().next().value)

  return value
}

export function clearCompanionsCache() {
  store.clear()
}

export function companionsCacheSize() {
  return store.size
}
