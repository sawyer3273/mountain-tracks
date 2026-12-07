<template>
  <main class="page">
    <AuthBar />
    <div class="page__body">
      <ClientOnly>
        <TrackMap class="page__map" />
        <template #fallback>
          <p class="page__fallback">Загрузка карты…</p>
        </template>
      </ClientOnly>
      <UsersPanel class="page__users" />
    </div>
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
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
}

/* Карта слева, блок пользователей справа */
.page__body {
  display: flex;
  flex: 1 1 auto;
  gap: 8px;
  min-height: 0;
}

.page__map {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

.page__users {
  flex: 0 0 260px;
  min-height: 0;
}

.page__fallback {
  margin: 0;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: system-ui, sans-serif;
  color: #4a5568;
}

@media (max-width: 860px) {
  /* На узких экранах блок пользователей уходит под карту */
  .page__body {
    flex-direction: column;
  }

  .page__users {
    flex: 0 0 auto;
  }
}

@media (max-width: 600px) {
  .page {
    gap: 0;
    padding: 0;
  }

  .page__body {
    gap: 0;
  }
}
</style>
