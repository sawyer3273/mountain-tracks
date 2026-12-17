<script setup>
// Виджеты для встраивания 3D-треков на сайт туроператора.
// Один виджет — один сайт: ключ, список разрешённых доменов (или режим «любой
// домен») и оформление. Код вставки собирается под трек, закреплённый за виджетом;
// предпросмотр — та же карта, которую увидит посетитель сайта клиента после
// нажатия на кнопку. Форма нового виджета живёт в модальном окне
// (components/WidgetCreateModal.vue), на странице остаётся кнопка её вызова
import { buildEmbedSnippet, embedButtonAttributes } from '#shared/utils/embedOptions'
import {
  ANY_DOMAIN,
  MAX_DOMAIN_PATTERNS,
  allowsAnyDomain,
  domainListProblem,
  parseDomainList
} from '#shared/utils/widgetDomains'
import {
  TRACK_VISIBILITIES,
  TRACK_VISIBILITY_HINTS,
  TRACK_VISIBILITY_LABELS,
  isTrackEmbeddable
} from '#shared/utils/trackVisibility'
import { copyToClipboard } from '~/utils/clipboard'

usePageSeo({
  title: 'Виджеты — Mountain Tracks',
  description: 'Кабинет виджетов Mountain Tracks: 3D-карта трека для встраивания на сайт клиента, домены и счётчик показов.'
})

const route = useRoute()

// Ключ кэша общий с AuthBar: после входа данные те же
const { data: sessionData } = await useFetch('/api/auth/me', { key: 'auth-session' })
const user = computed(() => sessionData.value?.user ?? null)
const canCreate = computed(() => user.value?.widgetsAllowed === true)

const widgets = ref([])
const plan = ref(null)
const limit = ref(5)
const pageError = ref('')
const isLoading = ref(false)

// Треки для кода вставки: встраивать можно только открытые (visibility public).
// Виджет создаётся под конкретный трек — их может быть несколько на аккаунт,
// по одному на каждый трек. Трек из адреса ?track=<id> (кнопка «Виджет» на карте)
// сразу подставляется в окно создания, а поменять трек у готового виджета можно
// в его карточке — там же он и сохраняется
const tracks = ref([])
const createTrackId = ref('')
const embeddableTracks = computed(() => tracks.value.filter((track) => isTrackEmbeddable(track.visibility)))

// Трек виджета ищется среди загруженных: null — трек не выбран, удалён или
// закрыт для встраивания, и тогда код вставки не собрать
function widgetTrack(widget) {
  return tracks.value.find((track) => track.id === widget.trackId) ?? null
}

// Что показать в списке выбора трека: только открытые для встраивания плюс
// текущий трек виджета, даже если его успели закрыть — иначе поле выглядело бы
// пустым, а сохранение молча сбрасывало бы привязку
function trackOptions(widget) {
  const bound = widgetTrack(widget)

  if (!bound || isTrackEmbeddable(bound.visibility)) return embeddableTracks.value

  return [{ id: bound.id, name: `${bound.name} — закрыт для встраивания` }, ...embeddableTracks.value]
}

// Свой домен: из него собирается адрес скрипта в коде вставки. Предпросмотр
// открывает ту же страницу карты, что и виджет на сайте клиента
const origin = ref('')
const copied = ref('')
// Кнопка, у которой копирование не получилось: рядом с ней показываем подсказку
const copyError = ref('')

// Поля с кодом вставки: если браузер не дал скопировать, выделяем текст в поле —
// останется нажать Ctrl+C
const snippetFields = {}

function bindSnippetField(id) {
  return (field) => {
    if (field) snippetFields[id] = field
  }
}

// Создание виджета: форма живёт в модальном окне (components/WidgetCreateModal.vue),
// здесь — только кнопка вызова и состояние окна. Больше лимита сервер не создаст,
// поэтому кнопку гасим заранее
const isCreateOpen = ref(false)
const canAddWidget = computed(() => widgets.value.length < limit.value)

// Две вкладки: сначала сами виджеты, вторая — видимость треков (что вообще
// можно встраивать). Данные загружены заранее, переключение идёт на месте
const TABS = [
  { id: 'widgets', label: 'Виджеты' },
  { id: 'tracks', label: 'Видимость треков' }
]
const activeTab = ref('widgets')

// Черновики существующих: правка идёт на месте, без перезагрузки страницы
const drafts = reactive({})
const rowErrors = reactive({})
const busyId = ref('')
const previewId = ref('')
// Трек, у которого сохраняется видимость: его список заблокирован
const trackBusyId = ref('')

const DOMAIN_HINT = `Домены через запятую или с новой строки: example.ru, *.tours.ru — до ${MAX_DOMAIN_PATTERNS} штук`

// Копирование не удалось совсем: подсказка висит и рядом с кнопкой, и вверху страницы
const COPY_ERROR = 'Браузер не дал скопировать — выделите текст и скопируйте вручную'

function domainsText(list) {
  // '*' в поле не показываем: за него отвечает отдельный флажок,
  // а текст списка остаётся тем, что клиент ввёл руками
  return Array.isArray(list) ? list.filter((domain) => domain !== ANY_DOMAIN).join('\n') : ''
}

// Домены из черновика: флажок «любой домен» перебивает список
function draftDomains(row) {
  return row.anyDomain ? [ANY_DOMAIN] : parseDomainList(row.domainsText)
}

// Что не так с доменами черновика; для «любого домена» проверять нечего
function draftDomainsProblem(row) {
  return row.anyDomain ? '' : domainListProblem(row.domainsText)
}

// Сохранённый виджет без ограничений по домену — для бейджа и подсказок
function widgetAllowsAny(widget) {
  return allowsAnyDomain(widget.allowedDomains)
}

// Трек для черновика правки: удалённый трек в поле не показываем — иначе select
// выглядел бы пустым, а сохранение отправляло бы несуществующий id
function draftTrackId(widget) {
  return widgetTrack(widget) ? widget.trackId ?? '' : ''
}

function draftOf(widget) {
  if (!drafts[widget.id]) {
    drafts[widget.id] = {
      name: widget.name,
      trackId: draftTrackId(widget),
      domainsText: domainsText(widget.allowedDomains),
      anyDomain: widgetAllowsAny(widget),
      settings: { ...widget.settings }
    }
    rowErrors[widget.id] = ''
  }

  return drafts[widget.id]
}

// Код вставки для трека этого виджета: пустой, пока трек не выбран
function snippetFor(widget) {
  const track = widgetTrack(widget)

  if (!origin.value || !track) return ''

  return buildEmbedSnippet({
    origin: origin.value,
    trackId: track.id,
    key: widget.apiKey,
    options: widget.settings
  })
}

// Атрибуты для предпросмотра кнопки: тот же набор data-mt-*, что попадает в код
// вставки, поэтому в кабинете видна ровно та кнопка, которую получит клиент
function previewAttrs(widget) {
  const track = widgetTrack(widget)

  if (!track) return {}

  return embedButtonAttributes({
    trackId: track.id,
    key: widget.apiKey,
    options: widget.settings
  })
}

// widget.js — обычный файл из public/: подключаем его в кабинете, чтобы
// предпросмотр не расходился с тем, что реально работает на сайте клиента
function loadWidgetScript() {
  if (document.querySelector('script[data-mt-preview]')) return

  const script = document.createElement('script')

  script.src = '/widget.js'
  script.async = true
  script.dataset.mtPreview = '1'
  document.head.appendChild(script)
}

// Копирование в буфер: ключ виджета или код вставки. В рабочем билде сайт
// открывается по http://, где navigator.clipboard недоступен, поэтому саму
// запись делает app/utils/clipboard.js с запасным способом. Если не вышло
// совсем — выделяем поле с кодом, чтобы текст можно было скопировать руками
async function copyText(text, marker, field = null) {
  copyError.value = ''

  const done = await copyToClipboard(text)

  if (done) {
    copied.value = marker
    if (pageError.value === COPY_ERROR) pageError.value = ''
    window.setTimeout(() => {
      if (copied.value === marker) copied.value = ''
    }, 2000)

    return
  }

  copied.value = ''
  copyError.value = marker
  pageError.value = COPY_ERROR

  if (field) {
    field.focus()
    field.select()
  }
}

async function loadWidgets() {
  isLoading.value = true
  pageError.value = ''

  try {
    const response = await $fetch('/api/widgets')

    widgets.value = response.widgets ?? []
    plan.value = response.plan ?? null
    limit.value = response.limit ?? 5
  } catch (error) {
    pageError.value = error?.data?.message || 'Не удалось загрузить виджеты'
  } finally {
    isLoading.value = false
  }
}

async function loadTracks() {
  try {
    const response = await $fetch('/api/tracks')

    tracks.value = response.tracks ?? []

    // Трек из адреса (?track=<id>) — тот, у которого нажали «Виджет»
    const wanted = String(route.query.track ?? '')
    const hasWanted = embeddableTracks.value.some((track) => track.id === wanted)

    createTrackId.value = hasWanted ? wanted : embeddableTracks.value[0]?.id ?? ''
  } catch {
    tracks.value = []
  }
}

function applyWidget(next) {
  const index = widgets.value.findIndex((widget) => widget.id === next.id)

  if (index >= 0) widgets.value[index] = next

  drafts[next.id] = {
    name: next.name,
    trackId: draftTrackId(next),
    domainsText: domainsText(next.allowedDomains),
    anyDomain: widgetAllowsAny(next),
    settings: { ...next.settings }
  }
  rowErrors[next.id] = ''
}

// Окно создания виджета вернуло новый виджет: ставим его первым в список,
// раскладываем черновик для правки и закрываем окно
function onWidgetCreated(widget) {
  widgets.value = [widget, ...widgets.value]
  applyWidget(widget)
  isCreateOpen.value = false
  // Новый виджет живёт в первой вкладке — показываем её, откуда бы ни создавали
  activeTab.value = 'widgets'
}

async function saveWidget(widget) {
  if (busyId.value) return

  const row = draftOf(widget)
  const problem = draftDomainsProblem(row)

  rowErrors[widget.id] = ''

  if (problem) {
    rowErrors[widget.id] = problem

    return
  }

  busyId.value = widget.id

  try {
    const response = await $fetch(`/api/widgets/${widget.id}`, {
      method: 'PATCH',
      body: {
        name: row.name,
        trackId: row.trackId,
        domains: draftDomains(row),
        settings: row.settings
      }
    })

    applyWidget(response.widget)
  } catch (error) {
    rowErrors[widget.id] = error?.data?.message || 'Не удалось сохранить виджет'
  } finally {
    busyId.value = ''
  }
}

// Включить или выключить виджет: у выключенного ключ не работает ни у кого,
// но домены и оформление остаются — удобно на время паузы в оплате
async function toggleWidget(widget) {
  if (busyId.value) return

  busyId.value = widget.id
  rowErrors[widget.id] = ''

  try {
    const response = await $fetch(`/api/widgets/${widget.id}`, {
      method: 'PATCH',
      body: { active: !widget.active }
    })

    applyWidget(response.widget)
  } catch (error) {
    rowErrors[widget.id] = error?.data?.message || 'Не удалось переключить виджет'
  } finally {
    busyId.value = ''
  }
}

async function rotateKey(widget) {
  if (busyId.value) return

  const confirmed = window.confirm(
    `Выпустить новый ключ для «${widget.name}»? Старый код вставки перестанет работать, пока его не обновят.`
  )

  if (!confirmed) return

  busyId.value = widget.id
  rowErrors[widget.id] = ''

  try {
    const response = await $fetch(`/api/widgets/${widget.id}/key`, { method: 'POST' })

    applyWidget(response.widget)
  } catch (error) {
    rowErrors[widget.id] = error?.data?.message || 'Не удалось выпустить новый ключ'
  } finally {
    busyId.value = ''
  }
}

async function removeWidget(widget) {
  if (busyId.value) return

  const confirmed = window.confirm(`Удалить виджет «${widget.name}»? Его код вставки перестанет работать.`)

  if (!confirmed) return

  busyId.value = widget.id

  try {
    await $fetch(`/api/widgets/${widget.id}`, { method: 'DELETE' })

    widgets.value = widgets.value.filter((item) => item.id !== widget.id)
    delete drafts[widget.id]
    delete rowErrors[widget.id]
  } catch (error) {
    rowErrors[widget.id] = error?.data?.message || 'Не удалось удалить виджет'
  } finally {
    busyId.value = ''
  }
}

function togglePreview(widget) {
  previewId.value = previewId.value === widget.id ? '' : widget.id
}

// Видимость трека: public — можно встраивать, private — нельзя,
// hidden — ещё и не находится поиском у других пользователей
async function setTrackVisibility(track, visibility) {
  if (trackBusyId.value || track.visibility === visibility) return

  trackBusyId.value = track.id
  pageError.value = ''

  try {
    const response = await $fetch(`/api/tracks/${track.id}`, {
      method: 'PATCH',
      body: { visibility }
    })

    track.visibility = response?.track?.visibility ?? visibility

    // Выбранный для нового виджета трек закрыли для встраивания — берём первый доступный
    if (!embeddableTracks.value.some((item) => item.id === createTrackId.value)) {
      createTrackId.value = embeddableTracks.value[0]?.id ?? ''
    }
  } catch (error) {
    pageError.value = error?.data?.message || 'Не удалось сохранить видимость трека'
  } finally {
    trackBusyId.value = ''
  }
}

onMounted(async () => {
  // Адрес своего сайта нужен только в браузере: на сервере его неоткуда взять
  origin.value = window.location.origin
  loadWidgetScript()

  if (user.value) await Promise.all([loadWidgets(), loadTracks()])
})
</script>

<template>
  <main class="widgets-page">
    <AuthBar />

    <header class="widgets-page__header">
      <div>
        <h1 class="widgets-page__title">Виджеты</h1>
        <p class="widgets-page__subtitle">
          Встраиваемая кнопка для сайта клиента: по нажатию 3D-карта открывается
          на всё окно. Код вставки, домены (или режим «любой домен») и счётчик показов.
        </p>
      </div>
      <NuxtLink class="widgets-page__back" to="/">← К карте</NuxtLink>
    </header>

    <p v-if="pageError" class="widgets-page__error" role="alert">{{ pageError }}</p>

    <p v-if="!user" class="widgets-page__notice">
      Войдите, чтобы настроить виджеты.
      <NuxtLink class="widgets-page__link" to="/login">Войти</NuxtLink>
    </p>

    <template v-else>
      <!-- Платный план: без него виджеты не создаются -->
      <section v-if="!canCreate" class="widgets-page__card">
        <h2 class="widgets-page__card-title">Нужен платный план</h2>
        <p class="widgets-page__hint">
          Виджеты для встраивания доступны на платном плане. Сейчас план:
          <strong>{{ plan?.plan === 'paid' ? 'платный (истёк)' : 'бесплатный' }}</strong>.
          Попросите администратора включить план — после этого под вкладками появится кнопка
          «Создать виджет».
        </p>
      </section>

      <template v-else>
        <!-- Вкладки: первая — список виджетов, вторая — видимость треков -->
        <div class="widgets-page__tabs" role="tablist" aria-label="Кабинет виджетов">
          <button
            v-for="tab in TABS"
            :id="`tab-${tab.id}`"
            :key="tab.id"
            type="button"
            class="widgets-page__tab"
            :class="{ 'widgets-page__tab--active': activeTab === tab.id }"
            role="tab"
            :aria-selected="activeTab === tab.id"
            :aria-controls="`panel-${tab.id}`"
            @click="activeTab = tab.id"
          >
            {{ tab.label }}
          </button>
        </div>

        <!-- Создание виджета: кнопка под вкладками, окно — WidgetCreateModal -->
        <div class="widgets-page__create-bar">
          <button
            type="button"
            class="widgets-page__button"
            :class="{ 'widgets-page__button--limit': !canAddWidget }"
            :disabled="!canAddWidget"
            :title="canAddWidget ? 'Открыть окно создания виджета' : `У аккаунта не больше ${limit} виджетов`"
            @click="isCreateOpen = true"
          >
            Создать виджет
          </button>
        </div>

        <!-- Вкладка 1: виджеты и их правка на месте -->
        <div
          v-show="activeTab === 'widgets'"
          id="panel-widgets"
          class="widgets-page__panel"
          role="tabpanel"
          aria-labelledby="tab-widgets"
        >
          <p v-if="isLoading" class="widgets-page__hint">Загружаем виджеты…</p>
          <p v-else-if="widgets.length" class="widgets-page__hint">
            Виджетов: {{ widgets.length }} из {{ limit }}.
          </p>
          <p v-else class="widgets-page__hint">
            Виджетов пока нет — нажмите «Создать виджет» выше.
          </p>
          <p v-if="!canAddWidget" class="widgets-page__rule widgets-page__limit">
            Достигнут предел в {{ limit }} виджетов — удалите ненужный, чтобы создать новый.
          </p>

          <!-- Список виджетов: правка на месте, без перехода на другую страницу -->
          <section v-for="widget in widgets" :key="widget.id" class="widgets-page__card">
            <div class="widgets-page__card-head">
              <h2 class="widgets-page__card-title">{{ widget.name }}</h2>
              <span class="widgets-page__badge" :class="{ 'widgets-page__badge--off': !widget.active }">
                {{ widget.active ? 'включён' : 'выключен' }}
              </span>
              <span v-if="widgetAllowsAny(widget)" class="widgets-page__badge widgets-page__badge--any">
                любой домен
              </span>
              <span
                class="widgets-page__views"
                title="Показ — загрузка 3D-карты в открытом виджете: каждое открытие считается отдельно"
              >показов: {{ widget.views }}</span>
            </div>

            <p class="widgets-page__key">
              Ключ: <code>{{ widget.apiKey }}</code>
              <button
                type="button"
                class="widgets-page__link-button"
                @click="copyText(widget.apiKey, `key:${widget.id}`)"
              >
                {{ copied === `key:${widget.id}` ? 'скопировано' : 'скопировать' }}
              </button>
              <span v-if="copyError === `key:${widget.id}`" class="widgets-page__copy-error">
                Не удалось скопировать — выделите ключ и нажмите Ctrl+C
              </span>
            </p>

            <form class="widgets-page__form" @submit.prevent="saveWidget(widget)">
              <label class="widgets-page__field">
                <span class="widgets-page__label">Название</span>
                <input
                  v-model="draftOf(widget).name"
                  class="widgets-page__input"
                  type="text"
                  maxlength="60"
                  :disabled="busyId === widget.id"
                >
              </label>

              <label class="widgets-page__field">
                <span class="widgets-page__label">Трек</span>
                <select
                  v-model="draftOf(widget).trackId"
                  class="widgets-page__input"
                  :disabled="busyId === widget.id"
                >
                  <option value="">— не выбран —</option>
                  <option v-for="track in trackOptions(widget)" :key="track.id" :value="track.id">
                    {{ track.name }}
                  </option>
                </select>
                <span v-if="trackOptions(widget).length" class="widgets-page__rule">
                  Код вставки собирается под этот трек. Для другого трека создайте отдельный
                  виджет — их можно завести до {{ limit }}.
                </span>
                <span v-else class="widgets-page__rule">
                  Открытых для встраивания треков нет — включите «Можно встраивать» на вкладке
                  «Видимость треков».
                </span>
              </label>

              <div class="widgets-page__field">
                <label class="widgets-page__flag">
                  <input v-model="draftOf(widget).anyDomain" type="checkbox" :disabled="busyId === widget.id">
                  <span>Любой домен</span>
                </label>
                <span class="widgets-page__rule">
                  Домены не проверяются: виджет откроется на любом сайте. Выключите флажок,
                  чтобы снова ограничить его списком ниже.
                </span>
              </div>

              <label v-if="!draftOf(widget).anyDomain" class="widgets-page__field">
                <span class="widgets-page__label">Домены</span>
                <textarea
                  v-model="draftOf(widget).domainsText"
                  class="widgets-page__input widgets-page__textarea"
                  rows="3"
                  :disabled="busyId === widget.id"
                />
                <span class="widgets-page__rule">{{ DOMAIN_HINT }}</span>
              </label>

              <WidgetSettingsFields v-model="draftOf(widget).settings" :disabled="busyId === widget.id" />

              <div class="widgets-page__actions">
                <button class="widgets-page__button" type="submit" :disabled="busyId === widget.id">
                  {{ busyId === widget.id ? 'Сохраняем…' : 'Сохранить' }}
                </button>
                <button
                  type="button"
                  class="widgets-page__button widgets-page__button--ghost"
                  :disabled="busyId === widget.id"
                  @click="toggleWidget(widget)"
                >
                  {{ widget.active ? 'Выключить' : 'Включить' }}
                </button>
                <button
                  type="button"
                  class="widgets-page__button widgets-page__button--ghost"
                  :disabled="busyId === widget.id"
                  @click="rotateKey(widget)"
                >
                  Новый ключ
                </button>
                <button
                  type="button"
                  class="widgets-page__button widgets-page__button--danger"
                  :disabled="busyId === widget.id"
                  @click="removeWidget(widget)"
                >
                  Удалить
                </button>
              </div>
            </form>

            <p v-if="rowErrors[widget.id]" class="widgets-page__error" role="alert">
              {{ rowErrors[widget.id] }}
            </p>

            <!-- Код вставки: пустой div с data-атрибутами плюс наш widget.js -->
            <div class="widgets-page__snippet">
              <div class="widgets-page__snippet-head">
                <span class="widgets-page__label">
                  Код вставки<template v-if="widgetTrack(widget)"> для трека «{{ widgetTrack(widget).name }}»</template>
                </span>
                <button
                  type="button"
                  class="widgets-page__link-button"
                  @click="copyText(snippetFor(widget), `snippet:${widget.id}`, snippetFields[widget.id])"
                >
                  {{ copied === `snippet:${widget.id}` ? 'скопировано' : 'скопировать' }}
                </button>
              </div>
              <span v-if="copyError === `snippet:${widget.id}`" class="widgets-page__copy-error">
                Не удалось скопировать — код ниже уже выделен, нажмите Ctrl+C
              </span>
              <textarea
                :ref="bindSnippetField(widget.id)"
                class="widgets-page__snippet-code"
                rows="4"
                readonly
                :value="snippetFor(widget)"
              />
              <p v-if="!widgetTrack(widget)" class="widgets-page__rule">
                Выберите трек в поле «Трек» выше — без него код вставки не собрать.
              </p>
              <p class="widgets-page__rule">
                Код кладут на страницу сайта в том месте, где должна стоять кнопка.
                По нажатию карта открывается поверх страницы на всё окно, а закрывает
                её крестик в углу карты или клавиша Esc.
                <template v-if="widgetAllowsAny(widget)">
                  Домен не проверяется: виджет работает на любом сайте.
                </template>
                <template v-else>
                  Домены из списка выше сервер проверяет при каждом открытии.
                </template>
              </p>
            </div>

            <!-- Предпросмотр: ровно та кнопка, что встанет на сайт клиента.
                 Её рисует widget.js — по нажатию карта открывается на всё окно -->
            <div class="widgets-page__preview">
              <button type="button" class="widgets-page__link-button" @click="togglePreview(widget)">
                {{ previewId === widget.id ? 'Скрыть предпросмотр' : 'Предпросмотр кнопки' }}
              </button>
              <div v-if="previewId === widget.id" class="widgets-page__preview-box">
                <!-- :key пересоздаёт блок при смене настроек: widget.js нарисует кнопку заново -->
                <div v-if="widgetTrack(widget)" :key="JSON.stringify(previewAttrs(widget))" v-bind="previewAttrs(widget)" />
                <p v-else class="widgets-page__rule">
                  Выберите трек в поле «Трек» выше — без него кнопку не собрать.
                </p>
                <p class="widgets-page__rule">
                  Так кнопка выглядит на сайте клиента. Нажмите — карта откроется на всё окно,
                  закроется крестиком в её углу или клавишей Esc.
                </p>
              </div>
            </div>
          </section>
        </div>

        <!-- Вкладка 2: видимость своих треков — что вообще можно встраивать -->
        <div
          v-show="activeTab === 'tracks'"
          id="panel-tracks"
          class="widgets-page__panel"
          role="tabpanel"
          aria-labelledby="tab-tracks"
        >
          <section v-if="tracks.length" class="widgets-page__card">
            <h2 class="widgets-page__card-title">Что можно встраивать</h2>
            <p class="widgets-page__hint">
              «Можно встраивать» — трек попадает в виджеты; «Не встраивать» — остаётся на нашем
              сайте, но в виджет не идёт; «Скрытый» — ещё и не находится поиском у других
              пользователей.
            </p>

            <div class="widgets-page__table-wrap">
              <table class="widgets-page__table">
                <thead>
                  <tr>
                    <th>Трек</th>
                    <th>Видимость</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="track in tracks" :key="track.id">
                    <td class="widgets-page__track-name">{{ track.name }}</td>
                    <td>
                      <select
                        class="widgets-page__input"
                        :value="track.visibility"
                        :disabled="trackBusyId === track.id"
                        @change="setTrackVisibility(track, $event.target.value)"
                      >
                        <option v-for="visibility in TRACK_VISIBILITIES" :key="visibility" :value="visibility">
                          {{ TRACK_VISIBILITY_LABELS[visibility] }}
                        </option>
                      </select>
                      <span class="widgets-page__rule">{{ TRACK_VISIBILITY_HINTS[track.visibility] }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <p v-else class="widgets-page__hint">Треков пока нет — загрузите трек на карте.</p>
        </div>
      </template>
    </template>

    <!-- Окно создания виджета: трек, под который собирается код вставки, домены
         и оформление. Выбранный трек сохраняется за виджетом -->
    <WidgetCreateModal
      v-if="isCreateOpen"
      v-model="createTrackId"
      :tracks="embeddableTracks"
      @created="onWidgetCreated"
      @close="isCreateOpen = false"
    />
  </main>
</template>


<style scoped>
/* Кабинет клиента: та же сетка, что у страницы фото — широкая лента карточек
   на светлом фоне, без сложных раскладок */
.widgets-page {
  box-sizing: border-box;
  min-height: 100dvh;
  padding: 12px 16px 40px;
  background: #f7fafc;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  color: #1a202c;
}

.widgets-page__header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  max-width: 900px;
  margin: 0 auto 14px;
}

.widgets-page__title {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
}

.widgets-page__subtitle {
  max-width: 620px;
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.5;
  color: #4a5568;
}

.widgets-page__back {
  font-size: 13px;
  color: #2b6cb0;
  text-decoration: none;
}

.widgets-page__back:hover {
  text-decoration: underline;
}

/* Вкладки кабинета: подложка на ширину карточек, активная — «таблеткой».
   Первая вкладка (виджеты) открыта по умолчанию */
.widgets-page__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-width: 900px;
  margin: 0 auto 10px;
  padding: 4px;
  border-radius: 12px;
  background: #edf2f7;
}

.widgets-page__tab {
  flex: 0 1 auto;
  padding: 8px 16px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  font: inherit;
  font-size: 13px;
  color: #4a5568;
  cursor: pointer;
}

.widgets-page__tab:hover {
  color: #1a202c;
}

.widgets-page__tab:focus-visible {
  outline: 2px solid #2b6cb0;
  outline-offset: 1px;
}

.widgets-page__tab--active {
  background: #fff;
  color: #2b6cb0;
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(26, 32, 44, 0.12);
}

/* Кнопка создания виджета: под вкладками, прижата вправо — рядом с карточками */
.widgets-page__create-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  max-width: 900px;
  margin: 0 auto 14px;
}

.widgets-page__card {
  box-sizing: border-box;
  max-width: 900px;
  margin: 0 auto 14px;
  padding: 16px;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 6px 18px rgba(26, 32, 44, 0.08);
}

.widgets-page__card-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.widgets-page__card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.widgets-page__badge {
  padding: 2px 8px;
  border-radius: 999px;
  background: #e6fffa;
  font-size: 11px;
  color: #276749;
}

.widgets-page__badge--off {
  background: #fff5f5;
  color: #c53030;
}

/* «Любой домен»: заметно, но не спорит с состоянием включён/выключен */
.widgets-page__badge--any {
  background: #fefcbf;
  color: #975a16;
}

.widgets-page__views {
  margin-left: auto;
  font-size: 12px;
  color: #718096;
}

.widgets-page__hint {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.5;
  color: #4a5568;
}

.widgets-page__rule {
  font-size: 12px;
  line-height: 1.4;
  color: #718096;
}

/* Предел виджетов: подсказка под счётчиком, кнопка создания уже погашена */
.widgets-page__limit {
  display: block;
  max-width: 900px;
  margin: 4px auto 14px;
}

/* «Скопировать» не вышло: подсказка прямо у кнопки, текст копируют руками */
.widgets-page__copy-error {
  display: inline-block;
  margin: 4px 0 6px;
  font-size: 12px;
  line-height: 1.4;
  color: #c53030;
}

.widgets-page__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 12px;
}

.widgets-page__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.widgets-page__label {
  font-size: 13px;
  color: #4a5568;
}

/* Флажок «Любой домен»: одна строка, подсказка идёт отдельной строкой ниже */
.widgets-page__flag {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #4a5568;
  cursor: pointer;
}

.widgets-page__flag input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: #2b6cb0;
  cursor: pointer;
}

.widgets-page__flag input:disabled {
  cursor: progress;
}

.widgets-page__input {
  box-sizing: border-box;
  width: 100%;
  padding: 9px 12px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #fff;
  font: inherit;
  font-size: 14px;
  color: #1a202c;
}

.widgets-page__textarea {
  min-height: 68px;
  resize: vertical;
}

/* Таблица видимости треков: на узком экране прокручивается, а не сжимается */
.widgets-page__table-wrap {
  margin-top: 10px;
  overflow-x: auto;
}

.widgets-page__table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.widgets-page__table th,
.widgets-page__table td {
  padding: 7px 8px;
  border-bottom: 1px solid #edf2f7;
  text-align: left;
  vertical-align: middle;
}

.widgets-page__table th {
  font-size: 12px;
  font-weight: 600;
  color: #4a5568;
}

.widgets-page__track-name {
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.widgets-page__table .widgets-page__input {
  min-width: 170px;
}

.widgets-page__input:focus-visible {
  outline: 2px solid #2b6cb0;
  outline-offset: 1px;
}

.widgets-page__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.widgets-page__button {
  padding: 9px 16px;
  border: none;
  border-radius: 8px;
  background: #2b6cb0;
  color: #fff;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.widgets-page__button:hover:not(:disabled) {
  background: #2c5282;
}

.widgets-page__button:disabled {
  cursor: progress;
  opacity: 0.7;
}

/* Кнопка создания при достигнутом пределе погашена не из-за загрузки, а из-за
   лимита: курсор «нельзя», а не «идёт работа» */
.widgets-page__button--limit {
  cursor: not-allowed;
}

.widgets-page__button--ghost {
  background: #edf2f7;
  color: #2d3748;
}

.widgets-page__button--ghost:hover:not(:disabled) {
  background: #e2e8f0;
}

.widgets-page__button--danger {
  background: #fff5f5;
  color: #c53030;
}

.widgets-page__button--danger:hover:not(:disabled) {
  background: #fed7d7;
}

.widgets-page__link-button {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-size: 12px;
  color: #2b6cb0;
  text-decoration: underline;
  cursor: pointer;
}

.widgets-page__key {
  margin: 10px 0 0;
  font-size: 13px;
  color: #4a5568;
  word-break: break-all;
}

.widgets-page__key code {
  padding: 1px 4px;
  border-radius: 4px;
  background: #edf2f7;
  font-size: 12px;
}

/* Код вставки и предпросмотр — под формой: их смотрят после настройки */
.widgets-page__snippet {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid #e2e8f0;
}

.widgets-page__snippet-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.widgets-page__snippet-code {
  box-sizing: border-box;
  width: 100%;
  padding: 10px;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #f7fafc;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.5;
  color: #1a202c;
  resize: vertical;
}

.widgets-page__preview {
  margin-top: 12px;
}

.widgets-page__preview-box {
  margin-top: 8px;
  padding: 12px;
  border: 1px dashed #cbd5e0;
  border-radius: 12px;
  background: #ffffff;
}

.widgets-page__preview-box .widgets-page__rule {
  margin-bottom: 0;
}

.widgets-page__error {
  margin: 8px 0 0;
  font-size: 13px;
  color: #c53030;
}

.widgets-page__notice {
  max-width: 900px;
  margin: 0 auto 14px;
  font-size: 13px;
  color: #4a5568;
}

.widgets-page__link {
  color: #2b6cb0;
}
</style>

