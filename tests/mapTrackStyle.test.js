import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAP_COLOR_INVALID_MESSAGE,
  MAP_TRACK_OTHER_COLOR_DEFAULT,
  MAP_TRACK_SELECTED_COLOR_DEFAULT,
  MAP_TRACK_WIDTH_DEFAULT,
  MAP_TRACK_WIDTH_INVALID_MESSAGE,
  MAP_TRACK_WIDTH_MAX,
  MAP_TRACK_WIDTH_MIN,
  isValidMapColor,
  mapTrackLineStyles,
  mapTrackWeights,
  mapTrackWidthScale,
  normalizeMapColor,
  parseMapTrackWidth,
  profileMapStyle,
  profileMapTrackWidth
} from '../shared/utils/mapTrackStyle.js'

test('цвет линий: только #rrggbb, нормализуется в нижний регистр', () => {
  assert.equal(isValidMapColor('#2B6CB0'), true)
  assert.equal(isValidMapColor('  #ffffff  '), true)
  assert.equal(isValidMapColor('#fff'), false)
  assert.equal(isValidMapColor('red'), false)
  assert.equal(isValidMapColor('javascript:alert(1)'), false)
  assert.equal(isValidMapColor(null), false)
  assert.equal(normalizeMapColor('  #FF4D00 '), '#ff4d00')
  assert.equal(normalizeMapColor('нет'), MAP_TRACK_SELECTED_COLOR_DEFAULT)
  assert.equal(normalizeMapColor('', MAP_TRACK_OTHER_COLOR_DEFAULT), MAP_TRACK_OTHER_COLOR_DEFAULT)
  assert.equal(MAP_COLOR_INVALID_MESSAGE, 'Цвет: значение вида #rrggbb')
})

test('ширина линии: целое число в границах, иначе NaN', () => {
  assert.equal(parseMapTrackWidth(4), 4)
  assert.equal(parseMapTrackWidth(' 6 '), 6)
  assert.equal(parseMapTrackWidth(MAP_TRACK_WIDTH_MIN), MAP_TRACK_WIDTH_MIN)
  assert.equal(parseMapTrackWidth(MAP_TRACK_WIDTH_MAX), MAP_TRACK_WIDTH_MAX)
  assert.ok(Number.isNaN(parseMapTrackWidth(MAP_TRACK_WIDTH_MIN - 1)))
  assert.ok(Number.isNaN(parseMapTrackWidth(MAP_TRACK_WIDTH_MAX + 1)))
  assert.ok(Number.isNaN(parseMapTrackWidth(4.5)))
  assert.ok(Number.isNaN(parseMapTrackWidth('')))
  assert.ok(Number.isNaN(parseMapTrackWidth(null)))
  assert.ok(Number.isNaN(parseMapTrackWidth(true)))
  assert.ok(Number.isNaN(parseMapTrackWidth('abc')))
  assert.equal(profileMapTrackWidth('abc'), MAP_TRACK_WIDTH_DEFAULT)
  assert.equal(MAP_TRACK_WIDTH_INVALID_MESSAGE, 'Ширина линии: целое число от 1 до 10')
})

test('оформление из профиля: пустое и битое заменяется значениями по умолчанию', () => {
  assert.deepEqual(profileMapStyle(null), {
    selectedColor: MAP_TRACK_SELECTED_COLOR_DEFAULT,
    otherColor: MAP_TRACK_OTHER_COLOR_DEFAULT,
    width: MAP_TRACK_WIDTH_DEFAULT
  })
  assert.deepEqual(
    profileMapStyle({ mapSelectedColor: '#00AA11', mapOtherColor: '#ff0000', mapTrackWidth: 7 }),
    { selectedColor: '#00aa11', otherColor: '#ff0000', width: 7 }
  )
  assert.deepEqual(
    profileMapStyle({ mapSelectedColor: 'oops', mapOtherColor: null, mapTrackWidth: 99 }),
    {
      selectedColor: MAP_TRACK_SELECTED_COLOR_DEFAULT,
      otherColor: MAP_TRACK_OTHER_COLOR_DEFAULT,
      width: MAP_TRACK_WIDTH_DEFAULT
    }
  )
})

test('ширины 2D-линий: при ширине по умолчанию — прежние 4 и 3 px', () => {
  const styles = mapTrackLineStyles(profileMapStyle(null))
  assert.deepEqual(styles.selected, {
    color: MAP_TRACK_SELECTED_COLOR_DEFAULT,
    weight: 4,
    opacity: 0.9
  })
  assert.deepEqual(styles.other, {
    color: MAP_TRACK_OTHER_COLOR_DEFAULT,
    weight: 3,
    opacity: 0.85
  })
  // выбранный трек толще остальных, остальные — цветом «остальных треков»
  assert.equal(styles.selected.weight > styles.other.weight, true)
  assert.notEqual(styles.selected.color, styles.other.color)
  // оба цвета и ширина берутся из настроек: выбранный и все остальные треки
  const custom = mapTrackLineStyles({ selectedColor: '#00aa11', otherColor: '#ff0000', width: 8 })
  assert.equal(custom.selected.color, '#00aa11')
  assert.equal(custom.selected.weight, 8)
  assert.equal(custom.other.color, '#ff0000')
  assert.equal(custom.other.weight, 7)
  // минимальная ширина не даёт линиям схлопнуться в ноль
  assert.deepEqual(mapTrackWeights(MAP_TRACK_WIDTH_MIN), { selected: 1, other: 1 })
  assert.deepEqual(mapTrackWeights(MAP_TRACK_WIDTH_DEFAULT), {
    selected: MAP_TRACK_WIDTH_DEFAULT,
    other: MAP_TRACK_WIDTH_DEFAULT - 1
  })
})

test('масштаб 3D-линий: 4 px — единица, границы масштабируются', () => {
  assert.equal(mapTrackWidthScale(MAP_TRACK_WIDTH_DEFAULT), 1)
  assert.equal(mapTrackWidthScale(null), 1)
  assert.equal(mapTrackWidthScale(8), 2)
  assert.equal(mapTrackWidthScale(MAP_TRACK_WIDTH_MIN), 0.25)
  // вне диапазона и мусор — как ширина по умолчанию
  assert.equal(mapTrackWidthScale(0), 1)
  assert.equal(mapTrackWidthScale(100), 1)
})
