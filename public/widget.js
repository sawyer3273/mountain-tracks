/*!
 * Mountain Tracks — встраивание 3D-трека.
 *
 * Ставится одной строкой на страницу клиента:
 *   <div data-mt-track="ID" data-mt-key="КЛЮЧ"></div>
 *   <script async src="https://ваш-домен/widget.js"></script>
 *
 * Скрипт превращает такой div в кнопку. По нажатию поверх страницы клиента
 * открывается окно во весь экран с нашей страницей /embed/track/<id>, а на
 * самой карте есть кнопка «Закрыть» (и клавиша Esc). Без зависимостей и
 * сборки: один файл, который можно положить на любой сайт.
 *
 * Настройки кнопки (все необязательные): data-mt-label (подпись),
 * data-mt-style (accent/light/dark), data-mt-accent (цвет акцента),
 * data-mt-lang, data-mt-theme, data-mt-photos, data-mt-terrain,
 * data-mt-autoplay.
 *
 * Блоки, добавленные на страницу позже (AJAX, ленивые секции), и кнопки,
 * выброшенные перерисовкой в Vue/React, подхватываются автоматически:
 * скрипт следит за DOM.
 */
(function () {
  'use strict'

  var SELECTOR = '[data-mt-track]'
  var STYLE_ID = 'mt-widget-styles'

  var DEFAULT_ACCENT = '#ff6b35'
  var ACCENT_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
  var LABELS = { ru: 'Смотреть 3D', en: 'View in 3D' }

  // Сообщение из iframe: страница карты просит закрыть окно
  var CLOSE_MESSAGE = 'mountain-tracks:close'

  // Адрес нашего сайта: берём его из src самого скрипта, чтобы клиенту не нужно
  // было указывать домен второй раз
  function scriptOrigin() {
    var script = document.currentScript
    var list
    var index

    if (!script || !script.src) {
      list = document.getElementsByTagName('script')

      // Ищем именно свой тег: последним в документе вполне может оказаться чужой
      // или вообще inline-скрипт без src
      for (index = list.length - 1; index >= 0; index -= 1) {
        if (/\/widget\.js(\?|#|$)/.test(list[index].src || '')) {
          script = list[index]
          break
        }
      }
    }

    if (!script || !script.src) return ''

    try {
      var url = new URL(script.src)

      return url.protocol + '//' + url.host
    } catch (error) {
      // Очень старые браузеры: отрезаем путь от адреса скрипта
      var match = String(script.src).match(/^(https?:\/\/[^/]+)/)

      return match ? match[1] : ''
    }
  }

  // Адрес считаем один раз, пока браузер ещё знает, какой скрипт выполняется:
  // из обработчика DOMContentLoaded и из mount() document.currentScript уже null
  var BASE_URL = scriptOrigin()

  function attr(element, name, fallback) {
    var value = element.getAttribute(name)

    return value === null || value === '' ? fallback : value
  }

  // Флаги: on/off, 1/0, true/false — значение по умолчанию приходит из настроек
  function flagOf(element, name, fallback) {
    var value = String(attr(element, name, fallback)).toLowerCase()

    return value === 'on' || value === '1' || value === 'true' || value === 'yes'
  }

  function langOf(element) {
    return String(attr(element, 'data-mt-lang', 'ru')).toLowerCase() === 'en' ? 'en' : 'ru'
  }

  // Подпись, стиль и цвет кнопки приходят из кабинета в data-атрибутах: скрипт
  // не делает ни одного запроса к своему серверу, кнопка рисуется сразу
  function labelOf(element) {
    return attr(element, 'data-mt-label', '') || LABELS[langOf(element)]
  }

  function styleOf(element) {
    var style = String(attr(element, 'data-mt-style', 'accent')).toLowerCase()

    return style === 'light' || style === 'dark' ? style : 'accent'
  }

  function accentOf(element) {
    var accent = String(attr(element, 'data-mt-accent', DEFAULT_ACCENT)).trim()

    return ACCENT_RE.test(accent) ? accent : DEFAULT_ACCENT
  }

  // Подпись на акцентном фоне: на светлом акценте (например, #1afffb) белый
  // текст не читается, поэтому яркость считаем по формуле WCAG
  function readableText(hex) {
    var value = hex.slice(1)
    var full = value.length === 3
      ? value.charAt(0) + value.charAt(0) + value.charAt(1) + value.charAt(1) + value.charAt(2) + value.charAt(2)
      : value
    var channels = [0, 2, 4].map(function (start) {
      var part = parseInt(full.substr(start, 2), 16) / 255

      return part <= 0.03928 ? part / 12.92 : Math.pow((part + 0.055) / 1.055, 2.4)
    })
    var luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]

    return luminance > 0.55 ? '#0f172a' : '#ffffff'
  }

  function pageUrl(element) {
    var params = [
      'key=' + encodeURIComponent(attr(element, 'data-mt-key', '')),
      'lang=' + langOf(element),
      'theme=' + encodeURIComponent(attr(element, 'data-mt-theme', 'light')),
      'photos=' + (flagOf(element, 'data-mt-photos', 'on') ? 'on' : 'off'),
      'terrain=' + (flagOf(element, 'data-mt-terrain', 'on') ? 'on' : 'off'),
      'autoplay=' + (flagOf(element, 'data-mt-autoplay', 'off') ? 'on' : 'off')
    ]

    return BASE_URL + '/embed/track/' + encodeURIComponent(attr(element, 'data-mt-track', '')) + '?' + params.join('&')
  }

  // Стили кнопки и окна держим в одном <style> в странице клиента: чужие правила
  // вёрстки кнопку не ломают, а отдельный CSS-файл ради десятка строк не нужен
  var STYLES = [
    '.mtw-btn{display:inline-flex;align-items:center;gap:8px;box-sizing:border-box;',
    'min-height:44px;padding:10px 18px;border:0;border-radius:10px;font:inherit;',
    'font-size:15px;font-weight:600;line-height:1.2;cursor:pointer;',
    'box-shadow:0 4px 14px rgba(15,23,42,.18);',
    'transition:transform .12s ease,filter .12s ease,box-shadow .12s ease}',
    '.mtw-btn:hover{transform:translateY(-1px);filter:brightness(.94)}',
    '.mtw-btn:focus-visible{outline:3px solid rgba(43,108,176,.65);outline-offset:2px}',
    '.mtw-btn__icon{width:1em;height:1em;flex:0 0 auto}',
    '.mtw-btn--light{background:#fff;color:#0f172a;border:1px solid #cbd5e0}',
    '.mtw-btn--dark{background:#1a202c;color:#fff}',
    '.mtw-overlay{position:fixed;top:0;left:0;right:0;bottom:0;inset:0;z-index:2147483000;',
    'margin:0;padding:0;border:0;background:#0f172a;overflow:hidden}',
    '.mtw-overlay__frame{display:block;width:100%;height:100%;border:0;background:#fff}'
  ].join('')

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return

    var style = document.createElement('style')

    style.id = STYLE_ID
    style.appendChild(document.createTextNode(STYLES))
    document.head.appendChild(style)
  }

  // Свою кнопку помним на самом элементе: по одному атрибуту data-mt-ready нельзя
  // понять, жива ли она — Vue/React могут выбросить кнопку, оставив сам div
  function buttonOf(element) {
    var button = element.__mtButton

    return button && button.parentNode === element ? button : null
  }

  function createButton(element) {
    var style = styleOf(element)
    var accent = accentOf(element)
    var button = document.createElement('button')
    var icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    var play = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    var text = document.createElement('span')

    button.type = 'button'
    button.className = 'mtw-btn mtw-btn--' + style
    button.setAttribute('aria-haspopup', 'dialog')

    // Акцентный стиль красим из настроек виджета, светлый и тёмный — из нашего CSS
    if (style === 'accent') {
      button.style.background = accent
      button.style.color = readableText(accent)
    }

    // Треугольник «играть»: сразу видно, что кнопка что-то открывает
    icon.setAttribute('class', 'mtw-btn__icon')
    icon.setAttribute('viewBox', '0 0 24 24')
    icon.setAttribute('aria-hidden', 'true')
    play.setAttribute('d', 'M8 5.5v13l11-6.5z')
    play.setAttribute('fill', 'currentColor')
    icon.appendChild(play)

    text.textContent = labelOf(element)
    button.appendChild(icon)
    button.appendChild(text)
    button.addEventListener('click', function () {
      open(element)
    })

    return button
  }

  // Открытое окно одно на страницу: второй виджет закрывает первый
  var current = null

  function open(element) {
    if (!BASE_URL) return
    if (current) close()

    ensureStyles()

    var title = attr(element, 'data-mt-title', '3D-трек на карте')
    var overlay = document.createElement('div')
    var frame = document.createElement('iframe')
    var scrollbar = window.innerWidth - document.documentElement.clientWidth

    // Карта занимает всё окно: никакой рамки и отступов вокруг неё нет,
    // закрывает её кнопка на самой карте (и Esc)
    overlay.className = 'mtw-overlay'
    overlay.setAttribute('role', 'dialog')
    overlay.setAttribute('aria-modal', 'true')
    overlay.setAttribute('aria-label', title)

    frame.className = 'mtw-overlay__frame'
    frame.src = pageUrl(element)
    frame.title = title
    frame.setAttribute('allowfullscreen', '')
    // Домен клиента нам нужен в Referer: по нему сервер решает, можно ли
    // показывать виджет на этой странице
    frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin')

    overlay.appendChild(frame)
    document.body.appendChild(overlay)

    current = {
      element: element,
      overlay: overlay,
      frame: frame,
      bodyOverflow: document.body.style.overflow,
      bodyPadding: document.body.style.paddingRight
    }

    // Страница под окном не прокручивается; пропавшую полосу прокрутки
    // компенсируем отступом, чтобы вёрстка клиента не дёрнулась вбок
    document.body.style.overflow = 'hidden'

    if (scrollbar > 0) {
      var padding = parseFloat(window.getComputedStyle(document.body).paddingRight) || 0

      document.body.style.paddingRight = padding + scrollbar + 'px'
    }

    frame.focus()
  }

  function close() {
    if (!current) return

    var state = current

    current = null
    document.body.style.overflow = state.bodyOverflow
    document.body.style.paddingRight = state.bodyPadding

    // iframe убираем совсем: вместе с ним освобождается WebGL-контекст карты
    if (state.overlay.parentNode) state.overlay.parentNode.removeChild(state.overlay)

    // Фокус возвращаем на кнопку, с которой открыли
    var button = state.element && buttonOf(state.element)

    if (button) button.focus()
  }

  // Esc закрывает окно и тогда, когда фокус остался на странице клиента...
  function onKeydown(event) {
    if (!current) return
    if (event.key === 'Escape' || event.key === 'Esc' || event.keyCode === 27) close()
  }

  // ...и тогда, когда фокус внутри карты: страница виджета присылает сообщение
  // из своего обработчика (кнопки Escape внутри iframe до нас не доходят)
  function onMessage(event) {
    if (!current) return
    if (event.source !== current.frame.contentWindow) return
    if (!event.data || event.data.type !== CLOSE_MESSAGE) return

    close()
  }

  document.addEventListener('keydown', onKeydown, true)
  window.addEventListener('message', onMessage)

  function mount(element) {
    if (!BASE_URL) return
    if (buttonOf(element)) return

    var trackId = attr(element, 'data-mt-track', '')
    var key = attr(element, 'data-mt-key', '')

    if (!trackId || !key) {
      if (window.console) console.warn('[mountain-tracks] Не хватает data-mt-track или data-mt-key')
      return
    }

    ensureStyles()

    var button = createButton(element)

    element.__mtButton = button
    element.setAttribute('data-mt-ready', '1')
    element.appendChild(button)
  }

  function mountAll() {
    var elements = document.querySelectorAll(SELECTOR)
    var index

    if (!BASE_URL) {
      if (window.console) {
        console.warn('[mountain-tracks] Не удалось определить адрес сайта по src скрипта widget.js')
      }

      return
    }

    for (index = 0; index < elements.length; index += 1) mount(elements[index])
  }

  // SPA-страницы перерисовывают свои блоки и выбрасывают нашу кнопку вместе с ними:
  // следим за DOM и возвращаем её на место. Заодно так подхватываются блоки,
  // добавленные позже (AJAX, ленивая подгрузка) — вручную звать mount() не нужно
  function watch() {
    if (typeof window.MutationObserver !== 'function') return

    var timer = null
    var observer = new window.MutationObserver(function () {
      if (timer) return

      timer = window.setTimeout(function () {
        timer = null
        mountAll()
      }, 100)
    })

    observer.observe(document.documentElement, { childList: true, subtree: true })
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountAll)
  } else {
    mountAll()
  }

  watch()

  // Виджеты, добавленные на страницу позже (AJAX, ленивые блоки), можно смонтировать
  // и вручную: window.MountainTracksWidget.mount(). close() — на случай, если окно
  // с картой нужно закрыть из кода страницы клиента
  window.MountainTracksWidget = { mount: mountAll, close: close }
})()
