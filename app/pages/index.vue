<template>
  <main class="page">
    <ClientOnly>
      <TrackMap class="page__map" />
      <template #fallback>
        <p class="page__fallback">Загрузка карты…</p>
      </template>
    </ClientOnly>
  </main>
</template>

<style scoped>
:global(html),
:global(body) {
  height: 100%;
  margin: 0;
}

.page {
  box-sizing: border-box;
  height: 100dvh;
  padding: 12px;
}

.page__map {
  height: 100%;
}

.page__fallback {
  margin: 0;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: system-ui, sans-serif;
  color: #4a5568;
}

@media (max-width: 600px) {
  .page {
    padding: 0;
  }
}
</style>
