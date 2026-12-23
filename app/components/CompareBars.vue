<script setup>
import { formatMetricNumber } from '~/utils/trackMetricCards'

// Горизонтальные полосы распределения в колонке трека. Ширина полосы приходит
// уже посчитанной от общей максимальной доли двух треков (barWidthPct), поэтому
// столбики A и B сравниваются на глаз. Без SVG — список читается screen reader'ом.
defineProps({
  title: { type: String, required: true },
  // Строки: key, label, sharePct (число или null), barWidthPct (0–100)
  bins: { type: Array, default: () => [] },
  color: { type: String, default: 'currentColor' },
  emptyText: { type: String, default: 'Нет данных' }
})

function formatShare(value) {
  const text = formatMetricNumber(value)

  return text === null ? '—' : `${text}%`
}
</script>

<template>
  <div class="compare-bars">
    <h3 class="compare-bars__title">{{ title }}</h3>
    <p v-if="!bins.length" class="compare-bars__empty">{{ emptyText }}</p>
    <ul v-else class="compare-bars__list">
      <li v-for="bin in bins" :key="bin.key" class="compare-bars__row">
        <span class="compare-bars__label">{{ bin.label }}</span>
        <span class="compare-bars__track" aria-hidden="true">
          <span
            class="compare-bars__fill"
            :style="{ width: `${bin.barWidthPct}%`, background: color }"
          />
        </span>
        <span class="compare-bars__value">{{ formatShare(bin.sharePct) }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.compare-bars {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.compare-bars__title {
  margin: 0;
  color: var(--tm-forest);
  font-size: 14px;
  font-weight: 700;
}

.compare-bars__empty {
  margin: 0;
  color: var(--tm-ink-muted);
  font-size: 13px;
  line-height: 1.45;
}

.compare-bars__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.compare-bars__row {
  display: grid;
  grid-template-columns: minmax(96px, 42%) 1fr auto;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.compare-bars__label {
  color: var(--tm-ink-muted);
  line-height: 1.25;
}

.compare-bars__track {
  display: block;
  height: 10px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--tm-forest) 8%, var(--tm-card));
}

.compare-bars__fill {
  display: block;
  height: 100%;
  min-width: 2px;
  border-radius: 999px;
  transition: width 0.2s ease;
}

.compare-bars__value {
  min-width: 44px;
  color: var(--tm-forest);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
</style>
