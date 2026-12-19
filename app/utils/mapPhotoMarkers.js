// Маркеры фото на картах Leaflet: одни и те же на /map (components/TrackMap.vue)
// и на странице трека (components/TrackMap2D.vue). Подпись снимка приходит от
// пользователя, поэтому попадает в DOM только текстом (textContent, alt, title).
// Стили маркеров и попапа — общие: assets/css/map-photos.css

const MARKER_SIZE = 46
const MARKER_ANCHOR = 23

// Круглое превью с белой рамкой. Бейдж с числом комментариев рисуется, только
// если карта знает сводку (на странице трека её нет — commentCount остаётся 0)
export function photoMarkerIcon(leaflet, photo, { commentCount = 0 } = {}) {
  const element = document.createElement('div')

  element.className = 'track-photo-marker'

  // Круг с превью — отдельный внутренний блок, чтобы бейдж комментариев
  // мог выступать за его край и не обрезался скруглением
  const circle = document.createElement('div')

  circle.className = 'track-photo-marker__circle'

  const image = document.createElement('img')

  image.className = 'track-photo-marker__image'
  image.src = photo.thumbUrl
  image.alt = photo.caption ? `Фото: ${photo.caption}` : 'Фото'
  image.loading = 'lazy'
  circle.append(image)
  element.append(circle)

  const count = Number(commentCount) || 0

  if (count > 0) {
    const badge = document.createElement('span')

    badge.className = 'track-photo-marker__badge'
    badge.textContent = String(count)
    badge.setAttribute('aria-label', `Комментариев к фото: ${count}`)
    element.append(badge)
  }

  return leaflet.divIcon({
    html: element,
    className: 'track-photo-marker-wrapper',
    iconSize: [MARKER_SIZE, MARKER_SIZE],
    iconAnchor: [MARKER_ANCHOR, MARKER_ANCHOR]
  })
}

// Содержимое попапа: превью и подпись. Клик по превью (и Enter/Пробел с
// клавиатуры) открывает большой просмотр — что именно, решает карта через onOpen:
// на /map это панель комментариев, на странице трека — лайтбокс
export function photoPopupContent(photo, { onOpen = null, openTitle = 'Открыть фото' } = {}) {
  const root = document.createElement('div')

  root.className = 'track-photo-popup'

  const image = document.createElement('img')

  image.className = 'track-photo-popup__image'
  image.src = photo.thumbUrl
  image.alt = photo.caption ? `Фото: ${photo.caption}` : 'Фото'
  image.loading = 'lazy'
  image.title = openTitle
  image.setAttribute('role', 'button')
  image.tabIndex = 0

  function open() {
    onOpen?.(photo)
  }

  image.addEventListener('click', open)
  image.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return

    event.preventDefault()
    open()
  })
  root.append(image)

  if (photo.caption) {
    const caption = document.createElement('p')

    caption.className = 'track-photo-popup__caption'
    caption.textContent = photo.caption
    root.append(caption)
  }

  return root
}
