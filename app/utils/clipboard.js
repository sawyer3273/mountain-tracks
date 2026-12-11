// Копирование текста в буфер обмена.
//
// navigator.clipboard браузер отдаёт только в защищённом окружении — HTTPS или
// localhost. Рабочий сайт открывается по http://<ip>, и там этого API нет вовсе,
// поэтому сначала пробуем современный способ, а при отказе (или отсутствии API)
// идём запасным путём: скрытое поле с текстом и document.execCommand('copy').
// Возвращаем true, если текст удалось положить в буфер.
export async function copyToClipboard(text) {
  const value = String(text ?? '')

  // Современный путь: нужен HTTPS и разрешение на запись в буфер
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value)

      return true
    } catch {
      // Нет разрешения или страница без фокуса — пробуем запасной способ ниже
    }
  }

  return legacyCopy(value)
}

// Запасной способ: поле вне экрана, выделение и копирование командой.
// Метод устаревший, но работает во всех браузерах и не требует HTTPS.
// position: fixed — чтобы страница не прыгала к полю в конце документа
function legacyCopy(value) {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false

  const field = document.createElement('textarea')

  field.value = value
  field.setAttribute('readonly', '')
  field.setAttribute('aria-hidden', 'true')
  field.style.position = 'fixed'
  field.style.top = '0'
  field.style.left = '-9999px'
  field.style.opacity = '0'
  document.body.appendChild(field)

  // Прежнее выделение возвращаем обратно: копирование не должно сбивать
  // каретку в форме рядом
  const selection = typeof document.getSelection === 'function' ? document.getSelection() : null
  const previous = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null

  let copied = false

  try {
    field.select()
    field.setSelectionRange(0, value.length)
    copied = document.execCommand('copy')
  } catch {
    copied = false
  } finally {
    field.remove()

    if (previous && selection) {
      try {
        selection.removeAllRanges()
        selection.addRange(previous)
      } catch {
        // Выделение уже неактуально — ничего страшного
      }
    }
  }

  return copied
}
