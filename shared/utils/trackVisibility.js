// Видимость трека для встраивания. Модуль общий для сервера и клиента: подписи
// в списке треков и правила проверки на сервере берутся из одного места.
//
// public — трек можно встраивать в виджеты на сайтах клиентов;
// private — встраивать нельзя (на нашем сайте трек виден как раньше);
// hidden — встраивать нельзя и он не попадает в поиск по названиям других
//          пользователей: так трек остаётся личным, хотя и лежит в общей базе
export const TRACK_PUBLIC = 'public'
export const TRACK_PRIVATE = 'private'
export const TRACK_HIDDEN = 'hidden'
export const TRACK_VISIBILITIES = [TRACK_PUBLIC, TRACK_PRIVATE, TRACK_HIDDEN]

export const TRACK_VISIBILITY_LABELS = {
  [TRACK_PUBLIC]: 'Можно встраивать',
  [TRACK_PRIVATE]: 'Не встраивать',
  [TRACK_HIDDEN]: 'Скрытый'
}

export const TRACK_VISIBILITY_HINTS = {
  [TRACK_PUBLIC]: 'Трек можно встроить в виджет на сайте клиента',
  [TRACK_PRIVATE]: 'Кнопка виджета у трека не появится, на нашем сайте трек виден как раньше',
  [TRACK_HIDDEN]: 'Не встраивается и не находится поиском у других пользователей'
}

export function isTrackVisibility(value) {
  return TRACK_VISIBILITIES.includes(value)
}

// Всё непонятное считаем public: треки из прошлых версий должны работать как раньше
export function normalizeTrackVisibility(value) {
  return isTrackVisibility(value) ? value : TRACK_PUBLIC
}

export function trackVisibilityLabel(value) {
  return TRACK_VISIBILITY_LABELS[normalizeTrackVisibility(value)]
}

export function trackVisibilityHint(value) {
  return TRACK_VISIBILITY_HINTS[normalizeTrackVisibility(value)]
}

// Можно ли встраивать трек в виджет
export function isTrackEmbeddable(value) {
  return normalizeTrackVisibility(value) === TRACK_PUBLIC
}
