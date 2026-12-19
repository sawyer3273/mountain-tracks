// Какая нижняя шторка открыта на мобильной карте: список треков или пользователи.
// Кнопки обеих шторок стоят в одной строке внизу экрана, поэтому открытой может быть
// только одна: открытие одной закрывает другую. Состояние общее для обычной карты,
// 3D-обзора и блока пользователей, чтобы они не спорили за место на экране
export function useMapMobileSheet() {
  const openSheet = useState('map:mobile-sheet', () => null)

  // Открыть шторку с именем name; другая шторка при этом закроется сама
  function openMobileSheet(name) {
    openSheet.value = name
  }

  // Закрыть шторку name (или любую, если имя не передано)
  function closeMobileSheet(name) {
    if (!name || openSheet.value === name) openSheet.value = null
  }

  // Кнопка в нижней строке: повторное нажатие закрывает свою шторку
  function toggleMobileSheet(name) {
    openSheet.value = openSheet.value === name ? null : name
  }

  return { openSheet, openMobileSheet, closeMobileSheet, toggleMobileSheet }
}
