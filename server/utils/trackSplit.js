import { createError } from 'h3'
import { profileWeightKg } from '#shared/utils/profile'
import {
  SPLIT_NAME_MAX_LENGTH,
  defaultSplitPartName,
  splitTrackSegments
} from '#shared/utils/trackSplit'
import { formatEditorSegments, formatGpxFromTrackSegments, parseGpxTrack } from './gpxPoints'
import { reassignPhotos } from './photoLinking'
import { computeTrackMetrics } from './trackMetrics'
import {
  get as getTrack,
  remove as removeTrack,
  save as saveTrack,
  updatePoints
} from './trackStorage'

// Название новой части: пустое поле заменяем названием по умолчанию, длинное
// обрезаем до того же лимита, что и при переименовании трека
function partName(value, baseName, index) {
  const text = typeof value === 'string' ? value.slice(0, SPLIT_NAME_MAX_LENGTH).trim() : ''

  return text || defaultSplitPartName(baseName, index)
}

// Разделение своего трека на части. Первая часть заменяет исходный трек (у него
// сохраняются id, дата, описание и видимость, а GPX, метрики, название и slug
// пересчитываются), остальные части создаются новыми треками. Точки-границы
// дублируются в соседних частях. Если создание хоть одной части сорвалось, уже
// созданные удаляем — в списке не должно остаться половины разделения. Права
// проверяются условием id + userId в getTrack
export async function splitTrack(userId, trackId, { points, names, weightKg = null } = {}) {
  const found = await getTrack(userId, trackId)

  if (!found) {
    throw createError({ statusCode: 404, message: 'Трек не найден' })
  }

  const segments = formatEditorSegments(parseGpxTrack(found.gpx))
  const result = splitTrackSegments(segments, points)

  if (!result.ok) {
    throw createError({ statusCode: 400, message: result.error })
  }

  const source = found.meta
  const partNames = Array.isArray(names) ? names : []
  const metricsWeight = profileWeightKg(weightKg)
  const created = []
  let firstPart = null

  try {
    // Остальные части создаём до замены исходного трека: если что-то сорвётся,
    // исходный трек ещё не тронут и откат сводится к удалению новых файлов
    for (let index = 1; index < result.parts.length; index++) {
      const name = partName(partNames[index], source.name, index)
      const gpx = formatGpxFromTrackSegments(result.parts[index].segments, name)

      const saved = await saveTrack(userId, {
        name,
        gpx,
        metrics: computeTrackMetrics(gpx, metricsWeight),
        date: { startedAt: source.startedAt, dateSource: source.dateSource },
        description: source.description,
        visibility: source.visibility,
        keepDate: true
      })

      created.push({ track: saved, gpx })
    }

    const firstName = partName(partNames[0], source.name, 0)
    const first = await updatePoints(userId, trackId, result.parts[0].segments, {
      name: firstName
    })

    firstPart = { track: first.meta, gpx: first.gpx }
  } catch (error) {
    for (let index = created.length - 1; index >= 0; index--) {
      try {
        await removeTrack(userId, created[index].track.id)
      } catch (rollbackError) {
        console.error(
          '[tracks] Не удалось удалить трек при откате разделения:',
          rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
        )
      }
    }

    throw error
  }

  // Геометрия исходного трека изменилась, а рядом появились новые части:
  // каждое фото заново находит свой трек по координатам, времени съёмки или группе.
  // Ошибка привязки не должна отменять уже выполненное разделение
  try {
    await reassignPhotos(userId)
  } catch (error) {
    console.error(
      '[photos] Не удалось перепривязать фото после разделения:',
      error instanceof Error ? error.message : String(error)
    )
  }

  return { parts: [firstPart, ...created] }
}
