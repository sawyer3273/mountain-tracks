<script setup>
usePageSeo({
  title: 'Достижения и ранг — Трекаем',
  description: 'Достижения Трекаем за походы: ступени от бронзы до алмаза, очки и ранг туриста.'
})

const { data: sessionData } = await useFetch('/api/auth/me', { key: 'auth-session' })
const user = computed(() => sessionData.value?.user ?? null)

// Свои достижения теперь живут на странице пользователя /u/<username>/badges:
// старый адрес /badges ведёт туда, а гостю показывает приглашение войти
if (user.value?.username) {
  await navigateTo(`/u/${encodeURIComponent(user.value.username)}/badges`, { replace: true })
} else if (user.value) {
  await navigateTo('/settings/profile', { replace: true })
}
</script>

<template>
  <main class="badges-page">
    <AuthBar />

    <header class="badges-page__header">
      <p class="badges-page__eyebrow">Профиль</p>
      <h1 class="badges-page__title">Достижения и ранг</h1>
      <p class="badges-page__lead">
        Достижения открываются за походы: длина, набор высоты, серии недель и месяцев,
        рассветы и ночи в горах. Каждая ступень приносит очки, а сумма очков
        определяет ранг.
      </p>
    </header>

    <section v-if="!user" class="badges-panel">
      <h2 class="badges-panel__title">Достижения видны после входа</h2>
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

.badges-page__header,
.badges-panel {
  padding: 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.badges-page__header {
  padding: 18px 20px;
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
