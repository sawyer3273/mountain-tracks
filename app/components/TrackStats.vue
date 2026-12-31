<script setup>
import { KCAL_HINT, useTrackKcal } from '~/composables/useTrackKcal'
import { summarizeTracks, summarizeTracksByYear } from '~/utils/trackStats'

// Сводка по трекам списка: общие километры, набор высоты и калории, а в раскрывающемся
// блоке — то же самое по каждому году. Блок общий для карты и 3D-обзора и стоит
// в подвале списка (components/TrackList.vue), поэтому виден при любой длине списка
const props = defineProps({
  // Треки, по которым считаем сводку: обычно те же, что показаны в списке
  tracks: { type: Array, default: () => [] }
})

// Калории считаем той же функцией, что и в строках списка: вес берётся из профиля,
// без него числа нет (kcal = null), и в сводке на месте калорий стоит прочерк
const { trackKcal } = useTrackKcal()

const totals = computed(() => summarizeTracks(props.tracks, trackKcal))
const years = computed(() => summarizeTracksByYear(props.tracks, trackKcal))

const kilometersFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
})
const metersFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const kcalFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

function formatDistance(distanceKm) {
  return `${kilometersFormat.format(distanceKm)} км`
}

function formatAscent(ascentM) {
  return `${metersFormat.format(ascentM)} м`
}

// «≈ 640 ккал» — как в карточке трека: число всегда приблизительное
function formatKcal(kcal) {
  return `≈ ${kcalFormat.format(kcal)} ккал`
}

// «1 трек», «2 трека», «5 треков» — как в блоке пользователей (UsersPanel.vue)
function tracksLabel(count) {
  const mod10 = count % 10
  const mod100 = count % 100

  if (mod10 === 1 && mod100 !== 11) return `${count} трек`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} трека`

  return `${count} треков`
}

// Заголовок года — как в списке: треки без даты идут отдельной строкой
function yearLabel(group) {
  return group.year === null || group.year === undefined ? 'Без даты' : String(group.year)
}
</script>

<template>
  <section v-if="totals.count" class="track-stats" aria-label="Статистика треков">
    <h3 class="track-stats__title">
      Итого
      <span class="track-stats__count">{{ tracksLabel(totals.count) }}</span>
    </h3>

    <dl class="track-stats__totals">
      <div class="track-stats__item">
        <dt>Километры</dt>
        <dd>{{ formatDistance(totals.distanceKm) }}</dd>
      </div>
      <div class="track-stats__item">
        <dt>Набор высоты</dt>
        <dd>{{ formatAscent(totals.ascentM) }}</dd>
      </div>
      <div class="track-stats__item">
        <dt>Калории</dt>
        <dd v-if="totals.kcal !== null" class="track-stats__kcal" :title="KCAL_HINT">
          {{ formatKcal(totals.kcal) }}
        </dd>
        <!-- Без веса в профиле калории не посчитать: вместо числа — прочерк -->
        <dd v-else class="track-stats__empty" title="Укажите вес в профиле">—</dd>
      </div>
    </dl>

    <!-- По годам: сводка по каждому году списка. Свёрнута, чтобы длинный список
         не сжимался, но подпись сразу говорит, что разбивка есть -->
    <details v-if="years.length > 1" class="track-stats__years">
      <summary class="track-stats__summary">
        По годам
        <span class="track-stats__summary-count">{{ years.length }}</span>
      </summary>
      <ul class="track-stats__year-list">
        <li v-for="group in years" :key="group.key" class="track-stats__year">
          <span class="track-stats__year-name">{{ yearLabel(group) }}</span>
          <span class="track-stats__year-count">{{ tracksLabel(group.stats.count) }}</span>
          <span class="track-stats__year-meta">
            {{ formatDistance(group.stats.distanceKm) }} ·
            {{ formatAscent(group.stats.ascentM) }}
            <span
              v-if="group.stats.kcal !== null"
              class="track-stats__year-kcal"
              :title="KCAL_HINT"
            >
              · {{ formatKcal(group.stats.kcal) }}
            </span>
          </span>
        </li>
      </ul>
    </details>
  </section>
</template>

<style scoped>
/* Сводка живёт в панели списка: белая карточка с тёплой рамкой, как строки треков */
.track-stats {
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-sizing: border-box;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: var(--r);
  background: var(--surface);
  font-family: var(--f);
}

.track-stats__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

/* Счётчик треков — той же лаймовой «пилюлей», что у свёрнутых панелей */
.track-stats__count {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--lime);
  color: var(--night);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0;
  text-transform: none;
}

/* Три метрики в одну строку: в узкой панели они не должны разъезжаться */
.track-stats__totals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px 8px;
  margin: 0;
}

.track-stats__item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.track-stats__item dt {
  color: var(--stone);
  font-size: 11px;
  line-height: 1.3;
}

.track-stats__item dd {
  margin: 0;
  color: var(--night);
  font-size: 14px;
  font-weight: 700;
  line-height: 1.3;
  white-space: nowrap;
}

/* Калории — оценка: тёплый акцент и подсказка по наведению, как в строках списка */
.track-stats__item dd.track-stats__kcal {
  color: var(--accent-ink);
  cursor: help;
}

.track-stats__item dd.track-stats__empty {
  color: var(--topo);
}

.track-stats__years {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.track-stats__summary {
  color: var(--night);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  text-decoration-color: var(--lime);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
}

.track-stats__summary:focus-visible {
  border-radius: 4px;
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Сколько лет в разбивке — маленькая «пилюля» рядом с подписью */
.track-stats__summary-count {
  margin-left: 4px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--lime-soft);
  color: var(--night);
  font-size: 11px;
  font-weight: 700;
}

.track-stats__year-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

/* Строка года: год и счётчик — слева, метрики переносятся на следующую строку */
.track-stats__year {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 6px;
  padding: 4px 0;
  border-top: 1px solid var(--line-soft);
  font-size: 12px;
  line-height: 1.4;
}

.track-stats__year:first-child {
  border-top: none;
}

.track-stats__year-name {
  color: var(--night);
  font-weight: 700;
}

.track-stats__year-count {
  color: var(--stone);
}

.track-stats__year-meta {
  color: var(--stone);
}

.track-stats__year-kcal {
  color: var(--accent-ink);
  cursor: help;
}

/* Планшет и телефон: сводку «Итого» не показываем. На узком экране список треков
   открывается шторкой, и блок с километрами, набором и калориями там только
   отнимает место у самих строк. Порог тот же, что у мобильной раскладки карты */
@media (max-width: 860px) {
  .track-stats {
    display: none;
  }
}
</style>
