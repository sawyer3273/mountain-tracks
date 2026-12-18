// Публичный адрес трека /track/<slug>. Правила общие для клиента и сервера:
// slug — латиница, цифры и дефис, без учёта регистра. Кириллица в названии
// транслитерируется, чтобы адрес читался и не ломался при копировании

export const TRACK_SLUG_MIN_LENGTH = 2
export const TRACK_SLUG_MAX_LENGTH = 80
export const TRACK_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const TRACK_DESCRIPTION_MAX_LENGTH = 2000

// Служебные разделы и зарезервированные имена: их нельзя занимать под трек
export const RESERVED_TRACK_SLUGS = new Set([
  'admin', 'api', 'assets', 'auth', 'bookmarks', 'by-slug', 'embed', 'feed',
  'forgot-password', 'friends', 'help', 'login', 'logout', 'map', 'me', 'new',
  'photos', 'profile', 'public', 'register', 'reset-password', 'settings',
  'signin', 'signup', 'static', 'track', 'tracks', 'u', 'users', 'widgets'
])

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh',
  з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu',
  я: 'ya', і: 'i', ї: 'i', є: 'e', ґ: 'g', ў: 'u'
}

export function normalizeTrackSlug(value) {
  const source = String(value ?? '').trim().toLowerCase()
  let slug = ''

  for (const char of source) {
    slug += TRANSLIT[char] ?? char
  }

  slug = slug
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  if (slug.length > TRACK_SLUG_MAX_LENGTH) {
    slug = slug.slice(0, TRACK_SLUG_MAX_LENGTH).replace(/-+$/g, '')
  }

  return slug
}

export function isReservedTrackSlug(value) {
  return RESERVED_TRACK_SLUGS.has(normalizeTrackSlug(value))
}

// Текст ошибки для формы: пустая строка — slug подходит
export function validateTrackSlug(value) {
  const slug = String(value ?? '').trim().toLowerCase()

  if (!slug) return 'Укажите адрес трека'
  if (slug.length < TRACK_SLUG_MIN_LENGTH || slug.length > TRACK_SLUG_MAX_LENGTH) {
    return `Адрес трека: от ${TRACK_SLUG_MIN_LENGTH} до ${TRACK_SLUG_MAX_LENGTH} символов`
  }
  if (!TRACK_SLUG_RE.test(slug)) return 'Адрес трека: латиница, цифры и дефис'
  if (isReservedTrackSlug(slug)) return 'Этот адрес трека зарезервирован'

  return ''
}

// Заготовка slug из названия: «Поход на Эльбрус» → «pokhod-na-elbrus».
// Слишком короткое или служебное название получает запасной префикс pohod
export function trackSlugBaseFromName(name, fallback = 'pohod') {
  const safeFallback = normalizeTrackSlug(fallback) || 'pohod'
  let slug = normalizeTrackSlug(name)

  if (!slug || slug.length < TRACK_SLUG_MIN_LENGTH) {
    slug = slug ? `${safeFallback}-${slug}` : safeFallback
  }

  if (RESERVED_TRACK_SLUGS.has(slug)) {
    slug = `${safeFallback}-${slug}`
  }

  if (slug.length > TRACK_SLUG_MAX_LENGTH) {
    slug = slug.slice(0, TRACK_SLUG_MAX_LENGTH).replace(/-+$/g, '')
  }

  return slug || safeFallback
}

// Кандидат с суффиксом -2, -3… не длиннее максимума
export function trackSlugCandidate(base, attempt) {
  const normalized = normalizeTrackSlug(base)
  if (!attempt || attempt <= 1) return normalized

  const suffix = `-${attempt}`
  const stem = normalized.slice(0, Math.max(1, TRACK_SLUG_MAX_LENGTH - suffix.length)).replace(/-+$/g, '')

  return `${stem}${suffix}`
}
