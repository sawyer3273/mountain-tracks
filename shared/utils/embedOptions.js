// Оформление встроенного виджета: что можно настроить в кабинете и что виджет
// принимает в адресе. Модуль общий для сервера и клиента — форма кабинета
// проверяет значения теми же правилами, по которым сервер их сохраняет
// и отдаёт в /api/embed/track/[id].

export const EMBED_LANGS = ['ru', 'en']
export const EMBED_THEMES = ['light', 'dark']
export const EMBED_BUTTON_STYLES = ['light', 'dark', 'accent']

// Высота осталась от прежней версии виджета, когда карта жила в iframe прямо на
// странице клиента. Теперь виджет — это кнопка, а карта открывается на всё окно,
// поэтому высота ни на что не влияет: поля оставлены, чтобы старые настройки
// и ссылки читались без ошибок
export const EMBED_HEIGHT_MIN = 240
export const EMBED_HEIGHT_MAX = 1200
export const EMBED_HEIGHT_DEFAULT = 480

export const EMBED_BUTTON_LABEL_MAX = 32
export const EMBED_BUTTON_LABEL_BY_LANG = { ru: 'Смотреть 3D', en: 'View in 3D' }
export const EMBED_ACCENT_DEFAULT = '#ff6b35'

// Цвет кнопки: только #rgb или #rrggbb, чтобы не тащить в чужую страницу
// произвольный CSS
const ACCENT_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/

// Флаги приходят из формы (boolean), из data-атрибутов (on/off) и из адреса (1/0)
const TRUE_FLAGS = ['1', 'on', 'yes', 'true', 'да']
const FALSE_FLAGS = ['0', 'off', 'no', 'false', 'нет']

export function parseEmbedFlag(value, fallback = false) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value > 0

  const text = String(value ?? '').trim().toLowerCase()

  if (!text) return fallback
  if (TRUE_FLAGS.includes(text)) return true
  if (FALSE_FLAGS.includes(text)) return false

  return fallback
}

export function embedFlag(value) {
  return value ? 'on' : 'off'
}

// Настройки виджета целиком: всё непонятное заменяем значениями по умолчанию,
// высоту из старых настроек зажимаем в разумные рамки
export function normalizeEmbedOptions(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const height = Math.round(Number(source.height))
  const lang = String(source.lang ?? '').trim().toLowerCase()
  const theme = String(source.theme ?? '').trim().toLowerCase()
  const buttonStyle = String(source.buttonStyle ?? '').trim().toLowerCase()
  const accent = String(source.accent ?? '').trim().toLowerCase()
  const label = String(source.buttonLabel ?? '').trim().slice(0, EMBED_BUTTON_LABEL_MAX)
  const safeLang = EMBED_LANGS.includes(lang) ? lang : 'ru'

  return {
    height: Number.isFinite(height) && height > 0
      ? Math.min(Math.max(height, EMBED_HEIGHT_MIN), EMBED_HEIGHT_MAX)
      : EMBED_HEIGHT_DEFAULT,
    lang: safeLang,
    theme: EMBED_THEMES.includes(theme) ? theme : 'light',
    photos: parseEmbedFlag(source.photos, true),
    terrain: parseEmbedFlag(source.terrain, true),
    autoplay: parseEmbedFlag(source.autoplay, false),
    // Пустая подпись — «как в языке виджета»: у русского и английского она своя
    buttonLabel: label || EMBED_BUTTON_LABEL_BY_LANG[safeLang],
    buttonStyle: EMBED_BUTTON_STYLES.includes(buttonStyle) ? buttonStyle : 'accent',
    accent: ACCENT_RE.test(accent) ? accent : EMBED_ACCENT_DEFAULT
  }
}

// Только те настройки, которые имеют смысл в адресе страницы: подпись и цвет
// кнопки живут в data-атрибутах кнопки, а не в адресе карты
export function embedQueryParams(options = {}) {
  const settings = normalizeEmbedOptions(options)

  return {
    lang: settings.lang,
    theme: settings.theme,
    photos: embedFlag(settings.photos),
    terrain: embedFlag(settings.terrain),
    autoplay: embedFlag(settings.autoplay)
  }
}

// Адрес страницы виджета с настройками: его и открывает iframe
export function buildEmbedPath(trackId, key, options = {}) {
  const params = new URLSearchParams({ key: String(key ?? ''), ...embedQueryParams(options) })

  return `/embed/track/${encodeURIComponent(String(trackId ?? ''))}?${params.toString()}`
}

function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

// Атрибуты блока виджета: одни и те же для кода вставки и для предпросмотра в
// кабинете — предпросмотр монтируется тем же widget.js, что работает у клиента.
// Подпись, стиль и цвет кнопки тоже едут в атрибутах: тогда скрипту не нужно
// ничего запрашивать у сервера, чтобы нарисовать кнопку. Высоты здесь нет:
// карта открывается на всё окно, а размер кнопки задаёт вёрстка сайта
export function embedButtonAttributes({ trackId, key, options = {} } = {}) {
  const settings = normalizeEmbedOptions(options)

  return {
    'data-mt-track': String(trackId ?? ''),
    'data-mt-key': String(key ?? ''),
    'data-mt-label': settings.buttonLabel,
    'data-mt-style': settings.buttonStyle,
    'data-mt-accent': settings.accent,
    'data-mt-lang': settings.lang,
    'data-mt-theme': settings.theme,
    'data-mt-photos': embedFlag(settings.photos),
    'data-mt-terrain': embedFlag(settings.terrain),
    'data-mt-autoplay': embedFlag(settings.autoplay)
  }
}

// Код вставки для кабинета: пустой div с data-атрибутами плюс widget.js, который
// превращает его в кнопку
export function buildEmbedSnippet({ origin, trackId, key, options = {} } = {}) {
  const base = String(origin ?? '').replace(/\/+$/, '')
  const attrs = Object.entries(embedButtonAttributes({ trackId, key, options }))
    .map(([name, value]) => `${name}="${escapeAttr(value)}"`)

  return `<div ${attrs.join(' ')}></div>\n<script async src="${base}/widget.js"></script>`
}
