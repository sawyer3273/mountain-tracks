<script setup>
import { formatTrackDate } from '#shared/utils/trackDate'
import { KCAL_HINT, useTrackKcal } from '~/composables/useTrackKcal'

// Список треков — один и тот же блок для всей программы: панель сбоку от карты
// в режимах «Треки» и «Heatmap» и та же панель в обзоре всех треков в 3D.
// Разметку и стили держим в одном месте, чтобы виды выглядели одинаково:
// те же группы по годам, те же строки с датой, метриками и калориями, тот же
// маленький карандаш у имени, кнопки скачивания и редактора и «×» удаления.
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
  // «Карандаш» правки названия рядом с именем — тоже только у своих треков
  renameable: { type: Boolean, default: false },
  // Название сохраняется прямо сейчас: поле и кнопки строки заблокированы
  renamingId: { type: String, default: null },
  // Кнопка редактора точек: открывает полноэкранный редактор трека. Только у своих
  // треков — правка геометрии требует сессии, да и чужие треки мы не трогаем
  editable: { type: Boolean, default: false },
  // Кнопка «Скачать трек» — прямо перед редактором. Доступна и у чужих строк: их GPX
  // сервер отдаёт на просмотр без входа (/api/users/:id/tracks/:trackId)
  downloadable: { type: Boolean, default: false },
  // Показывать владельца трека: чужие треки встречаются в своём списке (участие),
  // в результатах поиска и обзоре всех треков — по строке видно, чей она
  showOwners: { type: Boolean, default: false },
  // Подсказка вместо пустого списка (например, «Ничего не найдено»)
  emptyText: { type: String, default: '' }
})

const emit = defineEmits(['select', 'remove', 'rename', 'edit', 'download', 'open-owner'])

const { formatKcal } = useTrackKcal()

// Кнопка «Виджет» у своего трека: ведёт в кабинет с уже выбранным треком.
// Права берём из общей сессии, поэтому гостю и владельцу бесплатного плана
// кнопка не показывается вовсе
const { data: sessionData } = await useFetch('/api/auth/me', { key: 'auth-session' })
const canWidget = computed(() => props.renameable && sessionData.value?.user?.widgetsAllowed === true)

// Свой список теперь может содержать и чужие треки с участием: строку с ownerId
// владелец списка не правит и не удаляет, кнопки действий остаются только для чтения
const currentUserId = computed(() => sessionData.value?.user?.id ?? '')

function canManageTrack(track) {
  if (!track) return false
  if (!track.ownerId) return true

  return Boolean(currentUserId.value) && track.ownerId === currentUserId.value
}

const hasTrackActionsFor = (track) =>
  props.downloadable ||
  (canManageTrack(track) && (props.editable || props.removable))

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
            :class="{
              'track-map__item--active': track.id === activeId,
              'track-map__item--pending': track.participationStatus === 'pending'
            }"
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
              <!-- Строка целиком выбирает трек: «невидимая» кнопка лежит под содержимым,
                   поэтому рядом с именем помещается свой маленький карандаш, а клик по
                   любому месту карточки по-прежнему открывает трек -->
              <div class="track-map__item-card">
                <button
                  type="button"
                  class="track-map__item-button"
                  :aria-label="`Открыть трек ${track.name}`"
                  @click="emit('select', track)"
                />
                <span class="track-map__item-content">
                  <span class="track-map__item-head">
                    <span class="track-map__item-name">{{ track.name }}</span>
                    <!-- Название правится в самой строке: маленький карандаш рядом
                         с именем превращает строку в поле ввода -->
                    <button
                      v-if="renameable && canManageTrack(track)"
                      type="button"
                      class="track-map__item-rename"
                      :aria-label="`Переименовать трек ${track.name}`"
                      title="Переименовать"
                      @click="startRename(track)"
                    >
                      <svg
                        class="track-map__icon track-map__icon--small"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          d="M4 20h4L19.5 8.5a2.8 2.8 0 0 0-4-4L4 16v4Z"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                  </span>
                  <span class="track-map__item-meta">
                    <!-- Владелец трека: в списке рядом лежат и чужие строки (участие,
                         поиск, обзор всех треков). Клик по имени открывает все треки
                         автора, а не этот трек -->
                    <template v-if="showOwners && track.ownerName">
                      <NuxtLink
                        v-if="track.ownerUsername && !track.ownerProfileHidden"
                        class="track-map__item-owner track-map__item-owner--link"
                        :to="`/u/${encodeURIComponent(track.ownerUsername)}`"
                        :title="`Открыть профиль ${track.ownerName}`"
                        :aria-label="`Открыть профиль ${track.ownerName}`"
                      >
                        {{ track.ownerName }}
                      </NuxtLink>
                      <button
                        v-else-if="track.ownerId && !track.ownerProfileHidden"
                        type="button"
                        class="track-map__item-owner track-map__item-owner--link"
                        :title="`Открыть треки пользователя ${track.ownerName}`"
                        :aria-label="`Открыть треки пользователя ${track.ownerName}`"
                        @click="emit('open-owner', track)"
                      >
                        {{ track.ownerName }}
                      </button>
                      <span v-else class="track-map__item-owner">{{ track.ownerName }}</span> ·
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
                  <span
                    v-if="track.participationStatus === 'pending'"
                    class="track-map__item-pending"
                  >
                    Владелец ещё не подтвердил
                  </span>
                </span>
              </div>
              <!-- Код вставки для сайта клиента: открывает кабинет виджетов с этим
                   треком. Значок — угловые скобки: «встроить на страницу»
              <NuxtLink
                v-if="canWidget"
                class="track-map__item-widget"
                :to="{ path: '/widgets', query: { track: track.id } }"
                :aria-label="`Виджет трека ${track.name}`"
                title="Код вставки для сайта клиента"
              >
                <svg class="track-map__icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M9 8 5 12l4 4M15 8l4 4-4 4"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </NuxtLink> -->
              <!-- Кнопки действий справа от карточки: столбец, а не ряд, — три кнопки
                   занимают ширину одной и не отбирают место у названия и метрик.
                   Одна кнопка (скачивание у чужого трека) растягивается на всю высоту -->
              <div v-if="hasTrackActionsFor(track)" class="track-map__item-actions">
                <!-- Скачать трек: у своего GPX отдаётся по сессии, у чужого — по открытому
                     адресу владельца; имя файла собирает клиент — по названию трека.
                     Значок — стрелка вниз в «полку», чтобы не путался с редактором -->
                <button
                  v-if="downloadable"
                  type="button"
                  class="track-map__item-download"
                  :aria-label="`Скачать трек ${track.name}`"
                  title="Скачать трек (GPX)"
                  @click="emit('download', track)"
                >
                  <svg class="track-map__icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M12 4v10"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                    />
                    <path
                      d="M7.5 10.5 12 15l4.5-4.5"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                    <path
                      d="M5 19h14"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                    />
                  </svg>
                </button>
                <!-- Редактор точек: своя строка открывает полноэкранный редактор трека.
                     Значок — линия с точками, чтобы не путался с карандашом названия -->
                <button
                  v-if="editable && canManageTrack(track)"
                  type="button"
                  class="track-map__item-edit"
                  :aria-label="`Редактировать трек ${track.name}`"
                  title="Редактировать трек"
                  @click="emit('edit', track)"
                >
                  <svg class="track-map__icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M3.5 17.5 9 11l4.5 3.5L20.5 6"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                    <circle cx="3.5" cy="17.5" r="1.9" fill="currentColor" />
                    <circle cx="9" cy="11" r="1.9" fill="currentColor" />
                    <circle cx="13.5" cy="14.5" r="1.9" fill="currentColor" />
                    <circle cx="20.5" cy="6" r="1.9" fill="currentColor" />
                  </svg>
                </button>
                <!-- Чужие треки не удаляем: кнопка «×» есть только у своих -->
                <button
                  v-if="removable && canManageTrack(track)"
                  type="button"
                  class="track-map__item-remove"
                  :aria-label="`Удалить трек ${track.name}`"
                  :disabled="removingId === track.id"
                  @click="emit('remove', track.id)"
                >
                  ×
                </button>
              </div>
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
  gap: 8px;
  box-sizing: border-box;
  min-height: 0;
  padding: 12px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: var(--surface-soft);
  box-shadow: var(--shadow-panel);
  font-family: var(--f);
  -webkit-font-smoothing: antialiased;
}

.track-map__tracks-title {
  margin: 0;
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

/* Группы по годам: прокручивается весь список целиком, а не каждая группа отдельно.
   Высоту задаёт панель, поэтому список забирает всё свободное место и скроллится сам */
.track-map__groups {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  overflow-y: auto;
}

.track-map__group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* Год — как заголовок раздела, но мельче: липнет к верху прокручиваемого списка */
.track-map__group-title {
  top: 0;
  z-index: 1;
  margin: 0;
  padding: 4px 2px;
  background: var(--surface-soft);
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.track-map__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.track-map__item {
  display: flex;
  align-items: stretch;
  gap: 6px;
}

/* Кнопки действий справа от карточки: скачивание, редактор и «×» стоят столбцом.
   Так они занимают ширину одной кнопки (34 px), а не трёх, и строка не теряет
   место под название и метрики. Зазор мелкий, чтобы столбец умещался в высоту
   карточки и строка списка не росла, а сами кнопки делят высоту строки: когда
   кнопка одна (скачивание у чужого трека), она занимает всю высоту карточки */
.track-map__item-actions {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 2px;
}

/* flex: 0 0 auto у самих кнопок перебиваем: в столбце они тянутся на высоту строки */
.track-map__item-actions > button {
  flex: 1 1 auto;
}

/* Строка списка — карточка: рамка и фон здесь, а сама кнопка выбора трека лежит
   под содержимым (см. .track-map__item-button), чтобы рядом с именем мог стоять
   свой маленький карандаш правки названия */
.track-map__item-card {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  transition: background 0.15s ease, border-color 0.15s ease;
}

.track-map__item-card:hover {
  border-color: var(--line);
  background: var(--surface);
}

.track-map__item--active .track-map__item-card {
  border-color: var(--lime);
  background: var(--lime);
}

/* Заявка на чужой трек ещё не подтверждена: карточка приглушена, чтобы её
   не путали со своим треком, и подписана статусом */
.track-map__item--pending .track-map__item-card {
  opacity: 0.55;
}

.track-map__item-pending {
  flex: 1 1 100%;
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 700;
}

.track-map__item--active .track-map__item-pending {
  color: var(--night);
}

/* Кнопка выбора трека: растянута на всю карточку и лежит под текстом, поэтому клик
   по любому месту строки открывает трек, а карандаш перехватывает клик только свой */
.track-map__item-button {
  position: absolute;
  inset: 0;
  z-index: 0;
  padding: 0;
  border: none;
  border-radius: inherit;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.track-map__item-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Текст строки: над кнопкой выбора и без своих кликов — они уходят кнопке.
   Переносится как раньше: сначала имя с карандашом, следом метрики */
.track-map__item-content {
  position: relative;
  z-index: 1;
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
  min-width: 0;
  padding: 9px 12px;
  pointer-events: none;
}

/* Имя трека и карандаш правки названия — в одной строке, карандаш сразу за именем */
.track-map__item-head {
  display: flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
  min-width: 0;
}

.track-map__item-name {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  color: var(--night);
  font-size: 14px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-map__item-meta {
  color: var(--stone);
  font-size: 13px;
}

/* Дата похода в карточке: чуть темнее метрик, чтобы строку было проще читать */
.track-map__item-date {
  color: color-mix(in srgb, var(--night) 78%, var(--paper));
}

.track-map__item--active .track-map__item-meta,
.track-map__item--active .track-map__item-date {
  color: color-mix(in srgb, var(--night) 78%, var(--paper));
}

/* Владелец трека в результатах поиска: имя выделено цветом, как ссылка на человека */
.track-map__item-owner {
  color: var(--accent-ink);
  font-weight: 700;
}

/* Кнопка-ссылка на треки автора: перехватывает клик у кнопки выбора строки */
.track-map__item-owner--link {
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-weight: 700;
  text-decoration: underline;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
  cursor: pointer;
  pointer-events: auto;
}

.track-map__item-owner--link:hover {
  color: var(--night);
}

.track-map__item-owner--link:focus-visible {
  border-radius: 4px;
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Калории — оценка, поэтому подчёркиваем пунктиром: по наведению видна подсказка */
.track-map__kcal {
  color: var(--accent-ink);
  text-decoration: underline dotted var(--topo);
  text-underline-offset: 3px;
  cursor: help;
}

.track-map__item-remove {
  flex: 0 0 auto;
  width: 34px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--surface);
  color: var(--danger);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.track-map__item-remove:hover {
  border-color: var(--danger-soft);
  background: var(--danger-soft);
}

.track-map__item-remove:disabled {
  cursor: progress;
  opacity: 0.55;
}

/* Маленький карандаш рядом с именем: тихая кнопка без рамки, клик по ней
   перехватывается у кнопки выбора строки (pointer-events) */
.track-map__item-rename {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--stone);
  cursor: pointer;
  pointer-events: auto;
  transition: background 0.15s ease, color 0.15s ease;
}

.track-map__item-rename:hover {
  background: var(--lime-soft);
  color: var(--night);
}

.track-map__item-rename:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Кнопка скачивания GPX: та же форма, что у редактора и «×», и стоит прямо перед
   редактором. Значок — стрелка вниз, цвет такой же спокойный, как у других действий */
.track-map__item-download {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 34px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--surface);
  color: var(--stone);
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.track-map__item-download:hover {
  border-color: var(--lime);
  background: var(--lime-soft);
  color: var(--night);
}

.track-map__item-download:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Кнопка «Виджет»: та же форма, что у скачивания, — рядом стоят обе */
.track-map__item-widget {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 34px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--surface);
  color: var(--stone);
  text-decoration: none;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.track-map__item-widget:hover {
  border-color: var(--lime);
  background: var(--lime-soft);
  color: var(--night);
}

.track-map__item-widget:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Кнопка редактора точек: та же форма, что у «×», но спокойного цвета.
   Значок — линия с точками: это редактор геометрии, а не правка названия */
.track-map__item-edit {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 34px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--surface);
  color: var(--stone);
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.track-map__item-edit:hover {
  border-color: var(--lime);
  background: var(--lime-soft);
  color: var(--night);
}

.track-map__item-edit:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Значки строки — инлайновые SVG: иконок из библиотек у нас нет, лишних
   зависимостей не добавляем. Карандаш названия мельче кнопки редактора */
.track-map__icon {
  display: block;
  width: 18px;
  height: 18px;
}

.track-map__icon--small {
  width: 13px;
  height: 13px;
}

/* Правка названия: строка списка становится формой — поле ввода и две кнопки.
   Ширину кнопок задаём ту же, что у «×», чтобы строка не «прыгала» */
.track-map__rename {
  display: flex;
  flex: 1 1 auto;
  gap: 6px;
  min-width: 0;
}

.track-map__rename-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 9px 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--night);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
}

.track-map__rename-input:focus {
  border-color: var(--night);
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__rename-save,
.track-map__rename-cancel {
  flex: 0 0 auto;
  min-width: 42px;
  border: 2px solid transparent;
  border-radius: 999px;
  background: var(--surface);
  font: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.track-map__rename-save {
  border-color: var(--coral);
  background: var(--coral);
  color: var(--night);
  font-weight: 700;
}

.track-map__rename-save:hover:enabled {
  filter: brightness(1.07);
}

.track-map__rename-cancel {
  border-color: color-mix(in srgb, var(--night) 22%, transparent);
  color: var(--stone);
  font-size: 15px;
}

.track-map__rename-cancel:hover:enabled {
  border-color: color-mix(in srgb, var(--night) 35%, transparent);
  background: color-mix(in srgb, var(--night) 7%, transparent);
  color: var(--night);
}

.track-map__rename-save:focus-visible,
.track-map__rename-cancel:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.track-map__rename-save:disabled,
.track-map__rename-cancel:disabled {
  cursor: progress;
  opacity: 0.55;
}

.track-map__empty {
  margin: 0;
  color: var(--stone);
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
