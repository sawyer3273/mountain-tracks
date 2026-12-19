// Обратный путь (админ): трек дополняется своими же точками в обратном порядке.
// Маршрут получается «туда и обратно»: точка разворота — последняя точка трека —
// остаётся посередине и не дублируется, старт и финиш совпадают. Обратные точки
// берут высоту из исходных, а время у них пустое (null): выдумывать отметки
// времени нельзя, иначе сервер посчитает по ним скорость и время в движении.
//
// Сегменты — в формате редактора: [[lon, lat, ele, time], ...]. На вход идут
// сегменты, разобранные из GPX (parseGpxTrack + formatEditorSegments).
// Модуль без базы и файлов: только геометрия, поэтому его легко тестировать.

export function appendReverseSegments(segments) {
  const source = (Array.isArray(segments) ? segments : [])
    .map((points) =>
      (Array.isArray(points) ? points : [])
        .filter(
          (point) =>
            Array.isArray(point) &&
            Number.isFinite(Number(point[0])) &&
            Number.isFinite(Number(point[1]))
        )
        .map((point) => [
          Number(point[0]),
          Number(point[1]),
          point[2] === null || point[2] === undefined || !Number.isFinite(Number(point[2]))
            ? null
            : Number(point[2]),
          point[3] === null || point[3] === undefined || !Number.isFinite(Number(point[3]))
            ? null
            : Number(point[3])
        ])
    )
    .filter((points) => points.length > 1)

  if (!source.length) return null

  const reversed = []

  // Обратный путь идёт сегментами в обратном порядке: сначала последний, потом
  // предыдущие. Точку разворота в первый обратный сегмент не добавляем — она уже
  // закрывает последний прямой сегмент. Исключение — сегмент из двух точек: после
  // отбрасывания точки разворота остаётся одна точка, а такой сегмент разбор GPX
  // треком не считает, поэтому точку разворота оставляем началом возврата
  for (let index = source.length - 1; index >= 0; index--) {
    const points = source[index]
    const isTurnaround = index === source.length - 1
    const tail = isTurnaround ? points.slice(0, -1) : points
    const back = tail
      .slice()
      .reverse()
      .map(([lon, lat, ele]) => [lon, lat, ele, null])

    if (isTurnaround && back.length < 2) {
      const [lon, lat, ele] = points[points.length - 1]
      back.unshift([lon, lat, ele, null])
    }

    if (back.length > 1) reversed.push(back)
  }

  if (!reversed.length) return null

  return {
    segments: [...source, ...reversed],
    originalPointCount: source.reduce((sum, points) => sum + points.length, 0),
    appendedPointCount: reversed.reduce((sum, points) => sum + points.length, 0)
  }
}
