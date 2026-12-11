import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { normalizeEmbedOptions } from '#shared/utils/embedOptions'
import { isTrackEmbeddable } from '#shared/utils/trackVisibility'
import { fail, failFromError } from '../../../utils/apiResponse'
import { listEmbedPhotos } from '../../../utils/embedPhotos'
import { sendPayload } from '../../../utils/payloadResponse'
import { trackGeometry } from '../../../utils/trackStorage'
import { assertEmbedAccess } from '../../../utils/widgetAccess'
import { parseWidgetSettings } from '../../../utils/widgets'

// Данные трека для встроенного виджета: упрощённая линия, габариты, метрики
// и подписанные адреса фото. Полных точек и GPX здесь нет — на чужой странице
// они не нужны.
//
// Доступ проверяет assertEmbedAccess: ключ, активность, план владельца, домен
// страницы и лимиты. Дальше остаётся убедиться, что трек свой и открыт
// для встраивания

// Что из адреса может переопределить настройки виджета: только оформление.
// Подпись кнопки, её цвет и высоту задаёт кабинет
const QUERY_OPTIONS = ['lang', 'theme', 'photos', 'terrain', 'autoplay']

function embedOptions(query, settings) {
  const overrides = {}

  for (const name of QUERY_OPTIONS) {
    const value = query[name]

    if (value !== undefined && value !== '') overrides[name] = value
  }

  return normalizeEmbedOptions({ ...settings, ...overrides })
}

export default defineEventHandler(async (event) => {
  let access

  try {
    access = assertEmbedAccess(event)
  } catch (error) {
    return failFromError(event, error, 'Виджет недоступен')
  }

  const { widget, key } = access
  const found = await trackGeometry(widget.userId, getRouterParam(event, 'id'))

  if (!found) return fail(event, 404, 'Трек не найден')

  // Закрытый трек не отдаём даже с верным ключом: владелец мог поменять
  // видимость после того, как клиент вставил код на страницу
  if (!isTrackEmbeddable(found.track.visibility)) {
    return fail(event, 403, 'Этот трек закрыт для встраивания')
  }

  // Показ считает отдельный эндпоинт /api/embed/view: страница виджета шлёт
  // отметку, когда 3D-карта действительно загрузилась. Здесь её быть не должно —
  // иначе один показ считался бы дважды, и «Повторить» добавлял бы показы

  const options = embedOptions(getQuery(event), parseWidgetSettings(widget.settings))
  const track = found.track
  const body = JSON.stringify({
    ok: true,
    options,
    track: {
      id: track.id,
      name: track.name,
      startedAt: track.startedAt,
      distanceKm: track.distanceKm,
      ascentM: track.ascentM,
      movingTimeMin: track.movingTimeMin
    },
    // Упрощённая линия: массив линий по [lon, lat], как в обзоре треков
    coords: found.coords,
    bbox: found.bbox,
    photos: options.photos ? listEmbedPhotos(key, track.id) : []
  })

  return sendPayload(event, {
    key: `embed:${widget.id}:${track.id}`,
    text: body,
    contentType: 'application/json; charset=utf-8'
  })
})
