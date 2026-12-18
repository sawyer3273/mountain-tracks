<template>
  <section class="compare">
    <div class="wrap">
      <p class="eyebrow dark">Чем отличаемся</p>
      <h2>Не спортивный трекер и не каталог</h2>
      <div class="compare-grid">
        <div class="rv">
          <h3>В спортивных сервисах</h3>
          <p>Поход — это активность и цифры: темп, пульс, кто прошёл больше.</p>
        </div>
        <div class="rv">
          <h3>В каталогах маршрутов</h3>
          <p>Маршрут ищут по списку, а фото живут отдельно от трека.</p>
        </div>
        <div class="hl rv">
          <h3>В Трекаем.ру</h3>
          <p>
            Поход — это место, вид и люди. Фото привязаны к точкам, поиск идёт на карте, рейтинга
            «кто больше прошёл» нет.
          </p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.compare {
  padding: 80px 0;
  background: var(--paper);
}

.compare h2 {
  font-size: clamp(28px, 3.4vw, 44px);
  margin-bottom: 36px;
}

.compare-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px;
}

.compare-grid > div {
  padding: 30px;
  border-radius: var(--r);
  background: #fff;
  border: 1px solid var(--topo);
}

.compare-grid h3 {
  font-size: 20px;
  margin-bottom: 10px;
}

.compare-grid p {
  color: var(--stone);
}

.compare-grid .hl {
  background: var(--night);
  color: #fff;
  border: 0;
}

.compare-grid .hl p {
  color: rgba(244, 242, 235, 0.9);
}

@media (max-width: 1000px) {
  .compare-grid {
    grid-template-columns: 1fr;
  }
}
</style>
