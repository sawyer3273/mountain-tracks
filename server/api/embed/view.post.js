import { defineEventHandler, getQuery } from 'h3'
import { isTrackEmbeddable } from '#shared/utils/trackVisibility'
import { fail, failFromError } from '../../utils/apiResponse'
import { findTrackMeta } from '../../utils/trackStorage'
import { assertEmbedAccess } from '../../utils/widgetAccess'
import { registerWidgetView } from '../../utils/widgets'

// Показ виджета. Страница /embed/track/[id] присылает сюда одну отметку, когда
// 3D-карта уже загрузилась и вид готов: запрос данных о показе ещё ничего не
// говорит (браузер мог не осилить WebGL, карта могла упасть), а нажатие кнопки —
// это и есть открытие виджета. Отметку отправляет сама страница и один раз за
// открытие: перерисовка карты и кнопка «Повторить» внутри уже открытого окна
// второй показ не добавляют.
//
// Доступ тот же, что у данных: ключ, лимиты, активность, план владельца и домен
// страницы. Трек проверяем по метаданным из базы, не читая GPX, — иначе каждый
// показ стоил бы файла на 10 МБ
export default defineEventHandler((event) => {
  let access

  try {
    access = assertEmbedAccess(event)
  } catch (error) {
    return failFromError(event, error, 'Виджет недоступен')
  }

  const { widget } = access
  const track = findTrackMeta(widget.userId, getQuery(event).track)

  if (!track) return fail(event, 404, 'Трек не найден')

  // Закрытый трек не считаем даже с верным ключом: владелец мог поменять
  // видимость после того, как клиент вставил код на страницу
  if (!isTrackEmbeddable(track.visibility)) {
    return fail(event, 403, 'Этот трек закрыт для встраивания')
  }

  registerWidgetView(widget.id, track.id)

  return { ok: true }
})
