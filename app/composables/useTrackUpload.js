import {
  dateInputValue,
  discoverStartDate,
  isoFromDateInput,
  trackDateIso
} from '#shared/utils/trackDate'
import { findKeyPoints, parseGpx } from '~/utils/gpx'
import { decimateSegments, trackPointStep } from '~/utils/trackPoints'

// Загрузка GPX: выбор файлов, разбор, черновики с названием и датой похода и
// отправка на сервер. Композабл общий для обычной карты и 3D-обзора — кнопка там
// та же, а разметку (кнопку, поле выбора файлов и панель черновиков) каждый
// компонент рисует сам, в своём месте и своими стилями.
// Отправку на сервер и состояние загрузки ведёт useTracks: список треков общий
export function useTrackUpload() {
  const { authRequired, isUploading, uploadTracks } = useTracks()

  // Разбор выбранных файлов: чтение GPX и подбор названий идут до отправки
  const isParsing = ref(false)
  // Черновики только что выбранных файлов: показываются до сохранения
  const drafts = ref([])
  // Ошибка выбора файлов и сохранения — она относится к кнопке загрузки
  const error = ref('')

  // Шаг прореживания точек читаем один раз в setup: настройка приходит из
  // runtimeConfig и на ходу не меняется. Точки для карты нужны такими же, как у
  // треков, загруженных с сервера
  const pointStep = trackPointStep()
  let draftSeq = 0

  // Текст кнопки загрузки: показываем, на каком шаге она сейчас
  const uploadButtonLabel = computed(() => {
    if (isParsing.value) return 'Читаем файлы…'
    if (isUploading.value) return 'Сохраняем на сервере…'

    return 'Выбрать GPX-файлы'
  })

  // Кнопка занята: идёт разбор файлов или сохранение на сервере
  const isBusy = computed(() => isParsing.value || isUploading.value)

  // Поле выбора файлов скрытое — его открывает кнопка; элемент принадлежит
  // разметке компонента, поэтому приходит аргументом
  function openFileDialog(inputEl) {
    inputEl?.click()
  }

  // Название из имени файла: запасной вариант, пока карта не подсказала своё
  function baseNameOf(fileName) {
    return fileName.replace(/\.[^.]+$/, '').trim()
  }

  // Разбираем один GPX-файл в черновик: текст уйдёт на сервер после подтверждения
  // названия, точки для карты берём прореженными — как и у треков с сервера
  async function readDraft(file) {
    const gpx = await file.text()

    // parseGpx бросает ошибку с текстом для пользователя, если файл не разобрался
    const { segments, distanceKm, ascentM, name: gpxName } = parseGpx(gpx)
    // Название подбираем по всем точкам, а не по прореженным: вершина может попасть
    // между ними
    const { start, highest } = findKeyPoints(segments)
    // Дату похода ищем теми же правилами, что и сервер: в форме сразу стоит та дата,
    // которая попадёт в метаданные, и её можно поправить
    const { startedAt, dateSource } = discoverStartDate(gpx)
    const date = dateInputValue(startedAt)

    return {
      key: (draftSeq += 1),
      fileName: file.name,
      gpx,
      gpxName,
      segments: decimateSegments(segments, pointStep),
      distanceKm,
      ascentM,
      start,
      highest,
      // Пока название не подобрано, в поле стоит название из GPX, иначе — имя файла
      name: gpxName || baseNameOf(file.name) || 'Новый трек',
      edited: false,
      // Откуда взялось название: 'peak' | 'area' | 'gpx' | 'filename'
      source: '',
      // Дата похода: значение для <input type="date">, исходное значение (чтобы понять,
      // что её изменили) и источник — 'gpx' | 'metadata' | 'upload'
      date,
      dateInitial: date,
      dateSource,
      dateEdited: false,
      isSuggesting: false
    }
  }

  // Спрашиваем название у сервера: он сходит в Nominatim, а если не получится — вернёт
  // название из GPX или имя файла, так что ошибка запроса ничего не ломает
  async function suggestDraftName(draft) {
    // Ни старта, ни высоты нет — подбирать не по чему, остаётся название из файла
    if (!draft.start && !draft.highest) return

    draft.isSuggesting = true

    try {
      const { name, source } = await $fetch('/api/track-name', {
        method: 'POST',
        body: {
          start: draft.start,
          highest: draft.highest,
          fileName: draft.fileName,
          gpxName: draft.gpxName
        }
      })

      // Черновик уже сохранили или убрали — ответ не нужен
      if (!drafts.value.some((item) => item.key === draft.key)) return

      // Введённое пользователем название не перезаписываем
      if (!draft.edited && typeof name === 'string' && name.trim()) {
        draft.name = name.trim()
        draft.source = typeof source === 'string' ? source : ''
      }
    } catch {
      // Подсказка не пришла — остаётся название из GPX или имя файла
    } finally {
      draft.isSuggesting = false
    }
  }

  async function onFileChange(event) {
    // Пользователь может выбрать сразу несколько файлов
    const files = Array.from(event.target.files ?? [])
    // Сбрасываем input, чтобы повторный выбор тех же файлов снова вызывал change
    event.target.value = ''

    if (!files.length) return

    error.value = ''
    isParsing.value = true

    const parsed = []
    const failed = []

    try {
      // Файлы читаем по очереди: так понятно, какой именно файл не разобрался,
      // и в памяти не оказываются сразу все тексты GPX
      for (const file of files) {
        try {
          parsed.push(await readDraft(file))
        } catch (readError) {
          const reason = readError instanceof Error ? readError.message : 'не удалось прочитать'
          failed.push(`${file.name} (${reason})`)
        }
      }
    } finally {
      isParsing.value = false
    }

    // Неразобранные файлы не мешают остальным — просто перечисляем их в ошибке
    if (failed.length) error.value = `Не удалось прочитать: ${failed.join('; ')}`

    if (!parsed.length) return

    // Черновики показываем сразу с именем файла, названия по карте придут следом.
    // Дальше работаем с реактивными копиями из drafts: правки должны попадать в разметку
    drafts.value = [...drafts.value, ...parsed]

    const added = drafts.value.slice(-parsed.length)

    // Подбираем названия по очереди: сервер и сам сдерживает внешние запросы,
    // но пачку параллельных запросов ему отправлять незачем
    for (const draft of added) {
      await suggestDraftName(draft)
    }
  }

  // Пользователь правит поле: его вариант названия важнее подсказки
  function onDraftRename(key, value) {
    const draft = drafts.value.find((item) => item.key === key)
    if (!draft) return

    draft.name = value
    draft.edited = true
  }

  // Правка даты похода: своё значение важнее найденного в GPX. Вернули исходную
  // дату — значит ничего не меняли, и источник останется прежним
  function onDraftDate(key, value) {
    const draft = drafts.value.find((item) => item.key === key)
    if (!draft) return

    draft.date = value
    draft.dateEdited = value !== draft.dateInitial
  }

  // Выбранная в календаре дата в виде ISO; null — поле пустое или дата вне границ
  // (раньше 2000 года, позже завтрашнего дня)
  function draftStartedAt(draft) {
    const iso = isoFromDateInput(draft.date)

    return iso && trackDateIso(iso) ? iso : null
  }

  // Сохраняем на сервер ровно то, что осталось в полях ввода. Возвращаем списки:
  // что сохранилось и что нет — компонент решает, что открыть после загрузки
  async function saveDrafts() {
    // Непоправленную дату не отправляем — её определит сервер по GPX. Изменённую
    // отправляем как startedAt: сервер запишет её и поставит источник "manual"
    const changed = drafts.value.filter((draft) => draft.dateEdited)
    const badDate = changed.find((draft) => !draftStartedAt(draft))

    if (badDate) {
      const title = badDate.name.trim() || badDate.fileName

      error.value = `Проверьте дату похода у трека «${title}»: не раньше 2000 года и не позже завтрашнего дня`

      return { added: [], failed: [] }
    }

    const payloads = drafts.value.map((draft) => ({
      name: draft.name.trim() || baseNameOf(draft.fileName) || 'Новый трек',
      gpx: draft.gpx,
      startedAt: draft.dateEdited ? draftStartedAt(draft) : null,
      distanceKm: draft.distanceKm,
      ascentM: draft.ascentM,
      segments: draft.segments
    }))

    error.value = ''

    const { added, failed } = await uploadTracks(payloads)

    // Файлы уже на сервере (или получили отказ) — держать их в памяти незачем
    drafts.value = []

    if (failed.length) {
      error.value = added.length
        ? `Загружено ${added.length} из ${payloads.length}. Не удалось: ${failed.join('; ')}`
        : `Не удалось загрузить: ${failed.join('; ')}`
    }

    return { added, failed }
  }

  // Отмена: разобранные файлы выбрасываем, на сервер ничего не уходит
  function cancelDrafts() {
    drafts.value = []
  }

  return {
    authRequired,
    isUploading,
    isParsing,
    isBusy,
    drafts,
    error,
    uploadButtonLabel,
    openFileDialog,
    onFileChange,
    onDraftRename,
    onDraftDate,
    saveDrafts,
    cancelDrafts
  }
}
