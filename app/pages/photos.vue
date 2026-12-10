<script setup>
import { toMessage } from '~/utils/trackApi'

// Страница «Фото»: загрузка пачки снимков с прогрессом, результат по каждому файлу,
// группы фото (переименование и превращение в трек) и блок «Без места» с ручной
// постановкой маркера. Саму привязку к трекам делает сервер — здесь только показ.
useHead({ title: 'Фото — Mountain Tracks' })

const {
  currentUserId,
  photos,
  groups,
  isLoading,
  errorMessage,
  unplacedPhotos,
  loadPhotos,
  photosOfGroup,
  uploadFiles,
  updatePhoto,
  removePhoto,
  renameGroup,
  convertGroupToTrack
} = usePhotos()

// После «Создать трек из группы» список треков на главной должен быть свежим.
// Оттуда же берём названия треков: в самом фото приходит только trackId
const { loadTracks, tracks } = useTracks()

// id трека → сам трек: нужны и название, и дата начала — по одной тропе могут идти
// треки с одинаковыми названиями, различает их дата
const trackInfo = computed(() => {
  const info = new Map()

  for (const track of tracks.value) info.set(track.id, track)

  return info
})

// К какому именно треку привязано фото. Пока список треков не пришёл (или трек
// уже удалён), остаётся общая подпись без названия
function trackLabel(trackId) {
  const name = trackInfo.value.get(trackId)?.name

  return name ? `${name}` : 'Привязано к треку'
}

// Подпись варианта в списке подходящих треков: название, дата начала и расстояние
// до линии — видно, какой трек ближе и чем отличаются тёзки
function candidateLabel(candidate) {
  const track = trackInfo.value.get(candidate.id)
  const parts = [candidate.name || track?.name || 'Без названия']

  if (track?.startedAt) parts.push(new Date(track.startedAt).toLocaleDateString('ru-RU'))
  if (candidate.distanceM !== null) parts.push(`${candidate.distanceM} м`)

  return parts.join(' · ')
}

// «Все фото» сервер отдаёт от новых к старым по дате съёмки, а снимки без
// EXIF-даты — в конце (server/utils/photos.ts). Фильтр по треку — здесь: у троп,
// которые идут рядом, снимки разных треков перемешаны, и искать нужные глазами долго
const ALL_TRACKS = ''
const WITHOUT_TRACK = 'none'
const trackFilter = ref('')

// Сколько снимков у каждого трека: в фильтр попадают только треки с фото — по
// пустым трекам отбирать нечего
const photoCountByTrack = computed(() => {
  const counts = new Map()

  for (const photo of photos.value) {
    if (!photo.trackId) continue

    counts.set(photo.trackId, (counts.get(photo.trackId) ?? 0) + 1)
  }

  return counts
})

// Варианты фильтра: название и число снимков. Дата начала добавляется только
// тёзкам — по одной тропе могли пройти несколько раз, и треки называются
// одинаково; без этого список получался слишком длинным для выпадающего поля.
// Сортировка по названию — так трек проще найти
const trackFilterOptions = computed(() => {
  const list = [...photoCountByTrack.value.entries()].map(([id, count]) => ({
    id,
    count,
    name: trackInfo.value.get(id)?.name || 'Трек без названия',
    startedAt: trackInfo.value.get(id)?.startedAt ?? null
  }))
  const sameNameCounts = new Map()

  for (const item of list) sameNameCounts.set(item.name, (sameNameCounts.get(item.name) ?? 0) + 1)

  return list
    .map((item) => {
      const parts = [item.name]

      if (item.startedAt && sameNameCounts.get(item.name) > 1) {
        parts.push(new Date(item.startedAt).toLocaleDateString('ru-RU'))
      }

      parts.push(`${item.count} фото`)

      return { id: item.id, label: parts.join(' · ') }
    })
    .sort((a, b) => a.label.localeCompare(b.label, 'ru'))
})

const withoutTrackCount = computed(() => photos.value.filter((photo) => !photo.trackId).length)

const isTrackFiltered = computed(() => trackFilter.value !== ALL_TRACKS)
const filteredPhotos = computed(() => {
  if (trackFilter.value === ALL_TRACKS) return photos.value
  if (trackFilter.value === WITHOUT_TRACK) return photos.value.filter((photo) => !photo.trackId)

  return photos.value.filter((photo) => photo.trackId === trackFilter.value)
})

const filteredEmptyMessage = computed(() =>
  trackFilter.value === WITHOUT_TRACK
    ? 'Снимков без трека нет.'
    : 'У выбранного трека пока нет снимков.'
)

// Трек удалили или у него не осталось фото — возвращаем полный список, иначе в
// поле осталось бы значение, которого нет среди вариантов
watch(trackFilterOptions, (options) => {
  const value = trackFilter.value

  if (value === ALL_TRACKS || value === WITHOUT_TRACK) return
  if (options.some((option) => option.id === value)) return

  trackFilter.value = ALL_TRACKS
})

// Дата съёмки в карточке: по ней видно, что список идёт от новых к старым
function formatTakenAt(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''

  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const fileInputEl = ref(null)
const isUploading = ref(false)
// Прогресс идёт по файлам очереди, результат приходит одной пачкой от сервера
const uploadQueue = ref([])
const uploadResults = ref([])
const pageError = ref('')

const groupNameDrafts = ref({})
const busyGroupId = ref(null)
const busyPhotoId = ref(null)
const placing = ref(null)
const pickedPoint = ref(null)

const groupCards = computed(() =>
  groups.value.map((group) => ({ group, photos: photosOfGroup(group.id) }))
)
const hasPhotos = computed(() => photos.value.length > 0)

onMounted(() => {
  loadPhotos()
  // Названия треков нужны и подписям карточек, и вариантам фильтра «Все фото».
  // При открытии страницы напрямую список треков ещё пуст — его грузит главная,
  // поэтому здесь догружаем сами; гостю loadTracks просто выставит флаг «нужен вход»
  loadTracks()
})

function openFileDialog() {
  if (isUploading.value) return

  fileInputEl.value?.click()
}

async function onFilesSelected(event) {
  const files = [...(event.target.files ?? [])]
  event.target.value = ''

  if (!files.length) return

  pageError.value = ''
  uploadResults.value = []
  uploadQueue.value = files.map((file) => ({ name: file.name, ratio: 0 }))
  isUploading.value = true

  try {
    uploadResults.value = await uploadFiles(files, ({ index, ratio }) => {
      const item = uploadQueue.value[index]

      if (item) item.ratio = ratio
    })
  } catch (error) {
    pageError.value = toMessage(error, 'Не удалось загрузить фотографии')
  } finally {
    uploadQueue.value = uploadQueue.value.map((item) => ({ ...item, ratio: 1 }))
    isUploading.value = false
  }
}

// Статус из ответа сервера → подпись в списке результатов
const STATUS_LABELS = {
  track: 'Привязано к треку',
  group: 'Добавлено в группу',
  waiting: 'Ждёт трек или соседние фото',
  unplaced: 'Нет координат',
  error: 'Ошибка'
}

function statusLabel(result) {
  return result.ok ? STATUS_LABELS[result.status] ?? 'Загружено' : STATUS_LABELS.error
}

function resultThumb(result) {
  return result.ok && result.id ? `/api/photos/${result.id}/thumb` : ''
}

// Редактор фото: подпись, место съёмки и трек правятся в той же карточке, что и на
// карте (components/PhotoEditor.vue). Открывается карандашом в карточке «Все фото»:
// в самой карточке подпись только показывается, чтобы правка шла одним путём —
// через редактор с картой места и списком треков рядом. Снимок храним копией:
// список с сервера обновляется, а открытое фото подменять нельзя
const editingPhoto = ref(null)

function openPhotoEditor(photo) {
  editingPhoto.value = { ...photo }
}

// Сохранили: редактор уже перечитал список (usePhotos.updatePhoto), поэтому карточка
// показывает новую подпись, место и привязку — остаётся закрыть редактор
function onPhotoSaved() {
  editingPhoto.value = null
}

// Спорная привязка: фото подходит к нескольким трекам (тропы идут рядом) —
// сохраняем выбранный. Сервер проверяет, что трек свой, снимает фото с группы
// и возвращает обновлённый список с пересчитанными привязками
async function onTrackChoice(photo, event) {
  const trackId = String(event.target.value ?? '')
  if (!trackId || trackId === photo.trackId) return

  busyPhotoId.value = photo.id
  pageError.value = ''

  try {
    await updatePhoto(photo.id, { trackId })
  } catch (error) {
    pageError.value = toMessage(error, 'Не удалось привязать фото к треку')
    // Не сохранилось — возвращаем в списке прежний трек
    event.target.value = photo.trackId ?? ''
  } finally {
    busyPhotoId.value = null
  }
}

async function onDeletePhoto(photo) {
  if (!window.confirm('Удалить это фото?')) return

  busyPhotoId.value = photo.id
  pageError.value = ''

  try {
    await removePhoto(photo.id)
  } catch (error) {
    pageError.value = toMessage(error, 'Не удалось удалить фото')
  } finally {
    busyPhotoId.value = null
  }
}

function startPlacing(photo) {
  placing.value = photo
  pickedPoint.value =
    photo.lat !== null && photo.lng !== null ? { lat: photo.lat, lng: photo.lng } : null
}

function onPickPoint(point) {
  pickedPoint.value = point
}

async function savePlacement() {
  if (!placing.value || !pickedPoint.value) return

  busyPhotoId.value = placing.value.id
  pageError.value = ''

  try {
    await updatePhoto(placing.value.id, { lat: pickedPoint.value.lat, lng: pickedPoint.value.lng })
    placing.value = null
    pickedPoint.value = null
  } catch (error) {
    pageError.value = toMessage(error, 'Не удалось сохранить место фото')
  } finally {
    busyPhotoId.value = null
  }
}

async function onRenameGroup(group) {
  const draft = String(groupNameDrafts.value[group.id] ?? group.name).trim()
  if (!draft || draft === group.name) return

  busyGroupId.value = group.id
  pageError.value = ''

  try {
    await renameGroup(group.id, draft)
    groupNameDrafts.value[group.id] = ''
  } catch (error) {
    pageError.value = toMessage(error, 'Не удалось переименовать группу')
  } finally {
    busyGroupId.value = null
  }
}

async function onConvertGroup(group) {
  busyGroupId.value = group.id
  pageError.value = ''

  try {
    await convertGroupToTrack(group.id)
    await loadTracks()
  } catch (error) {
    pageError.value = toMessage(error, 'Не удалось создать трек из группы')
  } finally {
    busyGroupId.value = null
  }
}
</script>

<template>
  <main class="photos-page">
    <AuthBar />

    <header class="photos-page__header">
      <div>
        <h1 class="photos-page__title">Фото</h1>
        <p class="photos-page__subtitle">
          Если в фото есть данные о месте съёмки (EXIF), приложение само привязывает его к треку или собирает соседние кадры в группу. Если данных нет, место нужно выбрать самостоятельно на карте.
        </p>
      </div>
      <NuxtLink class="photos-page__back" to="/">← К карте</NuxtLink>
    </header>

    <p v-if="errorMessage" class="photos-page__error" role="alert">{{ errorMessage }}</p>
    <p v-if="pageError" class="photos-page__error" role="alert">{{ pageError }}</p>

    <p v-if="!currentUserId" class="photos-page__notice">
      Войдите, чтобы загружать фотографии.
      <NuxtLink class="photos-page__link" to="/login">Войти</NuxtLink>
    </p>

    <template v-else>
      <!-- Загрузка: несколько файлов сразу, прогресс по каждому -->
      <section class="photos-page__card" aria-label="Загрузка фото">
        <h2 class="photos-page__card-title">Загрузить фото</h2>
        <p class="photos-page__hint">
          JPEG, PNG или WebP, до 10 МБ на файл и до 20 файлов за раз. Оригинал не
          сохраняется: в хранилище уходят версия до 1600 px и превью 400 px.
        </p>

        <div class="photos-page__upload">
          <button
            type="button"
            class="photos-page__button"
            :disabled="isUploading"
            @click="openFileDialog"
          >
            {{ isUploading ? 'Загружаем…' : 'Выбрать файлы' }}
          </button>
          <input
            ref="fileInputEl"
            class="photos-page__file-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            @change="onFilesSelected"
          >
        </div>

        <ul v-if="uploadQueue.length" class="photos-page__queue">
          <li v-for="item in uploadQueue" :key="item.name" class="photos-page__queue-item">
            <span class="photos-page__queue-name">{{ item.name }}</span>
            <progress class="photos-page__progress" :value="Math.round(item.ratio * 100)" max="100" />
          </li>
        </ul>

        <ul v-if="uploadResults.length" class="photos-page__results">
          <li
            v-for="(result, index) in uploadResults"
            :key="`${result.fileName}-${index}`"
            class="photos-page__result"
            :class="`photos-page__result--${result.ok ? result.status || 'ok' : 'error'}`"
          >
            <img
              v-if="resultThumb(result)"
              :src="resultThumb(result)"
              alt=""
              class="photos-page__result-thumb"
              loading="lazy"
            >
            <div class="photos-page__result-body">
              <p class="photos-page__result-file">{{ result.fileName }}</p>
              <p class="photos-page__result-message">
                {{ statusLabel(result) }}<template v-if="result.message"> — {{ result.message }}</template>
              </p>
            </div>
          </li>
        </ul>
      </section>

      <!-- Группы: снимки одного места, к которым пока нет трека -->
      <section v-if="groupCards.length" class="photos-page__card" aria-label="Группы фото">
        <h2 class="photos-page__card-title">Группы фото</h2>
        <p class="photos-page__hint">
          Соседние снимки без трека. Группу можно переименовать или превратить в трек —
          линия пройдёт по точкам фото в порядке съёмки.
        </p>

        <ul class="photos-page__groups">
          <li v-for="{ group, photos: groupPhotos } in groupCards" :key="group.id" class="photos-page__group">
            <div class="photos-page__group-head">
              <input
                v-model="groupNameDrafts[group.id]"
                class="photos-page__input"
                type="text"
                maxlength="120"
                :placeholder="group.name"
                :disabled="busyGroupId === group.id"
              >
              <button
                type="button"
                class="photos-page__button photos-page__button--ghost"
                :disabled="busyGroupId === group.id"
                @click="onRenameGroup(group)"
              >
                Переименовать
              </button>
            </div>

            <p class="photos-page__group-meta">
              {{ group.photosCount }} фото<template v-if="group.startedAt">
                · {{ new Date(group.startedAt).toLocaleDateString('ru-RU') }}</template>
            </p>

            <ul class="photos-page__thumbs">
              <li v-for="photo in groupPhotos" :key="photo.id">
                <a
                  class="photos-page__thumb-link"
                  :href="photo.photoUrl"
                  target="_blank"
                  rel="noopener"
                >
                  <img
                    class="photos-page__thumb"
                    :src="photo.thumbUrl"
                    :alt="photo.caption || 'Фото'"
                    loading="lazy"
                  >
                </a>
              </li>
            </ul>

            <button
              type="button"
              class="photos-page__button"
              :disabled="busyGroupId === group.id || group.photosCount < 2"
              @click="onConvertGroup(group)"
            >
              {{ busyGroupId === group.id ? 'Создаём трек…' : 'Создать трек из группы' }}
            </button>
          </li>
        </ul>
      </section>

      <!-- Без места: фото без координат — место ставит пользователь -->
      <section v-if="unplacedPhotos.length" class="photos-page__card" aria-label="Без места">
        <h2 class="photos-page__card-title">Без места</h2>
        <p class="photos-page__hint">
          У этих снимков нет координат в EXIF, а времени съёмки не нашлось в треках.
          Выберите фото и щёлкните по карте — место сохранится, а привязка к треку
          повторится.
        </p>

        <ul class="photos-page__thumbs photos-page__thumbs--select">
          <li v-for="photo in unplacedPhotos" :key="photo.id">
            <button
              type="button"
              class="photos-page__thumb-button"
              :class="{ 'photos-page__thumb-button--active': placing && placing.id === photo.id }"
              @click="startPlacing(photo)"
            >
              <img
                class="photos-page__thumb"
                :src="photo.thumbUrl"
                :alt="photo.caption || 'Фото'"
                loading="lazy"
              >
            </button>
          </li>
        </ul>

        <div v-if="placing" class="photos-page__placement">
          <ClientOnly>
            <PhotoPlaceMap
              :lat="pickedPoint ? pickedPoint.lat : null"
              :lng="pickedPoint ? pickedPoint.lng : null"
              @pick="onPickPoint"
            />
            <template #fallback>
              <p class="photos-page__hint">Загрузка карты…</p>
            </template>
          </ClientOnly>

          <div class="photos-page__placement-actions">
            <p class="photos-page__hint">
              {{ pickedPoint
                ? `Точка: ${pickedPoint.lat.toFixed(5)}, ${pickedPoint.lng.toFixed(5)}`
                : 'Щёлкните по карте, чтобы отметить место' }}
            </p>
            <button
              type="button"
              class="photos-page__button"
              :disabled="!pickedPoint || busyPhotoId === placing.id"
              @click="savePlacement"
            >
              Сохранить место
            </button>
            <button
              type="button"
              class="photos-page__button photos-page__button--ghost"
              @click="placing = null; pickedPoint = null"
            >
              Отмена
            </button>
          </div>
        </div>
      </section>

      <!-- Все фото: от новых к старым по дате съёмки, фильтр по треку, подпись и удаление -->
      <section class="photos-page__card" aria-label="Все фото">
        <div class="photos-page__card-head">
          <h2 class="photos-page__card-title">
            Все фото
            <span class="photos-page__count">
              {{ isTrackFiltered ? `${filteredPhotos.length} из ${photos.length}` : photos.length }}
            </span>
          </h2>

          <!-- Фильтр по треку: в списке только треки, у которых уже есть снимки -->
          <label class="photos-page__filter">
            <span class="photos-page__filter-title">Трек</span>
            <select
              v-model="trackFilter"
              class="photos-page__select photos-page__select--filter"
              aria-label="Фильтр по треку"
            >
              <option :value="ALL_TRACKS">Все треки · {{ photos.length }} фото</option>
              <option :value="WITHOUT_TRACK">Без трека · {{ withoutTrackCount }} фото</option>
              <option v-for="option in trackFilterOptions" :key="option.id" :value="option.id">
                {{ option.label }}
              </option>
            </select>
          </label>
        </div>

        <p class="photos-page__hint">
          Сначала новые — по дате съёмки. Снимки без даты в EXIF идут в конце — по дате загрузки.
        </p>

        <p v-if="isLoading && !hasPhotos" class="photos-page__hint">Загружаем фото…</p>
        <p v-else-if="!hasPhotos" class="photos-page__hint">
          Фотографий пока нет — загрузите первые.
        </p>
        <p v-else-if="!filteredPhotos.length" class="photos-page__hint">
          {{ filteredEmptyMessage }}
        </p>

        <ul v-else class="photos-page__list">
          <li v-for="photo in filteredPhotos" :key="photo.id" class="photos-page__photo">
            <a
              class="photos-page__thumb-link"
              :href="photo.photoUrl"
              target="_blank"
              rel="noopener"
            >
              <img
                class="photos-page__thumb photos-page__thumb--large"
                :src="photo.thumbUrl"
                :alt="photo.caption || 'Фото'"
                loading="lazy"
              >
            </a>

            <!-- Дата съёмки и две кнопки-иконки в один ряд: карандаш открывает
                 редактор фото, крестик удаляет снимок. Подпись в карточке только
                 показывается — правится она в редакторе, там же место и трек -->
            <div class="photos-page__photo-bar">
              <p v-if="photo.takenAt" class="photos-page__photo-date">
                {{ formatTakenAt(photo.takenAt) }}
              </p>

              <span class="photos-page__photo-actions">
                <button
                  type="button"
                  class="photos-page__icon-button"
                  aria-label="Редактировать фото"
                  title="Редактировать фото"
                  :disabled="busyPhotoId === photo.id"
                  @click="openPhotoEditor(photo)"
                >
                  <svg class="photos-page__icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M4 20h4L19.5 8.5a2.8 2.8 0 0 0-4-4L4 16v4Z"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
                <button
                  type="button"
                  class="photos-page__icon-button photos-page__icon-button--danger"
                  aria-label="Удалить фото"
                  title="Удалить фото"
                  :disabled="busyPhotoId === photo.id"
                  @click="onDeletePhoto(photo)"
                >
                  <svg class="photos-page__icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M6 6 18 18M18 6 6 18"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                    />
                  </svg>
                </button>
              </span>
            </div>

            <p v-if="photo.caption" class="photos-page__photo-caption">{{ photo.caption }}</p>

            <!-- К месту подходит несколько треков (тропы идут рядом): вместо
                 названия — выбор, привязка сохраняется сразу при смене -->
            <p v-if="photo.trackCandidates?.length" class="photos-page__photo-meta">
              <label class="photos-page__track-choice">
                <select
                  class="photos-page__select"
                  :value="photo.trackId ?? ''"
                  :disabled="busyPhotoId === photo.id"
                  @change="onTrackChoice(photo, $event)"
                >
                  <option
                    v-for="candidate in photo.trackCandidates"
                    :key="candidate.id"
                    :value="candidate.id"
                  >
                    {{ candidateLabel(candidate) }}
                  </option>
                </select>
              </label>
            </p>

            <p v-else class="photos-page__photo-meta">
              <template v-if="photo.trackId">{{ trackLabel(photo.trackId) }}</template>
              <template v-else-if="photo.groupId">В группе</template>
              <template v-else-if="photo.lat === null">Без места</template>
              <template v-else>Ждёт трек</template>
            </p>
          </li>
        </ul>
      </section>
    </template>

    <!-- Редактор фото: превью, подпись, место съёмки на карте и выбор трека —
         та же карточка, что открывается с карты (components/PhotoEditor.vue).
         Leaflet внутри карты места грузится динамически, поэтому — только на клиенте -->
    <ClientOnly>
      <PhotoEditor
        v-if="editingPhoto"
        :photo="editingPhoto"
        @close="editingPhoto = null"
        @saved="onPhotoSaved"
      />
    </ClientOnly>
  </main>
</template>

<style scoped>
.photos-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 1080px;
  margin: 0 auto;
  padding: 12px;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  color: #1e293b;
}

.photos-page__header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.photos-page__title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
}

.photos-page__subtitle {
  max-width: 820px;
  margin: 4px 0 0;
  color: #4a5568;
  font-size: 13px;
  line-height: 1.5;
}

.photos-page__back {
  color: #2b6cb0;
  font-size: 14px;
  text-decoration: none;
  white-space: nowrap;
}

.photos-page__back:hover {
  text-decoration: underline;
}

.photos-page__error {
  margin: 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: #fff5f5;
  color: #c92a2a;
  font-size: 13px;
}

.photos-page__notice {
  margin: 0;
  padding: 12px;
  border-radius: 12px;
  background: #fff;
  border: 1px solid #e2e8f0;
  font-size: 14px;
}

.photos-page__link {
  color: #2b6cb0;
}

.photos-page__card {
  padding: 14px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #fff;
}

.photos-page__card-title {
  margin: 0 0 8px;
  font-size: 16px;
  font-weight: 600;
}

.photos-page__count {
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  background: #edf2f7;
  color: #4a5568;
  font-size: 12px;
  font-weight: 500;
}

/* Заголовок блока с фильтром: на узком экране фильтр уходит под заголовок */
.photos-page__card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.photos-page__card-head .photos-page__card-title {
  margin: 0;
}

.photos-page__filter {
  display: flex;
  flex: 1 1 240px;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
}

.photos-page__filter-title {
  color: #64748b;
  font-size: 12px;
  white-space: nowrap;
}

.photos-page__hint {
  margin: 0 0 10px;
  color: #64748b;
  font-size: 13px;
  line-height: 1.5;
}

.photos-page__upload {
  display: flex;
  gap: 8px;
}

.photos-page__file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.photos-page__button {
  padding: 8px 16px;
  border: none;
  border-radius: 8px;
  background: #2b6cb0;
  color: #fff;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.photos-page__button:hover:not(:disabled) {
  background: #2c5282;
}

.photos-page__button:disabled {
  cursor: progress;
  opacity: 0.6;
}

.photos-page__button--ghost {
  border: 1px solid #cbd5e0;
  background: #fff;
  color: #2b6cb0;
}

.photos-page__button--ghost:hover:not(:disabled) {
  background: #ebf4ff;
}

.photos-page__queue,
.photos-page__results,
.photos-page__list,
.photos-page__groups,
.photos-page__thumbs {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}

.photos-page__queue {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.photos-page__queue-item {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
}

.photos-page__queue-name {
  flex: 0 1 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.photos-page__progress {
  flex: 1 1 auto;
  height: 8px;
}

.photos-page__results {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 8px;
}

.photos-page__result {
  display: flex;
  gap: 10px;
  padding: 8px;
  border-left: 4px solid #cbd5e0;
  border-radius: 8px;
  background: #f8fafc;
}

.photos-page__result--track {
  border-left-color: #2f9e44;
}

.photos-page__result--group {
  border-left-color: #2b6cb0;
}

.photos-page__result--unplaced {
  border-left-color: #d9480f;
}

.photos-page__result--error {
  border-left-color: #c92a2a;
  background: #fff5f5;
}

.photos-page__result-thumb {
  width: 48px;
  height: 48px;
  border-radius: 6px;
  object-fit: cover;
}

.photos-page__result-body {
  min-width: 0;
}

.photos-page__result-file {
  margin: 0;
  overflow: hidden;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.photos-page__result-message {
  margin: 2px 0 0;
  color: #4a5568;
  font-size: 12px;
  line-height: 1.4;
}

.photos-page__groups {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.photos-page__group {
  padding: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f8fafc;
}

.photos-page__group-head {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.photos-page__input {
  flex: 1 1 200px;
  min-width: 0;
  padding: 7px 10px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  font: inherit;
  font-size: 13px;
}

.photos-page__group-meta,
.photos-page__photo-meta {
  margin: 6px 0;
  color: #64748b;
  font-size: 12px;
  /* Название трека или группы может быть длинным: переносим по словам, а не вылезаем из карточки */
  line-height: 1.4;
  overflow-wrap: anywhere;
}

/* Спорная привязка: подпись и выпадающий список подходящих треков */
.photos-page__track-choice {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.photos-page__track-choice-title {
  color: #64748b;
}

.photos-page__select {
  width: 100%;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #fff;
  color: #1e293b;
  font: inherit;
  font-size: 13px;
}

.photos-page__select:disabled {
  cursor: progress;
  opacity: 0.6;
}

/* Фильтр «Все фото»: список треков шире, чем поле спорной привязки в карточке */
.photos-page__select--filter {
  width: 100%;
  min-width: 0;
  max-width: 360px;
}

.photos-page__photo-date {
  margin: 0;
  color: #94a3b8;
  font-size: 11px;
}

/* Строка под превью: дата съёмки слева, кнопки-иконки справа. Кнопки держим
   одного размера и в один ряд — карточка узкая, подписям «Удалить» тут тесно */
.photos-page__photo-bar {
  display: flex;
  align-items: center;
  gap: 6px;
}

.photos-page__photo-actions {
  display: inline-flex;
  flex: 0 0 auto;
  gap: 4px;
  margin-left: auto;
}

/* Кнопки — только значки: карандаш (редактор фото) и крестик (удалить).
   Иконки инлайновые: иконочных библиотек в проекте нет, зависимости не добавляем */
.photos-page__icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid #cbd5e0;
  border-radius: 7px;
  background: #fff;
  color: #2b6cb0;
  cursor: pointer;
}

.photos-page__icon-button:hover:not(:disabled) {
  background: #ebf4ff;
  border-color: #bee3f8;
}

.photos-page__icon-button:focus-visible {
  outline: 2px solid #2b6cb0;
  outline-offset: -2px;
}

.photos-page__icon-button:disabled {
  cursor: progress;
  opacity: 0.6;
}

/* Крестик удаления — красный: рядом с карандашом его не перепутать */
.photos-page__icon-button--danger {
  color: #c53030;
}

.photos-page__icon-button--danger:hover:not(:disabled) {
  background: #fff5f5;
  border-color: #fed7d7;
}

.photos-page__icon {
  display: block;
  width: 15px;
  height: 15px;
}

.photos-page__photo-caption {
  margin: 0;
  color: #1e293b;
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.photos-page__thumbs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.photos-page__thumb-link {
  display: block;
}

.photos-page__thumb {
  display: block;
  width: 84px;
  height: 64px;
  border-radius: 6px;
  object-fit: cover;
  background: #e2e8f0;
}

.photos-page__thumb--large {
  width: 100%;
  height: 140px;
}

.photos-page__thumb-button {
  padding: 0;
  border: 2px solid transparent;
  border-radius: 8px;
  background: none;
  cursor: pointer;
}

.photos-page__thumb-button--active {
  border-color: #2b6cb0;
}

.photos-page__placement {
  margin-top: 12px;
}

.photos-page__placement-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}

.photos-page__placement-actions .photos-page__hint {
  flex: 1 1 220px;
  margin: 0;
}

.photos-page__list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 12px;
}

.photos-page__photo {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f8fafc;
}

@media (max-width: 600px) {
  .photos-page {
    gap: 8px;
    padding: 8px;
  }

  .photos-page__card {
    padding: 10px;
  }

  /* Фильтр занимает всю ширину под заголовком: в узкую строку длинные
     названия треков не помещаются */
  .photos-page__filter {
    flex: 1 1 100%;
    justify-content: flex-start;
  }

  .photos-page__select--filter {
    max-width: 100%;
  }

  .photos-page__list {
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  }
}
</style>

