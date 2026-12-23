<script setup>
import {
  formatDurationMinutes,
  formatMetricNumber,
  formatMetricPercent,
  formatScoreWord
} from '~/utils/trackMetricCards'

// Сводка сравнения: слева значения трека A, справа — B, между ними узкая
// колонка с показателем и разницей Δ. Строки готовит shared/utils/trackCompare.js
// (buildSummaryRows): там же правило, кто «лучше» по времени и скорости.
defineProps({
  rows: { type: Array, default: () => [] },
  trackA: { type: Object, default: null },
  trackB: { type: Object, default: null }
})

// Значение с единицей измерения: формат зависит от типа показателя
function formatValue(value, unit) {
  if (value === null || value === undefined) return '—'

  const number = Number(value)
  if (!Number.isFinite(number)) return '—'

  if (unit === 'km') return `${formatMetricNumber(number)} км`
  if (unit === 'm') return `${formatMetricNumber(number, { whole: true })} м`
  if (unit === 'min') return formatDurationMinutes(number) || '—'
  if (unit === 'kmh') return `${formatMetricNumber(number)} км/ч`
  if (unit === 'pct') return formatMetricPercent(number) || '—'
  if (unit === 'kcal') return `${formatMetricNumber(number, { whole: true })} ккал`
  if (unit === 'score') return `${formatMetricNumber(number)} ${formatScoreWord(number)}`

  return formatMetricNumber(number) || '—'
}

// Разница со знаком: «+3,2 км», «−14 мин», «=» при равенстве
function formatDelta(diff, unit) {
  if (diff === null || diff === undefined || !Number.isFinite(Number(diff))) return '—'
  if (Math.abs(Number(diff)) < 1e-9) return '='

  const sign = Number(diff) > 0 ? '+' : '−'
  const text = formatValue(Math.abs(Number(diff)), unit)

  return text === '—' ? '—' : `${sign}${text}`
}

function deltaTitle(row) {
  if (row.pct === null || row.pct === undefined) return ''

  const pct = Number(row.pct)
  if (!Number.isFinite(pct)) return ''

  return `Δ ${pct > 0 ? '+' : ''}${formatMetricNumber(pct)} % от трека B`
}
</script>

<template>
  <div class="compare-summary">
    <div class="compare-summary__row compare-summary__row--head">
      <span class="compare-summary__side compare-summary__side--a">
        <span class="compare-summary__badge compare-summary__badge--a">A</span>
        <span class="compare-summary__name">{{ trackA?.name || 'Трек A' }}</span>
      </span>
      <span class="compare-summary__label compare-summary__label--head">Δ A − B</span>
      <span class="compare-summary__side compare-summary__side--b">
        <span class="compare-summary__name">{{ trackB?.name || 'Трек B' }}</span>
        <span class="compare-summary__badge compare-summary__badge--b">B</span>
      </span>
    </div>

    <div v-for="row in rows" :key="row.key" class="compare-summary__row">
      <span
        class="compare-summary__value compare-summary__value--a"
        :class="{ 'is-leader': row.winner === 'a' }"
      >
        {{ formatValue(row.valueA, row.unit) }}
      </span>
      <span class="compare-summary__center">
        <span class="compare-summary__label">{{ row.label }}</span>
        <span
          class="compare-summary__delta"
          :class="{ 'is-zero': row.diff !== null && Math.abs(row.diff) < 1e-9 }"
          :title="deltaTitle(row)"
        >
          {{ formatDelta(row.diff, row.unit) }}
        </span>
      </span>
      <span
        class="compare-summary__value compare-summary__value--b"
        :class="{ 'is-leader': row.winner === 'b' }"
      >
        {{ formatValue(row.valueB, row.unit) }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.compare-summary {
  display: flex;
  flex-direction: column;
}

.compare-summary__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(108px, 190px) minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--tm-border);
}

.compare-summary__row--head {
  padding-top: 0;
  border-top: 0;
}

.compare-summary__side {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 13px;
  font-weight: 700;
}

.compare-summary__side--a {
  justify-content: flex-end;
  text-align: right;
}

.compare-summary__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.compare-summary__badge {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
}

.compare-summary__badge--a {
  background: var(--compare-a);
}

.compare-summary__badge--b {
  background: var(--compare-b);
}

.compare-summary__center {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: center;
}

.compare-summary__label {
  color: var(--tm-ink-muted);
  font-size: 12px;
  line-height: 1.25;
}

.compare-summary__label--head {
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.compare-summary__value {
  display: block;
  padding: 3px 8px;
  border-radius: 10px;
  color: var(--tm-forest);
  font-size: 14px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.compare-summary__value--a {
  text-align: right;
}

.compare-summary__value--b {
  text-align: left;
}

.compare-summary__value.is-leader {
  background: color-mix(in srgb, var(--tm-lime) 34%, var(--tm-card));
}

.compare-summary__delta {
  color: var(--tm-forest);
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.compare-summary__delta.is-zero {
  color: var(--tm-ink-muted);
}

/* Узкий экран: центральная колонка уже, значения мельче, но сетка остаётся
   трёхколоночной — строки A и B по-прежнему читаются рядом */
@media (max-width: 700px) {
  .compare-summary__row {
    grid-template-columns: minmax(0, 1fr) minmax(92px, 130px) minmax(0, 1fr);
    gap: 6px;
  }

  .compare-summary__value {
    padding: 3px 5px;
    font-size: 12px;
  }

  .compare-summary__side {
    gap: 6px;
    font-size: 12px;
  }
}
</style>
