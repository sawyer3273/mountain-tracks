<script setup>
usePageSeo({
  title: 'Значки и ранг — Трекаем',
  description: 'Значки Трекаем за походы: ступени от бронзы до алмаза, очки и ранг туриста.'
})

const { data: sessionData } = await useFetch('/api/auth/me', { key: 'auth-session' })
const user = computed(() => sessionData.value?.user ?? null)

const { data: badgeData, loading, loaded, loadMyBadges, resetMyBadges } = useMyBadges()
const currentRankKey = computed(() => badgeData.value?.summary?.rank?.key || '')

watch(
  user,
  (value) => {
    if (!value) {
      resetMyBadges()
      return
    }

    loadMyBadges()
  },
  { immediate: true }
)
</script>

<template>
  <main class="badges-page">
    <AuthBar />

    <header class="badges-page__header">
      <p class="badges-page__eyebrow">Профиль</p>
      <h1 class="badges-page__title">Значки и ранг</h1>
      <p class="badges-page__lead">
        Значки открываются за походы: длина, набор высоты, серии недель и месяцев,
        рассветы и ночи в горах. Каждая ступень приносит очки, а сумма очков
        определяет ранг.
      </p>
    </header>

    <section v-if="!user" class="badges-panel badges-panel--state">
      <h2 class="badges-panel__title">Значки видны после входа</h2>
      <p class="badges-panel__hint">
        Войдите в аккаунт, чтобы посмотреть свои ступени, очки и прогресс до следующего ранга.
      </p>
      <NuxtLink
        class="badges-button"
        :to="{ path: '/login', query: { redirect: '/badges' } }"
      >
        Войти
      </NuxtLink>
    </section>

    <template v-else>
      <p v-if="loading && !badgeData" class="badges-panel__hint">Загружаем значки…</p>

      <section v-else-if="badgeData" class="badges-panel" aria-label="Значки и ранг">
        <BadgeGrid :badges="badgeData.badges" :summary="badgeData.summary" />
      </section>

      <section v-else-if="loaded" class="badges-panel badges-panel--state">
        <h2 class="badges-panel__title">Не удалось загрузить значки</h2>
        <p class="badges-panel__hint">Попробуйте обновить страницу чуть позже.</p>
      </section>

      <p v-else class="badges-panel__hint">Загружаем значки…</p>
    </template>

    <section class="badges-panel" aria-labelledby="badges-ranks-title">
      <h2 id="badges-ranks-title" class="badges-panel__title">Все ранги</h2>
      <p class="badges-panel__hint">
        Ранг определяется суммой очков за полученные ступени значков. Вместе с рангом
        меняется цвет рамки аватара: от бронзовой до алмазной.
      </p>
      <BadgeRanks :current-rank-key="currentRankKey" />
    </section>

    <p v-if="user" class="badges-page__back">
      <NuxtLink
        v-if="user.username"
        class="badges-page__link"
        :to="`/u/${encodeURIComponent(user.username)}`"
      >
        ← Мой профиль
      </NuxtLink>
    </p>
  </main>
</template>

<style scoped>
.badges-page {
  box-sizing: border-box;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 12px 16px 40px;
  background: var(--paper);
  color: var(--night);
  font-family: var(--f);
  -webkit-font-smoothing: antialiased;
}

.badges-page > * {
  box-sizing: border-box;
  width: 100%;
  max-width: 1180px;
  margin-right: auto;
  margin-left: auto;
}

.badges-page :deep(.auth-bar) {
  width: 100%;
}

.badges-page__header {
  padding: 18px 20px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.badges-page__eyebrow {
  margin: 0;
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.badges-page__title {
  margin: 4px 0 0;
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.15;
}

.badges-page__lead {
  max-width: 640px;
  margin: 8px 0 0;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.55;
}

.badges-panel {
  padding: 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.badges-panel--state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.badges-panel__title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.badges-panel__hint {
  margin: 0;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.5;
}

.badges-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-top: 4px;
  padding: 9px 18px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: 700 13px/1.2 var(--f);
  text-decoration: none;
}

.badges-button:hover {
  background: color-mix(in srgb, var(--coral) 10%, transparent);
}

.badges-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.badges-page__back {
  margin: 0;
}

.badges-page__link {
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 700;
  text-decoration: none;
}

.badges-page__link:hover {
  text-decoration: underline;
}

.badges-page__link:focus-visible {
  border-radius: 999px;
  outline: var(--focus-ring);
  outline-offset: 3px;
}

@media (max-width: 600px) {
  .badges-page__header {
    padding: 14px;
  }

  .badges-page__title {
    font-size: 22px;
  }

  .badges-panel {
    padding: 12px;
  }
}
</style>
