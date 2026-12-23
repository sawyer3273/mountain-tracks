<script setup>
import { trackRefFromInput } from '#shared/utils/trackCompare'
import { searchAllTracks, toMessage, trackFromMeta } from '~/utils/trackApi'

// Выбор трека для сравнения: ссылка или slug вручную доступны всем, поиск по
// названию — только вошедшим (так требует /api/tracks/search). Под полем поиска
// открывается выпадающий список: сначала свои треки (их список приходит из
// /api/tracks и фильтруется на месте), ниже — найденные по всей базе чужие.
// Найденный трек отдаём родителю строкой: slug, а если его нет — id.
const props = defineProps({
  // Какой трек выбираем: 'a' — первый, 'b' — второй
  mode: { type: String, default: 'b' },
  // Уже выбранный трек: его не предлагаем повторно
  excludeTrackId: { type: String, default: '' },
  isAuthenticated: { type: Boolean, default: false }
})

const emit = defineEmits(['select'])

const route = useRoute()

// Идентификаторы полей уникальны: на странице может быть два пикера
const uid = useId()
const refInputId = `compare-picker-ref-${uid}`
const searchInputId = `compare-picker-search-${uid}`
const dropdownId = `compare-picker-dropdown-${uid}`

const loginLink = computed(() => ({ path: '/login', query: { next: route.fullPath } }))

const refInput = ref('')
const inputError = ref('')

function submitRef() {
  const value = trackRefFromInput(refInput.value)
  if (!value) {
    inputError.value = 'Вставьте ссылку на трек или его slug'

    return
  }

  inputError.value = ''
  emit('select', value)
}

const query = ref('')
const results = ref([])
const isSearching = ref(false)
const searchError = ref('')
const searchedTerm = ref('')

// Выпадающий список: свои треки грузим один раз при первом открытии
const searchRoot = ref(null)
const isOpen = ref(false)
const ownTracks = ref([])
const ownLoading = ref(false)
const ownLoaded = ref(false)
const ownError = ref('')

let searchTimer = null
let requestSeq = 0

const trimmedQuery = computed(() => query.value.trim())

// Свои треки ищем подстрокой без учёта регистра прямо в браузере: список уже
// загружен, поэтому выпадающий список отвечает сразу, без запроса на каждый символ
const ownVisible = computed(() => {
  const term = trimmedQuery.value.toLowerCase()

  return ownTracks.value.filter(
    (item) =>
      item.id !== props.excludeTrackId &&
      (!term || String(item.name || '').toLowerCase().includes(term))
  )
})

// Чужие треки — из общего поиска; своих в этой секции не повторяем
const othersVisible = computed(() => {
  const seen = ownLoaded.value ? new Set(ownTracks.value.map((item) => item.id)) : null

  return results.value.filter(
    (item) => item.id !== props.excludeTrackId && !(seen && seen.has(item.id))
  )
})

const ownEmptyText = computed(() =>
  trimmedQuery.value
    ? 'Среди ваших треков ничего не нашлось'
    : props.excludeTrackId
      ? 'Других треков у вас пока нет'
      : 'У вас пока нет треков'
)

// Общий поиск по всей базе включается с двух символов, как и раньше
const isGlobalSearch = computed(() => trimmedQuery.value.length >= 2)

function openDropdown() {
  if (!props.isAuthenticated) return

  isOpen.value = true
  loadOwnTracks()
}

function closeDropdown() {
  isOpen.value = false
}

async function loadOwnTracks() {
  if (ownLoaded.value || ownLoading.value || !props.isAuthenticated) return

  ownLoading.value = true
  ownError.value = ''

  try {
    const { tracks } = await $fetch('/api/tracks')
    ownTracks.value = (Array.isArray(tracks) ? tracks : []).map((meta) => trackFromMeta(meta))
    ownLoaded.value = true
  } catch (error) {
    ownError.value = toMessage(error, 'Не удалось загрузить ваши треки')
  } finally {
    ownLoading.value = false
  }
}

function onDocumentPointerDown(event) {
  if (!isOpen.value) return
  if (!searchRoot.value?.contains(event.target)) closeDropdown()
}

function onQueryInput() {
  openDropdown()

  if (searchTimer) clearTimeout(searchTimer)

  searchError.value = ''
  const term = query.value.trim()

  if (term.length < 2) {
    results.value = []
    searchedTerm.value = ''
    isSearching.value = false

    return
  }

  searchTimer = setTimeout(() => runSearch(term), 300)
}

async function runSearch(term) {
  const seq = (requestSeq += 1)
  isSearching.value = true
  searchError.value = ''
  searchedTerm.value = term

  try {
    const { tracks } = await searchAllTracks(term)
    if (seq !== requestSeq) return

    results.value = tracks
  } catch (error) {
    if (seq !== requestSeq) return

    results.value = []
    searchError.value = toMessage(error, 'Не удалось выполнить поиск')
  } finally {
    if (seq === requestSeq) isSearching.value = false
  }
}

function selectTrack(track) {
  const value = track?.slug || track?.id
  if (!value) return

  inputError.value = ''
  closeDropdown()
  emit('select', String(value))
}

const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

function resultMeta(track) {
  const parts = []
  const owner = track?.ownerName || track?.owner?.name
  if (owner) parts.push(owner)
  if (Number.isFinite(Number(track?.distanceKm))) {
    parts.push(`${numberFormat.format(Number(track.distanceKm))} км`)
  }

  return parts.join(' · ')
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  if (searchTimer) clearTimeout(searchTimer)
})
</script>

<template>
  <div class="compare-picker">
    <form class="compare-picker__form" novalidate @submit.prevent="submitRef">
      <label class="compare-picker__label" :for="refInputId">
        {{ mode === 'a' ? 'Первый трек' : 'Второй трек' }} — ссылка или slug
      </label>
      <div class="compare-picker__row">
        <input
          :id="refInputId"
          v-model="refInput"
          class="compare-picker__input"
          type="text"
          placeholder="https://…/track/altai-2024 или altai-2024"
          autocomplete="off"
          spellcheck="false"
          @input="inputError = ''"
        />
        <button type="submit" class="compare-picker__submit" :disabled="!refInput.trim()">
          {{ mode === 'a' ? 'Выбрать' : 'Сравнить' }}
        </button>
      </div>
      <p class="compare-picker__hint">
        Можно вставить адрес страницы трека целиком или его короткое имя из ссылки.
      </p>
      <p v-if="inputError" class="compare-picker__error" role="alert">{{ inputError }}</p>
    </form>

    <div v-if="isAuthenticated" ref="searchRoot" class="compare-picker__search">
      <label class="compare-picker__label" :for="searchInputId">Поиск по названию</label>
      <div class="compare-picker__field">
        <input
          :id="searchInputId"
          v-model="query"
          class="compare-picker__input"
          type="search"
          placeholder="Название трека"
          autocomplete="off"
          role="combobox"
          aria-autocomplete="list"
          :aria-expanded="isOpen"
          :aria-controls="dropdownId"
          @focus="openDropdown"
          @input="onQueryInput"
          @keydown.esc="closeDropdown"
        />

        <div v-if="isOpen" :id="dropdownId" class="compare-picker__dropdown">
          <p v-if="ownLoading" class="compare-picker__hint">Загружаем ваши треки…</p>
          <p v-else-if="ownError" class="compare-picker__error" role="alert">{{ ownError }}</p>
          <template v-else>
            <p class="compare-picker__group">Мои треки</p>
            <ul v-if="ownVisible.length" class="compare-picker__results">
              <li v-for="item in ownVisible" :key="item.id">
                <button type="button" class="compare-picker__result" @click="selectTrack(item)">
                  <span class="compare-picker__result-name">{{ item.name || 'Без названия' }}</span>
                  <span v-if="resultMeta(item)" class="compare-picker__result-meta">
                    {{ resultMeta(item) }}
                  </span>
                </button>
              </li>
            </ul>
            <p v-else-if="ownLoaded" class="compare-picker__hint">{{ ownEmptyText }}</p>
          </template>

          <template
            v-if="
              isGlobalSearch &&
              (isSearching || searchError || othersVisible.length || searchedTerm === trimmedQuery)
            "
          >
            <p class="compare-picker__group">Другие треки</p>
            <p v-if="isSearching" class="compare-picker__hint">Ищем по всем трекам…</p>
            <p v-else-if="searchError" class="compare-picker__error" role="alert">
              {{ searchError }}
            </p>
            <ul v-else-if="othersVisible.length" class="compare-picker__results">
              <li v-for="item in othersVisible" :key="item.id">
                <button type="button" class="compare-picker__result" @click="selectTrack(item)">
                  <span class="compare-picker__result-name">{{ item.name || 'Без названия' }}</span>
                  <span v-if="resultMeta(item)" class="compare-picker__result-meta">
                    {{ resultMeta(item) }}
                  </span>
                </button>
              </li>
            </ul>
            <p v-else class="compare-picker__hint">Среди чужих треков ничего не нашлось</p>
          </template>
        </div>
      </div>
    </div>

    <p v-else class="compare-picker__guest">
      Поиск по названию доступен после входа.
      <NuxtLink class="compare-picker__link" :to="loginLink">Войти</NuxtLink>
      — или вставьте ссылку на трек либо slug в поле выше.
    </p>
  </div>
</template>

<style scoped>
.compare-picker {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.compare-picker__form,
.compare-picker__search {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.compare-picker__label {
  color: var(--tm-forest);
  font-size: 13px;
  font-weight: 700;
}

.compare-picker__row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.compare-picker__input {
  box-sizing: border-box;
  flex: 1 1 220px;
  min-width: 0;
  min-height: 40px;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--tm-forest) 20%, transparent);
  border-radius: 12px;
  background: var(--tm-card);
  color: var(--tm-forest);
  font: 500 14px/1.3 var(--f);
}

.compare-picker__input:focus-visible,
.compare-picker__submit:focus-visible,
.compare-picker__result:focus-visible,
.compare-picker__link:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.compare-picker__submit {
  min-height: 40px;
  padding: 9px 16px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--tm-forest);
  font: 700 13px/1.2 var(--f);
  cursor: pointer;
  transition: background 0.15s ease;
}

.compare-picker__submit:hover {
  background: color-mix(in srgb, var(--coral) 12%, transparent);
}

.compare-picker__submit:disabled {
  cursor: progress;
  opacity: 0.55;
}

.compare-picker__hint,
.compare-picker__guest {
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 12px;
  line-height: 1.45;
}

.compare-picker__error {
  margin: 0;
  color: var(--danger);
  font-size: 13px;
  font-weight: 700;
}

.compare-picker__link {
  color: var(--accent-ink);
  font-weight: 700;
  text-decoration: none;
}

.compare-picker__link:hover {
  text-decoration: underline;
}

.compare-picker__field {
  position: relative;
}

/* У поля ввода flex из строки формы (flex: 1 1 220px): в колонке он растянул бы
   высоту на 220px, поэтому внутри обёртки отдаём ширину явно */
.compare-picker__field .compare-picker__input {
  flex: none;
  width: 100%;
  box-sizing: border-box;
}

.compare-picker__dropdown {
  position: absolute;
  top: 100%;
  right: 0;
  left: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 320px;
  margin-top: 6px;
  padding: 10px;
  overflow-y: auto;
  border: 1px solid var(--tm-border);
  border-radius: 14px;
  background: var(--tm-card);
  box-shadow: var(--tm-shadow);
}

.compare-picker__group {
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.compare-picker__results {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.compare-picker__result {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--tm-border);
  border-radius: 12px;
  background: var(--tm-card);
  color: var(--tm-forest);
  font-family: var(--f);
  text-align: left;
  cursor: pointer;
  transition: background 0.15s ease;
}

.compare-picker__result:hover {
  background: color-mix(in srgb, var(--tm-forest) 5%, var(--tm-card));
}

.compare-picker__result-name {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.25;
}

.compare-picker__result-meta {
  color: var(--tm-ink-muted);
  font-size: 12px;
}
</style>

