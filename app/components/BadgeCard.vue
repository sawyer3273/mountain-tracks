<script setup>
const props = defineProps({
  badge: { type: Object, required: true }
})

const icon = computed(() => props.badge.currentTier?.asset || props.badge.tiers?.[0]?.asset || '')
const progressPercent = computed(() => {
  const value = Number(props.badge?.progress?.percent) || 0
  return Math.max(0, Math.min(100, value))
})
const statusText = computed(() => {
  const progress = props.badge?.progress
  if (!progress) return ''

  if (progress.maxed) return `${progress.valueText} · максимальная ступень`

  return `${progress.valueText} из ${progress.nextThresholdText}`
})
</script>

<template>
  <article class="badge-card" :class="{ 'badge-card--locked': !badge.earned }">
    <div class="badge-card__media">
      <img
        class="badge-card__image"
        :src="icon"
        :alt="badge.earned ? `${badge.currentTier.title}` : `${badge.title} — достижение не получено`"
        width="72"
        height="72"
        loading="lazy"
        decoding="async"
      />
    </div>

    <div class="badge-card__body">
      <div class="badge-card__head">
        <h3 class="badge-card__title">{{ badge.title }}</h3>
        <span v-if="badge.currentTier" class="badge-card__tier">{{ badge.currentTier.label }}</span>
        <span v-else class="badge-card__tier badge-card__tier--locked">Не получен</span>
      </div>
      <p class="badge-card__description">{{ badge.description }}</p>

      <ul class="badge-card__tiers" :aria-label="`Ступени достижения ${badge.title}`">
        <li
          v-for="tier in badge.tiers"
          :key="tier.key"
          class="badge-card__tier-item"
          :class="{ 'badge-card__tier-item--earned': tier.earned }"
          :title="`${tier.title} — ${tier.thresholdText} (${tier.points} очк.)`"
        >
          <img
            class="badge-card__tier-image"
            :src="tier.asset"
            :alt="tier.earned ? `${tier.title} получен` : `${tier.title} не получен`"
            width="24"
            height="24"
            loading="lazy"
            decoding="async"
          />
        </li>
      </ul>

      <div
        class="badge-card__progress"
        role="progressbar"
        :aria-valuenow="progressPercent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-label="`Прогресс достижения ${badge.title}`"
      >
        <span class="badge-card__progress-fill" :style="{ width: `${progressPercent}%` }" />
      </div>
      <p class="badge-card__status">
        {{ statusText }}
        <span v-if="badge.points" class="badge-card__points">· {{ badge.points }} очк.</span>
      </p>
    </div>
  </article>
</template>

<style scoped>
.badge-card {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 14px;
  border: 1px solid var(--line-soft);
  border-radius: 16px;
  background: var(--surface);
  color: var(--night);
  font-family: var(--f);
}

.badge-card__media {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 76px;
  height: 76px;
  border-radius: 14px;
  background: var(--surface-soft);
}

.badge-card__image {
  display: block;
  width: 72px;
  height: 72px;
  object-fit: contain;
}

.badge-card--locked .badge-card__image {
  filter: grayscale(1);
  opacity: 0.35;
}

.badge-card__body {
  flex: 1 1 auto;
  min-width: 0;
}

.badge-card__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.badge-card__title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.25;
}

.badge-card__tier {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--lime-soft);
  color: var(--night);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.5;
}

.badge-card__tier--locked {
  background: var(--surface-soft);
  color: var(--stone);
}

.badge-card__description {
  margin: 4px 0 0;
  color: var(--stone);
  font-size: 12px;
  line-height: 1.45;
}

.badge-card__tiers {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}

.badge-card__tier-item {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: var(--surface-soft);
}

.badge-card__tier-image {
  display: block;
  width: 24px;
  height: 24px;
  object-fit: contain;
  filter: grayscale(1);
  opacity: 0.32;
}

.badge-card__tier-item--earned .badge-card__tier-image {
  filter: none;
  opacity: 1;
}

.badge-card__progress {
  height: 6px;
  margin-top: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--line-soft);
}

.badge-card__progress-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--coral);
}

.badge-card__status {
  margin: 5px 0 0;
  color: var(--stone);
  font-size: 11px;
  line-height: 1.4;
}

.badge-card__points {
  color: var(--night);
  font-weight: 600;
}

@media (max-width: 420px) {
  .badge-card {
    gap: 10px;
    padding: 12px;
  }

  .badge-card__media {
    width: 60px;
    height: 60px;
  }

  .badge-card__image {
    width: 56px;
    height: 56px;
  }
}
</style>
