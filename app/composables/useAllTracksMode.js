// Режим «Все треки»: общий для обычной карты и 3D-обзора, поэтому выбор
// переживает переключение видов и возврат на страницу в пределах сессии.
// По умолчанию открыт обзор публичных треков всех пользователей; ссылка на
// конкретный трек или выбор человека в блоке справа переключают на треки пользователя
export function useAllTracksMode() {
  const allTracksMode = useState('map:all-tracks-mode', () => true)

  function setAllTracksMode(value) {
    allTracksMode.value = Boolean(value)
  }

  function toggleAllTracksMode() {
    allTracksMode.value = !allTracksMode.value
  }

  return {
    allTracksMode: readonly(allTracksMode),
    setAllTracksMode,
    toggleAllTracksMode
  }
}
