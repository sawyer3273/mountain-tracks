// Картинки стандартной метки Leaflet.
//
// Leaflet ищет их эвристикой: читает background-image у служебного
// div.leaflet-default-icon-path из leaflet.css и вырезает из URL каталог, а если
// не вышло — берёт путь у <link href$="leaflet.css">. В продакшн-сборке оба
// варианта мимо: мелкие png инлайнятся в CSS как data:URL (вырезать каталог
// некуда), а стили называются с хешем (leaflet.<hash>.css), поэтому путь
// остаётся пустым и браузер просит marker-icon-2x.png от корня сайта — 404.
// В dev-режиме CSS отдаётся по исходному пути, поэтому там метка видна.
//
// Подставляем пути явно: Vite сам превратит импорт в рабочий URL (data:URL или
// файл с хешем), и ни один запрос за картинкой не промахнётся
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'

// Вызывать на клиенте сразу после import('leaflet'): остальные размеры и якоря
// остаются штатными из L.Icon.Default, меняются только пути к файлам
export function setupLeafletDefaultIcon(leaflet) {
  const DefaultIcon = leaflet.Icon.Default

  // Эвристику отключаем целиком: иначе она допишет к нашим путям свой каталог
  DefaultIcon.prototype._getIconUrl = leaflet.Icon.prototype._getIconUrl
  DefaultIcon.mergeOptions({
    iconRetinaUrl: markerIcon2x,
    iconUrl: markerIcon,
    shadowUrl: markerShadow
  })
}
