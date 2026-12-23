// Деления оси для SVG-графиков: общий код профиля высоты и аналитики трека.
// Без DOM — модуль годится для серверного рендера и обычных Node-тестов.

// «Круглые» деления оси: шаг 1, 2, 2,5, 5 или 10 умножить на 10^n. Иначе подписи
// выглядели бы как 0, 1,7, 3,4, 5,1 — по ним не прочитать расстояние
export function axisTicks(min, max, target) {
  const span = max - min
  if (!(span > 0)) return []

  const rough = span / target
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10]
    .map((factor) => factor * power)
    .find((value) => value >= rough)

  if (!step) return []

  const ticks = []
  const first = Math.ceil(min / step - 1e-9) * step

  for (let value = first; value <= max + step * 1e-9; value += step) {
    // Округляем до шага: 0.30000000000000004 в подписях не нужен. Прибавление нуля
    // превращает -0 (его даёт Math.ceil от крошечного отрицательного числа) в обычный 0:
    // без этого первая подпись оси выглядела бы как «-0»
    ticks.push(Math.round(value / step) * step + 0)
  }

  return ticks
}
