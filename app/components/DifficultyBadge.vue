<script setup>
import {
  DIFFICULTY_LEVELS,
  difficultyGradationText,
  difficultyLevelInfo,
  difficultyLevelScoreRange
} from '#shared/utils/trackDifficulty'

// Бейдж сложности трека: цвет + текст + 1–4 полоски, чтобы уровень читался
// не только цветом. Оценка — ориентир по профилю трека, а не официальная
// категория; подробности показывает title при наведении.
const props = defineProps({
  track: { type: Object, default: null },
  compact: { type: Boolean, default: false },
  showStates: { type: Boolean, default: true }
})

const info = computed(() => difficultyLevelInfo(props.track?.difficultyLevel))
const status = computed(() => props.track?.difficultyStatus ?? null)
const score = computed(() => {
  const value = Number(props.track?.difficultyScore)

  return Number.isFinite(value) ? value : null
})

const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const wholeFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

function formatNumber(value, whole = false) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'

  return (whole ? wholeFormat : numberFormat).format(number)
}

const scoreText = computed(() =>
  score.value === null ? '' : `${formatNumber(score.value)} б.`
)

const hint = computed(() => {
  const track = props.track
  if (!info.value || !track) return ''

  const lines = []
  const range = difficultyLevelScoreRange(props.track?.difficultyLevel)
  const levelText = [info.value.label, range ? `(${range} б.)` : ''].filter(Boolean).join(' ')
  lines.push(
    score.value === null ? levelText : `${levelText} — ${formatNumber(score.value)} б.`
  )

  // Сводка по треку: те же метрики, что и в блоке сложности на странице трека,
  // но коротко и в несколько строк — браузерный title переносит строки
  const summary = []
  if (Number(track.distanceKm) > 0) {
    summary.push(`длина ${formatNumber(track.distanceKm)} км`)
  }
  summary.push(`набор ${formatNumber(track.ascentM, true)} м`)
  if (Number(track.descentM) > 0) {
    summary.push(`сброс ${formatNumber(track.descentM, true)} м`)
  }
  if (Number.isFinite(Number(track.maxElevationM))) {
    summary.push(`макс. высота ${formatNumber(track.maxElevationM, true)} м`)
  }
  if (summary.length) lines.push(summary.join(' · '))

  const profile = []
  if (Number.isFinite(Number(track.avgSlopePct))) {
    profile.push(`средний уклон ${formatNumber(track.avgSlopePct)}%`)
  }
  if (Number.isFinite(Number(track.maxSlopePct))) {
    profile.push(`макс. уклон ${formatNumber(track.maxSlopePct)}%`)
  }
  if (Number.isFinite(Number(track.steepSharePct))) {
    profile.push(`круче 20% — ${formatNumber(track.steepSharePct)}% пути`)
  }
  if (Number.isFinite(Number(track.steepShare35Pct))) {
    profile.push(`круче 35% — ${formatNumber(track.steepShare35Pct)}% пути`)
  }
  if (Number.isFinite(Number(track.steepDescentSharePct))) {
    profile.push(`крутой спуск — ${formatNumber(track.steepDescentSharePct)}% пути`)
  }
  if (profile.length) lines.push(profile.join(' · '))

  const extra = []
  if (Number.isFinite(Number(track.ascentPerKm))) {
    extra.push(`набор на километр ${formatNumber(track.ascentPerKm)} м/км`)
  }
  if (Number.isFinite(Number(track.estimatedTimeH))) {
    extra.push(`оценка времени ${formatNumber(track.estimatedTimeH)} ч`)
  }
  if (extra.length) lines.push(extra.join(' · '))

  if (track.difficultyBreakdown) {
    lines.push(
      `Балл: километры-усилия ${formatNumber(track.difficultyBreakdown.effortKm)} · ` +
        `крутизна +${formatNumber(track.difficultyBreakdown.steepBonus)} · ` +
        `высота +${formatNumber(track.difficultyBreakdown.altitudeBonus)} · ` +
        `спуски +${formatNumber(track.difficultyBreakdown.descentBonus)}`
    )
  }
  lines.push(`Шкала: ${difficultyGradationText()}`)
  lines.push('Оценка по профилю трека, не категория сложности')

  return lines.join('\n')
})

const ariaLabel = computed(() => {
  if (!info.value) return ''

  return `Сложность: ${info.value.label}${score.value === null ? '' : `, ${formatNumber(score.value)} балла`}`
})
</script>

<template>
  <span
    v-if="info"
    class="difficulty-badge"
    :class="[`difficulty-badge--${info.key}`, { 'difficulty-badge--compact': compact }]"
    role="img"
    :title="hint"
    :aria-label="ariaLabel"
  >
    <span class="difficulty-badge__bars" aria-hidden="true">
      <i
        v-for="level in DIFFICULTY_LEVELS"
        :key="level.key"
        class="difficulty-badge__bar"
        :class="{ 'difficulty-badge__bar--on': level.order <= info.order }"
      />
    </span>
    <span class="difficulty-badge__label">{{ info.label }}</span>
    <span v-if="!compact && scoreText" class="difficulty-badge__score">{{ scoreText }}</span>
  </span>
  <span
    v-else-if="showStates && status === null"
    class="difficulty-badge difficulty-badge--pending"
    :class="{ 'difficulty-badge--compact': compact }"
    title="Оценка сложности ещё не рассчитана"
  >
    Считается…
  </span>
  <span
    v-else-if="showStates && status === 'error'"
    class="difficulty-badge difficulty-badge--error"
    :class="{ 'difficulty-badge--compact': compact }"
    title="Не удалось посчитать сложность по GPX"
  >
    Не удалось посчитать
  </span>
</template>

<style scoped>
.difficulty-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  max-width: 100%;
  padding: 3px 8px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--night);
  font-family: var(--f);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
  vertical-align: middle;
}

.difficulty-badge--compact {
  gap: 4px;
  padding: 2px 6px;
  font-size: 11px;
}

.difficulty-badge--easy {
  border-color: var(--lime);
  background: color-mix(in srgb, var(--lime) 48%, var(--surface));
  color: var(--night);
}

.difficulty-badge--medium {
  border-color: var(--topo);
  background: color-mix(in srgb, var(--topo) 58%, var(--surface));
  color: var(--night);
}

.difficulty-badge--hard {
  border-color: var(--coral);
  background: color-mix(in srgb, var(--coral) 20%, var(--surface));
  color: var(--night);
}

.difficulty-badge--extreme {
  border-color: var(--night);
  background: var(--night);
  color: var(--paper);
}

.difficulty-badge--pending {
  border-style: dashed;
  color: var(--stone);
}

.difficulty-badge--error {
  border-color: var(--danger);
  background: var(--danger-soft);
  color: var(--danger);
}

.difficulty-badge__bars {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 10px;
  flex: 0 0 auto;
}

.difficulty-badge__bar {
  display: block;
  width: 3px;
  border-radius: 1px;
  background: currentColor;
  opacity: 0.26;
}

.difficulty-badge__bar:nth-child(1) {
  height: 4px;
}

.difficulty-badge__bar:nth-child(2) {
  height: 6px;
}

.difficulty-badge__bar:nth-child(3) {
  height: 8px;
}

.difficulty-badge__bar:nth-child(4) {
  height: 10px;
}

.difficulty-badge__bar--on {
  opacity: 1;
}

.difficulty-badge__label {
  overflow: hidden;
  text-overflow: ellipsis;
}

.difficulty-badge__score {
  color: inherit;
  font-weight: 800;
  opacity: 0.78;
}
</style>
