<script setup>
// Окно создания виджета: трек, под который собирается код вставки, название,
// домены и оформление. Раньше форма лежала прямо на странице отдельной карточкой —
// теперь открывается кнопкой «Создать виджет», чтобы список виджетов оставался
// главным на экране. Трек сохраняется за виджетом: на аккаунт можно завести по
// виджету на каждый трек
import { normalizeEmbedOptions } from '#shared/utils/embedOptions'
import {
  ANY_DOMAIN,
  DOMAIN_EMPTY_MESSAGE,
  MAX_DOMAIN_PATTERNS,
  domainListProblem,
  parseDomainList
} from '#shared/utils/widgetDomains'

const props = defineProps({
  // Треки, открытые для встраивания: код вставки собирается только под них
  tracks: { type: Array, default: () => [] },
  // Выбранный трек хранит страница: он же уходит на сервер и остаётся за виджетом
  modelValue: { type: String, default: '' }
})

const emit = defineEmits(['update:modelValue', 'created', 'close'])

const DOMAIN_HINT = `Домены через запятую или с новой строки: example.ru, *.tours.ru — до ${MAX_DOMAIN_PATTERNS} штук`

// Форма нового виджета. anyDomain — флажок «любой домен»: в списке он лежит
// шаблоном '*', поэтому список доменов остаётся единственным источником правды
const draft = ref({ name: '', domainsText: '', anyDomain: false, settings: normalizeEmbedOptions() })
const createError = ref('')
const isCreating = ref(false)

const nameField = ref(null)

const selectedTrackId = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})

// Домены из черновика: флажок «любой домен» перебивает список
function draftDomains(row) {
  return row.anyDomain ? [ANY_DOMAIN] : parseDomainList(row.domainsText)
}

// Что не так с доменами черновика; для «любого домена» проверять нечего
function draftDomainsProblem(row) {
  return row.anyDomain ? '' : domainListProblem(row.domainsText)
}

// Esc закрывает окно, как и редакторы на других страницах
// (components/PhotoEditor.vue). Прокрутку страницы под окном останавливаем
let bodyOverflow = ''

function requestClose() {
  if (isCreating.value) return

  emit('close')
}

function onKeydown(event) {
  if (event.key === 'Escape') requestClose()
}

onMounted(() => {
  bodyOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'

  window.addEventListener('keydown', onKeydown)
  nameField.value?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = bodyOverflow
})

async function createWidget() {
  if (isCreating.value) return

  createError.value = ''

  // Виджет создаётся под конкретный трек: без него код вставки собрать не из чего
  if (!props.modelValue) {
    createError.value = props.tracks.length
      ? 'Выберите трек — виджет создаётся под конкретный трек'
      : 'Нет треков, открытых для встраивания. Включите «Можно встраивать» на вкладке «Видимость треков»'

    return
  }

  const problem = draftDomainsProblem(draft.value)

  if (problem) {
    createError.value = problem === DOMAIN_EMPTY_MESSAGE ? `Укажите домен сайта. ${DOMAIN_HINT}` : problem

    return
  }

  isCreating.value = true

  try {
    const response = await $fetch('/api/widgets', {
      method: 'POST',
      body: {
        name: draft.value.name,
        trackId: props.modelValue,
        domains: draftDomains(draft.value),
        settings: draft.value.settings
      }
    })

    // Список виджетов обновляет страница: она же закрывает окно
    emit('created', response.widget)
  } catch (error) {
    createError.value = error?.data?.message || 'Не удалось создать виджет'
  } finally {
    isCreating.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <!-- Клик мимо окна закрывает его, как и крестик в шапке -->
    <div
      class="widget-create"
      role="dialog"
      aria-modal="true"
      aria-label="Новый виджет"
      @click.self="requestClose"
    >
      <div class="widget-create__dialog">
        <header class="widget-create__bar">
          <p class="widget-create__title">Новый виджет</p>
          <button
            type="button"
            class="widget-create__close"
            aria-label="Закрыть окно"
            @click="requestClose"
          >
            ×
          </button>
        </header>

        <form class="widget-create__form" @submit.prevent="createWidget">
          <p class="widget-create__hint">
            Один виджет — один сайт. Доменов может быть несколько: например, сам сайт и его
            тестовая копия. Если сайта ещё нет или он нужен любой — включите «Любой домен».
          </p>

          <!-- Трек: код вставки собирается под конкретный трек, и он остаётся
               за виджетом — для другого трека заводят ещё один виджет -->
          <label class="widget-create__field">
            <span class="widget-create__label">Трек для кода вставки</span>
            <select
              v-if="tracks.length"
              v-model="selectedTrackId"
              class="widget-create__input"
              :disabled="isCreating"
            >
              <option v-for="track in tracks" :key="track.id" :value="track.id">
                {{ track.name }}
              </option>
            </select>
            <span v-else class="widget-create__error">
              Нет треков, открытых для встраивания. Откройте карту и включите видимость у нужного трека.
            </span>
            <span class="widget-create__rule">
              Встраивать можно только треки с видимостью «Можно встраивать»: она переключается
              в списке треков на карте.
            </span>
          </label>

          <label class="widget-create__field">
            <span class="widget-create__label">Название</span>
            <input
              ref="nameField"
              v-model="draft.name"
              class="widget-create__input"
              type="text"
              maxlength="60"
              placeholder="Например, сайт туроператора"
              :disabled="isCreating"
            >
          </label>

          <div class="widget-create__field">
            <label class="widget-create__flag">
              <input v-model="draft.anyDomain" type="checkbox" :disabled="isCreating">
              <span>Любой домен</span>
            </label>
            <span class="widget-create__rule">
              Виджет заработает на любом сайте: домен не проверяется, а страница может
              скрывать реферер. Подходит для демо, лендингов и тестов — ключ в этом режиме
              лучше не выкладывать в открытый код.
            </span>
          </div>

          <label v-if="!draft.anyDomain" class="widget-create__field">
            <span class="widget-create__label">Домены</span>
            <textarea
              v-model="draft.domainsText"
              class="widget-create__input widget-create__textarea"
              rows="3"
              placeholder="example.ru"
              :disabled="isCreating"
            />
            <span class="widget-create__rule">{{ DOMAIN_HINT }}</span>
          </label>

          <WidgetSettingsFields v-model="draft.settings" :disabled="isCreating" />

          <p v-if="createError" class="widget-create__error" role="alert">{{ createError }}</p>

          <div class="widget-create__actions">
            <button class="widget-create__button" type="submit" :disabled="isCreating">
              {{ isCreating ? 'Создаём…' : 'Создать виджет' }}
            </button>
            <button
              type="button"
              class="widget-create__button widget-create__button--ghost"
              :disabled="isCreating"
              @click="requestClose"
            >
              Отмена
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Окно поверх затемнённой страницы: та же схема, что у редактора фото
   (components/PhotoEditor.vue) — карточка по центру, страница под ней заперта */
.widget-create {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(15, 23, 42, 0.65);
  color: #1a202c;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

/* На невысоких экранах прокручивается само окно, а страница под ним заперта */
.widget-create__dialog {
  display: flex;
  flex-direction: column;
  width: min(620px, 100%);
  max-height: 100%;
  overflow: auto;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.45);
}

.widget-create__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid #edf2f7;
}

.widget-create__title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.widget-create__close {
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: #edf2f7;
  font: inherit;
  font-size: 18px;
  line-height: 1;
  color: #2d3748;
  cursor: pointer;
}

.widget-create__close:hover {
  background: #e2e8f0;
}

.widget-create__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
}

.widget-create__hint {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: #4a5568;
}

.widget-create__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.widget-create__label {
  font-size: 13px;
  color: #4a5568;
}

.widget-create__rule {
  font-size: 12px;
  line-height: 1.4;
  color: #718096;
}

/* Флажок «Любой домен»: одна строка, подсказка идёт отдельной строкой ниже */
.widget-create__flag {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #4a5568;
  cursor: pointer;
}

.widget-create__flag input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: #2b6cb0;
  cursor: pointer;
}

.widget-create__flag input:disabled {
  cursor: progress;
}

.widget-create__input {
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

.widget-create__input:focus-visible {
  outline: 2px solid #2b6cb0;
  outline-offset: 1px;
}

.widget-create__textarea {
  min-height: 68px;
  resize: vertical;
}

.widget-create__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}

.widget-create__button {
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

.widget-create__button:hover:not(:disabled) {
  background: #2c5282;
}

.widget-create__button:disabled {
  cursor: progress;
  opacity: 0.7;
}

.widget-create__button--ghost {
  background: #edf2f7;
  color: #2d3748;
}

.widget-create__button--ghost:hover:not(:disabled) {
  background: #e2e8f0;
}

.widget-create__error {
  margin: 0;
  font-size: 13px;
  line-height: 1.4;
  color: #c53030;
}
</style>
