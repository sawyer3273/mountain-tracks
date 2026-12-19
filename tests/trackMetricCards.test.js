import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDifficultyScale,
  difficultyMarkerPercent,
  formatDurationMinutes,
  formatMetricNumber,
  formatMetricPercent,
  formatMetricValue,
  formatScoreWord
} from '../app/utils/trackMetricCards.js'

test('карточки показателей: форматирование чисел и единиц', () => {
  assert.equal(formatMetricNumber(null), null)
  assert.equal(formatMetricNumber(''), null)
  assert.equal(formatMetricNumber('abc'), null)
  assert.equal(formatMetricNumber(17.14), '17,1')
  assert.equal(formatMetricNumber(17.14, { whole: true }), '17')
  assert.equal(formatMetricValue(1226.4, 'м', { whole: true }), '1\u202F226 м')
  assert.equal(formatMetricPercent(19.86), '19,9%')
  assert.equal(formatMetricPercent(null), null)
  assert.equal(formatMetricValue(null, 'км'), null)
  assert.equal(formatMetricValue(11.69, 'км'), '11,7 км')
})

test('карточки показателей: разряды разделены тонким пробелом', () => {
  const text = formatMetricNumber(12345.6, { whole: true })

  assert.equal(text, '12\u202F346')
  assert.equal(formatMetricValue(12345.6, 'м', { whole: true }), '12\u202F346 м')
})

test('карточки показателей: длительность в часах и минутах', () => {
  assert.equal(formatDurationMinutes(null), null)
  assert.equal(formatDurationMinutes(0), null)
  assert.equal(formatDurationMinutes(-5), null)
  assert.equal(formatDurationMinutes(41), '41 мин')
  assert.equal(formatDurationMinutes(90), '1 ч 30 мин')
  assert.equal(formatDurationMinutes(120), '2 ч')
  assert.equal(formatDurationMinutes(139.4), '2 ч 19 мин')
})

test('карточки показателей: склонение слова «балл»', () => {
  assert.equal(formatScoreWord(0), 'баллов')
  assert.equal(formatScoreWord(1), 'балл')
  assert.equal(formatScoreWord(2), 'балла')
  assert.equal(formatScoreWord(4), 'балла')
  assert.equal(formatScoreWord(5), 'баллов')
  assert.equal(formatScoreWord(11), 'баллов')
  assert.equal(formatScoreWord(21), 'балл')
  assert.equal(formatScoreWord(22), 'балла')
  assert.equal(formatScoreWord(30.1), 'балла')
  assert.equal(formatScoreWord(35), 'баллов')
  assert.equal(formatScoreWord(null), 'баллов')
})

test('карточки показателей: шкала сложности из уровней', () => {
  const scale = buildDifficultyScale()

  assert.equal(scale.max, 50)
  assert.deepEqual(
    scale.segments.map((segment) => [segment.key, segment.width]),
    [
      ['easy', 10],
      ['medium', 10],
      ['hard', 15],
      ['extreme', 15]
    ]
  )
})

test('карточки показателей: шкала сложности с закрытым последним уровнем', () => {
  const scale = buildDifficultyScale([
    { key: 'a', label: 'A', maxScore: 5 },
    { key: 'b', label: 'B', maxScore: 12 }
  ])

  assert.equal(scale.max, 12)
  assert.deepEqual(
    scale.segments.map((segment) => segment.width),
    [5, 7]
  )
})

test('карточки показателей: маркер шкалы не выходит за края', () => {
  assert.ok(Math.abs(difficultyMarkerPercent(30.1, 50) - 60.2) < 1e-9)
  assert.equal(difficultyMarkerPercent(0, 50), 0)
  assert.equal(difficultyMarkerPercent(80, 50), 100)
  assert.equal(difficultyMarkerPercent(-10, 50), 0)
  assert.equal(difficultyMarkerPercent(null, 50), null)
  assert.equal(difficultyMarkerPercent(10, 0), null)
})
