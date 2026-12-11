// Тесты общих модулей виджета: домены, ключи, оформление, подпись фото.
// Запуск: npm test (node --test tests) — без сторонних зависимостей.
// Проверяем именно правила доступа: если они поедут, виджет откроется на чужом
// сайте или перестанет открываться на своём
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  allowsAnyDomain,
  domainAllowed,
  frameAncestorsDirective,
  hostFromOrigin,
  normalizeDomain,
  parseDomainList,
  readDomainList,
  serializeDomainList
} from '../shared/utils/widgetDomains.js'
import { isValidWidgetKey, normalizeWidgetKey, readWidgetKey } from '../shared/utils/widgetKeys.js'
import {
  buildEmbedPath,
  buildEmbedSnippet,
  embedButtonAttributes,
  normalizeEmbedOptions,
  parseEmbedFlag
} from '../shared/utils/embedOptions.js'
import { embedPhotoSignature, verifyEmbedPhotoSignature } from '../server/utils/embedSign.js'
import { isTrackEmbeddable, normalizeTrackVisibility } from '../shared/utils/trackVisibility.js'

test('домен приводится к хосту без схемы, порта и пути', () => {
  assert.equal(normalizeDomain('https://Example.RU/tours/altai?x=1'), 'example.ru')
  assert.equal(normalizeDomain('example.ru:8080'), 'example.ru')
  assert.equal(normalizeDomain('  *.Tours.RU '), '*.tours.ru')
  assert.equal(normalizeDomain('http://user:pass@example.ru/'), 'example.ru')
  assert.equal(normalizeDomain('*'), '*')
  assert.equal(normalizeDomain(''), '')
  assert.equal(normalizeDomain('не домен!'), '')
  assert.equal(normalizeDomain('example..ru'), '')
})

test('хост из Origin и Referer', () => {
  assert.equal(hostFromOrigin('https://example.ru/page'), 'example.ru')
  assert.equal(hostFromOrigin('http://localhost:3000/'), 'localhost')
  assert.equal(hostFromOrigin('null'), '')
  assert.equal(hostFromOrigin(''), '')
  assert.equal(hostFromOrigin('example.ru'), 'example.ru')
})

test('домен разрешён ровно или по шаблону поддомена', () => {
  const patterns = ['example.ru', '*.tours.ru']

  assert.equal(domainAllowed('example.ru', patterns), true)
  assert.equal(domainAllowed('www.example.ru', patterns), false)
  assert.equal(domainAllowed('tours.ru', patterns), true)
  assert.equal(domainAllowed('spb.tours.ru', patterns), true)
  assert.equal(domainAllowed('evil-tours.ru', patterns), false)
  assert.equal(domainAllowed('evilexample.ru', patterns), false)
  assert.equal(domainAllowed('example.ru', ['*']), true)
  assert.equal(domainAllowed('', patterns), false)
})

test('CSP frame-ancestors: домены, свой порт и «любой домен»', () => {
  // Порт нужен только своему хосту из запроса: без него браузер сравнивает его
  // с 80/443 и блокирует предпросмотр на localhost:3000
  assert.equal(
    frameAncestorsDirective(['localhost', 'example.ru'], { host: 'localhost', port: '3000' }),
    'frame-ancestors https://localhost http://localhost https://localhost:3000 ' +
      'http://localhost:3000 https://example.ru http://example.ru'
  )
  assert.equal(
    frameAncestorsDirective(['example.ru'], { host: 'localhost', port: '3000' }),
    'frame-ancestors https://example.ru http://example.ru'
  )
  // «Любой домен»: звёздочка не покрывает схему file:, а страницу с диска
  // (file:///…/test.html) браузер считает отдельным источником — без file:
  // в iframe вместо карты появляется «localhost refused to connect»
  assert.equal(
    frameAncestorsDirective(['*'], { host: 'localhost', port: '3000' }),
    'frame-ancestors * file:'
  )

  assert.equal(frameAncestorsDirective([]), "frame-ancestors 'none'")
  assert.equal(frameAncestorsDirective(['example.ru']), 'frame-ancestors https://example.ru http://example.ru')
})

test('список доменов из формы и из JSON-колонки', () => {
  const list = parseDomainList('Example.ru, https://tours.ru/path\n.example.ru')

  assert.deepEqual(list, ['example.ru', 'tours.ru'])
  assert.equal(serializeDomainList(list), '["example.ru","tours.ru"]')
  assert.deepEqual(readDomainList('["example.ru","*.tours.ru"]'), ['example.ru', '*.tours.ru'])
  assert.deepEqual(readDomainList('example.ru tours.ru'), ['example.ru', 'tours.ru'])
  assert.deepEqual(readDomainList(null), [])
})

test('виджет без ограничений по домену: «*» в списке', () => {
  // Звёздочка перебивает остальные домены и хранится одна: список рядом не нужен
  assert.deepEqual(parseDomainList('example.ru, *'), ['*'])
  assert.deepEqual(parseDomainList(['*']), ['*'])
  assert.equal(serializeDomainList(['*']), '["*"]')
  assert.deepEqual(readDomainList('["*"]'), ['*'])

  assert.equal(allowsAnyDomain(['*']), true)
  assert.equal(allowsAnyDomain('["*"]'), true)
  assert.equal(allowsAnyDomain('*'), true)
  assert.equal(allowsAnyDomain(['example.ru']), false)
  assert.equal(allowsAnyDomain([]), false)

  // Любой хост проходит, но только при звёздочке: пустой список — не «любой»
  assert.equal(domainAllowed('any-client.example', readDomainList('["*"]')), true)
  assert.equal(domainAllowed('any-client.example', readDomainList('[]')), false)
})

test('ключ виджета: 32 символа hex', () => {
  assert.equal(isValidWidgetKey('0123456789abcdef0123456789abcdef'), true)
  assert.equal(isValidWidgetKey('0123456789ABCDEF0123456789ABCDEF'), true)
  assert.equal(normalizeWidgetKey(' 0123456789ABCDEF0123456789ABCDEF '), '0123456789abcdef0123456789abcdef')
  assert.equal(isValidWidgetKey('0123456789abcdef'), false)
  assert.equal(isValidWidgetKey('zzzz456789abcdef0123456789abcdef'), false)
  assert.equal(readWidgetKey('nope'), '')
})

test('настройки виджета: значения по умолчанию и границы', () => {
  const defaults = normalizeEmbedOptions()

  assert.equal(defaults.lang, 'ru')
  assert.equal(defaults.theme, 'light')
  assert.equal(defaults.height, 480)
  assert.equal(defaults.photos, true)
  assert.equal(defaults.terrain, true)
  assert.equal(defaults.autoplay, false)
  assert.equal(defaults.buttonLabel, 'Смотреть 3D')

  const custom = normalizeEmbedOptions({
    height: 5000,
    lang: 'en',
    theme: 'dark',
    photos: 'off',
    terrain: '0',
    autoplay: 'on',
    buttonStyle: 'dark',
    accent: '#123ABC'
  })

  assert.equal(custom.height, 1200)
  assert.equal(custom.lang, 'en')
  assert.equal(custom.theme, 'dark')
  assert.equal(custom.photos, false)
  assert.equal(custom.terrain, false)
  assert.equal(custom.autoplay, true)
  assert.equal(custom.buttonStyle, 'dark')
  assert.equal(custom.accent, '#123abc')
  // Английский язык — английская подпись по умолчанию
  assert.equal(custom.buttonLabel, 'View in 3D')

  const fallback = normalizeEmbedOptions({ height: 10, lang: 'de', theme: 'neon', accent: 'red' })

  assert.equal(fallback.height, 240)
  assert.equal(fallback.lang, 'ru')
  assert.equal(fallback.theme, 'light')
  assert.equal(fallback.accent, '#ff6b35')
})

test('флаги вида on/off/1/0/true', () => {
  assert.equal(parseEmbedFlag('on', false), true)
  assert.equal(parseEmbedFlag('off', true), false)
  assert.equal(parseEmbedFlag('1', false), true)
  assert.equal(parseEmbedFlag('0', true), false)
  assert.equal(parseEmbedFlag(undefined, true), true)
  assert.equal(parseEmbedFlag('что-то', false), false)
})

test('адрес страницы виджета и код вставки', () => {
  const path = buildEmbedPath('track-1', 'abcdef0123456789abcdef0123456789', { theme: 'dark' })

  assert.match(path, /^\/embed\/track\/track-1\?/)
  assert.match(path, /key=abcdef0123456789abcdef0123456789/)
  assert.match(path, /theme=dark/)
  assert.match(path, /photos=on/)

  const snippet = buildEmbedSnippet({
    origin: 'https://maps.example.ru/',
    trackId: 'track-1',
    key: 'abcdef0123456789abcdef0123456789',
    options: {
      photos: false,
      autoplay: true,
      buttonLabel: 'Открыть 3D',
      buttonStyle: 'dark',
      accent: '#1afffb'
    }
  })

  assert.match(snippet, /data-mt-track="track-1"/)
  assert.match(snippet, /data-mt-label="Открыть 3D"/)
  assert.match(snippet, /data-mt-style="dark"/)
  assert.match(snippet, /data-mt-accent="#1afffb"/)
  assert.match(snippet, /data-mt-photos="off"/)
  assert.match(snippet, /data-mt-autoplay="on"/)
  assert.match(snippet, /src="https:\/\/maps\.example\.ru\/widget\.js"/)
  // Высоты в коде нет: виджет — кнопка, а карта открывается на всё окно
  assert.doesNotMatch(snippet, /data-mt-height/)

  // Пустая подпись — подпись по языку виджета
  const english = buildEmbedSnippet({
    origin: 'https://maps.example.ru',
    trackId: 'track-1',
    key: 'abcdef0123456789abcdef0123456789',
    options: { lang: 'en' }
  })

  assert.match(english, /data-mt-label="View in 3D"/)
})

test('атрибуты кнопки: те же, что в коде вставки (их использует предпросмотр в кабинете)', () => {
  const attrs = embedButtonAttributes({
    trackId: 'track-1',
    key: 'abcdef0123456789abcdef0123456789',
    options: { lang: 'en', theme: 'dark', photos: false, buttonStyle: 'light' }
  })

  assert.equal(attrs['data-mt-track'], 'track-1')
  assert.equal(attrs['data-mt-key'], 'abcdef0123456789abcdef0123456789')
  assert.equal(attrs['data-mt-label'], 'View in 3D')
  assert.equal(attrs['data-mt-style'], 'light')
  assert.equal(attrs['data-mt-theme'], 'dark')
  assert.equal(attrs['data-mt-photos'], 'off')
  assert.equal(attrs['data-mt-terrain'], 'on')
  assert.equal(attrs['data-mt-autoplay'], 'off')

  // Код вставки собирается из этого же набора атрибутов — расхождений быть не должно
  const snippet = buildEmbedSnippet({
    origin: 'https://maps.example.ru',
    trackId: 'track-1',
    key: 'abcdef0123456789abcdef0123456789',
    options: { lang: 'en', theme: 'dark', photos: false, buttonStyle: 'light' }
  })

  for (const [name, value] of Object.entries(attrs)) {
    assert.match(snippet, new RegExp(`${name}="${value}"`))
  }
})

test('видимость трека: неизвестное значение — public', () => {
  assert.equal(normalizeTrackVisibility('private'), 'private')
  assert.equal(normalizeTrackVisibility('hidden'), 'hidden')
  assert.equal(normalizeTrackVisibility(undefined), 'public')
  assert.equal(normalizeTrackVisibility('что-то'), 'public')
  assert.equal(isTrackEmbeddable('public'), true)
  assert.equal(isTrackEmbeddable('private'), false)
  assert.equal(isTrackEmbeddable('hidden'), false)
})

test('подпись фото: своя для ключа, варианта и срока', () => {
  const secret = 'test-secret-test-secret-test-secret'
  // Срок считаем от текущего времени: проверка подписи смотрит на часы
  const now = Math.floor(Date.now() / 1000)
  const exp = now + 600
  const params = { key: 'abcdef0123456789abcdef0123456789', photoId: 'p-1', variant: 'thumb', exp }
  const signature = embedPhotoSignature(secret, params)

  assert.equal(verifyEmbedPhotoSignature(secret, { ...params, signature }), true)

  // Подпись не подходит другому варианту или другому ключу
  assert.equal(verifyEmbedPhotoSignature(secret, { ...params, variant: 'medium', signature }), false)
  assert.equal(
    verifyEmbedPhotoSignature(secret, { ...params, key: 'ffffffffffffffffffffffffffffffff', signature }),
    false
  )
  // Просроченная ссылка и подделанный срок
  assert.equal(verifyEmbedPhotoSignature(secret, { ...params, signature }, exp + 1), false)
  assert.equal(verifyEmbedPhotoSignature(secret, { ...params, exp: exp + 60, signature }), false)
  // Пустой секрет — подписи нет
  assert.equal(verifyEmbedPhotoSignature('', { ...params, signature }), false)
})

