// Главная картинка обложки трека. Фото выбирает владелец в редактировании трека;
// если выбор не задан или выбранное фото больше не принадлежит треку, обложкой
// становится первое фото — сервер отдаёт снимки уже в нужном порядке.
export function resolveCoverPhotoId(photos, preferredId = null) {
  const list = Array.isArray(photos)
    ? photos.filter((photo) => photo && typeof photo.id === 'string' && photo.id)
    : []

  if (!list.length) return null

  const wanted = typeof preferredId === 'string' ? preferredId : ''

  if (wanted && list.some((photo) => photo.id === wanted)) return wanted

  return list[0].id
}
