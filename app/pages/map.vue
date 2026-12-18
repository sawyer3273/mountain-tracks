<script setup>
// Страница карты в двух режимах: обычная Leaflet-карта (по умолчанию) и обзор
// всех треков в 3D на MapLibre. Режим переключается тем же переключателем видов,
// что и «Треки / Heatmap / 3D все треки» над картой (components/MapViewModes.vue),
// и запоминается в localStorage, поэтому восстанавливается при следующем открытии
// страницы
const MODE_MAP = 'map'
const MODE_3D_TRACKS = '3d-tracks'
const MODE_STORAGE_KEY = 'mountain-tracks.main-view'
// Режим страницы виден в адресе: /map?mode=3d открывает обзор всех треков в 3D. Такую
// ссылку можно сохранить или передать другому — она откроет то же самое. Обычная
// карта параметра не несёт
const MODE_QUERY_KEY = 'mode'
const MODE_QUERY_3D = '3d'

const route = useRoute()
const router = useRouter()

// Значение параметра из адреса страницы; пустая строка — параметра нет
function routeParam(key) {
  const value = route.query[key]
  const id = Array.isArray(value) ? value[0] : value

  return typeof id === 'string' ? id.trim() : ''
}

// Адрес главнее сохранённого режима: /map?mode=3d открывает 3D сразу, без параметра —
// обычную карту (сохранённый вид прочитаем в onMounted)
const mode = ref(routeParam(MODE_QUERY_KEY) === MODE_QUERY_3D ? MODE_3D_TRACKS : MODE_MAP)
// Вид обычной карты живёт в общем состоянии: из 3D-обзора можно вернуться сразу
// в Heatmap или к линиям треков
const { setViewMode } = useMapViewMode()

function is3dMode() {
  return mode.value === MODE_3D_TRACKS
}

// Приватный режим или отключённое хранилище: режим просто не запомнится
function persistMode() {
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode.value)
  } catch {
    // Не критично: переключатель работает и без сохранения
  }
}

// Режим в адресе: в 3D-обзоре это ?mode=3d, на карте параметра нет. Остальные
// параметры (track, user) не трогаем — по ним открывается выбранное
function syncModeRoute() {
  const wanted = is3dMode() ? MODE_QUERY_3D : ''

  if (routeParam(MODE_QUERY_KEY) === wanted) return

  const query = { ...route.query }

  if (wanted) query[MODE_QUERY_KEY] = wanted
  else delete query[MODE_QUERY_KEY]

  router.replace({ query })
}

function setMode(value) {
  if (mode.value === value) return

  mode.value = value
  persistMode()
  syncModeRoute()
}

// «Открыть трек» из 3D: возвращаемся на карту, трек открывается по адресу
// (/map?track=<id>) — так же, как по ссылке на трек. Чужой трек открывается ссылкой
// с id владельца (/map?user=<id>&track=<id>): в 3D видно ровно то, что и на карте
function openTrack(payload) {
  const { id, ownerId } = payload ?? {}

  if (!id) return

  const query = { ...route.query, track: id }

  if (ownerId) query.user = ownerId
  else delete query.user

  // Трек открывается на обычной карте — режим из адреса убираем
  delete query[MODE_QUERY_KEY]

  mode.value = MODE_MAP
  persistMode()
  router.replace({ query })
}

// Возврат на карту из 3D-обзора. Переключатель мог попросить конкретный вид
// (линии треков или Heatmap) — тогда карта откроется сразу в нём
function showMap(mapView) {
  if (mapView) setViewMode(mapView)

  setMode(MODE_MAP)
}

// Сохранённый режим читаем только на клиенте: localStorage недоступен на сервере.
// Если режим пришёл в адресе (/map?mode=3d), адрес главный — сохранённое не применяем
onMounted(() => {
  if (routeParam(MODE_QUERY_KEY)) return

  try {
    const saved = window.localStorage.getItem(MODE_STORAGE_KEY)

    if (saved === MODE_MAP || saved === MODE_3D_TRACKS) mode.value = saved
  } catch {
    // Приватный режим — остаёмся на режиме по умолчанию
  }
})

// Адрес поправили вручную или вернулись кнопкой «назад» — режим берём из адреса.
// setMode в адрес уже пишет, поэтому здесь только чтение: запись дала бы петлю
watch(
  () => routeParam(MODE_QUERY_KEY),
  (value) => {
    const next = value === MODE_QUERY_3D ? MODE_3D_TRACKS : MODE_MAP

    if (mode.value === next) return

    mode.value = next
    persistMode()
  }
)
</script>

<template>
  <main class="page">
    <AuthBar />
    <div class="page__body">
      <!-- Оба режима — только на клиенте: Leaflet и MapLibre работают с DOM и WebGL -->
      <ClientOnly>
        <!-- 3D-обзор создаётся по переключателю видов, при выходе из режима карта удаляется -->
        <AllTracks3D
          v-if="is3dMode()"
          class="page__map"
          @open-track="openTrack"
          @show-map="showMap"
        />
        <TrackMap v-else class="page__map" @open-3d="setMode(MODE_3D_TRACKS)" />
        <template #fallback>
          <p class="page__fallback">Загрузка карты…</p>
        </template>
      </ClientOnly>
      <!-- Блок пользователей общий для обоих режимов: выбранный человек показан
           и на карте, и в 3D-обзоре -->
      <UsersPanel class="page__users" />
    </div>
  </main>
</template>

<style scoped>
.page {
  box-sizing: border-box;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  background: var(--paper);
  color: var(--night);
  font-family: var(--f);
  -webkit-font-smoothing: antialiased;
}

/* Карта слева, блок пользователей справа */
.page__body {
  display: flex;
  flex: 1 1 auto;
  gap: 12px;
  min-height: 0;
}

.page__map {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

/* Шириной блока управляет сам UsersPanel: развёрнутый — 260px, свёрнутый — 50px */
.page__users {
  flex: 0 0 auto;
  min-height: 0;
}

.page__fallback {
  margin: 0;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--f);
  color: var(--stone);
}

@media (max-width: 860px) {
  /* На узких экранах блок пользователей уходит под карту, а страница прокручивается
     целиком: карта, список треков и пользователи идут друг за другом и берут высоту
     по содержимому. Иначе все три блока делили один экран, и от выбора пользователя
     или трека списки сжимались до полоски в пару строк */
  .page {
    height: auto;
    min-height: 100dvh;
  }

  .page__body {
    flex: 0 0 auto;
    flex-direction: column;
  }

  .page__map {
    flex: 0 0 auto;
  }
}

@media (max-width: 600px) {
  .page {
    gap: 8px;
    padding: 8px;
  }

  .page__body {
    gap: 8px;
  }
}
</style>
