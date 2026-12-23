<script setup>
import { formatMetricNumber } from '~/utils/trackMetricCards'

// Километровые отрезки трека: три самых быстрых километра и полная таблица.
// Скорость считает сервер по полному GPX (server/utils/trackPace.js): правила
// движения те же, что в карточке трека, поэтому средняя скорость сходится с
// временем в движении.
const props = defineProps({
  pace: { type: Object, default: null }
})

const splits = computed(() => (Array.isArray(props.pace?.splits) ? props.pace.splits : []))
const bestKms = computed(() => (Array.isArray(props.pace?.bestKms) ? props.pace.bestKms : []))
const bestRows = computed(() =>
  bestKms.value
    .map((km) => splits.value.find((split) => split.km === km))
    .filter(Boolean)
)
const hasPartial = computed(() => splits.value.some((split) => split.isPartial))
const emptyText = computed(() =>
  props.pace?.reason === 'no_time'
    ? 'В GPX нет отметок времени — скорость по километрам не посчитать'
    : 'Движения с отметками времени не нашлось — скорость по километрам не посчитать'
)

function formatMovingTime(seconds) {
  const total = Math.round(Number(seconds) || 0)
  if (!(total > 0)) return '—'

  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  const pad = (value) => String(value).padStart(2, '0')

  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`
}

function formatSpeed(value) {
  const text = formatMetricNumber(value)

  return text === null ? '—' : `${text} км/ч`
}
</script>

<template>
  <div class="compare-km">
    <h3 class="compare-km__title">Лучшие километры</h3>

    <p v-if="!pace?.available" class="compare-km__empty">{{ emptyText }}</p>
    <template v-else>
      <p class="compare-km__avg">
        Средняя скорость <strong>{{ formatSpeed(pace.avgSpeedKmh) }}</strong>
      </p>

      <p v-if="!bestRows.length" class="compare-km__empty">
        Целых километров для сравнения скорости нет
      </p>
      <ol v-else class="compare-km__best">
        <li v-for="(row, index) in bestRows" :key="row.km" class="compare-km__best-row">
          <span class="compare-km__rank">{{ index + 1 }}</span>
          <span class="compare-km__name">{{ row.km }}-й км</span>
          <span class="compare-km__speed">{{ formatSpeed(row.speedKmh) }}</span>
          <span class="compare-km__time">{{ formatMovingTime(row.movingSeconds) }}</span>
        </li>
      </ol>

      <details class="compare-km__details">
        <summary class="compare-km__summary">Все километры ({{ splits.length }})</summary>
        <div class="compare-km__table-wrap">
          <table class="compare-km__table">
            <thead>
              <tr>
                <th scope="col">Км</th>
                <th scope="col">Время</th>
                <th scope="col">Скорость</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="split in splits"
                :key="split.km"
                :class="{ 'compare-km__row--best': bestKms.includes(split.km) }"
              >
                <td>
                  {{ split.km }}-й<abbr v-if="split.isPartial" title="Неполный километр">*</abbr>
                </td>
                <td>{{ formatMovingTime(split.movingSeconds) }}</td>
                <td>{{ formatSpeed(split.speedKmh) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="hasPartial" class="compare-km__note">* неполный километр: в лучшие не попадает</p>
      </details>
    </template>
  </div>
</template>

<style scoped>
.compare-km {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.compare-km__title {
  margin: 0;
  color: var(--tm-forest);
  font-size: 14px;
  font-weight: 700;
}

.compare-km__empty,
.compare-km__avg,
.compare-km__note {
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 13px;
  line-height: 1.45;
}

.compare-km__avg strong {
  color: var(--tm-forest);
}

.compare-km__best {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.compare-km__best-row {
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border: 1px solid var(--tm-border);
  border-radius: 12px;
  background: color-mix(in srgb, var(--tm-lime) 16%, var(--tm-card));
  font-size: 13px;
}

.compare-km__rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  background: var(--tm-forest);
  color: var(--tm-lime);
  font-size: 11px;
  font-weight: 700;
}

.compare-km__name {
  font-weight: 700;
}

.compare-km__speed {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.compare-km__time {
  color: var(--tm-ink-muted);
  font-variant-numeric: tabular-nums;
}

.compare-km__summary {
  color: var(--tm-forest);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.compare-km__table-wrap {
  margin-top: 8px;
  overflow-x: auto;
}

.compare-km__table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.compare-km__table th,
.compare-km__table td {
  padding: 5px 8px;
  border-bottom: 1px solid var(--tm-border);
  text-align: left;
  white-space: nowrap;
}

.compare-km__table th {
  color: var(--tm-ink-muted);
  font-weight: 700;
}

.compare-km__row--best td {
  background: color-mix(in srgb, var(--tm-lime) 18%, transparent);
  font-weight: 700;
}

.compare-km__note {
  margin-top: 6px;
  font-size: 12px;
}
</style>
