<script setup>
import { formatTrackDate } from '#shared/utils/trackDate'
import { normalizeParticipantStatus } from '#shared/utils/trackParticipants'
import { TRACK_PUBLIC } from '#shared/utils/trackVisibility'
import { KCAL_HINT, useTrackKcal } from '~/composables/useTrackKcal'
import { toMessage } from '~/utils/trackApi'

// Список треков — один и тот же блок для всей программы: панель сбоку от карты
// в режимах «Треки» и «Heatmap» и та же панель в обзоре всех треков в 3D.
// Разметку и стили держим в одном месте, чтобы виды выглядели одинаково:
// те же группы по годам, те же строки с датой, метриками и калориями, тот же
// маленький карандаш у имени, кнопки открытия страницы трека и скачивания.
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
  // «Карандаш» правки названия рядом с именем — только у своих треков
  renameable: { type: Boolean, default: false },
  // Название сохраняется прямо сейчас: поле и кнопки строки заблокированы
  renamingId: { type: String, default: null },
  // Кнопка «Скачать трек». Доступна и у чужих строк: их GPX сервер отдаёт
  // на просмотр без входа (/api/users/:id/tracks/:trackId)
  downloadable: { type: Boolean, default: false },
  // Показывать владельца трека: чужие треки встречаются в своём списке (участие),
  // в результатах поиска и обзоре всех треков — по строке видно, чей она
  showOwners: { type: Boolean, default: false },
  // Подсказка вместо пустого списка (например, «Ничего не найдено»)
  emptyText: { type: String, default: '' },
  // Кнопка закрытия в шапке — для мобильной шторки: заголовок и «×» остаются
  // на месте, пока список прокручивается внутри панели
  closable: { type: Boolean, default: false }
})

const emit = defineEmits(['select', 'rename', 'download', 'open-owner', 'close'])

const { formatKcal } = useTrackKcal()

// Кнопка «Виджет» у своего трека: ведёт в кабинет с уже выбранным треком.
// Права берём из общей сессии, поэтому гостю и владельцу бесплатного плана
// кнопка не показывается вовсе
const { data: sessionData } = await useFetch('/api/auth/me', { key: 'auth-session' })
const canWidget = computed(() => props.renameable && sessionData.value?.user?.widgetsAllowed === true)

// Свой список теперь может содержать и чужие треки с участием: строку с ownerId
// владелец списка не переименовывает, действия остаются только для чтения
const currentUserId = computed(() => sessionData.value?.user?.id ?? '')

function canManageTrack(track) {
  if (!track) return false
  if (!track.ownerId) return true

  return Boolean(currentUserId.value) && track.ownerId === currentUserId.value
}

// «Я там был» прямо в строке списка: ту же заявку, что и на странице трека
// (POST /api/tracks/:id/join), можно подать, не открывая трек. Свой трек и уже
// отправленную заявку кнопка не предлагает, как и приватный чужой трек — его
// сервер отклоняет. Статус после заявки держим рядом: строка сразу становится
// «ожидающей», как будто список перечитали заново
const route = useRoute()
const joinBusy = ref({})
const joinStatuses = ref({})
const joinErrors = ref({})

function participationOf(track) {
  return joinStatuses.value[track?.id] ?? normalizeParticipantStatus(track?.participationStatus)
}

function canJoin(track) {
  if (!track?.id || !track.ownerId) return false
  if (currentUserId.value && track.ownerId === currentUserId.value) return false

  const status = participationOf(track)
  if (status === 'pending' || status === 'approved') return false

  // Ответы прошлых версий без видимости считаем публичными — так же, как сервер
  return !track.visibility || track.visibility === TRACK_PUBLIC
}

async function joinTrack(track) {
  const id = track?.id
  if (!id || joinBusy.value[id] || !canJoin(track)) return

  joinBusy.value = { ...joinBusy.value, [id]: true }
  joinErrors.value = { ...joinErrors.value, [id]: '' }

  try {
    const response = await $fetch(`/api/tracks/${encodeURIComponent(id)}/join`, {
      method: 'POST'
    })
    joinStatuses.value = {
      ...joinStatuses.value,
      [id]: normalizeParticipantStatus(response?.status) ?? 'pending'
    }
  } catch (error) {
    joinErrors.value = {
      ...joinErrors.value,
      [id]: toMessage(error, 'Не удалось подать заявку')
    }
  } finally {
    joinBusy.value = { ...joinBusy.value, [id]: false }
  }
}

// Сложность в списке выносим отдельной строкой под метриками. Бейдж рисуем
// только когда есть уровень или состояние «считается»/«ошибка»: у коротких
// и плоских треков строки сложности нет, как и на странице трека
function showDifficulty(track) {
  const status = track?.difficultyStatus

  return Boolean(
    track?.difficultyLevel || status === 'error' || status === null || status === undefined
  )
}

// Страница трека живёт по slug; старые строки без slug открываем на карте
function trackPageLink(track) {
  const slug = String(track?.slug ?? '').trim()
  if (slug) return `/track/${encodeURIComponent(slug)}`

  return { path: '/map', query: track?.id ? { track: track.id } : {} }
}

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
    <!-- Шапка списка: название панели и кнопка закрытия для мобильной шторки -->
    <div v-if="title || closable" class="track-map__tracks-head">
      <h2 v-if="title" class="track-map__tracks-title">{{ title }}</h2>
      <button
        v-if="closable"
        type="button"
        class="track-map__tracks-close"
        aria-label="Закрыть список треков"
        title="Закрыть"
        @click="emit('close')"
      >
        ×
      </button>
    </div>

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
              'track-map__item--pending': participationOf(track) === 'pending'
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
                  <!-- Нижняя строка карточки: сложность слева, статус участия и кнопка
                       «Я там был» — справа. Сложность всегда с новой строки, чтобы
                       карточка не сжималась, а бейдж с подсказкой был доступен при
                       наведении (клик по нему выбирает трек) -->
                  <span
                    v-if="
                      showDifficulty(track) ||
                      participationOf(track) === 'pending' ||
                      canJoin(track) ||
                      Boolean(joinErrors[track.id])
                    "
                    class="track-map__item-foot"
                  >
                    <span
                      v-if="showDifficulty(track)"
                      class="track-map__item-difficulty"
                      @click.stop="emit('select', track)"
                    >
                      <DifficultyBadge class="track-map__difficulty" :track="track" compact />
                    </span>
                    <span
                      v-if="participationOf(track) === 'pending'"
                      class="track-map__item-pending"
                    >
                      Владелец ещё не подтвердил
                    </span>
                    <!-- Заявка на участие, не открывая трек: гостю кнопка ведёт на
                         вход, остальным отправляет ту же заявку, что и страница трека -->
                    <NuxtLink
                      v-if="canJoin(track) && !currentUserId"
                      class="track-map__item-join"
                      :to="{ path: '/login', query: route.query }"
                      :aria-label="`Я там был: войти и подать заявку на трек ${track.name}`"
                      :title="`Войти и подать заявку на трек ${track.name}`"
                    >
                      <svg
                        class="track-map__icon track-map__icon--join"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          d="M12 5v14M5 12h14"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                        />
                      </svg>
                      Я там был
                    </NuxtLink>
                    <button
                      v-else-if="canJoin(track)"
                      type="button"
                      class="track-map__item-join"
                      :disabled="Boolean(joinBusy[track.id])"
                      :aria-label="`Я там был: подать заявку на трек ${track.name}`"
                      :title="joinBusy[track.id] ? 'Отправляем…' : 'Подать заявку на участие'"
                      @click="joinTrack(track)"
                    >
                      <svg
                        class="track-map__icon track-map__icon--join"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          d="M12 5v14M5 12h14"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                        />
                      </svg>
                      {{ joinBusy[track.id] ? 'Отправляем…' : 'Я там был' }}
                    </button>
                    <span
                      v-if="joinErrors[track.id]"
                      class="track-map__item-join-error"
                      role="alert"
                    >
                      {{ joinErrors[track.id] }}
                    </span>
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
              <!-- Кнопки действий справа от карточки: столбец, а не ряд, — две кнопки
                   занимают ширину одной и не отбирают место у названия и метрик.
                   Если кнопка одна, она растягивается на всю высоту -->
              <div class="track-map__item-actions">
                <!-- Страница трека: отдельная публичная страница с картой, профилем
                     высоты, фото и участниками. Значок — глаз, чтобы не путать
                     с выбором трека на карте -->
                <NuxtLink
                  class="track-map__item-page"
                  :to="trackPageLink(track)"
                  :aria-label="`Открыть страницу трека ${track.name}`"
                  title="Открыть страницу трека"
                >
                  <svg class="track-map__icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linejoin="round"
                    />
                    <circle
                      cx="12"
                      cy="12"
                      r="2.8"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                    />
                  </svg>
                </NuxtLink>
                <!-- Скачать трек: у своего GPX отдаётся по сессии, у чужого — по открытому
                     адресу владельца; имя файла собирает клиент — по названию трека.
                     Значок — стрелка вниз в «полку» -->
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

.track-map__tracks-head {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.track-map__tracks-title {
  margin: 0;
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

/* Кнопка закрытия нужна только в мобильной шторке: на широком экране список всегда открыт */
.track-map__tracks-close {
  display: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--stone);
  font: inherit;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.track-map__tracks-close:hover {
  background: var(--lime-soft);
  color: var(--night);
}

.track-map__tracks-close:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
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

/* Кнопки действий справа от карточки: страница трека и скачивание стоят столбцом.
   Так они занимают ширину одной кнопки (34 px), а не двух, и строка не теряет
   место под название и метрики. Зазор мелкий, чтобы столбец умещался в высоту
   карточки и строка списка не росла, а сами кнопки делят высоту строки */
.track-map__item-actions {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 2px;
}

/* flex: 0 0 auto у самих кнопок перебиваем: в столбце они тянутся на высоту строки */
.track-map__item-actions > button,
.track-map__item-actions > a {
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

/* Нижняя строка карточки: бейдж сложности слева, статус участия и «Я там был» —
   справа. Отдельная строка нужна, чтобы сложность с подсказкой не сжималась, а
   кнопка участия стояла в правом нижнем углу карточки */
.track-map__item-foot {
  display: flex;
  flex: 1 1 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  min-width: 0;
}

.track-map__item-pending {
  flex: 0 1 auto;
  margin-top: 2px;
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 700;
}

.track-map__item--active .track-map__item-pending {
  color: var(--night);
}

/* Кнопка «Я там был» в правом нижнем углу строки: тот же лаймовый чип, что и на
   странице трека, только мельче — он соседствует с бейджем сложности */
.track-map__item-join {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
  margin-left: auto;
  padding: 3px 9px;
  border: 1px solid var(--lime);
  border-radius: 999px;
  background: var(--lime-soft);
  color: var(--night);
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
  text-decoration: none;
  pointer-events: auto;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.track-map__item-join:hover:not(:disabled) {
  background: var(--lime);
}

.track-map__item-join:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.track-map__item-join:disabled {
  cursor: progress;
  opacity: 0.6;
}

/* На выбранной строке лаймовый чип сливается с лаймовым фоном карточки: там у
   него остаётся только рамка */
.track-map__item--active .track-map__item-join {
  border-color: color-mix(in srgb, var(--night) 30%, transparent);
  background: var(--surface);
}

.track-map__item--active .track-map__item-join:hover:not(:disabled) {
  background: var(--surface-soft);
}

/* Отказ сервера на заявку — строкой под кнопкой, чтобы текст не ломал раскладку */
.track-map__item-join-error {
  flex: 1 1 100%;
  margin-top: 2px;
  color: var(--danger);
  font-size: 12px;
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
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  color: var(--stone);
  font-size: 13px;
}

/* Бейдж сложности в нижней строке карточки: своя область клика и наведения
   нужна, чтобы работала подсказка с метриками */
.track-map__item-difficulty {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  min-width: 0;
  margin-top: 2px;
  pointer-events: auto;
  cursor: pointer;
}

.track-map__difficulty {
  margin-left: 0;
}

/* Дата похода в карточке: чуть темнее метрик, чтобы строку было проще читать */
.track-map__item-date {
  color: color-mix(in srgb, var(--night) 78%, var(--paper));
}

.track-map__item--active .track-map__item-meta,
.track-map__item--active .track-map__item-date {
  color: color-mix(in srgb, var(--night) 78%, var(--paper));
}

/* На лаймовой активной строке бейдж остаётся читаемым */
.track-map__item--active .track-map__difficulty {
  border-color: color-mix(in srgb, var(--night) 30%, transparent);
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

/* Кнопки «Открыть страницу трека» и скачивания GPX: одна форма, стоят столбцом.
   Значок глаза открывает страницу трека, стрелка вниз — скачивание */
.track-map__item-page,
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
  text-decoration: none;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.track-map__item-page:hover,
.track-map__item-download:hover {
  border-color: var(--lime);
  background: var(--lime-soft);
  color: var(--night);
}

.track-map__item-page:focus-visible,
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

/* Значки строки — инлайновые SVG: иконок из библиотек у нас нет, лишних
   зависимостей не добавляем. Карандаш названия мельче кнопок действий */
.track-map__icon {
  display: block;
  width: 18px;
  height: 18px;
}

.track-map__icon--small {
  width: 13px;
  height: 13px;
}

/* Плюс на кнопке «Я там был» — по кеглю подписи, чтобы чип оставался компактным */
.track-map__icon--join {
  width: 11px;
  height: 11px;
}

/* Правка названия: строка списка становится формой — поле ввода и две кнопки.
   Ширину кнопок задаём ту же, что у кнопок действий, чтобы строка не «прыгала» */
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
  background: transparent;
  color: var(--night);
  font-weight: 700;
}

.track-map__rename-save:hover:enabled {
  background: color-mix(in srgb, var(--coral) 10%, transparent);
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

  /* В мобильной шторке у списка остаётся своя шапка: название и кнопка закрытия,
     чтобы шторку можно было закрыть не только той же кнопкой в нижней строке */
  .track-map__tracks-title {
    font-size: 12px;
  }

  .track-map__tracks-close {
    display: inline-flex;
  }
}
</style>
