<script setup>
import { BADGE_RANKS } from '#shared/utils/badges'

defineProps({
  currentRankKey: { type: String, default: '' }
})

const ranks = BADGE_RANKS

function pointsText(rank) {
  return rank.minPoints > 0 ? `от ${rank.minPoints} очк.` : '0 очк.'
}
</script>

<template>
  <ol class="badge-ranks" aria-label="Все ранги и пороги очков">
    <li
      v-for="rank in ranks"
      :key="rank.key"
      class="badge-ranks__item"
      :class="{ 'badge-ranks__item--current': rank.key === currentRankKey }"
      :aria-current="rank.key === currentRankKey ? 'true' : undefined"
    >
      <span
        class="badge-ranks__swatch"
        :class="{ 'badge-ranks__swatch--empty': !rank.color }"
        :style="rank.color ? { '--rank-color': rank.color } : null"
        aria-hidden="true"
      />

      <div class="badge-ranks__body">
        <div class="badge-ranks__head">
          <h3 class="badge-ranks__title">{{ rank.title }}</h3>
          <span v-if="rank.key === currentRankKey" class="badge-ranks__current">
            Текущий ранг
          </span>
          <span class="badge-ranks__points">{{ pointsText(rank) }}</span>
        </div>
        <p class="badge-ranks__description">{{ rank.description }}</p>
        <p class="badge-ranks__ring">{{ rank.ringTitle }}</p>
      </div>
    </li>
  </ol>
</template>

<style scoped>
.badge-ranks {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}

.badge-ranks__item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--line-soft);
  border-radius: 14px;
  background: var(--surface-soft);
}

.badge-ranks__item--current {
  border-color: color-mix(in srgb, var(--lime) 60%, var(--line));
  background: var(--lime-soft);
}

.badge-ranks__swatch {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  margin: 2px;
  border: 3px solid var(--rank-color, var(--line));
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 0 0 1px var(--surface);
}

.badge-ranks__swatch--empty {
  border-style: dashed;
  border-color: var(--line);
}

.badge-ranks__body {
  min-width: 0;
}

.badge-ranks__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.badge-ranks__title {
  margin: 0;
  color: var(--night);
  font-size: 14px;
  font-weight: 700;
  line-height: 1.3;
}

.badge-ranks__current {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--lime);
  color: var(--night);
  font-size: 10px;
  font-weight: 800;
  line-height: 1.4;
}

.badge-ranks__points {
  margin-left: auto;
  color: var(--night);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

.badge-ranks__description {
  margin: 4px 0 0;
  color: var(--stone);
  font-size: 12px;
  line-height: 1.45;
}

.badge-ranks__ring {
  margin: 4px 0 0;
  color: var(--stone);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}

@media (max-width: 760px) {
  .badge-ranks {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
