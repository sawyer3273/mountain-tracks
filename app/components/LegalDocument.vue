<script setup>
defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' }
})
</script>

<template>
  <main class="legal">
    <div class="legal__wrap">
      <AuthBar />

      <header class="legal__head">
        <div>
          <h1 class="legal__title">{{ title }}</h1>
          <p v-if="subtitle" class="legal__subtitle">{{ subtitle }}</p>
        </div>
        <NuxtLink class="legal__back" to="/map">← К карте</NuxtLink>
      </header>

      <section class="legal__card">
        <slot />
      </section>
    </div>
  </main>
</template>

<style scoped>
.legal {
  box-sizing: border-box;
  min-height: 100dvh;
  padding: 12px 16px 40px;
  background: var(--paper);
  color: var(--night);
  font-family: var(--f);
  -webkit-font-smoothing: antialiased;
}

.legal__wrap {
  box-sizing: border-box;
  width: 100%;
  max-width: 860px;
  margin: 0 auto;
}

.legal__wrap :deep(.auth-bar) {
  width: 100%;
}

.legal__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px 16px;
  margin: 14px 0;
}

.legal__title {
  margin: 0;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.legal__subtitle {
  max-width: 620px;
  margin: 6px 0 0;
  color: var(--stone);
  font-size: 14px;
  line-height: 1.45;
}

.legal__back {
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
}

.legal__back:hover {
  text-decoration: underline;
}

.legal__back:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.legal__card {
  padding: 20px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
  font-size: 14px;
  line-height: 1.55;
}

.legal__card :deep(h2) {
  margin: 20px 0 8px;
  font-size: 17px;
  font-weight: 700;
}

.legal__card :deep(h2:first-child) {
  margin-top: 0;
}

.legal__card :deep(p) {
  margin: 0 0 10px;
}

.legal__card :deep(ul) {
  margin: 0 0 12px;
  padding-left: 20px;
}

.legal__card :deep(li) {
  margin-bottom: 4px;
}

.legal__card :deep(a) {
  color: var(--accent-ink);
  font-weight: 600;
}

.legal__card :deep(a:focus-visible) {
  outline: var(--focus-ring);
  outline-offset: 2px;
  border-radius: 3px;
}

@media (max-width: 600px) {
  .legal {
    padding: 8px 8px 28px;
  }

  .legal__title {
    font-size: 21px;
  }

  .legal__card {
    padding: 14px;
  }
}
</style>
