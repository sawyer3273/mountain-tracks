<script setup>
// Страница виджета: iframe с 3D-треком, который widget.js открывает поверх
// страницы клиента на всё окно. Ни шапки, ни подвала — только карта и кнопка
// «Закрыть» в углу: убрать окно может лишь страница-родитель, поэтому она просит
// её об этом сообщением.
//
// Данные грузятся на клиенте: домен страницы-родителя знает только браузер
// (window.location.ancestorOrigins или document.referrer), а сервер по нему
// решает, можно ли показывать виджет на этом сайте
definePageMeta({ layout: false })

// Подписи интерфейса: язык приходит из настроек виджета или из адреса
const TEXTS = {
  ru: {
    loading: 'Загружаем 3D-карту…',
    failed: 'Не удалось загрузить трек',
    mapError: 'Не удалось загрузить 3D-карту',
    noTrack: 'В треке нет точек для 3D-вида',
    flight: 'Облёт трека',
    stop: 'Остановить',
    reset: 'Сбросить вид',
    photo: 'Фото',
    openPhoto: 'Открыть на весь экран',
    prevPhoto: 'Предыдущее фото',
    nextPhoto: 'Следующее фото',
    photoModal: 'Фото на весь экран',
    closePhoto: 'Закрыть фото',
    km: 'км',
    ascent: 'м набора',
    retry: 'Повторить',
    close: 'Закрыть',
    host: 'Не удалось определить домен страницы: виджет работает только внутри страницы сайта'
  },
  en: {
    loading: 'Loading the 3D map…',
    failed: 'Could not load the track',
    mapError: 'Could not load the 3D map',
    noTrack: 'This track has no points for the 3D view',
    flight: 'Fly over the track',
    stop: 'Stop',
    reset: 'Reset view',
    photo: 'Photo',
    openPhoto: 'Open full screen',
    prevPhoto: 'Previous photo',
    nextPhoto: 'Next photo',
    photoModal: 'Full-screen photo',
    closePhoto: 'Close photo',
    km: 'km',
    ascent: 'm ascent',
    retry: 'Try again',
    close: 'Close',
    host: 'Could not detect the page domain: the widget works only inside a website page'
  }
}

const route = useRoute()

const trackId = computed(() => String(route.params.id ?? ''))
const queryText = (name) => {
  const value = route.query[name]
  const text = Array.isArray(value) ? value[0] : value

  return typeof text === 'string' ? text.trim() : ''
}

const data = ref(null)
const error = ref('')
const isLoading = ref(true)
const parentHost = ref('')

// Виджет открывает страницу в iframe поверх сайта клиента: кнопку «Закрыть»
// показываем только там — при прямом открытии в браузере закрывать нечего
const isEmbedded = ref(false)

const lang = computed(() => (data.value?.options?.lang === 'en' ? 'en' : queryText('lang') === 'en' ? 'en' : 'ru'))
const isDark = computed(() => (data.value?.options?.theme ?? queryText('theme')) === 'dark')

// Подписи страницы — из словаря по языку виджета. Подпись кнопки, которая
// открывает карту, живёт на странице клиента (data-mt-label), поэтому здесь она
// не нужна: кнопка облёта называется по-своему и не дублирует её
const texts = computed(() => TEXTS[lang.value])

useHead({
  title: () => (data.value?.track?.name ? `${data.value.track.name} — 3D` : '3D-трек'),
  meta: [{ name: 'robots', content: 'noindex, nofollow' }]
})

// Домен страницы, в которую встроен виджет. ancestorOrigins знает предка даже
// при строгой политике реферера, document.referrer — запасной вариант
function detectParentHost() {
  try {
    const origins = window.location.ancestorOrigins

    if (origins?.length) return new URL(origins[0]).hostname
  } catch {
    // Браузер без ancestorOrigins — идём к referrer
  }

  try {
    if (document.referrer) return new URL(document.referrer).hostname
  } catch {
    // Реферера нет или он не URL
  }

  return ''
}

async function load() {
  isLoading.value = true
  error.value = ''
  data.value = null
  parentHost.value = detectParentHost()

  try {
    data.value = await $fetch(`/api/embed/track/${encodeURIComponent(trackId.value)}`, {
      // Ключ и оформление из адреса: сервер проверит ключ и домен, а лишние
      // параметры просто не примет. Заголовок с доменом необязателен: у виджета
      // «без ограничений по домену» сверять нечего, а браузер может скрыть реферер
      query: { ...route.query },
      headers: parentHost.value ? { 'x-mt-parent-host': parentHost.value } : undefined
    })
  } catch (requestError) {
    // Домена нет — объясняем это словами страницы: у сервера та же причина,
    // но текст рассчитан на разработчика, а не на посетителя сайта
    error.value = parentHost.value ? requestError?.data?.message || texts.value.failed : texts.value.host
  } finally {
    isLoading.value = false
  }
}

// Показ виджета: отметку шлём, когда 3D-карта действительно загрузилась, и только
// один раз за открытие окна. Перерисовка карты и кнопка «Повторить» внутри уже
// открытого окна второй показ не добавляют, поэтому счётчик в кабинете — это число
// открытий виджета, а не число обращений к данным
let viewSent = false

async function markView() {
  if (viewSent) return

  viewSent = true

  try {
    await $fetch('/api/embed/view', {
      method: 'POST',
      // Ключ и оформление — в адресе, как у запроса данных: сервер сам проверит
      // ключ, домен и лимиты
      query: { ...route.query, track: trackId.value },
      headers: parentHost.value ? { 'x-mt-parent-host': parentHost.value } : undefined
    })
  } catch {
    // Показ не записался — посетителю об этом знать нечего: карта уже открыта
  }
}

// Окно с картой поверх сайта клиента убирает widget.js: из iframe это сделать
// нельзя. Просим его сообщением — страница-родитель проверит, что сообщение
// пришло именно из её iframe (см. public/widget.js)
function closeWidget() {
  if (!isEmbedded.value) return

  window.parent.postMessage({ type: 'mountain-tracks:close' }, '*')
}

// Esc внутри карты: события клавиатуры из iframe до страницы клиента не доходят,
// поэтому обрабатываем их здесь и тоже просим закрыть окно
function onKeydown(event) {
  if (event.key === 'Escape' || event.key === 'Esc' || event.keyCode === 27) closeWidget()
}

onMounted(() => {
  isEmbedded.value = window.parent !== window

  if (isEmbedded.value) window.addEventListener('keydown', onKeydown)

  load()
})

onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <NuxtLayout name="embed">
    <div class="embed-page" :class="{ 'embed-page--dark': isDark }">
      <!-- MapLibre грузится динамически, поэтому компонент карты — только на клиенте -->
      <ClientOnly>
        <EmbedTrack3D v-if="data" :data="data" :texts="texts" @ready="markView" />
      </ClientOnly>

      <div v-if="isLoading" class="embed-page__status">{{ texts.loading }}</div>

      <div v-else-if="error" class="embed-page__status embed-page__status--error" role="alert">
        <p class="embed-page__status-text">{{ error }}</p>
        <button type="button" class="embed-page__retry" @click="load">{{ texts.retry }}</button>
      </div>

      <!-- Закрыть окно с картой. Кнопка поверх карты и видна только в iframe
           виджета: сама страница окно убрать не может, она просит об этом
           widget.js, который её открыл -->
      <button
        v-if="isEmbedded"
        type="button"
        class="embed-page__close"
        :title="texts.close"
        :aria-label="texts.close"
        @click="closeWidget"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
      </button>
    </div>
  </NuxtLayout>
</template>

<style scoped>
/* Страница занимает iframe целиком, без полей и прокрутки */
.embed-page {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #ffffff;
}

.embed-page--dark {
  background: #0f172a;
}

.embed-page__status {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  box-sizing: border-box;
  height: 100%;
  padding: 16px;
  font-size: 14px;
  color: #334155;
  text-align: center;
}

.embed-page--dark .embed-page__status {
  color: #e2e8f0;
}

.embed-page__status-text {
  max-width: 380px;
  margin: 0;
  line-height: 1.4;
}

.embed-page__status--error .embed-page__status-text {
  color: #b42318;
}

.embed-page--dark .embed-page__status--error .embed-page__status-text {
  color: #fca5a5;
}

.embed-page__retry {
  padding: 8px 16px;
  border: 0;
  border-radius: 10px;
  background: #1c7ed6;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  color: #ffffff;
  cursor: pointer;
}

.embed-page__retry:hover {
  background: #1668b8;
}

/* Кнопка «Закрыть»: правый верхний угол карты, размер под палец. Карта в
   iframe своя, поэтому кнопку не перекрывают элементы MapLibre */
.embed-page__close {
  position: absolute;
  top: 10px;
  right: 50px;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.92);
  color: #0f172a;
  cursor: pointer;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.28);
  transition: transform 0.12s ease, background 0.12s ease;
}

.embed-page__close:hover {
  transform: scale(1.04);
  background: #ffffff;
}

.embed-page__close:focus-visible {
  outline: 3px solid rgba(43, 108, 176, 0.65);
  outline-offset: 2px;
}

.embed-page__close svg {
  width: 20px;
  height: 20px;
}

.embed-page--dark .embed-page__close {
  background: rgba(26, 32, 44, 0.92);
  color: #f1f5f9;
}

.embed-page--dark .embed-page__close:hover {
  background: #1a202c;
}
</style>
