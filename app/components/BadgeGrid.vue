<script setup>
const props = defineProps({
  badges: { type: Array, default: () => [] },
  summary: { type: Object, default: null },
  compact: { type: Boolean, default: false }
})

const rankTitle = computed(() => props.summary?.rank?.title || 'Новичок')
const rankPercent = computed(() => {
  const value = Number(props.summary?.rankPercent) || 0
  return Math.max(0, Math.min(100, value))
})
const nextRankText = computed(() => {
  if (!props.summary) return ''

  if (props.summary.maxRank) return 'Максимальный ранг достигнут'

  return `До ранга «${props.summary.nextRank?.title || ''}» — ${props.summary.pointsToNextRank} очк.`
})
</script>

<template>
  <div class="badge-grid-wrap" :class="{ 'badge-grid-wrap--compact': compact }">
    <section v-if="summary" class="badge-rank" aria-label="Ранг и очки">
      <div class="badge-rank__head">
        <div>
          <p class="badge-rank__eyebrow">Ранг</p>
          <h3 class="badge-rank__title">{{ rankTitle }}</h3>
        </div>
        <p class="badge-rank__points">
          <strong>{{ summary.points }}</strong>
          <span>из {{ summary.maxPoints }} очк.</span>
        </p>
      </div>
      <div
        class="badge-rank__progress"
        role="progressbar"
        :aria-valuenow="rankPercent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-label="`Прогресс до следующего ранга: ${rankPercent}%`"
      >
        <span class="badge-rank__progress-fill" :style="{ width: `${rankPercent}%` }" />
      </div>
      <div class="badge-rank__meta">
        <span>{{ nextRankText }}</span>
        <span>
          Значков: {{ summary.earnedBadges }} из {{ summary.totalBadges }} · ступеней:
          {{ summary.earnedTiers }} из {{ summary.totalTiers }}
        </span>
      </div>
    </section>

    <div class="badge-grid">
      <BadgeCard v-for="badge in badges" :key="badge.code" :badge="badge" />
    </div>
  </div>
</template>

<style scoped>
.badge-grid-wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
  color: var(--night);
  font-family: var(--f);
}

.badge-rank {
  padding: 14px 16px;
  border: 1px solid var(--line-soft);
  border-radius: 16px;
  background: var(--surface-soft);
}

.badge-rank__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 6px 16px;
}

.badge-rank__eyebrow {
  margin: 0;
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.badge-rank__title {
  margin: 2px 0 0;
  font-size: 20px;
  font-weight: 800;
  line-height: 1.2;
}

.badge-rank__points {
  display: flex;
  align-items: baseline;
  gap: 4px;
  margin: 0;
  color: var(--stone);
  font-size: 12px;
}

.badge-rank__points strong {
  color: var(--night);
  font-size: 22px;
  font-weight: 800;
  line-height: 1;
}

.badge-rank__progress {
  height: 8px;
  margin-top: 10px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--line-soft);
}

.badge-rank__progress-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--lime);
}

.badge-rank__meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 12px;
  margin-top: 7px;
  color: var(--stone);
  font-size: 12px;
  line-height: 1.4;
}

.badge-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.badge-grid-wrap--compact .badge-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

@media (max-width: 760px) {
  .badge-grid,
  .badge-grid-wrap--compact .badge-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
