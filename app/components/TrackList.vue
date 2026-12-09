<script setup>
import { formatTrackDate } from '#shared/utils/trackDate'
import { KCAL_HINT, useTrackKcal } from '~/composables/useTrackKcal'

// Список треков — один и тот же блок для всей программы: панель сбоку от карты
// в режимах «Треки» и «Heatmap» и та же панель в обзоре всех треков в 3D.
// Разметку и стили держим в одном месте, чтобы виды выглядели одинаково:
// те же группы по годам, те же строки с датой, метриками и калориями, те же «✎» и «×».
// Ширину и место в раскладке задаёт родитель классом на этом элементе
const props = defineProps({
  // Заголовок панели: «Загруженные треки» на карте, «Все треки» в 3D
  title: { type: String, default: '' },
  // Группы { key, year, tracks }, по годам — новые сверху
  groups: { type: Array, default: () => [] },
  // Заголовки годов нужны, только когда групп больше одной
  showGroupTitles: { type: Boolean, default: false },
  // id открытого трека: его строка подсвечена
  activeId: { type: String, default: null },
  // «×» удаления — только у своих треков (чужие не удаляем)
  removable: { type: Boolean, default: false },
  // Трек удаляется прямо сейчас: его «×» заблокирована
  removingId: { type: String, default: null },
  // «Карандаш» правки названия — тоже только у своих треков
  renameable: { type: Boolean, default: false },
  // Название сохраняется прямо сейчас: поле и кнопки строки заблокированы
  renamingId: { type: String, default: null },
  // Показывать владельца трека: нужно в результатах поиска по всем пользователям —
  // в одном списке лежат чужие треки, и по строке видно, чей она
  showOwners: { type: Boolean, default: false },
  // Подсказка вместо пустого списка (например, «Ничего не найдено»)
  emptyText: { type: String, default: '' }
})

const emit = defineEmits(['select', 'remove', 'rename'])

const { formatKcal } = useTrackKcal()

const metersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const kilometersFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
})

function formatDistance(distanceKm) {
  return `${kilometersFormat.format(distanceKm)} км`
}

function formatAscent(ascentM) {
  return `${metersFormat.format(ascentM)} м`
}

// Заголовок группы — год; треки без даты идут отдельной группой в конце
function groupTitle(group) {
  return group.year === null || group.year === undefined ? 'Без даты' : String(group.year)
}

const isEmpty = computed(() => !props.groups.some((group) => group.tracks.length))

// Правка названия идёт прямо в строке списка: без окон и отдельных форм, чтобы одинаково
// работать и на карте, и в 3D-обзоре. Сохранённое имя приходит от родителя — он же
// и закрывает поле, когда сервер ответил (см. watcher ниже)
const editingId = ref(null)
const draftName = ref('')
let renameInput = null

// Поле ввода одно на весь список: строку держим в переменной, чтобы поставить фокус
function setRenameInput(element) {
  renameInput = element
}

function startRename(track) {
  editingId.value = track.id
  draftName.value = track.name

  // Поле появляется на следующем кадре — фокус ставим после обновления разметки,
  // а выделяем текст, чтобы новое имя можно было набрать сразу
  nextTick(() => {
    renameInput?.focus()
    renameInput?.select()
  })
}

function cancelRename() {
  editingId.value = null
  draftName.value = ''
}

// Пустое название сервер не примет, поэтому проверяем здесь же; неизменённое имя просто
// закрывает поле, без запроса
function submitRename(track) {
  const name = draftName.value.trim()

  if (!name) return

  if (name === track.name) {
    cancelRename()
    return
  }

  emit('rename', { id: track.id, name })
}

// Родитель сообщил, что сохранение закончилось: закрываем поле с любым итогом.
// Если сервер отказал, старое название остаётся, а сообщение показывает родитель
watch(
  () => props.renamingId,
  (value, previous) => {
    if (previous && value !== previous && editingId.value === previous) cancelRename()
  }
)
</script>

<template>
  <section class="track-map__tracks" :aria-label="title">
    <h2 v-if="title" class="track-map__tracks-title">{{ title }}</h2>

    <!-- Дополнительный блок над списком: поиск в 3D-обзоре -->
    <slot name="top" />

    <!-- Группы по годам: новые треки сверху, треки без даты — отдельной группой в конце -->
    <div class="track-map__groups">
      <section v-for="group in groups" :key="group.key" class="track-map__group">
        <h3 v-if="showGroupTitles" class="track-map__group-title">
          {{ groupTitle(group) }}
        </h3>
        <ul class="track-map__list">
          <li
            v-for="track in group.tracks"
            :key="track.id"
            class="track-map__item"
            :class="{ 'track-map__item--active': track.id === activeId }"
          >
            <!-- Правка названия: строка на время превращается в поле ввода.
                 Enter сохраняет, Esc отменяет — как в обычной форме -->
            <form
              v-if="editingId === track.id"
              class="track-map__rename"
              @submit.prevent="submitRename(track)"
            >
              <input
                :ref="setRenameInput"
                v-model="draftName"
                class="track-map__rename-input"
                type="text"
                autocomplete="off"
                maxlength="120"
                :aria-label="`Название трека ${track.name}`"
                :disabled="renamingId === track.id"
                @keydown.esc.prevent="cancelRename"
              >
              <button
                type="submit"
                class="track-map__rename-save"
                :disabled="renamingId === track.id || !draftName.trim()"
                aria-label="Сохранить название"
                title="Сохранить"
              >
                ОК
              </button>
              <button
                type="button"
                class="track-map__rename-cancel"
                :disabled="renamingId === track.id"
                aria-label="Отменить переименование"
                title="Отменить"
                @click="cancelRename"
              >
                ✕
              </button>
            </form>
            <template v-else>
              <button type="button" class="track-map__item-button" @click="emit('select', track)">
                <span class="track-map__item-name">{{ track.name }}</span>
                <span class="track-map__item-meta">
                  <!-- Владелец трека: в результатах поиска рядом лежат чужие строки -->
                  <template v-if="showOwners && track.ownerName">
                    <span class="track-map__item-owner">{{ track.ownerName }}</span> ·
                  </template>
                  <!-- Треки прошлой версии без даты: дату не показываем вовсе -->
                  <template v-if="formatTrackDate(track)">
                    <span class="track-map__item-date">{{ formatTrackDate(track) }}</span> ·
                  </template>
                  {{ formatDistance(track.distanceKm) }} · {{ formatAscent(track.ascentM) }}
                  <span v-if="formatKcal(track)" class="track-map__kcal" :title="KCAL_HINT">
                    · {{ formatKcal(track) }}
                  </span>
                </span>
              </button>
              <!-- Название правится в самой строке: «карандаш» превращает её в поле ввода -->
              <button
                v-if="renameable"
                type="button"
                class="track-map__item-edit"
                :aria-label="`Переименовать трек ${track.name}`"
                title="Переименовать"
                @click="startRename(track)"
              >
                ✎
              </button>
              <!-- Чужие треки не удаляем: кнопка «×» есть только у своих -->
              <button
                v-if="removable"
                type="button"
                class="track-map__item-remove"
                :aria-label="`Удалить трек ${track.name}`"
                :disabled="removingId === track.id"
                @click="emit('remove', track.id)"
              >
                ×
              </button>
            </template>
          </li>
        </ul>
      </section>
    </div>

    <p v-if="isEmpty && emptyText" class="track-map__empty">{{ emptyText }}</p>

    <!-- Подвал панели: подсказка про калории на обычной карте -->
    <slot name="footer" />
  </section>
</template>

<style scoped>
/* Панель списка: ширину и высоту задаёт родитель, поэтому здесь только внутренняя
   раскладка. Прокручивается середина панели, заголовок и подсказки остаются на месте */
.track-map__tracks {
  display: flex;
  flex-direction: column;
  gap: 6px;
  box-sizing: border-box;
  min-height: 0;
  padding: 10px;
  overflow: hidden;
  border-radius: 12px;
  background: #f8fafc;
  box-shadow: inset 0 0 0 1px #e2e8f0;
}

.track-map__tracks-title {
  margin: 0;
  color: #475569;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

/* Группы по годам: прокручивается весь список целиком, а не каждая группа отдельно.
   Высоту задаёт панель, поэтому список забирает всё свободное место и скроллится сам */
.track-map__groups {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  overflow-y: auto;
}

.track-map__group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* Год — как заголовок раздела, но мельче: липнет к верху прокручиваемого списка */
.track-map__group-title {
  position: sticky;
  top: 0;
  z-index: 1;
  margin: 0;
  padding: 2px;
  background: #f8fafc;
  color: #475569;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.track-map__list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.track-map__item {
  display: flex;
  gap: 4px;
}

.track-map__item-button {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #fff;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.track-map__item-button:hover {
  background: #f1f5f9;
}

.track-map__item--active .track-map__item-button {
  border-color: #2b6cb0;
  background: #ebf4ff;
}

.track-map__item-name {
  max-width: 100%;
  overflow: hidden;
  color: #1e293b;
  font-size: 14px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-map__item-meta {
  color: #64748b;
  font-size: 13px;
}

/* Дата похода в карточке: чуть темнее метрик, чтобы строку было проще читать */
.track-map__item-date {
  color: #475569;
}
/* Владелец трека в результатах поиска: имя выделено цветом, как ссылка на человека */
.track-map__item-owner {
  color: #2b6cb0;
  font-weight: 600;
}

/* Калории — оценка, поэтому подчёркиваем пунктиром: по наведению видна подсказка */
.track-map__kcal {
  color: #2f855a;
  text-decoration: underline dotted #94a3b8;
  text-underline-offset: 3px;
  cursor: help;
}

.track-map__item-remove {
  flex: 0 0 auto;
  width: 34px;
  border: 1px solid #fed7d7;
  border-radius: 10px;
  background: #fff;
  color: #c53030;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.track-map__item-remove:hover {
  background: #fff5f5;
}

.track-map__item-remove:disabled {
  cursor: progress;
  opacity: 0.6;
}

/* «Карандаш» правки названия: та же форма кнопки, что и «×», но спокойного цвета */
.track-map__item-edit {
  flex: 0 0 auto;
  width: 34px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #fff;
  color: #2b6cb0;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}

.track-map__item-edit:hover {
  background: #ebf4ff;
  border-color: #bee3f8;
}

/* Правка названия: строка списка становится формой — поле ввода и две кнопки.
   Ширину кнопок задаём ту же, что у «×», чтобы строка не «прыгала» */
.track-map__rename {
  display: flex;
  flex: 1 1 auto;
  gap: 4px;
  min-width: 0;
}

.track-map__rename-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid #2b6cb0;
  border-radius: 10px;
  background: #fff;
  color: #1e293b;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
}

.track-map__rename-input:focus {
  outline: 2px solid #bee3f8;
  outline-offset: -1px;
}

.track-map__rename-save,
.track-map__rename-cancel {
  flex: 0 0 auto;
  min-width: 42px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #fff;
  font: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.track-map__rename-save {
  border-color: #c6f6d5;
  color: #2f855a;
  font-weight: 600;
}

.track-map__rename-save:hover:enabled {
  background: #f0fff4;
}

.track-map__rename-cancel {
  color: #64748b;
  font-size: 15px;
}

.track-map__rename-cancel:hover:enabled {
  background: #f1f5f9;
}

.track-map__rename-save:disabled,
.track-map__rename-cancel:disabled {
  cursor: progress;
  opacity: 0.6;
}

.track-map__empty {
  margin: 0;
  color: #64748b;
  font-size: 13px;
}

@media (max-width: 860px) {
  /* На узких экранах список прокручивается внутри самой панели: её высоту задаёт
     родитель (остаток экрана на карте, 46vh в 3D-обзоре), поэтому длинный список
     не обрезается, а листается — заголовок, поиск и подсказки остаются на месте.
     overscroll-behavior не даёт докрутке утащить за собой страницу или карту */
  .track-map__groups {
    overscroll-behavior: contain;
  }

  /* Название панели на телефоне лишнее: те же слова со счётчиком уже написаны на
     кнопке-строке, в которую сворачивается список (track-map__list-toggle на карте
     и all-tracks-3d__panel-toggle в 3D-обзоре) */
  .track-map__tracks-title {
    display: none;
  }
}
</style>
